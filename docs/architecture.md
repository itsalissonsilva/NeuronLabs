# NeuronLabs architecture proposal

**Draft for discussion · 16 December 2026**

The [README](../README.md) documents what runs today. The [decisions below](#decisions-for-the-maintainers) are open for review.

See the [workspace and UI technical design](ui-design.md) for desktop and MVP wireframes, interaction rules and stack options.

## Recommendation

Build a local Python research library and ship a small application around it. Keep both in this repository, with one release and one local process at first. Give researchers a way to try the recorded demo immediately and run their own Qwen3-1.7B experiments without setting up Python.

**The first release succeeds when an independent researcher can test a neuron hypothesis on their own prompt pair and send us a useful finding or bug report.** That is the feedback we need before expanding the methods, model catalog or deployment options.

The proposed minimum is a packaged CPU build for one desktop OS, opening the existing UI in the system browser. Local GPU support belongs in the first development phase. Qualify one GPU configuration alongside CPU if hardware is available, and ship the CPU preview independently if qualification takes longer. A dedicated desktop window is a separate decision.

## What a researcher should be able to do

1. Launch offline and explore the recorded France/Japan comparison. See that rankings cover 417 sampled neurons and that the maps cover a fixed 291 in both modes.
2. Opt into live mode, choose a data directory and download or reuse the pinned assets. Show the roughly 4.4 GB asset cost separately from the application runtime.
3. Enter two raw prompts, select a token in each and rank all 172,032 MLP coordinates. Inspect both signed labels and the activation trace for a candidate.
4. Zero that coordinate at the selected positions, compare the next-token effects and try a counterexample with different wording.
5. Save the evidence locally, reopen it after restarting and export a finding after reviewing what it contains. Provide an issue template with version, device, steps and expected versus observed behavior. Sharing prompts is optional.

Keep catalog search, both maps and the notebook usable throughout migration. Defer a student curriculum, batch studies, additional model families and interpretation methods beyond neuron exploration.

## Architecture and ownership

The current [live backend](../neuronlabs/live.py) handles HTTP actions, catalog access, inference scheduling, cached arrays and ranking. This makes it hard to reuse one measurement in a script or change how it executes. Start by separating these responsibilities within the existing Python package.

```mermaid
flowchart TD
    UI[Browser or desktop UI] --> HTTP[Loopback HTTP adapter]
    HTTP --> App[Application services]
    App --> Runs[Session cache and progress]
    App --> Catalog[Signed catalog and map snapshots]
    App --> Executor[Local executor]
    Executor --> Core[Measurement and intervention functions]
    Python[Python script or notebook] --> Core
    Core --> Model[Qwen model implementation]
    App --> Ranking[Ranking and trace selection]
    UI --> Findings[Local notebook and JSON export]
```

Arrows show who calls whom in the MVP. The scientific code has no dependency on HTTP, browser state or the desktop launcher.

| Boundary | MVP implementation | Long-term direction |
| --- | --- | --- |
| Scientific core | Expose typed Python functions for measuring a pair, ranking selected positions and ablating a coordinate. Build on [experiments.py](../neuronlabs/experiments.py). | Researchers can compose new methods in scripts and notebooks. Establish a public extension API after a second method demonstrates what needs to vary. |
| Model and device | Isolate tokenizer, dimensions, activation site and tensor operations in the Qwen implementation. Report supported devices and precision. | Add a second model behind the same operations once validated. Let each model declare supported measurement sites and edits. |
| Execution | One local inference operation at a time. Keep progress, busy responses and a bounded in-memory cache. | Move compute to a worker when cancellation or isolation warrants it. A remote executor can later own jobs and large arrays near the GPU. |
| Application and HTTP | Keep the standard-library server and existing endpoints. Translate validated requests into Python operations. Attach annotations after scoring. | Add job IDs, cancellation and durable status when work must survive a client disconnect. |
| Presentation | Split [app.js](../neuronlabs/web/app.js) incrementally into API access, comparison, inspector, maps and notebook modules. Keep the demo free of live dependencies. | Reuse the UI in a desktop shell. Revisit TypeScript and a component framework as shared UI state grows. |
| Persistence | Keep the notebook and JSON export. Record how each new measurement was produced. | Add validated import, experiment history, SQLite metadata and separate numerical artifacts when replay and collaboration become release goals. |

### The first boundary to implement

Use `/compare` and `/rank` to prove the separation. The following is a proposed Python call sequence, not an existing API.

```python
measurement = measure(pair, model=qwen, device="cpu")
rows = rank(measurement, positions=(3, 3), metric="relative", target="L23.n2947")
effect = ablate(measurement, positions=(3, 3), coordinate="L23.n2947")
```

The measurement holds token IDs, predictions, activation data and execution metadata. The application keeps it under an ephemeral run ID. Changing positions or filters reuses the measurement. Ablation performs a fresh pass with matching controls. Only selected rows, traces and summaries cross HTTP. A Python caller can inspect the full live arrays without starting a server.

The recorded backend supplies a limited measurement from [sample.json](../neuronlabs/sample.json). It supports reranking and inspection only for recorded data. Keep ablation explicitly unavailable. Use the same scoring rules and test vectors for both implementations, retaining NumPy acceleration in live mode and standard-library arithmetic in the demo.

### What survives a restart

Distinguish a **measurement** cached for interactive use from a **finding** deliberately saved by a researcher. The current three-run cache can evict a measurement at any time. A saved finding must remain readable without its run ID, the model files or another inference pass.

Extend the [existing export](../neuronlabs/web/app.js) with a versioned record for new findings. Include the application version, recorded or live mode, model and tokenizer revisions, catalog revision, map or sample digest where applicable, actual device and precision. For comparisons, retain raw prompts, token IDs, positions, metric, filters, coordinate, pole, predictions and any intervention with its control and result. Store the researcher's interpretation separately from measured values.

Keep reading existing notebook entries without inventing missing metadata. Preserve the current storage key through a tested migration or keep a readable legacy store. Label saved ablation results as historical when reopening a comparison so they cannot be mistaken for a fresh measurement.

The current schema-1 export includes the entire notebook. Add a single-finding export with a preview of prompts, notes and catalog excerpts. Keep the full export as an explicit backup action. Reproducing a run from an imported file, tracking every run and merging notebooks can follow later.

## Desktop distribution and compute

**Prototype packaging before choosing the shell.** Build one installer with a private Python runtime and CPU dependencies. Test on a clean machine without Python. Keep weights and catalog downloads in a writable user directory across upgrades. Preserve `NEURONLABS_DATA` for researchers with existing assets.

The launcher owns startup, readiness, opening the UI and explicit shutdown. Keep loopback binding, Host and Origin checks, the static allowlist and local-only prompts. Browser storage depends on the profile, host and port. Reuse a stable origin and explain port conflicts. Silently switching ports can make saved findings appear lost.

If a dedicated window is essential, prototype Tauri launching the same Python backend and loading the same local UI. Test process cleanup and notebook continuity before committing to a second toolchain. Moving to a webview may require an export/import migration because browser profiles differ.

For GPU, select one device/runtime combination from the team's available hardware. Measure peak memory, elapsed time and numerical agreement on the same workload before advertising support. Show the actual execution device and offer an explicit CPU retry on failure. Keep remote execution deferred until there is a design for authentication, data transfer consent and retention. Preserve the local server's loopback boundary.

## Implementation order and release checks

The existing [HTTP tests](../tests/test_workbench.py) exercise the demo. Keep them fast and offline. Run the live checks separately with pinned assets and record their results with each release.

| Step | Deliverable | Evidence that it works |
| --- | --- | --- |
| 1. Establish the baseline | Add an opt-in live reference test before refactoring inference. Run the installer experiment independently. | Compare the current streaming pass against pinned Transformers on CPU. Record per-layer activation, logit and intervention errors with justified tolerances. Cover unequal lengths, prefix pairs, first and final token edits and a no-op control. |
| 2. Extract one workflow | Move comparison and ranking behind Python calls, then move ablation. Keep HTTP payloads compatible. | A script and the UI produce matching scores for the same inputs. Reranking needs no inference. Offline tests still run without ML packages. |
| 3. Preserve evidence | Separate notebook and API code, add provenance and verify legacy findings. | Save a finding, evict the run, restart, reopen and export. Confirm private text is visible for review before sharing. |
| 4. Publish a preview | Package the validated runtime, add first-run setup, a short walkthrough and an issue template. | A colleague on a clean machine completes the workflow above, including recovery from an interrupted asset download. Publish the tested OS, device and known limitations. |

Across these steps, preserve three measurement rules from the [research guide](../README.md#read-the-evidence).

- Relative scores use second moments across all 6,144 coordinates per layer, including in the sampled demo.
- The activation site is the MLP down-projection input. The pole selects an annotation. An intervention zeros the coordinate regardless of sign.
- Run both unedited controls and both edited copies in one batch. Report the change for each control's original top token even if the edited prediction changes.

## Decisions for the maintainers

| Question | Proposed default | What would change the plan? |
| --- | --- | --- |
| Which OS ships first? | Choose the one both a maintainer and an external tester can verify on clean machines. | An intended pilot group concentrated on another platform. |
| Must the preview include GPU? | Release a validated CPU build while qualifying one local GPU configuration. | Pilot users cannot iterate on their own prompts at measured CPU speeds. |
| Is a native window essential? | Ship a launcher and browser UI first. | A required desktop workflow or pilot feedback justifies maintaining a shell. |
| How much sharing is essential? | Export self-contained findings for inspection. | If reviewers need to rerun each other's experiments, move validated import and compatibility checks into the MVP. |

Record agreed decisions and their rationale in short notes under `docs/`. Until then, these are recommendations for discussion.
