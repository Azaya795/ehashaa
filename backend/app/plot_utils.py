"""
Land plot helpers (Member 2 - Data Engineer).

A plot boundary is a list of [x, y] points in meters.
"""
import json
from pathlib import Path

from shapely.geometry import Polygon

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "data" / "sample_plots"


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


def normalize(boundary):
    """Shift points so the smallest x and y become 0 (keeps shape and size)."""
    min_x = min(p[0] for p in boundary)
    min_y = min(p[1] for p in boundary)
    return [[round(p[0] - min_x, 3), round(p[1] - min_y, 3)] for p in boundary]


def rectangle(width, length):
    """A width x length rectangle plot. Top side (y=0) is the street side."""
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
