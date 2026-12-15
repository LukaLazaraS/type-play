// tools/store-shots.mjs: the Google Play store pictures. First its pure helpers on pictures made here (no browser):
// the arguments, blank and near-duplicate pictures, the feature graphic's window and name fitting, the colours, the
// pick, the PNG and JPEG readers. Then, unless --pure, a real run on one game's web export in the hidden browser
// (when a browser and an export exist): exact sizes, PNG colour type 2, the JPEG's markers, the byte caps, the
// `@@store` line and the exit codes, and a bad --web folder failing with the JSON error.
//   node tests/store-shots.mjs [--pure] [--web <export folder>]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { decodePng } from '../tools/colours.mjs';
import { limitThisProcess } from '../tools/cpu.mjs';
import {
  chooseWindow, detailOf, difference, encodePngRgb, fitName, fixedCells, genreKind, isBlank, isNearDuplicate, isVibrant, jpegInfo,
  MAX_SHOT_BYTES, overlayTest, palette, parseArgs, pickShots, plainSentence, StoreError, playPlan, pngInfo, thumb, toneFor, toRgbPng, withFixed,
} from '../tools/store-shots.mjs';
import { BROWSER_EXE } from '../tools/web.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, '..', 'tools', 'store-shots.mjs');
let failed = 0, passed = 0;
const ok = (cond, label) => { if (cond) passed++; else { failed++; console.log(`FAIL ${label}`); } };
const throws = (fn, re, label) => { try { fn(); ok(false, `${label} (did not throw)`); } catch (e) { ok(re.test(e.message), `${label}: ${e.message}`); } };

// A w×h picture { width, height, rgba } from fn(x, y) → [r, g, b].
const picture = (w, h, fn) => {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y); rgba.set([r, g, b, 255], (y * w + x) * 4); }
  return { width: w, height: h, rgba };
};
const rgbOf = (img) => { const out = Buffer.alloc(img.width * img.height * 3); for (let i = 0, j = 0; i < img.rgba.length; i += 4, j += 3) out.set(img.rgba.subarray(i, i + 3), j); return out; };
// A busy game scene: stripes of colour with dark outlines and some light dots, shifted by `dx`.
const scene = (w, h, dx = 0) => picture(w, h, (x, y) => {
  const X = x + dx;
  if (X % 37 < 3 || y % 41 < 3) return [30, 20, 40];
  if ((X * 7 + y * 3) % 97 < 4) return [250, 240, 200];
  return [(X * 3) % 200 + 40, (y * 2) % 180 + 50, ((X + y) * 5) % 160 + 60];
});

// ---- Arguments
const base = ['--web', 'w', '--out', 'o', '--orientation', 'portrait', '--name', 'Fox  Run '];
const a = parseArgs(base);
ok(a.web === resolve('w') && a.out === resolve('o') && a.orientation === 'portrait' && a.name === 'Fox Run' && a.icon === null && a.kind === 'other', 'arguments read, name trimmed, paths absolute');
ok(parseArgs([...base, '--icon', 'i.png', '--genre', 'runner']).kind === 'runner', '--genre runner is a runner');
throws(() => parseArgs(base.slice(2)), /--web is required/, 'no --web');
throws(() => parseArgs(['--web', 'w', '--out', 'o', '--orientation', 'sideways', '--name', 'A']), /portrait or landscape/, 'bad orientation');
throws(() => parseArgs(['--web', 'w', '--out', 'o', '--orientation', 'portrait']), /--name is required/, 'no name');
throws(() => parseArgs(['--web', 'w', '--out', 'o', '--orientation', 'portrait', '--name', 'A'.repeat(31)]), /31 characters.*30/, 'a 31-character name');
ok(parseArgs(['--web', 'w', '--out', 'o', '--orientation', 'landscape', '--name', 'Ж'.repeat(30)]).name.length === 30, 'a 30-character name (any script) is fine');
throws(() => parseArgs([...base, '--colour', 'red']), /Unknown option --colour/, 'unknown option');
throws(() => parseArgs([...base, '--genre']), /needs a value/, 'a flag with no value');
// What the owner reads when it fails: our sentences as they are, never a path or a system error.
ok(plainSentence(new StoreError('The game did not start.')) === 'The game did not start.', 'our own sentence is kept');
ok(!/ENOENT|[\\/]/.test(plainSentence(Object.assign(new Error("ENOENT: no such file or directory, open 'C:/x/raw-1.png'"), { code: 'ENOENT' }))), 'a system error becomes a plain sentence with no path');
ok(/hidden browser did not start/i.test(plainSentence(new Error('hidden browser did not start'))), 'the hidden browser not starting is said plainly');

// ---- Genres and the play plan
ok(['runner', 'platformer', 'puzzle', 'racer', 'shooter', 'towerdefence', 'arcade', 'adventure'].every((g) => genreKind(g) === g), 'every agent genre id maps to itself');
ok(genreKind('Tower defense') === 'towerdefence' && genreKind('Match-3') === 'puzzle' && genreKind('Endless runner') === 'runner' && genreKind(null) === 'other', 'loose genre names');
ok(playPlan('puzzle').calm && playPlan('towerdefence').calm && !playPlan('runner').calm && !playPlan('other').calm, 'puzzle and tower defence are calm, action and unknown keep playing');
ok(['runner', 'puzzle', 'towerdefence'].every((k) => { const c = playPlan(k).captures; return c.length + 1 <= 10 && c.every((t, i) => !i || t > c[i - 1]); }), 'captures in time order, at most 10 pictures');

// ---- PNG
const grad = picture(41, 23, (x, y) => [x * 6, y * 11, (x * y) & 255]);
const png = encodePngRgb(41, 23, rgbOf(grad));
const info = pngInfo(png);
ok(info.width === 41 && info.height === 23 && info.depth === 8 && info.colorType === 2, 'encoded PNG: 8-bit RGB, colour type 2 (no alpha)');
const back = decodePng(png);
ok(back.rgba.every((v, i) => v === grad.rgba[i]), 'encode → decode gives every pixel back');
// An RGBA PNG (colour type 6) becomes RGB with the same colours.
const rgbaPng = (() => {
  const p = Buffer.from(png); // the same IHDR as type 6, with RGBA rows (filter 0)
  const rows = []; for (let y = 0; y < 23; y++) { rows.push(Buffer.from([0])); rows.push(Buffer.from(grad.rgba.subarray(y * 41 * 4, (y + 1) * 41 * 4))); }
  const chunk = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32BE(d.length); h.write(t, 4, 'latin1'); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([h.subarray(4), d])) >>> 0); return Buffer.concat([h, d, c]); };
  const ihdr = Buffer.from(p.subarray(16, 29)); ihdr[9] = 6;
  return Buffer.concat([p.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
})();
ok(pngInfo(rgbaPng).colorType === 6, 'test RGBA PNG made');
const fixed = toRgbPng(rgbaPng);
ok(pngInfo(fixed).colorType === 2 && decodePng(fixed).rgba.every((v, i) => v === grad.rgba[i]), 'RGBA → RGB keeps every colour');
ok(toRgbPng(png) === png, 'an RGB PNG is kept as it is');
throws(() => pngInfo(Buffer.from('not a png at all, really not a png')), /not a PNG/, 'not a PNG');

// ---- JPEG frame reader (a minimal stream: SOI, APP0, SOF0 1024×500×3, EOI)
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xf4, 0x04, 0x00, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const ji = jpegInfo(jpeg);
ok(ji && ji.width === 1024 && ji.height === 500 && ji.components === 3 && ji.soi && ji.eoi, 'JPEG frame: 1024×500, 3 components, SOI and EOI');
ok(jpegInfo(png) === null, 'a PNG is not a JPEG');

// ---- Blank and near-duplicate pictures
const W = 108, H = 192, cells = [27, 48];
const flat = picture(W, H, () => [40, 44, 52]);
const splash = picture(W, H, (x, y) => (Math.abs(x - 54) < 5 && Math.abs(y - 96) < 5 ? [70, 140, 220] : [40, 44, 52]));
const busy = scene(W, H);
ok(isBlank(thumb(flat, ...cells)), 'one flat colour is blank');
ok(isBlank(thumb(splash, ...cells)), 'a flat screen with a small logo is blank (still loading)');
ok(!isBlank(thumb(busy, ...cells)), 'a busy scene is not blank');
ok(!isBlank(thumb(picture(W, H, (x, y) => (y < 96 ? [90, 160, 230] : [70, 150, 60])), ...cells)), 'sky over grass (two colours) is not blank');
const blink = picture(W, H, (x, y) => (x < 4 && y < 4 ? [255, 255, 255] : busy.rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)));
ok(isNearDuplicate(thumb(busy, ...cells), thumb(blink, ...cells)), 'the same scene with one tiny change is a near-duplicate');
ok(!isNearDuplicate(thumb(busy, ...cells), thumb(scene(W, H, 19), ...cells)), 'the scene scrolled on is not a near-duplicate');
ok(difference(thumb(busy, ...cells), thumb(busy, ...cells)).changed === 0, 'a picture does not differ from itself');

// ---- The feature graphic's window: the most detailed place, not the HUD strip, inside the picture
// A portrait shot: flat sky, a busy band in the lower middle, and a very busy HUD strip along the top.
const tall = picture(1080, 1920, (x, y) => (y < 150 ? ((x >> 3) % 2 ? [255, 255, 255] : [0, 0, 0]) : y > 1100 && y < 1500 ? (((x >> 4) + (y >> 4)) % 2 ? [200, 60, 40] : [40, 120, 200]) : [120, 180, 230]));
const win = chooseWindow(detailOf(tall).grid, 1080, 1920, { top: 0.12, bottom: 0.1 });
ok(win.w === 1080 && Math.abs(win.w / win.h - 1024 / 500) < 0.01, `portrait window spans the width at 1024:500 (${win.w}×${win.h})`);
ok(win.y >= 1920 * 0.12 && win.y + win.h <= 1920 * 0.9 + 1, `portrait window keeps out of the HUD and the thumbs' strip (y ${win.y})`);
ok(win.y <= 1100 && win.y + win.h >= 1500 - 40, `portrait window covers the busy band (y ${win.y}-${win.y + win.h})`);
// A landscape shot: the window is narrower than the picture (its height is what fits) and goes where the detail is.
const wide = picture(1920, 1080, (x, y) => (x > 1300 && y > 300 && y < 800 ? (((x >> 4) + (y >> 4)) % 2 ? [250, 200, 40] : [30, 30, 90]) : [80, 170, 90]));
const lw = chooseWindow(detailOf(wide).grid, 1920, 1080, { top: 0.11, bottom: 0.13 });
ok(lw.w <= 1920 && lw.x >= 0 && lw.x + lw.w <= 1920 && lw.y >= 118 && lw.y + lw.h <= 1080 - 140 + 1, `landscape window inside the free rows (${lw.x},${lw.y} ${lw.w}×${lw.h})`);
ok(lw.x + lw.w >= 1880, `landscape window slides to the detail on the right (x ${lw.x})`);

// Light: the mean of a flat grey picture is its grey (the dimmed-screen check reads it).
ok(Math.abs(detailOf(picture(200, 120, () => [100, 100, 100])).lum - 100) < 1, 'mean light of a flat grey picture');
// Text: thin white strokes beside dark ones (a hint) count as text; a light board of outlined pieces and a cloud do not.
const rowSum = (grid, key, r) => grid[key].slice(r * grid.cols, (r + 1) * grid.cols).reduce((s, v) => s + v, 0);
const hint = picture(480, 240, (x, y) => (y >= 80 && y < 120 ? (x % 12 < 4 && y % 16 < 12 ? [250, 250, 245] : [35, 25, 55]) : [90, 160, 220]));
const hg = detailOf(hint).grid;
ok(rowSum(hg, 'text', 2) > 0 && rowSum(hg, 'art', 2) === 0, 'white strokes on a dark bar are text, not art');
ok(rowSum(hg, 'text', 0) === 0 && rowSum(hg, 'text', 5) === 0, 'the plain sky around it is not text');
const piece = (x, y) => { const cx = (x % 60) - 30, cy = (y % 60) - 30, r = Math.hypot(cx, cy); return r < 18 ? (((x / 60) | 0) + ((y / 60) | 0)) % 2 ? [220, 60, 70] : [60, 100, 220] : r < 23 ? [30, 25, 35] : [242, 240, 228]; };
const bg = detailOf(picture(480, 480, piece)).grid;
ok(bg.text.every((v) => v === 0) && bg.art.some((v) => v > 0), 'a light board of dark-outlined pieces is art, not text');
const cloud = detailOf(picture(480, 240, (x, y) => (Math.hypot(x - 240, (y - 120) * 2) < 150 ? [250, 250, 252] : Math.hypot(x - 240, (y - 120) * 2) < 156 ? [60, 70, 110] : [90, 160, 220]))).grid;
ok(cloud.text.every((v) => v === 0), 'an outlined white cloud is art, not text');
// A call-out in red letters with a dark outline over the sky ("Whoops!"): 12-px strokes between 4-px outlines.
const callout = picture(480, 240, (x, y) => (y >= 80 && y < 160 ? (y < 84 || y >= 156 || x % 30 < 4 || (x % 30 >= 16 && x % 30 < 20) ? [40, 15, 20] : x % 30 < 16 ? [225, 70, 60] : [120, 185, 235]) : [120, 185, 235]));
const cg = detailOf(callout).grid;
ok(rowSum(cg, 'text', 2) > 0 && rowSum(cg, 'art', 2) === 0 && rowSum(cg, 'text', 0) === 0, 'outlined red letters over the sky are text, not art; the sky is neither');
// The window keeps away from a hint in the middle of a portrait shot when the art lies below it.
const hinted = picture(1080, 1920, (x, y) => (y > 860 && y < 1000 ? (x % 24 < 8 && y % 32 < 24 ? [250, 250, 245] : [35, 25, 55]) : y > 1240 && y < 1720 ? (((x >> 4) + (y >> 4)) % 2 ? [200, 60, 40] : [40, 120, 200]) : [120, 180, 230]));
const hw = chooseWindow(detailOf(hinted).grid, 1080, 1920, { top: 0.1, bottom: 0.08 });
ok(hw.y >= 1000 - 20, `the window leaves the hint out, give or take its 20-px step (y ${hw.y})`);

// ---- Name fitting (a stand-in font: every character 0.55 em wide)
const measure = (t, size) => [...t].length * 0.55 * size;
const box = { maxWidth: 600, maxHeight: 250, maxSize: 112, lineHeight: 1.04 };
const short = fitName('Fox Run', measure, box);
ok(short.lines.length === 1 && short.size === 112, `a short name: one line at the biggest size (${short.size})`);
const two = fitName('Hedgehog Harvest', measure, box);
ok(two.lines.length === 2 && two.lines[0] === 'Hedgehog' && two.size > fitName('Hedgehog Harvest', measure, { ...box, maxHeight: 120 }).size, `a two-word name splits when that is much bigger ("${two.lines.join(' / ')}" at ${two.size})`);
const longest = fitName('The Very Long Name Of My Game!', measure, box);
ok(longest.lines.length <= 2 && longest.lines.every((l) => measure(l, longest.size) <= box.maxWidth + 0.5) && longest.lines.length * longest.size * box.lineHeight <= box.maxHeight + 0.5, `30 characters fit the box in at most 2 lines (${longest.size} px)`);
ok(longest.size >= 50, `30 characters stay large (${longest.size} px)`);
const oneWord = fitName('Supercalifragilisticexpialido', measure, box);
ok(oneWord.lines.length === 1 && measure(oneWord.lines[0], oneWord.size) <= box.maxWidth + 0.5, 'one long word shrinks to fit, never overflows');
const balanced = fitName('Tiny Big Wonderful Castle', measure, box);
ok(balanced.lines.length === 2 && Math.abs(balanced.lines[0].length - balanced.lines[1].length) <= 8, `two lines are balanced ("${balanced.lines.join(' / ')}")`);

// ---- Colours and vibrancy
const red = palette(picture(200, 120, (x, y) => (x < 150 ? [220, 40, 50] : [40, 60, 200])));
ok(red.hue < 20 || red.hue > 340, `the main hue of a mostly red picture is red (${Math.round(red.hue)})`);
ok(red.hue2 > 200 && red.hue2 < 260, `its second hue is the blue part (${Math.round(red.hue2)})`);
const grey = palette(picture(200, 120, (x) => [90 + (x % 3), 90, 92]), undefined, 140);
ok(grey.hue === 140, 'a grey picture takes the icon\'s hue');
ok(palette(picture(50, 50, () => [128, 128, 128])).hue === 28, 'a grey picture with no icon: a warm orange');
const night = palette(picture(200, 120, (x, y) => ((x + y) % 23 ? [12, 14, 30] : [240, 220, 120])));
const nightTone = toneFor(night);
ok(nightTone.lift > 0 && nightTone.brightness > 1, 'a dark base is lifted (screened accent, brighter)');
const snow = palette(picture(200, 120, () => [245, 248, 250]));
ok(toneFor(snow).deepen > 0, 'a white base is deepened');
ok(toneFor(night, 2).lift > nightTone.lift && toneFor(night, 2).saturate > nightTone.saturate, 'a boost makes the grade stronger');
ok(isVibrant({ lum: 110, sat: 0.5, white: 0.02, black: 0.05 }), 'a colourful mid-light graphic is vibrant');
ok(!isVibrant({ lum: 30, sat: 0.4, white: 0, black: 0.6 }) && !isVibrant({ lum: 230, sat: 0.1, white: 0.7, black: 0 }) && !isVibrant({ lum: 70, sat: 0.05, white: 0, black: 0.1 }), 'black, white and dark grey are not');

// Fixed cells: a level's name standing still over a scrolling scene is marked; a scene that stands still marks nothing.
// (The scene: 16-px tiles of hashed colours, nothing repeating, as a game's world mostly is.)
const blocks = (w, h, dx = 0) => picture(w, h, (x, y) => {
  const X = x + dx;
  if (X % 16 < 2 || y % 16 < 2) return [30, 20, 40];
  const q = Math.imul(X >> 4, 73856093) ^ Math.imul(y >> 4, 19349663), v = Math.imul(q ^ (q >>> 13), 1274126177) >>> 0;
  return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255];
});
const labelled = (dx) => { const img = blocks(480, 320, dx); for (let y = 80; y < 160; y++) for (let x = 120; x < 360; x++) img.rgba.set(x % 40 < 6 || y % 40 < 4 ? [20, 60, 20, 255] : [90, 220, 90, 255], (y * 480 + x) * 4); return img; };
const cellsOf = (img) => { const d = detailOf(img); return { grid: d.grid, thumb: thumb(img, d.grid.cols, d.grid.rows) }; };
const L0 = cellsOf(labelled(0)), L1 = cellsOf(labelled(23));
const fx = fixedCells(L0, [L0, L1]);
const inLabel = (k) => { const c = k % 12, r = Math.floor(k / 12); return c >= 3 && c < 9 && r >= 2 && r < 4; };
ok(fx.filter((v, k) => v && inLabel(k)).length === 12 && fx.every((v, k) => !v || inLabel(k)), `a name over a scrolling scene is fixed, the scene is not (${fx.reduce((a, v) => a + v, 0)} cells)`);
const ball = blocks(480, 320, 0); for (let y = 250; y < 290; y++) for (let x = 400; x < 440; x++) ball.rgba.set([250, 250, 250, 255], (y * 480 + x) * 4);
const S0 = cellsOf(blocks(480, 320, 0));
ok(fixedCells(S0, [S0, cellsOf(ball)]).every((v) => !v), 'a scene that stands still (one thing moved): nothing is fixed');
const wf = withFixed(L0.grid, fx);
ok(wf.art.every((v, k) => (fx[k] ? v === 0 : v === L0.grid.art[k])) && L0.grid.art.some((v, k) => fx[k] && v > 0), 'fixed cells lose their art, the others and the original keep theirs');
ok(wf.text.every((v, k) => Math.abs(v - L0.grid.text[k] - (fx[k] ? 0.25 * L0.grid.art[k] : 0)) < 1e-3), 'fixed cells count as lettering at a quarter of their art');

// ---- The pick
const th = (dx) => thumb(scene(W, H, dx), ...cells);
const cand = (moment, dx, o = {}) => ({ moment, thumb: th(dx), blank: false, detail: 10, colourful: 40, lum: 120, ...o });
const picked = pickShots([
  cand('start', 0, { thumb: thumb(splash, ...cells), detail: 3 }),
  cand('play-3s', 7, { detail: 9 }),
  cand('play-5s', 7, { detail: 12 }), // the same screen as play-3s, more detail: it stays, play-3s goes
  cand('play-8s', 30, { blank: true }),
  cand('play-11s', 45, { detail: 11 }),
  cand('play-14s', 60, { detail: 30, lum: 50 }), // a dimmed screen (a panel over the darkened game): most likely game over
  cand('play-17s', 75, { detail: 8 }),
  cand('play-21s', 90, { detail: 7 }),
]);
const names = picked.map((c) => c.moment);
ok(names.at(-1) === 'start', `the start screen comes last (${names.join(', ')})`);
ok(names[0] === 'play-5s' && !names.includes('play-3s'), 'of two near-duplicates the more detailed one stays');
ok(!names.includes('play-8s'), 'a blank picture goes');
ok(!names.includes('play-14s'), 'a dimmed screen goes when 3 others remain');
ok(picked.length <= 6, 'at most 6');
const few = pickShots([cand('start', 0, { thumb: thumb(splash, ...cells) }), cand('play-3s', 7), cand('play-6s', 30, { lum: 40, detail: 40 })]);
ok(few.length === 3 && few[0].moment === 'play-3s' && few[1].moment === 'play-6s', 'a dimmed screen stays (last of the play pictures) while fewer than 3 others exist');
const board = pickShots([cand('start', 0, { thumb: thumb(splash, ...cells) }), cand('play-3s', 7), cand('play-6s', 7)]);
ok(board.length === 2 && board[1].moment === 'start', 'a still board: one of the two duplicates and the start screen');
ok(pickShots([cand('start', 3), cand('play-3s', 3), cand('play-6s', 3)]).length === 1, 'the same screen all along: one picture (the run then fails)');
const steamFew = pickShots([cand('start', 0, { thumb: thumb(splash, ...cells) }), cand('play-3s', 7), cand('play-6s', 7), cand('play-9s', 7)], { max: 8, min: 5 });
ok(steamFew.filter((c) => c.moment !== 'start').length === 3 && steamFew.at(-1).moment === 'start', 'Steam (min 5): alike play pictures fill up to the minimum, the start screen still last');
// A panel over the game: the game-over panel has the start screen's title look; the play pictures without it do not.
const panelled = (dx) => { const img = scene(W, H, dx); for (let y = 50; y < 130; y++) for (let x = 20; x < 88; x++) img.rgba.set([30, 45, 110, 255], (y * W + x) * 4); return img; };
const pStart = { moment: 'start', thumb: thumb(panelled(0), ...cells), blank: false, detail: 8, colourful: 40, lum: 120 };
const pPlay = [cand('play-3s', 20), cand('play-5s', 40), cand('play-8s', 60, { thumb: thumb(panelled(60), ...cells), detail: 30 }), cand('play-11s', 80)];
const isPanel = overlayTest(pStart, pPlay);
ok(isPanel(pPlay[2]) && !isPanel(pPlay[0]) && !isPanel(pPlay[1]) && !isPanel(pPlay[3]), 'the picture with the title look\'s panel up is an overlay, the others are not');
ok(!pickShots([pStart, ...pPlay]).some((c) => c.moment === 'play-8s'), 'a game-over panel goes when 3 clear pictures remain, however detailed');
ok(overlayTest(null, pPlay)(pPlay[2]) === false, 'no start screen: nothing is called an overlay');
// A stage in another colour (Rooftop Ninja's pink sky, 12-16): its picture is the most unlike the title, but the title's
// flat sky is not its panel, so the ordinary play pictures are not panels.
const skyline = (sky, dx = 0, panel = false) => picture(W, H, (x, y) => {
  if (panel && y >= 50 && y < 130 && x >= 20 && x < 88) return [30, 45, 110];
  if (y > 140) return ((x + dx) % 23 < 12) ? [200, 150, 60] : [40, 30, 50];
  return sky;
});
const sStart = { moment: 'start', thumb: thumb(skyline([60, 40, 90], 0, true), ...cells), blank: false, detail: 8, colourful: 40, lum: 50 };
const sPlay = [5, 9, 14, 18].map((dx, i) => cand(`play-${i + 3}s`, 0, { thumb: thumb(skyline([70, 50, 100], dx), ...cells) }));
sPlay.push(cand('play-9s', 0, { thumb: thumb(skyline([230, 120, 190], 3), ...cells) }));
const bySky = overlayTest(sStart, sPlay);
ok(!sPlay.some(bySky), `a stage in another colour: no play picture called a panel (${sPlay.filter(bySky).length} were)`);
// The other sign: a panel's lines of lettering in the middle where play has little (cells of detailOf's text grid).
const gridWith = (on) => { const g = { cols: 27, rows: 48, cellPx: 40, art: new Float32Array(27 * 48), text: new Float32Array(27 * 48) }; for (let k = 0; k < on; k++) g.text[(16 + Math.floor(k / 20)) * 27 + 4 + (k % 20)] = 100; return g; };
const wStart = { ...pStart, grid: gridWith(80) };
const wPlay = [cand('play-3s', 20, { grid: gridWith(4) }), cand('play-5s', 40, { grid: gridWith(34) }), cand('play-8s', 80, { grid: gridWith(6) })];
const byWords = overlayTest(wStart, wPlay);
ok(byWords(wPlay[1]) && !byWords(wPlay[0]) && !byWords(wPlay[2]), 'a game-over panel\'s lines in the middle (34 cells against play\'s 4-6) make an overlay');
const kerbs = [16, 47, 52].map((on, i) => cand(`play-${i}s`, 20 * (i + 1), { grid: gridWith(on) }));
ok(!kerbs.some(overlayTest({ ...pStart, grid: gridWith(91) }, kerbs)), 'a racer whose white kerbs read as strokes in every picture: no overlay');

const onlyTwo = pickShots([pStart, pPlay[0], pPlay[2]]);
ok(onlyTwo.length === 3 && onlyTwo[1].moment === 'play-8s', 'with only one clear play picture the panel one stays, after it (3 for Play)');


// ---- A real run in the hidden browser
const args = process.argv.slice(2);
const webIdx = args.indexOf('--web');
const findGame = () => {
  if (webIdx >= 0) return resolve(args[webIdx + 1]);
  const out = join(HERE, '..', 'output');
  for (const name of ['fix-show-runner', 'show-runner-polished', 'edit-show-runner']) {
    if (existsSync(join(out, name, 'export', 'web', 'index.html'))) return join(out, name, 'export', 'web');
  }
  if (!existsSync(out)) return null;
  const any = readdirSync(out).find((n) => existsSync(join(out, n, 'export', 'web', 'index.html')));
  return any ? join(out, any, 'export', 'web') : null;
};
const browser = process.env.BROWSER_EXE || BROWSER_EXE;
const game = args.includes('--pure') ? null : findGame();
if (args.includes('--pure')) console.log('store-shots: browser run skipped (--pure)');
else if (!existsSync(browser)) console.log(`store-shots: browser run skipped (no browser at ${browser})`);
else if (!game) console.log('store-shots: browser run skipped (no web export under packages/agent/output; pass --web <folder>)');
else {
  limitThisProcess(); // the tool and its hidden browser inherit the core limit and low priority
  const tmp = mkdtempSync(join(tmpdir(), 'tp-store-test-'));
  const runTool = (extra) => spawnSync(process.execPath, [TOOL, ...extra], { windowsHide: true, encoding: 'utf8', timeout: 200_000 });
  const lineOf = (r) => { const lines = r.stdout.split('\n').filter(Boolean); return { lines, json: lines.length === 1 && lines[0].startsWith('@@store ') ? JSON.parse(lines[0].slice(8)) : null }; };
  try {
    // A folder with no index.html: exit 1 and the JSON error, at once.
    const bad = runTool(['--web', tmp, '--out', join(tmp, 'out-bad'), '--orientation', 'portrait', '--name', 'Nothing Here']);
    const b = lineOf(bad);
    ok(bad.status === 1 && b.json && b.json.ok === false && /index\.html/.test(b.json.error) && Object.keys(b.json).join() === 'ok,error', `a bad --web: exit 1 and @@store {"ok":false,"error":…} (${bad.status}, ${b.lines[0]})`);
    const noName = lineOf(runTool(['--web', game, '--out', join(tmp, 'x'), '--orientation', 'landscape']));
    ok(noName.json && noName.json.ok === false && /--name/.test(noName.json.error), 'no --name: the JSON error');

    // The real run: the game's own orientation from its project.godot (two folders up from export/web).
    let orientation = 'landscape';
    try {
      const godot = readFileSync(join(game, '..', '..', 'project.godot'), 'utf8');
      const vw = Number(godot.match(/viewport_width=(\d+)/)?.[1] ?? 1152), vh = Number(godot.match(/viewport_height=(\d+)/)?.[1] ?? 648);
      const hh = godot.match(/handheld\/orientation=(\d)/)?.[1];
      orientation = (hh !== undefined ? ['1', '3', '5'].includes(hh) : vh > vw) ? 'portrait' : 'landscape';
    } catch {}
    const out = join(tmp, 'out');
    const t = Date.now();
    const run = runTool(['--web', game, '--out', out, '--orientation', orientation, '--name', 'Test Game Name', '--genre', 'runner']);
    const r = lineOf(run);
    const [w, h] = orientation === 'portrait' ? [1080, 1920] : [1920, 1080];
    ok(run.status === 0 && r.lines.length === 1 && r.json?.ok === true, `the run: exit 0 and exactly one @@store line (exit ${run.status}; ${r.lines.length} lines; ${String(r.json?.error ?? run.stderr.split('\n').slice(-3).join(' | '))})`);
    if (r.json?.ok) {
      const j = r.json;
      ok(j.orientation === orientation && typeof j.ms === 'number' && j.ms > 0 && j.ms <= Date.now() - t + 1000, `orientation and ms (${j.ms} ms)`);
      ok(j.shots.length >= 2 && j.shots.length <= 6, `2-6 shots (${j.shots.length})`);
      ok(j.shots.every((s, i) => s.name === `shot-${i + 1}.png` && s.width === w && s.height === h && typeof s.moment === 'string'), 'shot entries: names in order, sizes, moments');
      for (const s of j.shots) {
        const buf = readFileSync(join(out, s.name)), p = pngInfo(buf);
        ok(p.width === w && p.height === h && p.colorType === 2 && p.depth === 8, `${s.name}: ${p.width}×${p.height}, colour type ${p.colorType}`);
        ok(buf.length <= MAX_SHOT_BYTES, `${s.name}: ${buf.length} bytes, at most 8 MB`);
      }
      ok(readdirSync(out).filter((f) => /^shot-\d+\.png$/.test(f)).length === j.shots.length, 'no other shot files in --out');
      const fj = readFileSync(join(out, 'feature.jpg')), fi = jpegInfo(fj);
      ok(j.feature.name === 'feature.jpg' && j.feature.width === 1024 && j.feature.height === 500, 'feature entry');
      ok(fi && fi.soi && fi.eoi && fi.width === 1024 && fi.height === 500 && fi.components === 3, `feature.jpg: JPEG markers, 1024×500, 3 components (${JSON.stringify(fi)})`);
      ok(statSync(join(out, 'feature.jpg')).size <= 1024 * 1024, 'feature.jpg at most 1 MB');
      console.log(`store-shots: the browser run took ${j.ms} ms on ${game}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(failed ? `store-shots: ${failed} failed, ${passed} passed` : `store-shots: all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
