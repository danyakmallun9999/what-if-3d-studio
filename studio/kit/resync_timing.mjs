/**
 * resync_timing.mjs — Menyelaraskan timing.json langsung dari story/narration.wav
 * menggunakan 1x panggilan Groq Whisper (whisper-large-v3-turbo) agar 0 drift.
 *
 * Penggunaan: node kit/resync_timing.mjs [storyDir]
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
for (const envPath of [path.join(ROOT, ".env"), path.join(ROOT, "..", ".env")]) {
  if (!fs.existsSync(envPath)) continue;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
if (!GROQ_API_KEY) {
  console.error("ERROR: GROQ_API_KEY belum disetel di studio/.env");
  process.exit(1);
}

const storyDir = path.resolve(process.argv[2] || "story");
const spec = JSON.parse(fs.readFileSync(path.join(storyDir, "script.json"), "utf8"));
const narPath = path.join(storyDir, "narration.wav");
const wavBuf = fs.readFileSync(narPath);

// Hitung durasi tepat dari header WAV 48kHz mono 16-bit
const durTotal = (wavBuf.length - 44) / 2 / 48000;
const fullPrompt = spec.lines.map((l) => l.text.trim()).join(" ");

const form = new FormData();
form.append("file", new Blob([wavBuf], { type: "audio/wav" }), "narration.wav");
form.append("model", "whisper-large-v3-turbo");
form.append("response_format", "verbose_json");
form.append("timestamp_granularities[]", "word");
form.append("language", spec.lang || "id");
form.append("prompt", fullPrompt.slice(0, 800));

const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
  method: "POST",
  headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
  signal: AbortSignal.timeout(90_000),
  body: form,
});
if (!res.ok) throw new Error(`Groq Whisper HTTP ${res.status}: ${await res.text()}`);
const json = await res.json();
const heard = (json.words || []).map((w) => ({
  word: String(w.word || "").trim(),
  start: Number(w.start),
  end: Number(w.end),
}));

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (w) => w.replace(/^[.,!?;:"()[\]]+|[.,!?;:"()[\]]+$/g, "");

// Flatten seluruh kata skrip sambil menyimpan index barisnya
const flatWords = [];
spec.lines.forEach((line, lineIdx) => {
  for (const rw of line.text.trim().split(/\s+/).filter(Boolean)) {
    flatWords.push({ lineIdx, raw: rw, clean: clean(rw), norm: norm(rw) });
  }
});

// LCS alignment global
const m = flatWords.length;
const n = heard.length;
const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
for (let i = m - 1; i >= 0; i--) {
  for (let j = n - 1; j >= 0; j--) {
    if (flatWords[i].norm && flatWords[i].norm === norm(heard[j].word)) {
      dp[i][j] = 1 + dp[i + 1][j + 1];
    } else {
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
}

const times = new Array(m).fill(null);
let i = 0;
let j = 0;
let matched = 0;
while (i < m && j < n) {
  if (flatWords[i].norm && flatWords[i].norm === norm(heard[j].word)) {
    times[i] = [heard[j].start, Math.max(heard[j].start + 0.05, heard[j].end)];
    matched++;
    i++;
    j++;
  } else if (dp[i + 1][j] >= dp[i][j + 1]) {
    i++;
  } else {
    j++;
  }
}

// Interpolasi kata yang terlewat di antara kata yang cocok
let idx = 0;
while (idx < m) {
  if (times[idx] === null) {
    let endIdx = idx;
    while (endIdx < m && times[endIdx] === null) endIdx++;
    const t0 =
      idx > 0
        ? times[idx - 1][1]
        : Math.max(0, (endIdx < m ? times[endIdx][0] : durTotal) - 0.3 * (endIdx - idx));
    const t1 = endIdx < m ? times[endIdx][0] : Math.min(durTotal, t0 + 0.35 * (endIdx - idx));
    const weights = flatWords.slice(idx, endIdx).map((w) => w.raw.length + 2);
    const tot = weights.reduce((x, y) => x + y, 0) || 1;
    let t = t0;
    for (let k = idx; k < endIdx; k++) {
      const d = (Math.max(0.05 * (endIdx - idx), t1 - t0) * weights[k - idx]) / tot;
      times[k] = [t, t + d];
      t += d;
    }
    idx = endIdx;
  } else {
    idx++;
  }
}

// Pastikan monoton dan tidak overlap dengan kata berikutnya
for (let k = 0; k < m - 1; k++) {
  if (times[k][1] > times[k + 1][0]) {
    times[k][1] = Math.max(times[k][0] + 0.04, times[k + 1][0]);
  }
}

// Susun kembali per baris sesuai script.json
const outLines = spec.lines.map((line, lineIdx) => {
  const words = [];
  flatWords.forEach((fw, k) => {
    if (fw.lineIdx === lineIdx) {
      words.push({
        w: fw.clean,
        s: Math.round(times[k][0] * 1000) / 1000,
        e: Math.round(times[k][1] * 1000) / 1000,
      });
    }
  });
  const extra = { ...line };
  delete extra.text;
  delete extra.pause;
  delete extra.speed;
  return {
    i: lineIdx,
    text: line.text.trim(),
    start: words[0].s,
    end: words[words.length - 1].e,
    words,
    ...extra,
  };
});

fs.writeFileSync(
  path.join(storyDir, "timing.json"),
  JSON.stringify(
    {
      voice_end: Math.round(durTotal * 1000) / 1000,
      engine: `gemini:${spec.tts_model || "gemini-3.8-flash-tts"}+groq:whisper-large-v3-turbo(resync)`,
      voice: spec.voice || "Charon",
      lang: spec.lang || "id",
      lines: outLines,
    },
    null,
    1
  )
);

console.log(
  `resync selesai: ${matched}/${m} kata cocok langsung dengan Groq Whisper pada narration.wav (${durTotal.toFixed(
    2
  )} s)`
);
