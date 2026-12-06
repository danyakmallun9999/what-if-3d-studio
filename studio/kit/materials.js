/**
 * materials.js — Procedural + Poly Haven PBR material library for Three.js.
 * Mirrors kit/world.py's material system (soil depth bands, striped lawn + SNOW,
 * depth-shaded animated water + ALGAE, cracked ice, drainpipe, foam, molded plastic).
 */
import { THREE } from "../lib/three-vendor.js";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvasTex(size, drawFn, repeat = 1, isSRGB = true) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function noiseGridTex(size, baseRGB, varRGB, scale = 12, seed = 1, specks = 0) {
  const rng = mulberry32(seed);
  return makeCanvasTex(size, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    const d = img.data;
    const g = Math.max(4, Math.floor(s / scale));
    const vnoise = (px, py, freq) => {
      const fx = (px / s) * freq;
      const fy = (py / s) * freq;
      const ix = Math.floor(fx) % freq;
      const iy = Math.floor(fy) % freq;
      const tx = fx - Math.floor(fx);
      const ty = fy - Math.floor(fy);
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const ix1 = (ix + 1) % freq;
      const iy1 = (iy + 1) % freq;
      const a = hash2(ix, iy, seed);
      const b = hash2(ix1, iy, seed);
      const c = hash2(ix, iy1, seed);
      const e = hash2(ix1, iy1, seed);
      return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + e * sx) * sy;
    };
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n =
          0.55 * vnoise(x, y, g) +
          0.3 * vnoise(x, y, g * 2) +
          0.15 * vnoise(x, y, g * 4);
        const idx = (y * s + x) * 4;
        d[idx] = Math.max(0, Math.min(255, baseRGB[0] + (n - 0.5) * varRGB[0]));
        d[idx + 1] = Math.max(0, Math.min(255, baseRGB[1] + (n - 0.5) * varRGB[1]));
        d[idx + 2] = Math.max(0, Math.min(255, baseRGB[2] + (n - 0.5) * varRGB[2]));
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    for (let i = 0; i < specks; i++) {
      const px = rng() * s;
      const py = rng() * s;
      const r = 1 + rng() * 3.5;
      const dark = rng() < 0.55;
      ctx.fillStyle = dark ? "rgba(28,18,12,0.35)" : "rgba(195,165,135,0.28)";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function brickTex(size = 256) {
  const rng = mulberry32(42);
  return makeCanvasTex(size, (ctx, s) => {
    ctx.fillStyle = "#b9b1a5";
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 4;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const v = Math.floor((rng() - 0.5) * 28);
        ctx.fillStyle = `rgb(${155 + v},${72 + Math.floor(v * 0.5)},${52 + Math.floor(v * 0.4)})`;
        ctx.fillRect(c * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
      }
    }
  }, 2);
}

function roofTileTex(size = 256) {
  const rng = mulberry32(99);
  return makeCanvasTex(size, (ctx, s) => {
    ctx.fillStyle = "#6e3422";
    ctx.fillRect(0, 0, s, s);
    const rows = 10;
    const cols = 8;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = Math.floor((rng() - 0.5) * 26);
        const grad = ctx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        grad.addColorStop(0, `rgb(${158 + v},${76 + v},${48 + Math.floor(v * 0.5)})`);
        grad.addColorStop(1, `rgb(${112 + v},${48 + v},${30 + Math.floor(v * 0.5)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      }
    }
  }, 3);
}

function woodTex(size = 256, tint = [122, 86, 62]) {
  const rng = mulberry32(73);
  return makeCanvasTex(size, (ctx, s) => {
    ctx.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
    ctx.fillRect(0, 0, s, s);
    const planks = 6;
    const pw = s / planks;
    for (let p = 0; p < planks; p++) {
      const v = (rng() - 0.5) * 22;
      ctx.fillStyle = `rgb(${tint[0] + v},${tint[1] + v * 0.8},${tint[2] + v * 0.6})`;
      ctx.fillRect(p * pw + 1, 0, pw - 2, s);
      ctx.strokeStyle = "rgba(30,18,10,0.22)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 10; g++) {
        const gx = p * pw + 3 + rng() * (pw - 6);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx + (rng() - 0.5) * 4, s);
        ctx.stroke();
      }
    }
  }, 2);
}

function paversTex(size = 256) {
  const rng = mulberry32(55);
  return makeCanvasTex(size, (ctx, s) => {
    ctx.fillStyle = "#7a756d";
    ctx.fillRect(0, 0, s, s);
    const n = 4;
    const cell = s / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = (rng() - 0.5) * 18;
        ctx.fillStyle = `rgb(${182 + v},${172 + v},${158 + v})`;
        ctx.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
      }
    }
  }, 4);
}

function gravelTex(size = 256) {
  const rng = mulberry32(101);
  return makeCanvasTex(size, (ctx, s) => {
    ctx.fillStyle = "#5c5953";
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 650; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const rx = 3 + rng() * 6;
      const ry = 2 + rng() * 5;
      const l = 95 + Math.floor(rng() * 95);
      ctx.fillStyle = `rgb(${l},${l - 3},${l - 8})`;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 3);
}

export class MaterialLibrary {
  constructor(loadedTextures = {}) {
    this._mats = new Map();
    this._loaded = loadedTextures; // optional preloaded Poly Haven textures
    this._uniforms = {
      uTime: { value: 0 },
      uAlgae: { value: 0 },
      uSnow: { value: 0 },
      uSky: { value: 1 },
    };
  }

  get uniforms() {
    return this._uniforms;
  }

  _photoTex(folder, kind) {
    return this._loaded?.[`${folder}/${kind}`] || null;
  }

  flat(key, color, opts = {}) {
    if (this._mats.has(key)) return this._mats.get(key);
    const {
      rough = 0.5,
      metal = 0.0,
      alpha = 1.0,
      emit = 0.0,
      transmission = 0.0,
      ior = 1.45,
      coat = 0.0,
      doubleSide = false,
    } = opts;
    const c = new THREE.Color(color[0], color[1], color[2]);
    const mat = new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: rough,
      metalness: metal,
      transparent: alpha < 1.0 || transmission > 0,
      opacity: alpha,
      transmission,
      ior,
      clearcoat: coat,
      emissive: emit ? c : new THREE.Color(0, 0, 0),
      emissiveIntensity: emit,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: alpha >= 0.99,
    });
    this._mats.set(key, mat);
    return mat;
  }

  tex_mat(key, folder, size = 2.0, opts = {}) {
    if (this._mats.has(key)) return this._mats.get(key);
    const {
      tint = null,
      rough = 0.85,
      normal = 0.7,
      repeat = 3,
    } = opts;

    let map = this._photoTex(folder, "diff");
    let normalMap = this._photoTex(folder, "nor");
    let roughMap = this._photoTex(folder, "rough");

    if (!map) {
      if (folder === "excavated_soil_wall") {
        map = noiseGridTex(512, [118, 78, 52], [44, 34, 24], 14, 17, 450);
      } else if (folder === "leafy_grass") {
        map = noiseGridTex(512, [76, 134, 46], [34, 46, 22], 8, 23, 250);
      } else if (folder === "plastered_wall") {
        map = noiseGridTex(256, [224, 218, 212], [18, 18, 18], 12, 31, 0);
      } else if (folder === "clay_roof_tiles") {
        map = roofTileTex(256);
      } else if (folder === "brick_wall_02") {
        map = brickTex(256);
      } else if (folder === "square_concrete_pavers") {
        map = paversTex(256);
      } else if (folder === "dark_wooden_planks") {
        map = woodTex(256);
      } else if (folder === "gravel_stones") {
        map = gravelTex(256);
      } else if (folder === "coast_sand_01") {
        map = noiseGridTex(256, [212, 188, 142], [24, 20, 16], 8, 67, 180);
      } else if (folder === "brown_mud") {
        map = noiseGridTex(256, [92, 62, 42], [32, 24, 18], 10, 81, 200);
      } else if (folder === "rock_face_01") {
        map = noiseGridTex(256, [122, 118, 112], [42, 40, 38], 10, 93, 220);
      } else if (folder === "concrete_floor_02") {
        map = noiseGridTex(256, [175, 173, 168], [22, 22, 22], 12, 44, 60);
      } else {
        map = noiseGridTex(256, [150, 150, 150], [28, 28, 28], 12, 13, 0);
      }
      map.repeat.set(repeat, repeat);
    }

    const col = tint ? new THREE.Color(tint[0], tint[1], tint[2]) : new THREE.Color(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      map,
      normalMap: normalMap || null,
      normalScale: new THREE.Vector2(normal, normal),
      roughnessMap: roughMap || null,
      roughness: rough,
      metalness: folder === "metal_plate" ? 0.8 : 0.0,
    });
    if (!normalMap && normal > 0) {
      mat.bumpMap = map;
      mat.bumpScale = 0.025 * normal;
    }
    this._mats.set(key, mat);
    return mat;
  }

  plastic_mat(key, color, rough = 0.42) {
    if (this._mats.has(key)) return this._mats.get(key);
    const map = noiseGridTex(256, [242, 242, 242], [22, 22, 22], 8, key.length * 19 + 5, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color[0], color[1], color[2]),
      map,
      bumpMap: map,
      bumpScale: 0.006,
      roughness: rough,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
    });
    this._mats.set(key, mat);
    return mat;
  }

  foam_mat(key, color) {
    if (this._mats.has(key)) return this._mats.get(key);
    const map = noiseGridTex(256, [220, 220, 220], [95, 95, 95], 5, key.length * 37 + 11, 500);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color[0], color[1], color[2]),
      map,
      bumpMap: map,
      bumpScale: 0.04,
      roughness: 0.92,
    });
    this._mats.set(key, mat);
    return mat;
  }

  _soil() {
    const mat = this.tex_mat("soil", "excavated_soil_wall", 3.2, { rough: 0.92, normal: 1.2, repeat: 6 });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vYardPos;\nvarying vec3 vYardNorm;")
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvYardPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvYardNorm = normalize(mat3(modelMatrix) * objectNormal);"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vYardPos;\nvarying vec3 vYardNorm;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          // World Y is height (Blender Z). Dark organic topsoil (-0.42..0), warm clay below -2.2
          float topMix = smoothstep(-0.48, -0.12, vYardPos.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.36, 0.29), topMix);
          float deepMix = smoothstep(-2.0, -4.2, vYardPos.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.84, 0.68), deepMix);
          // Upward pit floors get slightly darker loose clod contrast
          float floorMask = smoothstep(0.55, 0.85, vYardNorm.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.65, 0.56), floorMask * 0.45);`
        );
    };
    mat.customProgramCacheKey = () => "whatif_soil_v1";
    return mat;
  }

  _grass() {
    const mat = this.tex_mat("grass", "leafy_grass", 1.2, {
      tint: [0.62, 0.92, 0.42],
      rough: 0.94,
      normal: 0.65,
      repeat: 18,
    });
    const uSnow = this._uniforms.uSnow;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSnow = uSnow;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLawnPos;")
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvLawnPos = (modelMatrix * vec4(transformed, 1.0)).xyz;"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uSnow;\nvarying vec3 vLawnPos;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          // Classic 1.6 m mown lawn stripes along X
          float stripe = mod(floor(vLawnPos.x / 1.6), 2.0);
          vec3 stripeTint = mix(vec3(1.0), vec3(0.72, 0.84, 0.62), stripe);
          diffuseColor.rgb *= stripeTint;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 1.0), clamp(uSnow, 0.0, 1.0));`
        );
    };
    mat.customProgramCacheKey = () => "whatif_grass_v1";
    return mat;
  }

  _water() {
    const uTime = this._uniforms.uTime;
    const uAlgae = this._uniforms.uAlgae;
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.08, 0.48, 0.62),
      roughness: 0.05,
      metalness: 0.0,
      ior: 1.333,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.uniforms.uAlgae = uAlgae;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;")
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform float uTime;
          uniform float uAlgae;
          varying vec3 vWPos;
          varying vec3 vWNorm;
          float h21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }
          float caustic(vec2 uv, float t) {
            vec2 g = floor(uv);
            vec2 f = fract(uv);
            float md = 1.0;
            for (int y = -1; y <= 1; y++) {
              for (int x = -1; x <= 1; x++) {
                vec2 o = vec2(float(x), float(y));
                float r = h21(g + o);
                vec2 p = 0.5 + 0.42 * sin(t * 1.4 + 6.2831 * vec2(r, fract(r * 13.7)));
                md = min(md, length(o + p - f));
              }
            }
            return smoothstep(0.28, 0.02, md);
          }`
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          float depthT = clamp((-0.1 - vWPos.y) / 1.2, 0.0, 1.0);
          vec3 clearCol = mix(vec3(0.11, 0.54, 0.66), vec3(0.02, 0.19, 0.36), depthT);
          float murk = 0.5 + 0.5 * sin(vWPos.x * 3.1 + vWPos.z * 2.7) * cos(vWPos.y * 4.3);
          vec3 algaeCol = mix(vec3(0.06, 0.22, 0.04), vec3(0.38, 0.52, 0.12), murk);
          float alg = clamp(uAlgae, 0.0, 1.0);
          diffuseColor.rgb = mix(clearCol, algaeCol, alg);
          float c = caustic(vWPos.xz * 2.2 + vec2(0.0, vWPos.y * 0.7), uTime);
          diffuseColor.rgb += vec3(0.14, 0.22, 0.24) * c * (1.0 - alg);
          float facing = abs(dot(normalize(vViewPosition), normalize(vNormal)));
          float baseAlpha = mix(0.68, 0.34, clamp(facing, 0.0, 1.0));
          diffuseColor.a = mix(baseAlpha, 0.78, alg);`
        );
    };
    mat.customProgramCacheKey = () => "whatif_water_v1";
    return mat;
  }

  _falls() {
    const uTime = this._uniforms.uTime;
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.72, 0.9, 1.0),
      roughness: 0.1,
      clearcoat: 0.8,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFallUv;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvFallUv = uv;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vFallUv;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          float flow = vFallUv.y + uTime * 11.0;
          float streak1 = 0.5 + 0.5 * sin(vFallUv.x * 26.0 + sin(flow * 4.0) * 1.4);
          float streak2 = 0.5 + 0.5 * sin(flow * 16.0 + vFallUv.x * 12.0);
          float foamMask = smoothstep(0.55, 0.95, streak1 * 0.65 + streak2 * 0.45);
          float edgeFoam = smoothstep(0.25, 0.0, vFallUv.y) + smoothstep(0.85, 1.0, vFallUv.y);
          vec3 waterCol = vec3(0.45, 0.78, 0.96);
          vec3 foamCol = vec3(0.95, 0.98, 1.0);
          diffuseColor.rgb = mix(waterCol, foamCol, clamp(foamMask * 0.65 + edgeFoam * 0.7, 0.0, 1.0));
          diffuseColor.a = mix(0.55, 0.92, clamp(foamMask * 0.5 + edgeFoam * 0.6, 0.0, 1.0));`
        );
    };
    mat.customProgramCacheKey = () => "whatif_falls_v1";
    this._mats.set("falls", mat);
    return mat;
  }

  _ice() {
    const map = makeCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = "#b8daee";
      ctx.fillRect(0, 0, s, s);
      const rng = mulberry32(202);
      ctx.strokeStyle = "rgba(85,130,165,0.65)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 24; i++) {
        let x = rng() * s;
        let y = rng() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (rng() - 0.5) * 90;
          y += (rng() - 0.5) * 90;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }, 2);
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.8, 0.91, 0.98),
      map,
      bumpMap: map,
      bumpScale: 0.02,
      roughness: 0.22,
      clearcoat: 0.7,
      transparent: true,
      opacity: 0.78,
    });
    this._mats.set("ice", mat);
    return mat;
  }

  _drainpipe() {
    const map = makeCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = "#161618";
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 16) {
        ctx.fillStyle = "#08080a";
        ctx.fillRect(0, y, s, 6);
        ctx.fillStyle = "#242428";
        ctx.fillRect(0, y + 6, s, 6);
      }
      ctx.fillStyle = "#020202";
      for (let y = 8; y < s; y += 32) {
        for (let x = 16; x < s; x += 32) {
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }, 4);
    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap: map,
      bumpScale: 0.04,
      roughness: 0.42,
    });
    this._mats.set("drainpipe", mat);
    return mat;
  }

  _fabric(key, color) {
    const map = makeCanvasTex(128, (ctx, s) => {
      ctx.fillStyle = `rgb(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)})`;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = "rgba(0,0,0,0.1)";
      for (let y = 0; y < s; y += 4) {
        for (let x = (y % 8 === 0 ? 0 : 2); x < s; x += 4) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }, 12);
    const mat = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.015, roughness: 0.94 });
    this._mats.set(key, mat);
    return mat;
  }

  M(key) {
    if (typeof key !== "string") return key;
    if (this._mats.has(key)) return this._mats.get(key);
    let m;
    switch (key) {
      case "soil": m = this._soil(); break;
      case "grass": m = this._grass(); break;
      case "water": m = this._water(); break;
      case "ice": m = this._ice(); break;
      case "drainpipe": m = this._drainpipe(); break;
      case "plaster": m = this.tex_mat(key, "plastered_wall", 2.5, { tint: [0.92, 0.88, 0.9], rough: 0.85, normal: 0.5 }); break;
      case "roof": m = this.tex_mat(key, "clay_roof_tiles", 2.2, { tint: [1.0, 0.78, 0.62], rough: 0.78, normal: 0.9 }); break;
      case "concrete": m = this.tex_mat(key, "concrete_floor_02", 2.0, { rough: 0.88, normal: 0.6 }); break;
      case "gravel": m = this.tex_mat(key, "gravel_stones", 0.8, { rough: 0.9, normal: 1.2 }); break;
      case "pavers": m = this.tex_mat(key, "square_concrete_pavers", 2.0, { tint: [1.0, 0.95, 0.88], rough: 0.85 }); break;
      case "wood": m = this.tex_mat(key, "dark_wooden_planks", 2.0, { tint: [0.85, 0.68, 0.54], rough: 0.82 }); break;
      case "brick": m = this.tex_mat(key, "brick_wall_02", 1.6, { rough: 0.88 }); break;
      case "mud": m = this.tex_mat(key, "brown_mud", 1.5, { tint: [0.9, 0.72, 0.56], rough: 0.75, normal: 1.0 }); break;
      case "sand": m = this.tex_mat(key, "coast_sand_01", 1.2, { tint: [1.0, 0.92, 0.78], rough: 0.9 }); break;
      case "rock": m = this.tex_mat(key, "rock_face_01", 1.5, { rough: 0.88, normal: 1.1 }); break;
      case "rust": m = this.tex_mat(key, "rusty_metal_02", 1.0, { tint: [0.65, 0.35, 0.22], rough: 0.8 }); break;
      case "steel": m = this.tex_mat(key, "metal_plate", 1.0, { tint: [0.75, 0.78, 0.82], rough: 0.35 }); break;
      case "shutter": {
        const wMap = woodTex(256, [215, 222, 232]);
        m = new THREE.MeshStandardMaterial({
          color: new THREE.Color(0.22, 0.42, 0.72),
          map: wMap,
          bumpMap: wMap,
          bumpScale: 0.015,
          roughness: 0.62,
        });
        break;
      }
      case "glass": m = this.flat(key, [0.12, 0.18, 0.25], { rough: 0.06, coat: 1.0 }); break;
      case "trim": m = this.flat(key, [0.92, 0.92, 0.9], { rough: 0.45 }); break;
      case "pvc": m = this.plastic_mat(key, [0.9, 0.9, 0.88], 0.32); break;
      case "black_rubber": m = this.flat(key, [0.05, 0.05, 0.055], { rough: 0.58 }); break;
      case "tar": m = this.flat(key, [0.03, 0.03, 0.035], { rough: 0.25, coat: 0.6 }); break;
      case "copper": m = this.flat(key, [0.85, 0.45, 0.25], { rough: 0.3, metal: 1.0 }); break;
      case "red": m = this.flat(key, [0.75, 0.08, 0.06], { rough: 0.4 }); break;
      case "blue_plastic": m = this.plastic_mat(key, [0.08, 0.26, 0.7], 0.35); break;
      case "green_plastic": m = this.plastic_mat(key, [0.1, 0.26, 0.13], 0.42); break;
      case "orange": m = this.flat(key, [0.95, 0.38, 0.06], { rough: 0.35 }); break;
      case "white": m = this.flat(key, [0.95, 0.95, 0.95], { rough: 0.4 }); break;
      case "arrow": m = this.flat(key, [1, 1, 1], { rough: 0.3, alpha: 0.88, emit: 0.35 }); break;
      case "arrow_blue": m = this.flat(key, [0.55, 0.82, 1.0], { rough: 0.3, alpha: 0.92, emit: 0.45 }); break;
      case "arrow_red": m = this.flat(key, [1.0, 0.35, 0.25], { rough: 0.3, alpha: 0.92, emit: 0.45 }); break;
      case "groundwater": m = this.flat(key, [0.12, 0.35, 0.85], { rough: 0.2, alpha: 0.55 }); break;
      case "wet": m = this.flat(key, [0.08, 0.05, 0.03], { rough: 0.2, alpha: 0.42 }); break;
      case "flow": m = this.flat(key, [0.55, 0.82, 1.0], { rough: 0.08, alpha: 0.75, emit: 0.35 }); break;
      case "air": m = this.flat(key, [1, 1, 1], { rough: 0.3, alpha: 0.6, emit: 0.3 }); break;
      case "falls": m = this._falls(); break;
      case "foam": m = this.flat(key, [0.95, 0.97, 1.0], { rough: 0.4, alpha: 0.82, emit: 0.25 }); break;
      case "leaf": m = this.flat(key, [0.18, 0.42, 0.12], { rough: 0.6 }); break;
      case "fabric": m = this._fabric(key, [0.82, 0.8, 0.76]); break;
      case "fabric_black": m = this._fabric(key, [0.06, 0.06, 0.06]); break;
      default:
        throw new Error(`no material '${key}'. Make one with flat() or tex_mat().`);
    }
    this._mats.set(key, m);
    return m;
  }
}
