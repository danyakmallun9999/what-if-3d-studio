/**
 * world.js — Three.js + HyperFrames 3D set & deterministic animation DSL.
 * Mirrors kit/world.py (metres, Z-up inside worldRoot, cut face at y = 0, camera at y < 0).
 * Every frame is a pure function of time `t` via renderAt(t) for out-of-order hf-seek.
 */
import {
  THREE,
  GLTFLoader,
  RGBELoader,
  Brush,
  Evaluator,
  SUBTRACTION,
  INTERSECTION,
} from "../lib/three-vendor.js";
import { MaterialLibrary, mulberry32 } from "./materials.js";

const DEG2RAD = Math.PI / 180;
const SENSOR_HEIGHT_MM = 36;

export function lensToFov(lensMm) {
  return (2 * Math.atan(SENSOR_HEIGHT_MM / (2 * lensMm)) * 180) / Math.PI;
}

export function ease(s, kind = "inout") {
  s = Math.max(0, Math.min(1, s));
  if (kind === "in") return s * s * s;
  if (kind === "out") return 1 - Math.pow(1 - s, 3);
  if (kind === "back") {
    const c = 1.70158 * 1.2;
    return 1 + (c + 1) * Math.pow(s - 1, 3) + c * Math.pow(s - 1, 2);
  }
  if (kind === "linear") return s;
  return s < 1 ? s * s * (3 - 2 * s) : 1.0;
}

function lerpNum(a, b, s) {
  return a + (b - a) * s;
}

function lerpVec(a, b, s) {
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
}

// Convert Blender Z-up (x, y, z) to Three.js Y-up (x, z, -y)
function b2w(x, y, z) {
  return new THREE.Vector3(x, z, -y);
}

// Compute box-projected UVs + ensure normal/position exist for three-bvh-csg
function ensureCSGGeometry(geo) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      if (nz >= nx && nz >= ny) {
        uvs[i * 2] = x * 0.5;
        uvs[i * 2 + 1] = y * 0.5;
      } else if (nx >= ny) {
        uvs[i * 2] = y * 0.5;
        uvs[i * 2 + 1] = z * 0.5;
      } else {
        uvs[i * 2] = x * 0.5;
        uvs[i * 2 + 1] = z * 0.5;
      }
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }
  return geo;
}

// Track-to quaternion matching Blender's dv.to_track_quat(trackAxis, upAxis)
function trackQuat(dir, trackAxis = "Z", upAxis = "Y") {
  const d = dir.clone();
  if (d.lengthSq() < 1e-10) return new THREE.Quaternion();
  d.normalize();
  let up =
    upAxis === "Z"
      ? new THREE.Vector3(0, 0, 1)
      : upAxis === "Y"
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(1, 0, 0);
  if (Math.abs(d.dot(up)) > 0.995) {
    up = upAxis === "Z" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  }
  const m = new THREE.Matrix4();
  if (trackAxis === "Z") {
    const x = new THREE.Vector3().crossVectors(up, d).normalize();
    const y = new THREE.Vector3().crossVectors(d, x).normalize();
    m.makeBasis(x, y, d);
  } else if (trackAxis === "X") {
    const y = new THREE.Vector3().crossVectors(up, d).normalize();
    const z = new THREE.Vector3().crossVectors(d, y).normalize();
    // Ensure right-handed basis with +X = d and Z near up
    const x = d;
    const yy = new THREE.Vector3().crossVectors(up, x).normalize();
    const zz = new THREE.Vector3().crossVectors(x, yy).normalize();
    m.makeBasis(x, yy, zz);
  } else {
    const x = new THREE.Vector3().crossVectors(up, d).normalize();
    const z = new THREE.Vector3().crossVectors(x, d).normalize();
    m.makeBasis(x, d, z);
  }
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export const VIEWS = {
  wide: [[0.6, -13.0, 4.4], [0.0, 5.0, 0.4], 34],
  section: [[0.0, -9.0, 1.2], [0.0, 0.8, -0.5], 34],
  close: [[0.6, -5.6, 0.35], [0.0, 0.6, -0.45], 32],
  high: [[0.0, -7.0, 5.2], [0.0, 1.8, -0.5], 32],
  left: [[-6.0, -8.0, 2.6], [0.0, 1.2, -0.4], 32],
  right: [[6.0, -8.0, 2.6], [0.0, 1.2, -0.4], 32],
  low: [[1.0, -7.0, -0.3], [0.0, 0.8, -0.2], 32],
  house: [[0.5, -9.0, 1.2], [0.3, 9.0, 3.8], 34],
};

export class World {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.width = opts.width || 1080;
    this.height = opts.height || 1920;
    this.fps = opts.fps || 30;
    this.rng = mulberry32(opts.seed || 7);
    this.SFX = [];
    this.shots = [];
    this._tracks = [];
    this._visTracks = new Map(); // ob -> [{on, off}]
    this._bases = new Map(); // ob -> {pos, rot, scale}
    this._csgOps = []; // pending static CSG ops resolved in finalize()
    this._csgTargets = new Set();
    this._lib = new Map();
    this._loadedTextures = opts.loadedTextures || {};
    this._loadedModels = opts.loadedModels || {};
    this._loadedHDRI = opts.loadedHDRI || null;
    this._evaluator = new Evaluator();
    this._evaluator.useGroups = true;

    this.mats = new MaterialLibrary(this._loadedTextures);
    this.THREE = THREE;
    this.SOIL = null;
    this.duration = 70;
    this._lastTime = -1;
  }

  M(key) {
    return this.mats.M(key);
  }

  flat(key, color, opts) {
    return this.mats.flat(key, color, opts);
  }

  tex_mat(key, folder, size, opts) {
    return this.mats.tex_mat(key, folder, size, opts);
  }

  plastic_mat(key, color, rough) {
    return this.mats.plastic_mat(key, color, rough);
  }

  foam_mat(key, color) {
    return this.mats.foam_mat(key, color);
  }

  sfx(kind, t, vol = 0.7, dur = null) {
    const cue = { type: kind, at: Math.round(t * 1000) / 1000, vol };
    if (dur !== null && dur !== undefined) cue.dur = dur;
    this.SFX.push(cue);
  }

  async setup(duration = 70, preview = false) {
    this.duration = duration;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.localClippingEnabled = true;

    this.scene = new THREE.Scene();

    // Z-up world container rotated -90 deg around X so Blender (x, y, z) works directly
    this.worldRoot = new THREE.Group();
    this.worldRoot.name = "worldRoot";
    this.worldRoot.rotation.x = -Math.PI / 2;
    this.scene.add(this.worldRoot);

    // Sky dome + PMREM environment
    this._setupSky();

    // Sun light (back-left, casting soft shadows) + fill on cut face (y = 0)
    this._sun = new THREE.DirectionalLight(0xfff5e6, 3.2);
    this._sun.position.copy(b2w(-10, -14, 22));
    this._sun.castShadow = true;
    this._sun.shadow.mapSize.set(2048, 2048);
    this._sun.shadow.camera.near = 2;
    this._sun.shadow.camera.far = 70;
    const sc = 16;
    this._sun.shadow.camera.left = -sc;
    this._sun.shadow.camera.right = sc;
    this._sun.shadow.camera.top = sc;
    this._sun.shadow.camera.bottom = -sc;
    this._sun.shadow.bias = -0.0005;
    this._sun.shadow.normalBias = 0.025;
    this.scene.add(this._sun);

    this._fill = new THREE.DirectionalLight(0xffe8cc, 1.05);
    this._fill.position.copy(b2w(4, -20, -4));
    this.scene.add(this._fill);

    this._hemi = new THREE.HemisphereLight(0x9fd0ff, 0x5c4a38, 0.95);
    this.scene.add(this._hemi);

    this.cam = new THREE.PerspectiveCamera(
      lensToFov(34),
      this.width / this.height,
      0.08,
      500
    );
    this.cam.up.set(0, 1, 0);
    this.cam.position.copy(b2w(0.6, -13.0, 4.4));
    this.cam.lookAt(b2w(0, 5.0, 0.4));
    return this.scene;
  }

  _setupSky() {
    if (this._loadedHDRI) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromEquirectangular(this._loadedHDRI).texture;
      this.scene.background = this._loadedHDRI;
      this.scene.backgroundIntensity = 1.0;
      pmrem.dispose();
      return;
    }
    // Procedural crisp daytime sky dome (gradient + soft clouds)
    const skyGeo = new THREE.SphereGeometry(240, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSky: this.mats.uniforms.uSky,
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uSky;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 horizon = vec3(0.76, 0.88, 0.98);
          vec3 zenith = vec3(0.24, 0.54, 0.89);
          vec3 col = mix(horizon, zenith, pow(h, 0.55));
          if (vDir.y > 0.03) {
            vec2 uv = vDir.xz / (vDir.y + 0.18) * 1.4;
            float c = 0.5 * noise(uv) + 0.3 * noise(uv * 2.3) + 0.2 * noise(uv * 5.1);
            float cloud = smoothstep(0.54, 0.78, c) * smoothstep(0.03, 0.25, vDir.y);
            col = mix(col, vec3(0.98, 0.98, 0.99), cloud * 0.65);
          }
          col *= mix(0.65, 1.0, clamp(uSky, 0.0, 1.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(skyGeo, skyMat);
    dome.name = "sky_dome";
    this.scene.add(dome);
    this.scene.fog = new THREE.Fog(0xc4dff5, 55, 185);
  }

  _link(ob, parent = null) {
    (parent || this.worldRoot).add(ob);
    return ob;
  }

  _castReceive(ob, cast = true, receive = true) {
    ob.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = cast;
        c.receiveShadow = receive;
      }
    });
    return ob;
  }

  // ------------------------------------------------------------------ geometry

  box(name, size, loc, mat, opts = {}) {
    const [sx, sy, sz] = size;
    const { origin = "bottom" } = opts;
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    if (origin === "bottom") geo.translate(0, 0, sz / 2);
    else if (origin === "top") geo.translate(0, 0, -sz / 2);
    ensureCSGGeometry(geo);
    const m = this.M(mat);
    const mesh = new THREE.Mesh(geo, m);
    mesh.name = name;
    mesh.position.set(loc[0], loc[1], loc[2]);
    this._castReceive(mesh, true, true);
    return this._link(mesh);
  }

  cyl(name, r, h, loc, mat, opts = {}) {
    const { axis = "Z", verts = 32, origin = "bottom", r2 = null } = opts;
    const geo = new THREE.CylinderGeometry(r2 === null ? r : r2, r, h, verts);
    // CylinderGeometry is Y-axis; rotate +90 deg around X to align with Z-axis
    geo.rotateX(Math.PI / 2);
    if (origin === "bottom") geo.translate(0, 0, h / 2);
    ensureCSGGeometry(geo);
    const mesh = new THREE.Mesh(geo, this.M(mat));
    mesh.name = name;
    mesh.position.set(loc[0], loc[1], loc[2]);
    if (axis === "X") mesh.rotation.y = Math.PI / 2;
    else if (axis === "Y") mesh.rotation.x = -Math.PI / 2;
    this._castReceive(mesh, true, true);
    return this._link(mesh);
  }

  sphere(name, r, loc, mat, opts = {}) {
    const { squash = 1.0, noise = 0.0, seg = 24 } = opts;
    const geo = new THREE.SphereGeometry(r, seg, Math.max(8, Math.floor(seg / 2)));
    geo.rotateX(Math.PI / 2);
    if (squash !== 1.0 || noise > 0) {
      let hash = 0;
      for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
      const rr = mulberry32(hash & 0xffff);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i) * squash;
        if (noise > 0) {
          const f = 1 + noise * (rr() - 0.5);
          x *= f;
          y *= f;
          z *= f;
        }
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
    ensureCSGGeometry(geo);
    const mesh = new THREE.Mesh(geo, this.M(mat));
    mesh.name = name;
    mesh.position.set(loc[0], loc[1], loc[2]);
    this._castReceive(mesh, true, true);
    return this._link(mesh);
  }

  prism(name, profile, depth, loc, mat, opts = {}) {
    const { axis = "Y" } = opts;
    const shape = new THREE.Shape();
    profile.forEach(([u, z], i) => {
      if (i === 0) shape.moveTo(u, z);
      else shape.lineTo(u, z);
    });
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 1,
    });
    // ExtrudeGeometry extrudes in +Z over (x, y). Map (u, z_prof, ext_z) -> (u, ext_z, z_prof)
    geo.rotateX(Math.PI / 2);
    // After rotateX(+90): (x, y, z) -> (x, -z, y). Shift Y by +depth so it spans [0, depth]
    geo.translate(0, depth, 0);
    geo.computeVertexNormals();
    ensureCSGGeometry(geo);
    const mesh = new THREE.Mesh(geo, this.M(mat));
    mesh.name = name;
    mesh.position.set(loc[0], loc[1], loc[2]);
    if (axis === "X") mesh.rotation.z = -Math.PI / 2;
    this._castReceive(mesh, true, true);
    return this._link(mesh);
  }

  pipe(name, points, r, mat = "pvc", opts = {}) {
    const { t0 = null, t1 = null, radialSeg = 14, tubularSeg = 48 } = opts;
    const vecs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vecs, false, "catmullrom", 0.15);
    const geo = new THREE.TubeGeometry(curve, tubularSeg, r, radialSeg, false);
    ensureCSGGeometry(geo);
    const mesh = new THREE.Mesh(geo, this.M(mat));
    mesh.name = name;
    this._castReceive(mesh, true, true);
    this._link(mesh);
    if (t0 !== null && t1 !== null) {
      const maxIndex = geo.index ? geo.index.count : geo.attributes.position.count;
      const ringSize = (radialSeg + 1) * 6;
      this.hide_until(mesh, t0);
      this._tracks.push((t) => {
        const s = ease((t - t0) / Math.max(0.001, t1 - t0), "inout");
        const count = Math.floor((s * tubularSeg) / tubularSeg * maxIndex);
        const snapped = Math.min(maxIndex, Math.max(0, Math.floor(count / ringSize) * ringSize));
        geo.setDrawRange(0, t >= t1 ? maxIndex : snapped);
      });
    }
    return mesh;
  }

  arrow_mesh(name, length = 1.0, width = 0.32, mat = "arrow") {
    const w = width;
    const hl = Math.min(0.45 * length, width * 1.4);
    const sl = length - hl;
    const prof = [
      [-w * 0.3, 0],
      [w * 0.3, 0],
      [w * 0.3, sl],
      [w * 0.75, sl],
      [0, length],
      [-w * 0.75, sl],
      [-w * 0.3, sl],
    ];
    const t = w * 0.35;
    const ob = this.prism(name, prof, t, [0, -t / 2, 0], mat);
    ob.traverse((c) => {
      if (c.isMesh) c.castShadow = false;
    });
    return ob;
  }

  instance(asset, loc, scale = 1.0, rot_z = 0.0, name = null) {
    const grp = new THREE.Group();
    grp.name = name || asset;
    grp.position.set(loc[0], loc[1], loc[2]);
    grp.scale.set(scale, scale, scale);
    grp.rotation.z = rot_z;

    if (this._loadedModels[asset]) {
      const clone = this._loadedModels[asset].clone(true);
      // GLTF is Y-up; rotate +90 around X to sit Z-up inside worldRoot
      clone.rotation.x = Math.PI / 2;
      grp.add(clone);
    } else {
      grp.add(this._proceduralAsset(asset, grp.name));
    }
    this._castReceive(grp, true, true);
    return this._link(grp);
  }

  _proceduralAsset(asset, seedName) {
    const g = new THREE.Group();
    let h = 0;
    for (let i = 0; i < seedName.length; i++) h = (h * 33 + seedName.charCodeAt(i)) | 0;
    const rr = mulberry32(h & 0xffff);

    if (asset === "island_tree_01" || asset === "tree_small_02") {
      const ht = asset === "island_tree_01" ? 3.2 : 2.2;
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.24, ht, 10).rotateX(Math.PI / 2).translate(0, 0, ht / 2),
        this.M("wood")
      );
      g.add(trunk);
      const leafMat = this.flat("tree_leaf_" + asset, [0.16, 0.44, 0.12], { rough: 0.82 });
      const blobs = [
        [0, 0, ht + 0.85, 1.35],
        [-0.85, 0.3, ht + 0.35, 0.95],
        [0.85, -0.25, ht + 0.4, 0.95],
        [0.15, 0.8, ht + 0.45, 0.9],
        [-0.3, -0.65, ht + 0.5, 0.85],
      ];
      for (const [bx, by, bz, br] of blobs) {
        const cGeo = new THREE.IcosahedronGeometry(br, 2);
        const pos = cGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
          const n = 0.88 + 0.22 * Math.sin(vx * 3.1 + vy * 2.7 + bz) * Math.cos(vz * 3.3);
          pos.setXYZ(i, vx * n, vy * n, vz * n);
        }
        cGeo.computeVertexNormals();
        const crown = new THREE.Mesh(cGeo, leafMat);
        crown.position.set(bx, by, bz);
        g.add(crown);
      }
    } else if (asset.startsWith("shrub")) {
      const sMat = this.flat("shrub_leaf", [0.14, 0.38, 0.11], { rough: 0.84 });
      for (let i = 0; i < 4; i++) {
        const bGeo = new THREE.IcosahedronGeometry(0.55 + rr() * 0.25, 2);
        const pos = bGeo.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
          const n = 0.88 + 0.2 * Math.sin(vx * 4.2 + i) * Math.cos(vy * 3.9 + vz * 2.1);
          pos.setXYZ(k, vx * n, vy * n, vz * n);
        }
        bGeo.computeVertexNormals();
        const b = new THREE.Mesh(bGeo, sMat);
        b.position.set((rr() - 0.5) * 0.9, (rr() - 0.5) * 0.6, 0.45);
        g.add(b);
      }
    } else if (asset === "rock_09" || asset === "rock_moss_set_01") {
      // Match Poly Haven real-world scales: rock_09 ~0.14m pebble, rock_moss_set_01 ~8m rock cluster
      const count = asset === "rock_moss_set_01" ? 11 : 1;
      for (let i = 0; i < count; i++) {
        const rad = asset === "rock_moss_set_01" ? 1.0 + rr() * 1.15 : 0.07;
        const geo = new THREE.IcosahedronGeometry(rad, 1);
        const pos = geo.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
          const n = 0.82 + 0.28 * Math.sin(vx * 2.4 + i * 1.7) * Math.cos(vy * 2.9 - vz * 2.1);
          pos.setXYZ(k, vx * n, vy * n, vz * n * 0.62);
        }
        geo.computeVertexNormals();
        const r = new THREE.Mesh(geo, this.M("rock"));
        if (count > 1) {
          r.position.set((rr() - 0.5) * 5.8, (rr() - 0.5) * 3.8, rad * 0.32);
        }
        g.add(r);
      }
    } else if (asset === "grass_medium_01" || asset === "nettle_plant") {
      const bladeMat = this.flat("clump_leaf", [0.18, 0.46, 0.13], { rough: 0.7, doubleSide: true });
      for (let i = 0; i < 14; i++) {
        const x = (rr() - 0.5) * 1.2;
        const y = (rr() - 0.5) * 0.4;
        const hgt = 0.35 + rr() * 0.35;
        const blade = new THREE.Mesh(
          new THREE.ConeGeometry(0.06, hgt, 4).rotateX(Math.PI / 2).translate(0, 0, hgt / 2),
          bladeMat
        );
        blade.position.set(x, y, 0);
        blade.rotation.set((rr() - 0.5) * 0.5, (rr() - 0.5) * 0.5, rr() * Math.PI);
        g.add(blade);
      }
    } else if (asset === "garden_gnome") {
      const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.24, 12).rotateX(Math.PI / 2).translate(0, 0, 0.12), this.M("blue_plastic"));
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), this.flat("skin", [0.95, 0.76, 0.64]));
      head.position.z = 0.29;
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.22, 12).rotateX(Math.PI / 2).translate(0, 0, 0.43), this.M("red"));
      g.add(coat, head, hat);
    } else if (asset === "planter_pot_clay" || asset === "potted_plant_01") {
      const clay = this.flat("terracotta", [0.68, 0.34, 0.2], { rough: 0.8 });
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.42, 16).rotateX(Math.PI / 2).translate(0, 0, 0.21), clay);
      g.add(pot);
      if (asset === "potted_plant_01") {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), this.M("leaf"));
        bush.position.z = 0.52;
        g.add(bush);
      }
    } else if (asset === "outdoor_table_chair_set_01") {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.05, 18).rotateX(Math.PI / 2).translate(0, 0, 0.74), this.M("wood"));
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.72, 10).rotateX(Math.PI / 2).translate(0, 0, 0.36), this.M("steel"));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.03, 14).rotateX(Math.PI / 2).translate(0, 0, 0.015), this.M("steel"));
      g.add(top, leg, base);
      for (const sx of [-0.85, 0.85]) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.05), this.M("wood"));
        seat.position.set(sx, 0, 0.44);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.45), this.M("wood"));
        back.position.set(sx + (sx > 0 ? 0.2 : -0.2), 0, 0.67);
        g.add(seat, back);
        for (const lx of [-0.18, 0.18]) {
          for (const ly of [-0.18, 0.18]) {
            const cLeg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.44), this.M("steel"));
            cLeg.position.set(sx + lx, ly, 0.22);
            g.add(cLeg);
          }
        }
      }
    }
    return g;
  }

  // ------------------------------------------------------------------ the yard set

  yard(opts = {}) {
    const {
      house = true,
      props = true,
      block = [30.0, 16.0, 16.0],
      neighbours = true,
      style = "classic",
    } = opts;
    const [w, d, h] = block;
    // Soil block with multi-material: index 0..5 are box faces (+x, -x, +y, -y, +z, -z).
    const geo = new THREE.BoxGeometry(w, d, h);
    geo.translate(0, 0, h / 2);
    ensureCSGGeometry(geo);
    const mats = [
      this.M("soil"),
      this.M("soil"),
      this.M("soil"),
      this.M("soil"),
      this.M("grass"), // +Z top face
      this.M("soil"),
    ];
    this.SOIL = new THREE.Mesh(geo, mats);
    this.SOIL.name = "soil_block";
    this.SOIL.position.set(0, d / 2, -h);
    this._castReceive(this.SOIL, true, true);
    this._link(this.SOIL);

    // Endless lawn around and behind the block
    this.box("lawn", [220, 160, 0.2], [0, d + 80 - 0.01, -0.2 - 0.004], "grass");
    this.box("lawn_left", [95, d, 0.2], [-w / 2 - 47.5, d / 2, -0.2 - 0.004], "grass");
    this.box("lawn_right", [95, d, 0.2], [w / 2 + 47.5, d / 2, -0.2 - 0.004], "grass");

    if (style === "modern_id") {
      if (house) this.modern_house_at([0.5, 9.6, 0], { w: 11.6, d: 7.4, name: "house" });
      if (neighbours) {
        this.modern_house_at([-17.2, 15.0, 0], {
          w: 9.2,
          d: 6.8,
          wall: [0.9, 0.88, 0.83],
          accent: [0.22, 0.23, 0.25],
          name: "nb1",
        });
        this.modern_house_at([17.6, 15.8, 0], {
          w: 9.8,
          d: 6.8,
          wall: [0.85, 0.88, 0.84],
          accent: [0.55, 0.36, 0.24],
          name: "nb2",
        });
      }
      this.modern_fence(-13.5, 13.5, d - 0.5);
      if (props) this.dress_yard_modern();
      return this.SOIL;
    }

    if (house) {
      this.house_at([0.6, 9.8, 0], { w: 11.5, d: 7.5 });
    }
    if (neighbours) {
      this.house_at([-17.5, 15.5, 0], {
        w: 9.5,
        d: 7,
        wall: [0.92, 0.88, 0.8],
        shutters: [0.2, 0.3, 0.25],
        name: "nb1",
      });
      this.house_at([18.0, 16.5, 0], {
        w: 10,
        d: 7,
        wall: [0.86, 0.86, 0.9],
        shutters: [0.45, 0.15, 0.12],
        name: "nb2",
      });
    }
    this.fence(-13, 13, d - 0.6);
    if (props) this.dress_yard();
    return this.SOIL;
  }

  modern_house_at(loc, opts = {}) {
    const {
      w = 11.6,
      d = 7.4,
      wall = [0.95, 0.94, 0.92],
      accent = [0.2, 0.21, 0.24],
      name = "house",
    } = opts;
    const [x0, y0, z0] = loc;
    const h1 = 3.1;
    const h2 = 3.0;
    const wallMat = this.tex_mat(`${name}_wall`, "plastered_wall", 2.5, { tint: wall });
    const darkMat = this.flat(`${name}_dark`, accent, { rough: 0.65 });
    const slateRoof = this.flat(`${name}_roof_m`, [0.16, 0.18, 0.21], { rough: 0.55 });
    const aluMat = this.flat(`${name}_alu`, [0.1, 0.11, 0.13], { rough: 0.35, metal: 0.7 });
    const warmWood = this.tex_mat(`${name}_wood_ac`, "dark_wooden_planks", 1.5, { tint: [1.1, 0.85, 0.65] });

    // Massa bangunan lantai 1 (penuh) & lantai 2 (asimetris kantilever modern)
    this.box(`${name}_plinth`, [w + 0.12, d + 0.12, 0.35], [x0, y0 + d / 2, z0 - 0.05], "concrete");
    this.box(`${name}_b1`, [w, d, h1], [x0, y0 + d / 2, z0 + 0.3], wallMat);
    // Blok batu alam di sayap kiri lantai 1
    this.box(`${name}_stone`, [w * 0.34, 0.14, h1], [x0 - w * 0.33, y0 - 0.04, z0 + 0.3], darkMat);
    // Lantai 2 bergeser ke kanan dengan kisi kayu + overhang beton
    const w2 = w * 0.76;
    const x2 = x0 + w * 0.1;
    this.box(`${name}_b2`, [w2, d - 0.3, h2], [x2, y0 + d / 2 + 0.15, z0 + 0.3 + h1], wallMat);
    // Dek atap beton & kisi kayu vertikal di lantai 2 kiri
    this.box(`${name}_slab_mid`, [w + 0.6, d + 0.6, 0.22], [x0, y0 + d / 2 - 0.15, z0 + 0.3 + h1 - 0.1], darkMat);
    for (let k = 0; k < 7; k++) {
      this.box(`${name}_slat_${k}`, [0.09, 0.12, h2 - 0.2], [x2 - w2 * 0.44 + k * 0.22, y0 - 0.02, z0 + 0.3 + h1 + 0.1], warmWood);
    }
    // Sayap kiri lantai 2: balkon datar dengan pagar kaca
    this.box(`${name}_balc_glass`, [w * 0.24, 0.04, 1.05], [x0 - w * 0.36, y0 - 0.18, z0 + 0.3 + h1 + 0.1], "glass");
    this.box(`${name}_balc_rail`, [w * 0.24, 0.06, 0.05], [x0 - w * 0.36, y0 - 0.18, z0 + 0.3 + h1 + 1.15], aluMat);

    // Atap miring modern (mono-pitch / limasan rendah) warna gelap
    const top2 = z0 + 0.3 + h1 + h2;
    const roofProf = [
      [-d / 2 - 0.5, top2 - 0.05],
      [d / 2 + 0.5, top2 + 1.35],
      [d / 2 + 0.5, top2 + 1.15],
      [-d / 2 - 0.5, top2 - 0.25],
    ];
    this.prism(`${name}_roof`, roofProf, w2 + 1.1, [x2 - (w2 + 1.1) / 2, y0 + d / 2, 0], slateRoof, { axis: "X" });
    this.box(`${name}_fascia`, [w2 + 1.14, 0.1, 0.24], [x2, y0 - 0.52, top2 - 0.26], darkMat);

    // Kanopi teras datar kayu & baja di lantai 1
    this.box(`${name}_canopy`, [5.2, 1.8, 0.14], [x0 + 0.5, y0 - 0.85, z0 + 2.85], darkMat);
    this.box(`${name}_canopy_wood`, [5.0, 1.65, 0.04], [x0 + 0.5, y0 - 0.85, z0 + 2.8], warmWood);
    for (const px of [x0 - 1.95, x0 + 2.95]) {
      this.box(`${name}_cpost_${px}`, [0.12, 0.12, 2.55], [px, y0 - 1.65, z0 + 0.3], aluMat);
    }

    // Pintu kaca geser lebar + jendela minimalis tinggi aluminium hitam
    this._modernOpening(`${name}_door`, [x0 + 0.6, y0, z0 + 0.3], 3.2, 2.4, aluMat);
    this._modernOpening(`${name}_w1_l`, [x0 - w * 0.33, y0, z0 + 0.9], 1.3, 1.8, aluMat);
    this._modernOpening(`${name}_w1_r`, [x0 + w * 0.36, y0, z0 + 0.9], 1.4, 1.8, aluMat);
    this._modernOpening(`${name}_w2_c`, [x2 + 0.1, y0 - 0.02, z0 + 0.3 + h1 + 0.55], 2.2, 1.9, aluMat);
    this._modernOpening(`${name}_w2_r`, [x2 + w2 * 0.32, y0 - 0.02, z0 + 0.3 + h1 + 0.55], 1.5, 1.9, aluMat);

    // Lampu dinding teras hangat
    const sconceMat = this.flat(`${name}_sconce`, [1.0, 0.85, 0.55], { emit: 1.5 });
    for (const sx of [x0 - 1.25, x0 + 2.45]) {
      this.box(`${name}_lamp_${sx}`, [0.12, 0.08, 0.24], [sx, y0 - 0.06, z0 + 2.05], sconceMat);
    }
  }

  _modernOpening(name, loc, ww, wh, frameMat) {
    const [x, y, z] = loc;
    this.box(`${name}_glass`, [ww, 0.03, wh], [x, y - 0.02, z], "glass");
    const t = 0.07;
    this.box(`${name}_ft`, [ww + t, 0.09, t], [x, y - 0.04, z + wh], frameMat);
    this.box(`${name}_fb`, [ww + t, 0.09, t], [x, y - 0.04, z], frameMat);
    this.box(`${name}_fl`, [t, 0.09, wh], [x - ww / 2, y - 0.04, z], frameMat);
    this.box(`${name}_fr`, [t, 0.09, wh], [x + ww / 2, y - 0.04, z], frameMat);
    this.box(`${name}_fm`, [t * 0.8, 0.09, wh], [x, y - 0.04, z], frameMat);
  }

  modern_fence(x0, x1, y) {
    const darkWall = this.flat("fence_wall_m", [0.24, 0.25, 0.27], { rough: 0.82 });
    const slatWood = this.tex_mat("fence_slat_w", "dark_wooden_planks", 1.2, { tint: [1.05, 0.8, 0.58] });
    // Tembok bawah minimalis + panel kisi kayu di atas
    this.box("mfence_base", [x1 - x0, 0.16, 0.75], [(x0 + x1) / 2, y, -0.02], darkWall);
    const n = Math.floor((x1 - x0) / 0.24);
    for (let i = 0; i < n; i++) {
      this.box(`mfence_s_${i}`, [0.08, 0.04, 1.1], [x0 + 0.12 + i * 0.24, y, 0.73], slatWood);
    }
    this.box("mfence_top", [x1 - x0, 0.1, 0.06], [(x0 + x1) / 2, y, 1.83], darkWall);
  }

  dress_yard_modern() {
    // Dek kayu teras modern + batu pijakan + pohon tropis + lounge kursi santai + lampu taman
    const warmWood = this.tex_mat("deck_wood", "dark_wooden_planks", 1.5, { tint: [1.12, 0.88, 0.68] });
    const darkMetal = this.flat("patio_metal", [0.12, 0.13, 0.15], { rough: 0.4, metal: 0.7 });
    const cushion = this.flat("patio_cushion", [0.92, 0.9, 0.86], { rough: 0.85 });

    this.box("modern_deck", [8.8, 2.8, 0.1], [0.6, 8.2, -0.04], warmWood);
    // Sofa santai luar ruang + meja batu di dek
    this.box("lounge_base", [2.1, 0.85, 0.28], [-1.7, 8.2, 0.06], darkMetal);
    this.box("lounge_seat", [2.0, 0.8, 0.14], [-1.7, 8.2, 0.34], cushion);
    this.box("lounge_back", [2.0, 0.18, 0.42], [-1.7, 8.55, 0.48], cushion);
    this.cyl("lounge_table", 0.48, 0.36, [0.3, 7.9, 0.06], "concrete", { verts: 24 });

    // Batu pijakan (stepping stones) di rumput kanan
    for (let i = 0; i < 4; i++) {
      this.box(`step_stone_${i}`, [0.75, 0.42, 0.04], [4.2, 5.0 + i * 0.75, -0.01], "concrete");
    }

    // Pot modern gelap & tanaman tropis
    for (const [px, py] of [[3.8, 8.4], [5.1, 8.4], [-4.6, 7.4]]) {
      this.box(`mod_pot_${px}`, [0.5, 0.5, 0.48], [px, py, 0.06], darkMetal);
      this.instance("grass_medium_01", [px, py, 0.5], 0.42, 0.5, `mod_pl_${px}`);
    }

    // Lampu taman bollard modern di tepi halaman
    const bollardGlow = this.flat("bollard_glow", [1.0, 0.86, 0.55], { emit: 1.6 });
    for (const [bx, by] of [[-5.2, 3.2], [5.4, 3.6]]) {
      this.box(`bollard_post_${bx}`, [0.1, 0.1, 0.48], [bx, by, 0.0], darkMetal);
      this.box(`bollard_head_${bx}`, [0.11, 0.11, 0.1], [bx, by, 0.48], bollardGlow);
    }

    // Pohon tropis di kiri & kanan halaman (tanpa garden_gnome)
    this.instance("island_tree_01", [-8.2, 6.8, 0], 1.15, 0.7);
    this.instance("tree_small_02", [8.5, 7.8, 0], 1.65, 1.4);
    this.instance("tree_small_02", [-12.2, 13.5, 0], 1.35, 2.3);
    this.instance("island_tree_01", [12.4, 14.2, 0], 0.95, 1.8);
    this.instance("shrub_02", [-9.2, 14.4, 0], 0.85, 0.2);
    this.instance("shrub_02", [9.2, 14.4, 0], 0.85, 2.9);
  }

  house_at(loc, opts = {}) {
    const {
      w = 11.0,
      d = 7.5,
      floors = 2,
      wall = null,
      shutters = [0.12, 0.28, 0.6],
      name = "house",
    } = opts;
    const [x0, y0, z0] = loc;
    const fh = 2.9;
    const h = floors * fh + 0.3;
    const wallMat =
      wall === null
        ? this.M("plaster")
        : this.tex_mat(name + "_plaster", "plastered_wall", 2.5, { tint: wall });
    const shMat =
      name === "house"
        ? this.M("shutter")
        : this.flat(name + "_shutter", shutters, { rough: 0.5 });

    this.box(name + "_walls", [w, d, h], [x0, y0 + d / 2, z0], wallMat);
    this.box(name + "_plinth", [w + 0.08, d + 0.08, 0.45], [x0, y0 + d / 2, z0 - 0.05], "concrete");

    // Gable roof extruded along X
    const ov = 0.45;
    const rise = 2.7;
    const rw = w + 2 * ov;
    const rd = d + 2 * ov;
    const top = z0 + h;
    const roofProf = [
      [-rd / 2, top - 0.25],
      [0, top + rise],
      [rd / 2, top - 0.25],
      [rd / 2, top - 0.43],
      [0, top + rise - 0.18],
      [-rd / 2, top - 0.43],
    ];
    this.prism(name + "_roof", roofProf, rw, [x0 - rw / 2, y0 + d / 2, 0], "roof", { axis: "X" });
    // Gable triangles
    const gableProf = [
      [-d / 2, top],
      [d / 2, top],
      [0, top + rise - 0.2],
    ];
    this.prism(name + "_gables", gableProf, w, [x0 - w / 2, y0 + d / 2, 0], wallMat, { axis: "X" });

    this.box(name + "_fascia", [rw, 0.06, 0.22], [x0, y0 - ov + 0.02, top - 0.42], "trim");
    this.cyl(name + "_gutter", 0.07, rw, [x0 - rw / 2, y0 - ov - 0.04, top - 0.36], "trim", {
      axis: "X",
    });
    this.box(name + "_chimney", [0.8, 0.8, 2.6], [x0 + w * 0.3, y0 + d * 0.62, top + 0.6], "brick");
    this.box(name + "_chimcap", [0.95, 0.95, 0.12], [x0 + w * 0.3, y0 + d * 0.62, top + 3.2], "concrete");

    const cols = [-0.36, -0.12, 0.12, 0.36];
    for (let fl = 0; fl < floors; fl++) {
      const zc = z0 + 0.3 + fl * fh + (fl ? 1.55 : 1.45);
      cols.forEach((cx, i) => {
        if (fl === 0 && (i === 1 || i === 2)) return;
        this._window(name + `_w${fl}${i}`, [x0 + cx * w, y0, zc], 1.15, 1.45, shMat);
      });
      if (fl === 0) {
        this._door(name + "_door", [x0, y0, z0 + 0.3], 2.4, 2.2);
      }
    }
  }

  _window(name, c, ww, wh, shMat) {
    const [x, y, z] = c;
    this.box(name + "_glass", [ww, 0.02, wh], [x, y - 0.02, z - wh / 2], "glass");
    const t = 0.08;
    const bars = [
      [0, wh / 2, ww + t, t],
      [0, -wh / 2, ww + t, t],
      [-ww / 2, 0, t, wh],
      [ww / 2, 0, t, wh],
      [0, 0, ww, t * 0.6],
      [0, 0, t * 0.6, wh],
    ];
    bars.forEach(([dx, dz, sx, sz], i) => {
      this.box(`${name}_f${i}`, [sx, 0.1, sz], [x + dx, y - 0.04, z + dz - sz / 2], "trim");
    });
    this.box(name + "_sill", [ww + 0.25, 0.22, 0.07], [x, y - 0.1, z - wh / 2 - 0.1], "trim");
    for (const s of [-1, 1]) {
      this.box(
        name + `_sh${s > 0 ? "r" : "l"}`,
        [ww * 0.48, 0.06, wh + 0.05],
        [x + s * (ww / 2 + ww * 0.26), y - 0.06, z - wh / 2 - 0.02],
        shMat
      );
    }
  }

  _door(name, c, ww, wh) {
    const [x, y, z] = c;
    this.box(name + "_glass", [ww, 0.02, wh], [x, y - 0.02, z], "glass");
    const t = 0.09;
    [
      [-ww / 2, t],
      [ww / 2, t],
      [0, t * 0.7],
    ].forEach(([dx, sx], i) => {
      this.box(`${name}_f${i}`, [sx, 0.1, wh], [x + dx, y - 0.04, z], "trim");
    });
    this.box(name + "_top", [ww + t, 0.1, t], [x, y - 0.04, z + wh], "trim");
    this.box(name + "_canopy", [ww + 1.4, 1.1, 0.1], [x, y - 0.55, z + wh + 0.35], "trim");
    for (const s of [-1, 1]) {
      this.box(name + `_post${s}`, [0.1, 0.1, wh + 0.35], [x + s * (ww / 2 + 0.6), y - 1.05, z], "trim");
    }
  }

  fence(x0, x1, y) {
    const n = Math.floor((x1 - x0) / 0.16);
    for (let i = 0; i < n; i++) {
      const x = x0 + i * 0.16;
      const hgt = 1.75 + 0.03 * Math.sin(i * 1.7);
      this.box(`fence_${i}`, [0.145, 0.03, hgt], [x, y, -0.02], "wood");
    }
    for (const zz of [0.35, 1.45]) {
      this.box(`fence_rail_${zz}`, [x1 - x0, 0.06, 0.09], [(x0 + x1) / 2, y + 0.05, zz], "wood");
    }
  }

  dress_yard() {
    this.instance("island_tree_01", [-7.6, 7.2, 0], 1.0, 0.4);
    this.instance("tree_small_02", [8.2, 8.6, 0], 1.7, 1.2);
    this.instance("tree_small_02", [-12.5, 13.0, 0], 1.4, 2.6);
    this.instance("island_tree_01", [12.5, 14.5, 0], 0.9, 2.0);
    this.instance("shrub_02", [-9.5, 14.2, 0], 0.8, 0.0);
    this.instance("shrub_02", [9.0, 14.2, 0], 0.8, 3.14);
    this.box("patio", [8.5, 2.6, 0.08], [0.6, 8.4, -0.04], "pavers");
    this.instance("outdoor_table_chair_set_01", [-2.2, 8.3, 0.04], 1.0, 0.3);
    this.instance("planter_pot_clay", [3.8, 8.6, 0.04], 1.3, 0);
    this.instance("potted_plant_01", [5.2, 8.7, 0.04], 1.2, 0.5);
    this.instance("garden_gnome", [-4.6, 2.4, 0], 1.8, 0.4);
  }

  // ------------------------------------------------------------------ CSG cuts & organic pits

  _addCSG(target, cutter, op) {
    this._csgOps.push({ target, cutter, op });
  }

  hole(name, shape, loc = [0, 0, 0], t0 = null, t1 = null, extra = null) {
    let c;
    let zMin = -1.5;
    if (shape[0] === "box") {
      const [sx, sy, sz] = shape[1];
      zMin = loc[2] - sz;
      c = this.box(name, [sx, sy + 1.0, sz + 1.0], [loc[0], loc[1] + (sy - 1.0) / 2, loc[2] + 1.0], "soil", {
        origin: "top",
      });
    } else {
      const [, prof, depth] = shape;
      zMin = Math.min(...prof.map(([, z]) => z)) + loc[2];
      c = this.prism(name, prof, depth + 1.0, [loc[0], loc[1] - 1.0, loc[2]], "soil");
    }
    c.visible = false;
    this._addCSG(this.SOIL, c, SUBTRACTION);
    if (t0 !== null && t1 !== null) {
      this.dig(c, t0, t1, { ...(extra || {}), zMin });
    }
    return c;
  }

  blob(cx, cy, rx, ry, wobble = 0.07, n = 72, seed = 3) {
    const rr = mulberry32(seed);
    const harm = [2, 3, 5].map((k) => [k, (rr() * 2 - 1) * wobble, rr() * 6.28]);
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      let f = 1;
      for (const [k, w, ph] of harm) f += w * Math.sin(k * a + ph);
      out.push([cx + rx * f * Math.cos(a), cy + ry * f * Math.sin(a)]);
    }
    return out;
  }

  _center(outline) {
    const sx = outline.reduce((a, p) => a + p[0], 0);
    const sy = outline.reduce((a, p) => a + p[1], 0);
    return [sx / outline.length, sy / outline.length];
  }

  loft(name, outline, levels, mat, grow = 0.0) {
    const [cx, cy] = this._center(outline);
    const n = outline.length;
    const rings = levels.map(([sc, z]) =>
      outline.map(([x, y]) => {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy) || 1.0;
        const k = sc + grow / r;
        return [cx + dx * k, cy + dy * k, z - (z < 0.9 ? grow : 0.0)];
      })
    );

    const positions = [];
    const pushTri = (a, b, c) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };

    // Side quads between adjacent rings
    for (let r = 0; r < rings.length - 1; r++) {
      const ra = rings[r];
      const rb = rings[r + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        pushTri(ra[i], rb[i], rb[j]);
        pushTri(ra[i], rb[j], ra[j]);
      }
    }
    // Top cap (fan from centroid)
    const topCenter = [cx, cy, rings[0][0][2]];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pushTri(topCenter, rings[0][i], rings[0][j]);
    }
    // Bottom cap
    const bot = rings[rings.length - 1];
    const botCenter = [cx, cy, bot[0][2]];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pushTri(botCenter, bot[j], bot[i]);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    ensureCSGGeometry(geo);
    const mesh = new THREE.Mesh(geo, this.M(mat));
    mesh.name = name;
    this._castReceive(mesh, true, true);
    return this._link(mesh);
  }

  behind_cut(ob) {
    if (!this._keepBox) {
      this._keepBox = this.box("_keep_behind_cut", [200, 100, 80], [0, 50, -40], "soil");
      this._keepBox.visible = false;
    }
    this._addCSG(ob, this._keepBox, INTERSECTION);
    return ob;
  }

  pit(name, outline, levels, t0 = null, t1 = null, extra = null) {
    const c = this.loft(name, outline, [[levels[0][0], 1.0], ...levels], "soil");
    c.visible = false;
    this._addCSG(this.SOIL, c, SUBTRACTION);
    const zMin = Math.min(...levels.map(([, z]) => z));
    if (t0 !== null && t1 !== null) {
      this.dig(c, t0, t1, { ...(extra || {}), zMin, outline, levels });
    }
    return c;
  }

  pit_shell(name, outline, levels, thick, mat, opts = {}) {
    const { inset = 0.0, top = 0.0, t = null, how = "drop" } = opts;
    const outer = this.loft(name, outline, [[levels[0][0], top], ...levels], mat, -inset);
    const inner = this.loft(
      name + "_in",
      outline,
      [[levels[0][0], top + 1.0], ...levels],
      mat,
      -(inset + thick)
    );
    inner.visible = false;
    this._addCSG(outer, inner, SUBTRACTION);
    this.behind_cut(outer);
    if (t !== null) this.appear(outer, t, how, 0.6, 3.0);
    return outer;
  }

  pit_liquid(name, outline, levels, mat, keys, opts = {}) {
    const { inset = 0.1, kind = "inout" } = opts;
    const baseMat = this.M(mat).clone();
    const capMat = this.M(mat).clone();
    capMat.clippingPlanes = [];
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), keys[0][1]);
    baseMat.clippingPlanes = [clipPlane];
    baseMat.clipShadows = false;

    const body = this.loft(name, outline, [[levels[0][0], 0.2], ...levels], baseMat, -inset);
    const shape = this.loft(name + "_shape", outline, [[levels[0][0], 0.2], ...levels], baseMat, -inset);
    shape.visible = false;
    this.behind_cut(body);

    // Water surface cap at y = surfaceZ(t) so top views show a clean glossy surface
    const [cx, cy] = this._center(outline);
    const local = outline.map(([x, y]) => [x - cx, y - cy]);
    const cap = this.loft(name + "_cap", local, [[1.0, 0.0], [0.99, -0.02]], capMat, -inset);
    cap.position.set(cx, cy, keys[0][1]);
    this.behind_cut(cap);
    this._ensureBase(body);
    this._ensureBase(cap);

    const evalHeightAt = (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 0; i < keys.length - 1; i++) {
        const [ta, za] = keys[i];
        const [tb, zb] = keys[i + 1];
        if (t <= tb) {
          const s = ease((t - ta) / Math.max(0.001, tb - ta), kind);
          return lerpNum(za, zb, s);
        }
      }
      return keys[keys.length - 1][1];
    };

    const scaleAtZ = (z) => {
      if (z >= levels[0][1]) return levels[0][0];
      for (let i = 0; i < levels.length - 1; i++) {
        const [s0, z0] = levels[i];
        const [s1, z1] = levels[i + 1];
        if (z >= z1) {
          const f = (z - z0) / (z1 - z0 || -1);
          return lerpNum(s0, s1, Math.max(0, Math.min(1, f)));
        }
      }
      return levels[levels.length - 1][0];
    };

    const zbFloor = Math.min(...levels.map(([, z]) => z)) + 0.01;
    this._tracks.push((t) => {
      const z = evalHeightAt(t);
      clipPlane.constant = z;
      const visible = z > zbFloor;
      body.userData._forceHidden = !visible;
      cap.userData._forceHidden = !visible;
      if (!visible) {
        body.visible = false;
        cap.visible = false;
      }
      cap.position.z = z;
      const sc = scaleAtZ(z);
      cap.scale.set(sc, sc, 1);
    });

    return [body, clipPlane, shape];
  }

  inset(profile, d) {
    const n = profile.length;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += profile[i][0] * profile[j][1] - profile[j][0] * profile[i][1];
    }
    const sgn = area > 0 ? 1 : -1;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p0 = new THREE.Vector2(...profile[(i - 1 + n) % n]);
      const p1 = new THREE.Vector2(...profile[i]);
      const p2 = new THREE.Vector2(...profile[(i + 1) % n]);
      const e1 = p1.clone().sub(p0).normalize();
      const e2 = p2.clone().sub(p1).normalize();
      const n1 = new THREE.Vector2(-e1.y, e1.x).multiplyScalar(sgn);
      const n2 = new THREE.Vector2(-e2.y, e2.x).multiplyScalar(sgn);
      let bis = n1.clone().add(n2);
      if (bis.lengthSq() < 1e-10) bis = n1.clone();
      bis.normalize();
      const k = d / Math.max(0.2, bis.dot(n1));
      const q = p1.add(bis.multiplyScalar(k));
      out.push([q.x, q.y]);
    }
    return out;
  }

  solid(name, profile, y0, y1, mat) {
    return this.prism(name, profile, y1 - y0, [0, y0, 0], mat);
  }

  lining(name, profile, y1, thick, mat, opts = {}) {
    const { top = 0.0, t = null, how = "drop" } = opts;
    const outer = profile.map(([u, z]) => [u, Math.min(z, top)]);
    const inner = this.inset(profile, thick).map(([u, z]) => [u, z < top - 1e-6 ? z : top + 1.0]);
    const o = this.solid(name, outer, 0.0, y1, mat);
    const cutter = this.solid(name + "_in", inner, -0.5, y1 - thick, mat);
    cutter.visible = false;
    this._addCSG(o, cutter, SUBTRACTION);
    if (t !== null) this.appear(o, t, how, 0.6, 3.0);
    return o;
  }

  liquid(name, profile, y1, mat, keys, opts = {}) {
    const { kind = "inout" } = opts;
    const zs = profile.map(([, z]) => z);
    const zb = Math.min(...zs) - 0.05;
    const top = Math.max(...zs);
    const baseMat = this.M(mat).clone();
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), keys[0][1]);
    baseMat.clippingPlanes = [clipPlane];
    const body = this.solid(
      name,
      profile.map(([u, z]) => [u, z < top - 1e-6 ? z : top + 1.0]),
      0.0,
      y1,
      baseMat
    );
    this._ensureBase(body);
    this._tracks.push((t) => {
      let z = keys[0][1];
      if (t > keys[0][0]) {
        z = keys[keys.length - 1][1];
        for (let i = 0; i < keys.length - 1; i++) {
          const [ta, za] = keys[i];
          const [tb, zb2] = keys[i + 1];
          if (t <= tb) {
            z = lerpNum(za, zb2, ease((t - ta) / Math.max(0.001, tb - ta), kind));
            break;
          }
        }
      }
      clipPlane.constant = z;
      const vis = z > zb + 0.02;
      body.userData._forceHidden = !vis;
      if (!vis) body.visible = false;
    });
    return [body, clipPlane];
  }

  chunks(name, region, t, opts = {}) {
    const { n = 10, mat = "soil", size = 0.35, fall = 1.5, dur = 0.9 } = opts;
    const [[x0, x1], [y0, y1], [z0, z1]] = region;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = [x0 + (x1 - x0) * this.rng(), y0 + (y1 - y0) * this.rng(), z0 + (z1 - z0) * this.rng()];
      const sz = [0, 1, 2].map(() => size * (0.6 + 0.8 * this.rng()));
      const c = this.box(`${name}_${i}`, sz, p, mat, { origin: "center" });
      const st = t + 0.35 * this.rng();
      this.hide_until(c, st);
      const spin = [(this.rng() - 0.5) * 5, (this.rng() - 0.5) * 5, (this.rng() - 0.5) * 5];
      const drop = fall * (0.7 + 0.6 * this.rng());
      this._tracks.push((now) => {
        if (now < st) return;
        const s = Math.min(1, Math.max(0, (now - st) / dur));
        c.position.set(p[0], p[1], p[2] - drop * s * s);
        c.rotation.set(spin[0] * s, spin[1] * s, spin[2] * s);
      });
      out.push(c);
    }
    return out;
  }

  sun() {
    return this._sun;
  }

  pit_cap(name, outline, z_top, thick, mat, grow = -0.1) {
    const [cx, cy] = this._center(outline);
    const local = outline.map(([x, y]) => [x - cx, y - cy]);
    const ob = this.loft(name, local, [[1.0, 0.0], [0.985, -thick]], mat, grow);
    ob.position.set(cx, cy, z_top);
    this.behind_cut(ob);
    return ob;
  }

  inside(outline, scale = 0.75, n = 8, min_gap = 0.7, seed = 5, y_min = 0.25) {
    const [cx, cy] = this._center(outline);
    const rr = mulberry32(seed);
    const poly = outline.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale]);
    const within = (px, py) => {
      let c = false;
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        if ((y1 > py) !== (y2 > py) && px < ((x2 - x1) * (py - y1)) / (y2 - y1 + 1e-12) + x1) {
          c = !c;
        }
      }
      return c;
    };
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.max(Math.min(...ys), y_min);
    const maxY = Math.max(...ys);
    const pts = [];
    for (let tries = 0; tries < 4000 && pts.length < n; tries++) {
      const px = minX + (maxX - minX) * rr();
      const py = minY + (maxY - minY) * rr();
      if (within(px, py) && pts.every(([a, b]) => Math.hypot(px - a, py - b) >= min_gap)) {
        pts.push([px, py]);
      }
    }
    return pts;
  }

  outline_points(outline, y_min = 0.08, every = 1) {
    return outline.filter((p, i) => p[1] >= y_min && i % every === 0);
  }

  clip_to(ob, shape) {
    this._addCSG(ob, shape, INTERSECTION);
    return ob;
  }

  gravel(name, region, opts = {}) {
    const { t = null, size = 0.045, how = "pop" } = opts;
    const [[x0, x1], [y0, y1], [z0, z1]] = region;
    const blk = this.box(name, [x1 - x0, y1 - y0, z1 - z0], [(x0 + x1) / 2, (y0 + y1) / 2, z0], "gravel");
    const stoneGeo = new THREE.IcosahedronGeometry(1.0, 1);
    const stoneMat = this.M("rock");
    const faceArea = (x1 - x0) * (z1 - z0);
    const topArea = (x1 - x0) * Math.min(0.6, y1 - y0);
    const n = Math.min(700, Math.floor(((faceArea + topArea) / (size * size)) * 1.1));
    const inst = new THREE.InstancedMesh(stoneGeo, stoneMat, n);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const sc = size * (0.6 + 0.8 * this.rng());
      let lx, ly, lz;
      if (this.rng() < faceArea / (faceArea + topArea)) {
        lx = x0 + (x1 - x0) * this.rng();
        ly = y0 + 0.01 + 0.02 * this.rng();
        lz = z0 + (z1 - z0) * this.rng();
      } else {
        lx = x0 + (x1 - x0) * this.rng();
        ly = y0 + Math.min(0.6, y1 - y0) * this.rng();
        lz = z1 + 0.01;
      }
      dummy.position.set(lx - blk.position.x, ly - blk.position.y, lz - blk.position.z);
      dummy.rotation.set(this.rng() * 6.3, this.rng() * 6.3, this.rng() * 6.3);
      dummy.scale.set(sc, sc * (0.7 + 0.4 * this.rng()), sc * (0.6 + 0.3 * this.rng()));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    blk.add(inst);
    if (t !== null) this.appear(blk, t, how, 0.5);
    return blk;
  }

  // ------------------------------------------------------------------ deterministic animation verbs

  _ensureBase(ob) {
    if (!this._bases.has(ob)) {
      this._bases.set(ob, {
        pos: ob.position.clone(),
        rot: ob.rotation.clone(),
        scale: ob.scale.clone(),
      });
    }
    return this._bases.get(ob);
  }

  _visList(ob) {
    if (!this._visTracks.has(ob)) this._visTracks.set(ob, []);
    return this._visTracks.get(ob);
  }

  hide_until(ob, t) {
    this._ensureBase(ob);
    this._visList(ob).push({ kind: "until", t });
  }

  hide_from(ob, t) {
    this._ensureBase(ob);
    this._visList(ob).push({ kind: "from", t });
  }

  show_from(ob, t) {
    this._ensureBase(ob);
    this._visList(ob).push({ kind: "show", t });
  }

  appear(ob, t, how = "pop", dur = 0.5, dist = 3.0) {
    const base = this._ensureBase(ob);
    this.hide_until(ob, t);
    if (how === "drop") this.sfx("thud", t + dur * 0.7, 0.5);

    this._tracks.push((now) => {
      if (now < t) return;
      const s = Math.min(1, Math.max(0, (now - t) / Math.max(0.001, dur)));
      if (s >= 1) return;
      if (how === "pop") {
        const k = Math.max(0.001, ease(s, "back"));
        ob.scale.set(base.scale.x * k, base.scale.y * k, base.scale.z * k);
      } else if (how === "grow_z") {
        const k = Math.max(0.001, ease(s, "out"));
        ob.scale.set(base.scale.x, base.scale.y, base.scale.z * k);
      } else if (how === "rise") {
        ob.position.z = base.pos.z - dist * (1 - ease(s, "out"));
      } else if (how === "drop") {
        if (s < 0.7) {
          ob.position.z = base.pos.z + dist * (1 - Math.pow(s / 0.7, 2));
        } else {
          const q = (s - 0.7) / 0.3;
          ob.position.z = base.pos.z + 0.12 * dist * 0.15 * Math.sin(Math.PI * q);
        }
      } else if (how === "slide_x") {
        ob.position.x = base.pos.x + dist * (1 - ease(s, "out"));
      } else if (how === "slide_y") {
        ob.position.y = base.pos.y + dist * (1 - ease(s, "out"));
      }
    });
  }

  vanish(ob, t, how = "pop", dur = 0.4, dist = 3.0) {
    const base = this._ensureBase(ob);
    this.hide_from(ob, t + dur);
    this._tracks.push((now) => {
      if (now < t || now >= t + dur) return;
      const s = (now - t) / Math.max(0.001, dur);
      if (how === "pop") {
        const k = Math.max(0.001, 1 - ease(s, "in"));
        ob.scale.set(base.scale.x * k, base.scale.y * k, base.scale.z * k);
      } else if (how === "sink") {
        ob.position.z = base.pos.z - dist * ease(s, "in");
      }
    });
  }

  move(ob, t0, t1, opts = {}) {
    const { loc = null, rot = null, scale = null, kind = "inout" } = opts;
    const base = this._ensureBase(ob);
    const startLoc = base.pos.clone();
    const startRot = base.rot.clone();
    const startScale = base.scale.clone();

    this._tracks.push((now) => {
      if (now < t0) return;
      const s = ease((now - t0) / Math.max(0.001, t1 - t0), kind);
      if (loc) {
        ob.position.set(
          lerpNum(startLoc.x, loc[0], s),
          lerpNum(startLoc.y, loc[1], s),
          lerpNum(startLoc.z, loc[2], s)
        );
      }
      if (rot) {
        ob.rotation.set(
          lerpNum(startRot.x, rot[0] * DEG2RAD, s),
          lerpNum(startRot.y, rot[1] * DEG2RAD, s),
          lerpNum(startRot.z, rot[2] * DEG2RAD, s)
        );
      }
      if (scale !== null) {
        const ts = Array.isArray(scale) ? scale : [scale, scale, scale];
        ob.scale.set(
          lerpNum(startScale.x, ts[0], s),
          lerpNum(startScale.y, ts[1], s),
          lerpNum(startScale.z, ts[2], s)
        );
      }
    });
  }

  follow(ob, t0, t1, fn, opts = {}) {
    const { face = true } = opts;
    this._ensureBase(ob);
    this._tracks.push((now) => {
      if (now < t0) return;
      const s = Math.min(1, Math.max(0, (now - t0) / Math.max(0.001, t1 - t0)));
      const p = fn(s);
      ob.position.set(p[0], p[1], p[2]);
      if (face) {
        const q = fn(Math.min(1.0, s + 0.01));
        const dv = new THREE.Vector3(q[0] - p[0], q[1] - p[1], face === "xy" ? 0 : q[2] - p[2]);
        if (dv.lengthSq() > 1e-8) {
          ob.quaternion.copy(trackQuat(dv, "X", "Z"));
        }
      }
    });
  }

  level(ob, keys, kind = "inout") {
    const base = this._ensureBase(ob);
    if (keys[0][1] <= 0.001) this.hide_until(ob, keys[0][0] + 0.01);
    this._tracks.push((now) => {
      let frac = keys[0][1];
      if (now > keys[0][0]) {
        frac = keys[keys.length - 1][1];
        for (let i = 0; i < keys.length - 1; i++) {
          const [ta, va] = keys[i];
          const [tb, vb] = keys[i + 1];
          if (now <= tb) {
            const s = ease((now - ta) / Math.max(0.001, tb - ta), kind);
            frac = lerpNum(va, vb, s);
            break;
          }
        }
      }
      ob.scale.set(base.scale.x, base.scale.y, base.scale.z * Math.max(0.001, frac));
    });
  }

  key_value(matOrWorld, node, keys) {
    const evalVal = (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 0; i < keys.length - 1; i++) {
        const [ta, va] = keys[i];
        const [tb, vb] = keys[i + 1];
        if (t <= tb) {
          const s = (t - ta) / Math.max(0.001, tb - ta);
          return lerpNum(va, vb, Math.max(0, Math.min(1, s)));
        }
      }
      return keys[keys.length - 1][1];
    };

    this._tracks.push((t) => {
      const v = evalVal(t);
      if (node === "ALGAE") this.mats.uniforms.uAlgae.value = v;
      else if (node === "SNOW") this.mats.uniforms.uSnow.value = v;
      else if (node === "SKY") this.mats.uniforms.uSky.value = v;
      else if (node === "SUN" && this._sun) this._sun.intensity = v;
    });
  }

  dig(cutter, t0, t1, extra = {}) {
    const st0 = extra.start || 0.0;
    const zMin = extra.zMin !== undefined ? extra.zMin : -1.5;

    // Animated soil fill plug inside the pit cavity (smooth 30fps dig with 0 CSG cost per frame)
    let plug;
    if (extra.outline && extra.levels) {
      const topZ = 0.0;
      const depth = Math.abs(zMin);
      plug = this.loft(
        cutter.name + "_plug",
        extra.outline,
        [
          [extra.levels[0][0], 0.0],
          ...extra.levels.map(([sc, z]) => [sc, z - zMin]),
        ],
        "soil",
        -0.01
      );
      // Shift plug so its bottom sits at z = 0 in local space, positioned at zMin
      const pos = plug.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i);
        // levels[0] was 0.0 -> lift to depth; lower rings shift up by depth
        pos.setZ(i, z >= -0.05 ? depth : Math.max(0, z));
      }
      pos.needsUpdate = true;
      plug.geometry.computeVertexNormals();
      plug.position.set(0, 0, zMin);
      this.behind_cut(plug);
    } else {
      const bb = new THREE.Box3().setFromObject(cutter);
      const sx = bb.max.x - bb.min.x;
      const sy = Math.max(0.2, bb.max.y - 0.1);
      const sz = Math.abs(zMin);
      plug = this.box(
        cutter.name + "_plug",
        [sx - 0.02, sy, sz],
        [(bb.min.x + bb.max.x) / 2, sy / 2, zMin],
        "soil"
      );
    }
    this._ensureBase(plug);
    this.hide_from(plug, t1);
    this._tracks.push((now) => {
      if (now >= t1) return;
      const s = Math.min(1, Math.max(0, (now - t0) / Math.max(0.001, t1 - t0)));
      const d = st0 + (1 - st0) * ease(s, st0 ? "out" : "inout");
      plug.scale.z = Math.max(0.001, 1 - d);
    });

    // Growing mud pile
    const cx = extra.outline ? this._center(extra.outline)[0] : cutter.position.x;
    const cy = extra.outline ? this._center(extra.outline)[1] : cutter.position.y + 1.0;
    const [px, py] = extra.pile || [cx - 4.5, cy + 3.0];
    const ps = extra.pile_size || 1.0;
    const pile = this.sphere(`dirt_pile_${cutter.name}`, 1.4 * ps, [px, py, -0.15], "mud", {
      squash: 0.45,
      noise: 0.25,
      seg: 20,
    });
    this._ensureBase(pile);
    if (st0 === 0) this.hide_until(pile, t0 + 0.2);
    const pt0 = t0 + (st0 ? 0 : 0.2);
    this._tracks.push((now) => {
      if (now < pt0) return;
      const s = Math.min(1, Math.max(0, (now - pt0) / Math.max(0.001, t1 - pt0)));
      const k = Math.max(0.05, st0 * 0.6 + (1 - st0 * 0.6) * ease(s, "out"));
      pile.scale.set(k, k, k);
    });

    for (let k = 0; k <= Math.floor((t1 - t0) / 0.35); k++) {
      this.sfx("dig", t0 + 0.35 * k, 0.55);
    }

    // Flying dirt clods
    const n = extra.clods || 18;
    const arc = extra.arc || 1.5;
    for (let i = 0; i < n; i++) {
      const st =
        t0 +
        ((t1 - t0 - 0.7) * i) / Math.max(1, n - 1) -
        (st0 && i < 4 ? 0.1 * (4 - i) : 0);
      const clod = this.sphere(
        `clod_${cutter.name}_${i}`,
        0.13 + 0.08 * this.rng(),
        [0, 0, 0],
        "soil",
        { squash: 0.75, noise: 0.55, seg: 8 }
      );
      const sx = cx + (this.rng() - 0.5) * 1.6;
      const sy = cy + this.rng() * 1.5;
      const ex = px + (this.rng() - 0.5) * 1.2;
      const ey = py + (this.rng() - 0.5) * 0.8;
      const peak = arc * (0.75 + 0.5 * this.rng());
      const spin = [this.rng() * 7, this.rng() * 7, this.rng() * 7];
      const visStart = Math.max(0, st);
      const visEnd = st + 0.7;
      this.hide_until(clod, visStart);
      this.hide_from(clod, visEnd);
      this._tracks.push((now) => {
        if (now < visStart || now >= visEnd) return;
        const u = Math.min(1, Math.max(0, (now - st) / 0.7));
        clod.position.set(
          sx + (ex - sx) * u,
          sy + (ey - sy) * u,
          -0.2 + 4 * peak * u * (1 - u) + 0.1 * u
        );
        clod.rotation.set(spin[0] * u, spin[1] * u, spin[2] * u);
      });
    }
    return pile;
  }

  arrows(name, starts, direction, t0, t1, opts = {}) {
    const { length = 1.0, mat = "arrow", pulse = 0.25, width = 0.32 } = opts;
    const d = new THREE.Vector3(direction[0], direction[1], direction[2]).normalize();
    const quat = trackQuat(d, "Z", "Y");
    const out = [];
    starts.forEach((p, i) => {
      const a = this.arrow_mesh(`${name}_${i}`, length, width, mat);
      a.quaternion.copy(quat);
      a.position.set(p[0], p[1], p[2]);
      const tAppear = t0 + 0.06 * i;
      this.appear(a, tAppear, "pop", 0.35);
      this.vanish(a, t1, "pop", 0.3);
      this._tracks.push((now) => {
        if (now < tAppear + 0.35 || now >= t1) return;
        const tt = now - (tAppear + 0.35);
        const off = pulse * (0.5 - 0.5 * Math.cos(tt * 2 * Math.PI * 1.4));
        a.position.set(p[0] + d.x * off, p[1] + d.y * off, p[2] + d.z * off);
      });
      out.push(a);
    });
    return out;
  }

  flow(name, points, t0, t1, opts = {}) {
    const { n = 8, size = 0.09, mat = "flow", speed = 1.0, stretch = 2.4 } = opts;
    const pts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = pts[i + 1].distanceTo(pts[i]);
      segs.push(len);
      total += len;
    }
    total = total || 1.0;

    const at = (u) => {
      let d = (((u % 1) + 1) % 1) * total;
      for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i] || i === segs.length - 1) {
          return pts[i].clone().lerp(pts[i + 1], Math.min(1, segs[i] ? d / segs[i] : 0));
        }
        d -= segs[i];
      }
      return pts[0].clone();
    };

    const out = [];
    for (let i = 0; i < n; i++) {
      const b = this.sphere(`${name}_${i}`, size, points[0], mat, { seg: 10 });
      b.scale.set(1, 1, stretch);
      this._ensureBase(b);
      this.hide_until(b, t0);
      this.hide_from(b, t1);
      this._tracks.push((now) => {
        if (now < t0 || now >= t1) return;
        const tt = now - t0;
        const u = i / n + (tt * speed * 1.2) / total * 2.0;
        const p0 = at(u);
        const p1 = at(u + 0.004);
        b.position.copy(p0);
        const dv = p1.sub(p0);
        if (stretch !== 1 && dv.lengthSq() > 1e-10) {
          b.quaternion.copy(trackQuat(dv, "Z", "Y"));
        }
      });
      out.push(b);
    }
    return out;
  }

  overlay(name, rect, mat, t0 = null, t1 = null, opts = {}) {
    const { how = "up", cut = null } = opts;
    const [x0, x1, z0, z1] = rect;
    const org = how === "up" ? "bottom" : how === "down" ? "top" : "center";
    const zloc = how === "up" ? z0 : how === "down" ? z1 : (z0 + z1) / 2;
    const o = this.box(name, [x1 - x0, 0.02, z1 - z0], [(x0 + x1) / 2, -0.015, zloc], mat, {
      origin: org,
    });
    o.castShadow = false;
    if (cut) this._addCSG(o, cut, SUBTRACTION);
    if (t0 !== null && t1 !== null) {
      if (how === "out") {
        const base = this._ensureBase(o);
        this.hide_until(o, t0);
        this._tracks.push((now) => {
          if (now < t0 || now >= t1) return;
          const k = Math.max(0.001, ease((now - t0) / Math.max(0.001, t1 - t0)));
          o.scale.set(base.scale.x * k, base.scale.y * k, base.scale.z * k);
        });
      } else {
        this.level(o, [[t0, 0.0], [t1, 1.0]]);
      }
    }
    return o;
  }

  swarm(name, center, t0, t1, opts = {}) {
    const { n = 14, radius = 0.8, mat = "black_rubber", size = 0.03 } = opts;
    for (let i = 0; i < n; i++) {
      const s = this.sphere(`${name}_${i}`, size, center, mat, { seg: 8 });
      s.castShadow = false;
      this.hide_until(s, t0);
      this.hide_from(s, t1);
      const ph = [this.rng() * 6.28, this.rng() * 6.28, this.rng() * 6.28];
      const fq = [1.5 + this.rng() * 2.5, 1.5 + this.rng() * 2.5, 1.5 + this.rng() * 2.5];
      this._tracks.push((now) => {
        if (now < t0 || now >= t1) return;
        const tt = now - t0;
        s.position.set(
          center[0] + radius * Math.sin(fq[0] * tt * 2 + ph[0]),
          center[1] + radius * Math.sin(fq[1] * tt * 2 + ph[1]),
          center[2] + radius * 0.6 * Math.sin(fq[2] * tt * 2 + ph[2])
        );
      });
    }
  }

  bubbles(name, origin, t0, t1, opts = {}) {
    const { n = 10, rise = 1.0, mat = "white", spread = 0.4 } = opts;
    for (let i = 0; i < n; i++) {
      const b = this.sphere(`${name}_${i}`, 0.025 + 0.02 * this.rng(), origin, mat, { seg: 8 });
      b.castShadow = false;
      this.hide_until(b, t0);
      this.hide_from(b, t1);
      const ox = (this.rng() - 0.5) * spread;
      const oy = this.rng() * 0.3;
      const ph = this.rng();
      this._tracks.push((now) => {
        if (now < t0 || now >= t1) return;
        const tt = now - t0;
        const u = (tt * 0.8 + ph) % 1.0;
        b.position.set(origin[0] + ox + 0.05 * Math.sin(u * 12), origin[1] + oy, origin[2] + rise * u);
      });
    }
  }

  rain(t0, t1, opts = {}) {
    const { area = [[-10, 10], [-1, 16]], n = 200, mat = "arrow_blue" } = opts;
    const [[x0, x1], [yr0, yr1]] = area;
    const y0 = Math.max(yr0, 0.3);
    for (let i = 0; i < n; i++) {
      const d = this.cyl(`rain_${i}`, 0.008, 0.55, [0, 0, 0], mat, { verts: 4, origin: "center" });
      d.castShadow = false;
      const x = x0 + (x1 - x0) * this.rng();
      const y = y0 + (yr1 - y0) * this.rng();
      const ph = this.rng();
      this.hide_until(d, t0);
      this.hide_from(d, t1);
      this._tracks.push((now) => {
        if (now < t0 || now >= t1) return;
        const tt = now - t0;
        const z = 9.3 - ((tt * 1.6 + ph) % 1.0) * 9.0;
        d.position.set(x, y, z);
      });
    }
  }

  // ------------------------------------------------------------------ camera

  view(kind, F, t0, t1, opts = {}) {
    const { push = 0.1, slide = 0.0, lift = 0.0, lens = null, ease: easeKind = "inout" } = opts;
    const [off, look, ln] = VIEWS[kind];
    const pa = [F[0] + off[0], F[1] + off[1], F[2] + off[2]];
    const la = [F[0] + look[0], F[1] + look[1], F[2] + look[2]];
    const pb = [
      lerpNum(pa[0], la[0], push) + slide,
      lerpNum(pa[1], la[1], push),
      lerpNum(pa[2], la[2], push) + lift,
    ];
    const lb = [la[0] + slide * 0.3, la[1], la[2]];
    return { t0, t1, a: [pa, la], b: [pb, lb], lens: lens || ln, ease: easeKind };
  }

  cuts(t0, t1, F, kinds, opts = {}) {
    const { every = 2.2, push = 0.1 } = opts;
    const n = Math.max(1, Math.round((t1 - t0) / every));
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = t0 + ((t1 - t0) * i) / n;
      const b = t0 + ((t1 - t0) * (i + 1)) / n;
      out.push(this.view(kinds[i % kinds.length], F, a, b, { push, slide: i % 2 ? 0.5 : -0.5 }));
    }
    return out;
  }

  camera(shots) {
    this.shots = shots.slice().sort((a, b) => a.t0 - b.t0);
  }

  // ------------------------------------------------------------------ finalize & deterministic render

  finalize() {
    // Execute static three-bvh-csg operations once during setup
    this.worldRoot.updateMatrixWorld(true);
    for (const { target, cutter, op } of this._csgOps) {
      if (!target || !cutter) continue;
      target.updateMatrixWorld(true);
      cutter.updateMatrixWorld(true);

      const tInv = new THREE.Matrix4().copy(target.matrixWorld).invert();
      const bA = new Brush(ensureCSGGeometry(target.geometry), target.material);
      bA.updateMatrixWorld(true);

      const cGeo = ensureCSGGeometry(cutter.geometry.clone());
      // Express cutter geometry in target's local space
      const relMat = new THREE.Matrix4().multiplyMatrices(tInv, cutter.matrixWorld);
      cGeo.applyMatrix4(relMat);
      const bB = new Brush(cGeo, Array.isArray(target.material) ? target.material[0] : target.material);
      bB.updateMatrixWorld(true);

      const res = this._evaluator.evaluate(bA, bB, op);
      target.geometry.dispose();
      target.geometry = res.geometry;
      target.geometry.computeVertexNormals();
      if (Array.isArray(res.material)) target.material = res.material;
    }
    this._csgOps = [];

    // Pre-compile shaders for instant deterministic seeking
    this.renderer.compile(this.scene, this.cam);
  }

  renderAt(t) {
    // 1. Reset base transforms & visibility (never carry stale _forceHidden across seeks)
    for (const [ob, base] of this._bases.entries()) {
      ob.position.copy(base.pos);
      ob.rotation.copy(base.rot);
      ob.scale.copy(base.scale);
      ob.userData._forceHidden = false;
      ob.visible = true;
    }

    // 2. Apply visibility intervals cleanly (supports hide_until -> hide_from -> show_from)
    for (const [ob, events] of this._visTracks.entries()) {
      let vis = true;
      for (const ev of events) {
        if (ev.kind === "until" && t < ev.t) vis = false;
        if (ev.kind === "from" && t >= ev.t) vis = false;
        if (ev.kind === "show" && t >= ev.t) vis = true;
      }
      if (ob.userData._forceHidden) vis = false;
      ob.visible = vis;
    }

    // 3. Evaluate time-driven tracks
    this.mats.uniforms.uTime.value = t * 0.22;
    for (const fn of this._tracks) fn(t);

    // Re-apply _forceHidden if a track toggled it (e.g., pit_liquid floor check)
    for (const [ob] of this._visTracks.entries()) {
      if (ob.userData._forceHidden) ob.visible = false;
    }

    // 4. Evaluate camera shot
    if (this.shots.length > 0) {
      let sh = this.shots[this.shots.length - 1];
      for (const candidate of this.shots) {
        if (t >= candidate.t0 && t < candidate.t1) {
          sh = candidate;
          break;
        }
      }
      const s = ease((t - sh.t0) / Math.max(0.001, sh.t1 - sh.t0), sh.ease || "inout");
      const [pa, la] = sh.a;
      const [pb, lb] = sh.b || sh.a;
      const p = lerpVec(pa, pb, s);
      const l = lerpVec(la, lb, s);
      const lens = lerpNum(sh.lens || 35, sh.lens_b || sh.lens || 35, s);
      const nextFov = lensToFov(lens);
      if (Math.abs(this.cam.fov - nextFov) > 0.01) {
        this.cam.fov = nextFov;
        this.cam.updateProjectionMatrix();
      }
      this.cam.position.copy(b2w(p[0], p[1], p[2]));
      this.cam.lookAt(b2w(l[0], l[1], l[2]));
    }

    this.renderer.render(this.scene, this.cam);
  }
}
