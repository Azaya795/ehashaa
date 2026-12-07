"""
Team-only tools for the ML dataset: collect real plots and rate layouts 1-5 in the browser.

Everything here WRITES files in data/, so it is off unless LABELING=1 is in backend/.env.
Never switch it on for the public deployment.
"""
import csv
import json
import os
import re
import threading
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from . import cadastral
from .plot_utils import PlotError
from .schemas import CadastralRequest, RatingRequest

DATA = Path(__file__).resolve().parents[2] / "data"
REAL_PLOTS = DATA / "real_plots"
RATING_SET = DATA / "ml" / "v2"
_LOCK = threading.Lock()


def enabled():
    return os.getenv("LABELING", "").strip() == "1"


def _require_enabled():
    if not enabled():
        raise HTTPException(status_code=403, detail="Үнэлгээний горим унтраалттай. backend/.env файлд LABELING=1 гэж бичнэ.")


router = APIRouter(prefix="/api/labeling", dependencies=[Depends(_require_enabled)])


def _rater_file(rater):
    path = RATING_SET / f"ratings_rater{rater}.csv"
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"{rater}-р үнэлэгчийн файл алга.")
    return path


def _read(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        return [{"layout_id": row["layout_id"], "rating": (row["rating"] or "").strip()} for row in csv.DictReader(f)]


@router.get("/raters")
def raters():
    """Progress of every rater."""
    result = []
    for path in sorted(RATING_SET.glob("ratings_rater*.csv")):
        rows = _read(path)
        result.append({"rater": int(re.search(r"\d+", path.stem).group()), "total": len(rows),
                       "done": sum(bool(row["rating"]) for row in rows)})
    return result


@router.get("/ratings/{rater}")
def ratings(rater: int):
    return _read(_rater_file(rater))


@router.post("/ratings")
def rate(req: RatingRequest):
    path = _rater_file(req.rater)
    with _LOCK:
        rows = _read(path)
        row = next((row for row in rows if row["layout_id"] == req.layout_id), None)
        if row is None:
            raise HTTPException(status_code=404, detail="Энэ хувилбар танд оногдоогүй байна.")
        row["rating"] = str(req.rating)
        temporary = path.with_suffix(".tmp")
        with open(temporary, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=["layout_id", "rating"], lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        temporary.replace(path)  # a crash can never leave a half-written file
    return {"total": len(rows), "done": sum(bool(row["rating"]) for row in rows)}


@router.get("/images/{layout_id}")
def image(layout_id: str):
    path = RATING_SET / "rating_images" / f"{layout_id}.png"
    if not re.fullmatch(r"L\d{4}", layout_id) or not path.exists():
        raise HTTPException(status_code=404, detail="Зураг олдсонгүй.")
    return FileResponse(path)


@router.post("/plots")
def save_plot(req: CadastralRequest):
    """Save a fence outline drawn on the satellite map as a training plot."""
    try:
        if req.epsg == "local":
            raise PlotError("Газрын зураг дээр зурсан хашаа хэрэгтэй.")
        plot = cadastral.coordinate_plot(req)
    except PlotError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    access = cadastral.surroundings(plot)["access"]
    with _LOCK:
        REAL_PLOTS.mkdir(parents=True, exist_ok=True)
        number = 1 + max([int(p.stem.split("_")[-1]) for p in REAL_PLOTS.glob("drawn_*.json")], default=0)
        record = plot_record(f"drawn_{number:02d}", plot, access, "Багийн гишүүн хиймэл дагуулын зураг дээр зурсан")
        with open(REAL_PLOTS / f"{record['id']}.json", "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=1)
    return {"id": record["id"], "count": len(list(REAL_PLOTS.glob("*.json")))}


def plot_record(plot_id, plot, access, source):
    found = access["status"] == "candidate"
    return {"id": plot_id, "source": source, "area": plot["area"], "boundary": plot["boundary"],
            "lonlat": [[round(v, 7) for v in p] for p in plot["lonlat"]], "metric_epsg": plot["metric_epsg"],
            "street_side": access["side"] if found else "bottom", "gate_hint": access["point"] if found else None,
            "street_from_osm": found}
