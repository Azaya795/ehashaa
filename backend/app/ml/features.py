"""
Feature extraction for the ML model (Member 3).

A "feature" is one number that describes a layout. The model only sees
these numbers, never the picture.
"""
FEATURE_NAMES = [
    "land_area",
    "utilization_pct",
    "building_coverage_pct",
    "green_pct",
    "open_area_pct",
    "placed_ratio",
    "overlap_count",
    "boundary_violations",
    "spacing_violations",
    "min_gap_m",
    "house_to_street_m",
    "house_to_neighbor_m",
    "garage_to_house_m",
    "parking_to_street_m",
    "house_south_open_m",
    "house_south_deviation_deg",  # 0 = the main facade looks exactly south
    "house_south_facade_ratio",   # 1 = the long side of the house looks south
    "toilet_to_dwelling_m",
    "toilet_to_well_m",
    "parking_to_gate_m",
    "norm_fail_count",   # how many Mongolian-norm rules FAIL (app/compliance.py)
]

MISSING = -1.0  # used when a value does not exist (e.g. no garage requested)


def extract_features(metrics):
    """metrics dict (from app.metrics.compute_metrics) -> list of numbers."""
    row = []
    for name in FEATURE_NAMES:
        value = metrics.get(name)
        row.append(MISSING if value is None else float(value))
    return row
