/**
 * fetch_assets.mjs — Optional downloader for Poly Haven CC0 textures, GLTF models, HDRI sky, and Nunito font.
 * Note: studio/kit/world.js includes high-detail procedural fallbacks so scenes render out-of-the-box without running this.
 * Usage: node kit/fetch_assets.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const ASSETS = path.join(ROOT, "assets");
const UA = { "User-Agent": "whatif-hyperframes-kit/1.0" };

const TEX = [
  "excavated_soil_wall", "leafy_grass", "plastered_wall", "clay_roof_tiles",
  "concrete_floor_02", "gravel_stones", "square_concrete_pavers", "dark_wooden_planks",
  "brick_wall_02", "brown_mud", "rock_face_01", "coast_sand_01",
  "rusty_metal_02", "metal_plate", "dirt", "red_laterite_soil_stones",
];
const MODELS = [
  "garden_gnome", "island_tree_01", "tree_small_02", "shrub_01", "shrub_02", "shrub_04",
  "planter_pot_clay", "potted_plant_01", "outdoor_table_chair_set_01", "rock_09",
  "rock_moss_set_01", "grass_medium_01", "nettle_plant",
];
const HDRI = "kloofendal_48d_partly_cloudy_puresky";
const FONT = "https://github.com/google/fonts/raw/main/ofl/nunito/Nunito%5Bwght%5D.ttf";

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
}

async function polyhaven(asset) {
  const res = await fetch(`https://api.polyhaven.com/files/${asset}`, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${asset}`);
  return res.json();
}

const jobs = [];
console.log("Resolving Poly Haven manifest...");
const h = await polyhaven(HDRI);
jobs.push([h.hdri["2k"].hdr.url, path.join(ASSETS, "hdri", `${HDRI}.hdr`)]);

for (const name of TEX) {
  try {
    const f = await polyhaven(name);
    for (const [key, short] of [["Diffuse", "diff"], ["nor_gl", "nor"], ["Rough", "rough"]]) {
      if (f[key]?.["1k"]) {
        const fmt = f[key]["1k"].jpg ? "jpg" : "png";
        jobs.push([f[key]["1k"][fmt].url, path.join(ASSETS, "tex", name, `${short}.${fmt}`)]);
      }
    }
  } catch (e) {
    console.warn("skip texture", name, e.message);
  }
}

for (const m of MODELS) {
  try {
    const g = (await polyhaven(m)).gltf["1k"].gltf;
    const base = path.join(ASSETS, "models", m);
    jobs.push([g.url, path.join(base, `${m}.gltf`)]);
    for (const [rel, inc] of Object.entries(g.include || {})) {
      jobs.push([inc.url, path.join(base, rel)]);
    }
  } catch (e) {
    console.warn("skip model", m, e.message);
  }
}

jobs.push([FONT, path.join(ASSETS, "fonts", "Nunito.ttf")]);

let done = 0;
let failed = 0;
const CONCURRENCY = 8;
let idx = 0;

async function worker() {
  while (idx < jobs.length) {
    const [url, dest] = jobs[idx++];
    try {
      await download(url, dest);
      done++;
    } catch (e) {
      failed++;
      console.error("FAILED", dest, e.message);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`Assets ready: ${done}/${jobs.length} downloaded (${failed} failed)`);
