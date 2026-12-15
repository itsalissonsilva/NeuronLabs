"""Run raw prompt pairs and position-specific interventions."""

import numpy as np

from .stream_qwen import activations, tokenizer


def encode(texts):
    tok = tokenizer()
    ids = [tok.encode(x, add_special_tokens=False).ids for x in texts]
    if any(not 1 <= len(row) <= 64 for row in ids):
        raise ValueError("Each prompt must have 1 to 64 model tokens.")
    return ids


def measure(texts, progress=None):
    ids = encode(texts)
    scores = []
    states = [np.empty((len(row), 28, 6144), dtype=np.float32) for row in ids]
    for layer, act in activations(ids, predictions=scores):
        for i, row in enumerate(ids):
            states[i][:, layer] = act[i, : len(row)].numpy()
        if progress:
            progress(layer + 1)
    return states, [s.numpy().copy() for s in scores]


def ablate(texts, positions, layer, neuron, progress=None):
    # Recompute controls in the same batch, including when the selected token is last.
    ids = encode(texts) * 2
    scores = []
    edits = [(i + 2, layer, pos, neuron) for i, pos in enumerate(positions)]
    for l, act in activations(ids, predictions=scores, interventions=edits):
        if progress:
            progress(l + 1)
        if l == layer:
            assert all(act[i, p, neuron].item() == 0 for i, _, p, _ in edits)
    out = []
    for base, edited in zip(scores[:2], scores[2:]):
        before = int(base.argmax())
        after = int(edited.argmax())
        out.append(
            dict(
                token=decode(before),
                before=float(base[before].exp()),
                after=float(edited[before].exp()),
                newTop=decode(after),
                deltaLogP=float(edited[before] - base[before]),
            )
        )
    return out


def decode(i):
    return tokenizer().decode([int(i)], skip_special_tokens=False)
