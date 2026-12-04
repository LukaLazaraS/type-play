// The icon method test of 2026-12-04 (HQ job typeplay-game-icons-20261204): every home game and every gallery game,
// today's picture beside each icon method, measured. Run from the repo root:
//   node docs/research/game-icons-2026-12-04/sheet.mjs [--only frames,cut,haiku,sonnet] [--games key,key] [--sheet-only]
// Work files (1024 originals, frames) go to data/icon-sheet/ (git-ignored); the sheet's small copies, sheet.html,
// sheet.png and numbers.json go beside this script.
//   today  the home page's square crop (*_sq.jpg), or for a gallery-only game today's gallery poster (start screen)
//   (b)    tools/icon.mjs cutIcon on store-shots' gameplay frames (no AI)
//   (a)    tools/icon.mjs makeIcon: the game-agent call writes icon/icon.tscn from the game's own art, rendered headless
//          (only the games whose project folder is on this PC: the home games; testers' folders stay on the live server)
// Testers' games are loaded from their public builds on https://typeplay.dev like any visitor (frames only).
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { cutIcon, makeIcon } from '../../../packages/agent/tools/icon.mjs';
import { limitThisProcess } from '../../../packages/agent/tools/cpu.mjs';

limitThisProcess();
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const WORK = join(ROOT, 'data', 'icon-sheet');
const ENGINE = join(ROOT, 'apps/games/engine/4.7.2');
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : null; };
const ONLY = (arg('only') ?? 'frames,cut,haiku,sonnet').split(',');
const PICK = arg('games')?.split(',') ?? null;
mkdirSync(WORK, { recursive: true });
const numbersFile = join(HERE, 'numbers.json');
const numbers = existsSync(numbersFile) ? JSON.parse(readFileSync(numbersFile, 'utf8')) : {};
const saveNumbers = () => writeFileSync(numbersFile, JSON.stringify(numbers, null, 1) + '\n');

// ---- The games ---------------------------------------------------------------------------------------------------------
const gamesTs = readFileSync(join(ROOT, 'apps/web/src/content/games.ts'), 'utf8');
const home = [...gamesTs.matchAll(/slug: "([^"]+)",\s*name: "([^"]+)"[\s\S]*?genre: "([^"]+)",\s*orientation: "(\w+)",\s*image: "([^"]+)",\s*icon: "([^"]+)"/g)]
  .map(([, slug, name, genre, orientation, image, icon]) => {
    const meta = JSON.parse(readFileSync(join(ROOT, 'apps/games/builds', slug, 'game.json'), 'utf8'));
    return { key: slug.replace(/-v\d+$/, ''), name, genre, orientation, today: join(ROOT, 'apps/web/public', icon), pck: join(ROOT, 'apps/games/builds', slug, 'index.pck'),
      folder: meta.source ? join(ROOT, 'packages', meta.source) : null, home: true };
  });
const live = await (await fetch('https://api.typeplay.app/public/gallery?sort=all&limit=48')).json();
const showcaseNames = new Set(home.map((g) => g.name));
const gallery = live.games.filter((g) => !showcaseNames.has(g.name)).map((g) => ({
  key: g.id, name: g.name, genre: g.genre ?? 'arcade', orientation: g.orientation, buildId: g.buildId, home: false,
}));
for (const g of live.games) { const h = home.find((x) => x.name === g.name); if (h) h.gallery = true; }
let games = [...home, ...gallery];
if (PICK) games = games.filter((g) => PICK.includes(g.key));

async function download(url, file) {
  if (existsSync(file)) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

const STORE_GENRE = { Racing: 'racer', Arcade: 'arcade', 'Tower defence': 'towerdefence', Puzzle: 'puzzle', Runner: 'runner', Platformer: 'platformer', '3D platformer': 'platformer' };

// ---- Frames and (b) ------------------------------------------------------------------------------------------------------
async function frames(g) {
  const dir = join(WORK, g.key);
  const shots = join(dir, 'shots');
  if (existsSync(join(shots, 'shot-1.png'))) return;
  const web = join(dir, 'web');
  mkdirSync(web, { recursive: true });
  for (const f of readdirSync(ENGINE)) copyFileSync(join(ENGINE, f), join(web, f));
  if (g.pck) copyFileSync(g.pck, join(web, 'index.pck'));
  else await download(`https://typeplay.dev/builds/${g.buildId}/index.pck`, join(web, 'index.pck'));
  writeFileSync(join(web, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="canvas"></canvas><script src="index.js"></script><script>new Engine({canvasResizePolicy:2,focusCanvas:true}).startGame({executable:'index',mainPack:'index.pck'});</script></body></html>`);
  const t0 = Date.now();
  const r = spawnSync('node', [join(ROOT, 'packages/agent/tools/store-shots.mjs'), '--web', web, '--out', shots, '--orientation', g.orientation, '--name', g.name.slice(0, 30), '--genre', STORE_GENRE[g.genre] ?? g.genre.toLowerCase()], { encoding: 'utf8', windowsHide: true, timeout: 240_000 });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('@@store')) ?? '';
  numbers[g.key] = { ...numbers[g.key], framesSeconds: +((Date.now() - t0) / 1000).toFixed(1), frames: line };
  saveNumbers();
  rmSync(web, { recursive: true, force: true });
}

async function cut(g) {
  const shots = join(WORK, g.key, 'shots');
  if (!existsSync(shots)) return;
  let json = {};
  try { json = JSON.parse((numbers[g.key]?.frames ?? '@@store {}').replace('@@store ', '') || '{}'); } catch { /* a line cut short by an older run */ }
  const play = (json.shots ?? []).filter((s) => !s.start).map((s) => s.name);
  // Without the list: every shot but the last (store-shots puts the start screen last).
  const listed = readdirSync(shots).filter((f) => /^shot-\d+\.png$/.test(f)).sort((x, y) => parseInt(x.slice(5)) - parseInt(y.slice(5)));
  const files = (play.length ? play : listed.length > 1 ? listed.slice(0, -1) : listed).map((f) => join(shots, f)).filter(existsSync);
  if (!files.length) return;
  const t0 = Date.now();
  const r = await cutIcon(files.map((f) => readFileSync(f)));
  writeFileSync(join(WORK, g.key, 'b.png'), r.png);
  numbers[g.key] = { ...numbers[g.key], cut: { seconds: +((Date.now() - t0) / 1000).toFixed(1), costUsd: 0, frame: files[r.frame].split(/[\\/]/).pop() } };
  saveNumbers();
}

// ---- (a) ----------------------------------------------------------------------------------------------------------------
async function agentIcon(g, model, effort) {
  if (!g.folder || !existsSync(g.folder)) return;
  const out = join(WORK, g.key, `a-${model}.png`);
  if (existsSync(out)) return;
  const copy = join(WORK, g.key, `project-${model}`);
  rmSync(copy, { recursive: true, force: true });
  mkdirSync(copy, { recursive: true });
  for (const e of readdirSync(g.folder)) if (!['export', '.git', 'icon', 'meta'].includes(e)) cpSync(join(g.folder, e), join(copy, e), { recursive: true });
  const r = await makeIcon({ dir: copy, decision: 'new', model, effort });
  numbers[g.key] = { ...numbers[g.key], [model]: { action: r.action, why: r.why, costUsd: r.costUsd, seconds: r.seconds, renderSeconds: r.renderSeconds, calls: r.calls, tokens: r.tokens } };
  saveNumbers();
  if (existsSync(join(copy, 'meta/ICON.png'))) copyFileSync(join(copy, 'meta/ICON.png'), out);
  if (existsSync(join(copy, 'icon'))) cpSync(join(copy, 'icon'), join(WORK, g.key, `icon-${model}`), { recursive: true });
  rmSync(copy, { recursive: true, force: true });
}

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) { const it = queue.shift(); try { await fn(it); } catch (e) { console.log(`  ${it.key ?? it[0]?.key}: ${e.message}`); } } }));
}

if (!process.argv.includes('--sheet-only')) {
  for (const g of games) {
    mkdirSync(join(WORK, g.key), { recursive: true });
    if (!g.today) { await download(`https://typeplay.dev/builds/${g.buildId}/poster.png`, join(WORK, g.key, 'poster.png')); g.today = join(WORK, g.key, 'poster.png'); }
  }
  const jobs = [];
  if (ONLY.includes('haiku')) jobs.push(...games.filter((g) => g.folder).map((g) => [g, 'haiku', 'low']));
  if (ONLY.includes('sonnet')) jobs.push(...games.filter((g) => g.folder).map((g) => [g, 'sonnet', 'medium']));
  const frameChain = (async () => {
    for (const g of games) {
      try {
        if (ONLY.includes('frames')) { await frames(g); console.log(`frames ${g.key}`); }
        if (ONLY.includes('cut')) { await cut(g); console.log(`cut ${g.key}`); }
      } catch (e) { console.log(`  ${g.key}: ${e.message}`); }
    }
  })();
  await Promise.all([frameChain, pool(jobs, 3, async ([g, m, e]) => { await agentIcon(g, m, e); console.log(`${m} ${g.key}: ${JSON.stringify(numbers[g.key]?.[m] ?? null)}`); })]);
}

// ---- The sheet ----------------------------------------------------------------------------------------------------------
const SMALL = join(HERE, 'icons');
mkdirSync(SMALL, { recursive: true });
async function small(src, name) {
  if (!src || !existsSync(src)) return null;
  const file = join(SMALL, `${name}.jpg`);
  await sharp(src).resize(360, 360, { fit: 'cover', position: 'attention' }).flatten({ background: '#000' }).jpeg({ quality: 84 }).toFile(file);
  return relative(HERE, file).replace(/\\/g, '/');
}
const cols = [['today', 'Today'], ['b', '(b) Gameplay cut'], ['haiku', '(a) Code-made, Haiku'], ['sonnet', '(a) Code-made, Sonnet']];
const rows = [];
for (const g of [...home, ...gallery]) {
  const d = join(WORK, g.key);
  const today = g.today ?? join(d, 'poster.png');
  const cells = {
    today: await small(today, `${g.key}-today`), b: await small(join(d, 'b.png'), `${g.key}-b`),
    haiku: await small(join(d, 'a-haiku.png'), `${g.key}-haiku`), sonnet: await small(join(d, 'a-sonnet.png'), `${g.key}-sonnet`),
  };
  const n = numbers[g.key] ?? {};
  const note = { today: g.home ? 'home crop' : 'gallery poster', b: n.cut ? `$0, ${n.cut.seconds} s + frames ${n.framesSeconds ?? '?'} s` : 'no frames',
    haiku: n.haiku ? `$${n.haiku.costUsd}, ${n.haiku.seconds} s${n.haiku.action !== 'new' ? ` (${n.haiku.action}: ${n.haiku.why})` : ''}` : g.folder ? 'not run' : 'no project here',
    sonnet: n.sonnet ? `$${n.sonnet.costUsd}, ${n.sonnet.seconds} s${n.sonnet.action !== 'new' ? ` (${n.sonnet.action}: ${n.sonnet.why})` : ''}` : g.folder ? 'not run' : 'no project here' };
  rows.push(`<tr><th><b>${g.name}</b><small>${g.home ? 'home' : ''}${g.home && g.gallery ? ' + ' : ''}${g.gallery || !g.home ? 'gallery' : ''} · ${g.orientation} · ${g.genre}</small></th>${cols.map(([k]) => `<td>${cells[k] ? `<div class="i"><img class="big" src="${cells[k]}"><img class="s48" src="${cells[k]}"></div>` : '<div class="none">—</div>'}<small>${note[k]}</small></td>`).join('')}</tr>`);
}
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Game icons: method test 2026-12-04</title><style>
body{font:14px/1.4 system-ui,sans-serif;background:#141418;color:#eee;margin:24px}h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:#aaa;max-width:1000px}
table{border-collapse:collapse}th,td{padding:10px 12px;border-bottom:1px solid #2a2a33;vertical-align:top;text-align:left}th{width:150px}th small,td small{display:block;color:#999;font-weight:400;font-size:12px;margin-top:4px;max-width:250px}
thead th{font-size:13px;color:#ccc}.i{display:flex;gap:12px;align-items:flex-end}.big{width:180px;height:180px;border-radius:40px}.s48{width:48px;height:48px;border-radius:11px}.none{width:240px;height:180px;display:grid;place-items:center;color:#555;background:#1c1c22;border-radius:40px}
</style></head><body><h1>Game icons: method test, 2026-12-04</h1><p>Each icon at 180 px and 48 px (the corners rounded as the site shows them). The 1024 px originals are in data/icon-sheet/&lt;game&gt;/ on Luka's PC. Bar: Island Rush and Sky Stack's crops; store-icon rules: one bold subject, readable at 48 px, filled background, the game's own look, no text.</p>
<table><thead><tr><th>Game</th>${cols.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead><tbody>${rows.join('\n')}</tbody></table></body></html>`;
writeFileSync(join(HERE, 'sheet.html'), html);
// The PNG of the sheet, in the hidden browser.
const { openPage, serve } = await import('../../../packages/agent/tools/web.mjs');
const server = await serve(HERE);
const page = await openPage(`${server.base}/sheet.html`, { viewport: { width: 1240, height: 200 } });
try {
  await new Promise((r) => setTimeout(r, 1500));
  const h = (await page.evaluate('document.documentElement.scrollHeight')).value;
  await page.resize({ width: 1240, height: h });
  await new Promise((r) => setTimeout(r, 1500));
  await page.shot(join(WORK, 'sheet-full.png'), 60_000);
} finally { await page.close(); server.close(); }
await sharp(join(WORK, 'sheet-full.png')).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(join(HERE, 'sheet.png'));
console.log(`sheet: ${join(HERE, 'sheet.html')} and sheet.png, ${rows.length} games`);
