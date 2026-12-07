"""
Downloads 15 REAL fence outlines of Ulaanbaatar ger districts from OpenStreetMap (ODbL licence).

Volunteers traced these fences from satellite images, so they are real shapes but NOT official cadastral
boundaries. The team can add its own plots on the satellite map in the app (LABELING=1).

Run once from the backend folder:
    python -m app.ml.fetch_real_plots
"""
import argparse
import json
import random
import time

import httpx
from shapely.geometry import Polygon

from app import cadastral
from app.labeling import REAL_PLOTS, plot_record
from app.plot_utils import PlotError
from app.schemas import CadastralRequest

AREA = "47.90,106.78,47.99,107.00"  # south, west, north, east: the ger districts around the centre
QUERY = f'[out:json][timeout:60];way["barrier"="fence"]["fence_type"~"wood|hashaa"](if:is_closed())({AREA});out geom;'


def usable(way):
    """A fence outline as a yard-sized, reasonably simple plot, or None."""
    corners = [(p["lon"], p["lat"]) for p in way["geometry"][:-1]]
    try:
        plot = cadastral.coordinate_plot(CadastralRequest(epsg=4326, corners=corners))
        shape = Polygon(plot["boundary"])
        kept = {(round(x, 3), round(y, 3)) for x, y in shape.simplify(0.6).exterior.coords}
        corners = [c for c, b in zip(corners, plot["boundary"]) if tuple(round(v, 3) for v in b) in kept]
        plot = cadastral.coordinate_plot(CadastralRequest(epsg=4326, corners=corners))
    except (PlotError, ValueError):
        return None
    shape = Polygon(plot["boundary"])
    box = shape.minimum_rotated_rectangle
    a, b, c = box.exterior.coords[:3]
    narrow = min(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** .5, ((b[0] - c[0]) ** 2 + (b[1] - c[1]) ** 2) ** .5)
    ok = 4 <= len(corners) <= 8 and 400 <= shape.area <= 1000 and narrow >= 16 and shape.area / shape.convex_hull.area > .93
    return plot if ok else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--n", type=int, default=15)
    parser.add_argument("--seed", type=int, default=18)
    args = parser.parse_args()

    for attempt in range(4):  # the free server answers 504/429 when it is busy
        response = httpx.post(cadastral.OVERPASS_API, data={"data": QUERY}, headers=cadastral.OSM_HEADERS, timeout=90)
        if response.status_code == 200:
            break
        print(f"Overpass is busy ({response.status_code}), waiting...")
        time.sleep(20 * (attempt + 1))
    response.raise_for_status()
    ways = response.json()["elements"]
    random.Random(args.seed).shuffle(ways)
    REAL_PLOTS.mkdir(parents=True, exist_ok=True)

    cells, saved = set(), 0
    for way in ways:
        if saved == args.n:
            break
        lon, lat = way["geometry"][0]["lon"], way["geometry"][0]["lat"]
        cell = (round(lon / .004), round(lat / .003))  # ~300 m: at most one plot per block
        plot = usable(way) if cell not in cells else None
        if plot is None:
            continue
        access = cadastral.surroundings(plot)["access"]
        time.sleep(1)  # be polite to the free Overpass server
        if access["status"] != "candidate" or access["distance_m"] > 40:
            continue
        cells.add(cell)
        saved += 1
        record = plot_record(f"osm_{saved:02d}", plot, access,
                             f"© OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/way/{way['id']}")
        with open(REAL_PLOTS / f"{record['id']}.json", "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=1)
        print(record["id"], f"{plot['area']:.0f} m²", len(plot["boundary"]), "corners, street:", access["side"])
    print(f"Saved {saved} plots in {REAL_PLOTS}")


if __name__ == "__main__":
    main()
