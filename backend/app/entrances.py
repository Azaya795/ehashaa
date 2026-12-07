"""Place two distinct openings on the selected frontage and reserve their approaches."""

from math import hypot, isfinite

from shapely.geometry import LineString, Point, Polygon

from .plot_utils import SIDE_VECTORS, to_polygon
from .regulations import Constraints


GATE_WIDTHS = {"vehicle": 3.5, "pedestrian": 1.0}
BETWEEN_GATES = 0.45
CORNER_MARGIN = 0.55
APPROACH_DEPTH = {"vehicle": 2.8, "pedestrian": 1.5}


def plan_entrances(boundary, street_side, hint=None, vehicle_count=None):
    polygon = to_polygon(boundary)
    usable = polygon.buffer(0.002)  # gate coordinates are rounded to millimeters
    outward_x, outward_y = SIDE_VECTORS[street_side]
    clockwise = not polygon.exterior.is_ccw
    orders = (("pedestrian",),) if vehicle_count == 0 else (("vehicle", "pedestrian"), ("pedestrian", "vehicle"))
    required = sum(GATE_WIDTHS[kind] for kind in orders[0]) + BETWEEN_GATES * (len(orders[0]) - 1)
    anchor = Point(hint) if hint and all(isfinite(value) for value in hint) else None

    choices = []
    for index, (ax, ay) in enumerate(boundary):
        bx, by = boundary[(index + 1) % len(boundary)]
        dx, dy = bx - ax, by - ay
        length = hypot(dx, dy)
        if length < required + 2 * CORNER_MARGIN:
            continue
        direction_x, direction_y = dx / length, dy / length
        nx, ny = direction_y, -direction_x
        if clockwise:
            nx, ny = -nx, -ny
        facing = nx * outward_x + ny * outward_y
        if facing < 0.50:
            continue
        line = LineString([(ax, ay), (bx, by)])
        preferred = line.project(anchor) if anchor is not None else 0.6 * length
        edge_start = CORNER_MARGIN
        edge_end = length - required - CORNER_MARGIN
        for order in orders:
            offset = next((sum(GATE_WIDTHS[g] + BETWEEN_GATES for g in order[:i]) + GATE_WIDTHS[kind] / 2
                           for i, kind in enumerate(order) if kind == "vehicle"), GATE_WIDTHS["pedestrian"] / 2)
            preferred_start = max(edge_start, min(preferred - offset, edge_end))
            for start in (preferred_start, edge_start, (edge_start + edge_end) / 2, edge_end):
                gates = _gate_pair(order, start, (ax, ay), (direction_x, direction_y),
                                   (nx, ny), [index + 1, (index + 1) % len(boundary) + 1])
                if not all(usable.covers(Polygon(gate["clearance"])) for gate in gates):
                    continue
                cost = abs(start + offset - preferred) + 5 * (1 - facing)
                if anchor is not None:
                    cost += anchor.distance(line)
                else:
                    frontage = ((ax + bx) * outward_x + (ay + by) * outward_y) / 2
                    # Keep the main frontage ahead of small chamfers when no road point anchors the gate.
                    cost -= frontage + .18 * length
                choices.append((cost, gates))

    if not choices:
        return {"status": "short_frontage", "gates": [],
                "required_edge_m": round(required + 2 * CORNER_MARGIN, 2)}
    return {"status": "placed", "gates": min(choices, key=lambda value: value[0])[1],
            "required_edge_m": round(required + 2 * CORNER_MARGIN, 2)}


def frontage_constraints(boundary, street_side, hint=None, vehicle_count=None, **options):
    """Plan the gates, then build the Constraints that keep their approaches free."""
    entrances = plan_entrances(boundary, street_side, hint, vehicle_count)
    vehicle = next((gate for gate in entrances["gates"] if gate["kind"] == "vehicle"), None)
    gate = vehicle or next(iter(entrances["gates"]), None)
    frontage = tuple(boundary[index - 1] for index in gate["edge"]) if gate else ()
    return entrances, Constraints(street_side=street_side, frontage=frontage,
                                  entrance_clearances=tuple(gate["clearance"] for gate in entrances["gates"]),
                                  vehicle_gate=tuple(vehicle["point"]) if vehicle else (), **options)


def _gate_pair(order, cursor, origin, direction, outward, edge):
    ax, ay = origin
    dx, dy = direction
    nx, ny = outward

    def point(distance, inset=0):
        return [round(ax + dx * distance - nx * inset, 3),
                round(ay + dy * distance - ny * inset, 3)]

    gates = []
    for kind in order:
        width = GATE_WIDTHS[kind]
        depth = APPROACH_DEPTH[kind]
        start, end = point(cursor), point(cursor + width)
        gates.append({"kind": kind, "width_m": width, "edge": edge,
                      "start": start, "end": end, "point": point(cursor + width / 2),
                      "clearance": [start, end, point(cursor + width, depth), point(cursor, depth)]})
        cursor += width + BETWEEN_GATES
    return gates
