"""
Loads the trained model (if it exists) and predicts a 1-5 quality score.

If models/layout_model.joblib does not exist yet (or cannot be opened on this computer,
e.g. XGBoost without libomp on a Mac), predict() returns None and the API honestly
ranks by the rule-based score.
"""
from pathlib import Path

import joblib
import pandas as pd

from .features import FEATURE_NAMES, extract_features

MODEL_PATH = Path(__file__).resolve().parents[2] / "models" / "layout_model.joblib"

_cache = {"mtime": None, "bundle": None, "error": None}


def _load():
    if not MODEL_PATH.exists():
        return None
    mtime = MODEL_PATH.stat().st_mtime
    if _cache["mtime"] != mtime:  # reload automatically after re-training
        _cache.update(mtime=mtime, bundle=None, error=None)
        try:
            _cache["bundle"] = joblib.load(MODEL_PATH)
        except Exception as exc:  # XGBoost raises its own error type when libomp is missing
            _cache["error"] = f"{type(exc).__name__}: {str(exc).strip().splitlines()[0]}"
            print(f"[predictor] model cannot be loaded, using the rule score: {_cache['error']}")
    return _cache["bundle"]


def model_info():
    bundle = _load()
    if bundle is None:
        return {"available": False, "error": _cache["error"] if MODEL_PATH.exists() else None}
    return {"available": True, **bundle["metadata"]}


def predict(metrics_list, digits=2):
    bundle = _load()
    if bundle is None:
        return None
    X = pd.DataFrame([extract_features(m) for m in metrics_list], columns=FEATURE_NAMES)
    preds = bundle["model"].predict(X[bundle["features"]])
    scores = [float(min(5.0, max(1.0, p))) for p in preds]
    return scores if digits is None else [round(s, digits) for s in scores]
