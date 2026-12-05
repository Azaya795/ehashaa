"""
SmartPlot AI - FastAPI backend (Member 5).

Run from the backend folder:
    uvicorn app.main:app --reload
Then open http://localhost:8000/docs to try every endpoint in the browser.
"""
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from . import database, explainer, image_utils
from .layout_generator import generate_layouts
from .metrics import compute_metrics, rule_score
from .ml import predictor
from .plot_utils import PlotError, load_samples, normalize, plot_info, rectangle, to_polygon
from .schemas import GenerateRequest, GenerateResponse, PixelBoundaryRequest, RectangleRequest

app = FastAPI(title="SmartPlot AI API", version="1.0")

# Allow the React dev server to call this API (fixes "CORS" errors).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "ml_model": predictor.model_info(),
        "gemini_configured": explainer.gemini_configured(),
    }


@app.get("/api/samples")
def samples():
    return load_samples()


@app.post("/api/plots/rectangle")
def plot_from_dimensions(req: RectangleRequest):
    return plot_info(rectangle(req.width, req.length))


@app.post("/api/boundary/from-pixels")
def boundary_from_pixels(req: PixelBoundaryRequest):
    """Image boundary (pixels) + calibration -> boundary in meters."""
    try:
        scale = image_utils.meters_per_pixel(req.calibration_p1, req.calibration_p2, req.calibration_distance_m)
        boundary = normalize(image_utils.pixels_to_meters(req.points, scale))
        info = plot_info(boundary)
    except (ValueError, PlotError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {**info, "meters_per_pixel": round(scale, 5)}


@app.post("/api/boundary/detect")
async def boundary_detect(file: UploadFile = File(...)):
    """OpenCV SUGGESTION of boundary points in pixels. The user should check/edit them."""
    if file.content_type not in ("image/png", "image/jpeg"):
        raise HTTPException(status_code=400, detail="Only JPG or PNG images are supported.")
    try:
        return image_utils.detect_boundary(await file.read())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@app.post("/api/layouts/generate", response_model=GenerateResponse)
def generate(req: GenerateRequest, use_gemini: bool = False):
    try:
        plot = to_polygon(req.boundary)
    except PlotError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    objects = [o.model_dump() for o in req.objects]

    # 1) GEOMETRY: generate alternatives (rule-based search, not ML)
    layouts = generate_layouts(req.boundary, objects, req.min_spacing, req.setback)

    # 2) MEASURE each alternative + transparent rule score
    for layout in layouts:
        layout["metrics"] = compute_metrics(req.boundary, layout["objects"], req.min_spacing)
        layout["rule_score"] = rule_score(layout["metrics"])

    # 3) ML: trained model scores each layout (if a model has been trained)
    ml_scores = predictor.predict([l["metrics"] for l in layouts])
    if ml_scores is not None:
        for layout, s in zip(layouts, ml_scores):
            layout["ml_score"] = s
        key, method = (lambda l: (l["ml_score"], l["rule_score"])), "ml_model"
        note = "Эрэмбийг багийн үнэлгээн дээр сургасан RandomForest model тогтоосон."
    else:
        key, method = (lambda l: l["rule_score"]), "rule_based"
        note = "ML model хараахан сургагдаагүй тул эрэмбийг дүрэмд суурилсан оноогоор (rule_score) тогтоов."

    for rank, layout in enumerate(sorted(layouts, key=key, reverse=True), start=1):
        layout["rank"] = rank

    # 4) EXPLANATION: Gemini if asked and available, otherwise template
    explainer.explain_all(layouts, use_gemini)

    response = {
        "land_area": round(plot.area, 2),
        "boundary": req.boundary,
        "layouts": sorted(layouts, key=lambda l: l["rank"]),
        "ranking_method": method,
        "ranking_note": note,
    }
    database.save_generation(req.model_dump(), response)
    return response


@app.get("/api/history")
def history():
    return database.list_generations()


@app.get("/api/history/{gen_id}")
def history_item(gen_id: int):
    item = database.get_generation(gen_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Not found")
    return item
