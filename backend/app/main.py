"""
SmartPlot AI - FastAPI backend (Member 5).

Run from the backend folder:
    uvicorn app.main:app --reload
Then open http://localhost:8000/docs to try every endpoint in the browser.
"""
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from . import ai_client, cadastral, database, explainer, image_utils, labeling, rag
from .entrances import frontage_constraints
from .infrastructure import assess_infrastructure, with_water_storage
from .layout_generator import available_sizes, buildable_zones
from .ml import predictor
from .optimizer import optimize_layouts
from .plot_utils import PlotError, load_samples, normalize, plot_info, rectangle, to_polygon
from .regulations import DOCS, RULES, TOILET_SOURCE_URL, TYPICAL_HOUSES_M2
from .schemas import AskRequest, CadastralRequest, FitRequest, GenerateRequest, GenerateResponse, PixelBoundaryRequest, RectangleRequest

app = FastAPI(title="SmartPlot AI API", version="1.2")
app.include_router(labeling.router)


# Allow local and deployed frontend to access the API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://ehashaa.vercel.app",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

SIDE_MN = {"top": "хойд", "bottom": "өмнөд", "left": "баруун", "right": "зүүн"}


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "ml_model": predictor.model_info(),
        "ai_provider": ai_client.provider(),
        "regulations_index": rag.status(),
        "database": database.backend(),
        "labeling": labeling.enabled(),
    }


@app.get("/api/samples")
def samples():
    return load_samples()


@app.get("/api/rules")
def rules():
    return {"rules": RULES, "documents": DOCS, "typical_house_m2": TYPICAL_HOUSES_M2}


@app.post("/api/rules/ask")
def rules_ask(req: AskRequest):
    """Answer a question from the regulation PDFs (retrieval + AI, with citations)."""
    return rag.answer(req.question)


@app.post("/api/plots/rectangle")
def plot_from_dimensions(req: RectangleRequest):
    return plot_info(rectangle(req.width, req.length))


@app.post("/api/plots/coordinates")
def plot_from_coordinates(req: CadastralRequest):
    try:
        return cadastral.coordinate_plot(req)
    except PlotError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/plots/site-context")
def site_context(req: CadastralRequest):
    try:
        if req.epsg == "local":
            raise PlotError("Газрын өндөржилт, ойролцоох зам хайхад байршлын солбицол хэрэгтэй.")
        return cadastral.site_context(cadastral.coordinate_plot(req))
    except PlotError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/boundary/from-pixels")
def boundary_from_pixels(req: PixelBoundaryRequest):
    """Image boundary (pixels) + calibration -> boundary in meters."""
    try:
        scale = image_utils.meters_per_pixel(req.calibration_p1, req.calibration_p2, req.calibration_distance_m)
        meters = image_utils.pixels_to_meters(req.points, scale)
        boundary = normalize(meters)
        info = plot_info(boundary)
    except (ValueError, PlotError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    # image_offset_m lets the frontend draw the layout ON TOP of the original image.
    offset = [min(p[0] for p in meters), min(p[1] for p in meters)]
    return {**info, "meters_per_pixel": round(scale, 6), "image_offset_m": offset}


@app.post("/api/boundary/detect")
async def boundary_detect(file: UploadFile = File(...)):
    """OpenCV SUGGESTION of boundary points in pixels. The user should check/edit them."""
    if file.content_type not in ("image/png", "image/jpeg", "image/webp", "application/octet-stream"):
        raise HTTPException(status_code=400, detail="JPG, PNG эсвэл WebP зураг оруулна уу.")
    try:
        limit = 15 * 1024 * 1024
        contents = await file.read(limit + 1)
        if len(contents) > limit:
            raise HTTPException(status_code=413, detail="15 МБ хүртэлх зураг оруулна уу.")
        return image_utils.detect_boundary(contents)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


def _frontage(req):
    return frontage_constraints(req.boundary, req.street_side, req.gate_hint, req.vehicle_count,
                                mode=req.rules_mode, street_kind=req.street_kind, min_spacing=req.min_spacing,
                                setback=req.setback, red_line=req.red_line or (), neighbors=tuple(req.neighbors))


def _requested_objects(req):
    objects = [item.model_dump() for item in req.objects if item.type != "parking" or req.vehicle_count is None]
    if req.vehicle_count:
        objects.append({"type": "parking", "width": 2.5 * req.vehicle_count, "length": 5.0,
                        "vehicles": req.vehicle_count})
    return objects


@app.post("/api/layouts/fit")
def fit(req: FitRequest):
    try:
        entrances, cons = _frontage(req)
        measurements = available_sizes(req.boundary, _requested_objects(req), cons, req.infrastructure)
        return {**measurements, "entrances": entrances, "toilet_source_url": TOILET_SOURCE_URL,
                "buildable_zones": buildable_zones(req.boundary, cons)}
    except PlotError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/layouts/generate", response_model=GenerateResponse)
def generate(req: GenerateRequest, use_ai: bool = False):
    try:
        plot = to_polygon(req.boundary)
    except PlotError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    entrances, cons = _frontage(req)
    objects = with_water_storage(_requested_objects(req), req.infrastructure)
    if not objects and not req.fill_open_space:
        raise HTTPException(status_code=422, detail="Байрлуулах зүйл сонгоно уу.")

    # 1) SEARCH: genetic algorithm. Hard constraints first, then the ML (or rule) score decides.
    layouts, optimization = optimize_layouts(req.boundary, objects, cons, req.fill_open_space, req.exclude_suggestions)
    for layout in layouts:
        layout["infrastructure"] = assess_infrastructure(layout["objects"], req.infrastructure)

    # 2) Say honestly which score ranked them
    if all(layout["ml_score"] is not None for layout in layouts):
        method = "ml_model"
        name = predictor.model_info().get("model_type", "ML")
        note = f"Генетик алгоритм багийн үнэлгээн дээр сургасан {name} загварын оноогоор сайжруулж, эрэмбэлэв."
    else:
        method = "rule_based"
        reason = "энэ компьютер дээр ачаалагдсангүй" if predictor.model_info().get("error") else "хараахан сургагдаагүй"
        note = f"ML загвар {reason} тул генетик алгоритм дүрэмд суурилсан оноогоор (rule_score) ажиллав."

    assumptions = [
        "Барилгын зайг оруулсан улаан шугамаас тооцов. Шугамын мэдээллийг батлагдсан зурагтай тулгана."
        if req.red_line else f"Газрын {SIDE_MN[req.street_side]} талын хилээс төлөвлөлтийн нөөц зай тооцов. Албан улаан шугамыг нягтална.",
        "Зургийн дээд тал хойд зүг гэж үзэв (нарны тал = доод тал).",
        "Хөршийн барилгыг OpenStreetMap-аас авсан. Зурагт ороогүй барилга байж болох тул газар дээр нягтална (R11)."
        if req.neighbors else "Хөршийн барилгын мэдээлэл байхгүй тул R11-ийг шалгаагүй.",
        "Мод, барилгын өндрийн мэдээлэл байхгүй тул R10, R12-ыг шалгаагүй.",
        "R5 (6 м) нь байшингийн гараж руу харсан хананд цонх байна гэж үзсэн.",
    ]
    if req.rules_mode == "custom":
        assumptions.insert(0, "Хэрэглэгчийн өөрийн зайн тохиргоогоор үүсгэсэн; нормын шалгалтыг тусад нь харуулав.")
    if any(item["type"] in {"ger", "greenhouse"} for item in objects):
        assumptions.append("Гэр, хүлэмжид төлөвлөлтийн нөөц зай тооцсон. Тусгай нормативыг зураг төслөөр нягтална.")
    if entrances["gates"]:
        first, second = entrances["gates"][0]["edge"]
        assumptions.append(f"Байгууламжийн байрлалыг орцтой {first}–{second} булангийн хилийн чиглэлтэй зэрэгцүүлэв.")
        assumptions.append("Хаалгыг дотогш нээгдэхээр төлөвлөж, дотор нь зай үлдээсэн (UCS 1105B:2023, 18.7). "
                           "Гудамжны өргөн, үзэгдэх орчин, гадаах замтай холбогдох боломжийг газар дээр нягтална.")

    # 3) EXPLANATION: Claude/Gemini (grounded in the norms) if asked, otherwise template
    context = {"street_side": req.street_side, "street_kind": req.street_kind, "rules_mode": req.rules_mode,
               "assumptions": assumptions}
    overall = explainer.explain_all(layouts, use_ai, context)

    response = {
        "land_area": round(plot.area, 2),
        "boundary": req.boundary,
        "street_side": req.street_side,
        "rules_mode": req.rules_mode,
        "buildable_zones": buildable_zones(req.boundary, cons),
        "entrances": entrances,
        "red_line": req.red_line,
        "vehicle_count": req.vehicle_count,
        "neighbors": req.neighbors,
        "optimization": optimization,
        "assumptions": assumptions,
        "layouts": sorted(layouts, key=lambda l: l["rank"]),
        "overall": overall,
        "ranking_method": method,
        "ranking_note": note,
    }
    database.save_generation(req.model_dump(), response)
    return response


@app.post("/api/layouts/explain")
def explain(result: dict):
    """
    AI explanation for an already generated result (the frontend shows layouts first,
    then calls this, because the AI needs ~20-40 s). Falls back to the template on errors.
    """
    layouts = result.get("layouts")
    if not layouts:
        raise HTTPException(status_code=400, detail="layouts missing")
    context = {"street_side": result.get("street_side"), "rules_mode": result.get("rules_mode"),
               "assumptions": result.get("assumptions", [])}
    overall = explainer.explain_all(layouts, True, context)
    return {"overall": overall, "explanations": {l["id"]: l["explanation"] for l in layouts}}


@app.get("/api/history")
def history():
    return database.list_generations()


@app.get("/api/history/{gen_id}")
def history_item(gen_id: int):
    item = database.get_generation(gen_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Not found")
    return item
