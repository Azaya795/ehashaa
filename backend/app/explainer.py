"""
Layout explanations (Member 4).

Two sources, always labeled honestly in the API response:
  - "template": rule-based text built from the metrics. Always works, no AI.
  - "gemini"  : Google Gemini generates the text. Used only when a
                GEMINI_API_KEY is set AND the call succeeds within the timeout.
                On any error we fall back to the template.
"""
import json
import os

from dotenv import load_dotenv

load_dotenv()

TYPE_MN = {"house": "Байшин", "garage": "Гараж", "parking": "Зогсоол", "green": "Ногоон талбай"}


def template_explanation(layout):
    m = layout["metrics"]
    pros, cons, tips = [], [], []

    if m["placed_ratio"] == 1:
        pros.append("сонгосон бүх объект талбайд багтсан")
    else:
        missing = [TYPE_MN[o["type"]] for o in layout["objects"] if not o["placed"]]
        cons.append(f"{', '.join(missing)} багтсангүй")
        tips.append("багтаагүй объектын хэмжээг багасгах эсвэл setback/зайн дүрмийг бууруулах")

    u = m["utilization_pct"]
    if 35 <= u <= 65:
        pros.append(f"газар ашиглалт тэнцвэртэй ({u}%)")
    elif u < 35:
        cons.append(f"газар ашиглалт бага ({u}%), сул талбай их")
        tips.append("ногоон талбай эсвэл нэмэлт барилгыг томруулах боломжтой")
    else:
        cons.append(f"газар ашиглалт өндөр ({u}%), сул зай бага")
        tips.append("хөдөлгөөний зам, галын аюулгүй байдлын зайг шалгах")

    if m["green_pct"] >= 15:
        pros.append(f"ногоон талбай хангалттай ({m['green_pct']}%)")
    else:
        cons.append(f"ногоон талбай бага ({m['green_pct']}%)")
        tips.append("ногоон талбайг газрын 15%-иас дээш болгох")

    d = m.get("garage_to_house_m")
    if d is not None:
        (pros if d <= 6 else cons).append(f"гараж байшингаас {d} м зайтай")
    d = m.get("parking_to_street_m")
    if d is not None:
        if d <= 4:
            pros.append("зогсоол гудамж руу ойр тул машин орж гарахад хялбар")
        else:
            cons.append(f"зогсоол гудамжнаас {d} м зайтай")
            tips.append("зогсоолыг гудамжны тал руу ойртуулах")

    if not m["is_valid"]:
        cons.append("давхцал эсвэл зайн дүрмийн зөрчил бий")

    text = f"Хувилбар {layout['id']} ({layout['strategy_label']}). "
    if pros:
        text += "Давуу тал: " + "; ".join(pros) + ". "
    if cons:
        text += "Сул тал: " + "; ".join(cons) + ". "
    if tips:
        text += "Зөвлөмж: " + "; ".join(tips) + "."
    return {"text": text.strip(), "source": "template"}


def gemini_explanations(layouts, timeout_seconds=15):
    """Returns {layout_id: text} from Gemini, or None if unavailable/failed."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=timeout_seconds * 1000))
        summary = [
            {
                "id": l["id"],
                "strategy": l["strategy_label"],
                "metrics": {k: l["metrics"][k] for k in (
                    "land_area", "utilization_pct", "building_coverage_pct", "green_pct",
                    "open_area_pct", "placed_count", "requested_count", "is_valid",
                    "garage_to_house_m", "parking_to_street_m", "house_to_street_m")},
                "rank": l["rank"],
                "not_placed": [o["type"] for o in l["objects"] if not o["placed"]],
            }
            for l in layouts
        ]
        prompt = (
            "Та газрын төлөвлөлтийн зөвлөх. Доорх 2D layout хувилбаруудыг харьцуул. "
            "Хувилбар бүрт Монгол хэлээр 3-4 өгүүлбэр бич: давуу тал, сул тал, "
            "газар ашиглалтыг сайжруулах энгийн зөвлөмж. Зөвхөн өгөгдсөн тоонд тулгуурла, "
            "байхгүй мэдээлэл зохиож болохгүй. Дээд тал нь гудамж. "
            'Хариуг JSON хэлбэрээр: {"A": "...", "B": "...", "C": "..."}\n\n'
            + json.dumps(summary, ensure_ascii=False)
        )
        response = client.models.generate_content(
            model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
            contents=prompt,
            config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.4),
        )
        data = json.loads(response.text)
        return {str(k): str(v) for k, v in data.items()}
    except Exception as exc:  # network, quota, wrong key, bad JSON ...
        print(f"[explainer] Gemini failed, using template fallback: {exc}")
        return None


def explain_all(layouts, use_gemini):
    gem = gemini_explanations(layouts) if use_gemini else None
    for layout in layouts:
        if gem and gem.get(layout["id"]):
            layout["explanation"] = {"text": gem[layout["id"]], "source": "gemini"}
        else:
            layout["explanation"] = template_explanation(layout)
    return layouts


def gemini_configured():
    return bool(os.getenv("GEMINI_API_KEY", "").strip())
