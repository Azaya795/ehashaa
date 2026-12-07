# API Contract

Base URL: `http://localhost:8000`. Interactive docs: `/docs`.

**Координат:** метр, (0,0) нь зүүн дээд булан, x баруун тийш, y доош. Гудамжны талыг `street_side`-аар заана.

| Method | Path | Зорилго |
|---|---|---|
| GET | `/api/health` | Backend, ML model, AI тайлбарын төлөв (`ai_provider`: `claude` / `gemini` / `null`) |
| GET | `/api/samples` | Sample газрууд |
| POST | `/api/plots/rectangle` | `{width, length}` → тэгш өнцөгт polygon |
| POST | `/api/boundary/detect` | Зураг (multipart `file`) → OpenCV-ийн санал болгосон хил, **pixel** |
| POST | `/api/boundary/from-pixels` | Pixel цэг + calibration → **метр** polygon |
| POST | `/api/layouts/generate?use_ai=false` | Layout үүсгэх, норм шалгах, үнэлэх, (template) тайлбар |
| POST | `/api/layouts/explain` | generate-ийн хариуг өгөхөд Claude/Gemini тайлбар `{overall, explanations: {A: ...}}` |
| POST | `/api/plots/coordinates` | `{epsg: 4326, corners: [[lon, lat], ...]}` → метр polygon (UTM 48N) |
| POST | `/api/plots/site-context` | Мөн адил → `{terrain, access, neighbors}` (налуу, орцын санал, OSM хөрш барилга) |
| GET | `/api/labeling/raters`, `/ratings/{rater}`, `/images/{layout_id}` | Үнэлгээний хуудас (`LABELING=1` үед) |
| POST | `/api/labeling/ratings`, `/api/labeling/plots` | Оноо, сургалтын хашаа хадгалах (`LABELING=1` үед) |
| GET | `/api/rules` | R1–R15 норм дүрэм, эх сурвалж, баримт бичгүүд |
| POST | `/api/rules/ask` | `{question}` → `{answer, source, sources: [{n, doc, page, excerpt}]}` (durem PDF хайлт) |
| GET | `/api/history`, `/api/history/{id}` | Түүх (Supabase эсвэл SQLite) |

## POST /api/boundary/from-pixels
```json
{"points": [[80,78],[532,80],[532,350],[78,590]],
 "calibration_p1": [80,690], "calibration_p2": [230,690], "calibration_distance_m": 10}
```
→ `{"boundary": [[0,0],...], "area": 806.7, "perimeter": ..., "meters_per_pixel": 0.0667}`

## POST /api/layouts/generate
Request:
```json
{
  "boundary": [[0,0],[20,0],[20,30],[0,30]],
  "objects": [{"type": "house", "width": 10, "length": 12},
              {"type": "garage", "width": 4, "length": 6}],
  "rules_mode": "standard",
  "street_side": "top",
  "street_kind": "street",
  "min_spacing": 2.0,
  "setback": 1.5
}
```
`type` ∈ `house | garage | parking | green | ger | greenhouse | toilet | garden | waste | playground | basketball | tank | well`. `neighbors` (заавал биш) = хөршийн барилгын polygon-ууд, метрээр. `rules_mode`: `standard` (Монгол норм R1–R7) эсвэл `custom` (`min_spacing`, `setback` ашиглана). `street_side` ∈ `top|bottom|left|right`, `street_kind` ∈ `street|access`.
Response-д мөн `buildable_zones`, `assumptions`, `overall`, layout бүрт `compliance` (`rule_id, status: pass|fail|info|not_checked, requirement, actual`) ба `compliance_summary` байна.

Response:
```json
{
  "land_area": 600.0,
  "boundary": [[0,0],[20,0],[20,30],[0,30]],
  "ranking_method": "rule_based | ml_model",
  "ranking_note": "...",
  "optimization": {"population": 50, "generations": 10, "evaluated": 450, "rejected": 250, "best_score_history": [4.2, "..."]},
  "layouts": [{
    "id": "A", "strategy": "genetic", "strategy_label": "...", "rank": 1,
    "objects": [{"type": "house", "width": 10, "length": 12, "placed": true,
                 "polygon": [[x,y],[x,y],[x,y],[x,y]], "rotated": false, "note": ""}],
    "metrics": {"land_area": 600, "building_area": 144, "parking_area": 25, "green_area": 64,
                "occupied_area": 233, "open_area": 367, "utilization_pct": 38.8,
                "building_coverage_pct": 24.0, "green_pct": 10.7, "open_area_pct": 61.2,
                "requested_count": 4, "placed_count": 4, "placed_ratio": 1.0,
                "overlap_count": 0, "boundary_violations": 0, "spacing_violations": 0,
                "min_gap_m": 2.1, "house_to_street_m": 1.5, "garage_to_house_m": 2.2,
                "parking_to_street_m": 1.5, "is_valid": true},
    "rule_score": 84.8,
    "ml_score": null,
    "explanation": {"text": "...", "source": "template | claude | gemini",
                    "pros": [], "cons": [], "suggestions": [], "rules": ["R7"]}
  }]
}
```
`ml_score` нь model сургагдаагүй үед `null` байна.
