"""
Land plot helpers (Member 2 - Data Engineer).

A plot boundary is a list of [x, y] points in meters (y grows DOWN).
"""
import json
from pathlib import Path

from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.geometry.polygon import orient

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "data" / "sample_plots"

# Direction that points TOWARDS the street, for each street side (y grows down).
SIDE_VECTORS = {"top": (0, -1), "bottom": (0, 1), "left": (-1, 0), "right": (1, 0)}


class PlotError(ValueError):
    """Raised when a boundary is not a usable land polygon."""


def to_polygon(boundary):
    """Convert [[x, y], ...] to a valid Shapely Polygon, or raise PlotError."""
    if len(boundary) < 3:
        raise PlotError("Boundary needs at least 3 points.")
    poly = Polygon(boundary)
    if not poly.is_valid:
        raise PlotError("Boundary lines cross each other. Re-draw the points in order around the plot.")
    if poly.area < 10:
        raise PlotError("Plot area is smaller than 10 m². Check the dimensions / calibration.")
    return poly


def street_and_side_lines(poly, street_side="top", frontage=None):
    """
    Split the plot fence into STREET edges and NEIGHBOUR (side) edges.
    The edge bearing the entrances also counts as frontage when one was chosen.
    """
    vx, vy = SIDE_VECTORS[street_side]
    ring = list(orient(poly, sign=1.0).exterior.coords)
    proj = [x * vx + y * vy for x, y in ring]
    extreme = max(proj)
    tol = max(1.0, 0.1 * (extreme - min(proj)))
    entrance_edge = LineString(frontage) if frontage else None

    street, side = [], []
    for (x1, y1), (x2, y2) in zip(ring[:-1], ring[1:]):
        dx, dy = x2 - x1, y2 - y1
        length = (dx * dx + dy * dy) ** 0.5
        if length < 1e-9:
            continue
        nx, ny = dy / length, -dx / length  # outward normal of a positively oriented ring
        mid = ((x1 + x2) / 2) * vx + ((y1 + y2) / 2) * vy
        facing = nx * vx + ny * vy > 0.7
        line = LineString([(x1, y1), (x2, y2)])
        is_frontage = entrance_edge is not None and line.equals(entrance_edge)
        (street if is_frontage or (facing and mid >= extreme - tol) else side).append(line)
    return MultiLineString(street), MultiLineString(side)


def normalize(boundary):
    """Shift points so the smallest x and y become 0 (keeps shape and size)."""
    min_x = min(p[0] for p in boundary)
    min_y = min(p[1] for p in boundary)
    return [[round(p[0] - min_x, 3), round(p[1] - min_y, 3)] for p in boundary]


def rectangle(width, length):
    """A width x length rectangle plot."""
    return [[0, 0], [width, 0], [width, length], [0, length]]


def plot_info(boundary):
    poly = to_polygon(boundary)
    min_x, min_y, max_x, max_y = poly.bounds
    return {
        "boundary": boundary,
        "area": round(poly.area, 2),
        "perimeter": round(poly.length, 2),
        "bbox_width": round(max_x - min_x, 2),
        "bbox_length": round(max_y - min_y, 2),
    }


def load_samples():
    """Read every SAMPLE plot JSON file from data/sample_plots/."""
    samples = []
    for path in sorted(SAMPLE_DIR.glob("*.json")):
        with open(path, encoding="utf-8") as f:
            samples.append(json.load(f))
    return samples
