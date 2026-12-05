// tools/card-shot.mjs: the gallery card's picture comes out 600x800 from the check's pictures, picks the frame with
// play in it over an empty one, keeps a runner's hero (left square) in a wide frame, and gives nothing without pictures.
//   node packages/agent/tests/card-shot.mjs
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { cardPicture, writeCard } from '../tools/card-shot.mjs';

let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); if (!ok) fails++; };
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
const blocks = (x0, y0, w, h, n) => Array.from({ length: n }, (_, i) => `<rect x="${x0 + (i % 6) * (w / 6)}" y="${y0 + Math.floor(i / 6) * 40}" width="${w / 7}" height="30" fill="hsl(${(i * 47) % 360},80%,50%)" stroke="#111" stroke-width="4"/>`).join('');
const game = async (frames) => {
  const dir = mkdtempSync(join(tmpdir(), 'tp-card-'));
  mkdirSync(join(dir, 'export'));
  for (const [f, w, h, body] of frames) await sharp(svg(w, h, body)).png().toFile(join(dir, 'export', f));
  return dir;
};
const dirs = [];
try {
  // Upright: the 3 s picture is empty sky; the busiest one has a colourful stack in it.
  const sky = '<rect width="540" height="960" fill="#f4a261"/>';
  const up = await game([
    ['screenshot-start.png', 540, 960, sky + '<rect x="120" y="400" width="300" height="120" fill="#222"/>'],
    ['screenshot-play.png', 540, 960, sky],
    ['screenshot-busiest.png', 540, 960, sky + blocks(60, 300, 420, 0, 60)],
  ]);
  dirs.push(up);
  const a = await cardPicture(up, { genre: 'arcade' });
  const ma = a && (await sharp(a.png).metadata());
  check('upright: a 600x800 picture', !!ma && ma.width === 600 && ma.height === 800, ma ? `${ma.width}x${ma.height}` : 'none');
  check('upright: the picture with play in it, not the empty one', a?.moment === 'busiest', a?.moment);
  check('upright: not wide', a?.wide === false);

  // Wide runner: the hero at the left, a sun at the right; the card's square is the left one.
  const wide = await game([
    ['screenshot-play.png', 1280, 720, '<rect width="1280" height="720" fill="#e76f51"/><circle cx="1100" cy="200" r="90" fill="#ffd166"/><rect x="120" y="440" width="90" height="120" fill="#264653" stroke="#000" stroke-width="6"/><rect y="560" width="1280" height="160" fill="#8d6e63"/>'],
  ]);
  dirs.push(wide);
  const w = await cardPicture(wide, { genre: 'runner' });
  const mw = w && (await sharp(w.png).metadata());
  check('wide: a 600x800 picture', !!mw && mw.width === 600 && mw.height === 800);
  check('wide: shown as a square over a blurred fill', w?.wide === true);
  // The hero (dark blue-green, x 120-210 of 1280) sits at 100-175 px across and 467-567 px down the card (the 720 px square drawn 600 px wide from 100 px down).
  const { data } = await sharp(w.png).extract({ left: 125, top: 500, width: 30, height: 30 }).raw().toBuffer({ resolveWithObject: true });
  check("wide runner: the hero is in the card", data[0] < 80 && data[2] > 60, `rgb ${data[0]},${data[1]},${data[2]}`);

  // No pictures: no card, nothing thrown.
  const none = await game([]);
  dirs.push(none);
  check('no pictures: no card', (await writeCard(none)) === false);
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
