// The demo clip's sound sync check (v2, 2026-12-17): in a play take (demo-play-alone.mjs), every sound's start against the
// frame where the game's score changes. The game sets the score on the same engine frame as it plays the pop (main.gd
// resolve()) and the level-clear chime (check_end()), so the gap between the two is the take's audio-to-picture offset.
//   node apps/web/scripts/demo-sync-check.mjs <takeDir> [d-play|p-play ...]
// Prints each pair and the median; frames at 30 fps are 33 ms, so "within 2 frames" is |offset| <= 67 ms.
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, ...tags] = process.argv.slice(2);
const VIEW = [720, 1280];
// x, y, w, h in the game's view: the score label (hud.gd _text("0", 46, 28, 36, 300 ...)); DEMO_SCORE="x,y,w,h" for
// another build's HUD (v3, 2026-12-18).
const SCORE = process.env.DEMO_SCORE ? process.env.DEMO_SCORE.split(",").map(Number) : [28, 40, 260, 60];

function onsets(wav) {
  const buf = readFileSync(wav);
  const rate = buf.readUInt32LE(24);
  const n = (buf.length - 44) / 4;
  const win = Math.round(rate * 0.004);
  const out = [];
  let quiet = 0;
  for (let i = 0; i + win < n; i += win) {
    let e = 0;
    for (let k = i; k < i + win; k++) e = Math.max(e, Math.abs(buf.readInt16LE(44 + k * 4)));
    if (e > 1500 && quiet >= 20) {
      // the first sample over a lower line, for the exact start
      let k = Math.max(0, i - win);
      while (Math.abs(buf.readInt16LE(44 + k * 4)) < 300) k++;
      out.push(k / rate);
    }
    quiet = e < 300 ? quiet + 1 : 0;
  }
  return out;
}

for (const tag of tags.length ? tags : ["d-play", "p-play"]) {
  const frames = JSON.parse(readFileSync(join(dir, tag, "frames.json"), "utf8")).filter((x) => x.f);
  const info = JSON.parse(readFileSync(join(dir, tag, "audio.wav.json"), "utf8"));
  const first = await sharp(join(dir, tag, frames[0].f)).metadata();
  const s = Math.min(first.width / VIEW[0], first.height / VIEW[1]);
  const ox = (first.width - VIEW[0] * s) / 2;
  const oy = (first.height - VIEW[1] * s) / 2;
  const box = { left: Math.round(ox + SCORE[0] * s), top: Math.round(oy + SCORE[1] * s), width: Math.round(SCORE[2] * s), height: Math.round(SCORE[3] * s) };
  let prev = null;
  const changes = [];
  for (const f of frames) {
    const px = await sharp(join(dir, tag, f.f)).extract(box).greyscale().raw().toBuffer();
    if (prev) {
      let d = 0;
      for (let i = 0; i < px.length; i++) if (Math.abs(px[i] - prev[i]) > 60) d++;
      if (d > px.length * 0.01) changes.push(f.t);
    }
    prev = px;
  }
  // a change is the first changed frame after 150 ms without one
  const starts = changes.filter((t, i) => i === 0 || t - changes[i - 1] > 0.15);
  const t0 = frames[0].t;
  const sounds = onsets(join(dir, tag, "audio.wav")).map((a) => info.startEpoch + a);
  const pairs = sounds.map((a) => {
    const near = starts.reduce((b, t) => (Math.abs(t - a) < Math.abs(b - a) ? t : b), Infinity);
    return { sound: +(a - t0).toFixed(3), score: +(near - t0).toFixed(3), ms: Math.round((a - near) * 1000) };
  });
  const ms = pairs.map((p) => p.ms).filter((m) => Math.abs(m) < 300).sort((a, b) => a - b);
  console.log(JSON.stringify({ tag, sounds: sounds.length, scoreChanges: starts.length, pairs }, null, 0));
  console.log(`${tag}: median ${ms[ms.length >> 1]} ms, min ${ms[0]}, max ${ms.at(-1)}, matched ${ms.length} of ${pairs.length}`);
}
