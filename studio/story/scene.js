/**
 * story/scene.js — "Bagaimana Lubang di Halaman Rumah Menjadi Bunker Anti-Banjir"
 * Adegan 3D Three.js + HyperFrames (Z-up, cut face y = 0).
 */
import { mulberry32 } from "../kit/materials.js";

const R = mulberry32(9);
const F = [0.0, 1.4, -1.2];

export function build(W, T) {
  W.yard({ style: "modern_id" });
  const s = (k) => T.s(k);
  const e = (k) => T.e(k);
  const shots = [];

  // ---- open: gali lubang besar + taruh kasur naif
  const digEnd = Math.min(2.1, s("collapse") - 0.15);
  const cut = W.hole("bunker_hole", ["box", [6.1, 3.8, 2.85]], [0.0, 0.0, 0.0], 0.0, digEnd, {
    pile: [-4.7, 1.9],
    pile_size: 1.15,
    clods: 24,
    start: 0.48,
    arc: 1.35,
  });

  // Gumpalan tanah lepas di dasar galian sebelum beton masuk
  for (let i = 0; i < 28; i++) {
    const cl = W.sphere(
      `floor_dirt_${i}`,
      0.06 + 0.09 * R(),
      [-2.5 + 5.0 * R(), 0.2 + 2.6 * R(), -2.82],
      "soil",
      { squash: 0.45, noise: 0.65, seg: 8 }
    );
    W.hide_until(cl, 1.1);
    W.hide_from(cl, s("concrete") - 0.05);
  }

  const tBed = T.word("open", "kasur");
  const mattress = W.box("naive_mattress", [1.9, 1.2, 0.24], [-0.5, 1.6, -2.84], "fabric");
  const pillow = W.box("naive_pillow", [0.45, 0.75, 0.12], [-1.15, 1.6, -2.6], "white");
  W.appear(mattress, tBed - 0.1, "drop", 0.55, 2.8);
  W.appear(pillow, tBed + 0.1, "drop", 0.45, 2.8);
  W.hide_from(mattress, T.word("collapse", "menimbun") + 0.3);
  W.hide_from(pillow, T.word("collapse", "menimbun") + 0.3);

  const oMid = s("open") + (s("collapse") - s("open")) * 0.52;
  shots.push(
    W.view("wide", F, 0.0, oMid, { push: 0.2, slide: 0.5 }),
    W.view("left", F, oMid, s("collapse"), { push: 0.16, slide: -0.4 })
  );

  // ---- collapse: hujan + dinding tanah ambrol
  W.rain(s("collapse") - 0.1, s("waterproof") + 0.4, {
    area: [[-10, 10], [0.35, 14]],
    n: 170,
  });
  const tAmbrol = T.word("collapse", "ambrol");
  const cL = W.chunks("cave_l", [[-3.0, -2.1], [0.2, 2.8], [-1.4, -0.1]], tAmbrol - 0.2, {
    n: 14,
    fall: 1.45,
    dur: 0.85,
  });
  const cR = W.chunks("cave_r", [[2.1, 3.0], [0.2, 2.8], [-1.4, -0.1]], tAmbrol - 0.1, {
    n: 14,
    fall: 1.45,
    dur: 0.85,
  });
  for (const c of [...cL, ...cR]) W.hide_from(c, s("concrete") - 0.05);

  const cMid = (s("collapse") + s("concrete")) * 0.5;
  shots.push(
    W.view("section", F, s("collapse"), cMid, { push: 0.12 }),
    W.view("right", F, cMid, s("concrete"), { push: 0.14, slide: 0.35 })
  );

  // ---- concrete: struktur penahan beton bertulang (cut face y = 0 terbuka)
  const bunkerParts = [];
  const concFloor = W.box("conc_floor", [5.6, 3.4, 0.22], [0, 1.72, -2.84], "concrete");
  const concL = W.box("conc_l", [0.22, 3.4, 2.55], [-2.69, 1.72, -2.62], "concrete");
  const concR = W.box("conc_r", [0.22, 3.4, 2.55], [2.69, 1.72, -2.62], "concrete");
  const concBack = W.box("conc_back", [5.16, 0.22, 2.55], [0, 3.31, -2.62], "concrete");
  const concRoofL = W.box("conc_roof_l", [4.1, 3.4, 0.22], [-0.75, 1.72, -0.22], "concrete");
  const concRoofR = W.box("conc_roof_r", [0.24, 3.4, 0.22], [2.68, 1.72, -0.22], "concrete");
  bunkerParts.push(concFloor, concL, concR, concBack, concRoofL, concRoofR);

  const tConc = T.word("concrete", "lantai");
  W.appear(concFloor, tConc - 0.2, "drop", 0.5, 2.0);
  W.appear(concL, tConc + 0.25, "drop", 0.5, 2.2);
  W.appear(concR, tConc + 0.35, "drop", 0.5, 2.2);
  W.appear(concBack, tConc + 0.45, "drop", 0.5, 2.2);
  W.appear(concRoofL, tConc + 0.75, "drop", 0.5, 2.0);
  W.appear(concRoofR, tConc + 0.8, "drop", 0.5, 2.0);

  const co1 = s("concrete") + (s("leak") - s("concrete")) * 0.45;
  shots.push(
    W.view("wide", F, s("concrete"), co1, { push: 0.12 }),
    W.view("section", F, co1, s("leak"), { push: 0.14, slide: -0.35 })
  );

  // ---- leak: air tanah merembes menembus beton & banjir di dalam
  const wetPatch = W.overlay(
    "wet_soil",
    [-4.6, 4.6, -2.95, 0.0],
    W.flat("wet_m", [0.06, 0.05, 0.04], { rough: 0.2, alpha: 0.36 }),
    s("leak"),
    s("leak") + 1.2,
    { how: "down", cut }
  );
  W.vanish(wetPatch, T.word("waterproof", "membran") + 0.4, "pop", 0.5);

  W.arrows("seep_l", [[-2.42, -0.1, -1.15], [-2.42, -0.1, -1.85]], [1, 0, -0.25], T.word("leak", "merembes") - 0.1, s("waterproof") + 0.2, {
    length: 0.7,
    mat: "arrow_blue",
  });
  W.arrows("seep_r", [[2.42, -0.1, -1.15], [2.42, -0.1, -1.85]], [-1, 0, -0.25], T.word("leak", "merembes") - 0.1, s("waterproof") + 0.2, {
    length: 0.7,
    mat: "arrow_blue",
  });

  const floodProf = [
    [-2.57, -2.62],
    [2.57, -2.62],
    [2.57, -1.5],
    [-2.57, -1.5],
  ];
  W.liquid("flood_water", floodProf, 3.18, "water", [
    [T.word("leak", "banjir") - 0.5, -2.65],
    [s("waterproof") - 0.1, -1.92],
    [s("sump") + 0.5, -1.92],
    [e("sump") - 0.3, -2.65],
  ]);

  const lkMid = (s("leak") + s("waterproof")) * 0.5;
  shots.push(
    W.view("close", [-1.6, 1.0, -1.5], s("leak"), lkMid, { push: 0.14 }),
    W.view("section", F, lkMid, s("waterproof"), { push: 0.12, slide: 0.3 })
  );

  // ---- waterproof: membran aspal hitam + papan drainase berlekuk
  const tTar = T.word("waterproof", "membran");
  const tarL = W.box("tar_l", [0.05, 3.42, 2.75], [-2.83, 1.72, -2.84], "tar");
  const tarR = W.box("tar_r", [0.05, 3.42, 2.75], [2.83, 1.72, -2.84], "tar");
  const tarBot = W.box("tar_bot", [5.7, 3.42, 0.05], [0, 1.72, -2.88], "tar");
  W.appear(tarL, tTar - 0.2, "rise", 0.5, 1.5);
  W.appear(tarR, tTar - 0.1, "rise", 0.5, 1.5);
  W.appear(tarBot, tTar, "pop", 0.4);

  const tBoard = T.word("waterproof", "papan");
  const boardL = W.box("drain_board_l", [0.06, 3.44, 2.75], [-2.89, 1.72, -2.84], "blue_plastic");
  const boardR = W.box("drain_board_r", [0.06, 3.44, 2.75], [2.89, 1.72, -2.84], "blue_plastic");
  W.appear(boardL, tBoard - 0.15, "drop", 0.5, 2.2);
  W.appear(boardR, tBoard - 0.05, "drop", 0.5, 2.2);
  bunkerParts.push(tarL, tarR, tarBot, boardL, boardR);

  const wp1 = s("waterproof") + (s("buoyancy") - s("waterproof")) * 0.35;
  const wp2 = s("waterproof") + (s("buoyancy") - s("waterproof")) * 0.7;
  shots.push(
    W.view("left", [-2.4, 1.2, -1.4], s("waterproof"), wp1, { push: 0.14 }),
    W.view("right", [2.4, 1.2, -1.4], wp1, wp2, { push: 0.14 }),
    W.view("section", F, wp2, s("buoyancy"), { push: 0.12 })
  );

  // ---- buoyancy: air tanah di bawah lantai mendorong bunker ke atas (efek perahu)
  const gw = W.overlay(
    "groundwater_below",
    [-4.8, 4.8, -3.7, -2.75],
    "groundwater",
    s("buoyancy") - 0.1,
    s("buoyancy") + 1.0,
    { how: "up" }
  );
  W.vanish(gw, e("sump") - 0.2, "pop", 0.5);

  W.arrows("uplift_arrows", [[-1.8, -0.15, -3.4], [0, -0.15, -3.4], [1.8, -0.15, -3.4]], [0, 0, 1], T.word("buoyancy", "mendorong") - 0.2, s("sump") + 0.7, {
    length: 0.75,
    mat: "arrow_blue",
    width: 0.34,
  });

  // Gerakkan seluruh struktur sedikit terangkat lalu mantap kembali saat sump pump bekerja
  const tLift = T.word("buoyancy", "mengapung") - 0.5;
  const tSettle = s("sump") + 1.4;
  for (const part of bunkerParts) {
    const bz = part.position.z;
    const bx = part.position.x;
    const by = part.position.y;
    W.move(part, tLift, tLift + 0.7, { loc: [bx, by, bz + 0.14], kind: "inout" });
    W.move(part, tSettle, tSettle + 0.8, { loc: [bx, by, bz], kind: "out" });
  }

  const buMid = (s("buoyancy") + s("sump")) * 0.5;
  shots.push(
    W.view("low", [0.0, 1.0, -2.3], s("buoyancy"), buMid, { push: 0.12 }),
    W.view("section", [0.0, 1.2, -1.7], buMid, s("sump"), { push: 0.14, slide: -0.3 })
  );

  // ---- sump: French drain kerikil + pipa berlubang + sumur pompa + pipa buang ke permukaan
  const tGrav = T.word("sump", "kerikil");
  W.gravel("fd_gravel_l", [[-3.45, -2.93], [0.02, 3.3], [-2.88, -2.25]], { t: tGrav - 0.2, size: 0.05 });
  W.gravel("fd_gravel_r", [[2.93, 3.45], [0.02, 3.3], [-2.88, -2.25]], { t: tGrav - 0.1, size: 0.05 });

  const sx = 4.15;
  W.hole("sump_hole", ["box", [1.15, 1.25, 3.25]], [sx, -0.02, 0.0], s("sump"), s("sump") + 0.6, {
    pile: [5.9, 2.4],
    pile_size: 0.5,
    clods: 6,
  });
  const sumpWalls = [
    W.box("sw_back", [1.05, 0.06, 1.15], [sx, 1.12, -3.22], "concrete"),
    W.box("sw_bot", [1.05, 1.15, 0.06], [sx, 0.58, -3.22], "concrete"),
    W.box("sw_l", [0.06, 1.15, 1.15], [sx - 0.5, 0.58, -3.22], "concrete"),
    W.box("sw_r", [0.06, 1.15, 1.15], [sx + 0.5, 0.58, -3.22], "concrete"),
    W.box("sw_lid", [1.12, 1.22, 0.06], [sx, 0.58, -2.07], "concrete"),
  ];
  for (const sw of sumpWalls) W.appear(sw, T.word("sump", "sumur") - 0.2, "drop", 0.5, 1.8);

  // Pipa berlubang masuk ke sumur pompa + collar PVC
  const drainIn = W.pipe(
    "fd_pipe_in",
    [[3.15, 0.02, -2.65], [sx - 0.5, 0.02, -2.65]],
    0.065,
    "drainpipe",
    { t0: T.word("sump", "pipa"), t1: T.word("sump", "pipa") + 0.5 }
  );
  const sumpColIn = W.cyl("sump_col_in", 0.095, 0.08, [sx - 0.5, 0.02, -2.65], "pvc", {
    axis: "X",
    origin: "center",
  });
  W.appear(sumpColIn, T.word("sump", "sumur"), "pop", 0.25);

  const sumpPump = W.cyl("sump_pump", 0.18, 0.34, [sx, 0.45, -3.14], "blue_plastic");
  W.appear(sumpPump, T.word("sump", "pompa") - 0.1, "drop", 0.5, 1.5);

  const dischargeRoute = [
    [sx, 0.45, -2.8],
    [sx, 0.02, -2.8],
    [sx, 0.02, -0.04],
    [5.8, 0.02, -0.04],
    [6.1, 0.02, 0.08],
  ];
  W.pipe("sump_discharge", dischargeRoute, 0.055, "pvc", {
    t0: T.word("sump", "membuangnya") - 0.2,
    t1: T.word("sump", "membuangnya") + 0.7,
  });
  const disCol = W.cyl("dis_col", 0.085, 0.08, [sx, 0.02, -2.07], "pvc");
  W.appear(disCol, T.word("sump", "membuangnya") + 0.1, "pop", 0.25);
  W.flow("sump_flow", dischargeRoute, T.word("sump", "membuangnya") + 0.6, T.end, {
    n: 10,
    size: 0.042,
  });
  W.sfx("hum", T.word("sump", "pompa"), 0.25, 3.0);

  const su1 = s("sump") + (s("vent") - s("sump")) * 0.34;
  const su2 = s("sump") + (s("vent") - s("sump")) * 0.68;
  shots.push(
    W.view("right", [3.2, 0.8, -2.0], s("sump"), su1, { push: 0.12 }),
    W.view("close", [sx, 0.6, -2.4], su1, su2, { push: 0.14 }),
    W.view("section", [2.6, 0.8, -1.2], su2, s("vent"), { push: 0.12 })
  );

  // ---- vent: 2 pipa ventilasi silang (di sisi kiri/tengah atap, jauh dari tangga) + tangga kokoh & rumah tangga kedap
  const tVent = T.word("vent", "ventilasi");
  const vIn = [
    [-2.15, 1.5, 0.78],
    [-2.15, 1.5, -0.42],
  ];
  const vOut = [
    [-0.95, 2.85, -2.2],
    [-0.95, 2.85, 1.15],
  ];
  W.pipe("vent_in", vIn, 0.075, "steel", { t0: tVent - 0.1, t1: tVent + 0.5 });
  W.pipe("vent_out", vOut, 0.075, "steel", { t0: tVent + 0.1, t1: tVent + 0.7 });
  const capIn = W.cyl("vent_cap_in", 0.16, 0.08, [-2.15, 1.5, 0.78], "steel", { r2: 0.04 });
  const capOut = W.cyl("vent_cap_out", 0.16, 0.08, [-0.95, 2.85, 1.15], "steel", { r2: 0.04 });
  const colV1 = W.cyl("vent_col_1", 0.11, 0.08, [-2.15, 1.5, -0.02], "pvc");
  const colV2 = W.cyl("vent_col_2", 0.11, 0.08, [-0.95, 2.85, -0.02], "pvc");
  [capIn, capOut, colV1, colV2].forEach((o, idx) => W.appear(o, tVent + 0.4 + idx * 0.06, "pop", 0.3));

  W.flow("air_in", [[-2.15, 1.5, 0.7], [-2.15, 1.5, -0.45], [-1.3, 1.5, -1.1]], tVent + 0.6, T.end, {
    n: 8,
    size: 0.036,
    mat: "air",
    speed: 0.8,
  });
  W.flow("air_out", [[0.2, 2.4, -1.8], [-0.95, 2.85, -1.8], [-0.95, 2.85, 1.08]], tVent + 0.8, T.end, {
    n: 8,
    size: 0.036,
    mat: "air",
    speed: 0.8,
  });

  // Tangga kayu bertumpu pada stringer miring + handrail baja (bebas dari pipa ventilasi)
  const tStair = T.word("vent", "tangga");
  const stairX0 = 1.12;
  const stairZ0 = -2.58;
  const stepDx = 0.21;
  const stepDz = 0.36;
  const nSteps = 7;
  const stairParts = [];

  for (let st = 0; st < nSteps; st++) {
    const sxSt = stairX0 + st * stepDx;
    const szSt = stairZ0 + st * stepDz;
    const step = W.box(`stair_${st}`, [0.28, 0.96, 0.09], [sxSt, 2.15, szSt], "wood");
    stairParts.push(step);
  }
  // Dua balok penopang miring (stringers) menyambung lantai bunker ke ambang atas
  const spanX = (nSteps - 1) * stepDx + 0.2;
  const spanZ = (nSteps - 1) * stepDz + 0.1;
  const strLen = Math.hypot(spanX, spanZ) + 0.15;
  const strPitch = Math.atan2(spanZ, spanX);
  for (const sy of [1.72, 2.58]) {
    const str = W.box(`stair_str_${sy}`, [strLen, 0.08, 0.14], [1.75, sy, -1.45], "wood", {
      origin: "center",
    });
    str.rotation.y = -strPitch;
    stairParts.push(str);
  }
  // Tiang & pegangan tangga (handrail) di sisi depan & belakang tangga
  const pBot = W.cyl("rail_post_bot", 0.025, 0.85, [stairX0 + 0.02, 1.7, stairZ0 + 0.05], "steel");
  const pTop = W.cyl("rail_post_top", 0.025, 0.85, [stairX0 + (nSteps - 1) * stepDx + 0.05, 1.7, stairZ0 + (nSteps - 1) * stepDz + 0.05], "steel");
  const railBar = W.box("rail_bar", [strLen, 0.045, 0.045], [1.75, 1.7, -0.58], "steel", {
    origin: "center",
  });
  railBar.rotation.y = -strPitch;
  stairParts.push(pBot, pTop, railBar);
  stairParts.forEach((o, i) => W.appear(o, tStair - 0.1 + i * 0.03, "pop", 0.3));

  // Rumah tangga (entry hood) bergaya modern minimalis menyatu dengan rumah utama
  const hoodDark = W.flat("hood_dark_m", [0.16, 0.18, 0.21], { rough: 0.55 });
  const hood = [
    W.box("hood_curb", [1.38, 1.38, 0.24], [1.96, 2.15, -0.22], "concrete"),
    W.box("hood_back", [1.32, 0.1, 1.25], [1.96, 2.79, 0.0], "plaster"),
    W.box("hood_l", [0.1, 1.28, 1.25], [1.35, 2.15, 0.0], "plaster"),
    W.box("hood_r", [0.1, 1.28, 1.25], [2.57, 2.15, 0.0], "plaster"),
    W.box("hood_glass", [1.14, 0.03, 1.08], [1.96, 1.54, 0.02], "glass"),
    W.box("hood_frame_top", [1.24, 0.08, 0.08], [1.96, 1.54, 1.1], hoodDark),
    W.box("hood_frame_l", [0.08, 0.08, 1.14], [1.4, 1.54, 0.0], hoodDark),
    W.box("hood_frame_r", [0.08, 0.08, 1.14], [2.52, 1.54, 0.0], hoodDark),
    W.box("hood_roof", [1.56, 1.54, 0.14], [1.96, 2.15, 1.22], hoodDark),
  ];
  hood[8].rotation.x = -0.1;
  hood.forEach((h, i) => W.appear(h, tStair + 0.2 + i * 0.03, "drop", 0.42, 1.4));

  const veMid = (s("vent") + s("end")) * 0.5;
  shots.push(
    W.view("wide", F, s("vent"), veMid, { push: 0.12 }),
    W.view("right", [0.8, 1.4, -0.8], veMid, s("end"), { push: 0.14 })
  );

  // ---- end & cta: lantai kayu, lampu hangat, sofa
  const tWood = T.word("end", "kayu");
  const woodFloor = W.box("wood_floor", [5.14, 3.16, 0.06], [0, 1.6, -2.61], "wood");
  W.appear(woodFloor, tWood - 0.1, "pop", 0.4);

  const tLamp = T.word("end", "lampu");
  const lampCord = W.cyl("lamp_cord", 0.015, 0.38, [-0.7, 1.6, -0.62], "black_rubber");
  const lampShade = W.cyl("lamp_shade", 0.22, 0.16, [-0.7, 1.6, -0.78], "copper", { r2: 0.08 });
  const lampBulb = W.sphere("lamp_bulb", 0.085, [-0.7, 1.6, -0.8], W.flat("warm_bulb", [1.0, 0.86, 0.52], { emit: 2.2 }), {
    seg: 12,
  });
  const warmLight = new W.THREE.PointLight(0xffcb78, 5.0, 10.0);
  warmLight.position.set(-0.7, 1.6, -0.9);
  W._link(warmLight);
  W.hide_until(warmLight, tLamp - 0.05);
  W.appear(lampCord, tLamp - 0.1, "grow_z", 0.3);
  W.appear(lampShade, tLamp - 0.05, "pop", 0.35);
  W.appear(lampBulb, tLamp, "pop", 0.35);

  const tSofa = T.word("end", "sofa");
  const rug = W.box("rug", [2.2, 1.4, 0.02], [-0.85, 1.65, -2.55], "fabric");
  const sofaBase = W.box("sofa_base", [1.85, 0.85, 0.36], [-1.25, 2.35, -2.55], "red");
  const sofaBack = W.box("sofa_back", [1.85, 0.22, 0.48], [-1.25, 2.66, -2.19], "red");
  const sofaArmL = W.box("sofa_arm_l", [0.22, 0.85, 0.32], [-2.06, 2.35, -2.2], "red");
  const sofaArmR = W.box("sofa_arm_r", [0.22, 0.85, 0.32], [-0.44, 2.35, -2.2], "red");
  const table = W.box("coffee_table", [0.95, 0.55, 0.32], [-1.1, 1.45, -2.55], "wood");
  [rug, sofaBase, sofaBack, sofaArmL, sofaArmR, table].forEach((o, i) =>
    W.appear(o, tSofa - 0.1 + i * 0.04, "pop", 0.35)
  );

  W.sfx("chime", T.word("end", "selamat"), 0.38);
  const tC = T.word("end", "selamat") - 0.1;
  shots.push(
    W.view("section", F, s("end"), tC, { push: 0.12 }),
    {
      t0: tC,
      t1: T.end,
      a: [[0.3, -14.2, 4.0], [0.0, 2.5, -0.8]],
      b: [[0.2, -9.2, 1.5], [0.0, 1.8, -1.2]],
      lens: 34,
    }
  );

  return shots;
}
