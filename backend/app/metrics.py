"""
Layout measurements + transparent RULE-BASED score (Member 3).

The rule_score below is a hand-written formula, NOT a trained model.
The trained ML model lives in app/ml/ and is reported separately.
Compliance with Mongolian norms is checked in app/compliance.py.
"""
from itertools import combinations

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from .plot_utils import street_and_side_lines, to_polygon
from .regulations import BUILDINGS, Constraints
TOL = 0.01  # 1 cm tolerance: coordinates are rounded to millimetres in the API


def _south_open(house, plot, others):
    """Free distance in front of the house's SOUTH side (north is up, so south = +y)."""
    center = house.centroid
    far_south = max(house.bounds[3], plot.bounds[3]) + 1
    centerline = LineString([center, (center.x, far_south)])
    south_wall = centerline.intersection(house).bounds[3]
    ray = LineString([(center.x, south_wall), (center.x, far_south)])
    fence = ray.intersection(plot.boundary)
    if fence.is_empty:
        return 0.0
    obstructions = [ray.intersection(geom) for geom in others]
    end = min([fence.bounds[1], *(hit.bounds[1] for hit in obstructions if not hit.is_empty)])
    return max(0.0, end - south_wall)


def _south_facade(house):
    """How far the main facade turns away from due south, and how much of the long side it uses."""
    if house is None:
        return {"house_south_deviation_deg": None, "house_south_facade_ratio": None}
    angle = house.get("rotation_deg", 0.0)
    facade, depth = (house["length"], house["width"]) if house.get("rotated") else (house["width"], house["length"])
    return {"house_south_deviation_deg": round(abs((angle + 45) % 90 - 45), 1),
            "house_south_facade_ratio": round(facade / max(facade, depth), 2)}


def compute_metrics(boundary, objects, cons: Constraints):
    plot = to_polygon(boundary)
    land = plot.area
    street_lines, side_lines = street_and_side_lines(plot, cons.street_side, cons.frontage)
    setback_line = LineString(cons.red_line) if cons.red_line else street_lines

    placed = [o for o in objects if o["placed"]]
    geoms = [(o["type"], Polygon(o["polygon"])) for o in placed]
    drives = [Polygon(o["drive"]) for o in placed if o.get("drive")]

    def area_of(types):
        return sum(g.area for t, g in geoms if t in types)

    occupied = unary_union([*(g for _, g in geoms), *drives]).intersection(plot).area if geoms else 0.0

    overlap_count = spacing_violations = 0
    gaps = []
    for (ta, a), (tb, b) in combinations(geoms, 2):
        if a.intersection(b).area > 0.01:
            overlap_count += 1
            continue
        d = a.distance(b)
        gaps.append(d)
        if d < cons.pair_gap(ta, tb) - TOL:
            spacing_violations += 1

    boundary_violations = sum(1 for _, g in geoms if not plot.buffer(TOL).contains(g))

    def first(kind):
        return next((g for t, g in geoms if t == kind), None)

    def dist(g, lines):
        return round(g.distance(lines), 2) if g is not None and not lines.is_empty else None

    house, garage, parking = first("house"), first("garage"), first("parking")
    toilet, well = first("toilet"), first("well")
    house_obj = next((o for o in placed if o["type"] == "house"), None)
    neighbors = unary_union([Polygon(p) for p in cons.neighbors]) if cons.neighbors else None
    gate = Point(cons.vehicle_gate) if cons.vehicle_gate else None
    dwellings = [g for t, g in geoms if t in ("house", "ger")]
    requested = sum(not obj.get("suggested") for obj in objects)
    placed_requested = sum(not obj.get("suggested") for obj in placed)
    sun_blockers = [g for t, g in geoms if t in ("garage", "parking") or (t == "house" and g is not house)]

    m = {
        "land_area": round(land, 2),
        "building_area": round(area_of(BUILDINGS), 2),
        "parking_area": round(area_of(("parking",)), 2),
        "green_area": round(area_of(("green",)), 2),
        "occupied_area": round(occupied, 2),
        "open_area": round(land - occupied, 2),
        "utilization_pct": round(100 * occupied / land, 1),
        "building_coverage_pct": round(100 * area_of(BUILDINGS) / land, 1),
        "green_pct": round(100 * area_of(("green",)) / land, 1),
        "open_area_pct": round(100 * (land - occupied) / land, 1),
        "requested_count": requested,
        "placed_count": placed_requested,
        "suggested_count": len(placed) - placed_requested,
        "placed_ratio": round(placed_requested / requested, 3) if requested else float(bool(placed)),
        "overlap_count": overlap_count,
        "boundary_violations": boundary_violations,
        "spacing_violations": spacing_violations,
        "min_gap_m": round(min(gaps), 2) if gaps else None,
        "house_to_street_m": dist(house, setback_line),
        "house_to_neighbor_m": dist(house, side_lines),
        "garage_to_street_m": dist(garage, setback_line),
        "garage_to_neighbor_m": dist(garage, side_lines),
        "garage_to_house_m": round(garage.distance(house), 2) if garage is not None and house is not None else None,
        "parking_to_street_m": dist(parking, street_lines),
        "toilet_to_dwelling_m": round(min(toilet.distance(g) for g in dwellings), 2) if toilet is not None and dwellings else None,
        "toilet_to_well_m": round(toilet.distance(well), 2) if toilet is not None and well is not None else None,
        "house_to_neighbor_building_m": round(house.distance(neighbors), 2)
        if house is not None and neighbors is not None else None,
        "parking_to_gate_m": round(parking.distance(gate), 2) if parking is not None and gate is not None else None,
        **_south_facade(house_obj),
        "house_south_open_m": round(_south_open(house, plot, sun_blockers), 2) if house is not None else None,
    }
    m["is_valid"] = overlap_count == 0 and boundary_violations == 0 and spacing_violations == 0
    m["requested_types"] = sorted({o["type"] for o in objects})
    return m


def rule_score(m, compliance_summary):
    """
    Transparent 0-100 score. Each part is explained so anyone can check it:
      30 pts  all requested objects were placed
      30 pts  share of checkable Mongolian-norm rules that PASS (app/compliance.py)
      10 pts  green area >= 30 % of the land (rule R7)
      10 pts  parking close to the street (short driveway)
      10 pts  open space south of the house, up to 10 m (sunlight, rule R9)
      10 pts  no overlaps / outside-plot objects / spacing problems
    Penalties: -15 per overlap, -15 per object outside the plot, -5 per spacing problem.
    """
    s = 30 * m["placed_ratio"]

    checked = compliance_summary["passed"] + compliance_summary["failed"]
    s += 30 * (compliance_summary["passed"] / checked if checked else 1.0)

    s += 10 * min(m["green_pct"] / 30, 1.0)

    if "parking" in m["requested_types"]:
        d = m["parking_to_street_m"]
        s += 10 * max(0.0, 1 - d / 15) if d is not None else 0
    else:
        s += 10

    d = m["house_south_open_m"]
    s += 10 * min(d / 10, 1.0) if d is not None else 0

    if m["is_valid"]:
        s += 10
    s -= 15 * m["overlap_count"] + 15 * m["boundary_violations"] + 5 * m["spacing_violations"]
    return round(max(0.0, min(100.0, s)), 1)
