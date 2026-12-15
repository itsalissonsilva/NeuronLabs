"""Regenerate the small, offline comparison sample from the pinned live inputs."""

import json

import numpy as np

from . import PACKAGE, PAIRS, live
from .validation import coordinate


def build():
    mapped = json.loads((PACKAGE / "web/map.json").read_text(encoding="utf-8"))
    codes = set(mapped["ids"])
    runs = []
    for texts in PAIRS:
        print("Measuring", texts, flush=True)
        run = live.compute(texts)
        runs.append(run)
        # Keep the default leaderboard, plus a representative from each layer.
        codes.update(row["id"] for row in live.rank(run, run["positions"]))
        a, b = live.vectors(run, run["positions"])
        for layer, n in enumerate(np.abs(a - b).argmax(axis=1)):
            codes.add(f"L{layer}.n{n}")
    codes = sorted(codes, key=coordinate)
    labels = [live.label(*coordinate(code), sign) for code in codes for sign in (1, -1)]
    examples = {}
    for i, run in enumerate(runs):
        uid = f"sample-{i}"
        # Preserve the full 6144-coordinate second moments for arbitrary token pairs.
        means = [np.mean(x * x, axis=2).tolist() for x in run["states"]]
        traces = {}
        for code in codes:
            layer, n = coordinate(code)
            traces[code] = [
                [float(f"{v:.7g}") for v in x[:, layer, n]] for x in run["states"]
            ]
        examples[uid] = dict(
            run={**live.public(run), "uid": uid}, means=means, traces=traces
        )
    path = PACKAGE / "sample.json"
    path.write_text(
        json.dumps(
            dict(labels=labels, examples=examples),
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(f"Saved {len(codes)} neurons")


if __name__ == "__main__":
    build()
