# WhatIf 3D Studio (Edisi Three.js + HyperFrames, Bahasa Indonesia)

Adaptasi studio *"How a Hole in Your Yard Becomes a ___"* ke **Three.js + `three-bvh-csg` + HyperFrames (`v0.10.15+`)**, menggunakan **Gemini TTS** untuk narasi Bahasa Indonesia dan **Groq Whisper (`whisper-large-v3-turbo`) + Groq LLM** untuk word-level alignment dan pendukung skrip.

---

## 1. Perbedaan Arsitektur: Blender vs. Three.js + HyperFrames

| Lapisan | Asli (`whatif_guide.md`) | Adaptasi (`studio/`) |
| --- | --- | --- |
| **Mesin 3D** | Blender 4.2+/5.2 EEVEE (`kit/world.py`) | Three.js `0.187` + `three-bvh-csg` ([studio/kit/world.js](studio/kit/world.js), [studio/compositions/scene3d.html](studio/compositions/scene3d.html)) |
| **Determinisme** | Keyframe Blender baked | Fungsi murni waktu `W.renderAt(t)` via `hf-seek` + `window.__hf.buildReady` |
| **Koordinat** | Meter, Z-up, cut face `y = 0` | Sama persis via `worldRoot.rotation.x = -PI/2` + `b2w()` |
| **Boolean & Air** | Modifier `BOOLEAN` per frame | CSG statis sekali saat `finalize()` + animasi plug tanah & `THREE.Plane` clipping air |
| **Material & Shader** | Blender Shader Nodes + Poly Haven | [studio/kit/materials.js](studio/kit/materials.js) (`onBeforeCompile` soil/grass/water/ice + tekstur prosedural + opsional Poly Haven) |
| **Suara & Alignment** | Kokoro `am_michael` + `faster-whisper` | **Gemini TTS** + **Groq Whisper (`whisper-large-v3-turbo`)** Bahasa Indonesia ([studio/kit/voice.mjs](studio/kit/voice.mjs)) |
| **Pendukung Skrip** | Manual | **Groq LLM (`llama-3.3-70b-versatile`)** ([studio/kit/groq_helper.mjs](studio/kit/groq_helper.mjs)) |
| **Musik & SFX** | `kit/sound.py` (NumPy) | [studio/kit/sound.mjs](studio/kit/sound.mjs) + [studio/kit/extract_sfx.mjs](studio/kit/extract_sfx.mjs) (`-14 LUFS`, `-1 dBTP`) |
| **Caption & Render** | Pillow PNG + FFmpeg | Sub-komposisi GSAP/HTML `Nunito` Black ([studio/compositions/captions.html](studio/compositions/captions.html)) + `npx hyperframes render` |

---

## 2. Konfigurasi API (`studio/.env`)

Simpan kunci API di `studio/.env` (sudah di-ignore oleh `studio/.gitignore`):
```env
GEMINI_API_KEY=AIza...
GROQ_API_KEY=gsk_...
```

---

## 3. Alur Kerja Pembuatan Video (Bahasa Indonesia)

### Langkah 1 — Buat / Ide Skrip (`studio/story/script.json`)
Semua output narasi dan caption wajib berbahasa Indonesia (220–260 kata, 5–7 ronde masalah-solusi + 1 fakta unik):
```bash
cd studio
node kit/groq_helper.mjs pitch "sumur resapan"
node kit/groq_helper.mjs script "sumur resapan" --out story/script.json
```

### Langkah 2 — Generate Suara (Gemini TTS) + Timing Kata (Groq Whisper)
```bash
cd studio
node kit/voice.mjs story
```
- Menghasilkan `story/narration.wav` via Gemini TTS (`gemini-2.5-flash-preview-tts`, voice `Charon`) dan `story/timing.json` via Groq Whisper (`whisper-large-v3-turbo`, `language: id`, word timestamps).
- Untuk iterasi cepat sebelum memanggil API TTS, gunakan estimasi lokal:
  ```bash
  node kit/mock_timing.mjs story
  ```

### Langkah 3 — Susun Adegan 3D (`studio/story/scene.js`)
Gunakan `T.word("id_baris", "kata_indonesia")` yang persis ada di `story/script.json`, lalu sinkronkan SFX dan mix audio:
```bash
cd studio
node kit/extract_sfx.mjs story
node kit/sound.mjs story
```

### Langkah 4 — Cek, Snapshot & Preview di HyperFrames
```bash
cd studio
npx hyperframes check --json
npx hyperframes snapshot --at 4,0,4,0.5,35,68 --no-end
npx hyperframes preview
```

### Langkah 5 — Render MP4 Final
```bash
cd studio
npx hyperframes render --quality delivery -o final.mp4
```
