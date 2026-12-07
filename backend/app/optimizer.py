"""
Genetic algorithm (DEAP) that searches for the Top-3 layouts of one plot.

  Generation 0   50 layouts: 3 from the hand-written strategies + 47 random ones.
  Stage 1        HARD CONSTRAINTS (Shapely): inside the plot, setbacks, no overlaps, minimum norm
                 distances, usable driveway. A layout that breaks one gets score 0 and dies out.
  Stage 2        Every surviving layout gets a 1-5 score from the trained ML model. Until the team has
                 trained a model, the transparent rule score (0-100, rescaled to 1-5) is used instead.
  Evolution      10 generations of tournament selection, crossover and mutation.
  Result         The 3 best layouts that also LOOK different from each other.

A gene is one object's footprint (x0, y0, x1, y1) in the street-aligned frame, or None if the object
did not fit. An individual is one gene per object.
"""
import math
import random
import threading

import numpy as np
import shapely
from deap import base, creator, tools

from .evaluation import measure
from .layout_generator import (PLACE_ORDER, SIZE_CATALOG, STRATEGIES, _candidates, _costs, _drives, _fit_mask, _Frame,
                               plan_strategy, to_output)
from .ml import predictor

POPULATION = 50
GENERATIONS = 10
ELITES = 4
CROSSOVER_P = 0.5
MUTATION_P = 0.7
EXTRA_BONUS = 0.1     # points for each suggested extra (bins, playground, court) that also fits
COMFORT_WEIGHT = 0.3  # points on the 1-5 scale, only decides between similarly scored layouts

# The scores say little about where these stand, so the strategies' own preferences break ties
# (ger to the north, toilet at the back, bins by the gate, garden by the greenhouse ...).
COMFORT_KINDS = {"ger", "toilet", "garage", "greenhouse", "garden", "tank", "waste", "playground", "basketball", "well"}

# Compared left to right: requested objects placed, fewest norm violations, score.
creator.create("LayoutFitness", base.Fitness, weights=(1.0, 1.0, 1.0))
creator.create("LayoutGenes", list, fitness=creator.LayoutFitness)
REJECTED = (-1.0, -99.0, 0.0)

# DEAP draws from Python's global random module. The lock + fixed seed make the same plot
# always give the same plans, even when several requests arrive at once.
_LOCK = threading.Lock()


class LayoutProblem:
    """The random placement, mutation and checking rules for one plot and one list of objects."""

    def __init__(self, boundary, objects, cons, fill_open_space=False, exclude_suggestions=()):
        self.boundary, self.cons = boundary, cons
        self.frame = _Frame(boundary, cons)
        self.fill_open_space, self.exclude = fill_open_space, exclude_suggestions
        objects = list(objects)
        if fill_open_space:
            asked = {obj["type"] for obj in objects}
            for kind in ("waste", "playground", "basketball"):
                if kind not in asked and kind not in exclude_suggestions:
                    width, length = SIZE_CATALOG[kind][0]
                    objects.append({"type": kind, "width": width, "length": length, "suggested": True})
        # The parking bay goes first (it depends on the gate), extras go last.
        self.objects = sorted(objects, key=lambda o: (not o.get("vehicles"), bool(o.get("suggested")),
                                                      PLACE_ORDER[o["type"]], -o["width"] * o["length"]))
        self._bays = {}

    # ------------------------------------------------------------ genes <-> items
    def item(self, obj, gene):
        item = {"type": obj["type"], "obj": obj, "geom": None, "drive": None, "note": ""}
        if gene is None:
            return item
        x0, y0, x1, y1 = gene
        item["geom"] = shapely.box(x0, y0, x1, y1)
        if obj.get("vehicles"):
            item["drive"] = _drives(self.frame, np.array([(x0 + x1) / 2]), np.array([(y0 + y1) / 2]),
                                    x1 - x0, y1 - y0, obj["vehicles"])[1][0]
        if obj["type"] == "green":
            item["size"] = (x1 - x0, y1 - y0)
            if item["geom"].area > obj["width"] * obj["length"] * 1.01:
                item["note"] = (f"30%-ийн шаардлагын (R7) дагуу {obj['width']:g}×{obj['length']:g} м-ээс "
                                f"{x1 - x0:.1f}×{y1 - y0:.1f} м болгож томруулав")
        return item

    def items(self, genes):
        return [self.item(obj, gene) for obj, gene in zip(self.objects, genes)]

    def seed(self, strategy):
        """A hand-written strategy's layout, as genes."""
        left = plan_strategy(self.frame, [o for o in self.objects if not o.get("suggested")], strategy,
                             self.fill_open_space, self.exclude)
        genes = []
        for obj in self.objects:
            found = next(p for p in left if p["obj"] is obj or (obj.get("suggested") and p["type"] == obj["type"]))
            left = [p for p in left if p is not found]
            genes.append(found["geom"].bounds if found["geom"] is not None else None)
        return genes

    # ------------------------------------------------------------ random placement
    def _sizes(self, obj):
        w, l = obj["width"], obj["length"]
        if obj["type"] != "green" or self.cons.mode != "standard":
            return [(w, l)]
        target = self.cons.green_target_pct / 100 * self.frame.poly.area * 1.02
        if w * l >= target:
            return [(w, l)]
        sizes = []  # rule R7: try the full 30 % first, then smaller lawns
        for area in np.linspace(target, w * l, 4):
            for aspect in random.sample((1.0, 1.5, 2.0, 3.0), 4):
                sizes.append((math.sqrt(area * aspect), math.sqrt(area / aspect)))
        return sizes

    def random_gene(self, obj, placed):
        """A random spot that respects everything already placed, or None."""
        kind, zone = obj["type"], self.frame.zones[obj["type"]]
        if zone is None:
            return None
        if obj.get("vehicles"):
            return self._random_bay(obj, zone)
        if kind in ("playground", "basketball"):
            least = SIZE_CATALOG[kind][0]
            if min(obj["width"], obj["length"]) < least[0] or max(obj["width"], obj["length"]) < least[1]:
                return None
        min_x, min_y, max_x, max_y = zone.bounds
        for w, l in self._sizes(obj):
            tries = 160
            turn = np.array([random.random() < .5 for _ in range(tries)])
            bw, bl = np.where(turn, l, w), np.where(turn, w, l)
            u = np.array([random.random() for _ in range(2 * tries)]).reshape(2, tries)
            x = min_x + u[0] * np.maximum(max_x - min_x - bw, 0)
            y = min_y + u[1] * np.maximum(max_y - min_y - bl, 0)
            boxes = shapely.box(x, y, x + bw, y + bl)
            ok = np.flatnonzero(_fit_mask(boxes, zone, placed, kind, self.cons))
            if len(ok):
                return boxes[ok[0]].bounds
        return None

    def _random_bay(self, obj, zone):
        key = (obj["width"], obj["length"], obj["vehicles"])
        if key not in self._bays:
            found = []
            if self.frame.gate_x is not None:
                for boxes, cx, cy in _candidates(zone, obj["width"], obj["length"], self.frame.step, rotate=False,
                                                 anchors=(self.frame.gate_x,)):
                    ok = shapely.contains(zone, boxes) & _drives(self.frame, cx, cy, obj["width"], obj["length"],
                                                                 obj["vehicles"])[0]
                    found += [b.bounds for b in boxes[ok]]
            self._bays[key] = found
        return random.choice(self._bays[key]) if self._bays[key] else None

    def random_genes(self):
        placed, genes = [], []
        for obj in self.objects:
            gene = self.random_gene(obj, placed)
            genes.append(gene)
            if gene is not None:
                placed.append(self.item(obj, gene))
        return genes

    # ------------------------------------------------------------ stage 1: hard constraints
    def is_feasible(self, genes):
        placed = []
        for obj, gene in zip(self.objects, genes):
            if gene is None:
                continue
            item, zone = self.item(obj, gene), self.frame.zones[obj["type"]]
            if zone is None or not _fit_mask(np.array([item["geom"]]), zone, placed, obj["type"], self.cons)[0]:
                return False
            if obj.get("vehicles"):
                x0, y0, x1, y1 = gene
                if not _drives(self.frame, np.array([(x0 + x1) / 2]), np.array([(y0 + y1) / 2]),
                               x1 - x0, y1 - y0, obj["vehicles"], placed)[0][0]:
                    return False
            placed.append(item)
        return True

    # ------------------------------------------------------------ stage 2: scoring
    def comfort(self, genes):
        placed = [p for p in self.items(genes) if p["geom"] is not None]
        costs = []
        for p in placed:
            if p["type"] in COMFORT_KINDS:
                c = p["geom"].centroid
                others = [q for q in placed if q is not p]
                costs.append(float(_costs("house_back", p["type"], np.array([p["geom"]]), np.array([c.x]),
                                          np.array([c.y]), self.frame, others, 0.5)[0]))
        return -sum(costs) / len(costs) if costs else 0.0

    def evaluate(self, population, archive):
        """Assign fitness to new individuals. Returns how many broke a hard constraint."""
        new = [ind for ind in population if not ind.fitness.valid]
        feasible = []
        for ind in new:
            key = _key(ind)
            if key in archive:
                ind.fitness.values = archive[key]["fitness"]
            elif self.is_feasible(ind):
                feasible.append((ind, self._measured(ind)))
            else:
                ind.fitness.values = REJECTED
        rejected = sum(ind.fitness.valid and ind.fitness.values == REJECTED for ind in new)
        if feasible:
            ml = predictor.predict([entry["metrics"] for _, entry in feasible], digits=None)
            for i, (ind, entry) in enumerate(feasible):
                entry["ml_score"] = None if ml is None else ml[i]
                entry["score"] = 1 + entry["rule_score"] / 25 if ml is None else ml[i]
                placed = [obj for obj, gene in zip(self.objects, ind) if gene is not None]
                extras = sum(bool(obj.get("suggested")) for obj in placed)
                entry["fitness"] = (len(placed) - extras, -entry["compliance_summary"]["failed"],
                                    entry["score"] + EXTRA_BONUS * extras + COMFORT_WEIGHT * self.comfort(ind))
                ind.fitness.values = entry["fitness"]
                archive[_key(ind)] = entry
        return rejected

    def _measured(self, genes):
        objects = to_output(self.frame, self.items(genes))
        return {"genes": list(genes), "objects": objects, **measure(self.boundary, objects, self.cons)}

    # ------------------------------------------------------------ evolution operators
    def crossover(self, a, b):
        """Swap whole objects between two parents."""
        for i in range(len(a)):
            if random.random() < 0.5:
                a[i], b[i] = b[i], a[i]
        return a, b

    def mutate(self, genes):
        """Nudge one or two objects, or move one to a new free spot."""
        for i in random.sample(range(len(genes)), min(len(genes), random.choice((1, 1, 2)))):
            obj = self.objects[i]
            if genes[i] is None or obj.get("vehicles") or random.random() < 0.4:
                others = [self.item(o, g) for j, (o, g) in enumerate(zip(self.objects, genes)) if j != i and g is not None]
                genes[i] = self.random_gene(obj, others) or genes[i]
                continue
            x0, y0, x1, y1 = genes[i]
            w, l = x1 - x0, y1 - y0
            x0, y0 = x0 + random.gauss(0, 1.2), y0 + random.gauss(0, 1.2)
            if random.random() < 0.15:
                w, l = l, w
            genes[i] = (x0, y0, x0 + w, y0 + l)
        return (genes,)

    # ------------------------------------------------------------ Top-3
    def difference(self, a, b):
        """Average distance the requested objects moved, relative to the plot size."""
        moves = []
        for obj, p, q in zip(self.objects, a, b):
            if not obj.get("suggested") and (p or q):
                moves.append(math.hypot(p[0] + p[2] - q[0] - q[2], p[1] + p[3] - q[1] - q[3]) / 2 if p and q else 5.0)
        x0, y0, x1, y1 = self.frame.poly.bounds
        return sum(moves) / len(moves) / math.hypot(x1 - x0, y1 - y0) if moves else 0.0

    def top(self, archive, count=3):
        ordered = sorted(archive.values(), key=lambda e: e["fitness"], reverse=True)
        best_tier = [e for e in ordered if e["fitness"][:2] == ordered[0]["fitness"][:2]]
        chosen = []
        # Ask for clearly different layouts first and relax only if the plot is too tight.
        for pool in (best_tier, ordered):
            for threshold in (0.15, 0.08, 0.03, 0.0):
                for entry in pool:
                    if len(chosen) == count:
                        break
                    if all(entry is not c and self.difference(entry["genes"], c["genes"]) >= threshold for c in chosen):
                        chosen.append(entry)
        return sorted(chosen, key=lambda e: (e["fitness"][:2], e["score"]), reverse=True)

    def label(self, entry):
        item = next((p for p in self.items(entry["genes"]) if p["type"] == "house" and p["geom"] is not None), None)
        if item is None:
            return "Оновчилсон байрлал"
        _, min_y, _, max_y = self.frame.poly.bounds
        depth = (item["geom"].centroid.y - min_y) / (max_y - min_y)
        where = "гудамжны талд" if depth < 0.4 else "хашааны ард" if depth > 0.6 else "хашааны голд"
        return f"Байшин {where}, өмнө талдаа {entry['metrics']['house_south_open_m']:.0f} м чөлөөтэй"


def _key(genes):
    return tuple(None if g is None else tuple(round(v, 2) for v in g) for g in genes)


def optimize_layouts(boundary, objects, cons, fill_open_space=False, exclude_suggestions=(),
                     population_size=POPULATION, generations=GENERATIONS, seed=42):
    """Returns (top-3 layouts with their measurements, information about the search)."""
    problem = LayoutProblem(boundary, objects, cons, fill_open_space, exclude_suggestions)
    with _LOCK:
        state = random.getstate()
        random.seed(seed)
        try:
            archive, info = _evolve(problem, population_size, generations)
        finally:
            random.setstate(state)
    layouts = []
    for layout_id, entry in zip("ABC", problem.top(archive)):
        ml_score = entry["ml_score"]
        layouts.append({"id": layout_id, "strategy": "genetic", "strategy_label": problem.label(entry),
                        "ml_score": None if ml_score is None else round(ml_score, 2), "rank": len(layouts) + 1,
                        **{k: entry[k] for k in ("objects", "metrics", "compliance", "compliance_summary", "rule_score")}})
    return layouts, info


def _evolve(problem, population_size, generations):
    toolbox = base.Toolbox()
    toolbox.register("individual", tools.initIterate, creator.LayoutGenes, problem.random_genes)
    toolbox.register("population", tools.initRepeat, list, toolbox.individual)
    toolbox.register("mate", problem.crossover)
    toolbox.register("mutate", problem.mutate)
    toolbox.register("select", tools.selTournament, tournsize=3)

    archive, history = {}, []
    seeds = [creator.LayoutGenes(problem.seed(strategy)) for _, strategy, _ in STRATEGIES]
    population = seeds + toolbox.population(n=max(0, population_size - len(seeds)))
    rejected = problem.evaluate(population, archive)
    created = len(population)

    def best_score():
        tier = max(e["fitness"][:2] for e in archive.values())
        return round(max(e["score"] for e in archive.values() if e["fitness"][:2] == tier), 2)

    history.append(best_score())
    for _ in range(generations):
        parents = toolbox.select(population, population_size - ELITES)
        children = [toolbox.clone(ind) for ind in parents]
        for a, b in zip(children[::2], children[1::2]):
            if random.random() < CROSSOVER_P:
                toolbox.mate(a, b)
                del a.fitness.values, b.fitness.values
        for child in children:
            if random.random() < MUTATION_P:
                toolbox.mutate(child)
                del child.fitness.values
        created += sum(not child.fitness.valid for child in children)
        rejected += problem.evaluate(children, archive)
        population = [toolbox.clone(ind) for ind in tools.selBest(population, ELITES)] + children
        history.append(best_score())
    return archive, {"algorithm": "DEAP genetic algorithm", "population": population_size, "generations": generations,
                     "evaluated": created, "rejected": rejected, "best_score_history": history}
