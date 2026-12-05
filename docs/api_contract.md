# API Contract

Base URL: `http://localhost:8000`. Interactive docs: `/docs`.

**Координат:** метр, (0,0) нь зүүн дээд булан, x баруун тийш, y доош. Дээд тал (бага y) нь гудамж.

| Method | Path | Зорилго |
|---|---|---|
| GET | `/api/health` | Backend, ML model, Gemini-ийн төлөв |
| GET | `/api/samples` | Sample газрууд |
| POST | `/api/plots/rectangle` | `{width, length}` → тэгш өнцөгт polygon |
| POST | `/api/boundary/detect` | Зураг (multipart `file`) → OpenCV-ийн санал болгосон хил, **pixel** |
| POST | `/api/boundary/from-pixels` | Pixel цэг + calibration → **метр** polygon |
| POST | `/api/layouts/generate?use_gemini=false` | Layout үүсгэх, үнэлэх, тайлбарлах |
| GET | `/api/history`, `/api/history/{id}` | SQLite түүх |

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
  "min_spacing": 2.0,
  "setback": 1.5
}
```
`type` ∈ `house | garage | parking | green`.

Response:
```json
{
  "land_area": 600.0,
  "boundary": [[0,0],[20,0],[20,30],[0,30]],
  "ranking_method": "rule_based | ml_model",
  "ranking_note": "...",
  "layouts": [{
    "id": "A", "strategy": "house_front", "strategy_label": "...", "rank": 1,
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
    "explanation": {"text": "...", "source": "template | gemini"}
  }]
}
```
`ml_score` нь model сургагдаагүй үед `null` байна.
