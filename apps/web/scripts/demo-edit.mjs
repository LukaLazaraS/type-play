// The demo clip's edit (2026-12-17, docs/launch/demo/NOTES.md): the frames demo-clip.mjs recorded in rawDir become the
// four cuts in docs/launch/demo/. Every source keeps its real timing (each frame shown as long as it was on screen,
// resampled to a constant 30 fps); only the build's wait is sped up, by the factor its "Sped up" chip shows. Captions,
// the chip and the end card are drawn by the browser in the site's own font (Gabarito, from apps/web/.next after any
// `next dev`) as transparent PNGs, in ink #170d33, hot orange #ff5a36 and white only, and laid over with ffmpeg.
// Through the CPU limiter (ffmpeg and the browser inherit it):
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-edit.mjs [rawDir]
// DEMO_CUTS=w45,v45,v15 renders only those cuts (v2 left the GIF as it was).
// v2 (sound): a play take recorded with its sound (demo-play-alone.mjs, <tag>/audio.wav + .json) gives its real-speed
// pieces their own sound, on the frames' clock; every other part is silence. The track is built once for the whole cut
// (each segment's audio as long as its encoded video), brought to -16 LUFS with a two-pass loudnorm (true peak -1.5 dB)
// and muxed as AAC 48 kHz stereo.
// The cut list (TIMELINE below) names the moments by source time, read off raw/state.json and the frames.
// v3 (2026-12-18): DEMO_SUFFIX=-v3 writes typeplay-demo-45s-16x9-v3.mp4 etc. beside the older cuts (never over them). A
// timeline moment may be a list of pieces (jump cuts between swaps, each at real speed, so each keeps its own sound), and
// T.d.pressSrc names the Build press's source (v3: the d-type take itself; v1/v2: the first take's screencast). T.capTimes moves
// a play caption ([at, dur, y]) so it ends before the Level clear! card it would cover; T.levels, T.wait15, T.waitGif, T.end15 and
// T.chargeCap as the build has them; T.p.playLongSrc / playShortSrc take the 9:16 play from another take (v3: take1/p-play).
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
const SUFFIX = process.env.DEMO_SUFFIX ?? "";
const named = (file) => file.replace(/(\.[a-z0-9]+)$/, `${SUFFIX}$1`);
/** A timeline moment as pieces: one { from, to } or a list of them. */
const P = (x) => (Array.isArray(x) ? x : [x]);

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
    // Sorted by time (v2): a few screencast frames arrive out of order, and a frame shown "back in time" added length.
    frames = list.filter((x) => x.f).map((x) => ({ file: join(dir, x.f), t: x.t - t0 })).sort((a, b) => a.t - b.t);
    frames.end = list.at(-1).end ? list.at(-1).end - t0 : frames.at(-1).t + 1 / FPS;
    if (existsSync(join(dir, "audio.wav.json"))) {
      // The sound's second 0 on the frames' clock: both are wall times (epoch s).
      const a = JSON.parse(readFileSync(join(dir, "audio.wav.json"), "utf8"));
      frames.audio = { wav: join(dir, "audio.wav"), at: t0 - a.startEpoch };
    }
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
function overlay(o, [w, h]) {
  const file = join(work, `ov-${pngs.length}-${o.kind}-${w}x${h}.png`);
  pngs.push({ ...o, file, w, h });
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
      // `y` (a fraction of the height) moves one off what it would cover (the app's own line, a heading beside it).
      const top = o.y != null ? o.h * o.y : vertical ? o.h * 0.2 : o.h - 190 * s;
      body = `<div style="position:absolute;left:0;right:0;top:${top}px;display:flex;justify-content:center">
        <div style="max-width:${vertical ? 860 * s : 1500 * s}px;padding:${22 * s}px ${44 * s}px;border-radius:${30 * s}px;background:${INK}eb;color:#fff;
          font:800 ${(vertical ? 84 : 72) * s}px/1.12 G;text-align:center;letter-spacing:-0.01em">${words(o.text)}</div></div>`;
    } else if (o.kind === "chip") {
      // 16:9: under the site's header bar (it covered the TypePlay logo at y 56).
      const [x, y] = vertical ? [70 * s, o.h * 0.2 - 150 * s] : [64 * s, 150 * s];
      body = `<div style="position:absolute;left:${x}px;top:${y}px;padding:${12 * s}px ${28 * s}px;border-radius:999px;background:${HOT};color:${INK};
        font:800 ${(vertical ? 54 : 46) * s}px/1.1 G">${words(o.text)}</div>`;
    } else if (o.kind === "tag") {
      body = `<div style="position:absolute;right:${20 * s}px;top:${18 * s}px;padding:${8 * s}px ${22 * s}px;border-radius:999px;background:${INK}e6;color:${HOT};
        font:800 ${44 * s}px/1.1 G">${words(o.text)}</div>`;
    } else if (o.kind === "phone") {
      // A phone's bezel around the box [x, y, w, h]: ink, with an orange edge; its even-odd ring also covers the picture's
      // square corners outside the screen's rounded ones.
      const [x, y, w, h] = o.box;
      const b = 16;
      const rr = (X, Y, Wd, Ht, r) => `M${X + r},${Y}h${Wd - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${Ht - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${Wd - 2 * r}a${r},${r} 0 0 1 -${r},-${r}v-${Ht - 2 * r}a${r},${r} 0 0 1 ${r},-${r}z`;
      body = `<svg width="${o.w}" height="${o.h}" style="position:absolute;inset:0"><path fill-rule="evenodd" fill="${INK}" stroke="${HOT}" stroke-width="4"
        d="${rr(x - b, y - b, w + 2 * b, h + 2 * b, 58)} ${rr(x, y, w, h, 42)}"/></svg>`;
    } else {
      const [a, b, c] = o.text.split("|");
      body = `<div style="position:absolute;inset:0;background:${INK};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${36 * s}px;color:#fff;font-family:G;text-align:center">
        <div style="font-weight:800;font-size:${(vertical ? 128 : 120) * s}px;line-height:1">${words(a)}</div>
        <div style="font-weight:800;font-size:${(vertical ? 104 : 96) * s}px;line-height:1;color:${HOT}">${b}</div>
        <div style="font-weight:600;font-size:${(vertical ? 54 : 72) * s}px;line-height:1;opacity:.92;margin-top:${12 * s}px">${c}</div></div>`;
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
/** A concat list of a source's pieces: each frame for as long as it was on screen (over `speed`). Returns its length. */
function concatList(src, pieces, list) {
  const frames = source(src);
  const lines = [];
  let total = 0;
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
  writeFileSync(list, lines.join("\n") + "\n");
  return total;
}
// Every part in TV range (round 1: JPEG frames decode full range, yuvj420p, and a concat of those with the TV-range end
// card showed its ink as #23193b): convert, then tag the encode.
const TV = `fps=${FPS},scale=out_range=tv,format=yuv420p`;
/**
 * fit: the whole source inside the frame on ink; crop: the source at the frame's width, a window `cropY` down; blur
 * (round 1): `region` [w, h, x, y] of the source, as tall as the frame (or `fgH`), over a blurred, darker copy of itself.
 * pip: a second source ({ src, pieces, h, x, y }) laid over at that size and place (the phone beside the computer).
 * fade: [in, out] seconds from and to ink (the GIF's loop seam).
 */
function segment(cut, { src, pieces, fit = "fit", cropY = 0, region, fgH, pip, fade, overlays = [], hold = 0 }) {
  const [W, H] = cut.size;
  const file = join(work, `${cut.name}-${String(segN++).padStart(2, "0")}.mp4`);
  const total = src === "end" ? hold : concatList(src, pieces, `${file}.txt`);
  const inputs = src === "end" ? ["-f", "lavfi", "-t", String(total), "-i", `color=c=${INK}:s=${W}x${H}:r=${FPS}`] : ["-f", "concat", "-safe", "0", "-i", `${file}.txt`];
  let v;
  if (src === "end") v = "[0:v]null";
  else if (fit === "crop") v = `[0:v]scale=${W}:-2:flags=lanczos,crop=${W}:${H}:0:${cropY}`;
  else if (fit === "blur") {
    const [rw, rh, rx, ry] = region;
    v = `[0:v]crop=${rw}:${rh}:${rx}:${ry},split[ba][bb];[ba]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=28:3,eq=brightness=-0.16[bg];` +
      `[bb]scale=-2:${fgH ?? H}:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  } else v = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${INK}`;
  if (fade) v += `,fade=t=in:st=0:d=${fade[0]}:c=${INK.replace("#", "0x")},fade=t=out:st=${(total - fade[1]).toFixed(3)}:d=${fade[1]}:c=${INK.replace("#", "0x")}`;
  const filters = [];
  let first = 1;
  if (pip) {
    concatList(pip.src, pip.pieces, `${file}.pip.txt`);
    inputs.push("-f", "concat", "-safe", "0", "-i", `${file}.pip.txt`);
    filters.push(`${v},${TV}[vm]`, `[1:v]scale=-2:${pip.h}:flags=lanczos,${TV}[pp]`, `[vm][pp]overlay=${pip.x}:${pip.y}:shortest=1,format=yuv420p[v0]`);
    first = 2;
  } else filters.push(`${v},${TV}[v0]`);
  overlays.forEach((o, k) => {
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", total.toFixed(3), "-i", overlay(o, cut.size));
    const end = Math.min(o.at + o.dur, total);
    const f = 0.18;
    filters.push(`[${k + first}:v]format=rgba,fade=t=in:st=${o.at}:d=${f}:alpha=1,fade=t=out:st=${(end - f).toFixed(3)}:d=${f}:alpha=1[o${k}]`);
    filters.push(`[v${k}][o${k}]overlay=0:0:enable='between(t,${o.at},${end.toFixed(3)})'[v${k + 1}]`);
  });
  // Sound: the real-speed pieces of a source with a sound take; the rest of the segment is silence.
  const sound = src !== "end" && source(src).audio ? pieces.filter((p) => (p.speed ?? 1) === 1).length === pieces.length && source(src).audio : null;
  cut.segments.push({ file, inputs, filters: filters.join(";"), last: `[v${overlays.length}]`, total, sound: sound && { ...sound, pieces } });
  return total;
}
function render(cut) {
  for (const s of cut.segments) {
    ff([...s.inputs, "-filter_complex", s.filters, "-map", s.last, "-t", s.total.toFixed(3), "-r", String(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", String(cut.crf ?? 18), "-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "smpte170m", "-an", s.file]);
  }
  const list = join(work, `${cut.name}.txt`);
  writeFileSync(list, cut.segments.map((s) => `file '${s.file.replace(/\\/g, "/")}'`).join("\n") + "\n");
  if (!cut.gif) {
    soundTrack(cut);
    const joined = join(work, `${cut.name}-video.mp4`);
    ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
    ff(["-i", joined, "-i", cut.track, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-shortest", "-movflags", "+faststart", join(outDir, cut.file)]);
    const bytes = statSync(join(outDir, cut.file)).size;
    console.log(`${cut.file}: ${cut.segments.reduce((a, s) => a + s.total, 0).toFixed(2)} s, ${(bytes / 1e6).toFixed(2)} MB, sound ${cut.loud}`);
    return;
  }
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

// ---- Sound (v2): one 48 kHz stereo track per cut, each segment's part as long as its encoded video.
const probeSeconds = (f) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8", windowsHide: true }).stdout.trim());
function soundTrack(cut) {
  const parts = cut.segments.map((s, k) => {
    const len = probeSeconds(s.file);
    const out = join(work, `${cut.name}-a${String(k).padStart(2, "0")}.wav`);
    const fmt = "aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo";
    if (!s.sound) {
      ff(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", len.toFixed(6), "-af", fmt, out]);
      return out;
    }
    // Each piece [from, to] of the frames' clock is [from + at, to + at] of the sound; before its start is silence.
    const chains = s.sound.pieces.map(({ from, to }, i) => {
      const a = from + s.sound.at;
      const b = to + s.sound.at;
      const lead = Math.max(0, -a);
      return `[0:a]atrim=start=${Math.max(0, a).toFixed(6)}:end=${Math.max(0, b).toFixed(6)},asetpts=PTS-STARTPTS,${fmt},adelay=${Math.round(lead * 1000)}:all=1,apad,atrim=end=${(b - a).toFixed(6)}[p${i}]`;
    });
    const n = s.sound.pieces.length;
    const join2 = `${s.sound.pieces.map((_, i) => `[p${i}]`).join("")}concat=n=${n}:v=0:a=1,apad,atrim=end=${len.toFixed(6)}[a]`;
    ff(["-i", s.sound.wav, "-filter_complex", `${chains.join(";")};${join2}`, "-map", "[a]", out]);
    return out;
  });
  const list = join(work, `${cut.name}-a.txt`);
  writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n") + "\n");
  const rawTrack = join(work, `${cut.name}-a-raw.wav`);
  ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", rawTrack]);
  // Two-pass loudnorm, linear (one gain for the whole track): -16 LUFS integrated, true peak -1.5 dB.
  const LN = "I=-16:TP=-1.5:LRA=11";
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", rawTrack, "-af", `loudnorm=${LN}:print_format=json`, "-f", "null", "-"], { encoding: "utf8", windowsHide: true });
  const m = JSON.parse(r.stderr.slice(r.stderr.lastIndexOf("{"), r.stderr.lastIndexOf("}") + 1));
  cut.track = join(work, `${cut.name}-a.wav`);
  ff(["-i", rawTrack, "-af", `loudnorm=${LN}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`, "-ar", "48000", "-c:a", "pcm_s16le", cut.track]);
  cut.loud = `in ${m.input_i} LUFS / ${m.input_tp} dBTP`;
}

// ---- The cut list. Source times (s) were read off the frames (NOTES.md "How it was cut").
const T = JSON.parse(readFileSync(join(raw, "timeline.json"), "utf8"));
const realMin = T.realMinutes; // the app's own clock at the end of the wait
const cap = (text, at, dur, y) => ({ kind: "cap", text, at, dur, y });
const chip = (text, at, dur) => ({ kind: "chip", text, at, dur });
const END = "Type it. Play it.|typeplay.app|Free to start. 13+";
/** The wait: the first second and the last at real speed (the clock readable), the rest sped up to fill `seconds`. On a
 * vertical cut its caption sits lower (round 1: at 20% the game's title stuck out beside it). */
function wait(cut, src, seconds, caption, extra = []) {
  const end = source(src).end - (T.waitTrim ?? 0); // the last seconds already show the finished game
  const start = T.waitStart?.[src] ?? 0; // the phone page's first seconds are its sign-in loading, before the clock
  const speed = (end - start - 2) / (seconds - 2);
  const vertical = cut.size[1] > cut.size[0];
  return segment(cut, {
    src,
    ...cut.place?.wait,
    pieces: [{ from: start, to: start + 1 }, { from: start + 1, to: end - 1, speed }, { from: end - 1, to: end }],
    overlays: [chip(`Sped up ×${Math.round(speed)}`, 1, seconds - 2), cap(caption, 0.3, seconds - 0.6, vertical ? 0.62 : undefined), ...extra],
  });
}
const cuts = [];
const mk = (name, file, size, extra = {}) => {
  const c = { name, file: named(file), size, segments: [], ...extra };
  cuts.push(c);
  return c;
};
// Round 1: on 16:9 the tall game is the phone take's game (HUD and board, 1080x1300 of its 1080x2338) as tall as the
// frame over a blurred copy of itself; the phone beat is the computer's page with the phone's page in a phone's frame beside it.
const GAME = { fit: "blur", region: T.gameRegion ?? [1080, 1300, 0, 209] }; // v3: [1080, 1410, 0, 209], the board and the card's button
const PIP = { h: 940, x: 1330, y: 70 };
const pipW = Math.round((PIP.h * 1080) / 2338 / 2) * 2;

{
  const c = mk("w45", "typeplay-demo-45s-16x9.mp4", [1920, 1080]);
  segment(c, { src: "p-play", ...GAME, pieces: P(T.p.hook), overlays: [cap("I typed *ONE* sentence.", 0.15, 2.85)] });
  segment(c, { src: "d-type", pieces: P(T.d.typing), overlays: [cap("This is what I typed.", 0.3, 2.8)] });
  segment(c, { src: "d-type", pieces: P(T.d.price), overlays: [cap(`Free plan. ${T.estimate}.`, 0.2, 2.7)] });
  // The real Build press: the first take's screencast (CSS-size frames, 1280x720), the one build of the clip; it ends on
  // "Starting…", before the empty loading page.
  segment(c, { src: T.d.pressSrc ?? "old-d-type-cast", pieces: P(T.d.press) });
  wait(c, "d-wait", 9, `Real time: ${realMin} min.`);
  segment(c, { src: "d-still", pieces: [{ from: 0, to: 3 }], overlays: [cap(T.chargeCap ?? `${T.credits} credits. Version 1.`, 0.2, 2.8)] });
  segment(c, { src: "p-play", ...GAME, pieces: P(T.p.play), overlays: [cap("It plays in your browser.", 0.3, 2.8), cap("Match 3. They pop.", ...(T.capTimes?.w45Pop ?? [3.6, 2.8]))] });
  segment(c, {
    src: "d-play",
    pieces: P(T.d.other),
    pip: { src: "p-play", pieces: P(T.p.other), ...PIP },
    overlays: [{ kind: "phone", box: [PIP.x, PIP.y, pipW, PIP.h], at: 0, dur: 99 }, cap("Same game, phone size.", 0.3, 2.8), cap("Computer or phone.", 3.1, 2.2)],
  });
  segment(c, { src: "end", hold: 4, overlays: [{ kind: "end", text: END, at: 0, dur: 4 }] });
}
{
  const c = mk("v45", "typeplay-demo-45s-9x16.mp4", [1080, 1920], { place: { wait: { fit: "crop", cropY: T.p.waitCropY } } });
  const pc = { fit: "crop", cropY: T.p.playCropY };
  segment(c, { src: "p-play", ...pc, pieces: P(T.p.hook), overlays: [cap("I typed *ONE* sentence.", 0.15, 2.85)] });
  segment(c, { src: "p-type", fit: "crop", cropY: 0, pieces: P(T.p.typing), overlays: [cap("This is what I typed.", 0.3, 2.8)] });
  segment(c, { src: "p-type", fit: "crop", cropY: T.p.priceCropY, pieces: P(T.p.price), overlays: [cap(`Free plan. ${T.estimate}.`, 0.2, 2.7)] });
  wait(c, "p-wait", 9, `Real time: ${realMin} min.`);
  // Lower, so the app's own "version 1" line above it shows (round 1).
  segment(c, { src: "p-still", fit: "crop", cropY: 0, pieces: [{ from: 0, to: 3 }], overlays: [cap(T.chargeCap ?? `${T.credits} credits. Version 1.`, 0.2, 2.8, 0.62)] });
  // Round 1: the computer beat is gone (its game was ~340 px in a black box); its time went to more phone play.
  segment(c, {
    src: T.p.playLongSrc ?? "p-play",
    ...pc,
    pieces: P(T.p.playLong),
    // v2: the first play caption sits low (62%), in the card's empty lower part: at 20% it covered "Level clear!" for ~2 s.
    overlays: [cap("It plays in your browser.", 0.3, 2.8, 0.62), cap("Match 3. They pop.", ...(T.capTimes?.v45Pop ?? [3.6, 2.8])), cap(`${T.levels ?? 5} levels to clear.`, ...(T.capTimes?.v45Levels ?? [7.0, 2.8])), cap("Made on the Free plan.", ...(T.capTimes?.v45Free ?? [10.4, 2.8]))],
  });
  segment(c, { src: "end", hold: 4, overlays: [{ kind: "end", text: END, at: 0, dur: 4 }] });
}
{
  const c = mk("v15", "typeplay-demo-15s-9x16.mp4", [1080, 1920], { place: { wait: { fit: "crop", cropY: T.p.waitCropY } } });
  const pc = { fit: "crop", cropY: T.p.playCropY };
  segment(c, { src: "p-play", ...pc, pieces: P(T.p.hook15), overlays: [cap("I typed *ONE* sentence.", 0.1, 2.5)] });
  segment(c, { src: "p-type", fit: "crop", cropY: 0, pieces: P(T.p.typeShort), overlays: [cap("This is what I typed.", 0.15, 2.5)] });
  wait(c, "p-wait", T.wait15 ?? 3.8, `Real time: ${realMin} min.`);
  segment(c, { src: T.p.playShortSrc ?? "p-play", ...pc, pieces: P(T.p.playShort), overlays: [cap("Then I played it.", ...(T.capTimes?.v15Played ?? [0.15, 2.6, 0.62]))] });
  segment(c, { src: "end", hold: T.end15 ?? 3, overlays: [{ kind: "end", text: END, at: 0, dur: T.end15 ?? 3 }] });
}
{
  // The GIF: a loop that fades from ink and back to ink (round 1: a smooth seam), the play part cropped to the game, and a
  // small typeplay.app tag throughout.
  const c = mk("gif", "typeplay-demo.gif", [800, 450], { gif: { fps: 12 }, crf: 14 });
  const tag = (dur) => ({ kind: "tag", text: "typeplay.app", at: 0, dur });
  segment(c, { src: "d-type", fade: [0.35, 0.01], pieces: P(T.d.typeGif), overlays: [cap("I typed *ONE* sentence.", ...(T.capTimes?.gifTyped ?? [0.1, 2.8])), tag(9)] });
  wait(c, "d-wait", T.waitGif ?? 3, `Real time: ${realMin} min.`, [tag(9)]);
  segment(c, { src: "p-play", ...GAME, fade: [0.01, 0.4], pieces: P(T.p.playGif), overlays: [cap("Then I played it.", ...(T.capTimes?.gifPlayed ?? [0.1, 3.2])), tag(9)] });
}

const only = process.env.DEMO_CUTS?.split(",");
if (only) cuts.splice(0, cuts.length, ...cuts.filter((c) => only.includes(c.name)));
pngs.splice(0, pngs.length, ...pngs.filter((o) => cuts.some((c) => c.segments.some((s) => s.inputs.includes(o.file)))));
await drawOverlays();
for (const c of cuts) render(c);
