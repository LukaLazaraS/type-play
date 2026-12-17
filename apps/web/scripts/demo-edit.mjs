// The demo clip's edit (2026-12-17, docs/launch/demo/NOTES.md): the frames demo-clip.mjs recorded in rawDir become the
// four cuts in docs/launch/demo/. Every source keeps its real timing (each frame shown as long as it was on screen,
// resampled to a constant 30 fps); only the build's wait is sped up, by the factor its "Sped up" chip shows. Captions,
// the chip and the end card are drawn by the browser in the site's own font (Gabarito, from apps/web/.next after any
// `next dev`) as transparent PNGs, in ink #170d33, hot orange #ff5a36 and white only, and laid over with ffmpeg.
// Through the CPU limiter (ffmpeg and the browser inherit it):
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-edit.mjs [rawDir]
// The cut list (TIMELINE below) names the moments by source time, read off raw/state.json and the frames.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "../../..");
const raw = process.argv[2] ?? join(root, "docs/launch/demo/raw");
const outDir = join(root, "docs/launch/demo");
const work = join(raw, "edit");
mkdirSync(work, { recursive: true });
const state = JSON.parse(readFileSync(join(raw, "state.json"), "utf8"));
const INK = "#170d33";
const HOT = "#ff5a36";
const FPS = 30;

const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ").slice(0, 300)}`);
};

// ---- Sources: frames with their times (s from the source's first frame).
const sources = {};
function source(tag) {
  if (sources[tag]) return sources[tag];
  const dir = join(raw, tag);
  let frames;
  if (existsSync(join(dir, "frames.json"))) {
    const list = JSON.parse(readFileSync(join(dir, "frames.json"), "utf8"));
    const t0 = list[0].t;
    frames = list.filter((x) => x.f).map((x) => ({ file: join(dir, x.f), t: x.t - t0 }));
    frames.end = list.at(-1).end ? list.at(-1).end - t0 : frames.at(-1).t + 1 / FPS;
  } else {
    const files = readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort();
    const t0 = Number(files[0].slice(0, -4));
    frames = files.map((f) => ({ file: join(dir, f), t: (Number(f.slice(0, -4)) - t0) / 1000 }));
    frames.end = frames.at(-1).t + 1;
  }
  return (sources[tag] = frames);
}

// ---- Overlays: PNGs drawn by the browser in the site's font.
function siteFont() {
  const chunks = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/font_google_gabarito.*\.css$/.test(e.name)) chunks.push(p);
    }
  };
  walk(join(root, "apps/web/.next"));
  for (const css of chunks) {
    const m = readFileSync(css, "utf8").match(/url\("([^"]+\.p\.[^"]+\.woff2)"\)/);
    if (m) {
      const file = join(css, "..", m[1]);
      if (existsSync(file)) return file;
    }
  }
  throw new Error("Gabarito not found in apps/web/.next: run any next dev (a walk-through) first");
}
const pngs = [];
/** A transparent full-frame PNG for `kind` (cap, chip, end) with `text` ("*word*" in hot orange). */
function overlay(kind, text, [w, h]) {
  const file = join(work, `ov-${pngs.length}-${kind}-${w}x${h}.png`);
  pngs.push({ file, kind, text, w, h });
  return file;
}
async function drawOverlays() {
  const font = `data:font/woff2;base64,${readFileSync(siteFont()).toString("base64")}`; // a file: URL does not load in setContent
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  for (const o of pngs) {
    const vertical = o.h > o.w;
    const s = o.w / (vertical ? 1080 : 1920); // 1 at full size, smaller for the GIF
    const words = (t) => t.replace(/\*([^*]+)\*/g, `<span style="color:${HOT}">$1</span>`);
    let body;
    if (o.kind === "cap") {
      // 16:9: low centre. 9:16: the upper-middle band (never the bottom quarter or the right edge, YouTube's buttons).
      const top = vertical ? o.h * 0.2 : o.h - 190 * s;
      body = `<div style="position:absolute;left:0;right:0;top:${top}px;display:flex;justify-content:center">
        <div style="max-width:${vertical ? 860 * s : 1500 * s}px;padding:${22 * s}px ${44 * s}px;border-radius:${30 * s}px;background:${INK}eb;color:#fff;
          font:800 ${(vertical ? 84 : 72) * s}px/1.12 G;text-align:center;letter-spacing:-0.01em">${words(o.text)}</div></div>`;
    } else if (o.kind === "chip") {
      const [x, y] = vertical ? [70 * s, o.h * 0.2 - 150 * s] : [64 * s, 56 * s];
      body = `<div style="position:absolute;left:${x}px;top:${y}px;padding:${12 * s}px ${28 * s}px;border-radius:999px;background:${HOT};color:${INK};
        font:800 ${(vertical ? 54 : 46) * s}px/1.1 G">${words(o.text)}</div>`;
    } else {
      const [a, b, c] = o.text.split("|");
      body = `<div style="position:absolute;inset:0;background:${INK};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${36 * s}px;color:#fff;font-family:G;text-align:center">
        <div style="font-weight:800;font-size:${(vertical ? 128 : 120) * s}px;line-height:1">${words(a)}</div>
        <div style="font-weight:800;font-size:${(vertical ? 104 : 96) * s}px;line-height:1;color:${HOT}">${b}</div>
        <div style="font-weight:600;font-size:${(vertical ? 54 : 48) * s}px;line-height:1;opacity:.92;margin-top:${12 * s}px">${c}</div></div>`;
    }
    await page.setViewportSize({ width: o.w, height: o.h });
    await page.setContent(`<html><head><style>@font-face{font-family:G;src:url("${font}") format("woff2");font-weight:400 900}
      html,body{margin:0;background:transparent;width:${o.w}px;height:${o.h}px;overflow:hidden}</style></head><body>${body}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: o.file, omitBackground: true });
  }
  await browser.close();
}

// ---- Segments: a source's pieces (from, to, speed), fitted to the cut's frame, with overlays on the segment's own clock.
let segN = 0;
function segment(cut, { src, pieces, fit = "fit", cropY = 0, overlays = [], hold = 0 }) {
  const [W, H] = cut.size;
  const file = join(work, `${cut.name}-${String(segN++).padStart(2, "0")}.mp4`);
  const lines = [];
  let total = 0;
  if (src === "end") {
    total = hold;
  } else {
    const frames = source(src);
    for (const { from, to, speed = 1 } of pieces) {
      let i = Math.max(0, frames.findLastIndex((f) => f.t <= from));
      for (; i < frames.length && frames[i].t < to; i++) {
        const a = Math.max(frames[i].t, from);
        const b = Math.min(i + 1 < frames.length ? frames[i + 1].t : frames.end, to);
        if (b <= a) continue;
        lines.push(`file '${frames[i].file.replace(/\\/g, "/")}'`, `duration ${((b - a) / speed).toFixed(5)}`);
        total += (b - a) / speed;
      }
    }
    lines.push(lines.at(-2)); // the concat demuxer's last frame
  }
  const list = `${file}.txt`;
  writeFileSync(list, lines.join("\n") + "\n");
  const inputs = src === "end" ? ["-f", "lavfi", "-t", String(total), "-i", `color=c=${INK}:s=${W}x${H}:r=${FPS}`] : ["-f", "concat", "-safe", "0", "-i", list];
  // fit: the whole source inside the frame on ink; crop: the source at the frame's width, a window `cropY` down.
  let v = src === "end" ? "[0:v]null" : fit === "crop" ? `[0:v]scale=${W}:-2:flags=lanczos,crop=${W}:${H}:0:${cropY}` : `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${INK}`;
  v += `,fps=${FPS},format=yuv420p[v0]`;
  const filters = [v];
  overlays.forEach((o, k) => {
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", total.toFixed(3), "-i", overlay(o.kind, o.text, cut.size));
    const end = Math.min(o.at + o.dur, total);
    const f = 0.18;
    filters.push(`[${k + 1}:v]format=rgba,fade=t=in:st=${o.at}:d=${f}:alpha=1,fade=t=out:st=${(end - f).toFixed(3)}:d=${f}:alpha=1[o${k}]`);
    filters.push(`[v${k}][o${k}]overlay=0:0:enable='between(t,${o.at},${end.toFixed(3)})'[v${k + 1}]`);
  });
  cut.segments.push({ file, inputs, filters: filters.join(";"), last: `[v${overlays.length}]`, total });
  return total;
}
function render(cut) {
  for (const s of cut.segments) {
    ff([...s.inputs, "-filter_complex", s.filters, "-map", s.last, "-t", s.total.toFixed(3), "-r", String(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", String(cut.crf ?? 18), "-pix_fmt", "yuv420p", "-an", s.file]);
  }
  const list = join(work, `${cut.name}.txt`);
  writeFileSync(list, cut.segments.map((s) => `file '${s.file.replace(/\\/g, "/")}'`).join("\n") + "\n");
  if (cut.gif) {
    const joined = join(work, `${cut.name}.mp4`);
    ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
    ff(["-i", joined, "-vf", `fps=${cut.gif.fps},split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, "-loop", "0", join(outDir, cut.file)]);
  } else {
    ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", join(outDir, cut.file)]);
  }
  const bytes = statSync(join(outDir, cut.file)).size;
  console.log(`${cut.file}: ${cut.segments.reduce((a, s) => a + s.total, 0).toFixed(2)} s, ${(bytes / 1e6).toFixed(2)} MB`);
}

// ---- The cut list. Source times (s) were read off the frames (NOTES.md "How it was cut").
const T = JSON.parse(readFileSync(join(raw, "timeline.json"), "utf8"));
const realMin = T.realMinutes; // the app's own clock at the end of the wait
const cap = (text, at, dur) => ({ kind: "cap", text, at, dur });
const chip = (text, at, dur) => ({ kind: "chip", text, at, dur });
const END = "Type it. Play it.|typeplay.app|Free to start. 13+";
/** The wait: the first second and the last at real speed (the clock readable), the rest sped up to fill `seconds`. */
function wait(cut, src, seconds, caption) {
  const end = source(src).end - (T.waitTrim ?? 0); // the last seconds already show the finished game
  const start = T.waitStart?.[src] ?? 0; // the phone page's first seconds are its sign-in loading, before the clock
  const speed = (end - start - 2) / (seconds - 2);
  return segment(cut, {
    src,
    ...cut.place?.wait,
    pieces: [{ from: start, to: start + 1 }, { from: start + 1, to: end - 1, speed }, { from: end - 1, to: end }],
    overlays: [chip(`Sped up ×${Math.round(speed)}`, 1, seconds - 2), cap(caption, 0.3, seconds - 0.6)],
  });
}
const cuts = [];
const mk = (name, file, size, extra = {}) => {
  const c = { name, file, size, segments: [], ...extra };
  cuts.push(c);
  return c;
};

for (const [name, file, size, D, P] of [
  ["w45", "typeplay-demo-45s-16x9.mp4", [1920, 1080], "d", false],
  ["v45", "typeplay-demo-45s-9x16.mp4", [1080, 1920], "p", true],
]) {
  const c = mk(name, file, size, { place: P ? { wait: { fit: "crop", cropY: T.p.waitCropY } } : {} });
  const pc = P ? { fit: "crop", cropY: T.p.playCropY } : {};
  segment(c, { src: `${D}-play`, ...pc, pieces: [T[D].hook], overlays: [cap("I typed *ONE* sentence.", 0.15, 2.85)] });
  segment(c, { src: `${D}-type`, ...(P ? { fit: "crop", cropY: 0 } : {}), pieces: [T[D].typing], overlays: [cap("This is what I typed.", 0.3, 2.8)] });
  segment(c, { src: `${D}-type`, ...(P ? { fit: "crop", cropY: T.p.priceCropY } : {}), pieces: [T[D].price], overlays: [cap(`Free plan. ${T.estimate}.`, 0.2, 2.7)] });
  // The real Build press: the first take's screencast (CSS-size frames, 1280x720), the one build of the clip.
  if (!P) segment(c, { src: "old-d-type-cast", pieces: [T.d.press] });
  wait(c, `${D}-wait`, 9, `Real time: ${realMin} min.`);
  segment(c, { src: `${D}-still`, ...(P ? { fit: "crop", cropY: 0 } : {}), pieces: [{ from: 0, to: 3 }], overlays: [cap(`${T.credits} credits. Version 1.`, 0.2, 2.8)] });
  segment(c, { src: `${D}-play`, ...pc, pieces: [T[D].play], overlays: [cap("It plays in your browser.", 0.3, 2.8), cap("Match 3. They pop.", 3.6, 2.8)] });
  // The other screen: on the 16:9 cut the phone-size page whole, on the vertical cut the computer's page whole.
  segment(c, { src: `${P ? "d" : "p"}-play`, pieces: [T[P ? "d" : "p"].other], overlays: [cap(P ? "Same game on a computer." : "Same game, phone size.", 0.3, 2.8)] });
  segment(c, { src: "end", hold: 4, overlays: [{ kind: "end", text: END, at: 0, dur: 4 }] });
}
{
  const c = mk("v15", "typeplay-demo-15s-9x16.mp4", [1080, 1920], { place: { wait: { fit: "crop", cropY: T.p.waitCropY } } });
  const pc = { fit: "crop", cropY: T.p.playCropY };
  segment(c, { src: "p-play", ...pc, pieces: [T.p.hook15], overlays: [cap("I typed *ONE* sentence.", 0.1, 2.5)] });
  segment(c, { src: "p-type", fit: "crop", cropY: 0, pieces: [T.p.typeShort], overlays: [cap("This is what I typed.", 0.15, 2.5)] });
  wait(c, "p-wait", 3.8, `Real time: ${realMin} min.`);
  segment(c, { src: "p-play", ...pc, pieces: [T.p.playShort], overlays: [cap("Then I played it.", 0.15, 2.6)] });
  segment(c, { src: "end", hold: 3, overlays: [{ kind: "end", text: END, at: 0, dur: 3 }] });
}
{
  const c = mk("gif", "typeplay-demo.gif", [800, 450], { gif: { fps: 12 }, crf: 14 });
  segment(c, { src: "d-type", pieces: [T.d.typeGif], overlays: [cap("I typed *ONE* sentence.", 0.1, 2.8)] });
  wait(c, "d-wait", 3, `Real time: ${realMin} min.`);
  segment(c, { src: "d-play", pieces: [T.d.playGif], overlays: [cap("Then I played it.", 0.1, 3.2)] });
}

await drawOverlays();
for (const c of cuts) render(c);
