"""
Loads the trained model (if it exists) and predicts a 1-5 quality score.

If models/layout_rf.joblib does not exist yet (before Day 5 training),
predict() returns None and the API honestly ranks by the rule-based score.
"""
from pathlib import Path

import joblib
import pandas as pd

from .features import FEATURE_NAMES, extract_features

MODEL_PATH = Path(__file__).resolve().parents[2] / "models" / "layout_rf.joblib"

_cache = {"mtime": None, "bundle": None}


def _load():
    if not MODEL_PATH.exists():
        return None
    mtime = MODEL_PATH.stat().st_mtime
    if _cache["mtime"] != mtime:  # reload automatically after re-training
        _cache["bundle"] = joblib.load(MODEL_PATH)
        _cache["mtime"] = mtime
    return _cache["bundle"]


def model_info():
    bundle = _load()
    if bundle is None:
        return {"available": False}
    return {"available": True, **bundle["metadata"]}


def predict(metrics_list):
    bundle = _load()
    if bundle is None:
        return None
    X = pd.DataFrame([extract_features(m) for m in metrics_list], columns=FEATURE_NAMES)
    preds = bundle["model"].predict(X[bundle["features"]])
    return [round(float(min(5.0, max(1.0, p))), 2) for p in preds]
