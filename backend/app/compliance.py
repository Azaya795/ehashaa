"""
Checks a layout against the Mongolian norms in app/regulations.py (Member 1 + 4).

Every item says which rule it checks, what the rule requires, what the layout
actually has, and one of four statuses:
  pass         - the rule is met
  fail         - the rule is broken
  info         - measured and shown, but the norm gives no exact number
  not_checked  - we do not have the data (e.g. neighbour buildings, trees)
"""
from .regulations import NEIGHBOR_WINDOW_DISTANCE, RULES, TOILET_DWELLING_DISTANCE, TOILET_WELL_DISTANCE, Constraints


def _item(rule_id, status, requirement, actual):
    rule = RULES[rule_id]
    return {"rule_id": rule_id, "title": rule["title"], "source": rule["source"],
            "status": status, "requirement": requirement, "actual": actual}


def _min_check(rule_id, value, minimum, what, requested):
    if value is None:
        # Requested but not placed = the norms made it impossible -> counts as a failure.
        status = "fail" if requested else "not_checked"
        return _item(rule_id, status, f"≥ {minimum:g} м", f"{what} байрлаагүй" if requested else f"{what} сонгоогүй")
    return _item(rule_id, "pass" if value >= minimum - 0.01 else "fail", f"≥ {minimum:g} м", f"{value:g} м")


def check_compliance(m, objects, street_kind="street", *, entered_red_line=True):
    """Always uses the Mongolian norms, even if the layout was made in 'custom' mode."""
    norm = Constraints(mode="standard", street_kind=street_kind)
    house_street, house_side = norm.edge["house"]
    garage_street, garage_side = norm.edge["garage"]
    types = {o["type"] for o in objects if o["placed"]}
    asked = {o["type"] for o in objects}

    items = [
        _min_check("R1", m["house_to_street_m"], house_street, "Байшин", "house" in asked),
        _min_check("R2", m["garage_to_street_m"], garage_street, "Гараж", "garage" in asked),
        _min_check("R3", m["house_to_neighbor_m"], house_side, "Байшин", "house" in asked),
        _min_check("R4", m["garage_to_neighbor_m"], garage_side, "Гараж", "garage" in asked),
        _min_check("R5", m["garage_to_house_m"], norm.pair_gap("house", "garage"), "Гараж/байшин",
                   {"house", "garage"} <= asked),
    ]
    if not entered_red_line:
        for item in items[:2]:
            item["status"] = "not_checked"
            item["actual"] = f"Улаан шугам оруулаагүй · орц талын хилийн тооцоо: {item['actual']}"

    limit = norm.coverage_limit_pct(m["land_area"])
    items.append(_item("R6", "pass" if m["building_coverage_pct"] <= limit + 1e-6 else "fail",
                       f"≤ {limit:g}% ({m['land_area']:g} м² газар)", f"{m['building_coverage_pct']:g}%"))

    if "green" in types:
        items.append(_item("R7", "pass" if m["green_pct"] >= norm.green_target_pct - 1e-6 else "fail",
                           f"≥ {norm.green_target_pct:g}%", f"{m['green_pct']:g}%"))
    else:
        items.append(_item("R7", "fail", f"≥ {norm.green_target_pct:g}%",
                           "Ногоон талбай байрлаагүй" if "green" in asked else "Ногоон талбай сонгоогүй"))

    if "parking" in types:
        items.append(_item("R8", "pass" if m["boundary_violations"] == 0 else "fail",
                           "Газрын хил дотор", "Хил дотор" if m["boundary_violations"] == 0 else "Хилээс гарсан"))
    else:
        items.append(_item("R8", "not_checked", "Газрын хил дотор", "Зогсоол сонгоогүй"))

    sun = m["house_south_open_m"]
    items.append(_item("R9", "info", "Өмнө тал нээлттэй (тоон норм байхгүй)",
                       f"Өмнө талд {sun:g} м чөлөөтэй" if sun is not None else "Байшин байхгүй"))
    items.append(_item("R10", "not_checked", "≥3 мод, хананаас 5 м", "Мод төлөвлөөгүй"))
    if m.get("house_to_neighbor_building_m") is not None:
        items.append(_min_check("R11", m["house_to_neighbor_building_m"], NEIGHBOR_WINDOW_DISTANCE, "Байшин", True))
        items[-1]["actual"] += " (OpenStreetMap)"
    else:
        items.append(_item("R11", "not_checked", "≥ 6 м", "Хөршийн барилгын мэдээлэл байхгүй"))
    items.append(_item("R12", "not_checked", "≤ 10 м / ≤ 4.8 м", "2D загварт өндөр байхгүй"))

    if "toilet" in asked:
        distance = m["toilet_to_dwelling_m"]
        if distance is None:
            status = "fail" if "toilet" not in types else "not_checked"
            detail = "Жорлон байрлаагүй" if status == "fail" else "Газарт байршуулсан сууцны мэдээлэл алга"
            items.append(_item("R13", status, f"≥ {TOILET_DWELLING_DISTANCE:g} м", detail))
        else:
            items.append(_min_check("R13", distance, TOILET_DWELLING_DISTANCE, "Жорлон", True))
        items.append(_item("R14", "not_checked", "Хөршийн барилга, усны цэг, үерийн усны урсац, ноёлох салхи, хөрс",
                           "Талбай болон хөрш газрын нөхцөлийг газар дээр нь нягтална."))

    if {"toilet", "well"} <= asked:
        items.append(_min_check("R15", m["toilet_to_well_m"], TOILET_WELL_DISTANCE, "Жорлон/худаг", True))

    summary = {s: sum(1 for i in items if i["status"] == s) for s in ("pass", "fail", "info", "not_checked")}
    return items, {"passed": summary["pass"], "failed": summary["fail"],
                   "info": summary["info"], "not_checked": summary["not_checked"]}
