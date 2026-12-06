/**
 * extract_sfx.mjs — Executes story/scene.js against a lightweight headless mock World
 * to extract SFX cues into story/sfx.json and synchronize data-duration in index.html.
 * Usage: node kit/extract_sfx.mjs [storyDir]
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Timing } from "./timing.js";

const storyDir = path.resolve(process.argv[2] || "story");
const timing = new Timing(JSON.parse(fs.readFileSync(path.join(storyDir, "timing.json"), "utf8")));

const dummyObj = () => ({
  position: { x: 0, y: 0, z: 0, set() {} },
  rotation: { x: 0, y: 0, z: 0, set() {} },
  scale: { x: 1, y: 1, z: 1, set() {} },
  userData: {},
});

const dummyMat = () => ({ clone: () => dummyMat() });
const dummyMesh = () => ({
  ...dummyObj(),
  castShadow: false,
  receiveShadow: false,
});
const mockTHREE = {
  Shape: class { moveTo() {} lineTo() {} closePath() {} },
  ExtrudeGeometry: class {},
  BufferGeometry: class { setAttribute() {} computeVertexNormals() {} },
  Float32BufferAttribute: class {},
  BufferAttribute: class {},
  CanvasTexture: class {},
  MeshPhysicalMaterial: class {},
  PointLight: class { constructor() { return dummyMesh(); } },
  Mesh: class { constructor() { return dummyMesh(); } },
  SRGBColorSpace: "srgb",
  DoubleSide: 2,
};
if (typeof globalThis.document === "undefined") {
  globalThis.document = {
    createElement: () => ({
      width: 128,
      height: 128,
      getContext: () => ({
        fillStyle: "",
        fillRect() {},
        beginPath() {},
        ellipse() {},
        fill() {},
      }),
    }),
  };
}

const SFX = [];
const mockW = {
  THREE: mockTHREE,
  SFX,
  mats: { _mats: new Map() },
  _link: (o) => o,
  M: (k) => k,
  flat: (k) => k,
  tex_mat: (k) => k,
  plastic_mat: (k) => k,
  foam_mat: (k) => k,
  sfx(kind, t, vol = 0.7, dur = null) {
    const c = { type: kind, at: Math.round(t * 1000) / 1000, vol };
    if (dur !== null && dur !== undefined) c.dur = dur;
    SFX.push(c);
  },
  yard: dummyObj,
  box: dummyObj,
  cyl: dummyObj,
  sphere: dummyObj,
  prism: dummyObj,
  pipe: dummyObj,
  arrow_mesh: dummyObj,
  instance: dummyObj,
  hole(name, shape, loc, t0, t1) {
    if (t0 !== null && t1 !== null) mockW.dig(dummyObj(), t0, t1);
    return dummyObj();
  },
  blob: () => [[0, 0], [1, 0], [1, 1], [0, 1]],
  pit(name, outline, levels, t0, t1) {
    if (t0 !== null && t1 !== null) mockW.dig(dummyObj(), t0, t1);
    return dummyObj();
  },
  pit_shell(name, outline, levels, thick, mat, opts = {}) {
    if (opts.t !== null && opts.t !== undefined) mockW.appear(dummyObj(), opts.t, opts.how || "drop");
    return dummyObj();
  },
  pit_liquid: () => [dummyObj(), {}, dummyObj()],
  pit_cap: dummyObj,
  inside: (_, __, n = 6) => Array.from({ length: n }, (_, i) => [i * 0.3, 0.5]),
  outline_points: (o) => o,
  clip_to: dummyObj,
  gravel: dummyObj,
  lining(name, p, y1, th, m, opts = {}) {
    if (opts.t !== null && opts.t !== undefined) mockW.appear(dummyObj(), opts.t, opts.how || "drop");
    return dummyObj();
  },
  liquid: () => [dummyObj(), {}],
  inset: (p) => p,
  chunks: () => [],
  hide_until() {},
  hide_from() {},
  show_from() {},
  appear(ob, t, how = "pop", dur = 0.5) {
    if (how === "drop") mockW.sfx("thud", t + dur * 0.7, 0.5);
  },
  vanish() {},
  move() {},
  follow() {},
  level() {},
  key_value() {},
  dig(c, t0, t1) {
    for (let k = 0; k <= Math.floor((t1 - t0) / 0.35); k++) {
      mockW.sfx("dig", t0 + 0.35 * k, 0.55);
    }
    return dummyObj();
  },
  arrows: () => [],
  flow: () => [],
  overlay: dummyObj,
  swarm() {},
  bubbles() {},
  rain() {},
  view: (k, F, t0, t1) => ({ t0, t1 }),
  cuts: (t0, t1) => [{ t0, t1 }],
  camera() {},
};

const { build } = await import(pathToFileURL(path.join(storyDir, "scene.js")).href);
build(mockW, timing);
SFX.sort((a, b) => a.at - b.at);
fs.writeFileSync(path.join(storyDir, "sfx.json"), JSON.stringify(SFX, null, 1));
console.log(`wrote ${SFX.length} SFX cues -> ${path.join(storyDir, "sfx.json")}`);

// Sync index.html duration
const indexPath = path.resolve(path.dirname(storyDir), "index.html");
if (fs.existsSync(indexPath)) {
  let html = fs.readFileSync(indexPath, "utf8");
  const durStr = timing.end.toFixed(2);
  html = html.replace(/data-duration="[0-9.]+"/g, `data-duration="${durStr}"`);
  fs.writeFileSync(indexPath, html);
  console.log(`synced index.html data-duration="${durStr}"`);
}
