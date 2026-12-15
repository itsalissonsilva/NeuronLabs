"""Read-only recorded Qwen runs. Uses the Python standard library only."""

import json
import math
import re

from . import PACKAGE, PAIRS
from .validation import coordinate

sample = json.loads((PACKAGE / "sample.json").read_text(encoding="utf-8"))
labels = {(r["id"], r["pole"]): r for r in sample["labels"]}
examples = sample["examples"]
neurons = len(labels) // 2
progress = {"step": 0}


def search(q, layer, field, skip):
    term = q.strip().casefold()
    if re.fullmatch(r"l?\d+[. :/]+n?\d+", term):
        level, index = coordinate(term)
        matches = [r for (code, _), r in labels.items() if code == f"L{level}.n{index}"]
    else:
        fields = ("fires", "writes") if field == "both" else (field,)
        matches = [
            r
            for r in labels.values()
            if any(term in (r[k] or "").casefold() for k in fields)
        ]
    if layer >= 0:
        matches = [r for r in matches if r["id"].startswith(f"L{layer}.")]
    return {"total": len(matches), "rows": matches[skip : skip + 30]}


def rank(example, pos, layer=-1, metric="relative", target=None):
    if len(pos) != 2 or any(
        type(i) != int or not 0 <= i < len(seq)
        for i, seq in zip(pos, example["run"]["tokens"])
    ):
        raise ValueError("Select one model token in each prompt.")
    if target and target not in example["traces"]:
        raise ValueError("This neuron is outside the recorded sample. Use live mode.")
    x, y = pos
    means = example["means"]
    rows = []
    tracked = None
    for code, (left, right) in example["traces"].items():
        level, _ = coordinate(code)
        if layer not in (-1, level) and code != target:
            continue
        a, b = left[x], right[y]
        score = a - b
        if metric == "relative":
            rms = math.sqrt((means[0][x][level] + means[1][y][level]) / 2)
            score /= max(rms, 1e-8)
        sign = -1 if (a if abs(a) >= abs(b) else b) < 0 else 1
        row = dict(labels[code, sign], a=a, b=b, score=score)
        if code == target:
            tracked = row
        if layer in (-1, level):
            rows.append(row)
    top = sorted(rows, key=lambda r: abs(r["score"]), reverse=True)[:24]
    if tracked and tracked not in top:
        top.insert(0, tracked)
    return top


def request(path, data):
    if path == "/ablate":
        raise ValueError("Ablations require --live.")
    if path == "/catalog":
        return search(data["q"], data["layer"], data["field"], data["skip"])
    if path == "/compare":
        if data["texts"] not in PAIRS:
            raise ValueError("Choose a recorded pair or start with --live.")
        example = examples[f"sample-{PAIRS.index(data['texts'])}"]
        run = example["run"]
        return dict(
            run=run, rows=rank(example, run["positions"], target=data.get("target"))
        )
    example = examples.get(data.get("uid"))
    if path == "/detail":
        code = data["id"]
        if (code, data["pole"]) not in labels:
            raise ValueError("Neuron outside the recorded sample.")
        row = dict(labels[code, data["pole"]])
        if example:
            row["trace"] = example["traces"][code]
        return row
    if path == "/rank" and example:
        return rank(
            example, data["pos"], data["layer"], data["metric"], data.get("target")
        )
    raise ValueError("Choose a recorded pair.")
