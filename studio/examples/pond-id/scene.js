/**
 * story/scene.js — "How a Hole in Your Yard Becomes a Pond"
 * Complete Three.js + HyperFrames port of examples/pond/scene.py.
 */
import { mulberry32 } from "../kit/materials.js";

const R = mulberry32(3);
const BACK = 3.1;
const CY = 0.6;
const LEVELS = [
  [1.0, -0.04],
  [0.95, -0.38],
  [0.72, -0.42],
  [0.6, -1.3],
];
const SURF = -0.1;
const F = [0.0, 0.9, -0.5];

function koiMaterial(W, k = 0) {
  const { THREE } = W;
  const key = `koi_m${k}`;
  if (W.mats._mats.has(key)) return W.mats._mats.get(key);
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const rr = mulberry32(k * 97 + 13);
  ctx.fillStyle = "#ff5500";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#f7f2e6" : k % 3 === 0 ? "#111114" : "#f54605";
    ctx.beginPath();
    ctx.ellipse(rr() * 128, rr() * 128, 18 + rr() * 24, 14 + rr() * 20, rr() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    roughness: 0.25,
    clearcoat: 0.9,
    clearcoatRoughness: 0.06,
    side: THREE.DoubleSide,
  });
  W.mats._mats.set(key, mat);
  return mat;
}

function koi(W, name, length = 0.45, k = 0) {
  const { THREE } = W;
  const rings = 18;
  const seg = 14;
  const Rr = length * 0.13;
  const pos = [];
  const ringVerts = [];

  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const x = -length / 2 + u * length;
    const r =
      Rr *
      Math.max(0.12, Math.sin(Math.PI * Math.pow(0.08 + 0.9 * u, 0.8))) *
      (1 - (0.35 * Math.max(0, u - 0.85)) / 0.15);
    const ring = [];
    for (let j = 0; j < seg; j++) {
      const a = (2 * Math.PI * j) / seg;
      ring.push([x, 0.8 * r * Math.cos(a), r * Math.sin(a)]);
    }
    ringVerts.push(ring);
  }

  const tri = (a, b, c) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);

  for (let i = 0; i < rings; i++) {
    const ra = ringVerts[i];
    const rb = ringVerts[i + 1];
    for (let j = 0; j < seg; j++) {
      const jn = (j + 1) % seg;
      tri(ra[j], ra[jn], rb[jn]);
      tri(ra[j], rb[jn], rb[j]);
    }
  }
  // Forked tail fin
  const tx = -length / 2;
  for (const zs of [1, -1]) {
    tri([tx + 0.02, 0, 0], [tx - 0.24 * length, 0, zs * 0.2 * length], [tx - 0.14 * length, 0, zs * 0.02 * length]);
  }
  // Dorsal fin
  tri([0.05 * length, 0, Rr * 0.9], [-0.12 * length, 0, Rr * 1.5], [-0.2 * length, 0, Rr * 0.85]);
  // Pectoral fins
  for (const side of [-1, 1]) {
    tri(
      [0.18 * length, side * Rr * 0.7, -Rr * 0.4],
      [0.02 * length, side * Rr * 2.0, -Rr * 0.7],
      [0.1 * length, side * Rr * 0.7, -Rr * 0.5]
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  // Planar UVs along X/Z for koi blotches
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    uv[i * 2] = pos[i * 3] / length + 0.5;
    uv[i * 2 + 1] = pos[i * 3 + 2] / (Rr * 2) + 0.5;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));

  const mesh = new THREE.Mesh(geo, koiMaterial(W, k));
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return W._link(mesh);
}

function lilyMat(W) {
  return W.tex_mat("lily_m", "leafy_grass", 0.5, { tint: [0.12, 0.44, 0.06], rough: 0.68 });
}

function lily(W, name, loc, r = 0.32) {
  const { THREE } = W;
  const shape = new THREE.Shape();
  const n = 28;
  shape.moveTo(0.03, 0);
  for (let k = 0; k <= n; k++) {
    const a = 0.32 + ((2 * Math.PI - 0.45) * k) / n;
    shape.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.015, bevelEnabled: false });
  const pad = new THREE.Mesh(geo, lilyMat(W));
  pad.name = name;
  pad.position.set(loc[0], loc[1], loc[2]);
  pad.rotation.z = R() * 6.28;
  pad.castShadow = true;
  pad.receiveShadow = true;
  W._link(pad);
  if (R() < 0.4) {
    const fl = W.sphere(
      `${name}_fl`,
      0.07,
      [loc[0] + 0.05, loc[1], loc[2] + 0.05],
      W.flat(`${name}_flm`, [1.0, 0.75, 0.85], { rough: 0.5 }),
      { seg: 10 }
    );
    return [pad, fl];
  }
  return [pad];
}

export function build(W, T) {
  W.yard();
  const s = (k) => T.s(k);
  const e = (k) => T.e(k);
  const shots = [];

  // ---- open: dig, then fill with a hose
  const OUT = W.blob(0.0, CY, 3.1, 2.6, 0.07);
  const cut = W.pit("pond", OUT, LEVELS, 0.0, 1.7, {
    pile: [-4.0, 1.3],
    pile_size: 1.0,
    clods: 24,
    start: 0.5,
    arc: 1.3,
  });
  const hosePath = [
    [9.2, 7.6, 0.035],
    [6.8, 5.4, 0.035],
    [4.9, 3.1, 0.035],
    [3.5, 2.1, 0.04],
    [2.95, 2.0, 0.28],
    [2.65, 2.0, 0.34],
  ];
  const hose = W.pipe(
    "hose",
    hosePath,
    0.038,
    W.plastic_mat("hose_m", [0.1, 0.48, 0.18], 0.38),
    { t0: 1.5, t1: 2.1, tubularSeg: 64 }
  );
  const nozzle = W.cyl("hose_nozzle", 0.048, 0.14, [2.65, 2.0, 0.34], "copper", { axis: "X", origin: "center" });
  nozzle.rotation.z = 0.25;
  W.appear(nozzle, 2.05, "pop", 0.2);
  W.flow("hose_water", [[2.58, 2.0, 0.33], [2.42, 2.0, 0.08], [2.32, 2.0, -0.5]], 1.9, s("leak") - 0.1, {
    n: 8,
    size: 0.045,
  });
  const [water] = W.pit_liquid("water", OUT, LEVELS, "water", [
    [1.9, -1.4],
    [3.3, SURF],
    [s("leak") + 0.6, SURF],
    [s("leak") + 2.6, -1.4],
  ], { inset: 0.0 });
  shots.push(
    W.view("wide", F, 0.0, 1.9, { push: 0.22, slide: 0.6 }),
    W.view("left", F, 1.9, s("leak"), { push: 0.18, slide: -0.4 })
  );
  W.sfx("pour", 1.9, 0.45, 1.6);

  for (let i = 0; i < 42; i++) {
    const onShelf = i % 3 === 0;
    const x = onShelf ? -2.6 + 5.2 * R() : -1.3 + 2.6 * R();
    const y = onShelf ? 0.15 + 0.9 * R() : 0.2 + 1.4 * R();
    const z = onShelf ? -0.4 : -1.28;
    const cl = W.sphere(`floor_clod${i}`, 0.05 + 0.09 * R(), [x, y, z], "soil", {
      squash: 0.5,
      noise: 0.7,
      seg: 8,
    });
    if (!onShelf) W.hide_until(cl, 1.3);
    W.hide_from(cl, T.word("liner", "pasir") - 0.4);
  }

  // ---- leak: water soaks into the dirt
  const wet = W.overlay(
    "wet",
    [-4.2, 4.2, -2.2, 0.0],
    W.flat("wet_m", [0.08, 0.05, 0.03], { rough: 0.2, alpha: 0.32 }),
    s("leak") + 0.6,
    s("leak") + 2.8,
    { how: "out", cut }
  );
  W.vanish(wet, s("liner") + 0.3, "pop", 0.5);
  W.arrows("seep_down", [[-1.2, -0.25, -1.45], [0.0, -0.25, -1.45], [1.2, -0.25, -1.45]], [0, 0, -1], s("leak") + 0.8, e("leak"), {
    length: 0.8,
    mat: "arrow_blue",
  });
  W.arrows("seep_l", [[-2.4, -0.25, -0.85]], [-1, 0, -0.3], s("leak") + 0.9, e("leak"), {
    length: 0.8,
    mat: "arrow_blue",
  });
  W.arrows("seep_r", [[2.4, -0.25, -0.85]], [1, 0, -0.3], s("leak") + 0.9, e("leak"), {
    length: 0.8,
    mat: "arrow_blue",
  });
  shots.push(
    W.view("section", F, s("leak"), (s("leak") + s("liner")) * 0.5, { push: 0.1 }),
    W.view("right", F, (s("leak") + s("liner")) * 0.5, s("liner"), { push: 0.12, slide: 0.4 })
  );

  // ---- liner: sand bed, rubber sheet, refill
  const sand = W.pit_shell("sand", OUT, LEVELS, 0.07, "sand", { inset: 0.0, top: 0.0 });
  W.appear(sand, T.word("liner", "pasir") - 0.5, "drop", 0.6, 1.2);
  const liner = W.pit_shell("liner", OUT, LEVELS, 0.03, "black_rubber", { inset: 0.07, top: 0.03 });
  W.appear(liner, T.word("liner", "pasir") + 0.4, "drop", 0.6, 1.2);
  const lMid1 = s("liner") + (s("green") - s("liner")) * 0.34;
  const lMid2 = s("liner") + (s("green") - s("liner")) * 0.68;
  shots.push(
    W.view("wide", F, s("liner"), lMid1, { push: 0.12 }),
    W.view("section", F, lMid1, lMid2, { push: 0.08, slide: -0.4 }),
    W.view("right", F, lMid2, s("green"), { push: 0.12 })
  );
  W.vanish(water, s("liner") + 0.1, "pop", 0.05);
  const [, , WSHAPE] = W.pit_liquid(
    "water2",
    OUT,
    LEVELS,
    "water",
    [
      [e("liner") - 1.6, -1.4],
      [e("liner") + 0.2, SURF],
    ],
    { inset: 0.1 }
  );
  W.sfx("pour", e("liner") - 1.7, 0.45, 1.9);
  W.flow("hose_water2", [[2.58, 2.0, 0.33], [2.42, 2.0, 0.08], [2.32, 2.0, -0.4]], e("liner") - 1.8, e("liner") + 0.2, {
    n: 8,
    size: 0.045,
  });
  // Sembunyikan selang taman setelah kolam selesai diisi agar yard bersih untuk air terjun
  W.vanish(hose, s("green") + 0.4, "pop", 0.4);
  W.vanish(nozzle, s("green") + 0.4, "pop", 0.4);

  // ---- green: algae (tetap jaga kolam di dalam frame, hindari POV menoleh ke atap rumah)
  W.key_value(W.M("water"), "ALGAE", [
    [T.word("green", "hijau") - 0.6, 0.0],
    [T.word("green", "hijau") + 0.4, 0.95],
  ]);
  W.swarm("algae_specks", [0.0, 0.9, -0.55], T.word("green", "hijau") - 0.2, T.word("plants", "jernih") + 0.2, {
    n: 36,
    radius: 0.85,
    mat: W.flat("speck_m", [0.18, 0.35, 0.06], { rough: 0.8 }),
    size: 0.015,
  });
  W.inside(OUT, 0.8, 9, 0.8, 11).forEach(([x, y], i) => {
    const sc = W.sphere(`scum_${i}`, 0.35 + 0.22 * R(), [x, y, SURF + 0.006], lilyMat(W), {
      squash: 0.04,
      noise: 0.45,
      seg: 12,
    });
    W.appear(sc, T.word("green", "hijau") + 0.1 * i, "pop", 0.4);
    W.vanish(sc, T.word("plants", "jernih") - 0.2 + 0.03 * i, "pop", 0.4);
  });
  const gMid1 = s("green") + (s("plants") - s("green")) * 0.34;
  const gMid2 = s("green") + (s("plants") - s("green")) * 0.68;
  shots.push(
    W.view("high", F, s("green"), gMid1, { push: 0.1, slide: 0.3 }),
    W.view("section", F, gMid1, gMid2, { push: 0.12 }),
    W.view("left", F, gMid2, s("plants"), { push: 0.1, slide: 0.4 })
  );

  // ---- plants: lilies + shelf plants, water clears
  W.inside(OUT, 0.7, 6, 0.9, 4).forEach(([x, y], k) => {
    for (const o of lily(W, `lily${k}`, [x, y, SURF + 0.008])) {
      W.appear(o, T.word("plants", "teratai") + 0.08 * k, "pop", 0.35);
      W.hide_from(o, T.word("winter", "membeku") + 0.3);
      W.show_from(o, s("end") + 0.9);
    }
  });
  [
    [-2.45, 1.4],
    [2.45, 1.4],
  ].forEach(([x, y], i) => {
    const pl = W.instance("grass_medium_01", [x, y, -0.36], 0.45, 1.5708 + (x > 0 ? 0.6 : -0.6));
    pl.scale.set(0.6, 0.6, 1.8);
    W.appear(pl, T.word("plants", "tanaman") + 0.15 * i, "pop", 0.4);
  });
  W.key_value(W.M("water"), "ALGAE", [
    [T.word("plants", "jernih") - 0.8, 0.95],
    [T.word("plants", "jernih") + 0.3, 0.06],
  ]);
  const pMid1 = s("plants") + (s("mosq") - s("plants")) * 0.34;
  const pMid2 = s("plants") + (s("mosq") - s("plants")) * 0.68;
  shots.push(
    W.view("wide", F, s("plants"), pMid1, { push: 0.15 }),
    W.view("right", F, pMid1, pMid2, { push: 0.12, slide: -0.4 }),
    W.view("section", F, pMid2, s("mosq"), { push: 0.12 })
  );

  // ---- mosquitoes
  W.swarm("mosq", [0.4, 1.4, 0.55], s("mosq") + 0.2, T.word("fish", "terbang") + 0.2, {
    n: 18,
    radius: 0.7,
    size: 0.022,
  });
  W.swarm("larvae", [0.0, 0.6, SURF - 0.12], s("mosq") + 0.6, T.word("fish", "jentik") + 0.2, {
    n: 14,
    radius: 0.9,
    size: 0.018,
  });
  shots.push(W.view("close", [0.3, 1.2, 0.0], s("mosq"), s("fish"), { push: 0.18 }));

  // ---- fish
  const tIn = T.word("fish", "ikan");
  const lanes = [
    [-1.15, 0.5],
    [0.0, 0.45],
    [1.15, 0.5],
    [-0.6, 1.35],
    [0.6, 1.35],
    [-1.0, 1.95],
    [1.0, 1.95],
  ];
  const win = (t, a, b, r = 0.6) => Math.max(0, Math.min(1, (t - a) / r, (b - t) / r));
  for (let i = 0; i < 7; i++) {
    const f = koi(W, `koi${i}`, 0.4 + 0.12 * R(), i);
    const [cx, cy] = lanes[i];
    const rr = 0.22;
    const z0 = -0.55 - 0.09 * i;
    const sp = 0.06 + 0.02 * R();
    const ph = R();
    W.hide_until(f, tIn + 0.1 * i);
    W.follow(
      f,
      tIn + 0.1 * i,
      T.end,
      (u) => {
        const t = tIn + 0.1 * i + u * (T.end - tIn - 0.1 * i);
        const ang = 2 * Math.PI * (ph + sp * (t - tIn) * 2.0);
        if (t < tIn + 0.1 * i + 0.8) {
          const q = (t - tIn - 0.1 * i) / 0.8;
          return [cx + rr, cy, 0.9 - (0.9 - z0) * Math.min(1, q)];
        }
        const wa = win(t, s("air") + 0.1, e("air") + 0.3);
        const wd = win(t, s("four"), s("end") + 0.5);
        const z = z0 * (1 - wa - wd) + (SURF - 0.14) * wa + (-1.12 + 0.025 * i) * wd;
        return [cx + rr * Math.cos(ang), cy + 0.6 * rr * Math.sin(ang), z + 0.04 * Math.sin(ang * 3)];
      },
      { face: "xy" }
    );
  }
  W.bubbles("splash", [0.0, 1.0, SURF], tIn, tIn + 1.0, { n: 10, rise: 0.5 });
  W.sfx("splash", tIn + 0.55, 0.6);
  const fMid = (s("fish") + s("air")) * 0.5;
  shots.push(
    W.view("right", F, s("fish"), fMid, { push: 0.12 }),
    W.view("close", [0.0, 0.9, -0.6], fMid, s("air"), { push: 0.15, slide: -0.4 })
  );

  // ---- air
  shots.push(W.view("left", [0.0, 1.5, -0.2], s("air"), s("falls"), { push: 0.15 }));

  // ---- falls: pump dengan collar, pipa terpasang rapi di tanah/batu, & air terjun bertingkat
  const tP = T.word("falls", "pompa");
  const pump = W.cyl("pump", 0.24, 0.34, [1.0, 0.45, -1.2], "green_plastic");
  const pumpCollar = W.cyl("pump_collar", 0.095, 0.1, [1.0, 0.25, -0.95], "pvc", { axis: "Y" });
  W.appear(pump, tP - 0.2, "drop", 0.6, 2.0);
  W.appear(pumpCollar, tP, "pop", 0.3);
  const route = [
    [1.0, 0.45, -0.95],
    [1.0, 0.02, -0.95],
    [3.55, 0.02, -0.95],
    [3.55, 0.02, -0.04],
    [3.55, 2.6, -0.04],
    [2.1, 3.8, -0.04],
    [1.15, 4.15, 0.38],
    [0.92, 3.65, 0.46],
  ];
  W.pipe("pump_pipe", route, 0.06, "black_rubber", { t0: tP + 0.1, t1: tP + 1.2, tubularSeg: 72 });
  // Collar sambungan pipa menembus tanah
  const groundCollar = W.cyl("pipe_collar_g", 0.095, 0.08, [3.55, 0.02, -0.02], "pvc");
  W.appear(groundCollar, tP + 0.5, "pop", 0.3);

  const rk = W.instance("rock_moss_set_01", [0.92, 4.35, -0.06], 0.36, 0.15);
  const tW = T.word("falls", "terjun");
  W.appear(rk, tW - 0.7, "drop", 0.6, 2.5);
  // Batu spillway kiri-kanan & bibir atas tempat air keluar
  const lipRock = W.box("spillway_lip", [0.68, 0.42, 0.12], [0.92, 3.45, 0.3], "rock");
  const sideL = W.box("spillway_l", [0.24, 0.55, 0.32], [0.55, 3.45, 0.18], "rock");
  const sideR = W.box("spillway_r", [0.24, 0.55, 0.32], [1.29, 3.45, 0.18], "rock");
  W.appear(lipRock, tW - 0.4, "pop", 0.35);
  W.appear(sideL, tW - 0.4, "pop", 0.35);
  W.appear(sideR, tW - 0.4, "pop", 0.35);

  // Air terjun miring berlapis + aliran tetesan + buih putih di bibir jatuh
  const sheet = W.box("fall_sheet", [0.46, 0.04, 0.56], [0.92, 3.16, SURF - 0.02], "falls", { origin: "bottom" });
  sheet.rotation.x = -22 * (Math.PI / 180);
  W.appear(sheet, tW, "grow_z", 0.45);
  const foamTop = W.cyl("fall_foam_top", 0.22, 0.04, [0.92, 3.26, 0.39], "foam", { verts: 24 });
  W.appear(foamTop, tW + 0.1, "pop", 0.3);
  const foam = W.cyl("fall_foam", 0.4, 0.045, [0.92, 2.94, SURF + 0.02], "foam", { verts: 28 });
  W.appear(foam, tW + 0.2, "pop", 0.4);
  W.flow(
    "fall_drops",
    [
      [0.92, 3.55, 0.46],
      [0.92, 3.25, 0.36],
      [0.92, 3.05, 0.1],
      [0.92, 2.95, SURF - 0.02],
    ],
    tW,
    T.word("winter", "membeku"),
    { n: 10, size: 0.036, mat: "foam", speed: 1.5 }
  );
  W.sfx("splash", tW + 0.2, 0.45);
  W.sfx("pour", tW + 0.3, 0.12, T.word("winter", "membeku") - tW);
  [sheet, foamTop, foam].forEach((o) => {
    W.hide_from(o, T.word("winter", "membeku") + 0.4);
    W.show_from(o, s("end") + 1.0);
  });
  W.bubbles("fall_bubbles", [0.92, 2.85, SURF - 0.45], T.word("falls", "percikan"), T.word("winter", "membeku"), {
    n: 14,
    rise: 0.45,
    spread: 0.8,
  });
  W.flow("pump_flow", route, tP + 1.2, e("filter") + 0.2, { n: 12, size: 0.04 });
  const fa1 = s("falls") + (s("poop") - s("falls")) * 0.34;
  const fa2 = s("falls") + (s("poop") - s("falls")) * 0.68;
  shots.push(
    W.view("section", [1.6, 0.6, -0.6], s("falls"), fa1, { push: 0.12 }),
    W.view("left", [1.0, 3.1, 0.0], fa1, fa2, { push: 0.12 }),
    W.view("right", [0.9, 2.8, 0.0], fa2, s("poop"), { push: 0.12 })
  );

  // ---- poop
  for (let i = 0; i < 16; i++) {
    const p0 = [-1.0 + 2.0 * R(), 0.35 + 1.3 * R(), -0.45 - 0.3 * R()];
    const sp = W.sphere(`poop_${i}`, 0.025, p0, W.flat(`pp${i}`, [0.22, 0.14, 0.05], { rough: 0.8 }), {
      seg: 8,
    });
    const st = T.word("poop", "kotoran") - 0.2 + 0.08 * i;
    W.hide_until(sp, st);
    W.hide_from(sp, T.word("filter", "bakteri"));
    W.move(sp, st, st + 2.5, { loc: [p0[0] + 0.1, p0[1], p0[2] - 0.7], kind: "out" });
  }
  W.key_value(W.M("water"), "ALGAE", [
    [T.word("poop", "amonia") - 0.5, 0.06],
    [T.word("poop", "amonia") + 0.5, 0.45],
    [T.word("filter", "nutrisi") - 0.4, 0.45],
    [T.word("filter", "nutrisi") + 0.6, 0.04],
  ]);
  const poMid = (s("poop") + s("filter")) * 0.5;
  shots.push(
    W.view("close", [0.0, 1.0, -0.6], s("poop"), poMid, { push: 0.12 }),
    W.view("section", F, poMid, s("filter"), { push: 0.1, slide: 0.4 })
  );

  // ---- biofilter
  const tB = T.word("filter", "kotak");
  const fx = 5.3;
  W.hole("filter_hole", ["box", [1.6, 1.4, 1.05]], [fx, -0.05, 0.0], tB - 1.0, tB - 0.35, {
    pile: [8.2, 3.2],
    pile_size: 0.5,
    clods: 5,
  });
  const walls = [
    W.box("fb_back", [1.5, 0.05, 1.0], [fx, 1.25, -0.95], "green_plastic"),
    W.box("fb_bot", [1.5, 1.3, 0.05], [fx, 0.62, -0.95], "green_plastic"),
    W.box("fb_l", [0.05, 1.3, 1.0], [fx - 0.73, 0.62, -0.95], "green_plastic"),
    W.box("fb_r", [0.05, 1.3, 1.0], [fx + 0.73, 0.62, -0.95], "green_plastic"),
    W.box("fb_lid", [1.55, 1.35, 0.05], [fx, 0.62, 0.05], "green_plastic"),
  ];
  for (const wl of walls) W.appear(wl, tB - 0.3, "drop", 0.6, 2.5);
  const grav = W.box("filter_gravel", [1.38, 1.18, 0.14], [fx, 0.62, -0.9], "gravel");
  W.appear(grav, tB - 0.05, "pop", 0.35);
  [-0.74, -0.52, -0.3].forEach((z, j) => {
    const sg = W.box(
      `sponge${j}`,
      [1.32, 1.12, 0.2],
      [fx, 0.62, z],
      W.foam_mat(`sponge_m${j}`, j % 2 === 0 ? [0.1, 0.28, 0.75] : [0.12, 0.12, 0.12])
    );
    W.appear(sg, tB + 0.15 * j, "pop", 0.35);
  });
  W.swarm("bacteria", [fx, -0.05, -0.52], T.word("filter", "bakteri") - 0.2, e("filter") + 0.3, {
    n: 30,
    radius: 0.45,
    mat: W.flat("bact", [0.35, 0.95, 0.25], { emit: 1.2 }),
    size: 0.016,
  });
  W.pipe("to_filter", [[3.55, 0.02, -0.6], [fx - 0.75, 0.02, -0.6]], 0.058, "black_rubber", {
    t0: tB + 0.2,
    t1: tB + 0.7,
  });
  const fColIn = W.cyl("filter_collar_in", 0.088, 0.08, [fx - 0.75, 0.02, -0.6], "pvc", { axis: "X", origin: "center" });
  W.appear(fColIn, tB + 0.6, "pop", 0.25);
  W.pipe(
    "from_filter",
    [
      [fx, 0.02, -0.05],
      [fx, 0.02, -0.03],
      [fx, 2.0, -0.03],
      [3.55, 2.6, -0.03],
    ],
    0.058,
    "black_rubber",
    { t0: tB + 0.5, t1: tB + 1.1 }
  );
  W.flow(
    "filter_flow",
    [
      [3.55, 0.02, -0.6],
      [fx - 0.7, 0.02, -0.6],
      [fx, 0.02, -0.6],
      [fx, 0.02, -0.03],
      [fx, 2.0, -0.03],
    ],
    tB + 1.1,
    e("filter") + 0.2,
    { n: 8, size: 0.04 }
  );
  const fi1 = s("filter") + (s("winter") - s("filter")) * 0.34;
  const fi2 = s("filter") + (s("winter") - s("filter")) * 0.68;
  shots.push(
    W.view("section", [4.4, 0.6, -0.5], s("filter"), fi1, { push: 0.12 }),
    W.view("close", [fx, 0.4, -0.5], fi1, fi2, { push: 0.15, slide: -0.3 }),
    W.view("right", [3.0, 1.2, -0.3], fi2, s("winter"), { push: 0.12 })
  );

  // ---- winter: snow, dim sky, ice
  const tw0 = s("winter") + 0.3;
  const tw1 = s("winter") + 1.8;
  W.key_value(W.M("grass"), "SNOW", [
    [tw0, 0.0],
    [tw1, 0.92],
    [s("end") + 0.2, 0.92],
    [s("end") + 1.4, 0.0],
  ]);
  W.key_value(null, "SKY", [
    [tw0, 1.0],
    [tw1, 0.75],
    [s("end") + 0.2, 0.75],
    [s("end") + 1.4, 1.0],
  ]);
  W.key_value(null, "SUN", [
    [tw0, 3.2],
    [tw1, 2.1],
    [s("end") + 0.2, 2.1],
    [s("end") + 1.4, 3.2],
  ]);
  const ice = W.pit_cap("ice", OUT, SURF + 0.02, 0.08, "ice", -0.1);
  W.level(ice, [
    [T.word("winter", "membeku") - 0.2, 0.0],
    [T.word("winter", "membeku") + 0.9, 1.0],
  ]);
  W.vanish(ice, s("end") + 0.4, "pop", 0.5);
  const wMid = (s("winter") + s("four")) * 0.5;
  shots.push(
    W.view("wide", F, s("winter"), wMid, { push: 0.08 }),
    W.view("left", F, wMid, s("four"), { push: 0.12 })
  );

  // ---- four degrees
  const cold = W.overlay(
    "cold_layer",
    [-3.0, 3.0, -0.42, SURF - 0.1],
    W.flat("cold_m", [0.75, 0.92, 1.0], { alpha: 0.4, emit: 0.15 }),
    T.word("four", "terdingin") - 0.2,
    T.word("four", "terdingin") + 0.6,
    { how: "down" }
  );
  const deep = W.overlay(
    "deep_layer",
    [-2.1, 2.1, -1.3, -0.42],
    W.flat("deep_m", [0.05, 0.25, 0.8], { alpha: 0.24 }),
    T.word("four", "dasar") - 0.2,
    T.word("four", "dasar") + 0.6,
    { how: "up" }
  );
  W.clip_to(cold, WSHAPE);
  W.clip_to(deep, WSHAPE);
  W.arrows("cold_up", [[-1.2, -0.3, -0.95], [1.2, -0.3, -0.95], [0.0, -0.3, -1.05]], [0, 0, 1], T.word("four", "mengapung") - 0.3, T.word("four", "membeku") + 0.4, {
    length: 0.55,
    mat: "arrow_blue",
  });
  W.vanish(cold, s("end") + 0.3, "pop", 0.4);
  W.vanish(deep, s("end") + 0.3, "pop", 0.4);
  const fo1 = s("four") + (s("deep") - s("four")) * 0.25;
  const fo2 = s("four") + (s("deep") - s("four")) * 0.5;
  const fo3 = s("four") + (s("deep") - s("four")) * 0.75;
  shots.push(
    W.view("right", F, s("four"), fo1, { push: 0.1 }),
    W.view("close", [0.0, 1.0, -0.9], fo1, fo2, { push: 0.12 }),
    W.view("left", F, fo2, fo3, { push: 0.1 }),
    W.view("section", F, fo3, s("deep"), { push: 0.15, slide: 0.4 }),
    W.view("close", [0.0, 1.0, -1.0], s("deep"), s("gas"), { push: 0.2 })
  );

  // ---- gas + de-icer
  W.bubbles("gas", [-0.6, 0.8, -1.2], s("gas") + 0.2, s("end"), {
    n: 16,
    rise: 1.0,
    mat: W.flat("gas_m", [0.55, 0.42, 0.2], { alpha: 0.8 }),
    spread: 1.4,
  });
  const tH = T.word("gas", "pemanas");
  const heater = W.sphere("deicer", 0.25, [-1.0, 1.2, SURF + 0.12], "white", { squash: 0.5, seg: 20 });
  W.appear(heater, tH - 0.2, "drop", 0.6, 1.5);
  W.sfx("bubble", T.word("gas", "terbuka"), 0.5);
  const holeRing = W.cyl("ice_hole", 0.45, 0.025, [-1.0, 1.2, SURF + 0.01], "water", { verts: 32 });
  W.appear(holeRing, tH + 0.4, "pop", 0.5);
  W.vanish(heater, s("end") + 0.4, "pop", 0.4);
  W.vanish(holeRing, s("end") + 0.4, "pop", 0.4);
  W.bubbles("gas_out", [-1.0, 1.2, SURF + 0.1], T.word("gas", "terbuka"), s("end"), {
    n: 8,
    rise: 1.2,
    mat: W.flat("gas_m2", [0.6, 0.5, 0.3], { alpha: 0.6 }),
    spread: 0.3,
  });
  const ga1 = s("gas") + (s("end") - s("gas")) * 0.34;
  const ga2 = s("gas") + (s("end") - s("gas")) * 0.68;
  shots.push(
    W.view("section", [-0.6, 1.0, -0.6], s("gas"), ga1, { push: 0.12 }),
    W.view("high", [-1.0, 1.4, 0.0], ga1, ga2, { push: 0.15 }),
    W.view("left", F, ga2, s("end"), { push: 0.12 })
  );

  // ---- end: spring again, edge stones
  const tSt = T.word("end", "batu");
  W.outline_points(OUT, 0.12, 2).forEach(([x, y], k) => {
    const st = W.instance("rock_09", [x, y, -0.03], 4.0 + 1.6 * R(), R() * 6, `edge_${k}`);
    W.appear(st, tSt - 0.2 + 0.02 * k, "pop", 0.3);
  });
  W.sfx("chime", T.word("end", "selamat"), 0.35);
  const tC = T.word("end", "selamat") - 0.1;
  shots.push(
    W.view("right", F, s("end"), tC, { push: 0.14 }),
    {
      t0: tC,
      t1: T.end,
      a: [[0.4, -15.5, 5.4], [0.3, 4.5, 0.4]],
      b: [[0.3, -9.5, 2.8], [0.2, 3.0, -0.2]],
      lens: 34,
    }
  );
  return shots;
}
