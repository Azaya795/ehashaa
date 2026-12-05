"""
GEOMETRY / RULE-BASED layout generator (Members 1 + 2).

This is NOT machine learning. It is a search algorithm:
  1. Turn the plot so the actual street frontage is horizontal and on top.
  2. For each object type, compute its BUILDABLE ZONE from the rules
     (e.g. house: 5 m from the street fence, 3 m from neighbour fences).
  3. Place objects one by one (house, garage, parking, green):
       - try every position on a grid, in 2 rotations,
       - keep positions inside the zone and far enough from placed objects,
       - pick the one the STRATEGY likes most (e.g. "house near street").
  4. In "standard" mode, grow the green area towards 30 % of the land (rule R7).
  5. Turn the result back to the original orientation.
"""
import math
import random

import numpy as np
import shapely
from shapely.affinity import affine_transform
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

from .plot_utils import SIDE_VECTORS, street_and_side_lines, to_polygon
from .regulations import BUILDINGS, TOILET_APRON_M, Constraints

PLACE_ORDER = {"house": 0, "ger": 1, "toilet": 2, "garage": 3, "greenhouse": 4, "parking": 5, "green": 6}

SIZE_CATALOG = {
    "house": ((8, 6.3), (8, 7.5), (10, 8), (10, 10), (13, 10)),
    "ger": ((4, 4), (5, 5), (6, 6), (7, 7)),
    "garage": ((3.5, 5.5), (4, 6), (5, 7)),
    "parking": ((2.5, 5), (3, 5.5), (5, 5)),
    "greenhouse": ((2, 4), (3, 6), (4, 8)),
    "toilet": ((1.2, 1.5), (1.5, 1.8), (1.8, 2)),
    "green": ((4, 5), (6, 7), (8, 8), (10, 10), (12, 15)),
}

STRATEGIES = [
    ("A", "house_front", "Байшин гудамжны талд, ногоон талбай ард"),
    ("B", "house_back", "Байшин ард, гараж/зогсоол гудамжны талд"),
    ("C", "side_cluster", "Барилгууд нэг талдаа, нөгөө тал нь ногоон"),
]

def _frontage_axis(street, cons):
    vx, vy = SIDE_VECTORS[cons.street_side]
    edge = cons.frontage
    if not edge and not street.is_empty:
        edge = max(street.geoms, key=lambda line: line.length).coords
    if not edge:
        return -vy, vx
    (ax, ay), (bx, by) = edge
    length = math.hypot(bx - ax, by - ay)
    cos, sin = (bx - ax) / length, (by - ay) / length
    return (cos, sin) if sin * vx - cos * vy > 0 else (-cos, -sin)


# ---------------------------------------------------------------- helpers
def _sorted_objects(objects):
    return sorted(objects, key=lambda o: (PLACE_ORDER[o["type"]], -o["width"] * o["length"]))


def _zone(poly, street_lines, side_lines, d_street, d_side, clearances=None):
    """Part of the plot where an object may stand, given fence distances."""
    zone = poly
    if d_street > 0 and not street_lines.is_empty:
        zone = zone.difference(street_lines.buffer(d_street))
    if d_side > 0 and not side_lines.is_empty:
        zone = zone.difference(side_lines.buffer(d_side))
    if clearances is not None:
        zone = zone.difference(clearances)
    if zone.is_empty or zone.area < 0.5:
        return None
    shapely.prepare(zone)
    return zone


def _candidates(zone, w, l, step):
    """All w x l rectangles (and rotated) on a grid inside the zone's bounding box."""
    min_x, min_y, max_x, max_y = zone.bounds
    out = []
    sizes = [(w, l)] if abs(w - l) < 1e-9 else [(w, l), (l, w)]
    for cw, cl in sizes:
        if cw > max_x - min_x + 1e-9 or cl > max_y - min_y + 1e-9:
            continue
        # grid + "snap" positions touching the zone's corners, so a house that fits a
        # narrow zone only barely (e.g. 10 m house in a 10.05 m strip) is not missed by the grid
        snap = zone.simplify(0.1)
        vx, vy = np.asarray(snap.exterior.coords if snap.geom_type == "Polygon" else
                            [c for g in getattr(snap, "geoms", []) for c in g.exterior.coords] or [(min_x, min_y)]).T
        xs = np.concatenate([np.arange(min_x, max_x - cw + 1e-9, step), [max_x - cw], vx, vx - cw])
        ys = np.concatenate([np.arange(min_y, max_y - cl + 1e-9, step), [max_y - cl], vy, vy - cl])
        xs = np.unique(np.round(xs[(xs >= min_x - 1e-9) & (xs <= max_x - cw + 1e-9)], 2))
        ys = np.unique(np.round(ys[(ys >= min_y - 1e-9) & (ys <= max_y - cl + 1e-9)], 2))
        X, Y = np.meshgrid(xs, ys)
        X, Y = X.ravel(), Y.ravel()
        out.append((shapely.box(X, Y, X + cw, Y + cl), X + cw / 2, Y + cl / 2))
    return out


def _fit_mask(boxes, zone, placed, kind, cons):
    apron = shapely.buffer(boxes, TOILET_APRON_M, join_style="mitre") if kind == "toilet" else boxes
    ok = shapely.contains(zone, apron)
    for p in placed:
        if not ok.any():
            break
        gap = cons.pair_gap(kind, p["type"])
        ok &= shapely.distance(boxes, p["geom"]) >= gap - 1e-6
        if kind == "toilet" or p["type"] == "toilet":
            occupied = p["geom"].buffer(TOILET_APRON_M, join_style="mitre") if p["type"] == "toilet" else p["geom"]
            ok &= ~shapely.intersects(apron, occupied) | shapely.touches(apron, occupied)
        elif gap < 1e-6:  # distance 0 also means "overlapping": allow touching only
            ok &= ~shapely.intersects(boxes, p["geom"]) | shapely.touches(boxes, p["geom"])
    return ok


def _costs(strategy, kind, boxes, cx, cy, frame, placed, align):
    """Smaller cost = more preferred position for this strategy (vectorized)."""
    min_x, min_y, max_x, max_y = frame.poly.bounds
    W, H = max(max_x - min_x, 1e-9), max(max_y - min_y, 1e-9)
    nx, ny = (cx - min_x) / W, (cy - min_y) / H  # ny = 0 is the street
    if kind == "ger":
        # The generator works in a rotated frontage frame. Prefer geographic north.
        south = cx * frame.sin + cy * frame.cos
        southness = (south - frame.north_y) / frame.height
        return southness + 0.03 * abs(nx - 0.5)
    if kind == "toilet":
        return -ny + 0.12 * np.minimum(nx, 1 - nx)
    diag = math.hypot(W, H)

    def near(other):
        g = next((p["geom"] for p in placed if p["type"] == other), None)
        return shapely.distance(boxes, g) / diag if g is not None else 0.0

    if strategy == "house_front":
        table = {"house": lambda: ny + 0.3 * abs(nx - align),
                 "garage": lambda: ny + 2 * near("house"),
                 "parking": lambda: ny + near("garage"),
                 "green": lambda: -ny}
    elif strategy == "house_back":
        table = {"house": lambda: (1 - ny) + 0.3 * abs(nx - align),
                 "garage": lambda: ny + 0.5 * near("house"),
                 "parking": lambda: ny + near("garage"),
                 "green": lambda: near("house") + 0.2 * abs(nx - 0.5)}
    else:  # side_cluster: buildings on one side (left, or right when align == 1)
        sx = abs(nx - (1.0 if align == 1.0 else 0.0))
        table = {"house": lambda: sx + 0.5 * ny,
                 "garage": lambda: sx + 2 * near("house"),
                 "parking": lambda: sx + ny,
                 "green": lambda: -sx}
    position_kind = "green" if kind == "greenhouse" else kind
    cost = table[position_kind]()
    if frame.gate_x is not None and kind in ("garage", "parking"):
        cost += (1.5 if kind == "parking" else .8) * abs(cx - frame.gate_x) / W
    return cost


def _best_position(kind, w, l, zone, placed, frame, strategy, align):
    best = None
    placed = [p for p in placed if p["geom"] is not None]
    for boxes, cx, cy in _candidates(zone, w, l, frame.step):
        ok = _fit_mask(boxes, zone, placed, kind, frame.cons)
        if not ok.any():
            continue
        cost = np.where(ok, _costs(strategy, kind, boxes, cx, cy, frame, placed, align), np.inf)
        i = int(np.argmin(cost))
        if best is None or cost[i] < best[0]:
            best = (cost[i], boxes[i])
    return None if best is None else best[1]


class _Frame:
    """The plot turned so that the street is on top, with every object's zone."""

    def __init__(self, boundary, cons):
        self.cons = cons
        plot = to_polygon(boundary)
        street, side = street_and_side_lines(plot, cons.street_side, cons.frontage)
        self.cos, self.sin = cos, sin = _frontage_axis(street, cons)
        self.angle = math.atan2(sin, cos)
        to_frame = [cos, sin, -sin, cos, 0, 0]
        self.from_frame = [cos, -sin, sin, cos, 0, 0]
        self.poly = affine_transform(plot, to_frame)
        street, side = affine_transform(street, to_frame), affine_transform(side, to_frame)
        self.north_y = plot.bounds[1]
        self.height = plot.bounds[3] - self.north_y
        self.gate_x = cons.vehicle_gate[0] * cos + cons.vehicle_gate[1] * sin if cons.vehicle_gate else None
        clearances = None
        if cons.entrance_clearances:
            clearances = unary_union([
                affine_transform(Polygon(points), to_frame)
                for points in cons.entrance_clearances
            ])
        self.zones = {t: _zone(self.poly, street, side, *cons.edge[t], clearances=clearances) for t in PLACE_ORDER}
        b = self.poly.bounds
        self.step = max(0.5, max(b[2] - b[0], b[3] - b[1]) / 50)

    def back(self, geom):
        return affine_transform(geom, self.from_frame)

    def display_angle(self, kind):
        if kind == "ger":
            return 0.0
        if kind in ("garage", "parking"):
            return self.angle + math.pi
        # Keep the house facade (and the opposite-facing toilet door) on the
        # wall closest to the original north/south orientation.
        return (self.angle + math.pi / 4) % (math.pi / 2) - math.pi / 4


def _output(obj, geom=None, note="", size=None, frame=None):
    w, l = size or (obj["width"], obj["length"])
    rotated = False
    angle = 0.0
    if geom is not None:
        bx = geom.bounds
        angle = frame.display_angle(obj["type"])
        display_width = bx[2] - bx[0] if abs(math.cos(angle - frame.angle)) > .5 else bx[3] - bx[1]
        rotated = abs(w - l) > 1e-9 and abs(display_width - w) > 1e-6
        geom = frame.back(geom)
    return {
        "type": obj["type"],
        "width": round(w, 2),
        "length": round(l, 2),
        "placed": geom is not None,
        "polygon": [[round(x, 3), round(y, 3)] for x, y in list(geom.exterior.coords)[:-1]] if geom is not None else None,
        "rotated": rotated,
        "rotation_deg": round(math.degrees(angle), 5),
        "note": note,
    }


# ---------------------------------------------------------------- main API
def _place_all(frame, objects, strategy, align, green_early):
    ordered = _sorted_objects(objects)
    if green_early:
        ordered = ordered[:1] + [o for o in ordered[1:] if o["type"] == "green"] + \
                  [o for o in ordered[1:] if o["type"] != "green"]
    placed = []
    for obj in ordered:
        zone = frame.zones[obj["type"]]
        geom = None
        if zone is not None:
            geom = _best_position(obj["type"], obj["width"], obj["length"], zone, placed, frame, strategy, align)
        placed.append({"type": obj["type"], "obj": obj, "geom": geom})
    return placed


def _grow_green(frame, placed, strategy, align):
    """Rule R7: make the lawn at least 30 % of the land if there is room."""
    item = next((p for p in placed if p["type"] == "green"), None)
    zone = frame.zones["green"]
    if item is None or zone is None:
        return
    gw, gl = item["obj"]["width"], item["obj"]["length"]
    target = frame.cons.green_target_pct / 100 * frame.poly.area * 1.02
    if gw * gl >= target:
        return
    others = [p for p in placed if p is not item]
    s_max = math.sqrt(target / (gw * gl))
    for s in np.linspace(s_max, 1.0, 15):
        area = gw * gl * s * s
        for aspect in (gw / gl, 1.0, 1.5, 1 / 1.5, 2.0, 0.5):
            w = math.sqrt(area * aspect)
            l = area / w
            geom = _best_position("green", w, l, zone, others, frame, strategy, align)
            if geom is not None:
                bx = geom.bounds
                item["geom"], item["size"] = geom, (bx[2] - bx[0], bx[3] - bx[1])
                if s > 1.0001:
                    item["note"] = (f"30%-ийн шаардлагын (R7) дагуу {gw:g}×{gl:g} м-ээс "
                                    f"{bx[2] - bx[0]:.1f}×{bx[3] - bx[1]:.1f} м болгож томруулав")
                return


# Variations tried for every strategy (house centered / left / right, green earlier).
VARIANTS = [(0.5, False), (0.0, False), (1.0, False), (0.5, True), (0.0, True), (1.0, True)]


def generate_one(boundary, objects, strategy, cons: Constraints):
    frame = _Frame(boundary, cons)
    best = None
    for align, green_early in VARIANTS:
        placed = _place_all(frame, objects, strategy, align, green_early)
        count = sum(p["geom"] is not None for p in placed)
        if best is None or count > best[0]:
            best = (count, placed, align)
        if count == len(objects):
            break
    _, placed, align = best
    if cons.mode == "standard":
        _grow_green(frame, placed, strategy, align)

    result = []
    for p in sorted(placed, key=lambda p: PLACE_ORDER[p["type"]]):
        if p["geom"] is None:
            why = ("Норм дүрмийн зай (гудамж/хөршийн хил, объект хоорондын зай)-нд багтсангүй"
                   if cons.mode == "standard" else "Талбайд багтсангүй (хэмжээ эсвэл зайн дүрэм)")
            result.append(_output(p["obj"], note=why))
        else:
            result.append(_output(p["obj"], p["geom"], p.get("note", ""), p.get("size"), frame))
    return result


def generate_layouts(boundary, objects, cons: Constraints):
    """Generate the 3 strategy alternatives A, B, C."""
    return [
        {"id": lid, "strategy": strategy, "strategy_label": label,
         "objects": generate_one(boundary, objects, strategy, cons)}
        for lid, strategy, label in STRATEGIES
    ]


def buildable_zones(boundary, cons: Constraints):
    """Zones (in original coordinates) for drawing dashed 'buildable' outlines in the UI."""
    frame = _Frame(boundary, cons)
    out = {}
    for t in ("house", "garage"):
        z = frame.zones[t]
        if z is None:
            continue
        z = frame.back(z)
        polys = list(z.geoms) if z.geom_type == "MultiPolygon" else [z]
        out[t] = [[[round(x, 2), round(y, 2)] for x, y in list(p.exterior.coords)[:-1]]
                  for p in polys if p.geom_type == "Polygon"]
    return out


def _within_area_budget(objects, land_area, cons):
    if cons.mode != "standard":
        return True
    built = sum(obj["width"] * obj["length"] for obj in objects if obj["type"] in BUILDINGS)
    other = sum(obj["width"] * obj["length"] for obj in objects if obj["type"] != "green")
    green = max([land_area * cons.green_target_pct / 100]
                + [obj["width"] * obj["length"] for obj in objects if obj["type"] == "green"])
    return built <= land_area * cons.coverage_limit_pct(land_area) / 100 and other + green <= land_area


def available_sizes(boundary, objects, cons):
    """Check discrete sizes while keeping the other chosen objects in the yard."""
    frame = _Frame(boundary, cons)
    land_area = frame.poly.area
    options = {}
    for kind, available in SIZE_CATALOG.items():
        others = [obj for obj in objects if obj["type"] != kind]
        # Include a footprint that meets the minimum green-area target, if it fits.
        if kind == "green" and cons.mode == "standard":
            green_area = land_area * cons.green_target_pct / 100
            if green_area >= 0.5:
                for aspect in (1, 1.5, 2):
                    width = math.ceil(math.sqrt(green_area * aspect) * 10) / 10
                    length = math.ceil(green_area / width * 10) / 10
                    available = (*available, (width, length))
        valid = []
        for width, length in sorted(set(available), key=lambda size: (size[0] * size[1], size[0])):
            obj = {"type": kind, "width": width, "length": length}
            trial = [*others, obj]
            if not _within_area_budget(trial, land_area, cons):
                continue
            for strategy in ("house_front", "house_back", "side_cluster"):
                placed = _place_all(frame, trial, strategy, 0.5, False)
                if all(item["geom"] is not None for item in placed):
                    valid.append({"width": width, "length": length, "area_m2": round(width * length, 2)})
                    break
        options[kind] = valid
    return {"land_area": round(land_area, 2), "options": options,
            "building_cap_pct": cons.coverage_limit_pct(land_area),
            "building_cap_m2": round(land_area * cons.coverage_limit_pct(land_area) / 100, 2),
            "green_min_m2": round(land_area * cons.green_target_pct / 100, 2)}


def generate_random(boundary, objects, rng: random.Random, cons: Constraints, sloppiness=0.0):
    """
    Random layout, used ONLY to build the ML rating dataset (good + bad examples).
    sloppiness = probability that an object is dropped at a random spot IGNORING the rules.
    """
    frame = _Frame(boundary, cons)
    min_x, min_y, max_x, max_y = frame.poly.bounds
    placed = []
    for obj in _sorted_objects(objects):
        w, l = obj["width"], obj["length"]
        if rng.random() < 0.5:
            w, l = l, w
        geom = None
        zone = frame.zones[obj["type"]]
        if rng.random() < sloppiness or zone is None:
            x = rng.uniform(min_x - w * 0.2, max(min_x, max_x - w * 0.8))
            y = rng.uniform(min_y - l * 0.2, max(min_y, max_y - l * 0.8))
            geom = box(x, y, x + w, y + l)
        else:
            zb = zone.bounds
            others = [p for p in placed if p["geom"] is not None]
            for _ in range(300):
                x = rng.uniform(zb[0], max(zb[0], zb[2] - w))
                y = rng.uniform(zb[1], max(zb[1], zb[3] - l))
                cand = box(x, y, x + w, y + l)
                if _fit_mask(np.array([cand]), zone, others, obj["type"], cons)[0]:
                    geom = cand
                    break
        placed.append({"type": obj["type"], "obj": obj, "geom": geom})
    return [
        _output(p["obj"], p["geom"], frame=frame) if p["geom"] is not None
        else _output(p["obj"], note="Талбайд багтсангүй")
        for p in sorted(placed, key=lambda p: PLACE_ORDER[p["type"]])
    ]
