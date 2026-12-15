// Google Play store pictures from a game's web export, made in the hidden browser (tools/web.mjs): 2-6 screenshots of
// real play at exactly 1080×1920 (portrait) or 1920×1080 (landscape), PNG with no alpha, and the 1024×500 JPEG feature
// graphic made from the game's own pictures (its best play shot, its icon, its name). No AI, no network beyond the
// local server, no credits; about half a minute.
//
//   node packages/agent/tools/store-shots.mjs --web <folder with index.html> --out <folder>
//        --orientation portrait|landscape --name "<App name>" [--icon <png>] [--genre <genre>] [--device android|iphone|steam]
//
// --device steam (the Steam guide, 2026-12-15): the game is played on a 1920×1080 desktop page with the mouse and keys (no
// touch screen, so a game shows no touch buttons), up to 8 screenshots (Steam asks for at least 5, 1920×1080 or more at
// 16:9), and after the feature graphic the Steam capsules in Steam's sizes, made the same way (STEAM_CAPSULES; the rules
// and their sources: apps/web/src/content/steam.ts): only the name on them (Steam: no text beyond the game's title), the
// library hero with no text at all, the library logo as the name alone on a see-through PNG. The result line gains
// `capsules: [{ name, role, width, height }]`.
//
// Writes shot-1.png … shot-N.png (best first, the start screen last) and feature.jpg into --out, and prints exactly
// one stdout line: `@@store {"ok":true,"orientation":…,"shots":[{name,width,height,moment}],"feature":{…},"ms":…}`
// (exit 0) or `@@store {"ok":false,"error":"<one plain sentence>"}` (exit 1). Progress goes to stderr.
// The server's runner job `store` runs it after a web export of the game's committed files (facts: the Play wizard
// job, 2026-11-22; Play's picture rules: docs/research/android-export-2026.md and the wizard's research R14-R17).
//
// How the pictures are made:
// - The page is exactly the picture's size at device scale 1, as a touch screen (a phone: the game shows its touch
//   controls). Godot stretches canvas_items to the canvas, so the game draws every line at 1080×1920 itself (checked
//   11-22 against 540×960 at 2x: the same pixels; 1x also stays sharp for a game that turns hiDPI off).
// - The start screen once the game has loaded, then a tap + Space and pictures over ~20 s of play. Action games are
//   kept going by genre (taps at a beat, held arrows, a finger that steers) so the pictures show play, and a tap after
//   a game over restarts it; puzzle and tower defence get the one start tap (tower defence: Space sends a wave).
// - Pictures that are one colour (still loading) and near-duplicates are dropped; a picture much darker than the
//   game's other play pictures (a panel over the dimmed game: a game over or a pause) goes when there are enough
//   others. A calm game whose board barely changed gets a few more moves until 3 differ (Play: 3 for a game's big
//   spots).
// - The feature graphic is drawn on a canvas in the same browser (its fonts, its text rendering): a play shot cut to
//   its best 1024:500 window (colourful detail, no text, towards the middle; never the HUD strip at the top or the
//   controls at the bottom),
//   graded to stay vibrant (Play: not a white, black or dark-grey base), the icon tile and the name in Lilita One
//   (OFL, tools/fonts/; other scripts in DejaVu Sans Bold in the Linux runner, Segoe UI Black on Windows) in the game's own colours, centred.
//   Only the app's name is written on it: no "New", "Best", "#1" or "Play now" (Play's rules for store pictures).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { decodePng } from './colours.mjs';
import { openPage, serve, sleep } from './web.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const FONT_FILE = join(HERE, 'fonts', 'LilitaOne-Regular.ttf');
export const SIZES = { portrait: { width: 1080, height: 1920 }, landscape: { width: 1920, height: 1080 } };
/** --device iphone: App Store Connect's required class, the iPhone 6.9" display (1206×2622 or its landscape). */
export const IPHONE = { portrait: { width: 1206, height: 2622 }, landscape: { width: 2622, height: 1206 } };
export const FEATURE = { width: 1024, height: 500 };
/** --device steam: Steam's screenshots, "1920x1080 minimum. 16:9 aspect ratio", at least 5 (partner.steamgames.com/doc/store/assets/standard). */
export const STEAM_SHOT = { width: 1920, height: 1080 };
export const STEAM_MIN_SHOTS = 5;
export const STEAM_MAX_SHOTS = 8;
/** Steam's capsules and library pictures (partner.steamgames.com/doc/store/assets/standard and …/libraryassets, read
 * 2026-12-15). `text`: the name on it; `icon`: the icon tile beside the name (wide ones only); `logo`: the name alone on
 * a see-through PNG; neither: art only (the library hero: "This image cannot include any text"). The library header
 * (920×430) is left out: Steam uses the header capsule when it isn't set. */
export const STEAM_CAPSULES = [
  { name: 'capsule-header.jpg', role: 'header', width: 920, height: 430, text: true, icon: true },
  { name: 'capsule-small.jpg', role: 'small', width: 462, height: 174, text: true },
  { name: 'capsule-main.jpg', role: 'main', width: 1232, height: 706, text: true, icon: true },
  { name: 'capsule-vertical.jpg', role: 'vertical', width: 748, height: 896, text: true },
  { name: 'library-capsule.jpg', role: 'library_capsule', width: 600, height: 900, text: true },
  { name: 'library-hero.jpg', role: 'library_hero', width: 3840, height: 1240 },
  { name: 'library-logo.png', role: 'library_logo', width: 1280, height: 720, logo: true },
];
export const MAX_SHOT_BYTES = 8 * 1024 * 1024; // Play: "up to 8 MB each"
export const MAX_ICON_BYTES = 1024 * 1024;
export const MAX_SHOTS = 6;
export const NAME_MAX = 30; // Play's title limit
const LOAD_TIMEOUT_MS = 60_000;
/** A failure whose message is the one plain sentence the owner sees (no paths, no stack). */
export class StoreError extends Error {}
const TOTAL_TIMEOUT_MS = 170_000;
const STEAM_TIMEOUT_MS = 260_000;

// ---- Arguments -----------------------------------------------------------------------------------------------------

/** The CLI's options, or an Error with one plain sentence. Paths come back absolute. */
export function parseArgs(argv) {
  const known = new Set(['web', 'out', 'orientation', 'name', 'icon', 'genre', 'device']);
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!flag.startsWith('--')) throw new StoreError(`Unexpected argument "${flag}": options are --web, --out, --orientation, --name, --icon, --genre and --device.`);
    const key = flag.slice(2);
    if (!known.has(key)) throw new StoreError(`Unknown option ${flag}: options are --web, --out, --orientation, --name, --icon, --genre and --device.`);
    if (argv[i + 1] === undefined) throw new StoreError(`${flag} needs a value.`);
    o[key] = argv[i + 1];
  }
  if (!o.web) throw new StoreError("--web is required: the folder with the game's web export (index.html).");
  if (!o.out) throw new StoreError('--out is required: the folder the pictures go into.');
  if (o.orientation !== 'portrait' && o.orientation !== 'landscape') throw new StoreError('--orientation must be portrait or landscape.');
  if (o.device !== undefined && o.device !== 'android' && o.device !== 'iphone' && o.device !== 'steam') throw new StoreError('--device must be android, iphone or steam.');
  const name = String(o.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw new StoreError('--name is required: the app name the feature graphic shows.');
  const length = [...name].length;
  if (length > NAME_MAX) throw new StoreError(`The app name is ${length} characters long, and Google Play allows at most ${NAME_MAX}.`);
  return {
    web: resolve(o.web), out: resolve(o.out), orientation: o.orientation, name,
    icon: o.icon ? resolve(o.icon) : null, genre: o.genre ?? null, kind: genreKind(o.genre), device: o.device ?? 'android',
  };
}

/** How a genre is played for the pictures: the agent's genre ids (packages/agent/genres), loosely matched. */
export function genreKind(genre) {
  const g = String(genre ?? '').toLowerCase();
  if (/puzzle|match/.test(g)) return 'puzzle';
  if (/tower|defen[cs]e/.test(g)) return 'towerdefence';
  if (/rac(er|ing)|driv/.test(g)) return 'racer';
  if (/platform/.test(g)) return 'platformer';
  if (/shoot/.test(g)) return 'shooter';
  if (/adventure/.test(g)) return 'adventure';
  if (/run/.test(g)) return 'runner';
  if (/arcade/.test(g)) return 'arcade';
  return 'other';
}

/** When the pictures are taken (ms after the start tap). Calm games (no input after the start) get fewer. */
export function playPlan(kind) {
  if (kind === 'puzzle') return { calm: true, captures: [2500, 6000, 10000] };
  // Tower defence: Space sends the next wave (genres/towerdefence), so the later pictures show more enemies walking.
  if (kind === 'towerdefence') return { calm: true, captures: [3000, 7000, 11000, 15000, 19000] };
  return { calm: false, captures: [2500, 4500, 6500, 9000, 11500, 14000, 16500, 19000, 21500] };
}

// ---- PNG and JPEG --------------------------------------------------------------------------------------------------

/** The header of a PNG: { width, height, depth, colorType } (colorType 2 = RGB, no alpha; 6 = RGBA). */
export function pngInfo(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), depth: buf[24], colorType: buf[25] };
}

/** An 8-bit RGB PNG (colour type 2: no alpha) of `rgb` (width × height × 3 bytes); each row takes its best filter. */
export function encodePngRgb(width, height, rgb) {
  const stride = width * 3;
  const out = Buffer.alloc((stride + 1) * height);
  const cand = [0, 1, 2, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const row = y * stride, up = row - stride;
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 4; f++) {
      const kind = [0, 1, 2, 4][f], buf = cand[f];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const v = rgb[row + i], a = i >= 3 ? rgb[row + i - 3] : 0, b = y ? rgb[up + i] : 0, c = y && i >= 3 ? rgb[up + i - 3] : 0;
        let pred = 0;
        if (kind === 1) pred = a;
        else if (kind === 2) pred = b;
        else if (kind === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const d = (v - pred) & 255;
        buf[i] = d;
        sum += d < 128 ? d : 256 - d;
      }
      if (sum < bestSum) { bestSum = sum; best = f; }
    }
    out[y * (stride + 1)] = [0, 1, 2, 4][best];
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(out, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The PNG as 8-bit RGB with no alpha: returned as it is when it already is one (the browser's screenshots are). */
export function toRgbPng(buf) {
  const info = pngInfo(buf);
  if (info.colorType === 2 && info.depth === 8) return buf;
  const { width, height, rgba } = decodePng(buf);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
  return encodePngRgb(width, height, rgb);
}

/** A JPEG's frame: { width, height, components } from its SOF marker, plus whether it starts and ends right. */
export function jpegInfo(buf) {
  const soi = buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;
  const eoi = buf.length > 4 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  let pos = 2;
  while (soi && pos + 9 < buf.length) {
    if (buf[pos] !== 0xff) return null;
    const marker = buf[pos + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { pos += 2; continue; }
    const len = buf.readUInt16BE(pos + 2);
    // SOF0-SOF15, except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: buf.readUInt16BE(pos + 7), height: buf.readUInt16BE(pos + 5), components: buf[pos + 9], soi, eoi };
    }
    pos += 2 + len;
  }
  return null;
}

// ---- What a picture shows ------------------------------------------------------------------------------------------

/** Mean colour per cell of a cols × rows grid: { cols, rows, data: Float32Array(cols × rows × 3) }. */
export function thumb(img, cols, rows) {
  const { width, height, rgba } = img;
  const data = new Float32Array(cols * rows * 3), count = new Float32Array(cols * rows);
  for (let y = 0; y < height; y++) {
    const cy = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++) {
      const cell = cy * cols + Math.min(cols - 1, Math.floor((x * cols) / width)), o = (y * width + x) * 4;
      data[cell * 3] += rgba[o]; data[cell * 3 + 1] += rgba[o + 1]; data[cell * 3 + 2] += rgba[o + 2]; count[cell]++;
    }
  }
  for (let i = 0; i < count.length; i++) for (let k = 0; k < 3; k++) data[i * 3 + k] /= count[i] || 1;
  return { cols, rows, data };
}

/** Near one colour (a loading screen, a flat fill): almost every cell within `tolerance` of the median colour. */
export function isBlank(th, { tolerance = 20, share = 0.95 } = {}) {
  const n = th.cols * th.rows;
  const median = [0, 1, 2].map((k) => {
    const v = Array.from({ length: n }, (_, i) => th.data[i * 3 + k]).sort((a, b) => a - b);
    return v[n >> 1];
  });
  let near = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.max(...[0, 1, 2].map((k) => Math.abs(th.data[i * 3 + k] - median[k])));
    if (d <= tolerance) near++;
  }
  return near / n >= share;
}

/** How two pictures differ: the mean difference (0-255) and the share of cells whose colour changed by more than 28. */
export function difference(a, b) {
  const n = a.cols * a.rows;
  let sum = 0, changed = 0;
  for (let i = 0; i < n; i++) {
    let most = 0;
    for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i * 3 + k] - b.data[i * 3 + k]); sum += d; if (d > most) most = d; }
    if (most > 28) changed++;
  }
  return { mean: sum / (n * 3), changed: changed / n };
}

/** The same screen give or take a blink: hardly any cell changed. */
export function isNearDuplicate(a, b, { changed = 0.02, mean = 4 } = {}) {
  const d = difference(a, b);
  return d.changed < changed && d.mean < mean;
}

/**
 * What a picture holds, on a quarter-size copy: `detail` = edges per pixel (|dx| + |dy| of the grey), `colourful` =
 * Hasler and Süsstrunk's measure, `lum` = mean light (0-255). `grid` (cells of `cellPx` source pixels) is for the
 * feature graphic's window: `art` sums the edges weighted by colour (game art is colourful), `text` the edges of
 * cells made mostly of thin light strokes beside dark ones (a game's labels: hints, level titles, HUD numbers; white
 * letters with a dark outline). A light board, snow or a cloud is one long light run, not a stroke, and stays art.
 * Coloured letters with an outline (a call-out: Sky Hopper's red "Whoops!", its green level name) are short runs of
 * one fill colour between thin dark outlines; outlined game art has long runs inside its shapes, so a cell where half
 * the outlined inside is such short runs is lettering too.
 */
export function detailOf(img, { step = 4, cellPx = 40 } = {}) {
  const { width, height, rgba } = img;
  const w = Math.floor(width / step), h = Math.floor(height / step);
  const grey = new Float32Array(w * h), sat = new Float32Array(w * h), pale = new Uint8Array(w * h), rgb = new Uint8Array(w * h * 3);
  let rg = 0, yb = 0, rg2 = 0, yb2 = 0, lum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = ((y * step + (step >> 1)) * width + x * step + (step >> 1)) * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2], i = y * w + x;
      const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, max = Math.max(r, g, b), s = max ? (max - Math.min(r, g, b)) / max : 0;
      // pale: white, cream or beige (letters), not gold or lit windows
      grey[i] = Y; sat[i] = s; pale[i] = Y > 160 && s < 0.45 ? 1 : 0; lum += Y;
      rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
      const a = r - g, c = 0.5 * (r + g) - b;
      rg += a; yb += c; rg2 += a * a; yb2 += c * c;
    }
  }
  const n = w * h;
  const mrg = rg / n, myb = yb / n;
  const colourful = Math.sqrt(Math.max(0, rg2 / n - mrg * mrg) + Math.max(0, yb2 / n - myb * myb)) + 0.3 * Math.sqrt(mrg * mrg + myb * myb);
  // Thin light strokes: a run of at most 2 light samples (8 px) across or down, with dark samples on both sides.
  const stroke = new Uint8Array(n);
  const runs = (len, count, at) => {
    for (let line = 0; line < count; line++) {
      for (let p = 0; p < len; ) {
        if (!pale[at(line, p)]) { p++; continue; }
        let e = p;
        while (e < len && pale[at(line, e)]) e++;
        const dark = (q) => q >= 0 && q < len && grey[at(line, q)] < 100;
        if (e - p <= 2 && (dark(p - 1) || dark(p - 2)) && (dark(e) || dark(e + 1))) for (let k = p; k < e; k++) stroke[at(line, k)] = 1;
        p = e;
      }
    }
  };
  runs(w, h, (y, x) => y * w + x);
  runs(h, w, (x, y) => y * w + x);
  // Outlined coloured letters: a run of at most 4 samples (16 px) of one colour (channels within 50) with dark (grey
  // < 80, 40 darker than the fill) right at both ends, that dark an outline (light again within 3 samples, 12 px).
  const fill = new Uint8Array(n), inside = new Uint8Array(n);
  const fills = (len, count, at) => {
    const dark = (line, q) => q >= 0 && q < len && grey[at(line, q)] < 80;
    const outline = (line, q, dir) => {
      for (let k = 1; k <= 3; k++) { const r = q + dir * k; if (r < 0 || r >= len) return false; if (grey[at(line, r)] >= 80) return true; }
      return false;
    };
    for (let line = 0; line < count; line++) {
      for (let p = 0; p < len; ) {
        if (dark(line, p)) { p++; continue; }
        let e = p, gmin = 255;
        const lo = [255, 255, 255], hi = [0, 0, 0];
        while (e < len && !dark(line, e)) {
          const i = at(line, e);
          for (let k = 0; k < 3; k++) { const v = rgb[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
          if (grey[i] < gmin) gmin = grey[i];
          e++;
        }
        if (dark(line, p - 1) && dark(line, e) && outline(line, p - 1, -1) && outline(line, e, 1)) {
          const one = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) <= 50 && gmin - Math.max(grey[at(line, p - 1)], grey[at(line, e)]) > 40;
          for (let k = p; k < e; k++) { inside[at(line, k)] = 1; if (one && e - p <= 4) fill[at(line, k)] = 1; }
        }
        p = e;
      }
    }
  };
  fills(w, h, (y, x) => y * w + x);
  fills(h, w, (x, y) => y * w + x);
  const per = cellPx / step;
  const cols = Math.ceil(w / per), rows = Math.ceil(h / per);
  const art = new Float32Array(cols * rows), text = new Float32Array(cols * rows), all = new Float32Array(cols * rows);
  const fillN = new Uint16Array(cols * rows), insideN = new Uint16Array(cols * rows);
  let total = 0;
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const i = y * w + x;
      const v = Math.abs(grey[i] - grey[i - 1]) + Math.abs(grey[i] - grey[i - w]);
      total += v;
      const cell = Math.floor(y / per) * cols + Math.floor(x / per);
      all[cell] += v;
      if (v > 60 && (stroke[i] || stroke[i - 1] || stroke[i - w])) text[cell] += v;
      art[cell] += v * (0.5 + sat[i]);
      fillN[cell] += fill[i]; insideN[cell] += inside[i];
    }
  }
  for (let k = 0; k < all.length; k++) {
    if (fillN[k] >= 16 && fillN[k] >= 0.5 * insideN[k]) { text[k] = Math.max(text[k], all[k]); art[k] = 0; }
    else if (all[k] > 0 && text[k] / all[k] >= 0.4) art[k] = 0;
    else text[k] = 0;
  }
  return { detail: total / n, colourful, lum: lum / n, grid: { cols, rows, cellPx, art, text } };
}

/**
 * The feature graphic's window in a shot: a source rectangle { x, y, w, h } of the graphic's shape (1024:500),
 * `widthFrac` of the shot wide (less when that is taller than the rows between the HUD strip, the `top` share of the
 * height, and the controls, `bottom`). Placed where the shot has the most colourful detail and the least text, with
 * a pull towards (0.5, `centreY`) (`sigma`, in shares of the shot: the play field is in the middle, its UI at the
 * edges; portrait games play below the middle and put their call-outs, "Faster!", a level's name, above it).
 * Returns the window and its `score` (to compare shots of the same size).
 */
export function chooseWindow(grid, width, height, { aspect = FEATURE.width / FEATURE.height, top = 0.1, bottom = 0.1, widthFrac = 1, sigma = 0.2, centreY = 0.5, textWeight = 4 } = {}) {
  const freeTop = Math.round(height * top), freeH = height - freeTop - Math.round(height * bottom);
  let w = Math.round(width * widthFrac), h = Math.round(w / aspect);
  if (h > freeH) { h = freeH; w = Math.round(h * aspect); }
  const { cols, rows, cellPx } = grid;
  const table = (data) => { // summed-area table
    const t = new Float64Array((cols + 1) * (rows + 1));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      t[(r + 1) * (cols + 1) + c + 1] = data[r * cols + c] + t[r * (cols + 1) + c + 1] + t[(r + 1) * (cols + 1) + c] - t[r * (cols + 1) + c];
    }
    return (c0, r0, c1, r1) => t[r1 * (cols + 1) + c1] - t[r0 * (cols + 1) + c1] - t[r1 * (cols + 1) + c0] + t[r0 * (cols + 1) + c0];
  };
  const art = table(grid.art), text = table(grid.text);
  const cellOf = (px, n) => Math.max(0, Math.min(n, Math.round(px / cellPx)));
  const stepPx = Math.max(4, Math.round(cellPx / 2));
  let best = null;
  for (let y = freeTop; y <= freeTop + freeH - h; y += stepPx) {
    for (let x = 0; x <= width - w; x += stepPx) {
      const c0 = cellOf(x, cols), r0 = cellOf(y, rows), c1 = cellOf(x + w, cols), r1 = cellOf(y + h, rows);
      const dx = (x + w / 2) / width - 0.5, dy = (y + h / 2) / height - centreY;
      const prior = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
      const score = (art(c0, r0, c1, r1) * prior - textWeight * text(c0, r0, c1, r1)) / ((c1 - c0) * (r1 - r0) || 1);
      if (!best || score > best.score) best = { x, y, w, h, score };
    }
  }
  return best ?? { x: Math.round((width - w) / 2), y: freeTop, w, h, score: 0 };
}

/**
 * A play picture's fixed cells: detailed cells (more edges than the picture's mean cell) that stayed the same, within
 * `still`, in another play picture while at least `moved` of its detailed cells changed by more than 12. Over a scene
 * that moves, what stands still is laid over it: a HUD, a joystick, a level's name (Sky Hopper's green "Green Meadow"
 * over its 3D islands, which the lettering test can't see). Cells are those of `thumb` and `detailOf`'s grid (40 px).
 * A game whose camera stands still (a board, a fixed backdrop) has no such pair, and nothing is marked.
 */
export function fixedCells(cand, others, { moved = 0.3, still = 4 } = {}) {
  const { art, text } = cand.grid, n = art.length;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += art[k] + text[k];
  const detailed = Array.from({ length: n }, (_, k) => art[k] + text[k] > sum / n);
  const a = cand.thumb.data, fixed = new Uint8Array(n);
  for (const o of others) {
    const b = o.thumb?.data;
    if (o === cand || !b || b.length !== a.length) continue;
    const diff = new Float32Array(n);
    let count = 0, changed = 0;
    for (let k = 0; k < n; k++) {
      diff[k] = Math.max(Math.abs(a[k * 3] - b[k * 3]), Math.abs(a[k * 3 + 1] - b[k * 3 + 1]), Math.abs(a[k * 3 + 2] - b[k * 3 + 2]));
      if (detailed[k]) { count++; if (diff[k] > 12) changed++; }
    }
    if (!count || changed / count < moved) continue;
    for (let k = 0; k < n; k++) if (detailed[k] && diff[k] <= still) fixed[k] = 1;
  }
  return fixed;
}

/**
 * The grid with its `fixed` cells no longer art that draws the window (a level's name, bright and outlined, outscored
 * Sky Hopper's islands) but lettering at a quarter of their art (with `chooseWindow`'s textWeight 4, each costs what
 * it would have earned). Not more: a tiled ground that scrolls by looks fixed too.
 */
export function withFixed(grid, fixed) {
  const art = Float32Array.from(grid.art), text = Float32Array.from(grid.text);
  for (let k = 0; k < fixed.length; k++) if (fixed[k]) { text[k] += 0.25 * art[k]; art[k] = 0; }
  return { ...grid, art, text };
}

/** The UI strips the feature graphic's window keeps out of, by genre and orientation (rules/BASE.md, genres/*). */
export function uiStrips(kind, orientation) {
  if (orientation === 'portrait') {
    if (kind === 'towerdefence') return { top: 0.09, bottom: 0.27 }; // top bar; status line, buttons and tower cards
    if (kind === 'racer' || kind === 'platformer' || kind === 'other') return { top: 0.1, bottom: 0.15 }; // ◀ ▶ buttons
    return { top: 0.1, bottom: 0.08 };
  }
  return { top: 0.24, bottom: 0.2 }; // HUD, hints and level names in the top quarter, the thumbs' controls along the bottom
}

const toHsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
export const hsl = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
};

/**
 * The game's colours from a region of a picture: its most frequent strong hue (weighted by saturation), and the
 * picture's light, saturation and near-white / near-black shares. `accent` and `accent2` (the next strong hue, or a
 * neighbour) are vivid versions for the washes; `dark` outlines the name and glows behind it; `light` tops its fill.
 */
export function palette(img, rect = { x: 0, y: 0, w: img.width, h: img.height }, fallbackHue = null) {
  const { width, rgba } = img;
  const bins = new Float64Array(24), sums = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  let n = 0, lum = 0, sat = 0, white = 0, black = 0;
  for (let y = rect.y; y < rect.y + rect.h; y += 3) {
    for (let x = rect.x; x < rect.x + rect.w; x += 3) {
      const o = (y * width + x) * 4, r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b), s = max ? (max - min) / max : 0;
      const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      n++; lum += L; sat += s;
      if (r >= 235 && g >= 235 && b >= 235) white++;
      if (L <= 25) black++;
      if (s >= 0.3 && max >= 60 && max <= 250) {
        const [h] = toHsl(r, g, b), bin = Math.floor(h / 15) % 24, wgt = s * s;
        bins[bin] += wgt; sums[bin][0] += r * wgt; sums[bin][1] += g * wgt; sums[bin][2] += b * wgt; sums[bin][3] += wgt;
      }
    }
  }
  const strong = bins.reduce((a, v) => a + v, 0);
  const order = [...bins.keys()].sort((a, b) => bins[b] - bins[a]);
  let hue, hue2;
  if (strong / Math.max(1, n) > 0.01) {
    const top = order[0], [r, g, b] = sums[top].slice(0, 3).map((v) => v / sums[top][3]);
    hue = toHsl(r, g, b)[0];
    // A second hue at least 45° away that is a real part of the picture, else a neighbour of the first.
    const second = order.slice(1).find((bin) => bins[bin] > bins[top] * 0.15 && Math.min(Math.abs(bin - top), 24 - Math.abs(bin - top)) >= 3);
    hue2 = second !== undefined ? toHsl(...sums[second].slice(0, 3).map((v) => v / sums[second][3]))[0] : (hue + 35) % 360;
  } else {
    hue = fallbackHue ?? 28; // a grey picture with no icon colour: a warm orange
    hue2 = (hue + 35) % 360;
  }
  return {
    hue, hue2, lum: lum / n, sat: sat / n, white: white / n, black: black / n,
    accent: hsl(hue, 0.85, 0.55), accent2: hsl(hue2, 0.85, 0.58), dark: hsl(hue, 0.62, 0.14), light: hsl(hue, 0.95, 0.86),
  };
}

/** How the feature graphic's base is graded so it reads vibrant: CSS filter numbers and blend strengths (0-1). */
export function toneFor(p, boost = 0) {
  const t = {
    brightness: p.lum < 80 ? 1 + Math.min(0.5, (80 - p.lum) / 100) : p.lum > 195 ? 0.9 : 1,
    saturate: p.sat < 0.2 ? 1.6 : p.sat < 0.35 || p.lum > 195 ? 1.35 : 1.15,
    contrast: 1.05,
    tint: p.sat < 0.12 ? 0.35 : 0, // a grey base takes the accent's colour ('color' blend)
    lift: p.lum < 55 ? 0.34 : p.lum < 85 ? 0.2 : 0, // a dark base: the accent screened over it
    deepen: p.white > 0.3 ? 0.3 : 0, // a white base (snow, paper): the accent multiplied in; a light one is only darkened
    glow: 0.6, // the game's dark colour behind the name, for legibility
  };
  if (boost) {
    t.saturate += 0.35 * boost;
    t.tint = Math.min(0.7, t.tint + 0.2 * boost);
    if (p.lum < 120) { t.lift = Math.min(0.7, t.lift + 0.2 * boost); t.brightness += 0.15 * boost; }
    else t.deepen = Math.min(0.6, t.deepen + 0.15 * boost);
    t.glow = Math.max(0.35, t.glow - 0.12 * boost);
  }
  return t;
}

/** Play's feature graphic rule: vibrant colours, not a pure white, black or dark-grey base (R15). */
export function isVibrant(s) {
  return s.sat >= 0.22 && s.lum >= 50 && s.lum <= 215 && s.black < 0.35 && s.white < 0.35;
}

/**
 * The name's lines and font size for a box: one line, or two balanced lines when that makes the text at least
 * `twoLineGain` times bigger. `measure(text, size)` is the text's width at that size (text scales with its size).
 * No ellipsis and no overflow: a long name gets smaller. Used in the page too, so no outside names.
 */
export function fitName(name, measure, { maxWidth, maxHeight, maxSize = 120, lineHeight = 1.05, twoLineGain = 1.2 } = {}) {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const text = words.join(' ');
  const per = (s) => Math.max(1e-6, measure(s, 100) / 100);
  const single = Math.min(maxSize, maxWidth / per(text), maxHeight / lineHeight);
  let best = { lines: [text], size: single };
  let two = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const size = Math.min(maxSize, maxWidth / Math.max(per(a), per(b)), maxHeight / (2 * lineHeight));
    // Balanced first: the bigger size; on a tie, the line break nearer the middle.
    if (!two || size > two.size + 0.01) two = { lines: [a, b], size };
  }
  if (two && two.size > single * twoLineGain) best = two;
  return { lines: best.lines, size: Math.floor(best.size) };
}

/** Cells of lettering (detailOf's text grid) in the middle of a picture: rows 30-70 %, columns 10-90 %. */
export function middleText(c) {
  const g = c.grid;
  if (!g) return 0;
  let n = 0;
  for (let r = Math.floor(g.rows * 0.3); r < Math.ceil(g.rows * 0.7); r++) {
    for (let k = Math.floor(g.cols * 0.1); k < Math.ceil(g.cols * 0.9); k++) if (g.text[r * g.cols + k] > 0) n++;
  }
  return n;
}

/**
 * Panels over the game (a game over, a pause, a level done) in play pictures. Two signs, either enough:
 * - lettering in the middle: a panel's lines ("Oops!", the score, "Again") where play has little, at least 20 cells,
 *   40 % of the title panel's and 3 times the least wordy play picture's plus 10 (a racer's white kerbs read as
 *   strokes too, in every picture of it). Measured 11-22: game-over panels 33-36 cells, titles 53-107, play 0-8
 *   (racer 16-52 with a title of 91);
 * - the title panel's look: every panel of a game has one look (rules/BASE.md "One look"). The start screen's flat
 *   cells (a StyleBoxFlat, the dimmed game behind it) that differ from a play picture unlike it (not the very least like it) are the panel;
 *   a picture matching the start screen on 40 % of them has it up (play pictures measured at most 18 %).
 * Returns a predicate on candidates; never true without a start screen.
 */
export function overlayTest(start, play) {
  if (!start || !play.length) return () => false;
  const most = (p, q, i, j = i) => Math.max(Math.abs(p.data[i * 3] - q.data[j * 3]), Math.abs(p.data[i * 3 + 1] - q.data[j * 3 + 1]), Math.abs(p.data[i * 3 + 2] - q.data[j * 3 + 2]));
  // The play picture to compare with: one of the most unlike the start screen, but not the single most unlike: a
  // stage in another colour (Rooftop Ninja's pink sky, 12-16) made every cell of the title's backdrop "the panel", and
  // then 12 of 15 ordinary play pictures had it up. A quarter of the way down the list, past an outlier or two.
  const byDiff = play.map((c) => [difference(c.thumb, start.thumb).mean, c]).sort((a, b) => b[0] - a[0]);
  const ref = byDiff[Math.floor(byDiff.length / 4)][1];
  const { cols, rows } = start.thumb, n = cols * rows, mask = [];
  const flat = (i) => {
    const r = Math.floor(i / cols), k = i % cols;
    return [[r - 1, k], [r + 1, k], [r, k - 1], [r, k + 1]].every(([y, x]) => y < 0 || x < 0 || y >= rows || x >= cols || most(start.thumb, start.thumb, i, y * cols + x) <= 14);
  };
  for (let i = 0; i < n; i++) if (most(start.thumb, ref.thumb, i) > 40 && flat(i)) mask.push(i);
  const words = Math.max(20, 0.4 * middleText(start), 3 * Math.min(...play.map(middleText)) + 10);
  return (c) => c !== ref && (middleText(c) >= words
    || (mask.length >= n * 0.03 && mask.filter((i) => most(c.thumb, start.thumb, i) <= 24).length / mask.length >= 0.4));
}

/**
 * Which pictures go in the listing, best first: blank ones out; play pictures by detail and colour; a panel over the
 * game (overlayTest) or a dimmed one (much darker than the game's other play pictures) after the others, and out when
 * the others and the start screen make 3; near-duplicates of a better one out; the start screen last when it differs
 * from them all. At most `max`. `min` (Steam: Valve asks for at least 5 pictures of play): when fewer play pictures are
 * left than that, the best near-duplicates that aren't dimmed or a panel fill up to it, as alike pictures beat too few.
 */
export function pickShots(cands, { max = MAX_SHOTS, min = 0 } = {}) {
  const usable = cands.filter((c) => !c.blank);
  const start = usable.find((c) => c.moment === 'start');
  const raw = usable.filter((c) => c.moment !== 'start');
  const lums = raw.map((c) => c.lum).sort((a, b) => a - b);
  const median = lums.length ? lums[lums.length >> 1] : 0;
  const isOverlay = overlayTest(start, raw);
  const play = raw
    .map((c) => ({ ...c, dimmed: c.lum < median * 0.72 || isOverlay(c), score: c.detail * (1 + c.colourful / 100) }))
    .sort((a, b) => a.dimmed - b.dimmed || b.score - a.score);
  let picked = [];
  const dupOf = (c) => picked.some((p) => isNearDuplicate(p.thumb, c.thumb));
  const room = start ? max - 1 : max;
  for (const c of play) if (picked.length < room && !dupOf(c)) picked.push(c);
  const clear = picked.filter((c) => !c.dimmed);
  const withStart = start && !picked.concat(clear).some((p) => isNearDuplicate(p.thumb, start.thumb)) ? 1 : 0;
  if (clear.length + withStart >= 3) picked = clear;
  else if (clear.length < picked.length) picked = picked.slice(0, Math.max(clear.length, 3 - withStart));
  for (const c of play) if (picked.length < Math.min(min, room) && !c.dimmed && !picked.includes(c)) picked.push(c);
  if (start && !dupOf(start)) picked.push(start);
  return picked;
}

// ---- The run -------------------------------------------------------------------------------------------------------

const log = (...a) => console.error('[store-shots]', ...a);
const cellsFor = (orientation) => (orientation === 'portrait' ? [27, 48] : [48, 27]); // 40×40-pixel cells

// Keeps an action game going between the pictures, the way its genre is played (packages/agent/genres/*/GENRE.md).
// step(t) is called every ~40 ms with the time since the start tap and acts when its beat is due.
function driver(kind, page, { width, height }) {
  const at = (fx, fy) => [Math.round(width * fx), Math.round(height * fy)];
  const KEYS = { ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37], ArrowRight: ['ArrowRight', 'ArrowRight', 39], ArrowUp: ['ArrowUp', 'ArrowUp', 38], ArrowDown: ['ArrowDown', 'ArrowDown', 40], Space: ['Space', ' ', 32] };
  const held = new Set();
  const hold = async (k) => { if (!held.has(k)) { held.add(k); await page.keyDown(...KEYS[k]); } };
  const free = async (k) => { if (held.has(k)) { held.delete(k); await page.keyUp(...KEYS[k]); } };
  const xs = [0.5, 0.3, 0.7, 0.42, 0.62, 0.36, 0.56];
  let next = 500, beat = 0, nextWalk = 0, walk = 0;
  return {
    async step(t) {
      // Games of no known genre (3D hoppers, steering games) also get arrows held in turn: forward, a turn, forward.
      if (kind === 'other' && t >= nextWalk) {
        const plan = [['ArrowUp', 1500], ['ArrowRight', 500], ['ArrowUp', 1500], ['ArrowLeft', 500]][walk++ % 4];
        for (const k of ['ArrowUp', 'ArrowLeft', 'ArrowRight']) if (k !== plan[0]) await free(k);
        await hold(plan[0]);
        nextWalk = t + plan[1];
      }
      if (t < next) return;
      beat++;
      if (kind === 'platformer') {
        // Run right, jump at a beat (its touch buttons sit in the corners; never tap-anywhere).
        await hold('ArrowRight'); await page.key('Space', ' ', 32, 160); next = t + 750;
      } else if (kind === 'racer') {
        // The car drives itself: short steers left and right.
        await free('ArrowLeft'); await free('ArrowRight');
        const side = beat % 4 === 1 ? 'ArrowLeft' : beat % 4 === 3 ? 'ArrowRight' : null;
        if (side) await hold(side);
        next = t + (side ? 320 : 700);
      } else if (kind === 'shooter') {
        // The ship follows a finger that sweeps side to side; Space held fires on keys.
        await hold('Space');
        await page.touch([at(0.5 + 0.28 * Math.sin(t / 800), 0.8)]);
        next = t + 160;
      } else if (kind === 'adventure') {
        const dirs = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
        for (const d of dirs) await free(d);
        await hold(dirs[beat % 4]);
        if (beat % 2 === 0) await page.key('Space');
        next = t + 900;
      } else if (kind === 'other') {
        // No known genre: Space at the beat (every one-tap game takes it) with the arrows above; no touch, which in a
        // 3D game summons a floating joystick in the middle of the pictures (Sky Hopper, 11-22).
        await page.key('Space');
        next = t + 550;
      } else {
        // One-tap games (runner, flappy, stacker) jump on the touch; catchers follow the finger while it slides
        // across; a game over restarts on it. A short slide from one spot to the next at a beat.
        const [x1, y] = at(xs[beat % xs.length], 0.6), [x2] = at(xs[(beat + 1) % xs.length], 0.6);
        await page.touch([[x1, y]]);
        for (let k = 1; k <= 3; k++) { await sleep(35); await page.touch([[Math.round(x1 + ((x2 - x1) * k) / 3), y]]); }
        await page.touch([]);
        next = t + 550;
      }
    },
    async stop() {
      for (const k of [...held]) await free(k);
      if (page.fingers) await page.touch([]);
    },
  };
}

// More moves for a calm game whose pictures came out alike (Play wants 3 for a game's big spots, R16): swipes across
// the board for a puzzle (a swap, a slide, a push), the next wave for tower defence.
async function moreMoves(kind, page, { width, height }, round) {
  if (kind === 'towerdefence') { await page.key('Space'); return 3500; }
  for (let k = 0; k < 6; k++) {
    const seed = round * 6 + k;
    const x = Math.round(width * (0.25 + ((seed * 0.37) % 0.5))), y = Math.round(height * (0.35 + ((seed * 0.29) % 0.35)));
    const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][seed % 4];
    const len = Math.round(Math.min(width, height) * 0.1);
    await page.touch([[x, y]]);
    for (let s = 1; s <= 4; s++) { await sleep(30); await page.touch([[x + (dx * len * s) / 4, y + (dy * len * s) / 4]]); }
    await page.touch([]);
    await sleep(350);
  }
  return 1500;
}

// The page that draws the feature graphic (served from a temporary folder with the base shot, the icon and the font).
// Runs in the browser: no outside names but `fitName`, passed in.
async function composeInPage(p, fitName) {
  const W = p.width, H = p.height;
  const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const load = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error(`could not load ${src}`)); im.src = src; });
  const face = new FontFace('TPDisplay', await (await fetch(p.font)).arrayBuffer());
  await face.load();
  document.fonts.add(face);
  // Other scripts (Cyrillic, Georgian, Greek…): a heavy face of the machine's own, never a thin one or a faked bold.
  const heavy = new FontFace('TPHeavy', "local('DejaVu Sans Bold'), local('DejaVuSans-Bold'), local('Segoe UI Black'), local('SegoeUI-Black'), local('Arial Black'), local('Arial Bold')");
  try { await heavy.load(); document.fonts.add(heavy); } catch {}
  const base = await load(p.base);
  const icon = p.icon ? await load(p.icon).catch(() => null) : null;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const t = p.tone, col = p.colours, L = p.layout, r = p.rect;
  // A Steam library logo (p.logo): the name alone on a see-through ground; everything else starts from the shot.
  if (!p.logo) {
  // The base: the shot's window, graded.
  g.filter = `saturate(${t.saturate}) brightness(${t.brightness}) contrast(${t.contrast})`;
  g.drawImage(base, r.x, r.y, r.w, r.h, 0, 0, W, H);
  g.filter = 'none';
  const wash = (mode, alpha) => {
    if (!(alpha > 0)) return;
    g.save(); g.globalCompositeOperation = mode; g.globalAlpha = alpha;
    const lg = g.createLinearGradient(0, 0, W, H); lg.addColorStop(0, css(col.accent)); lg.addColorStop(1, css(col.accent2));
    g.fillStyle = lg; g.fillRect(0, 0, W, H); g.restore();
  };
  wash('color', t.tint); wash('screen', t.lift); wash('multiply', t.deepen);
  // Edges a touch deeper in the game's dark colour: frames the middle, where the name is.
  const edge = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
  edge.addColorStop(0, css(col.dark, 0)); edge.addColorStop(1, css(col.dark, 0.38));
  g.fillStyle = edge; g.fillRect(0, 0, W, H);
  }
  // A Steam library hero (p.noText): the art only ("This image cannot include any text").
  let fit = { lines: [], size: 0 }, gx = 0, groupW = 0, groupH = 0, cy = H / 2;
  if (!p.noText) {
  // The name (and the icon beside it), centred.
  const FONT = (s) => `${s}px TPDisplay, TPHeavy, sans-serif`;
  const measure = (text, size) => { g.font = FONT(size); return g.measureText(text).width; };
  const iconSize = icon ? L.icon : 0, gap = icon ? L.gap : 0;
  fit = fitName(p.name, measure, { maxWidth: L.maxWidth - iconSize - gap, maxHeight: L.maxHeight, maxSize: L.maxSize, lineHeight: L.lineHeight });
  const size = fit.size, lh = size * L.lineHeight;
  const widths = fit.lines.map((l) => measure(l, size));
  const textW = Math.max(...widths), textH = fit.lines.length * lh;
  groupW = iconSize + gap + textW; groupH = Math.max(iconSize, textH);
  const cx = W / 2; cy = H / 2 + L.dy; gx = cx - groupW / 2;
  // A glow of the game's dark colour behind the group, so the name reads over any art.
  if (!p.logo) { g.save(); g.translate(cx, cy); g.scale(1, L.glowSquash);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, groupW / 2 + 230);
  glow.addColorStop(0, css(col.dark, t.glow)); glow.addColorStop(0.6, css(col.dark, t.glow * 0.5)); glow.addColorStop(1, css(col.dark, 0));
  g.fillStyle = glow; g.fillRect(-W, -H * 3, W * 2, H * 6); g.restore(); }
  if (icon) {
    const ix = gx, iy = cy - iconSize / 2, rad = iconSize * 0.22, b = Math.max(4, Math.round(iconSize * 0.035));
    g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 30; g.shadowOffsetY = 10;
    g.fillStyle = css(col.light); g.beginPath(); g.roundRect(ix, iy, iconSize, iconSize, rad); g.fill(); g.restore();
    g.save(); g.beginPath(); g.roundRect(ix + b, iy + b, iconSize - 2 * b, iconSize - 2 * b, rad - b); g.clip();
    const s = Math.min(icon.naturalWidth, icon.naturalHeight);
    g.drawImage(icon, (icon.naturalWidth - s) / 2, (icon.naturalHeight - s) / 2, s, s, ix + b, iy + b, iconSize - 2 * b, iconSize - 2 * b);
    g.restore();
  }
  const tx = icon ? gx + iconSize + gap : cx;
  g.textAlign = icon ? 'left' : 'center'; g.textBaseline = 'alphabetic'; g.font = FONT(size); g.lineJoin = 'round'; g.miterLimit = 2;
  // Baselines from the font's own cap height, so the block sits optically centred.
  const m = g.measureText('HAMBURGEFONTS');
  const cap = m.actualBoundingBoxAscent || size * 0.7;
  const ys = fit.lines.map((_, i) => cy - textH / 2 + lh * i + (lh + cap) / 2);
  g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = size * 0.35; g.shadowOffsetY = size * 0.08;
  g.fillStyle = css(col.dark); g.strokeStyle = css(col.dark); g.lineWidth = size * 0.2;
  fit.lines.forEach((l, i) => { g.strokeText(l, tx, ys[i] + size * 0.07); g.fillText(l, tx, ys[i] + size * 0.07); });
  g.restore();
  g.strokeStyle = css(col.dark); g.lineWidth = size * 0.17;
  fit.lines.forEach((l, i) => g.strokeText(l, tx, ys[i]));
  fit.lines.forEach((l, i) => {
    const lg = g.createLinearGradient(0, ys[i] - cap, 0, ys[i]);
    lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.5, '#ffffff'); lg.addColorStop(1, css(col.light));
    g.fillStyle = lg; g.fillText(l, tx, ys[i]);
  });
  }
  // How it reads as a whole (Play: vibrant, not a white, black or dark-grey base).
  const px = g.getImageData(0, 0, W, H).data;
  let n = 0, lum = 0, sat = 0, white = 0, black = 0;
  for (let i = 0; i < px.length; i += 16) {
    const R = px[i], G = px[i + 1], B = px[i + 2], max = Math.max(R, G, B), min = Math.min(R, G, B), Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    n++; lum += Y; sat += max ? (max - min) / max : 0;
    if (R >= 235 && G >= 235 && B >= 235) white++;
    if (Y <= 25) black++;
  }
  let quality = p.quality, jpeg = canvas.toDataURL(p.logo ? 'image/png' : 'image/jpeg', quality);
  while (!p.logo && jpeg.length * 0.75 > p.maxBytes && quality > 0.5) { quality -= 0.08; jpeg = canvas.toDataURL('image/jpeg', quality); }
  return {
    jpeg: jpeg.slice(jpeg.indexOf(',') + 1), quality,
    stats: { lum: lum / n, sat: sat / n, white: white / n, black: black / n },
    fit: { lines: fit.lines, size: fit.size }, group: { x: gx, y: cy - groupH / 2, w: groupW, h: groupH },
  };
}

const COMPOSE_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>feature graphic</title></head>
<body style="margin:0;background:#000"><script>
const fitName = ${fitName.toString()};
const composeInPage = ${composeInPage.toString()};
window.compose = (p) => { window.__out = null; composeInPage(p, fitName).then((r) => { window.__out = r; }, (e) => { window.__out = { error: String((e && e.message) || e) }; }); return 1; };
window.__composeReady = true;
</script></body></html>`;

/** The layout of the feature graphic: everything inside the middle (Play crops the edges in some places). */
export const LAYOUT = { maxWidth: 800, maxHeight: 250, maxSize: 112, lineHeight: 1.04, icon: 176, gap: 34, dy: -6, glowSquash: 0.62 };

/** A Steam capsule's layout: the feature graphic's scaled for the wide ones (header, main), the name nearly filling the
 * small capsule (Steam: its logo "should nearly fill the small capsule"), a narrower block on the tall ones, the name
 * alone for the library logo. */
export function capsuleLayout(c) {
  const W = c.width, H = c.height;
  if (c.logo) return { ...LAYOUT, maxWidth: W * 0.9, maxHeight: H * 0.8, maxSize: H * 0.42, icon: 0, gap: 0, dy: 0 };
  if (H > W) return { ...LAYOUT, maxWidth: W * 0.84, maxHeight: H * 0.34, maxSize: W * 0.2, icon: 0, gap: 0, dy: 0 };
  if (W / H > 2.4) return { ...LAYOUT, maxWidth: W * 0.9, maxHeight: H * 0.74, maxSize: H * 0.56, icon: 0, gap: 0, dy: 0 };
  const k = Math.min(W / FEATURE.width, H / FEATURE.height);
  return { ...LAYOUT, maxWidth: LAYOUT.maxWidth * k, maxHeight: LAYOUT.maxHeight * k, maxSize: LAYOUT.maxSize * k, icon: c.icon ? LAYOUT.icon * k : 0, gap: c.icon ? LAYOUT.gap * k : 0, dy: LAYOUT.dy * k };
}

async function run(opts, t0) {
  const steam = opts.device === 'steam';
  // Steam's pictures are a desktop's: always 1920×1080 (a portrait game shows the way it does in full screen).
  const shape = steam ? 'landscape' : opts.orientation;
  const size = steam ? STEAM_SHOT : (opts.device === 'iphone' ? IPHONE : SIZES)[opts.orientation];
  const maxShots = steam ? STEAM_MAX_SHOTS : MAX_SHOTS;
  const enough = steam ? STEAM_MIN_SHOTS : 3;
  if (!existsSync(join(opts.web, 'index.html'))) throw new StoreError("The game's web export has no index.html, so there is nothing to take pictures of.");
  if (!existsSync(FONT_FILE)) throw new StoreError('The feature graphic font (tools/fonts/LilitaOne-Regular.ttf) is missing.');
  if (opts.icon) {
    if (!existsSync(opts.icon)) throw new StoreError('The icon file is missing.');
    if (statSync(opts.icon).size > MAX_ICON_BYTES) throw new StoreError('The icon is larger than 1 MB.');
    try { pngInfo(readFileSync(opts.icon)); } catch { throw new StoreError('The icon is not a PNG picture.'); }
  }
  mkdirSync(opts.out, { recursive: true });
  for (const f of readdirSync(opts.out)) if (/^shot-\d+\.png$|^feature\.jpg$|^(capsule|library)-[a-z]+\.(jpg|png)$/.test(f)) rmSync(join(opts.out, f), { force: true });
  const work = mkdtempSync(join(tmpdir(), 'tp-store-'));
  const plan = playPlan(opts.kind);
  const [cols, rows] = cellsFor(shape);
  let page = null, gameServer = null, composeServer = null;
  try {
    gameServer = await serve(opts.web);
    // Steam's desktop page: the window as big as the page too (a smaller window left the canvas short of it, 12-15).
    page = await openPage(`${gameServer.base}/index.html`, { viewport: size, touch: !steam, ...(steam ? size : {}) });
    if (steam) {
      // A desktop: the drivers' fingers become the mouse (one finger: the left button held, moved, let go), a tap a click.
      let down = null;
      page.touch = async (points) => {
        if (points.length) {
          const [x, y] = points[0];
          if (!down) { await page.mouse('mouseMoved', x, y); await page.mouse('mousePressed', x, y); } else await page.mouse('mouseMoved', x, y);
          down = [x, y]; page.fingers = 1;
        } else if (down) { await page.mouse('mouseReleased', down[0], down[1]); down = null; page.fingers = 0; }
      };
      page.tap = async (x, y) => page.click(x, y);
    }
    log(`browser open at ${Date.now() - t0} ms, ${size.width}×${size.height}, ${opts.kind}`);

    // Loaded: Godot's page removes its status overlay once the engine runs; a failure shows its notice instead.
    let loaded = false, silent = 0;
    for (const until = Date.now() + LOAD_TIMEOUT_MS; Date.now() < until; ) {
      await sleep(400);
      const r = await page.evaluate(`(() => { const s = document.getElementById('status'); if (!s) return 'up';
        const n = document.getElementById('status-notice'); return n && n.style.display === 'block' ? 'notice:' + n.textContent.trim().slice(0, 160) : 'loading'; })()`);
      if (r.timedOut) { if (++silent >= 5) throw new StoreError('The game stopped answering in the browser while it loaded.'); continue; }
      if (r.value === 'up') { loaded = true; break; }
      if (String(r.value).startsWith('notice:')) throw new StoreError(`The game did not start in the browser: ${String(r.value).slice(7) || 'Godot showed an error'}.`);
    }
    if (!loaded) throw new StoreError(`The game did not finish loading in the browser within ${LOAD_TIMEOUT_MS / 1000} s.`);
    log(`loaded at ${Date.now() - t0} ms`);
    await sleep(2500); // its title settles (fade-ins, the warm-up behind the title)

    // A picture is only taken during play (the game keeps getting its input meanwhile: a pause in the taps would let
    // a flappy game fall); what it shows is read afterwards.
    const raws = [];
    const shoot = (moment) => {
      const file = join(work, `raw-${raws.length + 1}.png`);
      const entry = { moment, file, ok: false };
      raws.push(entry);
      return page.shot(file, 20_000).then((ok) => { entry.ok = ok; if (!ok) log(`${moment}: no picture (the page did not answer)`); });
    };
    const read = (entry) => {
      if (entry.cand !== undefined) return entry.cand;
      entry.cand = null;
      if (!entry.ok) return null;
      const buf = readFileSync(entry.file);
      const info = pngInfo(buf);
      if (info.width !== size.width || info.height !== size.height) throw new StoreError(`The browser made a ${info.width}×${info.height} picture instead of ${size.width}×${size.height}.`);
      const img = decodePng(buf);
      const th = thumb(img, cols, rows);
      entry.cand = { moment: entry.moment, file: entry.file, thumb: th, blank: isBlank(th), ...detailOf(img) };
      const c = entry.cand;
      log(`${c.moment}: detail ${c.detail.toFixed(1)}, colour ${c.colourful.toFixed(0)}, light ${c.lum.toFixed(0)}${c.blank ? ', blank' : ''}`);
      return c;
    };
    const readAll = () => raws.map(read).filter(Boolean);

    await shoot('start');
    // Start: a tap in the middle and Space (every game starts on either: rules/BASE.md "Every game has").
    await page.tap(Math.round(size.width / 2), Math.round(size.height * 0.55));
    await page.key('Space');
    const go = driver(opts.kind, page, size);
    const startAt = Date.now();
    const since = () => Date.now() - startAt;
    // The input runs on its own beat while the pictures are taken: on a slow page (3D drawn in software at 1920×1080)
    // each input waits for a frame, and waiting for it between pictures pushed them a minute late (11-22).
    let playing = !plan.calm;
    const driving = (async () => { while (playing) { await go.step(since()); await sleep(40); } })();
    const lastAt = plan.captures.at(-1) + 12_000;
    let secondSpace = opts.kind === 'towerdefence';
    for (const at of plan.captures) {
      while (since() < at) {
        if (secondSpace && since() > 1200) { secondSpace = false; await page.key('Space'); } // tower defence: wave 2 too
        await sleep(40);
      }
      if (since() > lastAt) break; // a page this slow gets fewer pictures, not a longer run
      await shoot(`play-${Math.round(since() / 1000)}s`);
    }
    playing = false;
    await driving;
    await go.stop();
    log(`played to ${since()} ms (${Date.now() - t0} ms in all)`);
    // A calm game whose board barely changed: a few more moves (up to 3 rounds) until 3 different pictures exist.
    // Steam counts pictures of play only (its start screen is a title panel): 5 of them.
    const playCount = (p) => (steam ? p.filter((c) => c.moment !== 'start') : p).length;
    for (let round = 0; plan.calm && round < (steam ? 6 : 3) && playCount(pickShots(readAll(), { max: maxShots })) < enough; round++) {
      const wait = await moreMoves(opts.kind, page, size, round);
      await sleep(wait);
      await shoot(`play-${Math.round(since() / 1000)}s`);
    }
    // Steam, an action game with fewer than 5 different moments of play (a runner that fell early and sat on its game
    // over panel, 12-15: 2 of 10): played on in rounds of 3 s, the tap and Space first (a game over restarts on either).
    for (let round = 0; steam && !plan.calm && round < 6 && playCount(pickShots(readAll(), { max: maxShots })) < enough; round++) {
      await page.tap(Math.round(size.width / 2), Math.round(size.height * 0.55));
      await page.key('Space');
      playing = true;
      const more = (async () => { while (playing) { await go.step(since()); await sleep(40); } })();
      await sleep(3000);
      await shoot(`play-${Math.round(since() / 1000)}s`);
      playing = false;
      await more;
      await go.stop();
    }
    const cands = readAll();
    if (cands.length < 2) throw new StoreError('The game stopped answering in the browser, so there were not enough pictures.');

    const picked = pickShots(cands, { max: maxShots, min: steam ? STEAM_MIN_SHOTS : 0 });
    log(`picked ${picked.map((c) => c.moment).join(', ')} of ${cands.length}`);
    {
      // Why the others were left out, for the job's log (a real run of Rooftop Ninja kept 2 of 15 play pictures, 12-16).
      const usable = cands.filter((c) => !c.blank), startC = usable.find((c) => c.moment === 'start');
      const raw = usable.filter((c) => c.moment !== 'start'), panel = overlayTest(startC, raw);
      const lums = raw.map((c) => c.lum).sort((a, b) => a - b), median = lums.length ? lums[lums.length >> 1] : 0;
      const why = cands.filter((c) => !picked.some((p) => p.moment === c.moment))
        .map((c) => `${c.moment} (${c.blank ? 'blank' : panel(c) ? 'a panel' : c.lum < median * 0.72 ? 'dimmed' : 'alike or no room'})`);
      if (why.length) log(`left out ${why.join(', ')}`);
    }
    if (picked.length < 2) {
      const blank = cands.filter((c) => c.blank).length;
      throw new StoreError(blank >= cands.length - 1
        ? 'The game showed a blank screen in the browser, so there were not 2 different pictures to use.'
        : `The game showed fewer than 2 different screens in ${Math.round(since() / 1000)} s of play, so there were not enough screenshots.`);
    }
    const shots = picked.map((c, i) => {
      const name = `shot-${i + 1}.png`;
      const buf = toRgbPng(readFileSync(c.file));
      if (buf.length > MAX_SHOT_BYTES) throw new StoreError(`A screenshot came out at ${(buf.length / 1048576).toFixed(1)} MB, more than Play's 8 MB.`);
      writeFileSync(join(opts.out, name), buf);
      return { name, width: size.width, height: size.height, moment: c.moment };
    });

    // The feature graphic's base: of the picked play pictures, the one whose best window has the most colourful
    // detail and the least text (a hint or a level title fading in loses to a clean moment).
    const strips = uiStrips(opts.kind, shape);
    const windowOpts = { ...strips, ...(shape === 'portrait' ? { widthFrac: 1, centreY: 0.6 } : { widthFrac: 0.62 }) };
    // What stands still over a moving scene is the game's UI. The first 12 s carry the intro's call-outs, big and
    // coloured, which the lettering test can't see: Sky Hopper's level name fading out at 3-11 s, Island Rush's giant
    // green "GO!" at 7 s (its countdown runs slowly in a software-drawn page). Such a moment counts 40 % less, so a
    // later one wins unless it is much poorer.
    const bases = picked.filter((c) => c.moment !== 'start' && !c.dimmed);
    const plays = cands.filter((c) => c.moment !== 'start' && !c.blank);
    const secondsOf = (c) => Number(/^play-(\d+)s$/.exec(c.moment)?.[1] ?? 0);
    const scored = (bases.length ? bases : picked).map((c) => {
      const rect = chooseWindow(withFixed(c.grid, fixedCells(c, plays)), size.width, size.height, windowOpts);
      return { c, rect, rank: rect.score * (c.moment !== 'start' && secondsOf(c) < 12 ? 0.6 : 1) };
    });
    scored.sort((a, b) => b.rank - a.rank);
    const { c: baseShot, rect } = scored[0];
    const baseImg = decodePng(readFileSync(baseShot.file));
    let iconHue = null;
    if (opts.icon) {
      try { const ip = palette(decodePng(readFileSync(opts.icon))); if (ip.sat > 0.15) iconHue = ip.hue; } catch {}
    }
    const colours = palette(baseImg, rect, iconHue);
    log(`feature base ${baseShot.moment}, window ${rect.w}×${rect.h} at ${rect.x},${rect.y}; light ${colours.lum.toFixed(0)}, saturation ${colours.sat.toFixed(2)}, hue ${Math.round(colours.hue)}`);
    const dir = join(work, 'compose');
    mkdirSync(dir);
    writeFileSync(join(dir, 'compose.html'), COMPOSE_HTML);
    copyFileSync(baseShot.file, join(dir, 'base.png'));
    copyFileSync(FONT_FILE, join(dir, 'font.ttf'));
    if (opts.icon) copyFileSync(opts.icon, join(dir, 'icon.png'));
    composeServer = await serve(dir);
    // The game's page goes (its engine stops): the same browser draws the graphic, at the graphic's size.
    await page.resize({ width: FEATURE.width, height: FEATURE.height });
    await page.evaluate(`window.onbeforeunload = null; location.href = ${JSON.stringify(`${composeServer.base}/compose.html`)}; 1`);
    let ready = false;
    for (let i = 0; i < 50 && !ready; i++) { await sleep(200); ready = (await page.evaluate('window.__composeReady === true')).value === true; }
    if (!ready) throw new StoreError('The browser did not open the page that draws the feature graphic.');
    let out = null;
    for (let boost = 0; boost <= 2; boost++) {
      const params = {
        width: FEATURE.width, height: FEATURE.height, name: opts.name, base: 'base.png', icon: opts.icon ? 'icon.png' : null, font: 'font.ttf',
        rect, colours, tone: toneFor(colours, boost), layout: LAYOUT, quality: 0.92, maxBytes: 1024 * 1024,
      };
      await page.evaluate(`window.compose(${JSON.stringify(params)})`);
      out = null;
      for (let i = 0; i < 100 && !out; i++) { await sleep(150); const r = await page.evaluate('window.__out', 20_000); out = r.value ?? null; }
      if (!out) throw new StoreError('The feature graphic was not drawn in time.');
      if (out.error) throw new StoreError(`The feature graphic could not be drawn: ${out.error}.`);
      const s = out.stats;
      log(`feature: "${out.fit.lines.join(' / ')}" at ${out.fit.size} px; light ${s.lum.toFixed(0)}, saturation ${s.sat.toFixed(2)}, white ${(s.white * 100).toFixed(0)}%, black ${(s.black * 100).toFixed(0)}%${boost ? ` (boost ${boost})` : ''}`);
      if (isVibrant(s)) break;
    }
    const jpeg = Buffer.from(out.jpeg, 'base64');
    const ji = jpegInfo(jpeg);
    if (!ji || ji.width !== FEATURE.width || ji.height !== FEATURE.height || !ji.soi || !ji.eoi) throw new StoreError('The feature graphic did not come out as a 1024×500 JPEG.');
    writeFileSync(join(opts.out, 'feature.jpg'), jpeg);
    const capsules = [];
    if (steam) {
      const grid = withFixed(baseShot.grid, fixedCells(baseShot, plays));
      for (const c of STEAM_CAPSULES) {
        // Steam allows no words but the name (the hero: none at all), and a game's hints and score sit at its top and
        // bottom ("Jump the chimneys!" in Rooftop Ninja, 12-15): the window keeps out of the top 22 % and bottom 12 %.
        const crect = chooseWindow(grid, size.width, size.height, {
          ...windowOpts, top: Math.max(windowOpts.top ?? 0.1, 0.22), bottom: Math.max(windowOpts.bottom ?? 0.1, 0.12),
          aspect: c.width / c.height, widthFrac: c.role === 'library_hero' ? 1 : windowOpts.widthFrac,
        });
        await page.resize({ width: Math.min(c.width, 1920), height: Math.min(c.height, 1240) });
        let made = null;
        for (let boost = 0; boost <= (c.logo || !c.text ? 0 : 2); boost++) {
          const params = {
            width: c.width, height: c.height, name: opts.name, base: 'base.png', icon: opts.icon && c.icon ? 'icon.png' : null, font: 'font.ttf',
            rect: crect, colours, tone: toneFor(colours, boost), layout: capsuleLayout(c), quality: 0.9, maxBytes: 4 * 1024 * 1024,
            noText: !c.text && !c.logo, logo: !!c.logo,
          };
          await page.evaluate(`window.compose(${JSON.stringify(params)})`);
          made = null;
          for (let i = 0; i < 200 && !made; i++) { await sleep(150); const r = await page.evaluate('window.__out', 20_000); made = r.value ?? null; }
          if (!made) throw new StoreError(`The Steam ${c.role.replace('_', ' ')} picture was not drawn in time.`);
          if (made.error) throw new StoreError(`The Steam ${c.role.replace('_', ' ')} picture could not be drawn: ${made.error}.`);
          if (c.logo || !c.text || isVibrant(made.stats)) break;
        }
        const data = Buffer.from(made.jpeg, 'base64');
        const info = c.logo ? pngInfo(data) : jpegInfo(data);
        if (!info || info.width !== c.width || info.height !== c.height) throw new StoreError(`The Steam ${c.role.replace('_', ' ')} picture did not come out at ${c.width}×${c.height}.`);
        writeFileSync(join(opts.out, c.name), data);
        capsules.push({ name: c.name, role: c.role, width: c.width, height: c.height });
        log(`steam ${c.role}: ${c.width}×${c.height}, ${(data.length / 1024).toFixed(0)} KB${made.fit.lines.length ? `, "${made.fit.lines.join(' / ')}" at ${made.fit.size} px` : ''}`);
      }
    }
    return { shots, feature: { name: 'feature.jpg', width: FEATURE.width, height: FEATURE.height }, ...(steam ? { capsules } : {}) };
  } finally {
    if (page) await page.close().catch(() => {});
    gameServer?.close();
    composeServer?.close();
    rmSync(work, { recursive: true, force: true });
  }
}

/** The sentence for a failure: ours as they are; the hidden browser's own in plain words; anything else generic. */
export function plainSentence(e) {
  if (e instanceof StoreError) return e.message;
  const m = String(e?.message || e);
  if (/hidden browser did not start/.test(m)) return 'The hidden browser did not start, so no pictures could be taken.';
  if (/another hidden browser/.test(m)) return 'Another hidden browser kept this machine busy for too long; try again in a few minutes.';
  return 'The pictures could not be made because of an error in the capture tool.';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const t0 = Date.now();
  let done = false;
  const finish = (result, code) => {
    if (done) return;
    done = true;
    process.stdout.write(`@@store ${JSON.stringify(result)}\n`, () => process.exit(code));
  };
  const fail = (e) => finish({ ok: false, error: String(e?.message || e).split('\n')[0] }, 1);
  // Steam's set plays longer (8 pictures, 5 for a calm game) and draws 7 more pictures afterwards.
  const limit = process.argv.slice(2).join(' ').includes('--device steam') ? STEAM_TIMEOUT_MS : TOTAL_TIMEOUT_MS;
  setTimeout(() => fail(new Error(`Taking the pictures took longer than ${limit / 1000} s.`)), limit);
  try {
    const opts = parseArgs(process.argv.slice(2));
    const r = await run(opts, t0);
    finish({ ok: true, orientation: opts.orientation, shots: r.shots, feature: r.feature, ...(r.capsules ? { capsules: r.capsules } : {}), ms: Date.now() - t0 }, 0);
  } catch (e) {
    log(String(e?.stack || e));
    fail(new StoreError(plainSentence(e)));
  }
}
