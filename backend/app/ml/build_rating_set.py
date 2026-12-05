"""
Builds the layout RATING dataset (Member 3, Day 4).

What it does:
  1. Makes many layouts (good AND bad) on sample + randomly shaped plots.
  2. Saves a picture of each layout to data/ml/rating_images/L0001.png
     (no scores on the picture, so raters are not influenced).
  3. Saves the numeric features to data/ml/layouts_features.csv.
  4. Gives each of the 5 raters a CSV to fill in:
     data/ml/ratings_rater1.csv ... ratings_rater5.csv
     Every layout is rated by 2 different people.

Run from the backend folder:
    python -m app.ml.build_rating_set
"""
import argparse
import json
import random
from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # draw images without opening windows
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

from app.compliance import check_compliance  # noqa: E402
from app.layout_generator import STRATEGIES, generate_one, generate_random  # noqa: E402
from app.metrics import compute_metrics, rule_score  # noqa: E402
from app.ml.features import FEATURE_NAMES, extract_features  # noqa: E402
from app.plot_utils import load_samples, rectangle  # noqa: E402
from app.regulations import Constraints  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "data" / "ml"
COLORS = {"house": "#e07a5f", "garage": "#7d8597", "parking": "#f2cc8f", "green": "#81b29a"}
LABELS = {"house": "House", "garage": "Garage", "parking": "Parking", "green": "Green"}


def random_plot(rng):
    shape = rng.choice(["rect", "rect", "trapezoid", "L"])
    w, l = rng.uniform(15, 40), rng.uniform(18, 45)
    if shape == "rect":
        return rectangle(round(w, 1), round(l, 1))
    if shape == "trapezoid":
        cut = rng.uniform(2, w * 0.3)
        return [[0, 0], [w, 0], [w - cut, l], [0, l]]
    cw, cl = w * rng.uniform(0.3, 0.5), l * rng.uniform(0.3, 0.5)
    return [[0, 0], [w, 0], [w, l - cl], [w - cw, l - cl], [w - cw, l], [0, l]]


def random_objects(rng):
    objs = [{"type": "house", "width": rng.choice([8, 9, 10, 12]), "length": rng.choice([8, 10, 12])}]
    if rng.random() < 0.8:
        objs.append({"type": "garage", "width": rng.choice([3.5, 4, 6]), "length": 6})
    if rng.random() < 0.8:
        objs.append({"type": "parking", "width": rng.choice([5, 6]), "length": 5})
    if rng.random() < 0.9:
        objs.append({"type": "green", "width": rng.choice([5, 6, 8, 10]), "length": rng.choice([5, 6, 8, 10])})
    return objs


def draw(boundary, objects, path):
    fig, ax = plt.subplots(figsize=(4, 4), dpi=90)
    xs, ys = zip(*(boundary + [boundary[0]]))
    ax.fill(xs, ys, color="#f4f1de", zorder=0)
    ax.plot(xs, ys, color="black", linewidth=2)
    for o in objects:
        if not o["placed"]:
            continue
        px, py = zip(*(o["polygon"] + [o["polygon"][0]]))
        ax.fill(px, py, color=COLORS[o["type"]], alpha=0.85, edgecolor="black")
        cx, cy = sum(px[:-1]) / 4, sum(py[:-1]) / 4
        ax.text(cx, cy, LABELS[o["type"]], ha="center", va="center", fontsize=7)
    missing = [LABELS[o["type"]] for o in objects if not o["placed"]]
    title = "STREET (top)" + (f"\nNOT PLACED: {', '.join(missing)}" if missing else "")
    ax.set_title(title, fontsize=8)
    ax.set_aspect("equal")
    ax.invert_yaxis()  # y grows down, like the web app
    ax.axis("off")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--n", type=int, default=250, help="number of layouts")
    parser.add_argument("--raters", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    img_dir = OUT_DIR / "rating_images"
    img_dir.mkdir(parents=True, exist_ok=True)
    samples = [s["boundary"] for s in load_samples()]

    rows, records = [], []
    i = 0
    while i < args.n:
        boundary = rng.choice(samples) if rng.random() < 0.4 else random_plot(rng)
        objects = random_objects(rng)
        # Half follow the Mongolian norms, half use simple custom spacing (more variety).
        if rng.random() < 0.5:
            cons = Constraints(mode="standard")
        else:
            cons = Constraints(mode="custom", min_spacing=rng.choice([1.0, 2.0, 3.0]),
                               setback=rng.choice([0.5, 1.5, 3.0]))
        if rng.random() < 0.35:
            _, strategy, _ = rng.choice(STRATEGIES)
            placed = generate_one(boundary, objects, strategy, cons)
            source = f"strategy:{strategy}:{cons.mode}"
        else:
            sloppiness = rng.choice([0.0, 0.0, 0.3, 0.6])
            placed = generate_random(boundary, objects, rng, cons, sloppiness)
            source = f"random:{cons.mode}:sloppiness={sloppiness}"

        m = compute_metrics(boundary, placed, cons)
        _, summary = check_compliance(m, placed)
        m["norm_fail_count"] = summary["failed"]
        i += 1
        layout_id = f"L{i:04d}"
        draw(boundary, placed, img_dir / f"{layout_id}.png")
        rows.append({"layout_id": layout_id, "source": source, "rule_score": rule_score(m, summary),
                     **dict(zip(FEATURE_NAMES, extract_features(m)))})
        records.append({"layout_id": layout_id, "boundary": boundary, "objects": placed,
                        "mode": cons.mode, "min_spacing": cons.min_spacing, "setback": cons.setback})

    pd.DataFrame(rows).to_csv(OUT_DIR / "layouts_features.csv", index=False)
    with open(OUT_DIR / "layouts.jsonl", "w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r) + "\n")

    # Each layout goes to 2 different raters.
    per_rater = {r: [] for r in range(1, args.raters + 1)}
    for idx, row in enumerate(rows):
        a = idx % args.raters + 1
        b = (idx + 1) % args.raters + 1
        per_rater[a].append(row["layout_id"])
        per_rater[b].append(row["layout_id"])
    for r, ids in per_rater.items():
        path = OUT_DIR / f"ratings_rater{r}.csv"
        if path.exists():
            print(f"SKIP {path.name} (already exists - not overwriting your ratings)")
            continue
        pd.DataFrame({"layout_id": ids, "rating": [""] * len(ids)}).to_csv(path, index=False)

    print(f"Created {len(rows)} layouts in {img_dir}")
    print("Next: each member opens data/ml/ratings_raterN.csv and fills 'rating' (1-5).")


if __name__ == "__main__":
    main()
