/**
 * voice.mjs — Generator suara narasi Gemini 3.8 TTS + word-level alignment via Groq Whisper.
 * Default menggunakan mode single-take (1x panggilan TTS untuk seluruh skrip) agar warna suara,
 * intonasi, dan tempo 100% konsisten dari awal sampai akhir.
 *
 * Penggunaan:
 *   node kit/voice.mjs story
 *   node kit/voice.mjs story --fresh        (abaikan cache, generate ulang dari 0)
 *   node kit/voice.mjs story --per-line     (opsional: sintesis per baris)
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SR = 48000;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");

function loadEnv() {
  for (const envPath of [path.join(ROOT, ".env"), path.join(ROOT, "..", ".env")]) {
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
      }
    }
  }
}
loadEnv();

const GEMINI_KEYS = Array.from(
  new Set(
    [
      ...(process.env.GEMINI_API_KEYS || "").split(",").map((s) => s.trim()),
      process.env.GEMINI_API_KEY || "",
      process.env.GOOGLE_API_KEY || "",
    ].filter(Boolean)
  )
);
let geminiKeyIdx = 0;
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";

const args = process.argv.slice(2);
const storyDir = path.resolve(args[0] && !args[0].startsWith("--") ? args[0] : "story");
const FRESH = args.includes("--fresh");
const PER_LINE = args.includes("--per-line");

function flag(name, fallback) {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
}

const spec = JSON.parse(fs.readFileSync(path.join(storyDir, "script.json"), "utf8"));
const TTS_MODEL = flag("--model", spec.tts_model || "gemini-3.8-flash-tts");
const VOICE = flag("--voice", spec.voice || "Charon");
const LANG = flag("--lang", spec.lang || "id");
const DEFAULT_STYLE =
  spec.style ||
  "Suara pria yang tenang, jelas, konsisten, santai tapi cepat dan informatif seperti narator video edukasi 3D Bahasa Indonesia.";

if (GEMINI_KEYS.length === 0) {
  console.error("ERROR: GEMINI_API_KEY / GEMINI_API_KEYS belum diisi di studio/.env.");
  process.exit(1);
}
if (!GROQ_API_KEY) {
  console.error("ERROR: GROQ_API_KEY belum diisi di studio/.env.");
  process.exit(1);
}

function pcmToWav(pcm, rate = 24000) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeGeminiOnce(text, voice, model, style, wavPath) {
  const apiKey = GEMINI_KEYS[geminiKeyIdx];
  const isModern = model.startsWith("gemini-3.8-");

  if (isModern) {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model,
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text,
                ...(style ? { annotations: [{ type: "speech_metadata", style }] } : {}),
              },
            ],
          },
        ],
        response_format: { type: "audio", mime_type: "audio/wav" },
        generation_config: { speech_config: [{ voice }] },
        store: false,
      }),
    });
    if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}: ${await res.text()}`);
    const payload = await res.json();
    const audio = (payload.steps ?? [])
      .filter((s) => s.type === "model_output")
      .flatMap((s) => s.content ?? [])
      .filter((p) => p.type === "audio");
    if (!audio[0]?.data) throw new Error("Gemini TTS tidak mengembalikan blok audio");
    fs.writeFileSync(wavPath, Buffer.from(audio[0].data, "base64"));
    return wavPath;
  }

  const promptText = style ? `Baca dengan gaya berikut: ${style}\n\n${text}` : text;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part) throw new Error("Gemini TTS tidak mengembalikan inlineData audio");
  const mime = part.inlineData.mimeType || "audio/L16;rate=24000";
  let bytes = Buffer.from(part.inlineData.data, "base64");
  if (!bytes.subarray(0, 4).equals(Buffer.from("RIFF"))) {
    const rateMatch = /rate=(\d+)/i.exec(mime);
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    bytes = pcmToWav(bytes, rate);
  }
  fs.writeFileSync(wavPath, bytes);
  return wavPath;
}

async function synthesizeWithRetry(text, voice, model, style, wavPath) {
  let rpmRetries = 0;
  while (true) {
    try {
      return await synthesizeGeminiOnce(text, voice, model, style, wavPath);
    } catch (err) {
      const msg = String(err?.message || err);
      const isRpm = msg.includes("429") && /per minute|retry in (\d+)s/i.test(msg);
      const is429 = msg.includes("429");
      if (isRpm && rpmRetries < 3) {
        rpmRetries++;
        const m = /retry in (\d+)s/i.exec(msg);
        const waitSec = m ? Number(m[1]) + 2 : 25;
        console.log(`kena limit RPM Gemini, menunggu ${waitSec} detik...`);
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      if (is429 && geminiKeyIdx + 1 < GEMINI_KEYS.length) {
        geminiKeyIdx++;
        rpmRetries = 0;
        console.log(`kuota key habis, beralih ke GEMINI_API_KEY cadangan #${geminiKeyIdx + 1}...`);
        continue;
      }
      throw err;
    }
  }
}

function decodeTo48kPcm(audioPath) {
  return execFileSync(
    "ffmpeg",
    ["-loglevel", "error", "-i", audioPath, "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"],
    { maxBuffer: 64 * 1024 * 1024 }
  );
}

async function transcribeGroqWhisper(wavPath, textHint, lang) {
  const buf = fs.readFileSync(wavPath);
  const form = new FormData();
  form.append("file", new Blob([buf], { type: "audio/wav" }), path.basename(wavPath));
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  if (lang) form.append("language", lang);
  if (textHint) form.append("prompt", textHint.slice(0, 800));

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
    signal: AbortSignal.timeout(90_000),
    body: form,
  });
  if (res.status === 429) {
    const bodyText = await res.text();
    const m = /try again in ([\d.]+)s/i.exec(bodyText);
    const waitSec = m ? Math.ceil(Number(m[1])) + 2 : 6;
    console.log(`Groq Whisper kena limit RPM, menunggu ${waitSec} detik...`);
    await new Promise((r) => setTimeout(r, waitSec * 1000));
    return transcribeGroqWhisper(wavPath, textHint, lang);
  }
  if (!res.ok) throw new Error(`Groq Whisper HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  return (json.words || []).map((w) => ({
    word: String(w.word || "").trim(),
    start: Number(w.start),
    end: Number(w.end),
  }));
}

function splitWavChunks(wavPath, totalDur, chunkSec = 20, overlapSec = 2) {
  const chunks = [];
  const step = chunkSec - overlapSec;
  let idx = 0;
  for (let start = 0; start < totalDur; start += step) {
    const dur = Math.min(chunkSec, totalDur - start);
    if (dur < 0.5) break;
    const out = wavPath.replace(/\.wav$/, `.chunk${idx}.wav`);
    execFileSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-ss", String(start), "-t", String(dur), "-i", wavPath, "-ac", "1", "-ar", "16000", out],
      { stdio: "ignore" }
    );
    chunks.push({ path: out, offset: start, dur });
    if (start + dur >= totalDur) break;
    idx++;
  }
  return chunks;
}

async function transcribeLongAudioChunked(wavPath, totalDur, lang) {
  // File < 20 MB (umumnya <= 180 detik) paling akurat ditranskripsi utuh tanpa prompt agar Whisper tidak skip window
  if (fs.statSync(wavPath).size < 20 * 1024 * 1024) {
    return transcribeGroqWhisper(wavPath, "", lang);
  }
  const chunks = splitWavChunks(wavPath, totalDur, 20, 2);
  const allWords = [];
  for (let c = 0; c < chunks.length; c++) {
    const { path: cPath, offset, dur } = chunks[c];
    const words = await transcribeGroqWhisper(cPath, "", lang);
    try { fs.unlinkSync(cPath); } catch {}
    // Keep words inside the non-overlapping middle (except edges)
    const keepStart = c === 0 ? 0 : offset + 1.0;
    const keepEnd = c === chunks.length - 1 ? offset + dur + 1.0 : offset + dur - 1.0;
    for (const w of words) {
      const absS = offset + w.start;
      const absE = offset + w.end;
      if (absS >= keepStart && absS < keepEnd) {
        allWords.push({ word: w.word, start: absS, end: absE });
      }
    }
  }
  return allWords;
}
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (w) => w.replace(/^[.,!?;:"()[\]]+|[.,!?;:"()[\]]+$/g, "");

function unstackWords(words, maxEnd) {
  const out = words.map((w) => ({ ...w }));
  let i = 0;
  while (i < out.length) {
    // Deteksi cluster kata yang durasinya <= 0.05s berturut-turut (sering terjadi di akhir audio Whisper)
    if (out[i].end - out[i].start <= 0.05) {
      let j = i;
      while (j < out.length && out[j].end - out[j].start <= 0.05 && out[j].start - out[i].start < 0.25) {
        j++;
      }
      if (j - i >= 2) {
        const spanStart = out[i].start;
        const spanEnd = j < out.length ? Math.max(spanStart + 0.2 * (j - i), out[j].start) : Math.max(spanStart + 0.35 * (j - i), maxEnd);
        const weights = out.slice(i, j).map((w) => w.word.length + 2);
        const tot = weights.reduce((a, b) => a + b, 0) || 1;
        let cur = spanStart;
        for (let k = i; k < j; k++) {
          const d = ((spanEnd - spanStart) * weights[k - i]) / tot;
          out[k].start = cur;
          out[k].end = cur + d * 0.9;
          cur += d;
        }
        i = j;
        continue;
      }
    }
    i++;
  }
  return out;
}

/**
 * Banded LCS: hanya mencocokkan kata ke posisi audio dalam jendela lokal (±bandFrac)
 * sehingga kata berulang ("dan", "yang", "air") TIDAK PERNAH meloncat ke kalimat lain.
 */
function alignWordsBanded(scriptWords, heard, durTotal, bandFrac = 0.14) {
  const m = scriptWords.length;
  const n = heard.length;
  if (!n) {
    const weights = scriptWords.map((w) => w.length + 2);
    const tot = weights.reduce((a, b) => a + b, 0) || 1;
    let t = 0;
    return scriptWords.map((w, i) => {
      const d = (durTotal * weights[i]) / tot;
      const item = [clean(w), t, Math.max(0.05, d * 0.9)];
      t += d;
      return item;
    });
  }

  // Hitung posisi kumulatif karakter tiap kata skrip untuk perkiraan posisi waktu yang akurat
  const charLens = scriptWords.map((w) => w.length + 2);
  const totalChars = charLens.reduce((a, b) => a + b, 0) || 1;
  const expFrac = [];
  let acc = 0;
  for (let i = 0; i < m; i++) {
    expFrac.push((acc + charLens[i] * 0.5) / totalChars);
    acc += charLens[i];
  }

  const a = scriptWords.map(norm);
  const b = heard.map((h) => norm(h.word));
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const hFrac = heard[j].start / Math.max(0.1, durTotal);
      const inBand = Math.abs(expFrac[i] - hFrac) <= bandFrac;
      if (inBand && a[i] && a[i] === b[j]) {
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
    const hFrac = heard[j].start / Math.max(0.1, durTotal);
    const inBand = Math.abs(expFrac[i] - hFrac) <= bandFrac;
    if (inBand && a[i] && a[i] === b[j]) {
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
      const weights = scriptWords.slice(idx, endIdx).map((w) => w.length + 2);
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

  for (let k = 0; k < m - 1; k++) {
    if (times[k][1] > times[k + 1][0]) {
      times[k][1] = Math.max(times[k][0] + 0.04, times[k + 1][0]);
    }
  }

  return {
    matched,
    bounds: scriptWords.map((w, k) => [clean(w), times[k][0], Math.max(0.05, times[k][1] - times[k][0])]),
  };
}

function writeWavMono48k(wavPath, pcmBytes) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBytes.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBytes.length, 40);
  fs.writeFileSync(wavPath, Buffer.concat([header, pcmBytes]));
}

const voDir = path.join(storyDir, "vo");
fs.mkdirSync(voDir, { recursive: true });

if (!PER_LINE) {
  // ---- MODE SINGLE-TAKE (1 suara utuh yang 100% konsisten) ----
  const fullWav = path.join(voDir, "full_take.wav");
  const fullWordsCache = path.join(voDir, "full_take.words.json");
  const fullText = spec.lines.map((l) => l.text.trim()).join("\n");

  if (FRESH || !fs.existsSync(fullWav) || fs.statSync(fullWav).size <= 44) {
    console.log(`Menyintesis full take (${spec.lines.length} baris) dengan ${TTS_MODEL} (${VOICE})...`);
    await synthesizeWithRetry(fullText, VOICE, TTS_MODEL, DEFAULT_STYLE, fullWav);
  }

  const raw = decodeTo48kPcm(fullWav);
  const rawDur = raw.length / 2 / SR;
  const nSamples = raw.length / 2;
  let v0 = 0;
  let v1 = nSamples / SR;
  for (let s = 0; s < nSamples; s++) {
    if (Math.abs(raw.readInt16LE(s * 2)) > 0.01 * 32768) {
      v0 = s / SR;
      break;
    }
  }
  for (let s = nSamples - 1; s >= 0; s--) {
    if (Math.abs(raw.readInt16LE(s * 2)) > 0.01 * 32768) {
      v1 = s / SR;
      break;
    }
  }

  let heard;
  if (!FRESH && fs.existsSync(fullWordsCache)) {
    heard = JSON.parse(fs.readFileSync(fullWordsCache, "utf8"));
  } else {
    heard = await transcribeLongAudioChunked(fullWav, rawDur, LANG);
    fs.writeFileSync(fullWordsCache, JSON.stringify(heard));
  }
  heard = unstackWords(heard, v1);

  const flatWords = [];
  spec.lines.forEach((line, lineIdx) => {
    for (const rw of line.text.trim().split(/\s+/).filter(Boolean)) {
      flatWords.push({ lineIdx, raw: rw });
    }
  });

  const { matched, bounds } = alignWordsBanded(
    flatWords.map((f) => f.raw),
    heard,
    rawDur,
    0.15
  );

  // Trim keheningan awal & akhir berbasis energi agar langsung mulai di 0.05 s
  const a = Math.max(0, Math.min(bounds[0][1] - 0.06, v0 - 0.03));
  const lastB = bounds[bounds.length - 1];
  const b = Math.min(nSamples / SR, Math.max(lastB[1] + lastB[2] + 0.1, v1 + 0.05));
  const trimmed = raw.subarray(Math.floor(a * SR) * 2, Math.floor(b * SR) * 2);
  const dur = trimmed.length / 2 / SR;
  const lead = Number(spec.lead ?? 0.05);
  const leadBuf = Buffer.alloc(Math.floor(lead * SR) * 2);

  writeWavMono48k(path.join(storyDir, "narration.wav"), Buffer.concat([leadBuf, trimmed]));

  const outLines = spec.lines.map((line, lineIdx) => {
    const words = [];
    flatWords.forEach((fw, k) => {
      if (fw.lineIdx === lineIdx) {
        const [, s, d] = bounds[k];
        const ws = Math.max(0, Math.min(dur - 0.04, s - a));
        const we = Math.max(ws + 0.04, Math.min(dur, s - a + d));
        words.push({
          w: clean(fw.raw),
          s: Math.round((lead + ws) * 1000) / 1000,
          e: Math.round((lead + we) * 1000) / 1000,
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

  const voiceEnd = lead + dur;
  fs.writeFileSync(
    path.join(storyDir, "timing.json"),
    JSON.stringify(
      {
        voice_end: Math.round(voiceEnd * 1000) / 1000,
        engine: `gemini:${TTS_MODEL}(single-take)+groq:whisper-large-v3-turbo`,
        voice: VOICE,
        lang: LANG,
        lines: outLines,
      },
      null,
      1
    )
  );
  console.log(
    `single-take selesai: ${voiceEnd.toFixed(2)} s, ${matched}/${flatWords.length} kata cocok Groq Whisper (${Math.round(
      (flatWords.length / voiceEnd) * 60
    )} wpm)`
  );
  outLines.forEach((l) =>
    console.log(`baris ${String(l.i).padStart(2, " ")}  ${l.start.toFixed(2)}-${l.end.toFixed(2)} s  ${l.text.slice(0, 50)}`)
  );
} else {
  // ---- MODE PER-LINE (opsional bila diminta --per-line) ----
  const lead = Number(spec.lead ?? 0.05);
  const defaultPause = Number(spec.pause ?? 0.1);
  const chunks = [Buffer.alloc(Math.floor(lead * SR) * 2)];
  let cursor = lead;
  const outLines = [];

  for (let i = 0; i < spec.lines.length; i++) {
    const line = spec.lines[i];
    const text = line.text.trim();
    const lineWav = path.join(voDir, `line${String(i).padStart(2, "0")}.wav`);
    if (FRESH || !fs.existsSync(lineWav) || fs.statSync(lineWav).size <= 44) {
      await synthesizeWithRetry(
        text,
        line.voice || VOICE,
        line.tts_model || TTS_MODEL,
        line.style || DEFAULT_STYLE,
        lineWav
      );
    }
    const raw = decodeTo48kPcm(lineWav);
    const wordsCache = lineWav.replace(/\.wav$/, ".words.json");
    let heard;
    if (!FRESH && fs.existsSync(wordsCache)) {
      heard = JSON.parse(fs.readFileSync(wordsCache, "utf8"));
    } else {
      heard = await transcribeGroqWhisper(lineWav, text, LANG);
      fs.writeFileSync(wordsCache, JSON.stringify(heard));
    }
    const { bounds } = alignWordsBanded(text.split(/\s+/).filter(Boolean), heard, raw.length / 2 / SR, 0.35);

    const nSamples = raw.length / 2;
    let v0 = 0;
    let v1 = nSamples / SR;
    for (let s = 0; s < nSamples; s++) {
      if (Math.abs(raw.readInt16LE(s * 2)) > 0.01 * 32768) {
        v0 = s / SR;
        break;
      }
    }
    for (let s = nSamples - 1; s >= 0; s--) {
      if (Math.abs(raw.readInt16LE(s * 2)) > 0.01 * 32768) {
        v1 = s / SR;
        break;
      }
    }
    const a = Math.max(0, Math.min(bounds[0][1] - 0.06, v0 - 0.03));
    const lastB = bounds[bounds.length - 1];
    const b = Math.min(nSamples / SR, Math.max(lastB[1] + lastB[2] + 0.1, v1 + 0.05));
    const trimmed = raw.subarray(Math.floor(a * SR) * 2, Math.floor(b * SR) * 2);
    const dur = trimmed.length / 2 / SR;

    const words = bounds.map(([w, s, d]) => {
      const ws = Math.max(0, Math.min(dur - 0.04, s - a));
      const we = Math.max(ws + 0.04, Math.min(dur, s - a + d));
      return {
        w,
        s: Math.round((cursor + ws) * 1000) / 1000,
        e: Math.round((cursor + we) * 1000) / 1000,
      };
    });

    const extra = { ...line };
    delete extra.text;
    delete extra.pause;
    delete extra.speed;
    outLines.push({
      i,
      text,
      start: Math.round(cursor * 1000) / 1000,
      end: Math.round((cursor + dur) * 1000) / 1000,
      words,
      ...extra,
    });

    chunks.push(trimmed);
    const gap = Number(line.pause ?? defaultPause);
    chunks.push(Buffer.alloc(Math.floor(gap * SR) * 2));
    cursor += dur + gap;
    console.log(`baris ${String(i).padStart(2, " ")}  ${cursor.toFixed(2)} s  ${words.length} kata  ${text.slice(0, 55)}`);
  }

  writeWavMono48k(path.join(storyDir, "narration.wav"), Buffer.concat(chunks));
  fs.writeFileSync(
    path.join(storyDir, "timing.json"),
    JSON.stringify(
      {
        voice_end: Math.round(cursor * 1000) / 1000,
        engine: `gemini:${TTS_MODEL}+groq:whisper-large-v3-turbo`,
        voice: VOICE,
        lang: LANG,
        lines: outLines,
      },
      null,
      1
    )
  );
  const totalWords = outLines.reduce((acc, l) => acc + l.words.length, 0);
  console.log(
    `narration.wav selesai: ${cursor.toFixed(2)} s, ${totalWords} kata (${Math.round(
      (totalWords / cursor) * 60
    )} wpm)`
  );
}
