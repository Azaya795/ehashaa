"""Convert confirmed cadastral coordinates and retrieve a preliminary site context."""

from concurrent.futures import ThreadPoolExecutor
from math import atan, cos, degrees, floor, isfinite, radians
from pathlib import Path
from xml.etree import ElementTree

import httpx
import numpy as np
import rasterio
from rasterio.errors import RasterioError
from rasterio.warp import transform
from rasterio.windows import Window
from shapely.geometry import LineString, Polygon
from shapely.ops import nearest_points

from .plot_utils import PlotError, plot_info, to_polygon


DEM_NAME = "Copernicus GLO-30"
ROAD_SOURCE = "© OpenStreetMap contributors"
DEM_BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com"
LOCAL_DEM = Path(__file__).resolve().parents[3] / "sample-data/field/real/ulaanbaatar-elevation-glo30.tif"
OVERPASS_API = "https://overpass-api.de/api/interpreter"
ROAD_API = "https://api.openstreetmap.org/api/0.6/map"  # used when Overpass is busy
OSM_HEADERS = {"User-Agent": "eHashaa/0.1 (cadastral planning demo)"}
NEIGHBOR_RADIUS_M = 25
ROAD_CLASSES = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "track"}
ROAD_OUTWARD = {"top": (0, -1), "bottom": (0, 1), "left": (-1, 0), "right": (1, 0)}
LONG_LAT = ((87, 120), (41, 53))
UTM_AXES = ((100_000, 900_000), (4_500_000, 6_000_000))


def _coordinate_order(xs, ys, bounds):
    (x_min, x_max), (y_min, y_max) = bounds
    for first, second in ((xs, ys), (ys, xs)):
        if all(x_min <= x <= x_max for x in first) and all(y_min <= y <= y_max for y in second):
            return first, second
    return None


def coordinate_plot(request):
    xs, ys = zip(*request.corners)
    if not all(isfinite(value) for value in (*xs, *ys)):
        raise PlotError("Солбицлын утга бүр тоо байх ёстой.")
    if request.epsg == "local":
        return _metric_plot(xs, ys, request.printed_area)
    if request.epsg == 4326:
        axes = _coordinate_order(xs, ys, LONG_LAT)
        if not axes:
            if _coordinate_order(xs, ys, UTM_AXES):
                raise PlotError("Эдгээр утга UTM метрийн солбицол байна. Зурагт бичсэн UTM бүс буюу EPSG кодыг сонгоно уу.")
            raise PlotError("Уртраг, өргөргийн дараалал болон Монгол дахь байршлыг шалгана уу.")
        lons, lats = axes
        metric_epsg = 32600 + floor((sum(lons) / len(lons) + 180) / 6) + 1
        east, north = transform(4326, metric_epsg, lons, lats)
    else:
        metric_epsg = request.epsg
        axes = _coordinate_order(xs, ys, UTM_AXES)
        if not axes:
            if _coordinate_order(xs, ys, LONG_LAT):
                raise PlotError("Эдгээр утга уртраг, өргөрөг байна. WGS 84 · уртраг, өргөрөг сонголтыг ашиглана уу.")
            raise PlotError("UTM X, Y утга болон аравтын цэгийг шалгана уу.")
        east, north = axes
        lons, lats = transform(metric_epsg, 4326, east, north)
    if not all(87 <= x <= 120 for x in lons) or not all(41 <= y <= 53 for y in lats):
        raise PlotError("EPSG код болон солбицлын утгаа шалгана уу.")
    return {**_metric_plot(east, north, request.printed_area),
            "lonlat": [list(p) for p in zip(lons, lats)], "metric_epsg": metric_epsg}


def _metric_plot(east, north, printed_area):
    west, top = min(east), max(north)
    if max(east) - west > 1000 or top - min(north) > 1000:
        raise PlotError("Талбарын хэмжээ их байна. Бүх булан нэг талбарынх эсэхийг шалгана уу.")
    boundary = [[round(x - west, 3), round(top - y, 3)] for x, y in zip(east, north)]
    if len({tuple(p) for p in boundary}) != len(boundary):
        raise PlotError("Давхардсан булан байна. Булан бүрийг нэг удаа оруулна уу.")
    try:
        info = plot_info(boundary)
    except PlotError as exc:
        raise PlotError("Булангийн дараалал болон талбайн хэмжээг нягтална уу.") from exc
    difference = round(info["area"] - printed_area, 2) if printed_area else None
    return {**info, "origin_m": [west, top], "printed_area": printed_area, "area_difference_m2": difference}


def _sample_heights(dataset, longitudes, latitudes):
    inverse = ~dataset.transform
    locations = [(col - 0.5, row - 0.5) for col, row in
                 (inverse * (lon, lat) for lon, lat in zip(longitudes, latitudes))]
    left = floor(min(col for col, _ in locations))
    top = floor(min(row for _, row in locations))
    right = floor(max(col for col, _ in locations)) + 2
    bottom = floor(max(row for _, row in locations)) + 2
    if left < 0 or top < 0 or right > dataset.width or bottom > dataset.height:
        raise ValueError("Талбар өндрийн зургийн хоёр хэсэг дамнасан байна.")
    values = dataset.read(1, window=Window(left, top, right - left, bottom - top), masked=True)
    heights = []
    for col, row in locations:
        ix, iy = floor(col), floor(row)
        u, v = col - ix, row - iy
        pixels = values[iy - top:iy - top + 2, ix - left:ix - left + 2]
        if np.ma.getmaskarray(pixels).any() or not np.isfinite(pixels).all() or (np.abs(pixels) > 9000).any():
            raise ValueError("Талбарын зарим цэгийн өндөр дутуу байна.")
        height = np.array([1 - v, v]) @ pixels @ np.array([1 - u, u])
        heights.append(float(height))
    return heights


def _grade(boundary, heights):
    x, south = np.asarray(boundary, dtype=float).T
    dx, dy, _ = np.linalg.lstsq(np.column_stack((x - x.mean(), south - south.mean(), np.ones(len(x)))),
                                heights, rcond=None)[0]
    grade = float(np.hypot(dx, dy))
    # Bearing of the downhill vector, clockwise from north.
    bearing = float(degrees(np.arctan2(-dx, dy)) % 360) if grade >= 0.001 else None
    return {"grade_pct": round(100 * grade, 1), "grade_deg": round(degrees(atan(grade)), 1),
            "downhill_deg": round(bearing) % 360 if bearing is not None else None}


def slope_suitability(grade_pct):
    """Preliminary reading of UCS 1105B:2023. Shared endpoints take the stricter category."""
    if grade_pct < 4:
        return "preferred"
    if grade_pct < 9:
        return "suitable"
    if grade_pct < 12:
        return "unsuitable"
    if grade_pct <= 20:
        return "very_unsuitable"
    return "above_range"


def terrain(plot):
    lons, lats = zip(*plot["lonlat"])
    lon, lat = sum(lons) / len(lons), sum(lats) / len(lats)
    tile = f"Copernicus_DSM_COG_10_N{floor(lat):02d}_00_E{floor(lon):03d}_00_DEM"
    url = f"{DEM_BUCKET}/{tile}/{tile}.tif"
    for source in (LOCAL_DEM, f"/vsicurl/{url}"):
        try:
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="10"):
                with rasterio.open(source) as dataset:
                    heights = _sample_heights(dataset, lons, lats)
            grade = _grade(plot["boundary"], heights)
            return {"status": "available", "source": DEM_NAME, "resolution_m": 30,
                    "height_m": round(float(np.mean(heights)), 1), "range_m": round(max(heights) - min(heights), 1),
                    "suitability": slope_suitability(grade["grade_pct"]), **grade}
        except (RasterioError, OSError, ValueError):
            continue
    return {"status": "unavailable", "source": DEM_NAME}


def _local_nodes(root, metric_epsg, origin):
    nodes = root.findall("node")
    if not nodes:
        return {}
    longitude = [float(node.attrib["lon"]) for node in nodes]
    latitude = [float(node.attrib["lat"]) for node in nodes]
    east, north = transform(4326, metric_epsg, longitude, latitude)
    return {node.attrib["id"]: (x - origin[0], origin[1] - y) for node, x, y in zip(nodes, east, north)}


def _neighbor_buildings(xml, metric_epsg, origin, boundary):
    """Mapped buildings around the plot, in plot meters. Buildings standing inside the plot are the user's own."""
    root = ElementTree.fromstring(xml)
    local = _local_nodes(root, metric_epsg, origin)
    plot = to_polygon(boundary)
    found = []
    for way in root.findall("way"):
        if not any(tag.attrib["k"] == "building" and tag.attrib["v"] != "no" for tag in way.findall("tag")):
            continue
        refs = [node.attrib["ref"] for node in way.findall("nd")]
        if len(refs) < 4 or refs[0] != refs[-1] or any(ref not in local for ref in refs):
            continue
        shape = Polygon([local[ref] for ref in refs])
        if not shape.is_valid or plot.contains(shape.centroid) or shape.distance(plot) > NEIGHBOR_RADIUS_M:
            continue
        shape = shape.difference(plot)  # satellite tracing is ~1-2 m off, so a wall may cross the fence
        if shape.geom_type == "Polygon" and shape.area > 4:
            points = [[round(x, 2), round(y, 2)] for x, y in shape.simplify(.1).exterior.coords[:-1]]
            found.append((shape.distance(plot), points))
    return [points for _, points in sorted(found, key=lambda item: item[0])[:40]]


def _road_lines(xml, metric_epsg, origin):
    root = ElementTree.fromstring(xml)
    local = _local_nodes(root, metric_epsg, origin)
    roads = []
    for way in root.findall("way"):
        tags = {tag.attrib["k"]: tag.attrib["v"] for tag in way.findall("tag")}
        if tags.get("highway") not in ROAD_CLASSES or any(tags.get(k) in {"private", "no"}
                                                         for k in ("access", "vehicle", "motor_vehicle")):
            continue
        # An OSM bbox can omit nodes at the far ends of a mapped way.
        # Keep the visible contiguous segments without bridging unknown gaps.
        points = []
        for node in way.findall("nd"):
            point = local.get(node.attrib["ref"])
            if point is None:
                if len(points) >= 2:
                    roads.append((LineString(points), way.attrib["id"], tags))
                points = []
            else:
                points.append(point)
        if len(points) >= 2:
            roads.append((LineString(points), way.attrib["id"], tags))
    return roads


def _gate_candidate(boundary, roads):
    polygon = to_polygon(boundary)
    interior = polygon.buffer(-0.03)
    center = np.array([polygon.centroid.x, polygon.centroid.y])
    candidates = []
    for i, a in enumerate(boundary):
        b = boundary[(i + 1) % len(boundary)]
        edge = LineString([a, b])
        # Keep a candidate clear of the corners and evaluate the approach from the edge.
        inner = LineString([edge.interpolate(0.22, normalized=True), edge.interpolate(0.78, normalized=True)])
        normal = np.array([b[1] - a[1], a[0] - b[0]], dtype=float)
        middle = inner.centroid
        if normal @ (np.array([middle.x, middle.y]) - center) < 0:
            normal *= -1
        normal /= np.linalg.norm(normal)
        for road, way_id, tags in roads:
            if road.crosses(polygon) or road.within(polygon):
                continue
            gate, road_point = nearest_points(inner, road)
            toward_road = np.array([road_point.x - gate.x, road_point.y - gate.y])
            gap = float(np.linalg.norm(toward_road))
            facing = float(normal @ toward_road / gap) if gap > 0.1 else 1
            if gap > 180 or facing < 0.5:
                continue
            if gap > 0.1 and LineString([gate, road_point]).intersects(interior):
                continue
            side = max(ROAD_OUTWARD, key=lambda side: normal @ ROAD_OUTWARD[side])
            candidates.append((gap + 20 * (1 - facing), {"status": "candidate", "source": ROAD_SOURCE,
                "edge": [i + 1, (i + 1) % len(boundary) + 1], "side": side,
                "point": [round(gate.x, 2), round(gate.y, 2)], "distance_m": round(gap, 1),
                "road_point": [round(road_point.x, 2), round(road_point.y, 2)],
                "road_name": tags.get("name"), "road_type": tags["highway"],
                "road_url": f"https://www.openstreetmap.org/way/{way_id}"}))
    return min(candidates, key=lambda candidate: candidate[0])[1] if candidates else {
        "status": "none", "source": ROAD_SOURCE}


def _osm_xml(plot):
    """Roads and buildings around the plot: Overpass first, the plain OSM API if it is busy."""
    lons, lats = zip(*plot["lonlat"])
    lat_pad = 0.0018
    lon_pad = lat_pad / cos(radians(sum(lats) / len(lats)))
    west, south, east, north = min(lons) - lon_pad, min(lats) - lat_pad, max(lons) + lon_pad, max(lats) + lat_pad
    box = f"({south:.5f},{west:.5f},{north:.5f},{east:.5f})"
    query = f"[out:xml][timeout:8];(way[highway]{box};way[building]{box};);(._;>;);out;"
    try:
        response = httpx.post(OVERPASS_API, data={"data": query}, headers=OSM_HEADERS, timeout=9)
        response.raise_for_status()
        # Overpass reports a timeout inside a normal 200 answer.
        if b"<remark>" not in response.content:
            return response.content
    except httpx.HTTPError:
        pass
    response = httpx.get(ROAD_API, params={"bbox": f"{west:.5f},{south:.5f},{east:.5f},{north:.5f}"},
                         headers=OSM_HEADERS, timeout=9)
    response.raise_for_status()
    return response.content


def surroundings(plot):
    """Where the road is (-> gate) and which neighbour buildings are mapped (-> rule R11)."""
    try:
        xml = _osm_xml(plot)
        roads = _road_lines(xml, plot["metric_epsg"], plot["origin_m"])
        return {"access": _gate_candidate(plot["boundary"], roads),
                "neighbors": _neighbor_buildings(xml, plot["metric_epsg"], plot["origin_m"], plot["boundary"])}
    except (httpx.HTTPError, RasterioError, ElementTree.ParseError, ValueError):
        return {"access": {"status": "unavailable", "source": ROAD_SOURCE}, "neighbors": []}


def site_context(plot):
    with ThreadPoolExecutor(max_workers=2) as pool:
        heights, around = pool.submit(terrain, plot), pool.submit(surroundings, plot)
        return {"terrain": heights.result(), **around.result()}
