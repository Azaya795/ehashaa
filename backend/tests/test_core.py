"""
Automatic tests. Run from the backend folder:   pytest -q
"""
import pytest
from fastapi.testclient import TestClient
from shapely.geometry import Polygon

from app.image_utils import meters_per_pixel, pixels_to_meters
from app.layout_generator import generate_layouts
from app import database
from app.main import app
from app.metrics import compute_metrics, rule_score
from app.plot_utils import PlotError, load_samples, rectangle, to_polygon

OBJECTS = [
    {"type": "house", "width": 10, "length": 12},
    {"type": "garage", "width": 4, "length": 6},
    {"type": "parking", "width": 5, "length": 5},
    {"type": "green", "width": 8, "length": 8},
]
client = TestClient(app)


@pytest.fixture(autouse=True)
def temp_database(tmp_path, monkeypatch):
    """Tests write to a temporary database, not the real smartplot.db."""
    monkeypatch.setattr(database, "DB_PATH", tmp_path / "test.db")


def test_rectangle_area():
    assert to_polygon(rectangle(20, 30)).area == 600


def test_self_intersecting_boundary_rejected():
    with pytest.raises(PlotError):
        to_polygon([[0, 0], [10, 10], [10, 0], [0, 10]])  # "bow-tie" shape


def test_calibration():
    scale = meters_per_pixel([0, 0], [100, 0], 20)  # 100 px = 20 m
    assert scale == pytest.approx(0.2)
    assert pixels_to_meters([[50, 100]], scale) == [[10, 20]]


@pytest.mark.parametrize("sample", load_samples(), ids=lambda s: s["id"])
def test_layouts_are_valid_on_every_sample(sample):
    boundary = sample["boundary"]
    plot = Polygon(boundary)
    layouts = generate_layouts(boundary, OBJECTS, min_spacing=2, setback=1.5)
    assert [l["id"] for l in layouts] == ["A", "B", "C"]
    for layout in layouts:
        m = compute_metrics(boundary, layout["objects"], 2)
        assert m["overlap_count"] == 0
        assert m["boundary_violations"] == 0
        assert m["spacing_violations"] == 0
        assert 0 <= rule_score(m) <= 100
        for o in layout["objects"]:
            if o["placed"]:
                assert plot.buffer(1e-6).contains(Polygon(o["polygon"]))


def test_object_too_big_is_reported_not_crashing():
    layouts = generate_layouts(rectangle(10, 10), [{"type": "house", "width": 50, "length": 50}])
    assert layouts[0]["objects"][0]["placed"] is False


def test_metrics_detect_overlap():
    objs = [
        {"type": "house", "width": 10, "length": 10, "placed": True, "polygon": [[0, 0], [10, 0], [10, 10], [0, 10]]},
        {"type": "garage", "width": 4, "length": 6, "placed": True, "polygon": [[5, 5], [9, 5], [9, 11], [5, 11]]},
    ]
    m = compute_metrics(rectangle(20, 30), objs, 2)
    assert m["overlap_count"] == 1
    assert m["is_valid"] is False


def test_api_generate():
    r = client.post("/api/layouts/generate", json={"boundary": rectangle(20, 30), "objects": OBJECTS})
    assert r.status_code == 200
    data = r.json()
    assert data["land_area"] == 600
    assert len(data["layouts"]) == 3
    assert sorted(l["rank"] for l in data["layouts"]) == [1, 2, 3]
    assert all(l["explanation"]["source"] in ("gemini", "template") for l in data["layouts"])


def test_api_bad_boundary():
    r = client.post("/api/layouts/generate", json={"boundary": [[0, 0], [10, 10], [10, 0], [0, 10]], "objects": OBJECTS})
    assert r.status_code == 400
