// The game's icon (2026-12-04): one square app icon per game, made at build time from the game's own art, shown on the
// home page, the gallery card and the share page, and the source of its Android launcher icon and Play store icon.
//
// How (the method test of 2026-12-04, docs/research/game-icons-2026-12-04/): a small isolated game-agent call writes an
// icon scene in the game's own folder (res://icon/icon.tscn + icon.gd: the hero or key object big and centred on a filled
// background in the game's own colours, drawn with the game's own drawing code or models), then the scene is rendered
// once in the hidden browser (a copy of the game with tools/icon-render.gd as an autoload; tools/web.mjs: one browser at
// a time, capped) to a 1024x1024 PNG, which the call looks at once and may fix. The picture goes in the game folder as
// meta/ICON.png (meta/ has a .gdignore, so Godot never imports it into the game), inside the build's own commit.
//
// When (run.mjs, beside the other closing calls): a new game gets one; a change keeps it, unless the change asks for a new
// icon (wantsNewIcon), or the game has none yet; a change that says it changes the game's look (wantsLookRender) renders
// the existing scene again without any AI call (the scene draws with the game's own code, so it takes the new look). A
// failed call or render keeps the icon there was (or none), removes a scene that never rendered, and never fails a build.
// Its cost is part of the build's charge (run.mjs iconCostUsd → sideUsd).
//
//   node tools/icon.mjs make <gameDir> [--model haiku|sonnet] [--effort low|medium|high] [--no-review]
//   node tools/icon.mjs render <gameDir> [--out file.png]
//   node tools/icon.mjs cut <out.png> <frame.png>...      (method b of the test: the best square of gameplay frames)
// Each prints one line `ICON: {json}`.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodePng } from './colours.mjs';
import { ISOLATED, MODELS } from './isolated.mjs';
import { NO_HOME_SEARCH } from './no-home-search.mjs';
import { genreOf, GENRE_WORDS, nameOf, notesOf } from './pitch.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GODOT = process.env.GODOT_EXE || 'C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe';

/** The picture in the game folder (committed with the build). */
export const ICON_FILE = 'meta/ICON.png';
/** The icon scene the call writes, and its folder (all of it belongs to the icon). */
export const ICON_DIR = 'icon';
export const ICON_SCENE = 'icon/icon.tscn';
export const ICON_SIZE = 1024;
/** Largest icon PNG kept (a 1024 code-drawn picture is ~0.1-0.8 MB). */
export const ICON_MAX_BYTES = 2 << 20;
const PREVIEW = 'export/icon-preview.png';

// ---- When ------------------------------------------------------------------------------------------------------------

/** The player asks for a new icon ("make a new icon", "I don't like the icon", "change the app icon to the cat"). */
export function wantsNewIcon(prompt) {
  const p = String(prompt ?? '').toLowerCase();
  if (!/\bicons?\b/.test(p)) return false;
  return /\b(new|another|different|change|changed|redo|remake|re-?make|replace|better|nicer|improve|fix|update|make|draw|create|design|don'?t like|do not like|hate|ugly|bad|boring|wrong)\b/.test(p);
}

/** What the game page's "New icon" button sends as a chat message. */
export const NEW_ICON_MESSAGE = 'Make a new icon for this game.';

/** A message that asks for a new icon and nothing else: run.mjs then skips the builder (the icon step is the run). */
export function iconOnlyRequest(prompt) {
  const p = String(prompt ?? '').trim().toLowerCase().replace(/[.!\s]+$/, '');
  if (p === NEW_ICON_MESSAGE.toLowerCase().replace(/\.$/, '')) return true;
  if (p.length > 80 || /\band\b|[,;]/.test(p) || !wantsNewIcon(p)) return false;
  return /^(please\s+)?((can|could|would) you\s+)?(please\s+)?(make|create|draw|design|give|generate|redo|remake|change|replace|new)\b(\s+(me|us))?(\s+(a|an|the|my|its))?(\s+(new|another|different|better|nicer))?(\s+(app|game))?\s*icon(\s+(for|of)\s+(this|the|my)\s+game)?(\s+please)?$/.test(p);
}

/** A change that says it changes the game's look as a whole: the existing icon scene is rendered again (no AI call). */
export function wantsLookRender(prompt) {
  return /\b(colou?rs?|palette|theme|style|art ?style|graphics|look|skin|night|dark mode|retro|pixel|neon|cartoon|realistic)\b/i.test(String(prompt ?? ''));
}

/**
 * What the build does with the icon: 'new' (the call writes a scene, then it is rendered), 'render' (the scene there is
 * rendered again), or 'keep'. `hasScene`: the folder has icon/icon.tscn; `hasIcon`: it has meta/ICON.png.
 */
export function iconDecision({ isEdit, prompt, hasIcon, hasScene }) {
  if (!isEdit || !hasIcon) return 'new';
  if (wantsNewIcon(prompt)) return 'new';
  // An icon cut from play (fallbackCut: the scene never rendered) has no scene to render again: it stays until asked.
  if (hasScene && wantsLookRender(prompt)) return 'render';
  return 'keep';
}

export const hasIconScene = (dir) => existsSync(join(dir, ICON_SCENE));
export const hasIconFile = (dir) => checkIcon(readIconFile(dir)).ok;

/** meta/ICON.png as bytes when it is a plain small file, else null. */
export function readIconFile(dir) {
  try {
    const st = lstatSync(join(dir, ICON_FILE));
    return st.isFile() && st.size <= ICON_MAX_BYTES ? readFileSync(join(dir, ICON_FILE)) : null;
  } catch {
    return null;
  }
}

/** Writes the picture into meta/ (with its .gdignore). True when the file changed. */
export function saveIcon(dir, png) {
  const file = join(dir, ICON_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(join(dir, 'meta', '.gdignore'), '');
  const before = existsSync(file) ? readFileSync(file) : null;
  if (before && before.equals(png)) return false;
  writeFileSync(file, png);
  return true;
}

// ---- The picture's own check -----------------------------------------------------------------------------------------

/** A PNG's width and height from its header, or null. */
export function pngSize(buf) {
  if (!buf || buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/**
 * An icon picture is a 1024x1024 PNG of at most 2 MB that is not one colour (a scene that drew nothing but its
 * background) and not mostly a single flat colour (an icon is a filled picture with a subject). { ok, why }.
 */
export function checkIcon(png) {
  const size = pngSize(png);
  if (!size) return { ok: false, why: 'not a PNG' };
  if (png.length > ICON_MAX_BYTES) return { ok: false, why: 'over 2 MB' };
  if (size.width !== ICON_SIZE || size.height !== ICON_SIZE) return { ok: false, why: `${size.width}x${size.height}, not ${ICON_SIZE}x${ICON_SIZE}` };
  let img;
  try { img = decodePng(png); } catch { return { ok: false, why: 'the PNG does not decode' }; }
  const counts = new Map();
  let n = 0, sum = 0, sum2 = 0;
  for (let y = 0; y < img.height; y += 8) {
    for (let x = 0; x < img.width; x += 8) {
      const i = (y * img.width + x) * 4;
      const r = img.rgba[i], g = img.rgba[i + 1], b = img.rgba[i + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += l; sum2 += l * l; n++;
    }
  }
  const top = Math.max(...counts.values()) / n;
  const sd = Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2));
  if (counts.size < 4 || (top > 0.97 && sd < 4)) return { ok: false, why: 'one colour: the scene drew nothing on its background' };
  if (top > 0.9) return { ok: false, why: `${Math.round(top * 100)}% of it is one flat colour: no subject` };
  return { ok: true, why: '' };
}

// ---- The call --------------------------------------------------------------------------------------------------------

export const ICON_SYSTEM = 'You make the app icon of a Godot 4.7 game, in code, from the game\'s own art. You write two files and nothing else.';

export function iconPrompt({ name, genre, notes }) {
  const what = [name && `"${name}"`, GENRE_WORDS[genre]].filter(Boolean).join(', ');
  return [
    `This folder is a Godot 4.7 game${what ? `: ${what}` : ''}. It needs its app icon: the square picture people tap on a phone's home screen and see beside its name in a games gallery.`,
    notes ? `The builder's notes on the game:\n${notes}` : 'The game has no notes: read main.tscn and its scripts to see what it draws.',
    [
      'Write exactly two new files, and change nothing else in the folder:',
      `- res://${ICON_SCENE}: a scene whose root is a Node2D (or a Node3D for a 3D game) with icon.gd as its script.`,
      '- res://icon/icon.gd: the script that draws the icon. The scene is put alone in a 1024x1024 SubViewport and pictured once, about 20 frames after _ready; nothing else of the game runs, so never depend on the game\'s autoloads, groups or state.',
    ].join('\n'),
    [
      'What a good store icon is (the App Store and Google Play top charts):',
      '- ONE bold subject: the game\'s hero or its key object (the car, the stacked blocks, the ninja, the gem), big: it fills 55-75% of the square, centred or at a lively angle. Not the whole level, not a scene with many small things.',
      '- A filled background in the game\'s own colours over the whole 1024x1024 square: a gradient or two or three big simple shapes (a sky, a road, a burst). Never transparent, never plain black or white.',
      '- Readable at 48 pixels: a clear silhouette, strong contrast between subject and background, a thick dark outline or a soft drop shadow under the subject, no thin lines or tiny details.',
      '- No text, numbers, score, buttons or UI. No letters at all, unless the game itself is about letters.',
      '- The game\'s own look: the same shapes, colours and style as its screens, so a player recognises it.',
    ].join('\n'),
    [
      'How:',
      '- First find how the game draws its hero or key object: its _draw() code, a lib/looks.gd look, its palette constants, its Sprite2D/Polygon2D nodes, or the .glb model a 3D game uses. Read only the files you need (a few).',
      '- 2D: copy that drawing code into icon.gd\'s _draw(), scaled up (draw_set_transform or bigger numbers), and draw the background first. Prefer copying the code over instancing the game\'s own scenes (they may need the game\'s state).',
      '- 3D: a Node3D root with a Camera3D (current = true) framing the model big, a DirectionalLight3D, and a WorldEnvironment whose background is a colour or sky in the game\'s colours; load the model with load("res://...glb").instantiate().',
      '- Godot 4.7 GDScript only (@export, await, CharacterBody2D; never Godot 3 syntax). Keep icon.gd under 200 lines. Do not run anything.',
    ].join('\n'),
    'When both files are written, reply with one short line saying what the icon shows.',
  ].join('\n\n');
}

export const REVIEW_PROMPT = [
  `Your icon scene was rendered: ${PREVIEW} is the picture at 1024x1024. Look at it now.`,
  'Check it against the rules: one bold subject filling 55-75% of the square, a filled background in the game\'s colours, readable at 48 pixels (think of it shrunk to a thumbnail), no text or UI, the game\'s own look.',
  'If something fails (the subject is small, off-centre, cut off, hard to see, or the picture is empty or wrong), fix icon/icon.gd now. If it is already good, change nothing.',
  'Reply with one short line: what you changed, or GOOD.',
].join('\n');

/** The call's options: the model, a few turns, only file tools, isolated, in the game folder. */
export function iconOptions({ dir, model = 'haiku', effort = 'low' }) {
  return {
    ...ISOLATED, cwd: dir, model: MODELS[model] ?? model, effort,
    tools: ['Read', 'Write', 'Edit', 'Glob', 'Grep'],
    permissionMode: 'bypassPermissions', maxTurns: 24, systemPrompt: ICON_SYSTEM, hooks: NO_HOME_SEARCH,
  };
}

async function ask(query, prompt, options, acc) {
  let answer = '';
  acc.calls++;
  for await (const m of query({ prompt, options: { ...options, ...(acc.session && { resume: acc.session }) } })) {
    if (m.session_id) acc.session = m.session_id;
    if (m.type !== 'result') continue;
    if (m.subtype === 'success') answer = (m.result ?? '').trim();
    acc.costUsd += m.total_cost_usd ?? 0;
    acc.onCost?.(acc.costUsd);
    for (const u of Object.values(m.modelUsage ?? {})) {
      acc.tokens.input += u.inputTokens ?? 0; acc.tokens.output += u.outputTokens ?? 0;
      acc.tokens.cacheRead += u.cacheReadInputTokens ?? 0; acc.tokens.cacheWrite += u.cacheCreationInputTokens ?? 0;
    }
  }
  return answer;
}

/** The icon folder's files as they are now ({ rel: text }), to put back when a later round breaks it. */
function sceneFiles(dir) {
  const out = {};
  const root = join(dir, ICON_DIR);
  if (!existsSync(root)) return out;
  for (const f of readdirSync(root)) {
    const p = join(root, f);
    if (statSync(p).isFile() && statSync(p).size < 512 << 10) out[f] = readFileSync(p, 'utf8');
  }
  return out;
}
function putBack(dir, files) {
  rmSync(join(dir, ICON_DIR), { recursive: true, force: true });
  if (!Object.keys(files).length) return;
  mkdirSync(join(dir, ICON_DIR), { recursive: true });
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, ICON_DIR, f), text);
}

// ---- The render ------------------------------------------------------------------------------------------------------

/** project.godot with the render added as an autoload and an empty main scene (the game itself never starts). */
export function renderProject(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const line = 'TPIcon="*res://tp_icon.gd"';
  let t = /^run\/main_scene=.*$/m.test(text)
    ? text.replace(/^run\/main_scene=.*$/m, 'run/main_scene="res://tp_icon_main.tscn"')
    : text.replace(/^\[application\]\s*$/m, `[application]${eol}${eol}run/main_scene="res://tp_icon_main.tscn"`);
  if (/^\[autoload\]\s*$/m.test(t)) {
    const parts = t.split(/^(?=\[)/m);
    t = parts.map((p) => (/^\[autoload\]/.test(p) ? `${p.replace(/\s*$/, '')}${eol}${line}${eol}${eol}` : p)).join('');
  } else t = `${t.replace(/\s*$/, '')}${eol}${eol}[autoload]${eol}${eol}${line}${eol}`;
  return t;
}

/**
 * Renders res://icon/icon.tscn of the game in `dir` to a 1024x1024 PNG. Never throws.
 * { ok, png?, why?, errors: [the copy's script errors, for a fix round], seconds }.
 */
export async function renderIcon(dir) {
  const t0 = Date.now();
  const done = (r) => ({ errors: [], ...r, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
  if (!hasIconScene(dir)) return done({ ok: false, why: `no ${ICON_SCENE}` });
  const work = mkdtempSync(join(tmpdir(), 'tp-icon-'));
  const src = join(work, 'project');
  const web = join(work, 'web');
  let server = null, page = null;
  try {
    mkdirSync(web, { recursive: true });
    for (const entry of readdirSync(dir)) {
      if (entry === 'export' || entry === '.git' || entry === 'meta') continue;
      cpSync(join(dir, entry), join(src, entry), { recursive: true });
    }
    const pg = join(src, 'project.godot');
    writeFileSync(pg, renderProject(readFileSync(pg, 'utf8')));
    writeFileSync(join(src, 'tp_icon.gd'), readFileSync(join(HERE, 'icon-render.gd'), 'utf8'));
    writeFileSync(join(src, 'tp_icon_main.tscn'), '[gd_scene format=3]\n\n[node name="IconMain" type="Node"]\n');
    const r = spawnSync(GODOT, ['--headless', '--path', src, '--export-release', 'Web', join(web, 'index.html')], { windowsHide: true, encoding: 'utf8', timeout: 180_000 });
    const out = `${r.stdout || ''}\n${r.stderr || ''}`;
    const errors = out.split(/\r?\n/).filter((l) => /SCRIPT ERROR|Parse Error|ERROR:.*icon/i.test(l)).map((l) => l.trim().slice(0, 240)).slice(0, 12);
    if (!existsSync(join(web, 'index.pck'))) return done({ ok: false, why: 'the copy did not export for the browser', errors });
    const { openPage, serve, sleep } = await import('./web.mjs');
    server = await serve(web);
    page = await openPage(`${server.base}/index.html`, { viewport: { width: 400, height: 400 } });
    let result = null;
    for (let waited = 0; waited < 60_000 && !result; waited += 300) {
      const v = await page.evaluate('window.__tpIcon ? JSON.stringify(window.__tpIcon) : ""', 20_000);
      if (v && !v.timedOut && v.value) result = JSON.parse(v.value);
      else await sleep(300);
    }
    for (const l of page.console) {
      const line = String(l.text || '').split('\n')[0];
      if (l.type === 'error' || /SCRIPT ERROR|ERROR/.test(line)) errors.push(line.trim().slice(0, 240));
    }
    const uniq = [...new Set(errors)].slice(0, 12);
    if (!result) return done({ ok: false, why: 'the icon scene did not answer within 60 s', errors: uniq });
    if (!result.ok) return done({ ok: false, why: String(result.error || 'failed').slice(0, 200), errors: uniq });
    const png = Buffer.from(result.png, 'base64');
    const c = checkIcon(png);
    return done({ ok: c.ok, why: c.why, png, errors: uniq });
  } catch (e) {
    return done({ ok: false, why: String(e?.message || e).split('\n')[0].slice(0, 200) });
  } finally {
    if (page) await page.close().catch(() => {});
    if (server) server.close();
    rmSync(work, { recursive: true, force: true });
  }
}

// ---- The whole step --------------------------------------------------------------------------------------------------

/**
 * The build's icon step. `decision`: iconDecision's answer. Writes meta/ICON.png when a good picture came out; removes an
 * icon scene that never rendered (so it can't trouble the game later). Never throws. Returns
 *   { action: new | rendered | kept | failed, why, costUsd, tokens, calls, seconds, renderSeconds, changed }.
 * `onCost(usd)`: what it has cost so far, after each of its calls.
 */
export async function makeIcon({ dir, decision = 'new', query, model = 'haiku', effort = 'low', review = true, onCost }) {
  const t0 = Date.now();
  const acc = { costUsd: 0, calls: 0, session: null, onCost, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  let renderSeconds = 0;
  const done = (r) => ({ why: '', changed: false, ...r, costUsd: +acc.costUsd.toFixed(4), tokens: acc.tokens, calls: acc.calls, seconds: +((Date.now() - t0) / 1000).toFixed(1), renderSeconds: +renderSeconds.toFixed(1) });
  const render = async () => { const r = await renderIcon(dir); renderSeconds += r.seconds; return r; };
  try {
    if (decision === 'keep') return done({ action: 'kept' });
    const before = sceneFiles(dir);
    if (decision === 'render') {
      const r = await render();
      if (!r.ok) return done({ action: 'kept', why: `render: ${r.why}` });
      return done({ action: 'rendered', changed: saveIcon(dir, r.png) });
    }
    query ??= (await import('@anthropic-ai/claude-agent-sdk')).query;
    const options = iconOptions({ dir, model, effort });
    rmSync(join(dir, ICON_DIR), { recursive: true, force: true }); // a new icon starts from nothing
    await ask(query, iconPrompt({ name: nameOf(dir), genre: genreOf(dir), notes: notesOf(dir) }), options, acc);
    let r = await render();
    if (!r.ok) {
      // One fix round with what went wrong.
      await ask(query, `The render failed: ${r.why}.${r.errors.length ? `\nErrors:\n${r.errors.join('\n')}` : ''}\nFix icon/icon.gd (and icon/icon.tscn if needed). Reply with one short line.`, options, acc);
      r = await render();
    }
    if (r.ok && review) {
      const good = sceneFiles(dir);
      const goodPng = r.png;
      mkdirSync(join(dir, 'export'), { recursive: true });
      writeFileSync(join(dir, 'export', '.gdignore'), '');
      writeFileSync(join(dir, PREVIEW), r.png);
      const answer = await ask(query, REVIEW_PROMPT, options, acc);
      rmSync(join(dir, PREVIEW), { force: true });
      const now = sceneFiles(dir);
      if (!/^\W*good\W*$/i.test(answer) && JSON.stringify(now) !== JSON.stringify(good)) {
        const r2 = await render();
        if (r2.ok) r = r2;
        else { putBack(dir, good); r = { ok: true, png: goodPng }; }
      }
    }
    if (!r.ok) {
      putBack(dir, before);
      return done({ action: 'failed', why: r.why });
    }
    return done({ action: 'new', changed: saveIcon(dir, r.png) });
  } catch (e) {
    return done({ action: 'failed', why: String(e?.message || e).split('\n')[0].slice(0, 160) });
  }
}

// ---- Early start (the build's wall time) ------------------------------------------------------------------------------

/**
 * Starts a new icon on a snapshot of the folder as it is now (run.mjs: right after the session that made the game, so the
 * call and its renders run beside the check, the polish step and the closing calls instead of after them). The snapshot
 * is a copy without .git, export/, meta/ and icon/; makeIcon works there. Resolves with makeIcon's result + `snap`.
 */
export function startIcon({ dir, query, model = 'haiku', effort = 'low', review = true, onCost }) {
  const snap = mkdtempSync(join(tmpdir(), 'tp-icon-early-'));
  try {
    for (const e of readdirSync(dir)) if (!['.git', 'export', 'meta', ICON_DIR, 'node_modules'].includes(e)) cpSync(join(dir, e), join(snap, e), { recursive: true });
  } catch (e) {
    return Promise.resolve({ action: 'failed', why: `snapshot: ${String(e?.message || e).slice(0, 120)}`, costUsd: 0, tokens: {}, calls: 0, seconds: 0, renderSeconds: 0, snap });
  }
  return makeIcon({ dir: snap, decision: 'new', query, model, effort, review, onCost }).then((r) => ({ ...r, snap }));
}

/** Throws a snapshot away (a build that failed). */
export const dropIcon = (early) => { try { if (early?.snap) rmSync(early.snap, { recursive: true, force: true }); } catch {} };

/**
 * Brings an early icon into the game folder at the build's end. Its scene goes in icon/; when every game file the scene
 * names (res:// paths outside icon/) is the same as in the snapshot, its picture is the game's as it is; otherwise the
 * scene is rendered once more here (the game's look changed meanwhile), and when that fails the snapshot's picture is kept
 * without its scene (a scene that no longer renders must not trouble the game). Never throws.
 */
export async function finishIcon({ dir, early }) {
  const t0 = Date.now();
  const out = (x) => ({ ...early, snap: undefined, ...x, finishSeconds: +((Date.now() - t0) / 1000).toFixed(1) });
  try {
    const png = readIconFile(early.snap);
    if (early.action !== 'new' || !checkIcon(png).ok) return out({ action: 'failed', why: early.why || 'no icon', changed: false });
    const files = sceneFiles(early.snap);
    const refs = [...new Set(Object.values(files).join('\n').match(/res:\/\/[^"'\s)]+/g) ?? [])].map((r) => r.slice(6)).filter((r) => !r.startsWith(`${ICON_DIR}/`));
    const same = refs.every((r) => {
      const a = join(early.snap, r), b = join(dir, r);
      try { return readFileSync(a).equals(readFileSync(b)); } catch { return false; }
    });
    putBack(dir, files);
    if (same) return out({ action: 'new', changed: saveIcon(dir, png), rerendered: false });
    const r = await renderIcon(dir);
    if (r.ok) return out({ action: 'new', changed: saveIcon(dir, r.png), rerendered: true, renderSeconds: +(early.renderSeconds + r.seconds).toFixed(1) });
    rmSync(join(dir, ICON_DIR), { recursive: true, force: true });
    return out({ action: 'new', changed: saveIcon(dir, png), rerendered: 'failed', why: `render at the end: ${r.why}` });
  } catch (e) {
    return out({ action: 'failed', why: String(e?.message || e).split('\n')[0].slice(0, 160), changed: false });
  } finally {
    dropIcon(early);
  }
}

/**
 * The fallback when no code-made icon came out: the best square of the check's own pictures of play (method b), so every
 * built game has an icon. Needs sharp (false without it). True when meta/ICON.png was written.
 */
export async function fallbackCut(dir) {
  const shots = ['export/screenshot-play.png', 'export/screenshot-later.png', 'export/screenshot-busiest.png'].map((f) => join(dir, f)).filter(existsSync);
  if (!shots.length) return false;
  try {
    const r = await cutIcon(shots.map((f) => readFileSync(f)));
    return checkIcon(r.png).ok ? saveIcon(dir, r.png) || true : false;
  } catch {
    return false;
  }
}

// ---- Method b of the test: the best square of gameplay frames ---------------------------------------------------------

/**
 * Cuts an icon from gameplay frames (PNG buffers): on each frame, the square window with the most detail and colour
 * (edge density + saturation), away from the HUD strip at the top and the controls at the bottom, a little towards the
 * middle; the best window of all frames, at 1024x1024. Needs sharp. Returns { png, frame, box }.
 */
export async function cutIcon(frames) {
  const sharp = (await import('sharp')).default;
  let best = null;
  for (let f = 0; f < frames.length; f++) {
    const meta = await sharp(frames[f]).metadata();
    const W = 192, H = Math.max(8, Math.round((meta.height / meta.width) * W));
    const { data } = await sharp(frames[f]).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const sal = new Float64Array(W * H);
    const top = Math.round(H * 0.13), bottom = Math.round(H * 0.84);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = (y * W + x) * 3;
        const l = (k) => 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
        const g = Math.abs(l(i + 3) - l(i - 3)) + Math.abs(l(i + 3 * W) - l(i - 3 * W));
        const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
        const s = mx ? (mx - mn) / mx : 0;
        sal[y * W + x] = (y < top || y > bottom ? 0.15 : 1) * (Math.min(g, 120) + 40 * s);
      }
    }
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += sal[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; }
    const sum = (x, y, s) => I[(y + s) * (W + 1) + x + s] - I[y * (W + 1) + x + s] - I[(y + s) * (W + 1) + x] + I[y * (W + 1) + x];
    const short = Math.min(W, H);
    for (const k of [0.42, 0.55, 0.7, 0.85]) {
      const s = Math.round(short * k);
      for (let y = 0; y + s <= H; y += 3) {
        for (let x = 0; x + s <= W; x += 3) {
          const cx = (x + s / 2) / W - 0.5, cy = (y + s / 2) / H - 0.5;
          const score = (sum(x, y, s) / (s * s)) * (1 - 0.5 * Math.hypot(cx, cy)) * (0.85 + 0.25 * k);
          if (!best || score > best.score) best = { score, f, box: { x: x / W, y: y / H, s: s / W }, meta };
        }
      }
    }
  }
  if (!best) throw new Error('no frames');
  const { meta, box } = best;
  const size = Math.min(meta.width, meta.height, Math.round(box.s * meta.width));
  const left = Math.min(meta.width - size, Math.round(box.x * meta.width)), topPx = Math.min(meta.height - size, Math.round(box.y * meta.height));
  const png = await sharp(frames[best.f]).removeAlpha()
    .extract({ left, top: topPx, width: size, height: size })
    .resize(ICON_SIZE, ICON_SIZE, { kernel: 'lanczos3' }).modulate({ saturation: 1.12 }).png({ compressionLevel: 9 }).toBuffer();
  return { png, frame: best.f, box };
}

// ---- CLI -------------------------------------------------------------------------------------------------------------

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
  const { limitThisProcess } = await import('./cpu.mjs');
  limitThisProcess();
  if (cmd === 'make') {
    const dir = resolve(rest[0]);
    const r = await makeIcon({ dir, decision: flag('decision', 'new'), model: flag('model', 'haiku'), effort: flag('effort', 'low'), review: !rest.includes('--no-review') });
    console.log(`ICON: ${JSON.stringify(r)}`);
  } else if (cmd === 'render') {
    const r = await renderIcon(resolve(rest[0]));
    if (r.ok) writeFileSync(resolve(flag('out', join(rest[0], ICON_FILE))), r.png);
    console.log(`ICON: ${JSON.stringify({ ...r, png: r.png ? r.png.length : 0 })}`);
  } else if (cmd === 'cut') {
    const [out, ...files] = rest;
    const t0 = Date.now();
    const r = await cutIcon(files.map((f) => readFileSync(f)));
    writeFileSync(out, r.png);
    console.log(`ICON: ${JSON.stringify({ ok: true, frame: r.frame, box: r.box, seconds: +((Date.now() - t0) / 1000).toFixed(1) })}`);
  } else {
    console.log('usage: node tools/icon.mjs make <dir> [--model haiku|sonnet] [--effort low|medium] [--no-review] | render <dir> [--out f.png] | cut <out.png> <frames...>');
    process.exit(2);
  }
}
