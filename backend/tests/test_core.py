"""
Automatic tests. Run from the backend folder:   pytest -q
"""
from math import atan2, cos, hypot, radians, sin

import pytest
from fastapi.testclient import TestClient
from shapely.geometry import LineString, Polygon

from app import ai_client, database, rag
from app.compliance import check_compliance
from app.entrances import plan_entrances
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


def test_yard_features_reserve_vehicle_access_and_size_irrigation():
    boundary = rectangle(42, 36)
    red_line = [[-2, 3], [44, 3]]
    request = {"boundary": boundary, "red_line": red_line, "vehicle_count": 2, "fill_open_space": True,
               "objects": [{"type": kind, "width": w, "length": l} for kind, w, l in
                           [("house", 8, 10), ("green", 8, 8), ("garden", 5, 8), ("greenhouse", 3, 6)]],
               "infrastructure": {"water": "delivery", "irrigation_rate": 4, "storage_days": 2}}
    response = client.post("/api/layouts/generate", json=request)
    assert response.status_code == 200
    data = response.json()
    assert data["red_line"] == red_line
    assert {gate["kind"] for gate in data["entrances"]["gates"]} == {"vehicle", "pedestrian"}
    for layout in data["layouts"]:
        placed = {obj["type"]: obj for obj in layout["objects"] if obj["placed"]}
        assert {"tank", "waste", "playground", "basketball"} <= placed.keys()
        parking = placed["parking"]
        assert parking["vehicles"] == layout["metrics"]["parking_spaces"] == 2
        driveway = Polygon(parking["drive"])
        assert driveway.is_valid and Polygon(boundary).covers(driveway)
        assert all(driveway.intersection(Polygon(obj["polygon"])).area < .01 for obj in placed.values())
        house = Polygon(placed["house"]["polygon"])
        assert house.distance(LineString(red_line)) >= 4.99
        assert house.bounds[1] > red_line[0][1]
        assert layout["infrastructure"]["liters_per_day"] == 232
        assert layout["infrastructure"]["storage_liters"] == 464


def test_vehicle_count_zero_uses_only_pedestrian_gate_and_unverified_red_line():
    r = client.post("/api/layouts/generate", json={"boundary": rectangle(22, 28), "vehicle_count": 0,
                                                   "objects": OBJECTS})
    assert r.status_code == 200
    data = r.json()
    assert [gate["kind"] for gate in data["entrances"]["gates"]] == ["pedestrian"]
    for layout in data["layouts"]:
        assert "parking" not in {obj["type"] for obj in layout["objects"]}
        assert next(item for item in layout["compliance"] if item["rule_id"] == "R1")["status"] == "not_checked"


def test_basketball_is_reported_when_the_court_does_not_fit():
    base = {"objects": [], "vehicle_count": 0, "fill_open_space": True, "rules_mode": "custom",
            "exclude_suggestions": ["waste", "playground"]}
    for width, length, fits in ((12, 16, True), (8, 12, False)):
        r = client.post("/api/layouts/generate", json={**base, "boundary": rectangle(width, length)})
        assert r.status_code == 200
        for layout in r.json()["layouts"]:
            obj, = layout["objects"]
            assert obj["type"] == "basketball"
            assert obj["suggested"] and obj["placed"] == fits
            assert bool(obj["note"]) != fits
            assert layout["metrics"]["requested_count"] == 0
    removed = client.post("/api/layouts/generate", json={**base, "boundary": rectangle(20, 20),
                          "objects": [{"type": "hoop", "width": 4, "length": 6}]})
    assert removed.status_code == 422


@pytest.mark.parametrize("reverse", [False, True])
def test_gates_follow_frontage_and_keep_separate_approaches(reverse):
    plot = rectangle(22, 30)
    if reverse:
        plot.reverse()
    result = plan_entrances(plot, "bottom", [5, 30])
    assert result["status"] == "placed"
    gates = {gate["kind"]: gate for gate in result["gates"]}
    assert gates["vehicle"]["point"] == pytest.approx([5, 30])
    for kind, width in [("vehicle", 3.5), ("pedestrian", 1.0)]:
        gate = gates[kind]
        opening = LineString([gate["start"], gate["end"]])
        assert opening.length == pytest.approx(width, abs=0.002)
        assert to_polygon(plot).boundary.covers(opening)
        assert to_polygon(plot).covers(Polygon(gate["clearance"]))
    assert Polygon(gates["vehicle"]["clearance"]).disjoint(Polygon(gates["pedestrian"]["clearance"]))


def test_gates_require_an_approach_inside_the_plot():
    result = plan_entrances(rectangle(20, 2), "top")
    assert result["status"] == "short_frontage"
    assert result["gates"] == []


def test_unanchored_gate_prefers_the_street_frontage_over_the_short_corner():
    plot = [[0, 0], [28, 0], [38, 40], [36, 48], [1, 48]]
    result = plan_entrances(plot, "right")
    assert {tuple(gate["edge"]) for gate in result["gates"]} == {(2, 3)}


def test_layouts_align_to_the_slanted_gate_edge_and_keep_the_cadastral_polygon():
    angle = radians(17)
    plot = [[round(x * cos(angle) - y * sin(angle), 3), round(x * sin(angle) + y * cos(angle), 3)]
            for x, y in [(0, 0), (28, 0), (28, 34), (24, 38), (0, 38)]]
    body = {"boundary": plot, "street_side": "top", "objects": OBJECTS}
    response = client.post("/api/layouts/generate", json=body)
    assert response.status_code == 200
    data = response.json()
    assert data["boundary"] == plot
    gate = next(gate for gate in data["entrances"]["gates"] if gate["kind"] == "vehicle")
    assert gate["edge"] == [1, 2]
    x, y = plot[1]
    bearing = atan2(y, x)
    approaches = [Polygon(gate["clearance"]) for gate in data["entrances"]["gates"]]
    for layout in data["layouts"]:
        metrics = layout["metrics"]
        assert metrics["is_valid"]
        assert metrics["placed_count"] == len(OBJECTS)
        assert metrics["house_to_street_m"] >= 4.99
        for obj in layout["objects"]:
            polygon = Polygon(obj["polygon"])
            assert all(polygon.intersection(approach).area < .01 for approach in approaches)
            a, b = obj["polygon"][:2]
            dx, dy = b[0] - a[0], b[1] - a[1]
            assert abs(sin(2 * (atan2(dy, dx) - bearing))) < 2e-3
            assert abs(sin(2 * (radians(obj["rotation_deg"]) - bearing))) < 2e-3
            if obj["type"] == "house":
                assert min(abs(hypot(dx, dy) - dimension) for dimension in (obj["width"], obj["length"])) < .01


@pytest.mark.parametrize("side", ["bottom", "right", "left"])
def test_ger_prefers_north_with_side_or_southern_street(side):
    ger = {"type": "ger", "width": 5, "length": 5}
    for layout in generate_layouts(rectangle(25, 35), [ger], Constraints(street_side=side)):
        assert Polygon(layout["objects"][0]["polygon"]).centroid.y <= 6


def test_optional_toilet_respects_dwellings_and_keeps_external_rules_unverified():
    payload = {"boundary": rectangle(32, 36), "street_side": "bottom", "objects": [
        {"type": "house", "width": 8, "length": 8}, {"type": "ger", "width": 5, "length": 5},
    ]}
    result = client.post("/api/layouts/generate", json=payload).json()
    assert all("R13" not in {item["rule_id"] for item in layout["compliance"]} for layout in result["layouts"])

    payload["objects"].append({"type": "toilet", "width": 1.2, "length": 1.5})
    result = client.post("/api/layouts/generate", json=payload).json()
    for layout in result["layouts"]:
        objects = {item["type"]: Polygon(item["polygon"]) for item in layout["objects"]}
        toilet = objects["toilet"]
        assert min(toilet.distance(objects[kind]) for kind in ("house", "ger")) >= 8 - .002
        assert all(obj.intersection(Polygon(gate["clearance"])).area < 1e-6
                   for obj in objects.values() for gate in result["entrances"]["gates"])
        statuses = {item["rule_id"]: item["status"] for item in layout["compliance"]}
        assert statuses["R13"] == "pass"
        assert statuses["R14"] == "not_checked"


def test_fit_options_depend_on_shape_and_commit_to_a_joint_layout():
    large = client.post("/api/layouts/fit", json={"boundary": rectangle(25, 32)}).json()
    narrow = client.post("/api/layouts/fit", json={"boundary": rectangle(8, 100)}).json()
    assert large["land_area"] == narrow["land_area"] == 800
    assert large["building_cap_m2"] == large["green_min_m2"] == 240
    assert large["options"]["house"][-1]["area_m2"] == 130
    assert narrow["options"]["house"] == []

    payload = {"boundary": rectangle(25, 32), "objects": [OBJECTS[1], OBJECTS[2]]}
    sizes = client.post("/api/layouts/fit", json=payload).json()
    house_size = sizes["options"]["house"][-1]
    payload["objects"].append({"type": "house", **house_size})
    result = client.post("/api/layouts/generate", json=payload).json()
    assert any(all(obj["placed"] for obj in layout["objects"]) for layout in result["layouts"])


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
