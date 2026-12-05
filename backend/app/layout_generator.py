"""
GEOMETRY / RULE-BASED layout generator (Members 1 + 2).

This is NOT machine learning. It is a search algorithm:
  1. Turn the plot so the street is on top (any street side works).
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
from shapely.geometry import box

from .plot_utils import street_and_side_lines, to_polygon
from .regulations import Constraints

PLACE_ORDER = {"house": 0, "garage": 1, "parking": 2, "green": 3}

STRATEGIES = [
    ("A", "house_front", "Байшин гудамжны талд, ногоон талбай ард"),
    ("B", "house_back", "Байшин ард, гараж/зогсоол гудамжны талд"),
    ("C", "side_cluster", "Барилгууд нэг талдаа, нөгөө тал нь ногоон"),
]

# Rotation that brings each street side to the TOP, as affine matrices [a, b, d, e, xoff, yoff]:
# x' = a*x + b*y,  y' = d*x + e*y
TO_FRAME = {"top": [1, 0, 0, 1, 0, 0], "bottom": [-1, 0, 0, -1, 0, 0],
            "left": [0, -1, 1, 0, 0, 0], "right": [0, 1, -1, 0, 0, 0]}
FROM_FRAME = {"top": [1, 0, 0, 1, 0, 0], "bottom": [-1, 0, 0, -1, 0, 0],
              "left": [0, 1, -1, 0, 0, 0], "right": [0, -1, 1, 0, 0, 0]}


# ---------------------------------------------------------------- helpers
def _sorted_objects(objects):
    return sorted(objects, key=lambda o: (PLACE_ORDER[o["type"]], -o["width"] * o["length"]))


def _zone(poly, street_lines, side_lines, d_street, d_side):
    """Part of the plot where an object may stand, given fence distances."""
    zone = poly
    if d_street > 0 and not street_lines.is_empty:
        zone = zone.difference(street_lines.buffer(d_street))
    if d_side > 0 and not side_lines.is_empty:
        zone = zone.difference(side_lines.buffer(d_side))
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
    ok = shapely.contains(zone, boxes)
    for p in placed:
        if not ok.any():
            break
        gap = cons.pair_gap(kind, p["type"])
        ok &= shapely.distance(boxes, p["geom"]) >= gap - 1e-6
        if gap < 1e-6:  # distance 0 also means "overlapping": allow touching only
            ok &= ~shapely.intersects(boxes, p["geom"]) | shapely.touches(boxes, p["geom"])
    return ok


def _costs(strategy, kind, boxes, cx, cy, frame_bounds, placed, align):
    """Smaller cost = more preferred position for this strategy (vectorized)."""
    min_x, min_y, max_x, max_y = frame_bounds
    W, H = max(max_x - min_x, 1e-9), max(max_y - min_y, 1e-9)
    nx, ny = (cx - min_x) / W, (cy - min_y) / H  # ny = 0 is the street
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
    return table[kind]()


def _best_position(kind, w, l, zone, placed, cons, strategy, frame_bounds, align, step):
    best = None
    placed = [p for p in placed if p["geom"] is not None]
    for boxes, cx, cy in _candidates(zone, w, l, step):
        ok = _fit_mask(boxes, zone, placed, kind, cons)
        if not ok.any():
            continue
        cost = np.where(ok, _costs(strategy, kind, boxes, cx, cy, frame_bounds, placed, align), np.inf)
        i = int(np.argmin(cost))
        if best is None or cost[i] < best[0]:
            best = (cost[i], boxes[i])
    return None if best is None else best[1]


class _Frame:
    """The plot turned so that the street is on top, with every object's zone."""

    def __init__(self, boundary, cons):
        self.cons = cons
        self.poly = affine_transform(to_polygon(boundary), TO_FRAME[cons.street_side])
        street, side = street_and_side_lines(self.poly, "top")
        self.zones = {t: _zone(self.poly, street, side, *cons.edge[t]) for t in PLACE_ORDER}
        b = self.poly.bounds
        self.step = max(0.5, max(b[2] - b[0], b[3] - b[1]) / 50)

    def back(self, geom):
        return affine_transform(geom, FROM_FRAME[self.cons.street_side])


def _output(obj, geom=None, note="", size=None):
    w, l = size or (obj["width"], obj["length"])
    rotated = False
    if geom is not None:
        bx = geom.bounds
        rotated = abs(w - l) > 1e-9 and abs((bx[2] - bx[0]) - w) > 1e-6
    return {
        "type": obj["type"],
        "width": round(w, 2),
        "length": round(l, 2),
        "placed": geom is not None,
        "polygon": [[round(x, 3), round(y, 3)] for x, y in list(geom.exterior.coords)[:-1]] if geom is not None else None,
        "rotated": rotated,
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
            geom = _best_position(obj["type"], obj["width"], obj["length"], zone, placed,
                                  frame.cons, strategy, frame.poly.bounds, align, frame.step)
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
            geom = _best_position("green", w, l, zone, others, frame.cons, strategy,
                                  frame.poly.bounds, align, frame.step)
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
            size = p.get("size")
            if size is not None and frame.cons.street_side in ("left", "right"):
                size = (size[1], size[0])  # frame was turned 90 degrees
            result.append(_output(p["obj"], frame.back(p["geom"]), p.get("note", ""), size))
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
        _output(p["obj"], frame.back(p["geom"])) if p["geom"] is not None
        else _output(p["obj"], note="Талбайд багтсангүй")
        for p in sorted(placed, key=lambda p: PLACE_ORDER[p["type"]])
    ]
