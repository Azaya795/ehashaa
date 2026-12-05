"""
GEOMETRY / RULE-BASED layout generator (Members 1 + 2).

This is NOT machine learning. It is a search algorithm:
  1. Shrink the plot by the "setback" distance -> the buildable area.
  2. For each object (house first, then garage, parking, green):
       - try many positions on a grid, in 2 rotations,
       - sort the positions by a STRATEGY preference (e.g. "house near street"),
       - take the first position that is inside the buildable area and keeps
         at least `min_spacing` meters from every object already placed.
  3. Different strategies give different layout alternatives.

Coordinates: meters, y grows DOWN, the top side (small y) is the street.
"""
import math
import random

from shapely.geometry import box
from shapely.prepared import prep

from .plot_utils import to_polygon

PLACE_ORDER = {"house": 0, "garage": 1, "parking": 2, "green": 3}

STRATEGIES = [
    ("A", "house_front", "Байшин гудамжны талд, ногоон талбай ард"),
    ("B", "house_back", "Байшин ард, гараж/зогсоол гудамжны талд"),
    ("C", "side_cluster", "Барилгууд нэг талдаа, нөгөө тал нь ногоон"),
]


def _sorted_objects(objects):
    # Big, important things first: house, garage, parking, green.
    return sorted(objects, key=lambda o: (PLACE_ORDER[o["type"]], -o["width"] * o["length"]))


def _grid_candidates(inner, w, l, step):
    """All rectangles of size w x l (and rotated) whose corner is on the grid."""
    min_x, min_y, max_x, max_y = inner.bounds
    sizes = [(w, l, False)] if abs(w - l) < 1e-9 else [(w, l, False), (l, w, True)]
    out = []
    for cw, cl, rotated in sizes:
        x = min_x
        while x + cw <= max_x + 1e-9:
            y = min_y
            while y + cl <= max_y + 1e-9:
                out.append((box(x, y, x + cw, y + cl), rotated))
                y += step
            x += step
    return out


def _first_of(placed, kind):
    for o in placed:
        if o["type"] == kind:
            return o["_geom"]
    return None


def _cost(strategy, kind, rect, bounds, placed, align=0.5):
    """Smaller cost = more preferred position for this strategy.
    align = preferred horizontal position of the house (0 left, 0.5 center, 1 right)."""
    min_x, min_y, max_x, max_y = bounds
    W, H = max(max_x - min_x, 1e-9), max(max_y - min_y, 1e-9)
    c = rect.centroid
    nx, ny = (c.x - min_x) / W, (c.y - min_y) / H  # 0..1, ny=0 is the street
    diag = math.hypot(W, H)

    def near(other_kind):
        g = _first_of(placed, other_kind)
        return rect.distance(g) / diag if g is not None else 0.0

    if strategy == "house_front":
        table = {
            "house": ny + 0.3 * abs(nx - align),
            "garage": ny + 2 * near("house"),
            "parking": ny + near("garage"),
            "green": -ny,
        }
    elif strategy == "house_back":
        table = {
            "house": (1 - ny) + 0.3 * abs(nx - align),
            "garage": ny + 0.5 * near("house"),
            "parking": ny + near("garage"),
            "green": near("house") + 0.2 * abs(nx - 0.5),
        }
    else:  # side_cluster: buildings on one side (left, or right when align == 1)
        side = 1.0 if align == 1.0 else 0.0
        sx = abs(nx - side)  # 0 = on the building side
        table = {
            "house": sx + 0.5 * ny,
            "garage": sx + 2 * near("house"),
            "parking": sx + ny,
            "green": -sx,
        }
    return table[kind]


def _fits(rect, inner_prepared, placed, min_spacing):
    if not inner_prepared.contains(rect):
        return False
    return all(rect.distance(o["_geom"]) >= min_spacing - 1e-6 for o in placed)


def _to_output(obj, geom=None, rotated=False, note=""):
    return {
        "type": obj["type"],
        "width": obj["width"],
        "length": obj["length"],
        "placed": geom is not None,
        "polygon": [[round(x, 3), round(y, 3)] for x, y in list(geom.exterior.coords)[:-1]] if geom is not None else None,
        "rotated": rotated,
        "note": note,
    }


def _buildable_area(poly, setback):
    inner = poly.buffer(-setback, join_style="mitre") if setback > 0 else poly
    if inner.is_empty:
        return None
    if inner.geom_type == "MultiPolygon":  # keep the biggest piece
        inner = max(inner.geoms, key=lambda g: g.area)
    return inner


def _place_all(poly, inner, objects, strategy, min_spacing, align, green_early):
    """One greedy pass. Returns (number placed, output list)."""
    inner_p = prep(inner)
    step = max(0.5, max(inner.bounds[2] - inner.bounds[0], inner.bounds[3] - inner.bounds[1]) / 50)
    ordered = _sorted_objects(objects)
    if green_early:  # try the big green area right after the house
        ordered = ordered[:1] + [o for o in ordered[1:] if o["type"] == "green"] + \
                  [o for o in ordered[1:] if o["type"] != "green"]
    placed, result = [], []  # placed = objects with their Shapely geometry in "_geom"
    for obj in ordered:
        candidates = _grid_candidates(inner, obj["width"], obj["length"], step)
        candidates.sort(key=lambda c: _cost(strategy, obj["type"], c[0], poly.bounds, placed, align))
        chosen = next((c for c in candidates if _fits(c[0], inner_p, placed, min_spacing)), None)
        if chosen is None:
            result.append(_to_output(obj, note="Талбайд багтсангүй (хэмжээ эсвэл зайн дүрэм)"))
            continue
        geom, rotated = chosen
        placed.append({"type": obj["type"], "_geom": geom})
        result.append(_to_output(obj, geom, rotated))
    result.sort(key=lambda o: PLACE_ORDER[o["type"]])
    return len(placed), result


# Variations tried for every strategy: house centered / left / right,
# and placing the green area earlier. The first variation that places the
# MOST objects wins, so the strategy's main idea is kept when possible.
VARIANTS = [(0.5, False), (0.0, False), (1.0, False), (0.5, True), (0.0, True), (1.0, True)]


def generate_one(boundary, objects, strategy, min_spacing=2.0, setback=1.5):
    """Place all objects with one strategy. Returns a list of placed objects."""
    poly = to_polygon(boundary)
    inner = _buildable_area(poly, setback)
    if inner is None:
        return [_to_output(o, note="Setback хэт их тул барих талбай үлдсэнгүй") for o in objects]

    best_count, best = -1, None
    for align, green_early in VARIANTS:
        count, result = _place_all(poly, inner, objects, strategy, min_spacing, align, green_early)
        if count > best_count:
            best_count, best = count, result
        if count == len(objects):
            break  # everything fits - no need to try more
    return best


def generate_layouts(boundary, objects, min_spacing=2.0, setback=1.5):
    """Generate the 3 strategy alternatives A, B, C."""
    layouts = []
    for layout_id, strategy, label in STRATEGIES:
        layouts.append({
            "id": layout_id,
            "strategy": strategy,
            "strategy_label": label,
            "objects": generate_one(boundary, objects, strategy, min_spacing, setback),
        })
    return layouts


def generate_random(boundary, objects, rng: random.Random, min_spacing=2.0, setback=1.5, sloppiness=0.0):
    """
    Random layout, used ONLY to build the ML rating dataset (good + bad examples).
    sloppiness = probability that an object is dropped at a random spot
    while IGNORING the rules (creates overlaps / boundary problems on purpose).
    """
    poly = to_polygon(boundary)
    inner = _buildable_area(poly, setback) or poly
    inner_p = prep(inner)
    min_x, min_y, max_x, max_y = poly.bounds
    placed, result = [], []
    for obj in _sorted_objects(objects):
        w, l = obj["width"], obj["length"]
        rotated = rng.random() < 0.5
        if rotated:
            w, l = l, w
        geom = None
        if rng.random() < sloppiness:
            x = rng.uniform(min_x - w * 0.2, max(min_x, max_x - w * 0.8))
            y = rng.uniform(min_y - l * 0.2, max(min_y, max_y - l * 0.8))
            geom = box(x, y, x + w, y + l)
        else:
            for _ in range(300):
                x = rng.uniform(inner.bounds[0], max(inner.bounds[0], inner.bounds[2] - w))
                y = rng.uniform(inner.bounds[1], max(inner.bounds[1], inner.bounds[3] - l))
                cand = box(x, y, x + w, y + l)
                if _fits(cand, inner_p, placed, min_spacing):
                    geom = cand
                    break
        if geom is None:
            result.append(_to_output(obj, note="Талбайд багтсангүй"))
            continue
        placed.append({"type": obj["type"], "_geom": geom})
        result.append(_to_output(obj, geom, rotated))
    return result
