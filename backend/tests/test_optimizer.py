"""Genetic algorithm, OpenStreetMap neighbours, team labeling tools and Supabase storage."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from shapely.geometry import Polygon

from app import cadastral, database, labeling
from app.entrances import frontage_constraints
from app.main import app
from app.ml import predictor
from app.ml.features import FEATURE_NAMES
from app.optimizer import REJECTED, LayoutProblem, creator, optimize_layouts
from app.plot_utils import rectangle

client = TestClient(app)
PLOTS = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(labeling.REAL_PLOTS.glob("osm_*.json"))]
OBJECTS = [{"type": "house", "width": 10, "length": 8}, {"type": "ger", "width": 5, "length": 5},
           {"type": "toilet", "width": 1.2, "length": 1.5},
           {"type": "parking", "width": 2.5, "length": 5.0, "vehicles": 1}]


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(predictor, "MODEL_PATH", tmp_path / "none.joblib")
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "LABELING"):
        monkeypatch.delenv(name, raising=False)


@pytest.mark.parametrize("plot", PLOTS[:6], ids=lambda p: p["id"])
def test_top3_on_real_plots_keep_every_hard_constraint(plot):
    _, cons = frontage_constraints(plot["boundary"], plot["street_side"], plot["gate_hint"], 1)
    layouts, info = optimize_layouts(plot["boundary"], OBJECTS, cons)
    assert [l["id"] for l in layouts] == ["A", "B", "C"]
    assert info["population"] == 50 and info["generations"] == 10 and info["rejected"] > 0
    for layout in layouts:
        assert layout["metrics"]["is_valid"]
        distance = layout["metrics"]["toilet_to_dwelling_m"]
        assert distance is None or distance >= 8 - .01
    positions = {json.dumps([o["polygon"] for o in l["objects"]]) for l in layouts}
    assert len(positions) == 3


def test_same_plot_gives_the_same_plans():
    _, cons = frontage_constraints(rectangle(22, 30), "top", None, 1)
    first, _ = optimize_layouts(rectangle(22, 30), OBJECTS, cons, generations=3)
    again, _ = optimize_layouts(rectangle(22, 30), OBJECTS, cons, generations=3)
    assert first == again


def test_layout_that_breaks_a_hard_constraint_gets_zero():
    _, cons = frontage_constraints(rectangle(22, 30), "top", None, 0)
    problem = LayoutProblem(rectangle(22, 30), OBJECTS[:2], cons)
    overlapping = creator.LayoutGenes([(6, 10, 16, 18), (8, 12, 13, 17)])
    archive = {}
    assert problem.evaluate([overlapping], archive) == 1
    assert overlapping.fitness.values == REJECTED and overlapping.fitness.values[-1] == 0
    assert not archive


def test_evolution_follows_the_trained_model(monkeypatch):
    """With a model that only likes open space south of the house, the house moves north."""
    monkeypatch.setattr(predictor, "predict", lambda metrics, digits=2: [
        1 + min(m["house_south_open_m"] or 0, 40) / 10 for m in metrics])
    _, cons = frontage_constraints(rectangle(22, 36), "bottom", None, 0)
    layouts, info = optimize_layouts(rectangle(22, 36), OBJECTS[:1], cons)
    assert info["best_score_history"][-1] >= info["best_score_history"][0]
    # 36 m deep plot, 3 m from the northern neighbour, 8 m deep house -> at most 25 m stay free
    assert layouts[0]["metrics"]["house_south_open_m"] > 24
    assert layouts[0]["ml_score"] >= layouts[1]["ml_score"] >= layouts[2]["ml_score"]


def test_house_keeps_6m_from_a_mapped_neighbour_building():
    neighbor = [[-6, 5], [-0.5, 5], [-0.5, 30], [-6, 30]]
    body = {"boundary": rectangle(26, 34), "vehicle_count": 0, "neighbors": [neighbor],
            "objects": [{"type": "house", "width": 10, "length": 8}]}
    data = client.post("/api/layouts/generate", json=body).json()
    for layout in data["layouts"]:
        assert layout["metrics"]["house_to_neighbor_building_m"] >= 5.99
        assert next(c for c in layout["compliance"] if c["rule_id"] == "R11")["status"] == "pass"
    bow_tie = [[0, 0], [5, 5], [5, 0], [0, 5]]
    assert client.post("/api/layouts/generate", json={**body, "neighbors": [bow_tie]}).status_code == 422


def test_toilet_keeps_25m_from_the_well():
    body = {"boundary": rectangle(25, 45), "vehicle_count": 0, "objects": [
        {"type": "toilet", "width": 1.2, "length": 1.5}, {"type": "well", "width": 1.5, "length": 1.5}]}
    for layout in client.post("/api/layouts/generate", json=body).json()["layouts"]:
        assert layout["metrics"]["toilet_to_well_m"] >= 25 - .01
        assert next(c for c in layout["compliance"] if c["rule_id"] == "R15")["status"] == "pass"


# ---------------------------------------------------------------- OpenStreetMap
def _osm(buildings):
    """Buildings given in UTM 48N meters -> OSM XML."""
    nodes, ways, number = [], [], 0
    for i, points in enumerate(buildings):
        lons, lats = cadastral.transform(32648, 4326, *zip(*points))
        refs = []
        for lon, lat in zip(lons, lats):
            number += 1
            refs.append(number)
            nodes.append(f'<node id="{number}" lon="{lon}" lat="{lat}"/>')
        refs.append(refs[0])
        ways.append(f'<way id="{i}">' + "".join(f'<nd ref="{r}"/>' for r in refs) + '<tag k="building" v="yes"/></way>')
    return f"<osm>{''.join(nodes)}{''.join(ways)}</osm>".encode()


def test_neighbour_buildings_skip_own_and_distant_ones():
    def square(x, y):
        return [(x, y), (x + 6, y), (x + 6, y + 6), (x, y + 6)]
    xml = _osm([square(640030, 5310010), square(640005, 5310005), square(640200, 5310010)])
    found = cadastral._neighbor_buildings(xml, 32648, (640000, 5310030), rectangle(25, 30))
    assert len(found) == 1
    assert Polygon(found[0]).bounds == pytest.approx((30, 14, 36, 20), abs=.05)


def test_plain_osm_api_is_used_when_overpass_is_busy(monkeypatch):
    request = httpx.Request("GET", "https://example.org")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: httpx.Response(504, request=request))
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(200, content=b"<osm/>", request=request))
    plot = {"lonlat": PLOTS[0]["lonlat"], "boundary": PLOTS[0]["boundary"], "metric_epsg": 32648, "origin_m": [0, 0]}
    assert cadastral.surroundings(plot) == {"access": {"status": "none", "source": cadastral.ROAD_SOURCE}, "neighbors": []}


# ---------------------------------------------------------------- labeling
def test_labeling_is_off_by_default():
    assert client.get("/api/labeling/raters").status_code == 403
    assert client.post("/api/labeling/ratings", json={"rater": 1, "layout_id": "L0001", "rating": 5}).status_code == 403


def test_rating_is_saved_in_the_raters_own_file(tmp_path, monkeypatch):
    monkeypatch.setenv("LABELING", "1")
    monkeypatch.setattr(labeling, "RATING_SET", tmp_path)
    path = tmp_path / "ratings_rater1.csv"
    path.write_text("layout_id,rating\nL0001,\nL0002,3\n")
    assert client.post("/api/labeling/ratings", json={"rater": 1, "layout_id": "L0001", "rating": 5}).json() == {"total": 2, "done": 2}
    assert path.read_text() == "layout_id,rating\nL0001,5\nL0002,3\n"
    assert client.post("/api/labeling/ratings", json={"rater": 1, "layout_id": "L0009", "rating": 5}).status_code == 404
    assert client.post("/api/labeling/ratings", json={"rater": 1, "layout_id": "L0001", "rating": 6}).status_code == 422


def test_rating_dataset_matches_the_model_features():
    with open(labeling.RATING_SET / "layouts_features.csv", encoding="utf-8") as f:
        header, *rows = f.read().splitlines()
    assert header.split(",")[4:] == FEATURE_NAMES
    assert len(rows) == 300 and len({row.split(",")[1] for row in rows}) == 15


# ---------------------------------------------------------------- Supabase
def test_supabase_receives_jsonb_and_failure_does_not_lose_the_plans(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://demo.supabase.co/")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "sb_secret_x")
    sent = {}

    def fake(method, url, **kwargs):
        sent.update(method=method, url=url, **kwargs)
        return httpx.Response(201, json=[{"id": 7}], request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "request", fake)
    response = {"land_area": 600.0, "layouts": [{"id": "A", "rank": 1}]}
    assert database.save_generation({"boundary": []}, response) == 7
    assert sent["url"] == "https://demo.supabase.co/rest/v1/generations"
    assert sent["json"]["response"] == response and sent["json"]["best_layout"] == "A"

    def broken(*args, **kwargs):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(httpx, "request", broken)
    body = {"boundary": rectangle(20, 30), "objects": [{"type": "house", "width": 8, "length": 8}]}
    assert client.post("/api/layouts/generate", json=body).status_code == 200
