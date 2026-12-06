import pytest
from fastapi.testclient import TestClient
from shapely.geometry import LineString

from app.cadastral import _gate_candidate, _grade, _road_lines, coordinate_plot, slope_suitability
from app.main import app
from app.schemas import CadastralRequest


def test_utm_coordinates_keep_scale_and_north():
    data = CadastralRequest(epsg=32647, corners=[
        [532000, 5528000], [532040, 5528000], [532040, 5528025], [532000, 5528025],
    ], printed_area=1000)
    result = coordinate_plot(data)
    assert result["boundary"] == [[0, 25], [40, 25], [40, 0], [0, 0]]
    assert result["area"] == 1000
    assert result["area_difference_m2"] == 0
    lon, lat = result["lonlat"][0]
    assert 99 < lon < 100 and 49 < lat < 50


def test_coordinates_endpoint_keeps_a_fifth_corner():
    client = TestClient(app)
    corners = [[600000, 5289000], [600040, 5289000], [600040, 5289090],
               [600035, 5289100], [600000, 5289100]]
    payload = {"epsg": 32648, "corners": corners, "printed_area": 3975}
    response = client.post("/api/plots/coordinates", json=payload)
    assert response.status_code == 200
    assert response.json()["boundary"] == [[0, 100], [40, 100], [40, 10], [35, 0], [0, 0]]
    assert response.json()["area_difference_m2"] == 0
    assert client.post("/api/plots/coordinates", json={**payload, "corners": [*corners, corners[0]]}).status_code == 422


def test_a_plane_that_rises_with_easting_slopes_west():
    boundary = [[0, 0], [40, 0], [40, 20], [0, 20]]
    assert _grade(boundary, [1800, 1802, 1802, 1800]) == {
        "grade_pct": 5, "grade_deg": 2.9, "downhill_deg": 270,
    }
    assert _grade(boundary, [1800] * 4)["downhill_deg"] is None


def test_road_candidate_uses_a_facing_edge_away_from_corners():
    boundary = [[0, 0], [40, 0], [40, 20], [0, 20]]
    road = (LineString([(-5, -23), (50, -23)]), "42", {"highway": "track"})
    candidate = _gate_candidate(boundary, [road])
    assert candidate["edge"] == [1, 2]
    assert candidate["side"] == "top"
    assert candidate["distance_m"] == pytest.approx(23)
    assert 8 <= candidate["point"][0] <= 32
    assert _gate_candidate(boundary, [])["status"] == "none"


def test_openstreetmap_viewport_keeps_usable_pieces_of_a_long_road():
    xml = """<osm><node id="1" lon="99.1" lat="49.9"/><node id="2" lon="99.11" lat="49.9"/>
      <way id="42"><nd ref="999"/><nd ref="1"/><nd ref="2"/><nd ref="998"/>
      <tag k="highway" v="track"/></way></osm>"""
    result = _road_lines(xml, 32647, (500000, 5528000))
    assert len(result) == 1 and result[0][1] == "42"
    assert len(result[0][0].coords) == 2


def test_gate_on_a_slanted_edge_is_not_rejected_as_an_interior_crossing():
    boundary = [[49, 22], [46, 0], [0, 6], [3, 27]]
    road = (LineString([(-50, -67), (90, -69)]), "42", {"highway": "track"})
    assert _gate_candidate(boundary, [road])["edge"] == [2, 3]
def test_slope_suitability_flags_steep_land():
    assert [slope_suitability(grade) for grade in (0, 4, 9, 12, 20, 21)] == [
        "preferred", "suitable", "unsuitable", "very_unsuitable", "very_unsuitable", "above_range",
    ]


def test_local_cadastral_table_keeps_meters_without_geolocation():
    client = TestClient(app)
    body = {"epsg": "local", "corners": [[0, 0], [32, 0], [32, 24], [0, 24]], "printed_area": 768}
    result = client.post("/api/plots/coordinates", json=body).json()
    assert result["area"] == 768 and result["area_difference_m2"] == 0
    assert result["boundary"] == [[0, 24], [32, 24], [32, 0], [0, 0]]
    assert "lonlat" not in result
    assert client.post("/api/plots/site-context", json=body).status_code == 422
