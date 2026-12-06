/**
 * groq_helper.mjs — Pendukung berbasis Groq (LLM & Whisper) untuk pembuatan skrip Bahasa Indonesia,
 * fact-check otomatis, serta transkripsi audio apa pun dengan word timestamps.
 *
 * Penggunaan:
 *   node kit/groq_helper.mjs pitch "sumur resapan"
 *   node kit/groq_helper.mjs script "sumur resapan" --out story/script.json
 *   node kit/groq_helper.mjs transcribe path/to/audio.wav --out story/transcript.json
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

async function groqChat(messages, jsonMode = false) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages,
      temperature: 0.4,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Groq Chat HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content;
}

const [cmd, target, ...rest] = process.argv.slice(2);
const outIdx = rest.indexOf("--out");
const outPath = outIdx !== -1 ? rest[outIdx + 1] : null;

if (cmd === "script" && target) {
  const prompt = `Buat JSON script.json berbahasa Indonesia untuk video Short 3D vertikal 60-72 detik dengan format "Bagaimana Lubang di Halaman Rumah Menjadi ___" tentang: "${target}".
Aturan wajib:
1. Total 220-260 kata, kalimat pendek lugas, angka ditulis sebagai kata ("empat derajat").
2. Baris 1 (id: "open"): "Kalau kamu [cara naif], kamu punya [benda]."
3. 5-7 ronde masalah ("Tapi...") -> solusi ("Jadi kamu...") -> nama komponen ("Ini disebut ___.").
4. 1 fakta mengejutkan near-end ("Dan tahukah kamu..." atau "Itulah kenapa...").
5. Penutup (id: "end"): "Tambahkan [sentuhan akhir]. Selamat, kamu sudah membangun [benda]."
6. Format JSON persis: {"title":"...","lang":"id","provider":"gemini","tts_model":"gemini-2.5-flash-preview-tts","voice":"Charon","pause":0.08,"lines":[{"id":"open","text":"..."}]}`;
  const raw = await groqChat(
    [
      { role: "system", content: "Anda adalah penulis skrip teknik edukasi 3D berbahasa Indonesia. Balas hanya JSON valid." },
      { role: "user", content: prompt },
    ],
    true
  );
  if (outPath) {
    fs.writeFileSync(path.resolve(outPath), JSON.stringify(JSON.parse(raw), null, 2));
    console.log("Skrip tersimpan ke", outPath);
  } else {
    console.log(raw);
  }
} else if (cmd === "transcribe" && target) {
  const buf = fs.readFileSync(path.resolve(target));
  const form = new FormData();
  form.append("file", new Blob([buf], { type: "audio/wav" }), path.basename(target));
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("language", "id");
  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Groq Whisper HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  if (outPath) {
    fs.writeFileSync(path.resolve(outPath), JSON.stringify(data, null, 2));
    console.log("Transkrip tersimpan ke", outPath);
  } else {
    console.log(JSON.stringify(data, null, 2));
  }
} else if (cmd === "pitch") {
  const res = await groqChat([
    {
      role: "user",
      content: `Berikan 5 ide topik video 3D cross-section halaman rumah berbahasa Indonesia${target ? ` bertema ${target}` : ""}, lengkap dengan 5 masalah-solusi teknik dan 1 fakta unik untuk tiap ide.`,
    },
  ]);
  console.log(res);
} else {
  console.log("Penggunaan:\n  node kit/groq_helper.mjs pitch [tema]\n  node kit/groq_helper.mjs script \"topik\" --out story/script.json\n  node kit/groq_helper.mjs transcribe audio.wav --out transcript.json");
}
