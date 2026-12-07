"""
Builds the layout RATING dataset (Member 3): 15 real plots x 20 layouts = 300 layouts.

What it does:
  1. Reads the real ger-district fence outlines in data/real_plots/ (from OpenStreetMap + drawn by the team).
  2. Places house, ger, parking and pit toilet (often garage and lawn, too) 20 times on each plot with
     Shapely + random: about half of the layouts follow the rules, the rest are more or less careless,
     because the model must also see BAD layouts.
  3. Saves a 2D picture of each layout (no scores on it, so raters are not influenced).
  4. Saves the numeric features to data/ml/v2/layouts_features.csv.
  5. Gives each rater a CSV: 60 own layouts + 6 shared with the next rater (to measure how much people disagree).

Run from the backend folder:
    python -m app.ml.build_rating_set
"""
import argparse
import json
import random

import matplotlib

matplotlib.use("Agg")  # draw images without opening windows
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402
from matplotlib.patches import Circle  # noqa: E402
from shapely.geometry import Polygon  # noqa: E402

from app.entrances import frontage_constraints  # noqa: E402
from app.evaluation import measure  # noqa: E402
from app.labeling import RATING_SET, REAL_PLOTS  # noqa: E402
from app.layout_generator import STRATEGIES, generate_one, generate_random, to_output  # noqa: E402
from app.ml.features import FEATURE_NAMES, extract_features  # noqa: E402
from app.optimizer import LayoutProblem  # noqa: E402

COLORS = {"house": "#c48466", "ger": "#e8dcc6", "garage": "#8c9b97", "parking": "#c9cbc5", "toilet": "#91664c",
          "green": "#9ebc69"}
LABELS = {"house": "Байшин", "ger": "Гэр", "garage": "Гараж", "parking": "Зогсоол", "toilet": "Жорлон", "green": "Зүлэг"}
SHARED = 6


def random_objects(rng):
    w, l = rng.choice([(8, 6.3), (8, 7.5), (10, 8), (10, 10), (12, 8)])
    ger = rng.choice([5, 6])
    objs = [{"type": "house", "width": w, "length": l}, {"type": "ger", "width": ger, "length": ger},
            {"type": "parking", "width": 2.5, "length": 5, "vehicles": 1},
            {"type": "toilet", "width": 1.2, "length": 1.5}]
    if rng.random() < 0.4:
        objs.append({"type": "garage", "width": 4, "length": 6})
    if rng.random() < 0.6:
        objs.append({"type": "green", "width": rng.choice([6, 8, 10]), "length": rng.choice([6, 8, 10])})
    return objs


def draw(boundary, objects, gates, path):
    fig, ax = plt.subplots(figsize=(5.2, 5.2), dpi=100)
    xs, ys = zip(*(boundary + [boundary[0]]))
    ax.fill(xs, ys, color="#f1f3e6", zorder=0)
    ax.plot(xs, ys, color="#465b3e", linewidth=2.5)
    # Lawns first: a careless layout may put a building on top of one.
    for o in sorted((o for o in objects if o["placed"]), key=lambda o: o["type"] != "green"):
        shape = Polygon(o["polygon"])
        if o["type"] == "ger":
            ax.add_patch(Circle((shape.centroid.x, shape.centroid.y), o["width"] / 2, facecolor=COLORS["ger"],
                                edgecolor="#333", alpha=.9))
        else:
            ax.fill(*shape.exterior.xy, facecolor=COLORS[o["type"]], edgecolor="#333", alpha=.9)
        ax.annotate(LABELS[o["type"]], (shape.centroid.x, shape.centroid.y), ha="center", va="center", fontsize=8,
                    xytext=(0, 10 if o["type"] == "toilet" else 0), textcoords="offset points")
    for gate in gates:
        (x1, y1), (x2, y2) = gate["start"], gate["end"]
        ax.plot([x1, x2], [y1, y2], color="#c0392b", linewidth=6, solid_capstyle="butt")
        if gate["kind"] == "vehicle":
            inner = Polygon(gate["clearance"]).centroid
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2
            ax.annotate("Хаалга\n(гудамж)", (mx, my), (mx - 2.0 * (inner.x - mx), my - 2.0 * (inner.y - my)),
                        ha="center", va="center", fontsize=8, color="#c0392b")
    left, bottom, right, top = min(xs), max(ys), max(xs), min(ys)
    ax.plot([left, left + 5], [bottom + 4.5] * 2, color="black", linewidth=2)
    ax.text(left + 2.5, bottom + 4, "5 м", ha="center", fontsize=8)
    ax.annotate("", (right + 3, top), (right + 3, top + 5), arrowprops={"arrowstyle": "->"})  # north is up
    ax.text(right + 3, top - .5, "Х", ha="center", va="bottom", fontsize=10)
    missing = [LABELS[o["type"]] for o in objects if not o["placed"]]
    if missing:
        ax.set_title(f"БАГТААГҮЙ: {', '.join(missing)}", fontsize=9)
    ax.set_xlim(left - 5, right + 5)
    ax.set_ylim(bottom + 5.5, top - 5)  # y grows down, like the web app
    ax.set_aspect("equal")
    ax.axis("off")
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)


def one_layout(plot, rng):
    """Returns (source label, Constraints, gates, objects)."""
    boundary = plot["boundary"]
    entrances, cons = frontage_constraints(boundary, plot["street_side"], plot["gate_hint"], 1)
    objects = random_objects(rng)
    kind = rng.choices(["strategy", "valid", "careless"], [.15, .4, .45])[0]
    if kind == "strategy":
        _, strategy, _ = rng.choice(STRATEGIES)
        return f"strategy:{strategy}", cons, entrances["gates"], generate_one(boundary, objects, strategy, cons)
    if kind == "valid":  # the same random placement as generation 0 of the genetic algorithm
        problem = LayoutProblem(boundary, objects, cons)
        return "random:valid", cons, entrances["gates"], to_output(problem.frame, problem.items(problem.random_genes()))
    sloppiness = rng.choice([0.2, 0.4, 0.7])
    return f"random:sloppiness={sloppiness}", cons, entrances["gates"], \
        generate_random(boundary, objects, rng, cons, sloppiness)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-plot", type=int, default=20)
    parser.add_argument("--raters", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    for path in RATING_SET.glob("ratings_rater*.csv"):
        if pd.read_csv(path)["rating"].notna().any():
            raise SystemExit(f"STOP: {path.name} already has ratings. New pictures would not match them.\n"
                             "If you really want to start again, move the data/ml/v2 folder away first.")
    plots = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(REAL_PLOTS.glob("*.json"))]
    if not plots:
        raise SystemExit("No plots in data/real_plots. Run: python -m app.ml.fetch_real_plots")

    rng = random.Random(args.seed)
    random.seed(args.seed)  # LayoutProblem uses the global generator
    img_dir = RATING_SET / "rating_images"
    img_dir.mkdir(parents=True, exist_ok=True)

    jobs = [plot for plot in plots for _ in range(args.per_plot)]
    rng.shuffle(jobs)  # every rater sees every kind of plot
    rows, records = [], []
    for i, plot in enumerate(jobs, start=1):
        layout_id = f"L{i:04d}"
        source, cons, gates, objects = one_layout(plot, rng)
        measured = measure(plot["boundary"], objects, cons)
        draw(plot["boundary"], objects, gates, img_dir / f"{layout_id}.png")
        rows.append({"layout_id": layout_id, "plot_id": plot["id"], "source": source, "rule_score": measured["rule_score"],
                     **dict(zip(FEATURE_NAMES, extract_features(measured["metrics"])))})
        records.append({"layout_id": layout_id, "plot_id": plot["id"], "objects": objects})

    pd.DataFrame(rows).to_csv(RATING_SET / "layouts_features.csv", index=False)
    with open(RATING_SET / "layouts.jsonl", "w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    own = [[row["layout_id"] for row in rows[r::args.raters]] for r in range(args.raters)]
    for r in range(args.raters):
        ids = own[r] + own[(r + 1) % args.raters][:SHARED]
        pd.DataFrame({"layout_id": ids, "rating": ""}).to_csv(RATING_SET / f"ratings_rater{r + 1}.csv", index=False)
    print(f"Created {len(rows)} layouts of {len(plots)} plots in {img_dir}")
    print(f"Next: LABELING=1 in backend/.env, open the app, page 'Үнэлгээ'. {len(own[0]) + SHARED} layouts per person.")


if __name__ == "__main__":
    main()
