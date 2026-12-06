/**
 * timing.js — Timing helper matching kit/build.py's Timing class.
 * Maps story/timing.json so scene.js can key animations to line IDs and spoken words.
 */
export class Timing {
  constructor(data) {
    this.lines = data.lines || [];
    this.voice_end = Number(data.voice_end || 60);
    this.end = Math.round((this.voice_end + 1.0) * 100) / 100;
    this._byId = new Map();
    for (const l of this.lines) {
      if (l.id) this._byId.set(l.id, l);
    }
  }

  line(i) {
    return this.lines[i];
  }

  get(key) {
    if (typeof key === "number") return this.lines[key];
    const hit = this._byId.get(key);
    if (!hit) throw new Error(`no line with id '${key}' in timing.json`);
    return hit;
  }

  s(key) {
    return this.get(key).start;
  }

  e(key) {
    return this.get(key).end;
  }

  word(key, w, nth = 0) {
    const l = this.get(key);
    const target = w.toLowerCase();
    const hits = (l.words || []).filter(
      (x) => x.w.toLowerCase().replace(/^[.,!?;:'"]+|[.,!?;:'"]+$/g, "") === target
    );
    if (hits.length <= nth) {
      throw new Error(`word '${w}' (#${nth}) not in line '${key}': ${l.text}`);
    }
    return hits[nth].s;
  }
}
