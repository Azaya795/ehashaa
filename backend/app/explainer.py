"""
Layout explanations (Member 4).

Sources, always labeled honestly in the API response:
  - "template": rule-based text built from the metrics and norm checks. Always works, no AI.
  - "claude" / "gemini": the AI writes the text. It receives the Mongolian norm texts
    (app/regulations.py), the measured numbers and the compliance check results,
    and must cite rule ids (R1, R6 ...). On ANY error we fall back to the template.
"""
import json

from . import ai_client
from .regulations import DOCS, RULES

TYPE_MN = {"house": "Байшин", "garage": "Гараж", "parking": "Зогсоол", "green": "Зүлэг",
           "ger": "Гэр", "greenhouse": "Хүлэмж", "toilet": "Модон жорлон", "garden": "Ногооны талбай",
           "waste": "Хогийн савны цэг", "playground": "Тоглоомын талбай", "basketball": "Сагсны талбай",
           "tank": "Усны сав"}


# ---------------------------------------------------------------- template (no AI)
def template_explanation(layout):
    m = layout["metrics"]
    fails = [c for c in layout["compliance"] if c["status"] == "fail"]
    pros, cons, tips = [], [], []

    if not m["requested_count"]:
        if m["suggested_count"]:
            pros.append(f"Сул зайд {m['suggested_count']} тохижилт санал болгосон")
        else:
            cons.append("Сул зайд тохирох байгууламж олдсонгүй")
    elif m["placed_ratio"] == 1:
        pros.append("Сонгосон бүх объект талбайд багтсан")
    else:
        missing = [TYPE_MN.get(o["type"], o["type"]) for o in layout["objects"] if not o["placed"] and not o.get("suggested")]
        cons.append(f"{', '.join(missing)} багтсангүй")
        tips.append("Багтаагүй объектын хэмжээг багасгах (жишиг байшин 50–130 м², UCS1101C)")

    passed = layout["compliance_summary"]["passed"]
    if not fails:
        pros.append(f"Шалгасан {passed} норм дүрэм бүгд хангагдсан")
    for c in fails:
        cons.append(f"{c['title']}: {c['actual']} (шаардлага {c['requirement']}) [{c['rule_id']}]")
        if c["rule_id"] == "R7":
            need = max(0.0, 0.30 * m["land_area"] - m["green_area"])
            tips.append(f"Ногоон талбайг дор хаяж {need:.0f} м²-аар нэмэх [R7]")
        elif c["rule_id"] == "R6":
            tips.append("Барилгын суурийн талбайг багасгах эсвэл 2 давхар болгох [R6]")
        elif c["rule_id"] in ("R1", "R2", "R3", "R4", "R5"):
            tips.append(f"Объектыг шилжүүлж {c['requirement']} зайг хангах [{c['rule_id']}]")

    sun = m.get("house_south_open_m")
    if sun is not None:
        (pros if sun >= 8 else cons).append(f"Байшингийн өмнө тал {sun:g} м чөлөөтэй (нарны гэрэл) [R9]")
    d = m.get("parking_to_street_m")
    if d is not None and d <= 4:
        pros.append("Зогсоол гудамж руу ойр тул машин орж гарахад хялбар")
    for o in layout["objects"]:
        if o.get("note") and o["placed"]:
            pros.append(o["note"])

    summary = (f"Хувилбар {layout['id']} ({layout['strategy_label']}): газар ашиглалт {m['utilization_pct']}%, "
               f"барилгажилт {m['building_coverage_pct']}%, ногоон {m['green_pct']}%. "
               f"Норм: {passed} хангасан, {len(fails)} зөрчилтэй.")
    return {"text": summary, "source": "template", "pros": pros, "cons": cons, "suggestions": tips,
            "rules": sorted({c["rule_id"] for c in fails})}


def template_overall(layouts):
    best = min(layouts, key=lambda l: l["rank"])
    fails = best["compliance_summary"]["failed"]
    return {"text": f"Хамгийн өндөр үнэлгээтэй нь Хувилбар {best['id']} ({best['strategy_label']}). "
                    f"Норм дүрмийн {fails} зөрчилтэй." + (" Зөрчлийг доорх зөвлөмжийн дагуу засна уу." if fails else ""),
            "source": "template"}


# ---------------------------------------------------------------- AI
SYSTEM = (
    "Та Монгол Улсын амины орон сууцны эдэлбэр газрын төлөвлөлтийн мэргэжлийн зөвлөх. "
    "Танд норм дүрмийн заалтууд (R1...), layout хувилбаруудын хэмжилт, норм дүрмийн шалгалтын үр дүн өгөгдөнө. "
    "Дүрэм: (1) Зөвхөн өгөгдсөн тоо, шалгалтын үр дүнд тулгуурла; байхгүй хэмжээ, норм зохиож болохгүй. "
    "(2) Норм дурдах бүрдээ (R6) гэх мэтээр дугаарыг нь иш тат. "
    "(3) 'not_checked' төлөвтэй дүрмийг хангасан гэж бүү хэл. "
    "(4) Зөвлөмж нь тодорхой, тоотой байна (жишээ нь 'ногоон талбайг 40 м²-аар нэмэх'). "
    "(5) Энгийн, ойлгомжтой Монгол хэлээр бич. (6) Зөвхөн JSON буцаа. "
    "(7) Хувилбар бүрийн summary-д нарны тусгал (house_south_open_m, house_south_deviation_deg), "
    "салхины чиглэл (context.wind ба жорлонгийн байрлал), орц гарц (parking_to_gate_m)-ын хувьд "
    "яагаад тохиромжтой эсвэл тохиромжгүйг тайлбарла. Өгөгдөл нь null бол тэр сэдвийг алгас."
    # The 15 clauses that matter for a ger-district yard go straight into the system prompt (no vector DB needed).
    "\n\nНОРМ ДҮРМИЙН ЗААЛТУУД:\n"
    + "\n".join(f"{rid}: {r['title']}. Эх сурвалж: {r['source']}. \"{r['text']}\"" for rid, r in RULES.items())
    + "\n\nБАРИМТ БИЧГҮҮД:\n" + "\n".join(f"{k}: {v}" for k, v in DOCS.items())
)

WIND = ("Улаанбаатарт хойд, баруун хойд зүгийн салхи зонхилдог гэсэн ерөнхий таамаг. "
        "Тухайн газрын хэмжилт биш тул газар дээр нягтална.")


def _prompt(layouts, context):
    data = [
        {
            "id": l["id"], "strategy": l["strategy_label"], "rank": l["rank"],
            "rule_score": l["rule_score"], "ml_score": l.get("ml_score"),
            "metrics": {k: l["metrics"].get(k) for k in (
                "land_area", "building_area", "green_area", "utilization_pct", "building_coverage_pct",
                "green_pct", "open_area_pct", "placed_count", "requested_count", "house_to_street_m",
                "house_to_neighbor_m", "garage_to_house_m", "garage_to_street_m", "parking_to_street_m",
                "house_south_open_m", "house_south_deviation_deg", "parking_to_gate_m", "toilet_to_dwelling_m",
                "toilet_to_well_m", "house_to_neighbor_building_m")},
            "objects": [{"type": o["type"], "size_m": [o["width"], o["length"]], "placed": o["placed"],
                         # meters from the north-west corner of the plot: x to the east, y to the SOUTH
                         "center_east_south_m": [round(sum(p[i] for p in o["polygon"]) / len(o["polygon"]), 1) for i in (0, 1)]
                         if o["placed"] else None,
                         "note": o.get("note", "")} for o in l["objects"]],
            "compliance": [{k: c[k] for k in ("rule_id", "status", "requirement", "actual")} for c in l["compliance"]],
        }
        for l in layouts
    ]
    site = {**context, "wind": WIND}
    ids = ", ".join(f'"{l["id"]}"' for l in layouts)
    return (
        f"ТАЛБАЙН НӨХЦӨЛ:\n{json.dumps(site, ensure_ascii=False)}\n\n"
        f"LAYOUT ХУВИЛБАРУУД:\n{json.dumps(data, ensure_ascii=False)}\n\n"
        "Хариуг JSON-оор өг: overall = хувилбаруудыг харьцуулж аль нь яагаад "
        "тохиромжтойг 2-3 өгүүлбэрээр; layouts = хувилбар бүрт {id, summary (1-2 өгүүлбэр), pros, cons, "
        "suggestions (тоотой, тодорхой), rules (иш татсан R дугаарууд)}. Мөр бүр товч байна.\n"
        f"layouts дотор яг эдгээр id байна: {ids}."
    )


_LIST = {"type": "array", "items": {"type": "string"}}
SCHEMA = {
    "type": "object",
    "properties": {
        "overall": {"type": "string", "description": "2-3 өгүүлбэр харьцуулалт, зөвлөмж"},
        "layouts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"id": {"type": "string"}, "summary": {"type": "string"}, "pros": _LIST,
                               "cons": _LIST, "suggestions": _LIST, "rules": _LIST},
                "required": ["id", "summary", "pros", "cons", "suggestions", "rules"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["overall", "layouts"],
    "additionalProperties": False,
}


def explain_all(layouts, use_ai, context):
    """Fills layout['explanation'] for every layout and returns the overall comparison."""
    for layout in layouts:
        layout["explanation"] = template_explanation(layout)
    overall = template_overall(layouts)
    if not use_ai:
        return overall
    try:
        name, data = ai_client.ask_json(_prompt(layouts, context), SCHEMA, system=SYSTEM, timeout=120)
        per_layout = data.get("layouts", {})
        if isinstance(per_layout, list):  # tool-use schema returns a list of {"id": ...}
            per_layout = {str(item.get("id")): item for item in per_layout if isinstance(item, dict)}
        for layout in layouts:
            item = per_layout.get(layout["id"])
            if not item:
                continue
            layout["explanation"] = {
                "text": str(item.get("summary", "")),
                "source": name,
                "pros": [str(x) for x in item.get("pros", [])],
                "cons": [str(x) for x in item.get("cons", [])],
                "suggestions": [str(x) for x in item.get("suggestions", [])],
                "rules": [str(x) for x in item.get("rules", []) if str(x) in RULES],
            }
        if data.get("overall"):
            overall = {"text": str(data["overall"]), "source": name}
    except (ai_client.AIError, ValueError, AttributeError) as exc:
        print(f"[explainer] using template fallback: {exc}")
    return overall
