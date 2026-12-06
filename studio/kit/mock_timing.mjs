/**
 * mock_timing.mjs — Generates estimated word-level timing.json from script.json (~240 wpm)
 * so HyperFrames scenes and captions can be iterated immediately before running TTS.
 * Usage: node kit/mock_timing.mjs [storyDir]
 */
import fs from "node:fs";
import path from "node:path";

const storyDir = path.resolve(process.argv[2] || "story");
const spec = JSON.parse(fs.readFileSync(path.join(storyDir, "script.json"), "utf8"));
const speed = Number(spec.speed || 1.35);
const defaultPause = Number(spec.pause ?? 0.1);
const lead = Number(spec.lead ?? 0.05);

let cursor = lead;
const out = [];
spec.lines.forEach((line, i) => {
  const text = line.text.trim();
  const rawWords = text.split(/\s+/);
  const start = cursor;
  const words = [];
  for (const rw of rawWords) {
    const clean = rw.replace(/^[.,!?;:"()[\]]+|[.,!?;:"()[\]]+$/g, "");
    const dur = Math.max(0.12, (0.049 * (clean.length + 2.4)) / speed);
    words.push({
      w: clean,
      s: Math.round(cursor * 1000) / 1000,
      e: Math.round((cursor + dur * 0.9) * 1000) / 1000,
    });
    cursor += dur;
  }
  const end = cursor;
  const gap = Number(line.pause ?? defaultPause);
  cursor += gap;
  const extra = { ...line };
  delete extra.text;
  delete extra.pause;
  delete extra.speed;
  out.push({
    i,
    text,
    start: Math.round(start * 1000) / 1000,
    end: Math.round(end * 1000) / 1000,
    words,
    ...extra,
  });
});

const timing = {
  voice_end: Math.round(cursor * 1000) / 1000,
  engine: "estimated",
  voice: spec.voice || "am_michael",
  lines: out,
};
fs.writeFileSync(path.join(storyDir, "timing.json"), JSON.stringify(timing, null, 1));
const wordCount = out.reduce((a, l) => a + l.words.length, 0);
console.log(
  `estimated timing.json: ${timing.voice_end.toFixed(2)} s, ${wordCount} words, ${Math.round(
    (wordCount / timing.voice_end) * 60
  )} wpm`
);
