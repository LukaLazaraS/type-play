// The gallery card's picture of play (HQ job typeplay-game-icons-fix1, 2026-12-05): one 3:4 picture, 600x800 PNG, cut
// from the check's own pictures (export/screenshot-play.png, -later.png, -busiest.png), written to
// export/screenshot-card.png; the API publishes it as the build's play.png (apps/server/src/games/publish.ts).
//
// Until 12-05 the card showed screenshot-play.png cut by CSS at a fixed spot: Sky Stack's 3 s frame was sky before any
// block was stacked, Rooftop Ninja's hint was cut mid-word, a wide game's hero fell out of the window. Now:
// - Which picture: the check's play pictures without a panel over the game (store-shots.mjs overlayTest: a game over,
//   a pause, lettering in the middle, against the start screen) and not blank; the one whose best window has the most
//   colourful detail and the least text (store-shots.mjs detailOf/chooseWindow, the feature graphic's measure, with
//   the UI that stands still over a moving scene counted as text). The stress test's busiest moment counts 25 % less:
//   it is deep into play but may carry test values (a million coins) and clutter.
// - Where to cut: an upright game is cut to its best 3:4 window (the play below the middle, its HUD strip and controls
//   mostly out). A wide game keeps its full height in a square (56 % of a 16:9 frame; a 3:4 window kept 42 % and lost
//   heroes), placed by the same measure (a runner's: the left square, where its hero runs), across the card's middle
//   over a blurred, darkened copy of itself filling the card. The whole frame was tried: its hero came out too small.
// No AI, no browser; ~1 s. Needs sharp (no picture without it: the API then publishes screenshot-play.png as before).
//
//   node packages/agent/tools/card-shot.mjs <project dir> [--genre <genre>] [--out f.png]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodePng } from './colours.mjs';
import { chooseWindow, detailOf, fixedCells, genreKind, isBlank, overlayTest, thumb, uiStrips, withFixed } from './store-shots.mjs';

export const CARD_FILE = 'export/screenshot-card.png';
export const CARD = { width: 600, height: 800 };
const MOMENTS = [['start', 'screenshot-start.png'], ['play', 'screenshot-play.png'], ['later', 'screenshot-later.png'], ['busiest', 'screenshot-busiest.png']];
const WEIGHT = { play: 1, later: 1, busiest: 0.5 };

/** The check's pictures as candidates (store-shots' shape), the start screen first when there is one. */
function candidates(dir) {
  const out = [];
  for (const [moment, f] of MOMENTS) {
    const file = join(dir, 'export', f);
    if (!existsSync(file)) continue;
    try {
      const buf = readFileSync(file), img = decodePng(buf);
      const th = thumb(img, Math.max(1, Math.round(img.width / 40)), Math.max(1, Math.round(img.height / 40)));
      out.push({ moment, file, buf, img, thumb: th, blank: isBlank(th), ...detailOf(img) });
    } catch {}
  }
  return out;
}

/**
 * Picks the picture and its window. Returns { cand, rect, wide, scores } or null (no usable play picture).
 * `kind` is store-shots' genreKind (the UI strips an upright window keeps out of).
 */
export function chooseCard(cands, { kind = 'other' } = {}) {
  const start = cands.find((c) => c.moment === 'start' && !c.blank);
  const plays = cands.filter((c) => c.moment !== 'start' && !c.blank);
  if (!plays.length) return null;
  const panel = overlayTest(start, plays);
  const usable = plays.filter((c) => !panel(c));
  const pool = usable.length ? usable : plays;
  const scores = [];
  let best = null;
  for (const c of pool) {
    const { width, height } = c.img, wide = width > height;
    const grid = withFixed(c.grid, fixedCells(c, plays));
    // Upright: a 3:4 window, at least 85 % of the width (half the UI strips when the full strips leave less); wide:
    // the frame's own shape, only to score it (it is shown whole).
    let opts = { aspect: 0.75, ...uiStrips(kind, 'portrait'), centreY: 0.6, sigma: 0.3 };
    if (!wide && (1 - opts.top - opts.bottom) * height < 0.85 * (width / 0.75)) opts = { ...opts, top: opts.top / 2, bottom: opts.bottom / 2 };
    if (wide) opts = { aspect: 1, top: 0, bottom: 0, widthFrac: 1, sigma: 0.35 };
    const rect = chooseWindow(grid, width, height, opts);
    // A runner's hero runs in the left third, where the colourful sky (a sun, a moon) never is: its square is the left one.
    if (wide && kind === 'runner') rect.x = 0;
    const score = rect.score * WEIGHT[c.moment];
    scores.push({ moment: c.moment, score: +score.toFixed(2), panel: panel(c) });
    if (!best || score > best.score) best = { cand: c, rect, wide, score };
  }
  return { ...best, scores };
}

/** The card picture as a PNG buffer, or null. */
export async function cardPicture(dir, { genre } = {}) {
  const sharp = (await import('sharp')).default;
  const pick = chooseCard(candidates(dir), { kind: genreKind(genre) });
  if (!pick) return null;
  const { cand, rect, wide } = pick;
  let png;
  if (!wide) {
    png = await sharp(cand.buf).removeAlpha()
      .extract({ left: rect.x, top: rect.y, width: Math.min(rect.w, cand.img.width - rect.x), height: Math.min(rect.h, cand.img.height - rect.y) })
      .resize(CARD.width, CARD.height, { fit: 'cover', kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
  } else {
    const back = await sharp(cand.buf).removeAlpha().resize(CARD.width, CARD.height, { fit: 'cover' }).blur(18).modulate({ brightness: 0.6 }).toBuffer();
    const front = await sharp(cand.buf).removeAlpha().extract({ left: rect.x, top: 0, width: Math.min(rect.w, cand.img.width - rect.x), height: cand.img.height })
      .resize({ width: CARD.width, kernel: 'lanczos3' }).toBuffer();
    const fh = (await sharp(front).metadata()).height;
    png = await sharp(back).composite([{ input: front, left: 0, top: Math.round((CARD.height - fh) / 2) }]).png({ compressionLevel: 9 }).toBuffer();
  }
  return { png, moment: cand.moment, wide, scores: pick.scores };
}

/** Writes export/screenshot-card.png; true when it did. Never throws (the card falls back to screenshot-play.png). */
export async function writeCard(dir, opts = {}) {
  try {
    const r = await cardPicture(dir, opts);
    if (!r) return false;
    writeFileSync(join(dir, CARD_FILE), r.png);
    return r;
  } catch {
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
  const dir = resolve(args[0]);
  const r = await cardPicture(dir, { genre: flag('genre') });
  if (r) writeFileSync(resolve(flag('out') ?? join(dir, CARD_FILE)), r.png);
  console.log(`CARD: ${JSON.stringify(r ? { ok: true, moment: r.moment, wide: r.wide, scores: r.scores } : { ok: false })}`);
}
