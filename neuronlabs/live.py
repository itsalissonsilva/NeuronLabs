"""Full catalog and CPU inference for a single local workspace."""

import re
import secrets
import threading
from collections import OrderedDict
from functools import lru_cache

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq

from . import CAT
from .experiments import ablate, decode, encode, measure
from .validation import coordinate

neurons = 28 * 6144
runs = OrderedDict()
lock = threading.Lock()
progress = {"step": 0}


@lru_cache(maxsize=28)
def labels(layer):
    return pq.read_table(
        CAT / "labels" / f"L{layer:02}.parquet",
        columns=["neuron", "pole", "fires", "writes", "fires_conf", "writes_conf"],
    )


@lru_cache(maxsize=28)
def lookup(layer):
    tab = labels(layer)
    if len(tab) != 12288:
        raise ValueError("Incomplete layer in catalog")
    ix = np.full((6144, 2), -1, dtype=int)
    ix[tab["neuron"].to_numpy(), (tab["pole"].to_numpy() < 0).astype(int)] = np.arange(
        len(tab)
    )
    if (ix < 0).any():
        raise ValueError("Missing signed catalog entry")
    return ix


def label(layer, neuron, sign):
    idx = int(lookup(layer)[neuron, int(sign < 0)])
    row = labels(layer).slice(idx, 1).to_pylist()[0]
    row["id"] = f"L{layer}.n{neuron}"
    return row


@lru_cache(maxsize=256)
def detail(code, sign):
    l, n = coordinate(code)
    row = label(l, n, sign)
    extra = pq.read_table(
        CAT / "acts" / f"L{l:02}.parquet",
        columns=["contexts", "rate"],
        filters=[("neuron", "=", n), ("pole", "=", sign)],
    ).to_pylist()
    if extra:
        row.update(extra[0])
        row["contexts"] = (row["contexts"] or "").split(" ‖ ")[:5]
    return row


def search(q, layer=-1, field="both", skip=0):
    q = q.strip()
    if not 0 <= skip <= 344064 or layer not in range(-1, 28):
        raise ValueError("Invalid search range")
    if re.fullmatch(r"[lL]?\d+[. :/]+[nN]?\d+", q):
        l, n = coordinate(q)
        if layer not in (-1, l):
            return {"total": 0, "rows": []}
        return {"total": 2, "rows": [label(l, n, 1), label(l, n, -1)][skip:]}
    rows, total = [], 0
    for l in range(28) if layer == -1 else [layer]:
        t = labels(l)
        if q:
            masks = [
                pc.match_substring(t[k], q, ignore_case=True)
                for k in ("fires", "writes")
                if field in ("both", k)
            ]
            mask = masks[0] if len(masks) == 1 else pc.or_kleene(*masks)
            t = t.filter(mask)
        if total + len(t) > skip and len(rows) < 30:
            for row in t.slice(max(0, skip - total), 30 - len(rows)).to_pylist():
                row["id"] = f"L{l}.n{row['neuron']}"
                rows.append(row)
        total += len(t)
    return {"total": total, "rows": rows}


def update(i):
    progress["step"] = i


def compute(texts):
    if (
        not isinstance(texts, list)
        or len(texts) != 2
        or not all(isinstance(t, str) and t.strip() for t in texts)
    ):
        raise ValueError("Enter two prompts to compare.")
    ids = encode(texts)
    if not lock.acquire(blocking=False):
        raise ValueError("Another experiment is running. Try again when it finishes.")
    try:
        for uid, run in list(runs.items()):
            if run["texts"] == texts:
                runs.move_to_end(uid)
                return run
        update(0)
        states, scores = measure(texts, update)
        uid = secrets.token_hex(12)
        tokens = [[decode(i) for i in seq] for seq in ids]
        common = next((i for i, (a, b) in enumerate(zip(*ids)) if a != b), None)
        pos = [common if common is not None else len(seq) - 1 for seq in ids]
        pred = [
            dict(token=decode(p.argmax()), prob=float(np.exp(p.max()))) for p in scores
        ]
        run = dict(
            uid=uid,
            texts=texts,
            tokens=tokens,
            tokenIds=ids,
            positions=pos,
            pred=pred,
            states=states,
        )
        runs[uid] = run
        if len(runs) > 3:
            runs.popitem(last=False)
        return run
    finally:
        lock.release()


def public(run):
    return {k: v for k, v in run.items() if k != "states"}


def vectors(run, positions):
    if len(positions) != 2 or any(
        type(i) != int or not 0 <= i < len(x) for i, x in zip(positions, run["states"])
    ):
        raise ValueError("Select one model token in each prompt.")
    return [x[i] for x, i in zip(run["states"], positions)]


def rank(run, pos, layer=-1, metric="relative", target=None):
    a, b = vectors(run, pos)
    delta = a - b
    scale = np.sqrt((np.mean(a * a, axis=1) + np.mean(b * b, axis=1)) / 2)
    scores = delta / np.maximum(scale[:, None], 1e-8) if metric == "relative" else delta
    if layer not in range(-1, 28):
        raise ValueError("Invalid layer")
    magnitudes = np.abs(scores)
    if layer >= 0:
        magnitudes[np.arange(28) != layer] = -1
    top = np.argsort(-magnitudes.ravel())[:24].tolist()
    coords = [divmod(j, 6144) for j in top]
    if target:
        k = coordinate(target)
        if k not in coords:
            coords.insert(0, k)
    rows = []
    for l, n in coords:
        sign = np.sign(a[l, n] if abs(a[l, n]) >= abs(b[l, n]) else b[l, n])
        row = label(l, n, sign)
        row.update(a=float(a[l, n]), b=float(b[l, n]), score=float(scores[l, n]))
        rows.append(row)
    return rows


def request(path, data):
    if path == "/compare":
        run = compute(data["texts"])
        return dict(
            run=public(run), rows=rank(run, run["positions"], target=data.get("target"))
        )
    if path == "/catalog":
        return search(data["q"], data["layer"], data["field"], data["skip"])
    if path == "/detail":
        code = data["id"]
        sign = data["pole"]
        row = dict(detail(code, sign))
        selected = runs.get(data.get("uid"))
        if selected is not None:
            l, n = coordinate(code)
            row["trace"] = [x[:, l, n].tolist() for x in selected["states"]]
        return row
    run = runs.get(data.get("uid"))
    if not run:
        raise ValueError("This run is no longer in memory. Run the prompt pair again.")
    pos = data["pos"]
    if path == "/rank":
        return rank(run, pos, data["layer"], data["metric"], data.get("target"))
    if path == "/ablate":
        vectors(run, pos)
        l, n = coordinate(data["id"])
        if not lock.acquire(blocking=False):
            raise ValueError("Another experiment is running.")
        try:
            update(0)
            return ablate(run["texts"], pos, l, n, update)
        finally:
            lock.release()
    raise ValueError("Unknown action")
