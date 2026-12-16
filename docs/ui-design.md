# NeuronLabs workspace and UI stack

**Technical design draft · 16 December 2026** · Companion to the [architecture proposal](architecture.md)

[Open the interactive desktop preview](desktop.html). Download the HTML file and open it in a browser. The recorded data is embedded, so you can share the file on its own. Preview notes last until refresh or close. Export them from Notebook to keep a copy.

**Design goal.** A researcher can follow a neuron from a ranked comparison into a map, return to the same token selections, run an intervention and save the evidence. At every step they can tell which prompt pair, coordinate and measurement produced what they see.

**Recommendation.** Keep a single web UI across browser and desktop. Start with the existing two-pane layout and introduce a shared selection model. Decide on the desktop shell through a packaging trial. A framework migration can proceed independently.

## Desktop workspace over time

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ NeuronLabs     File    Experiment    View    Tools                              Settings   ? │
├────────────────┬───────────────────────────────────────────────┬─────────────────────────────┤
│ WORKSPACE      │ Compare  ·  Galaxy  ·  Neighborhood           │ INSPECTOR                   │
├────────────────┼───────────────────────────────────────────────┼─────────────────────────────┤
│ Models         │ Compare prompts                               │ L23.n2947     [ Track ]     │
│ Datasets       │ A   The capital of [France] is                │                             │
│ Experiments    │ B   The capital of [Japan] is                 │ Pole     [+]   [−]          │
│   Capitals     │                                               │ Fires on  /  Writes toward  │
│   Sentiment    │ Position     A  3       B  3                  │                             │
│ Catalog        │ Metric       Layer-scaled Δ     All layers    │ Token traces                │
│ Findings       │                                               │ A   ▁▁▂▇▃                   │
│ Collections    │ Neuron          A        B        Score       │ B   ▁▂▁▃▂                   │
│                │ › L23.n2947     …        …           …        │                             │
│                │   L20.n4675     …        …           …        │ [ Run zero ablation ]       │
│                │   …                                           │ [ Save finding ]            │
├────────────────┴───────────────────────────────────────────────┴─────────────────────────────┤
│ Activity    Jobs   ·   Logs   ·   Output                                          Expand  ↑  │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Qwen3-1.7B    Live · CPU     172,032 neurons     Ready                          Local only   │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

This is the long-term layout. Rows and sparklines illustrate placement only. The [current galaxy screenshot](galaxy.png) shows the existing visual language to build on.

| Region | Responsibility | MVP cut |
| --- | --- | --- |
| Workspace | Browse models, datasets, experiments and saved evidence. | Keep the existing navigation and Notebook. Add a sidebar when researchers have multiple projects to navigate. |
| Center | Compare prompts, search the catalog or explore a map. Each view retains its own filters and scroll position. | One active view. Keep Compare prompts, Catalog, Semantic galaxy, Neighborhood and Notebook. |
| Inspector | Follow one coordinate across views. Show the selected pole, annotation source, traces, intervention and save action as evidence becomes available. | Reuse the existing detail pane. Show a return action when navigating away from a comparison. |
| Activity | Inspect queued work, failures and output without replacing the active view. | Show progress for the one active operation, with an inline explanation on failure. |
| Status | Identify the model, mode, device and coverage of the visible data. | Show recorded or live mode and coverage. Show a live device only when reported by the backend. |

### First release on a laptop

```text
┌──────────────────────────────────────────────────────────────────────┐
│ NeuronLabs    Compare   Catalog   Galaxy   Neighborhood   Notebook   │
│ Qwen3-1.7B     Recorded demo · 417 neurons             How it works  │
├─────────────────────────────────────────┬────────────────────────────┤
│ Prompt pair       France / Japan    ▾   │ L23.n2947         Track    │
│ A   The capital of [France] is          │ Positive  /  Negative      │
│ B   The capital of [Japan] is           │                            │
│                                         │ Annotation and confidence  │
│ Layer-scaled Δ  ▾     All layers  ▾     │ A and B activation traces  │
│                                         │                            │
│ Ranked neurons                          │ Open in Galaxy             │
│ › L23.n2947                             │ Ablation needs live mode   │
│   …                                     │ Save finding               │
└─────────────────────────────────────────┴────────────────────────────┘
```

Use the existing [CSS grid](../neuronlabs/web/styles.css) as the baseline. At 900 px and below, stack the inspector below the active view. Selecting a row moves focus to the inspector heading. A **Back to results** action restores focus to the originating row. At wider sizes keep both panes visible and allow keyboard navigation in the list without moving focus on every selection.

Use tabular numerals for scores and align A and B on the same trace scale. Show signed values and mark selected token positions with text or outlines so color is optional. Keep full token text available, including leading spaces. Pair the canvas with a keyboard-accessible search and neighbor list. Announce progress through a status region and reserve alerts for errors.

## Interaction contract

Three actions have different lifetimes. **Inspect** changes what the right pane shows. **Track** keeps a coordinate in subsequent rankings, even outside the top 24 or the layer filter. **Save finding** captures a snapshot that survives a restart. Label an out-of-filter tracked row separately from the ranked list.

For example, select France and Japan at positions `[3, 3]` and track `L23.n2947`. It falls outside the 291 mapped coordinates, so the preview explains the coverage limit and opens the galaxy at `L20.n4675` on first use. Inspecting a neighbor leaves the tracked coordinate alone. **Compare prompts** restores the original row, positions, metric and scroll offset. **Try on these prompts** explicitly carries the neighbor into Compare.

### State and data flow

Use one in-memory session per window. Pass state and actions into each view. Keep numerical arrays in Python and request the selected trace on demand.

| State | Owner and lifetime | Invalidation rule |
| --- | --- | --- |
| Draft prompts | Compare form, until submitted | Mark the visible result as belonging to the previous inputs while edits are pending. Disable ablation and saving from that comparison until restored or rerun. |
| Active comparison | Session, keyed by run ID | A successful new comparison replaces the previous run. Keep a tracked coordinate across pairs. |
| Ranking | Run ID, two positions, metric, layer filter and tracked coordinate | Rerank on any key change. Reuse cached measurements. |
| Inspector | Coordinate, pole and optional run ID | Refresh the annotation on pole change. Show traces only for the matching run. |
| Intervention | Run ID, two positions, coordinate and edit type | Hide results when the key changes. Pole and ranking metric do not affect the intervention. |
| Saved evidence | Notebook storage, independent of run ID | Label restored results as historical. Require a new live run to produce fresh evidence. |

The proposed module boundaries below can be extracted from [app.js](../neuronlabs/web/app.js) one workflow at a time.

```text
views/compare, catalog, maps, notebook ── actions ──▶ session
         ▲                                           │
         └──── render current selection and data ─────┤
                                                     ├── api ──▶ local Python server
shared/inspector, token-row, trace                    └── findings ──▶ browser storage
```

- **API client.** Wrap the existing endpoints and normalize errors. Tag each rank or detail request with a sequence number and its input key. Apply a response only if both still match. A slow response must never overwrite a newer token selection.
- **Server integration.** Keep the current same-origin HTTP checks. When extracting native JavaScript modules, register their paths and MIME types in [server.FILES](../neuronlabs/server.py). Add a browser smoke test for module loading. If a bundler is adopted, serve only files listed in its build manifest.
- **Platform integration.** Keep file export and launcher-specific behavior behind small functions. Preserve browser downloads. A desktop build may add a native save dialog without changing the finding format.

### Recovery behavior

| Situation | Researcher sees |
| --- | --- |
| Recorded demo | Fixed pairs, explicit sample size and an explanation beside the unavailable intervention. |
| Live inference in progress | Operation and layer progress from `/health`. Prevent duplicate submissions. Do not offer cancellation until the worker supports it. |
| Run evicted from memory | Preserve the prompt pair and selections. Offer to rerun, then validate positions against returned token IDs before restoring them. |
| Backend unavailable | Keep drafts and saved evidence visible. Offer reconnect without automatically repeating an intervention. |
| Storage full or unavailable | Keep the unsaved finding in memory, show the failure and offer a direct JSON download. |

## Stack options

The UI renderer and the desktop host are independent choices. The Python engine stays behind the same application API in each web-based option.

| UI stack | When to choose it | Main cost or risk |
| --- | --- | --- |
| **ES modules + CSS Grid + Canvas 2D** | Recommended MVP. Fits the existing offline demo and maps. Use plain JS with JSDoc types for session and API objects. | The team owns DOM updates, focus restoration and stale request handling. |
| **React + TypeScript + Vite** | Preferred candidate if multiple simultaneous views and reusable controls become central. Start with a reducer for session actions and one typed API client. | Adds a build and release step. Keep a single owner for selection while migrating existing views. |
| **Svelte + TypeScript + Vite** | Candidate if the team prefers component-local markup and reactive state. Trial the same comparison workflow before choosing. | Still requires a build, migration of imperative rendering and a tested bridge to the canvas. |

Keep the current canvas for 582 signed map points. Measure redraw time, hit testing and memory on a larger representative map before evaluating WebGL or Sigma.js. A projection of labels and a graph of weight links need distinct legends and interaction tests. Proximity in either view is insufficient evidence for a causal claim.

| Desktop option | What to prototype | Main cost or risk |
| --- | --- | --- |
| **Packaged Python launcher + system browser** | Recommended preview. Start the local server, open a stable origin, provide explicit shutdown and reuse downloaded assets. | Browser profile and port determine notebook visibility. |
| **pywebview + Python** | Try a dedicated window with a Python-owned lifecycle and the same loopback UI. | Verify webview dependencies, canvas performance, downloads and keyboard behavior on each target OS. |
| **Tauri + Python sidecar** | Preferred candidate if native menus, file dialogs and window management justify a shell. Keep computation in Python. | Adds Rust tooling and sidecar packaging. Test startup, crash recovery and process cleanup. |
| **Electron + Python process** | Evaluate if differences across platform webviews break important interactions. | Ships a browser runtime alongside Python. Measure installer size, memory and update workload. |

For every desktop option, test the actual packaged CPU runtime on a clean machine. Moving between browser profiles and embedded webviews can strand notebook data. Require a tested transfer path before asking existing users to switch hosts.

## First implementation and review

1. Capture the current comparison and map workflows in browser tests. Use Playwright as a development dependency if adopted. Keep the Python HTTP suite independent.
2. Extract the API client and session state. Move Compare and the inspector first, leaving the current map renderer intact. Test out-of-order responses with delayed requests.
3. Verify the two-pane and stacked layouts at 1280 px and 800 px, plus keyboard-only navigation. Attach screenshots and record whether selection survives the map round trip.
4. Package the same UI with the launcher. Measure cold start, idle memory and installer size. Verify that saved evidence remains readable after restart and an occupied port produces a clear recovery path.

**Decision for review.** Can a pilot researcher complete the investigation comfortably in the browser-hosted layout? If a dedicated window is essential, trial the same workflow in pywebview and Tauri before selecting a shell. If UI state is the main source of defects, use the Compare and inspector pair to evaluate a typed component stack independently.
