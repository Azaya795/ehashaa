"""
Automatic tests. Run from the backend folder:   pytest -q
"""
import pytest
from fastapi.testclient import TestClient
from shapely.geometry import Polygon

from app import ai_client, database, rag
from app.compliance import check_compliance
from app.image_utils import meters_per_pixel, pixels_to_meters
from app.layout_generator import generate_layouts
from app.main import app
from app.metrics import compute_metrics, rule_score
from app.plot_utils import PlotError, load_samples, rectangle, street_and_side_lines, to_polygon
from app.regulations import Constraints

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


@pytest.mark.parametrize("side", ["top", "bottom", "left", "right"])
def test_street_edges_found_on_every_side(side):
    street, other = street_and_side_lines(to_polygon(rectangle(20, 30)), side)
    assert street.length == pytest.approx(20 if side in ("top", "bottom") else 30)
    assert other.length == pytest.approx(100 - street.length)


@pytest.mark.parametrize("side", ["top", "bottom", "left", "right"])
@pytest.mark.parametrize("sample", load_samples(), ids=lambda s: s["id"])
def test_layouts_valid_and_follow_norms(sample, side):
    boundary = sample["boundary"]
    plot = Polygon(boundary)
    cons = Constraints(street_side=side)
    for layout in generate_layouts(boundary, OBJECTS, cons):
        m = compute_metrics(boundary, layout["objects"], cons)
        assert m["is_valid"], (layout["id"], m)
        items, summary = check_compliance(m, layout["objects"])
        # Whatever WAS placed must satisfy the distance rules R1-R5.
        for item in items:
            if item["rule_id"] in ("R1", "R2", "R3", "R4", "R5") and item["status"] == "fail":
                assert "байрлаагүй" in item["actual"], item
        assert 0 <= rule_score(m, summary) <= 100
        for o in layout["objects"]:
            if o["placed"]:
                assert plot.buffer(0.01).contains(Polygon(o["polygon"]))


def test_house_is_5m_from_street_in_standard_mode():
    cons = Constraints(street_side="top")
    for layout in generate_layouts(rectangle(25, 35), OBJECTS, cons):
        m = compute_metrics(rectangle(25, 35), layout["objects"], cons)
        assert m["house_to_street_m"] >= 5 - 0.01
        assert m["house_to_neighbor_m"] >= 3 - 0.01


def test_green_grows_towards_30_percent():
    cons = Constraints()
    layout = generate_layouts(rectangle(30, 40), OBJECTS, cons)[0]
    m = compute_metrics(rectangle(30, 40), layout["objects"], cons)
    assert m["green_pct"] >= 30


def test_object_too_big_is_reported_not_crashing():
    layouts = generate_layouts(rectangle(10, 10), [{"type": "house", "width": 50, "length": 50}], Constraints())
    assert layouts[0]["objects"][0]["placed"] is False


def test_metrics_detect_overlap():
    objs = [
        {"type": "house", "width": 10, "length": 10, "placed": True, "polygon": [[0, 0], [10, 0], [10, 10], [0, 10]]},
        {"type": "garage", "width": 4, "length": 6, "placed": True, "polygon": [[5, 5], [9, 5], [9, 11], [5, 11]]},
    ]
    m = compute_metrics(rectangle(20, 30), objs, Constraints())
    assert m["overlap_count"] == 1
    assert m["is_valid"] is False


def test_api_generate_with_norms():
    r = client.post("/api/layouts/generate", json={"boundary": rectangle(20, 30), "objects": OBJECTS,
                                                   "street_side": "left"})
    assert r.status_code == 200
    data = r.json()
    assert data["land_area"] == 600
    assert len(data["layouts"]) == 3
    assert sorted(l["rank"] for l in data["layouts"]) == [1, 2, 3]
    assert "house" in data["buildable_zones"]
    for l in data["layouts"]:
        assert l["explanation"]["source"] == "template"
        assert {c["rule_id"] for c in l["compliance"]} >= {"R1", "R6", "R7"}


def test_api_ai_failure_falls_back_to_template(monkeypatch):
    def broken(*args, **kwargs):
        raise ai_client.AIError("no network")
    monkeypatch.setattr(ai_client, "ask_json", broken)
    r = client.post("/api/layouts/generate?use_ai=true", json={"boundary": rectangle(20, 30), "objects": OBJECTS})
    assert r.status_code == 200
    assert all(l["explanation"]["source"] == "template" for l in r.json()["layouts"])


def test_api_ai_answer_is_used(monkeypatch):
    fake = {"overall": "B сайн (R7)", "layouts": [{"id": "A", "summary": "a", "pros": ["p"], "cons": ["c"],
                                                   "suggestions": ["s"], "rules": ["R7", "R99"]}]}
    monkeypatch.setattr(ai_client, "ask_json", lambda *a, **k: ("claude", fake))
    data = client.post("/api/layouts/generate?use_ai=true",
                       json={"boundary": rectangle(20, 30), "objects": OBJECTS}).json()
    a = next(l for l in data["layouts"] if l["id"] == "A")
    assert a["explanation"]["source"] == "claude"
    assert a["explanation"]["rules"] == ["R7"]  # unknown rule ids are dropped
    assert data["overall"]["source"] == "claude"


def test_api_bad_boundary():
    r = client.post("/api/layouts/generate", json={"boundary": [[0, 0], [10, 10], [10, 0], [0, 10]], "objects": OBJECTS})
    assert r.status_code == 400


def test_from_pixels_returns_offset_for_image_overlay():
    r = client.post("/api/boundary/from-pixels", json={
        "points": [[100, 100], [300, 100], [300, 400], [100, 400]],
        "calibration_p1": [0, 0], "calibration_p2": [100, 0], "calibration_distance_m": 10})
    data = r.json()
    assert data["area"] == pytest.approx(600)
    assert data["image_offset_m"] == [10, 10]


@pytest.mark.skipif(not rag.INDEX_PATH.exists(), reason="regulation index not built")
def test_regulation_search_finds_red_line_rule():
    hits = rag.search("Байшинг гудамжны улаан шугамаас хэдэн метрт барих вэ", k=3)
    assert any("улаан шугамаас 5" in h["text"] for h in hits)


def test_explain_endpoint_uses_ai(monkeypatch):
    data = client.post("/api/layouts/generate", json={"boundary": rectangle(20, 30), "objects": OBJECTS}).json()
    fake = {"overall": "ok", "layouts": [{"id": "B", "summary": "b", "pros": [], "cons": [], "suggestions": [], "rules": []}]}
    monkeypatch.setattr(ai_client, "ask_json", lambda *a, **k: ("claude", fake))
    out = client.post("/api/layouts/explain", json=data).json()
    assert out["overall"] == {"text": "ok", "source": "claude"}
    assert out["explanations"]["B"]["source"] == "claude"
    assert out["explanations"]["A"]["source"] == "template"


def test_house_fits_narrow_l_shape_arm():
    """Regression: a 10 m house must be found in a ~10.05 m wide buildable strip (grid snap)."""
    from app.layout_generator import generate_layouts
    from app.regulations import Constraints
    pts = [[0.1, 0.0], [0.0, 34.2], [16.15, 34.3], [16.3, 18.3], [30.3, 18.0], [30.3, 0.0]]
    for side in ("top", "left"):
        layouts = generate_layouts(pts, [{"type": "house", "width": 10, "length": 12}], Constraints(street_side=side))
        assert any(o["placed"] for l in layouts for o in l["objects"] if o["type"] == "house")
