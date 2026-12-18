# NeuronLabs

A local workbench for investigating Qwen3-1.7B MLP neurons. Compare a minimal prompt pair, inspect a signed annotation, follow similar labels or weight connections, and save the evidence for a hypothesis.

![Semantic galaxy with a signed neuron selected and its nearest annotations](docs/galaxy.png)

## Run the demo

Use Python 3.10 or newer. The recorded demo runs offline with the standard library.

```sh
git clone https://github.com/itsalissonsilva/NeuronLabs.git
cd NeuronLabs
python -m neuronlabs
```

The launcher opens [127.0.0.1:8787](http://127.0.0.1:8787/). Use `--no-browser` to print the address or `--port 8788` if the port is busy. Stop the server with Ctrl+C.

### First investigation

1. In **Compare prompts**, look at the selected tokens ` France` and ` Japan`. Select the final ` is` in both rows. Which neurons still distinguish the prompts when the current token is identical?
2. In **Catalog**, enter `L20.n4675`. Read the positive and negative labels separately. Switch between what the neuron fires on and what it writes toward.
3. Open **Semantic galaxy** from the inspector. Compare the nearest annotations. Then open **Neighborhood** and follow a weight link. Use Back to return to the same neuron.
4. Choose **Try this neuron on two prompts** to keep it in the ranking. Switch the example to another pair to look for a counterexample.
5. Choose **Save finding**. Write a testable label, record the evidence and save. **Notebook** can reopen a comparison or export the findings as JSON.

**A result to reproduce in live mode.** Start with the France/Japan pair and keep the selection on the country tokens. Open `L23.n2947` and run the ablation. In a CPU run this neuron had the largest layer-scaled change. Zeroing it on the Japan prompt increased the probability of ` Tokyo` from 41.86% to 44.88%. The Paris probability stayed near 52.72%. Try changing the sentence structure before generalizing that result.

### Follow a neuron across views

Select **Track** in the comparison inspector to keep a neuron in the results when you change the prompts, token positions or layer. If the neuron falls outside the selected layer or the top 24, its row explains why it still appears.

For example, track `L23.n2947` in the France/Japan comparison and filter to layer 0. Open **Semantic galaxy**. The map covers 291 neurons and excludes this one, so on the first visit the inspector opens at `L20.n4675`. You can follow a link in **Neighborhood** and choose **Return to comparison** to recover your previous selection. To compare the neighbor on the same prompts, choose **Try on these prompts** instead.

In live mode, editing either prompt keeps the previous results visible. Run the edited pair or restore the original wording before saving a finding or running an ablation. When you reopen a finding, a saved ablation appears as a historical result.

For the proposed desktop layout, see [Andrey’s interactive preview](docs/desktop.html) and [design notes](docs/ui-design.md). The preview is a separate offline file and keeps notes only until you close or refresh it.

## Choose a mode

| Capability | Recorded demo | Live CPU |
| --- | --- | --- |
| Prompt pairs | Three recorded comparisons | Two editable raw prompts, each 1–64 model tokens |
| Ranking and catalog | 417 sampled neurons, 834 signed labels | 172,032 neurons, 344,064 signed labels |
| Token traces and predictions | Recorded Qwen measurements | Fresh local inference |
| Catalog excerpts and zero ablation | Unavailable | Available |
| Both maps | 291 neurons, 582 poles, 553 weight links | Same fixed sample |

The demo includes all mapped neurons, the top 24 layer-scaled changes for each starting pair and a strongest change per layer for each pair. Changing positions reranks only those 417 neurons. Scaling still uses the original full-layer second moments. The sample favors strong initial differences and is unsuitable for estimating prevalence.

### Enable live experiments

Create and activate a virtual environment in the repository root. On Windows PowerShell use `.\.venv\Scripts\Activate.ps1` in place of the activation command below.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m neuronlabs.download
python -m neuronlabs --live
```

The downloader fetches pinned Qwen checkpoint shards, tokenizer, configuration and Neuron Lens tables from Hugging Face. Allow about 4.4 GB for assets and additional space for PyTorch and its dependencies. The default data directory is `data/`. To reuse existing files, set `NEURONLABS_DATA` to the directory containing both trees below.

```text
models/Qwen3-1.7B/{config.json,tokenizer.json,model-*.safetensors}
neuron-lens/qwen3-1.7b/neurons/{labels,acts}/L00.parquet … L27.parquet
```

The first comparison runs when the page opens. A CPU pass can take minutes. The server streams BF16 weights from disk and computes in float32. It accepts one inference job at a time and retains up to three prompt pairs in memory. Switch modes by stopping and restarting the server, then reload the tab.

**Privacy.** The server binds to loopback. Prompts stay on the machine. Saved findings can contain full prompt text, traces, catalog excerpts and intervention results. They live in browser storage tied to the profile, host and port. Export before clearing site data and review the JSON before sharing. Keep this single-user server on loopback.

## Read the evidence

- **Coordinates.** `L20.n4675` refers to zero-based layer 20, coordinate 4675 at the input to the MLP down projection. Each coordinate has two catalog descriptions, one per activation sign. The initial sign follows the larger absolute activation. Label confidence describes the annotation.
- **Comparison.** The model receives raw text without a chat template. Each prediction is the top next token after the entire prompt. The initial selection uses the first differing token, falling back to the last positions if one token sequence is a prefix. Select positions independently when tokenizations differ.
- **Ranking.** Raw change is `a − b`. Layer-scaled change divides by `max(sqrt((mean(A²) + mean(B²)) / 2), 1e-8)`, where A and B each contain 6,144 activations in that layer at their selected positions. Rows sort by absolute score. A tracked neuron may appear outside the top 24 or layer filter.
- **Intervention.** In live mode, switch off one coordinate at the selected position in each prompt. Two unedited controls and two edited copies run in the same batch. Compare the probability and log-probability change of each control's top next token. The edit applies to the coordinate regardless of the displayed pole. A single pair supports a claim about those inputs only. Small changes can reflect numerical noise.
- **Maps.** UMAP projects MiniLM embeddings of concatenated fires and writes descriptions. Neighbor lists use cosine similarity in the original embedding space. Colors use keyword matches. Wiring links capture weight alignment between whole neurons, with earlier layers on the left. The sample favors strong alignments. Neither type of proximity establishes a causal path.

## Roadmap for contributors

Work down the milestones in order. Items marked **starter** can be picked up independently. For each issue, include the research question, a small example and the check that will show the feature works.

| Priority | Work to pick up | Ready when |
| --- | --- | --- |
| **1 · Validate measurements** | Compare the streaming pass with a pinned Transformers reference. Cover unequal lengths, prefix pairs, first and final token edits and a no-op control. | A repeatable test reports tolerances and per-layer activation, logit and intervention errors on CPU. |
| **1 · Reproduce findings** | **Starter** Add a versioned export schema with model, catalog and map revisions, position IDs and measurement settings. Then implement validated JSON import. | A finding round-trips through a clean browser, and incompatible snapshots explain which fields differ. |
| **2 · Test a hypothesis across prompts** | Accept a small CSV of minimal pairs, show token alignment, and run a tracked coordinate across the set. | A researcher can inspect each pair, compare effect direction and magnitude, flag failures and export the underlying rows. |
| **2 · Review annotations together** | **Starter** Add filters for evidence status and activation pole. Then support merging independent reviewer exports. | Two reviewers can disagree on a label without overwriting each other's observations or the source catalog. |
| **3 · Compare semantics with wiring** | Publish a reproducible map builder with sampling rules, embedding revision and UMAP seed. Add side-by-side neighbor rankings and matched baselines. | A selected neuron shows both rankings, missing coverage and candidate disagreements that open directly in Compare prompts. |
| **3 · Expand coverage** | Benchmark indexing, rendering and inference before growing the sample. Introduce a model adapter after validating Qwen. | The UI reports coverage and timings, and a second checkpoint passes the same measurement tests. |

### Development guide

```sh
python -m unittest discover -s tests -v
node --check neuronlabs/web/app.js
```

The HTTP tests use an ephemeral loopback port and the bundled sample. Node is optional for the syntax check. No frontend build is required.

| Area | Start here |
| --- | --- |
| Launcher, request validation and HTTP | [__main__.py](neuronlabs/__main__.py), [server.py](neuronlabs/server.py), [validation.py](neuronlabs/validation.py) |
| Recorded requests and fixture generation | [demo.py](neuronlabs/demo.py), [build_sample.py](neuronlabs/build_sample.py) |
| Catalog search, ranking and run cache | [live.py](neuronlabs/live.py) |
| Tokenization, measurements and interventions | [experiments.py](neuronlabs/experiments.py), [stream_qwen.py](neuronlabs/stream_qwen.py) |
| Tabs, inspector, notebook and map rendering | [web/](neuronlabs/web/) |
| Offline regression tests | [tests/](tests/) |

With live dependencies and assets installed, `python -m neuronlabs.build_sample` regenerates `neuronlabs/sample.json` from the three fixed pairs and existing map IDs. Review the diff before committing any fixture changes. The precomputed [map snapshot](neuronlabs/web/map.json) has a separate generation pipeline planned above. The [architecture proposal](docs/architecture.md) describes how to separate the measurement code from the application.

For a pull request, keep one research workflow in scope. Include the test command and outcome, a screenshot for interface changes, and the prompt pair and expected result for measurement changes. Keep weights, private prompts and personal notebooks out of Git.

### Optional browser checks

The browser tests run against the recorded server and use a simulated live mode to check the prompt editing controls. They exercise selection, delayed responses, keyboard navigation and the map round trip. The keyboard check covers widths of 1280 and 800 pixels.

```sh
python -m pip install playwright
python -m playwright install chromium
python -m unittest discover -s tests/browser -v
```

If you already have Chromium or Chrome installed, set `CHROMIUM_PATH` to its executable and skip the browser download.

## Data and attribution

[Neuron Lens by stdlogits](https://huggingface.co/datasets/stdlogits/neuron-lens) provides the machine-generated annotations under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled JSON files select and reformat signed labels and confidence fields, and include derived projection and similarity data. The demo omits source-text contexts. Measurements use [Qwen3-1.7B](https://huggingface.co/Qwen/Qwen3-1.7B). The repository contains no model weights. Exact model and dataset revisions are in [neuronlabs/__init__.py](neuronlabs/__init__.py).
