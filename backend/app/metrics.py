"""
Layout measurements + transparent RULE-BASED score (Member 3).

The rule_score below is a hand-written formula, NOT a trained model.
The trained ML model lives in app/ml/ and is reported separately.
"""
from itertools import combinations

from shapely.geometry import Polygon
from shapely.ops import unary_union

from .plot_utils import to_polygon

BUILDING_TYPES = ("house", "garage")
EPS = 1e-6


def compute_metrics(boundary, objects, min_spacing):
    plot = to_polygon(boundary)
    land = plot.area
    street_y = plot.bounds[1]  # top side = street

    placed = [o for o in objects if o["placed"]]
    geoms = [(o["type"], Polygon(o["polygon"])) for o in placed]

    def area_of(types):
        return sum(g.area for t, g in geoms if t in types)

    occupied = unary_union([g for _, g in geoms]).intersection(plot).area if geoms else 0.0

    overlap_count = spacing_violations = 0
    gaps = []
    for (_, a), (_, b) in combinations(geoms, 2):
        if a.intersection(b).area > 0.01:
            overlap_count += 1
            continue
        d = a.distance(b)
        gaps.append(d)
        if d < min_spacing - EPS:
            spacing_violations += 1

    boundary_violations = sum(1 for _, g in geoms if not plot.buffer(EPS).contains(g))

    def first(kind):
        return next((g for t, g in geoms if t == kind), None)

    house, garage, parking = first("house"), first("garage"), first("parking")
    requested = len(objects)

    m = {
        "land_area": round(land, 2),
        "building_area": round(area_of(BUILDING_TYPES), 2),
        "parking_area": round(area_of(("parking",)), 2),
        "green_area": round(area_of(("green",)), 2),
        "occupied_area": round(occupied, 2),
        "open_area": round(land - occupied, 2),
        "utilization_pct": round(100 * occupied / land, 1),
        "building_coverage_pct": round(100 * area_of(BUILDING_TYPES) / land, 1),
        "green_pct": round(100 * area_of(("green",)) / land, 1),
        "open_area_pct": round(100 * (land - occupied) / land, 1),
        "requested_count": requested,
        "placed_count": len(placed),
        "placed_ratio": round(len(placed) / requested, 3) if requested else 0.0,
        "overlap_count": overlap_count,
        "boundary_violations": boundary_violations,
        "spacing_violations": spacing_violations,
        "min_gap_m": round(min(gaps), 2) if gaps else None,
        "house_to_street_m": round(house.bounds[1] - street_y, 2) if house is not None else None,
        "garage_to_house_m": round(garage.distance(house), 2) if garage is not None and house is not None else None,
        "parking_to_street_m": round(parking.bounds[1] - street_y, 2) if parking is not None else None,
    }
    m["is_valid"] = overlap_count == 0 and boundary_violations == 0 and spacing_violations == 0
    m["requested_types"] = sorted({o["type"] for o in objects})
    return m


def rule_score(m):
    """
    Transparent 0-100 score. Each part is explained so anyone can check it:
      35 pts  all requested objects were placed
      20 pts  land utilization close to a 35-65 % "comfortable" band
      15 pts  green area >= 15 % of the land
      10 pts  garage close to the house (short walk)
      10 pts  parking close to the street (easy car access)
      10 pts  no rule violations at all
    Penalties: -15 per overlap, -15 per object outside the plot, -5 per spacing problem.
    """
    s = 35 * m["placed_ratio"]

    u = m["utilization_pct"]
    dist_from_band = 0 if 35 <= u <= 65 else min(abs(u - 35), abs(u - 65))
    s += 20 * max(0.0, 1 - dist_from_band / 35)

    s += 15 * min(m["green_pct"] / 15, 1.0)

    types = m["requested_types"]
    if "garage" in types:
        d = m["garage_to_house_m"]
        s += 10 * max(0.0, 1 - d / 15) if d is not None else 0
    else:
        s += 10
    if "parking" in types:
        d = m["parking_to_street_m"]
        s += 10 * max(0.0, 1 - d / 15) if d is not None else 0
    else:
        s += 10

    if m["is_valid"]:
        s += 10
    s -= 15 * m["overlap_count"] + 15 * m["boundary_violations"] + 5 * m["spacing_violations"]
    return round(max(0.0, min(100.0, s)), 1)
