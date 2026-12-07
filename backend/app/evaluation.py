"""
One place that measures a layout: metrics + norm checks + rule score.

The API, the genetic algorithm and the ML rating dataset all call measure(),
so the model is trained on exactly the same numbers it sees in the app.
"""
from .compliance import check_compliance
from .metrics import compute_metrics, rule_score


def measure(boundary, objects, cons):
    m = compute_metrics(boundary, objects, cons)
    items, summary = check_compliance(m, objects, cons.street_kind, entered_red_line=bool(cons.red_line))
    parking = next((obj for obj in objects if obj["type"] == "parking" and obj["placed"]), None)
    m["parking_spaces"] = (parking.get("vehicles") or 0) if parking else 0
    m["norm_fail_count"] = summary["failed"]
    return {"metrics": m, "compliance": items, "compliance_summary": summary, "rule_score": rule_score(m, summary)}
