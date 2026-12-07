"""
Trains the layout-quality model (Member 3).

Input : data/ml/v2/layouts_features.csv  +  data/ml/v2/ratings_rater*.csv  (HUMAN ratings 1-5)
Output: backend/models/layout_model.joblib  and  backend/models/model_report.json

We compare 4 approaches with 5-fold cross-validation. The folds are split BY PLOT, so the model is
always tested on yards it has never seen, like a new user's yard:
  - "mean_baseline"   : always predicts the average rating (the dumbest guess)
  - "rule_score_only" : a straight line fitted on our hand-written rule score
  - "random_forest"   : RandomForestRegressor using all features
  - "xgboost"         : XGBRegressor using all features (on a Mac: brew install libomp)
The ML model with the lower MAE is saved. If it is not better than the baselines, the report says so.

Run from the backend folder:
    python -m app.ml.train_model
"""
import argparse
import json
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import GroupKFold, cross_val_predict

from app.ml.features import FEATURE_NAMES

ROOT = Path(__file__).resolve().parents[3]
MIN_ROWS = 40


def ml_models():
    models = {"random_forest": RandomForestRegressor(n_estimators=300, max_depth=6, min_samples_leaf=3, random_state=42)}
    try:
        from xgboost import XGBRegressor
        # Small trees, slow learning and subsampling: 300 rows are few, so avoid memorising them.
        models["xgboost"] = XGBRegressor(n_estimators=250, max_depth=3, learning_rate=0.05, subsample=0.8,
                                         colsample_bytree=0.8, min_child_weight=3, reg_lambda=2.0, random_state=42)
    except Exception as exc:  # XGBoostError when the OpenMP library is missing
        print(f"XGBoost is not available, training RandomForest only ({type(exc).__name__}).\n"
              "  Mac: brew install libomp, then run this again.\n")
    return models


def load_dataset(data_dir):
    features = pd.read_csv(data_dir / "layouts_features.csv")
    parts = []
    for path in sorted(data_dir.glob("ratings_rater*.csv")):
        df = pd.read_csv(path)
        df["rater"] = path.stem.replace("ratings_", "")
        parts.append(df)
    if not parts:
        raise SystemExit("No ratings_rater*.csv files found. Run build_rating_set first.")
    ratings = pd.concat(parts)
    ratings["rating"] = pd.to_numeric(ratings["rating"], errors="coerce")
    ratings = ratings.dropna(subset=["rating"])
    bad = ratings[(ratings["rating"] < 1) | (ratings["rating"] > 5)]
    if len(bad):
        raise SystemExit(f"Ratings must be 1-5. Fix these rows:\n{bad}")
    return features, ratings


def rater_agreement(ratings):
    """How much do two people disagree on the same layout? (noise level)"""
    pairs = ratings.groupby("layout_id")["rating"].agg(list)
    diffs = [abs(r[0] - r[1]) for r in pairs if len(r) >= 2]
    return round(float(np.mean(diffs)), 3) if diffs else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", default=str(ROOT / "data" / "ml" / "v2"))
    parser.add_argument("--out-dir", default=str(ROOT / "backend" / "models"))
    args = parser.parse_args()
    data_dir, out_dir = Path(args.data_dir), Path(args.out_dir)

    features, ratings = load_dataset(data_dir)
    target = ratings.groupby("layout_id")["rating"].agg(["mean", "count"]).reset_index()
    df = features.merge(target, on="layout_id")
    print(f"Rated layouts: {len(df)}  (individual ratings: {len(ratings)})")
    if len(df) < MIN_ROWS:
        raise SystemExit(f"Need at least {MIN_ROWS} rated layouts to train. Rate more first.")

    X = df[FEATURE_NAMES].fillna(-1)
    y = df["mean"]
    groups = df["plot_id"]
    if groups.nunique() < 5:
        raise SystemExit("Need rated layouts from at least 5 different plots.")
    cv = GroupKFold(n_splits=5)

    models = ml_models()
    candidates = {
        "mean_baseline": (DummyRegressor(strategy="mean"), X),
        "rule_score_only": (LinearRegression(), df[["rule_score"]]),
        **{name: (model, X) for name, model in models.items()},
    }
    results = {}
    for name, (model, Xm) in candidates.items():
        pred = cross_val_predict(model, Xm, y, cv=cv, groups=groups)
        results[name] = {
            "cv_mae": round(mean_absolute_error(y, pred), 3),
            "cv_r2": round(r2_score(y, pred), 3),
            "cv_spearman": round(float(pd.Series(pred).corr(y.reset_index(drop=True), method="spearman")), 3)
            if name != "mean_baseline" else None,
        }

    print("\n5-fold cross-validation, unseen plots (lower MAE = better):")
    for name, r in results.items():
        print(f"  {name:16s} MAE={r['cv_mae']:.3f}  R2={r['cv_r2']:.3f}  Spearman={r['cv_spearman']}")

    chosen = min(models, key=lambda name: results[name]["cv_mae"])
    model = models[chosen].fit(X, y)
    importance = sorted(zip(FEATURE_NAMES, model.feature_importances_), key=lambda t: -t[1])
    best = min(results, key=lambda k: results[k]["cv_mae"])
    agreement = rater_agreement(ratings)

    metadata = {
        "model_type": {"random_forest": "RandomForest", "xgboost": "XGBoost"}[chosen],
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "n_layouts": int(len(df)),
        "n_plots": int(groups.nunique()),
        "n_ratings": int(len(ratings)),
        "target": "average human rating 1-5",
        "cv_results": results,
        "cv_mae": results[chosen]["cv_mae"],
        "beats_baselines": best == chosen,
        "rater_mean_abs_difference": agreement,
        "feature_importance": {k: round(float(v), 4) for k, v in importance},
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": FEATURE_NAMES, "metadata": metadata}, out_dir / "layout_model.joblib")
    with open(out_dir / "model_report.json", "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2, ensure_ascii=False)

    print(f"\nTwo raters differ on average by {agreement} points (natural noise).")
    print("Top features:", ", ".join(f"{k}={v:.2f}" for k, v in importance[:5]))
    if best != chosen:
        print(f"\nHONEST NOTE: '{best}' did better than {chosen}. Say this in the report.")
    print(f"\nSaved {chosen} to {out_dir / 'layout_model.joblib'}")


if __name__ == "__main__":
    main()
