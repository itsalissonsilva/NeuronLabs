/** Each window owns its comparison. Map selection never changes the pinned ID. */
export class Comparison {
  run = null;
  draft = [];
  rows = [];
  target = null;
  pos = [];
  layer = -1;
  metric = "relative";
  record = null;
  scroll = 0;
  effects = new Map();
  savedEffect = null;
  pending = null;

  get dirty() {
    return (
      !!this.run && this.draft.some((text, i) => text !== this.run.texts[i])
    );
  }

  accept({ run, rows }) {
    this.run = run;
    this.pos = [...run.positions];
    this.rows = rows;
    this.record = this.savedEffect = this.pending = null;
    this.layer = -1;
    this.metric = "relative";
    this.effects.clear();
  }

  // Merge rapid edits with the last request, but keep the visible result
  // and its evidence together until the server confirms the new selection.
  request(changes) {
    const { pos, layer, metric, target } = this.pending || this;
    this.pending = {
      uid: this.run.uid,
      pos: [...pos],
      layer,
      metric,
      target,
      ...changes,
    };
    return this.pending;
  }

  commit(query, rows) {
    if (this.pending !== query || this.run.uid !== query.uid) return false;
    const { pos, layer, metric, target } = query;
    Object.assign(this, { pos, layer, metric, target, rows, pending: null });
    return true;
  }

  effectKey(id) {
    return [this.run.uid, id, ...this.pos].join(":");
  }

  pinReason(row) {
    if (row.id !== this.target) return "";
    if (this.layer >= 0 && !row.id.startsWith("L" + this.layer + "."))
      return "Outside layer " + this.layer;
    return this.rows.length > 24 ? "Outside top 24" : "";
  }
}
