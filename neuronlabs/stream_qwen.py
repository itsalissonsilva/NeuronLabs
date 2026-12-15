"""Low-memory, raw-token Qwen3-1.7B forward pass, ending at each down_proj input."""

import json
from contextlib import ExitStack
from functools import lru_cache

from . import MODEL


@lru_cache(maxsize=1)
def tokenizer():
    from tokenizers import Tokenizer

    return Tokenizer.from_file(str(MODEL / "tokenizer.json"))


def activations(ids, *, interventions=(), predictions=None):
    """Accept one sequence or a batch. Optional edits are (batch, layer, token, neuron)."""
    import torch
    import torch.nn.functional as F

    cfg = json.loads((MODEL / "config.json").read_text())
    assert cfg["model_type"] == "qwen3" and not cfg["use_sliding_window"]
    torch.set_num_threads(min(5, torch.get_num_threads()))
    with ExitStack() as stack, torch.inference_mode():
        tensors = {}
        for path in MODEL.glob("model-*.safetensors"):
            file = stack.enter_context(path.open("rb"))
            size = int.from_bytes(file.read(8), "little")
            for key, spec in json.loads(file.read(size)).items():
                if key == "__metadata__":
                    continue
                assert spec["dtype"] == "BF16"
                tensors[key] = file, 8 + size + spec["data_offsets"][0], spec["shape"]

        def read(key, row=0, count=None):
            file, offset, shape = tensors[key]
            width = shape[1] if len(shape) > 1 else 1
            count = count or shape[0]
            file.seek(offset + row * width * 2)
            buf = bytearray(count * width * 2)
            if file.readinto(buf) != len(buf):
                raise ValueError("Incomplete local checkpoint")
            return (
                torch.frombuffer(buf, dtype=torch.bfloat16)
                .view(count, *shape[1:])
                .float()
            )

        batched = isinstance(ids[0], list)
        batch = ids if batched else [ids]
        n, d = max(map(len, batch)), cfg["head_dim"]
        # Causal attention ensures right padding cannot affect real positions.
        x = torch.stack(
            [
                torch.cat(
                    [
                        read("model.embed_tokens.weight", i, 1)
                        for i in seq + [0] * (n - len(seq))
                    ]
                )
                for seq in batch
            ]
        )
        inv = cfg["rope_theta"] ** (-torch.arange(0, d, 2, dtype=torch.float32) / d)
        theta = torch.outer(torch.arange(n, dtype=torch.float32), inv).repeat(1, 2)
        cos, sin = theta.cos(), theta.sin()

        for layer in range(cfg["num_hidden_layers"]):
            prefix = f"model.layers.{layer}."

            def linear(z, name):
                key = prefix + name + ".weight"
                rows = tensors[key][2][0]
                return torch.cat(
                    [
                        F.linear(z, read(key, j, min(768, rows - j)))
                        for j in range(0, rows, 768)
                    ],
                    dim=-1,
                )

            def norm(z, name):
                return F.rms_norm(
                    z,
                    (z.shape[-1],),
                    read(prefix + name + ".weight"),
                    eps=cfg["rms_norm_eps"],
                )

            def heads(name):
                z = (
                    linear(h, "self_attn." + name + "_proj")
                    .view(len(batch), n, -1, d)
                    .transpose(1, 2)
                )
                if name == "v":
                    return z
                z = norm(z, "self_attn." + name + "_norm")
                first, last = z.chunk(2, dim=-1)
                return z * cos + torch.cat((-last, first), -1) * sin

            h = norm(x, "input_layernorm")
            q, k, v = heads("q"), heads("k"), heads("v")
            repeat = q.shape[1] // k.shape[1]
            attn = F.scaled_dot_product_attention(
                q,
                k.repeat_interleave(repeat, 1),
                v.repeat_interleave(repeat, 1),
                is_causal=True,
            )
            x = x + linear(
                attn.transpose(1, 2).reshape(len(batch), n, -1), "self_attn.o_proj"
            )
            h = norm(x, "post_attention_layernorm")
            a = F.silu(linear(h, "mlp.gate_proj")) * linear(h, "mlp.up_proj")
            for sample, target_layer, pos, idx in interventions:
                if target_layer == layer:
                    a[sample, pos, idx] = 0
            yield layer, a if batched else a[0]
            if predictions is not None or layer + 1 < cfg["num_hidden_layers"]:
                x = x + linear(a, "mlp.down_proj")
        if predictions is not None:
            assert cfg["tie_word_embeddings"]
            prefix = "model."
            last = torch.stack([x[i, len(seq) - 1] for i, seq in enumerate(batch)])
            scores = linear(norm(last, "norm"), "embed_tokens")
            predictions.extend(scores.log_softmax(dim=-1).unbind())
