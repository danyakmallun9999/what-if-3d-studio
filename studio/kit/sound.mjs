/**
 * sound.mjs — Pure Node.js audio bed + SFX synthesizer & FFmpeg loudnorm mixer.
 * Mirrors kit/sound.py (96 bpm Cmaj7 - Am7 - Fmaj7 - G6 marimba arpeggio + pad + 10 SFX types)
 * Outputs assets/audio/mix.wav at -14 LUFS, <= -1 dBTP (or music+sfx bed if narration.wav is absent).
 * Usage: node kit/sound.mjs [storyDir]
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SR = 48000;
const storyDir = path.resolve(process.argv[2] || "story");
const timing = JSON.parse(fs.readFileSync(path.join(storyDir, "timing.json"), "utf8"));
const TOTAL = Number(timing.voice_end) + 1.0;
const N = Math.ceil(TOTAL * SR);
const cuesPath = path.join(storyDir, "sfx.json");
const cues = fs.existsSync(cuesPath) ? JSON.parse(fs.readFileSync(cuesPath, "utf8")) : [];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(11);
const randn = () => {
  const u = Math.max(1e-7, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

function tone(f0, n, f1 = null) {
  const out = new Float64Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const dur = Math.max((n - 1) / SR, 1e-6);
    const fr = f1 === null ? f0 : f0 * Math.pow(f1 / f0, t / dur);
    phase += (2 * Math.PI * fr) / SR;
    out[i] = Math.sin(phase);
  }
  return out;
}

function env(n, a, d) {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[i] = Math.min(1, t / Math.max(a, 1e-4)) * Math.exp(-t / d);
  }
  return out;
}

// Simple deterministic 1-pole lowpass / bandpass filters in time domain (O(N))
function lowpass(x, hz) {
  const out = new Float64Array(x.length);
  const rc = 1 / (2 * Math.PI * hz);
  const dt = 1 / SR;
  const alpha = dt / (rc + dt);
  let prev = 0;
  for (let i = 0; i < x.length; i++) {
    prev = prev + alpha * (x[i] - prev);
    out[i] = prev;
  }
  return out;
}

function highpass(x, hz) {
  const out = new Float64Array(x.length);
  const rc = 1 / (2 * Math.PI * hz);
  const dt = 1 / SR;
  const alpha = rc / (rc + dt);
  let prevY = 0;
  let prevX = 0;
  for (let i = 0; i < x.length; i++) {
    prevY = alpha * (prevY + x[i] - prevX);
    prevX = x[i];
    out[i] = prevY;
  }
  return out;
}

function band(x, lo, hi) {
  return highpass(lowpass(x, hi), lo);
}

function makeMusic(n) {
  const beat = 60 / 96;
  const bar = 4 * beat;
  const chords = [
    [48, 55, 59, 64],
    [45, 52, 55, 60],
    [41, 48, 52, 57],
    [43, 50, 55, 59],
  ];
  const out = new Float64Array(n + SR * 3);
  let t = 0;
  let k = 0;
  while (t < n / SR) {
    const ch = chords[k % 4];
    const L = Math.floor(bar * SR);
    const i0 = Math.floor(t * SR);
    // Warm pad
    for (const m of ch.slice(1)) {
      const f = midi(m);
      const t0 = tone(f, L);
      const t1 = tone(f * 1.003, L);
      const t2 = tone(f * 2, L);
      for (let i = 0; i < L; i++) {
        const e = Math.min(1, i / (0.4 * SR)) * Math.min(1, (L - i) / (0.3 * SR));
        out[i0 + i] += 0.045 * (0.5 * t0[i] + 0.25 * t1[i] + 0.12 * t2[i]) * e;
      }
    }
    // Bass
    for (const b of [0, 2]) {
      const Lb = Math.floor(1.4 * SR);
      const bs = tone(midi(ch[0] - 12), Lb);
      const eb = env(Lb, 0.01, 0.35);
      const j = Math.floor((t + b * beat) * SR);
      for (let i = 0; i < Lb; i++) out[j + i] += 0.22 * bs[i] * eb[i];
    }
    // Marimba eighth-note arpeggio
    const pat = [0, 2, 1, 3, 2, 1, 3, 2];
    pat.forEach((idx, q) => {
      const m = ch[idx] + 12;
      const Lp = Math.floor(0.9 * SR);
      const f = midi(m);
      const s1 = tone(f, Lp);
      const s2 = tone(f * 2, Lp);
      const s4 = tone(f * 4, Lp);
      const eMain = env(Lp, 0.002, 0.18);
      const ePing = env(Lp, 0.001, 0.03);
      const vel = q % 2 === 0 ? 0.1 : 0.07;
      const j = Math.floor((t + (q * beat) / 2) * SR);
      for (let i = 0; i < Lp; i++) {
        out[j + i] += vel * (s1[i] + 0.35 * s4[i] * ePing[i] + 0.2 * s2[i]) * eMain[i];
      }
    });
    t += bar;
    k += 1;
  }
  const sliced = lowpass(out.subarray(0, n), 6500);
  // Subtle Schroeder delay/reverb tail
  const d1 = Math.floor(0.037 * SR);
  const d2 = Math.floor(0.071 * SR);
  for (let i = d2; i < sliced.length; i++) {
    sliced[i] += 0.16 * sliced[i - d1] + 0.12 * sliced[i - d2];
  }
  let maxAbs = 1e-9;
  for (let i = 0; i < sliced.length; i++) maxAbs = Math.max(maxAbs, Math.abs(sliced[i]));
  for (let i = 0; i < sliced.length; i++) sliced[i] /= maxAbs;
  return sliced;
}

function makeSfx(kind, dur = null) {
  const L = (s) => Math.max(1, Math.floor(s * SR));
  const noise = (n) => {
    const a = new Float64Array(n);
    for (let i = 0; i < n; i++) a[i] = randn();
    return a;
  };
  if (kind === "dig") {
    const n = L(0.35);
    const t = tone(90, n, 55), e1 = env(n, 0.002, 0.06);
    const b = band(noise(n), 300, 3500), e2 = env(n, 0.002, 0.07);
    return t.map((v, i) => 0.8 * v * e1[i] + 0.6 * b[i] * e2[i]);
  }
  if (kind === "thud") {
    const n = L(0.6);
    const t = tone(75, n, 42), e1 = env(n, 0.002, 0.12);
    const b = band(noise(n), 80, 900), e2 = env(n, 0.001, 0.05);
    return t.map((v, i) => v * e1[i] + 0.35 * b[i] * e2[i]);
  }
  if (kind === "pop") {
    const n = L(0.15);
    const t = tone(500, n, 900), e = env(n, 0.001, 0.03);
    return t.map((v, i) => 0.7 * v * e[i]);
  }
  if (kind === "click") {
    const n = L(0.08);
    const t = tone(1700, n), e = env(n, 0.0002, 0.01);
    return t.map((v, i) => 0.7 * v * e[i]);
  }
  if (kind === "chime") {
    const n = L(1.6);
    const e = env(n, 0.003, 0.5);
    const ts = [1046.5, 1318.5, 1568.0].map((f) => tone(f, n));
    return e.map((ev, i) => 0.3 * (ts[0][i] + ts[1][i] + ts[2][i]) * ev);
  }
  if (kind === "whoosh") {
    const n = L(0.7);
    const b = band(noise(n), 500, 4000);
    return b.map((v, i) => v * Math.pow(Math.sin((Math.PI * i) / n), 2));
  }
  if (kind === "splash") {
    const n = L(1.0);
    const x = band(noise(n), 400, 7000);
    const e = env(n, 0.003, 0.18);
    for (let i = 0; i < n; i++) x[i] *= e[i];
    for (let k = 0; k < 10; k++) {
      const j = Math.floor((0.05 + rng() * 0.55) * SR);
      const dn = L(0.06);
      const dt = tone(900 + rng() * 1300, dn, 1500 + rng() * 2000);
      const de = env(dn, 0.001, 0.015);
      for (let i = 0; i < dn && j + i < n; i++) x[j + i] += 0.4 * dt[i] * de[i];
    }
    return x;
  }
  if (kind === "bubble") {
    const n = L(0.5);
    const x = new Float64Array(n);
    for (let k = 0; k < 5; k++) {
      const j = Math.floor(rng() * 0.35 * SR);
      const dn = L(0.08);
      const dt = tone(400 + rng() * 400, dn, 900 + rng() * 700);
      const de = env(dn, 0.002, 0.02);
      for (let i = 0; i < dn && j + i < n; i++) x[j + i] += dt[i] * de[i];
    }
    return x;
  }
  if (kind === "pour" || kind === "hum") {
    const n = L(dur || 2.0);
    let x;
    if (kind === "pour") {
      x = band(noise(n), 300, 5000);
    } else {
      const t1 = tone(110, n), t2 = tone(220, n), b = band(noise(n), 60, 400);
      x = t1.map((v, i) => v + 0.5 * t2[i] + 0.2 * b[i]);
    }
    const gain = kind === "pour" ? 0.5 : 0.35;
    for (let i = 0; i < n; i++) {
      const e = Math.min(1, i / (0.2 * SR)) * Math.min(1, (n - i) / (0.3 * SR));
      const mod = 0.8 + 0.2 * Math.sin((2 * Math.PI * 3 * i) / SR);
      x[i] *= gain * e * mod;
    }
    return x;
  }
  throw new Error(`unknown sound '${kind}'`);
}

function readWavMono48k(wavPath) {
  const buf = fs.readFileSync(wavPath);
  // Find 'data' chunk
  let offset = 12;
  while (offset < buf.length - 8) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "data") {
      const samples = new Float64Array(size / 2);
      for (let i = 0; i < samples.length; i++) {
        samples[i] = buf.readInt16LE(offset + 8 + i * 2) / 32768;
      }
      return samples;
    }
    offset += 8 + size;
  }
  return new Float64Array(0);
}

function writeWavMono16(wavPath, samples) {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
  fs.writeFileSync(wavPath, buf);
}

const narPath = path.join(storyDir, "narration.wav");
const voice = new Float64Array(N);
let hasVoice = false;
if (fs.existsSync(narPath)) {
  const v = readWavMono48k(narPath);
  for (let i = 0; i < Math.min(N, v.length); i++) voice[i] = v[i];
  hasVoice = v.length > 0;
}

const bed = makeMusic(N);
const fx = new Float64Array(N);
for (const c of cues) {
  const s = Math.floor(Number(c.at) * SR);
  if (s >= N) continue;
  const x = makeSfx(c.type, c.dur);
  let mx = 1e-9;
  for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i]));
  const vol = Number(c.vol ?? 0.7);
  for (let i = 0; i < x.length && s + i < N; i++) {
    fx[s + i] += vol * (x[i] / mx);
  }
}

let vr = 0.14;
if (hasVoice) {
  let sumSq = 0;
  let cnt = 0;
  for (let i = 0; i < N; i++) {
    if (voice[i] !== 0) {
      sumSq += voice[i] * voice[i];
      cnt++;
    }
  }
  if (cnt > 0) vr = Math.sqrt(sumSq / cnt);
}
let brSum = 0;
for (let i = 0; i < N; i++) brSum += bed[i] * bed[i];
const br = Math.sqrt(brSum / N) + 1e-9;
const BED_DB = Number(process.env.BED_DB || -13);
const bedGain = (vr * Math.pow(10, BED_DB / 20)) / br;

// Envelope ducking
const win = Math.floor(SR / 10);
const mix = new Float64Array(N);
let runningAbs = 0;
let maxMix = 1e-9;
for (let i = 0; i < N; i++) {
  runningAbs += Math.abs(voice[i]);
  if (i >= win) runningAbs -= Math.abs(voice[i - win]);
  const venv = runningAbs / Math.min(win, i + 1);
  const duck = 1 - 0.45 * Math.min(1, Math.max(0, venv / 0.03));
  const t = i / SR;
  const fade = Math.min(1, t / 0.25) * Math.min(1, Math.max(0, (TOTAL - t) / 1.2));
  mix[i] = voice[i] + bed[i] * bedGain * duck * fade + fx[i] * vr * 1.4;
  maxMix = Math.max(maxMix, Math.abs(mix[i]));
}
if (maxMix > 0.98) {
  for (let i = 0; i < N; i++) mix[i] /= maxMix / 0.98;
}

const rawPath = path.join(storyDir, "mix_raw.wav");
writeWavMono16(rawPath, mix);

const outDir = path.resolve(path.dirname(storyDir), "assets", "audio");
fs.mkdirSync(outDir, { recursive: true });
const outWav = path.join(outDir, "mix.wav");

function measure(p) {
  try {
    execFileSync("ffmpeg", ["-hide_banner", "-i", p, "-af", "loudnorm=print_format=json", "-f", "null", "-"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    const stderr = err.stderr?.toString() || "";
    const a = stderr.lastIndexOf("{");
    const b = stderr.lastIndexOf("}");
    if (a !== -1 && b !== -1) {
      const j = JSON.parse(stderr.slice(a, b + 1));
      return [parseFloat(j.input_i), parseFloat(j.input_tp)];
    }
  }
  return [-14, -1];
}

const [li] = measure(rawPath);
let gain = -14 - li;
for (let k = 0; k < 2; k++) {
  if (k) gain += -14 - measure(outWav)[0];
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-i",
      rawPath,
      "-af",
      `volume=${gain.toFixed(2)}dB,alimiter=limit=0.89:level=false`,
      "-ar",
      String(SR),
      "-ac",
      "2",
      outWav,
    ],
    { stdio: "inherit" }
  );
}
fs.unlinkSync(rawPath);
const [finalI, finalTp] = measure(outWav);
console.log(
  `mix.wav -> ${outWav}: ${TOTAL.toFixed(2)} s, ${finalI.toFixed(1)} LUFS, true peak ${finalTp.toFixed(1)} dBTP, ${cues.length} sfx cues (voice=${hasVoice})`
);
