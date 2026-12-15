"""Download only the checkpoint files and catalog tables used by live mode."""

from . import CAT, CAT_REV, DATA, MODEL, MODEL_REV


def assets():
    for filename in (
        "config.json",
        "tokenizer.json",
        "model-00001-of-00002.safetensors",
        "model-00002-of-00002.safetensors",
        "LICENSE",
    ):
        yield "Qwen/Qwen3-1.7B", "model", MODEL_REV, MODEL, filename
    for section in ("labels", "acts"):
        for layer in range(28):
            rel = (CAT / section / f"L{layer:02}.parquet").relative_to(
                DATA / "neuron-lens"
            )
            yield (
                "stdlogits/neuron-lens",
                "dataset",
                CAT_REV,
                DATA / "neuron-lens",
                rel.as_posix(),
            )


def check_assets():
    for _, _, _, base, name in assets():
        if name != "LICENSE" and not (base / name).is_file():
            raise SystemExit(
                f"Missing {base / name}. Run python -m neuronlabs.download or set NEURONLABS_DATA."
            )


def main():
    from huggingface_hub import hf_hub_download

    for repo, kind, revision, base, name in assets():
        print(f"Fetching {name}", flush=True)
        hf_hub_download(
            repo_id=repo,
            repo_type=kind,
            revision=revision,
            filename=name,
            local_dir=base,
        )
    check_assets()


if __name__ == "__main__":
    main()
