import { api } from "./api.js";
import { Comparison } from "./session.js";

const comparison = new Comparison();
const $ = (s) => document.querySelector(s),
  all = (s) => Array.from(document.querySelectorAll(s));
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tok = (x) => esc(x.replaceAll("\n", "↵").trim() || "␣"),
  fmt = (x, p = 2) => (x == null ? "—" : (x > 0 ? "+" : "") + x.toFixed(p)),
  pct = (x) => (x == null ? "—" : (100 * x).toFixed(x < 0.1 ? 2 : 1) + "%");
const sign = (x) => (x === 1 ? "+" : "−"),
  label = (r) => `${r.id} ${sign(r.pole)}`;
const title = (a, b, c = "") => {
  $("#heading").innerHTML =
    `<div><h1>${a}</h1><p class="body">${b}</p></div><div class="actions">${c}</div>`;
};
const opts = (entries, k) =>
  entries
    .map(
      ([v, n]) =>
        `<option value="${v}" ${String(v) === String(k) ? "selected" : ""}>${esc(n)}</option>`,
    )
    .join("");
const layerSelect = (id, k) =>
  `<select class="compact" aria-label="Layer" id="${id}">${opts([[-1, "All layers"], ...Array.from({ length: 28 }, (_, i) => [i, "Layer " + i])], k)}</select>`;
const keys = ["A", "B"],
  names = ["Geography", "Emotion", "Pronouns"];
let page = "compare",
  pairs = [],
  current = null,
  cat = { q: "apology", field: "both", layer: -1, skip: 0 },
  catalog = null,
  book = [],
  busy = false,
  seq = 0,
  focusId = null,
  loadedExample = false;
const storage = "neuron-lab.reviews.1";
try {
  book = JSON.parse(localStorage.getItem(storage) || "[]");
} catch {}
function commit(next) {
  localStorage.setItem(storage, JSON.stringify(next));
  book = next;
  $("#count").textContent = book.length;
}
let timer;
function flash(msg) {
  $("#flash").textContent = msg;
  $("#flash").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#flash").hidden = true), 3500);
}
function fail(e) {
  $("#notice").innerHTML = `<div class="err">${esc(e.message)}</div>`;
}

function nav() {
  maps.stop();
  $("#left").onclick = null;
  history.replaceState(null, "", page === "compare" ? "/" : "#" + page);
  seq++;
  $("#notice").innerHTML = "";
  $("#count").textContent = book.length;
  all("[data-tab]").forEach((b) => {
    b.classList.toggle("current", b.dataset.tab === page);
    b.setAttribute("aria-pressed", b.dataset.tab === page);
  });
  $("#detail").innerHTML = "";
}
function modal(name, html) {
  const d = $("dialog");
  d.innerHTML = `<div class="row"><h2>${name}</h2><button data-action="close">Close</button></div><div class="gap2"></div>${html}`;
  if (!d.open) d.showModal();
}
function methods() {
  modal(
    "How to read the results",
    `<p><b>Prompt comparison</b></p><p>Qwen3-1.7B reads each raw prompt without a chat template. Predictions are the highest probability next tokens. Recorded mode ranks a sample using full-layer scales. Live mode runs on this computer and ranks all neurons.</p><div class="gap"></div><p><b>Ranking</b></p><p>Raw change is the signed MLP activation in A minus B. Layer-scaled change divides by the root mean square over both selected activation vectors in that layer. Rows sort by absolute change. The sign on the neuron ID follows the larger absolute activation. The score is descriptive.</p><div class="gap"></div><p><b>Test a neuron</b></p><p>We set the selected coordinate to zero just at the selected position in each prompt. We measure the probability change of each original top next token. The test affects the whole neuron at that position, regardless of which label you inspect.</p><div class="gap"></div><p><b>Catalog and notebook</b></p><p>Neuron Lens gives separate machine-generated descriptions for positive and negative activations. Confidence belongs to the label. Saved findings include prompt text and stay in this browser until removed. JSON export includes the evidence.</p>`,
  );
}
function setBusy(msg) {
  busy = !!msg;
  all(
    "main button,main input,main select,main textarea,[data-tab],#heading button,#heading select",
  ).forEach((b) => {
    if (busy) {
      if (!b.disabled) {
        b.disabled = true;
        b.dataset.paused = "1";
      }
    } else if (b.dataset.paused) {
      b.disabled = false;
      delete b.dataset.paused;
    }
  });
  const badge = $("#status");
  if (badge) badge.textContent = msg;
  syncEvidence();
}
async function process(msg, fn) {
  if (busy) return;
  $("#notice").innerHTML = "";
  setBusy(msg);
  const watch = setInterval(async () => {
    try {
      let { step } = await api("health");
      if (busy && $("#status"))
        $("#status").textContent =
          msg + (step ? " · Layer " + step + " of 28" : "");
    } catch {}
  }, 1800);
  try {
    await fn();
  } catch (e) {
    fail(e);
  } finally {
    clearInterval(watch);
    setBusy("");
  }
}
function compareView() {
  nav();
  title(
    "Compare prompts",
    demo
      ? "Explore three recorded runs. Start with --live to edit prompts and run ablations."
      : "Change a phrase, then see which neurons respond and test their effect.",
    `<select id="sample" aria-label="Load example">${opts([["", "Try an example…"], ...names.map((n, i) => [i, n])], "")}</select>`,
  );
  $("#left").innerHTML =
    `<div class="card pad"><form id="pair">${keys.map((k, i) => `<label class="field"><span class="key ${i ? "b" : "a"}">${k}</span><textarea aria-label="Prompt ${k}" id="text${i}" rows="1" maxlength="1500" ${demo ? "readonly" : ""}>${esc(comparison.draft[i])}</textarea></label>`).join("")}<div class="row"><span id="dirty" class="sub">${hint()}</span><button type="submit" class="primary" id="run">▶ &nbsp; ${demo ? "Replay comparison" : "Run comparison"}</button></div></form><div id="status" role="status"></div></div><div id="results" class="card"></div>`;

  keys.forEach((_, i) => {
    const field = $("#text" + i);
    function resize() {
      field.style.height = "auto";
      field.style.height = Math.min(175, field.scrollHeight + 3) + "px";
    }
    field.oninput = () => {
      comparison.draft[i] = field.value;
      resize();
      syncEvidence();
    };
    field.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        $("#pair").requestSubmit();
      }
    };
    resize();
  });
  $("#sample").onchange = (e) => {
    if (e.target.value !== "") {
      comparison.draft = [...pairs[+e.target.value]];
      compareView();
      execute();
    }
  };
  $("#pair").onsubmit = (e) => {
    e.preventDefault();
    execute();
  };
  syncEvidence();
  if (comparison.run) {
    renderRows();
    if (current) inspector();
  } else
    $("#results").innerHTML = comparison.target
      ? '<div class="empty">Tracking <b>' +
        esc(comparison.target) +
        "</b>. Change the highlighted wording in B, then run the comparison.</div>"
      : '<div class="empty">Loading the measured example…</div>';
}
async function execute() {
  const cached =
    demo && pairs.some((p) => p.every((x, i) => x === comparison.draft[i]));
  await process(
    cached ? "Loading example…" : "Running Qwen locally…",
    async () => {
      const data = await api("compare", {
        texts: comparison.draft,
        target: comparison.target,
      });
      comparison.accept(data);
      loadedExample = cached;
      current = null;
      $("#detail").replaceChildren();
      renderRows();
      await inspect(chosenRow());
    },
  );
}
function chosenRow() {
  return (
    comparison.rows.find((r) => r.id === comparison.target) ||
    comparison.rows[0]
  );
}
function syncEvidence() {
  if (page !== "compare") return;
  const { dirty, pending } = comparison;
  const hintBox = $("#dirty");
  if (hintBox)
    hintBox.textContent = dirty
      ? "Results belong to the previous prompts. Run the edits or restore the original text before saving or testing."
      : hint();
  for (const button of all('[data-action="save"], [data-action="test"]'))
    button.disabled = busy || dirty || !!pending;
  for (const button of all('[data-row], [data-pole], [data-action="pin"]'))
    button.disabled = busy || !!pending;
  $("#results")?.setAttribute("aria-busy", String(!!pending));
}
function testKey() {
  return comparison.effectKey(current.id);
}
function tokens() {
  return keys
    .map(
      (k, i) =>
        `<div class="tokenline" style="--t:var(--${i ? "b" : "a"})"><span class="key ${i ? "b" : "a"}">${k}</span>${comparison.run.tokens[i].map((t, j) => `<button class="tok ${comparison.pos[i] === j ? "chosen" : ""}" aria-pressed="${comparison.pos[i] === j}" data-token="${i},${j}" title="${esc(JSON.stringify(t))} · Position ${j} · Token ${comparison.run.tokenIds[i][j]}">${tok(t)}</button>`).join("")}<div class="next">→ <strong>${tok(comparison.run.pred[i].token)}</strong>${pct(comparison.run.pred[i].prob)}</div></div>`,
    )
    .join("");
}
function renderRows() {
  const max = Math.max(...comparison.rows.map((r) => Math.abs(r.score)), 1e-9);
  $("#results").innerHTML =
    `<div class="pad"><div class="row"><h2>Select a token in each prompt</h2><span class="chip">${loadedExample ? `Recorded · ${count} neurons` : `Live · ${count.toLocaleString()} neurons`}</span></div><p class="sub">Each arrow shows the model’s next prediction for the full prompt.</p>${tokens()}</div>
 <div class="headrow divider"><div class="row"><h2>What changed?</h2><div class="menu">${layerSelect("layer", comparison.layer)}<select id="metric" aria-label="Ranking method" class="compact">${opts(
   [
     ["relative", "Layer-scaled Δ"],
     ["raw", "Raw Δ"],
   ],
   comparison.metric,
 )}</select></div></div>
 <p class="sub">${comparison.rows.every((r) => r.score === 0) ? "No activation difference at these positions. Try a later token." : "Largest absolute differences"} · <span style="color:var(--a)">A higher</span> / <span style="color:var(--b)">B higher</span> · Select a neuron for evidence.</p>
 ${comparison.target ? `<div class="row"><span class="chip">Tracking ${esc(comparison.target)}</span><button class="ghost" data-action="untrack">Clear</button></div>` : ""}</div>
 <div class="result h"><span>Neuron</span><span class="copy">Fires on · catalog label</span><span style="text-align:right">${comparison.metric === "relative" ? "Scaled" : "Raw"} A − B</span></div>` +
    comparison.rows
      .map(
        (r, i) =>
          `<button class="result${comparison.pinReason(r) ? " pinned" : ""}" data-row="${i}"><b>${r.id} ${sign(r.pole)}</b><span class="copy">${comparison.pinReason(r) ? `<strong>Tracked · ${comparison.pinReason(r)}</strong>` : ""}${esc(r.fires)}</span><span class="plot"><span class="track"><i style="width:${(50 * Math.abs(r.score)) / max}%;${r.score >= 0 ? "left" : "right"}:50%;background:var(--${r.score >= 0 ? "a" : "b"})"></i></span>${fmt(r.score)}</span></button>`,
      )
      .join("");
  $("#layer").onchange = (e) => rerank({ layer: +e.target.value });
  $("#metric").onchange = (e) => rerank({ metric: e.target.value });
  selectedRow();
  syncEvidence();
}
function selectedRow() {
  const source = page === "compare" ? comparison.rows : catalog?.rows || [];
  all("[data-row]").forEach((b) => {
    const r = source[b.dataset.row],
      ok =
        r.id === current?.id && (page === "compare" || r.pole === current.pole);
    b.classList.toggle("sel", ok);
    b.setAttribute("aria-pressed", ok);
  });
}
async function rerank(changes, preferred = null) {
  const query = comparison.request(changes);
  const id = ++seq;
  const focused = document.activeElement;
  const focusSelector = focused.dataset.token
    ? `[data-token="${focused.dataset.token}"]`
    : ["metric", "layer"].includes(focused.id)
      ? "#" + focused.id
      : null;
  $("#notice").replaceChildren();
  syncEvidence();
  try {
    const result = await api("rank", query);
    if (id !== seq || !comparison.commit(query, result)) return;
    current = null;
    $("#detail").replaceChildren();
    renderRows();
    if (focusSelector) $(focusSelector)?.focus({ preventScroll: true });
    await inspect(preferred || chosenRow());
  } catch (e) {
    if (id !== seq) return;
    comparison.pending = null;
    renderRows();
    fail(e);
  }
}
function chart() {
  const a = current.trace,
    lo = Math.min(0, ...a.flat()),
    hi = Math.max(0, ...a.flat()),
    span = hi - lo || 1;
  const y = (v) => 12 + (85 * (hi - v)) / span,
    x = (i, k) => 36 + (309 * i) / Math.max(1, a[k].length - 1);
  return (
    `<svg viewBox="0 0 358 137" class="chart" role="img" aria-label="Raw activation across token positions">${[
      hi,
      0,
      lo,
    ]
      .filter(
        (v, i, l) =>
          l.indexOf(v) === i && (v === 0 || Math.abs(v) > span * 0.15),
      )
      .map(
        (v) =>
          `<text x="31" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#62768b">${+v.toPrecision(2)}</text><path d="M36 ${y(v)}H346" stroke="${v === 0 ? "#bfccd6" : "#e2ebf0"}"/>`,
      )
      .join("")}` +
    a
      .map(
        (vs, k) =>
          `<g style="color:var(--${k ? "b" : "a"})"><polyline points="${vs.map((v, i) => x(i, k) + "," + y(v)).join(" ")}" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/>${vs.map((v, i) => `<circle cx="${x(i, k)}" cy="${y(v)}" r="${comparison.pos[k] === i ? 5 : 2.3}" fill="currentColor" stroke="white"><title>${keys[k]} · ${tok(comparison.run.tokens[k][i])} · ${fmt(v, 4)}</title></circle>`).join("")}</g>`,
      )
      .join("") +
    (a[0].length === a[1].length && a[0].length <= 8
      ? a[0]
          .map((_, i) =>
            comparison.run.tokens[0][i] === comparison.run.tokens[1][i]
              ? `<text x="${x(i, 0)}" y="118" fill="#57697a" text-anchor="middle" font-size="10.5">${shortToken(comparison.run.tokens[0][i])}</text>`
              : comparison.run.tokens
                  .map(
                    (ts, k) =>
                      `<text x="${x(i, 0)}" y="${116 + 13 * k}" fill="var(--${k ? "b" : "a"})" text-anchor="middle" font-size="10.5">${shortToken(ts[i])}</text>`,
                  )
                  .join(""),
          )
          .join("")
      : '<text x="184" y="117" text-anchor="middle" font-size="11" fill="#57697a">Relative prompt position</text>') +
    "</svg>"
  );
}
function shortToken(raw) {
  const word = Array.from(raw.trim() || "␣");
  return esc(word.length > 7 ? word.slice(0, 6).join("") + "…" : word.join(""));
}
function contexts(c) {
  return (c.contexts || []).map(
    (t) =>
      `<div class="clip">${esc(t.replace(/<\|im_end\|>.*?⟦/, " … assistant ⟦")).replace(/⟦([^⟧]+)⟧/g, "<mark>$1</mark>")}</div>`,
  );
}
function effect(test) {
  return `<div class="box"><strong>Next-token probability</strong>${test.map((r, i) => `<div class="row" style="margin-top:9px"><span>${keys[i]} · <strong>${tok(r.token)}</strong></span><span class="code">${pct(r.before)} → ${pct(r.after)}</span></div><div class="sub">${fmt(100 * (r.after - r.before), 3)} percentage points · Δ log p ${fmt(r.deltaLogP, 5)} · New top token ${tok(r.newTop)}</div>`).join("")}</div>`;
}
async function inspect(r, mobile = false) {
  const id = ++seq;
  const uid = page === "compare" ? comparison.run.uid : null;
  let c;
  try {
    c = await api("detail", { id: r.id, pole: r.pole, uid });
  } catch (error) {
    if (id === seq) fail(error);
    return;
  }
  if (id !== seq || (uid && uid !== comparison.run?.uid)) return;
  if (uid && !c.trace) {
    fail(
      Error(
        "This comparison expired. Run the prompts again to refresh the trace.",
      ),
    );
    return;
  }
  current = c;
  selectedRow();
  inspector();
  if (maps.active()) maps.commitFocus(c);
  if (mobile && matchMedia("(max-width:900px)").matches) $(".neuron").focus();
}
function inspector() {
  const c = current,
    isRun = page === "compare",
    clips = contexts(c),
    test = isRun ? comparison.effects.get(testKey()) : null,
    historical =
      isRun && comparison.savedEffect?.key === testKey()
        ? comparison.savedEffect.result
        : null;
  const review = book.find(
    (n) => n.record.id === c.id && n.record.pole === c.pole,
  );
  $("#detail").innerHTML =
    `<button class="ghost" id="back" data-action="back">↑ Back to results</button><div class="card">
 <div class="pad"><div class="row"><h2 tabindex="-1" class="neuron">${c.id}</h2>
 <div class="actions">${isRun ? `<button data-action="pin" aria-pressed="${comparison.target === c.id}">${comparison.target === c.id ? "Untrack" : "Track"}</button>` : ""}<button data-action="save" class="primary">＋ Save finding</button></div></div>
 <div class="gap"></div><div class="row"><div class="segs">${[1, -1].map((p) => `<button class="${p === c.pole ? "on" : ""}" data-pole="${p}">${p === 1 ? "+ Positive" : "− Negative"}</button>`).join("")}</div><small>Catalog pole</small></div>
 ${review ? `<div class="gap"></div><button class="ghost" data-entry="${review.key}">Your label · ${esc(review.name)}</button>` : ""}
 <div class="gap2"></div><div class="row"><h3>Fires on</h3><small>${Math.round(c.fires_conf * 100)}% label confidence</small></div><p class="label">${esc(c.fires)}</p>
 <div class="gap"></div><div class="row"><h3>Writes toward</h3><small>${Math.round(c.writes_conf * 100)}% label confidence</small></div><p class="label">${esc(c.writes)}</p></div>
 ${
   isRun && c.trace
     ? `<div class="divider pad"><div class="row"><h3>Activation by token</h3><small>Raw values · both signs</small></div><div class="gap"></div>
 <div class="actions">${keys.map((k, i) => `<span class="badge ${i ? "b" : "a"}">${k} · ${tok(comparison.run.tokens[i][comparison.pos[i]])} &nbsp; ${fmt(c.trace[i][comparison.pos[i]])}</span>`).join("")}</div>${chart()}
 <div class="gap"></div>
 ${historical && !test ? `<details><summary>Saved ablation · Historical result</summary>${effect(historical)}</details>` : ""}${demo ? "" : test ? effect(test) : `<button class="full" data-action="test">Test with ${c.id} switched off →</button>`}
 <p class="sub" style="margin-top:7px">${demo ? "Ablation requires live mode." : test ? "Zeroed only at the two selected positions." : "Measure how much it changes each next-token prediction."}</p></div>`
     : `<div class="divider pad"><button class="full" data-action="track">${comparison.run ? "Try on these prompts" : "Try this neuron on two prompts"} →</button></div>`
 }
 <div class="divider pad"><div class="row"><h3>Examples from the catalog</h3><small>Firing token highlighted</small></div>${page === "catalog" && clips.length ? '<button class="ghost" data-action="example">Build a prompt pair from the first example →</button>' : ""}${clips.slice(0, 2).join("") || `<p>${demo ? "Catalog excerpts are available in live mode." : "No examples available."}</p>`}${clips.length > 2 ? `<details><summary>Show ${clips.length - 2} more</summary>${clips.slice(2).join("")}</details>` : ""}
 </div></div>`;
  if (maps.indexOf(c) >= 0) {
    const links = document.createElement("div");
    links.className = "divider pad row";
    links.innerHTML =
      (page === "galaxy"
        ? ""
        : '<button class="ghost" data-map-open="galaxy">Locate in galaxy →</button>') +
      (page === "neighborhood"
        ? ""
        : '<button class="ghost" data-map-open="neighborhood">View neighborhood →</button>');
    $("#detail .card").append(links);
  }
  if (!isRun && comparison.run) {
    const back = document.createElement("button");
    back.className = "full ghost";
    back.dataset.action = "return";
    back.textContent =
      "← Return to comparison" +
      (comparison.record ? " · " + comparison.record.id : "");
    $("#detail .card").append(back);
  }
  syncEvidence();
}
let catRecord = null;
async function go(which) {
  const previous =
    page === "book" ? book.find((n) => n.key === focusId)?.record : current;
  if (page === "compare") {
    comparison.record = current;
    comparison.scroll = window.scrollY;
    comparison.pending = null;
  }
  if (page === "catalog") catRecord = current;
  page = which;
  if (maps.active()) return maps.open(previous);
  if (page === "compare") {
    current = comparison.record;
    compareView();
    window.scrollTo(0, comparison.scroll);
    if (!comparison.run && !comparison.target) await execute();
  } else if (page === "catalog") {
    current = catRecord;
    catalogView();
    if (catalog) {
      catalogResults();
      if (current) inspector();
    } else await search();
  } else bookView();
}
function catalogView() {
  nav();
  title(
    "Explore the catalog",
    "Find a neuron by ID or search its input and output labels.",
    `<span class="badge">${count.toLocaleString()} neurons · ${(2 * count).toLocaleString()} poles</span>`,
  );
  $("#left").innerHTML =
    `<div class="card pad"><form id="query"><div class="catalogsearch"><input id="q" aria-label="Search catalog" value="${esc(cat.q)}" placeholder="e.g. refusal, Japan, L20.n4675"><button class="primary" type="submit">Search</button></div>
 <div class="gap"></div><div class="row"><div class="menu">${layerSelect("catlayer", cat.layer)}<select id="field" aria-label="Label field" class="compact">${opts(
   [
     ["both", "Both labels"],
     ["fires", "Fires on"],
     ["writes", "Writes toward"],
   ],
   cat.field,
 )}</select></div><div class="actions">${["apology", "pronoun", "Japan"].map((w) => `<button class="ghost" type="button" data-q="${w}">${w}</button>`).join("")}</div></div></form><div id="status" role="status"></div></div><div id="results" class="card"></div>`;
  $("#query").onsubmit = (e) => {
    e.preventDefault();
    search();
  };
  $("#catlayer").onchange = $("#field").onchange = () => search();
}
async function search(skip = 0) {
  const q = $("#q").value.trim();
  await process("Searching the local catalog…", async () => {
    const input = {
      q,
      field: $("#field").value,
      layer: +$("#catlayer").value,
      skip,
    };
    if (/^[lL]?\d+[. :/]+[nN]?\d+$/.test(q)) {
      input.field = "both";
      input.layer = -1;
      $("#field").value = "both";
      $("#catlayer").value = -1;
    }
    catalog = await api("catalog", input);
    cat = input;
    current = null;
    catalogResults();
    if (catalog.rows.length) await inspect(catalog.rows[0]);
    else $("#detail").innerHTML = "";
  });
}
function catalogResults() {
  const { total, rows: list } = catalog;
  const highlight = (t) =>
    cat.q
      ? String(t)
          .split(
            new RegExp(
              "(" + cat.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")",
              "ig",
            ),
          )
          .map((v, i) => (i % 2 ? "<mark>" + esc(v) + "</mark>" : esc(v)))
          .join("")
      : esc(t);
  $("#results").innerHTML =
    `<div class="headrow row"><h2>${total.toLocaleString("en")} matching poles</h2><div class="actions">${total > 30 ? `<small>${cat.skip + 1}–${cat.skip + list.length}</small><button data-skip="${cat.skip - 30}" ${cat.skip ? "" : "disabled"}>Previous</button><button data-skip="${cat.skip + 30}" ${cat.skip + 30 >= total ? "disabled" : ""}>Next</button>` : ""}</div></div>` +
    (total
      ? list
          .map(
            (r, i) =>
              `<button class="result cat" data-row="${i}"><b>${label(r)}</b><span class="copy">${highlight(r.fires)}<br><small>Writes · ${highlight(r.writes)}</small></span></button>`,
          )
          .join("")
      : '<div class="empty">Try a shorter phrase or a different layer.</div>');
  selectedRow();
}
function capture() {
  const snapshot = {
    mode: demo ? "demo" : "live",
    model: "Qwen3-1.7B",
    record: current,
    source: maps.active()
      ? maps.area()
      : page === "catalog"
        ? "Catalog"
        : "Comparison",
  };
  if (page === "compare") {
    const { texts, tokens, tokenIds, pred } = comparison.run;
    snapshot.comparison = {
      texts,
      tokens,
      tokenIds,
      pred,
      positions: comparison.pos.slice(),
      ablation: comparison.effects.get(testKey()) || null,
      metric: comparison.metric,
      layer: comparison.layer,
      rawInputs: true,
    };
  }
  return snapshot;
}
function review(existing = null) {
  const entry = existing || capture(),
    c = entry.record;
  const options = [
    "Needs review",
    "Supported",
    "Mixed evidence",
    "Contradicted",
  ];
  modal(
    existing ? "Edit finding" : "Save a finding",
    `<div class="box"><strong class="code">${label(c)}</strong> · ${entry.source}<p>${esc(c.fires)}</p>${entry.comparison ? '<div class="gap"></div><small>Includes both prompts, selected tokens, traces and predictions' + (entry.comparison.ablation ? ", plus the ablation result" : "") + ".</small>" : ""}</div>
 <form id="review"><label class="fieldlabel">Your label<input required maxlength="200" id="name" value="${esc(existing?.name ?? c.fires)}"></label>
 <label class="fieldlabel">Evidence for this label<select id="verdict">${opts(
   options.map((v) => [v, v]),
   existing?.verdict,
 )}</select></label>
 <label class="fieldlabel">Observations and counterexamples<textarea rows="4" maxlength="4000" id="note" placeholder="What did you observe? What would change your mind?">${esc(existing?.note)}</textarea></label>
 <div class="gap"></div><div class="row"><small>Saved in this browser, separate from the catalog.</small><button class="primary" type="submit">Save to notebook</button></div><div id="problem" class="sub" role="status"></div></form>`,
  );
  $("#review").onsubmit = (e) => {
    e.preventDefault();
    const item = {
      ...entry,
      key: entry.key || crypto.randomUUID(),
      date: new Date().toISOString(),
      name: $("#name").value.trim(),
      verdict: $("#verdict").value,
      note: $("#note").value,
    };
    if (!item.name) {
      $("#problem").textContent = "Give this finding a label.";
      return;
    }
    try {
      commit([item, ...book.filter((n) => n.key !== item.key)]);
    } catch {
      $("#problem").textContent =
        "Browser storage is unavailable or full. Export existing notes first.";
      return;
    }
    $("dialog").close();
    focusId = item.key;
    if (page === "book") bookView();
    else inspector();
    flash("Finding saved in Notebook");
  };
}
function bookView() {
  nav();
  title(
    "Notebook",
    "Your labels and evidence stay in this browser. Export a copy to keep or share.",
    `<button data-action="export" ${book.length ? "" : "disabled"}>Export JSON ↓</button>`,
  );
  $("#left").innerHTML =
    `<div class="card"><div class="pad"><input class="full" type="search" aria-label="Search saved findings" id="filter" placeholder="Filter by label, neuron ID, status or note"></div><div id="entries"></div></div>`;
  const show = () => {
    const matching = book.filter((n) =>
      [n.name, n.note, n.verdict, n.record.id]
        .join(" ")
        .toLowerCase()
        .includes($("#filter").value.toLowerCase()),
    );
    if (!matching.some((n) => n.key === focusId)) focusId = matching[0]?.key;
    $("#entries").innerHTML =
      matching
        .map(
          (n) =>
            `<button class="result cat ${focusId === n.key ? "sel" : ""}" data-entry="${n.key}"><b>${label(n.record)}</b><span class="copy"><strong>${esc(n.name)}</strong><br><small>${n.verdict} · ${n.source} · ${new Date(n.date).toLocaleDateString()}</small></span></button>`,
        )
        .join("") ||
      `<div class="empty">${book.length ? "No matches." : "Save a neuron from a comparison or the catalog to start a notebook."}<div class="gap"></div><button data-tab="catalog">Explore catalog</button></div>`;
    const n = matching.find((x) => x.key === focusId);
    if (!n) {
      $("#detail").innerHTML = "";
      return;
    }
    const c = n.record,
      p = n.comparison;
    $("#detail").innerHTML =
      `<div class="card pad"><div class="row"><h2>${label(c)}</h2><span class="chip">${n.verdict}</span></div><div class="gap"></div><h2>${esc(n.name)}</h2><p class="note">${esc(n.note)}</p>
  <div class="gap2"></div><h3>Original catalog label</h3><p>${esc(c.fires)}</p><div class="gap"></div>
  ${p ? keys.map((k, i) => `<div class="box"><b>${k}</b> &nbsp;${esc(p.texts[i])}<br><small>Token ${p.positions[i]} · ${tok(p.tokens[i][p.positions[i]])} · Activation ${fmt(c.trace[i][p.positions[i]], 4)}</small></div><div class="gap"></div>`).join("") + (p.ablation ? "<h3>Saved ablation</h3>" + effect(p.ablation) : "") : contexts(c).slice(0, 3).join("")}
  <div class="gap2"></div><button class="primary full" data-action="restore">${p ? "Reopen comparison" : "Try on two prompts"} →</button><div class="gap"></div><div class="row"><button data-action="edit">Edit finding</button><button class="ghost" data-action="remove">Remove</button></div></div>`;
  };
  $("#filter").oninput = show;
  show();
}
async function track(record, restore) {
  const snapshot = restore?.comparison;
  if (
    demo &&
    snapshot &&
    !pairs.some((p) => p.every((t, i) => t === snapshot.texts[i]))
  ) {
    flash("Reopen this custom pair in live mode.");
    return;
  }
  if (page === "catalog") catRecord = current;
  if (snapshot) comparison.draft = [...snapshot.texts];
  current = null;
  page = "compare";
  if (!comparison.run) comparison.target = record.id;
  compareView();
  if (!comparison.run || snapshot) {
    await execute();
    if (!comparison.run || comparison.dirty) return;
  }
  const changes = { target: record.id };
  if (snapshot) {
    if (
      JSON.stringify(snapshot.tokenIds) !==
      JSON.stringify(comparison.run.tokenIds)
    ) {
      fail(
        Error(
          "The token IDs changed. Check the positions before reusing this finding.",
        ),
      );
      return;
    }
    changes.pos = [...snapshot.positions];
    changes.layer = snapshot.layer ?? -1;
    changes.metric = snapshot.metric;
  }
  await rerank(changes, record);
  if (page !== "compare" || current?.id !== record.id || comparison.pending)
    return;
  if (snapshot?.ablation) {
    comparison.savedEffect = { key: testKey(), result: snapshot.ablation };
    inspector();
  }
  window.scrollTo(0, 0);
  flash("Tracking " + record.id);
}
function testDialog() {
  modal(
    "Test one neuron",
    `<p>Switch off <b>${current.id}</b> at the selected position in each prompt. Compare the probability of the original next token before and after the change.</p><div class="gap2"></div>
 ${keys.map((k, i) => `<div class="box"><span class="key ${i ? "b" : "a"}">${k}</span> ${comparison.run.tokens[i].map((t, j) => (j === comparison.pos[i] ? `<mark>${esc(t)}</mark>` : esc(t))).join("")} → <strong>${tok(comparison.run.pred[i].token)}</strong></div><div class="gap"></div>`).join("")}
 <small>Runs two controls and two edited passes locally. This can take several minutes on CPU. The original weights stay unchanged.</small><div class="gap"></div>
 <button class="primary full" data-action="ablate">Run ablation</button>`,
  );
}
async function test() {
  $("dialog").close();
  const id = current.id,
    k = testKey();
  await process("Testing the selected neuron…", async () => {
    const btn = $('[data-action="test"]');
    btn.textContent = "Measuring next-token changes…";
    try {
      const result = await api("ablate", {
        uid: comparison.run.uid,
        id,
        pos: comparison.pos,
      });
      comparison.effects.set(k, result);
    } finally {
      inspector();
    }
  });
}
function saveFile() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ schema: 1, findings: book }, null, 2)], {
      type: "application/json",
    }),
  );
  a.download = "neuronlabs-findings.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled || busy) return;
  const d = b.dataset;
  try {
    if (d.mapOpen) return await go(d.mapOpen);
    if (d.tab) return await go(d.tab);
    if (d.token) {
      const [i, j] = d.token.split(",").map(Number);
      const positions = [...(comparison.pending || comparison).pos];
      positions[i] = j;
      return await rerank({ pos: positions });
    }
    if (d.row != null)
      return await inspect(
        (page === "catalog" ? catalog.rows : comparison.rows)[+d.row],
        true,
      );
    if (d.pole) return await inspect({ id: current.id, pole: +d.pole });
    if (d.q) {
      $("#q").value = d.q;
      return await search();
    }
    if (d.skip != null) return await search(+d.skip);
    if (d.entry) {
      focusId = d.entry;
      if (page !== "book") await go("book");
      else bookView();
      return;
    }
    const find = () => book.find((n) => n.key === focusId);
    switch (d.action) {
      case "return":
        return await go("compare");
      case "pin":
        return await rerank(
          { target: comparison.target === current.id ? null : current.id },
          current,
        );
      case "untrack":
        return await rerank({ target: null });
      case "methods":
        methods();
        break;
      case "close":
        $("dialog").close();
        break;
      case "save":
        review();
        break;
      case "edit":
        review(find());
        break;
      case "example": {
        const sample = current.contexts[0]
          .split("<|im_end|>")
          .pop()
          .replace(/<[^>]+>/g, "")
          .replaceAll("⏎", " ")
          .trim();
        const start = sample.indexOf("⟦"),
          end = sample.indexOf("⟧");
        if (start < 0 || end <= start) {
          flash("No marked token in this excerpt.");
          return;
        }
        const txt = sample.replace("⟦", "").replace("⟧", "");
        comparison.target = current.id;
        catRecord = current;
        comparison.draft = [txt, txt];
        comparison.run = null;
        current = null;
        comparison.record = null;
        page = "compare";
        compareView();
        const field = $("#text1");
        field.focus();
        field.setSelectionRange(start + (txt[start] === " " ? 1 : 0), end - 1);
        window.scrollTo(0, 0);
        return;
      }
      case "track":
        return await track(current);
      case "restore":
        return await track(find().record, find());
      case "remove":
        modal(
          "Remove this finding?",
          `<p>${esc(find().name)}</p><div class="gap"></div><button data-action="delete">Remove from notebook</button>`,
        );
        break;
      case "delete":
        commit(book.filter((n) => n.key !== focusId));
        $("dialog").close();
        bookView();
        break;
      case "test":
        testDialog();
        break;
      case "ablate":
        return await test();
      case "back":
        ($("[data-row].sel") || $("#map-id") || $("[data-row]"))?.focus();
        break;
      case "export":
        saveFile();
        break;
    }
  } catch (err) {
    fail(err);
  }
});
document.addEventListener("keydown", (e) => {
  if (
    !e.target.matches("[data-row]") ||
    !["ArrowUp", "ArrowDown"].includes(e.key)
  )
    return;
  e.preventDefault();
  const list = all("[data-row]");
  const next = list[list.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  next.focus();
  inspect(
    (page === "catalog" ? catalog.rows : comparison.rows)[+next.dataset.row],
  );
});
function createMaps(data) {
  const { ids, labels, links, pos: xy, near } = data;
  const mapIndex = new Map(ids.map((id, i) => [id, i]));
  const indexOf = (r) =>
    r && mapIndex.has(r.id) ? mapIndex.get(r.id) * 2 + Number(r.pole < 0) : -1;
  const record = (i) => ({ id: ids[i >> 1], pole: i % 2 ? -1 : 1 });
  const titleOf = (i) => label(record(i));
  const active = () => page === "galaxy" || page === "neighborhood";
  const area = () => (page === "galaxy" ? "Semantic galaxy" : "Neighborhood");
  const colors = [
    [
      "Apology",
      "#ffa577",
      /\b(apolog\w*|sorry|regret\w*|remorse\w*|forgiv\w*)\b/i,
    ],
    [
      "Pronouns",
      "#55dfbd",
      /\b(pronoun\w*|first.person|second.person|third.person|possessive)\b/i,
    ],
    [
      "Rules & risk",
      "#c1a3ff",
      /\b(legal\w*|illegal\w*|unsafe|forbid\w*|risk\w*|harm\w*|prohibit\w*|danger\w*|ban\w*|warning\w*|unlawful|unethical)\b/i,
    ],
    [
      "Negation",
      "#ffd251",
      /\b(not|cannot|negat\w*|impossib\w*|inabilit\w*|never)\b/i,
    ],
    [
      "Code",
      "#7abfff",
      /\b(python|html|code|javascript|programming|software|function|variable\w*)\b/i,
    ],
    ["Other", "#99afbe", /.*/],
  ];
  const topics = labels.map((pair) =>
    colors.findIndex((t) => t[2].test(pair.join(" "))),
  );
  const searchText = labels.map((v, i) =>
    (titleOf(i) + " " + v.join(" ")).toLowerCase(),
  );
  const bounds = [0, 1].map((k) => {
    const v = xy.map((p) => p[k]);
    return [Math.min(...v), Math.max(...v)];
  });
  const neighbors = ids.map((_, i) =>
    links.filter((e) => e[0] === i || e[1] === i).sort((a, b) => b[2] - a[2]),
  );
  let observer,
    focus = indexOf({ id: "L20.n4675", pole: 1 }),
    trail = [],
    field = 0;
  let query = "",
    hits = [],
    zoom = 1,
    center = null,
    points = [],
    offset = 0;
  const stop = () => observer?.disconnect();
  const watch = (element, paint) => {
    stop();
    observer = new ResizeObserver(paint);
    observer.observe(element);
    paint();
  };
  function controls() {
    return `<div class="map-pick"><button id="map-prev" ${trail.length ? "" : "disabled"}>← Back</button><select id="map-id" aria-label="Choose a mapped neuron">${opts(
      ids.map((id, i) => [i, id]),
      focus >> 1,
    )}</select><button class="map-jump">Inspect ↓</button></div>`;
  }
  function updateControls() {
    $("#map-id").value = focus >> 1;
    $("#map-prev").disabled = !trail.length;
  }
  function commitFocus(r) {
    const i = indexOf(r);
    if (i < 0) return;
    if (focus !== i) {
      if (trail.at(-1) !== i) trail.push(focus);
      else trail.pop();
      focus = i;
    }
    updateControls();
    if (page === "galaxy") {
      if (!hits.includes(i)) {
        query = "";
        $("#sky-find").value = "";
        offset = 0;
        filter();
      }
      if (zoom > 1) center = xy[i];
      drawSky();
      showList();
    } else drawNetwork();
  }
  async function pick(i) {
    if (!active() || !labels[i]) return;
    try {
      await inspect(record(i));
    } catch (e) {
      fail(e);
    }
  }
  function open(r) {
    const i = indexOf(r);
    if (i !== -1 && focus !== i) {
      trail.push(focus);
      focus = i;
      query = "";
      zoom = 1;
      offset = 0;
      center = null;
    }
    nav();
    current = null;
    const sky = page === "galaxy";
    title(
      area(),
      sky
        ? "Explore similar annotations across 582 activation poles from the 291-neuron wiring sample."
        : "Follow direct weight links across layers in the 291-neuron sample. Choose a neighbor to recenter.",
      controls(),
    );
    if (r && i < 0) {
      const note = document.createElement("p");
      note.id = "coverage";
      note.setAttribute("role", "status");
      note.textContent = `${r.id} is outside the 291 mapped neurons. Opening at ${ids[focus >> 1]}. Your comparison is unchanged.`;
      $("#notice").append(note);
    }
    window.scrollTo(0, 0);
    $("#map-id").onchange = (e) => pick(+e.target.value * 2 + (focus % 2));
    $(".map-jump").onclick = () =>
      $("#detail").scrollIntoView({ behavior: "smooth" });
    $("#map-prev").onclick = () => pick(trail.at(-1));
    if (sky) galaxy();
    else neighborhood();
    return pick(focus);
  }
  function filter() {
    const q = query.toLowerCase().trim();
    hits = searchText.flatMap((t, i) => (t.includes(q) ? [i] : []));
  }
  function galaxy() {
    $("#left").innerHTML = `<section id="results" class="card">
   <div class="pad map-controls"><input id="sky-find" type="search" aria-label="Search the map" placeholder="Search labels or IDs, e.g. apology" value="${esc(query)}">
   <button id="minus" aria-label="Zoom out">−</button><button id="plus" aria-label="Zoom in">＋</button><button id="reset-map">Reset view</button></div>
   <div id="sky"><canvas aria-label="UMAP of the signed neuron annotations. Use the search or ID menu to select a pole."></canvas><span class="sky-count"></span><div class="sky-tip" hidden></div>
    <div class="map-legend">${colors.map(([t, c]) => `<span><i style="--color:${c}"></i>${t}</span>`).join("")}</div></div>
   <div class="map-foot">UMAP of MiniLM label embeddings · Color by keyword theme · Lines show the closest labels by cosine similarity.</div></section>
   <section class="card" id="sky-list"></section>`;
    const canvas = $("#sky canvas"),
      tip = $(".sky-tip");
    filter();
    if (query && !hits.includes(focus)) {
      $("#sky-find").value = query = "";
      filter();
    }
    const changeZoom = (v) => {
      zoom = Math.min(12, Math.max(1, v));
      center = zoom > 1 ? xy[focus] : null;
      drawSky();
    };
    $("#plus").onclick = () => changeZoom(zoom * 1.7);
    $("#minus").onclick = () => changeZoom(zoom / 1.7);
    $("#reset-map").onclick = () => {
      query = $("#sky-find").value = "";
      offset = 0;
      filter();
      changeZoom(1);
      showList();
    };
    $("#sky-find").oninput = (e) => {
      seq++;
      query = e.target.value;
      offset = 0;
      filter();
      changeZoom(1);
      showList();
      if (hits.length && !hits.includes(focus)) pick(hits[0]);
    };
    $("#sky-find").onkeydown = (e) => {
      if (e.key === "Enter" && hits.length) pick(hits[0]);
    };
    $("#sky-list").onclick = (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      if (button.dataset.hit != null) pick(+button.dataset.hit);
      if (button.dataset.offset != null) {
        offset = +button.dataset.offset;
        showList();
      }
    };
    function locate(e) {
      const b = canvas.getBoundingClientRect(),
        x = e.clientX - b.left,
        y = e.clientY - b.top;
      let best = 14,
        index = -1;
      for (const i of hits) {
        const d = Math.hypot(points[i][0] - x, points[i][1] - y);
        if (d < best) {
          index = i;
          best = d;
        }
      }
      return { index, x, y };
    }
    canvas.onpointermove = (e) => {
      const { index: i, x, y } = locate(e);
      tip.hidden = i < 0;
      if (i < 0) return;
      tip.innerHTML = `<b class="code">${titleOf(i)}</b><br>${esc(labels[i][0])}`;
      tip.style.left =
        Math.max(
          2,
          Math.min(x + 14, canvas.clientWidth - tip.offsetWidth - 5),
        ) + "px";
      tip.style.top =
        Math.max(
          2,
          Math.min(y + 14, canvas.clientHeight - tip.offsetHeight - 5),
        ) + "px";
    };
    canvas.onpointerleave = () => (tip.hidden = true);
    canvas.onclick = (e) => {
      tip.hidden = true;
      const i = locate(e).index;
      if (i >= 0) pick(i);
    };
    watch(canvas, drawSky);
    showList();
  }
  function drawSky() {
    const canvas = $("#sky canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d"),
      w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    const scale =
      zoom *
      Math.min(...bounds.map(([a, b], j) => ((j ? h : w) - 65) / (b - a)));
    points = xy.map((p) =>
      p.map(
        (v, j) =>
          (v - (center ? center[j] : (bounds[j][0] + bounds[j][1]) / 2)) *
            scale +
          (j ? h : w) / 2,
      ),
    );
    const line = (i, j) => {
      ctx.beginPath();
      ctx.moveTo(...points[i]);
      ctx.lineTo(...points[j]);
      ctx.stroke();
    };
    const dot = (i, r, color) => {
      ctx.beginPath();
      ctx.arc(...points[i], r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const live = new Set(hits);
    const matches = query.trim() !== "";
    ctx.strokeStyle = "#acc7d6bb";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    if (!matches) for (const [j] of near[focus]) line(focus, j);
    ctx.setLineDash([]);
    for (const enabled of [false, true])
      points.forEach((_, i) => {
        if (live.has(i) !== enabled) return;
        ctx.globalAlpha = enabled
          ? topics[i] === 5 && !matches
            ? 0.66
            : 0.96
          : 0.1;
        dot(
          i,
          (enabled && matches ? 5 : 3.6) * Math.min(1.45, Math.sqrt(zoom)),
          colors[topics[i]][1],
        );
      });
    ctx.globalAlpha = 1;
    if (live.has(focus)) {
      const [x, y] = points[focus];
      dot(focus, 9, "white");
      dot(focus, 7, "#0d2537");
      dot(focus, 5, colors[topics[focus]][1]);
      ctx.font = "600 12px Consolas, monospace";
      const name = titleOf(focus),
        tw = ctx.measureText(name).width + 16,
        l = Math.max(4, Math.min(x - tw / 2, w - tw - 4)),
        t = y < 48 ? y + 14 : y - 37;
      ctx.fillStyle = "white";
      ctx.beginPath();
      ctx.roundRect(l, t, tw, 23, 5);
      ctx.fill();
      ctx.fillStyle = "#123349";
      ctx.fillText(name, l + 8, t + 16);
    }
    $(".sky-count").textContent =
      `${hits.length} / ${labels.length} poles · ${zoom.toFixed(1)}×`;
    $("#plus").disabled = zoom >= 12;
    $("#minus").disabled = zoom <= 1;
  }
  function showList() {
    const searching = !!query.trim();
    const list = searching
      ? hits.slice(offset, offset + 8).map((i) => [i, null])
      : near[focus];
    const pager =
      hits.length > 8
        ? `<div class="actions"><small>${offset + 1}–${offset + list.length}</small><button data-offset="${offset - 8}" ${offset ? "" : "disabled"}>Previous</button><button data-offset="${offset + 8}" ${offset + 8 < hits.length ? "" : "disabled"}>Next</button></div>`
        : "";
    $("#sky-list").innerHTML =
      `<div class="row headrow"><h2>${searching ? `${hits.length} matching poles` : `Closest labels to ${titleOf(focus)}`}</h2>${searching ? pager : "<small>Cosine similarity</small>"}</div>` +
      (list.length
        ? list
            .map(
              ([i, sim]) =>
                `<button class="sky-result" data-hit="${i}" aria-pressed="${focus === i}"><b>${titleOf(i)}</b><span class="desc">${esc(labels[i][0])}<br><small>Writes · ${esc(labels[i][1])}</small></span><span class="code">${sim == null ? "→" : sim.toFixed(3)}</span></button>`,
            )
            .join("")
        : '<div class="empty">No match in this sample. Try a shorter phrase or search the full catalog.</div>');
  }
  function neighborhood() {
    $("#left").innerHTML =
      `<section id="results" class="card"><div class="row pad"><h2>One-hop wiring</h2><div class="segs"><button data-field="0">Fires on</button><button data-field="1">Writes toward</button></div></div>
   <div class="pad divider" id="network"></div>
   <div class="map-foot">Thicker lines indicate stronger weight alignment. The arrows run from earlier to later layers. These links have not been tested for causality.</div></section><section class="card" id="wire-table"></section>`;
    all("[data-field]").forEach(
      (b) =>
        (b.onclick = () => {
          field = +b.dataset.field;
          drawNetwork();
        }),
    );
    $("#left").onclick = async (e) => {
      const b = e.target.closest("[data-node]");
      if (b && page === "neighborhood") {
        await pick(+b.dataset.node * 2 + (focus % 2));
        if ($("#results")?.getBoundingClientRect().top < 0)
          $("#results").scrollIntoView({ block: "start" });
      }
    };
    drawNetwork();
  }
  function drawNetwork() {
    const id = focus >> 1,
      edges = neighbors[id],
      before = edges.filter((e) => e[1] === id),
      after = edges.filter((e) => e[0] === id);
    const caption = (k, list) =>
      `${k ? "Later" : "Earlier"} layers · ${list.length}`;
    const other = (e) => (e[0] === id ? e[1] : e[0]);
    const branch = (list, k) =>
      `<div class="flow-side ${k ? "right" : ""}" data-caption="${caption(k, list)}">` +
      (list
        .map((e) => {
          const j = other(e),
            text = labels[2 * j + (focus % 2)][field];
          return `<button class="neighbor" data-node="${j}" title="${esc(text)}"><span class="row"><b>${ids[j]}</b><span class="weight">${e[2].toFixed(2)}×</span></span><span class="snippet">${esc(text)}</span></button>`;
        })
        .join("") || '<small class="empty">No sampled links</small>') +
      "</div>";
    all("[data-field]").forEach((b) => {
      b.classList.toggle("on", +b.dataset.field === field);
      b.setAttribute("aria-pressed", +b.dataset.field === field);
    });
    $("#network").innerHTML =
      `<div class="flow-head"><span>${caption(0, before)}</span><span>Selected neuron</span><span>${caption(1, after)}</span></div>
   <div class="flow"><svg aria-hidden="true"></svg>${branch(before, 0)}<div class="flow-center"><strong>${ids[id]}</strong><small>${edges.length} links</small></div>${branch(after, 1)}</div>
   <div class="row"><small>${focus % 2 ? "Negative" : "Positive"} pole labels shown · Weights connect whole neurons.</small></div>`;
    $("#wire-table").innerHTML =
      `<div class="row headrow"><h2>Link measurements</h2><small>Gate and up cosines</small></div><div class="wire-row sub"><span>Neighbor</span><span>Gate</span><span>Up</span><span>Strength</span></div>` +
      edges
        .map(
          (e) =>
            `<button class="wire-row" data-node="${other(e)}"><b>${ids[other(e)]}</b><span>${fmt(e[3], 3)}</span><span>${fmt(e[4], 3)}</span><span>${e[2].toFixed(2)}×</span></button>`,
        )
        .join("") +
      '<div class="map-foot">Strength compares the larger absolute cosine to the source neuron’s 99.9th percentile for random later neurons.</div>';
    const flow = $(".flow");
    watch(flow, () => {
      const svg = flow.querySelector("svg");
      if (!svg.clientWidth) return;
      const mid = flow.querySelector(".flow-center").getBoundingClientRect(),
        rect = flow.getBoundingClientRect();
      svg.innerHTML = Array.from(flow.querySelectorAll("[data-node]"))
        .map((b) => {
          const e = edges.find((e) => other(e) === +b.dataset.node);
          const [a, z] =
            e[1] === id
              ? [b.getBoundingClientRect(), mid]
              : [mid, b.getBoundingClientRect()];
          const x = a.right - rect.left,
            y = a.top + a.height / 2 - rect.top,
            u = z.left - rect.left,
            v = z.top + z.height / 2 - rect.top;
          const m = (x + u) / 2,
            width = Math.max(1, Math.min(5, 1 + (e[2] - 2) * 1.5));
          return `<path d="M${x} ${y} C${m} ${y} ${m} ${v} ${u - 6} ${v}" fill="none" stroke="#4b938f" stroke-opacity=".74" stroke-width="${width}"/><path fill="#277d78" d="M${u} ${v}l-7 -4v8Z"/>`;
        })
        .join("");
    });
  }
  return { active, area, open, stop, commitFocus, indexOf };
}
let maps, demo, count;
const hint = () =>
  demo
    ? "Recorded prompts · Switch pairs with the example menu"
    : "Up to 64 tokens per prompt · Ctrl + Enter to run";
async function start() {
  const tabs = all("header [data-tab]");
  for (const tab of tabs) tab.disabled = true;
  const [info, mapData] = await Promise.all([api("health"), api("map.json")]);
  maps = createMaps(mapData);
  demo = info.mode === "demo";
  count = info.neurons;
  $("#mode").textContent = demo
    ? "Recorded demo"
    : "Live · " + info.device.toUpperCase();
  $("#size").textContent = count.toLocaleString();
  pairs = info.pairs;
  comparison.draft = pairs[0].slice();
  for (const tab of tabs) tab.disabled = false;
  const tab = location.hash.slice(1);
  if (["galaxy", "neighborhood", "book", "catalog"].includes(tab))
    return await go(tab);
  compareView();
  await execute();
}
start().catch(fail);
