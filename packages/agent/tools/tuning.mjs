// A game's tunable numbers (the Tune panel, PLAN.md "Better than the competitors" row 6): one file, `tuning.json` in the
// game folder, that the game agent writes and the game reads through lib/tuning.gd. The app shows each number as a slider;
// a change costs no AI and no credits. This module is the one place the file's rules live: the check holds the agent to
// them (tools/check.mjs), the API reads the file for the panel (apps/server), and the save writes it (the CLI below,
// run in the game folder: by the API on this PC, by the runner as the job's own user on the live server).
//
//   {
//     "gravity": { "label": "Gravity",    "default": 2600, "min": 1200, "max": 4000, "step": 100 },
//     "jump":    { "label": "Jump power", "default": 1.0,  "min": 0.5,  "max": 2,    "step": 0.1, "unit": "×", "value": 1.2 }
//   }
//
// The key is the name the code reads (Tuning.value("gravity")); `label` is the player's words; `unit` (optional) a short
// word after the number ("×", "s", "lives", "%"); `default` the agent's
// number; `value`, only ever written by the Tune panel's save, the player's own (absent: the default). Every number the
// game uses is clamped to [min, max] and snapped to the step, here and in the game. Other fields are ignored (and kept).
//
//   node tools/tuning.mjs apply --values '{"gravity":1800}'    in the game folder: writes tuning.json and the NOTES.md
//                         block, commits "Tuned: …"; prints one line `@@tune {"changed":bool,"label":…,"commit":…}`
//   node tools/tuning.mjs show                                 in the game folder: prints the tunables, or the errors
import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TUNING_FILE = 'tuning.json';
export const TUNING_MAX_BYTES = 16 * 1024;
/** At most this many numbers a game (the agent aims at 4-8: rules/BASE.md "Tunable numbers"). */
export const TUNING_MAX_ENTRIES = 12;
export const TUNING_NAME = /^[a-z][a-z0-9_]{0,31}$/;
export const TUNING_LABEL_MAX = 24;
export const TUNING_UNIT_MAX = 8;
/** A slider has at least 2 and at most this many stops ((max - min) / step). */
export const TUNING_MAX_STOPS = 1000;
/** Plain words: letters of any language, digits, spaces and a little punctuation; nothing a page could read as markup. */
const LABEL = /^[\p{L}\p{N}][\p{L}\p{N} '’\-.,%&/()+]*$/u;
const UNIT = /^[\p{L}\p{N}×%°/²³ .]+$/u;
const NUMBER_FIELDS = ['default', 'min', 'max', 'step'];
const NOTES_START = '<!-- tuning -->';
const NOTES_END = '<!-- /tuning -->';
/** The version's label is cut here (Version.label in the API). */
export const TUNE_LABEL_MAX = 200;

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const decimalsOf = (x) => {
  const s = String(x);
  if (s.includes('e-')) return Number(s.split('e-')[1]) || 0;
  return s.includes('.') ? s.split('.')[1].length : 0;
};

/** x clamped to [min, max] and snapped to the nearest step from min (rounded to the step's decimals, no 0.30000000000000004). */
export function clampValue(t, x) {
  if (!isNum(x)) return t.default;
  const places = Math.min(10, Math.max(decimalsOf(t.step), decimalsOf(t.min)));
  // toFixed(9) first: (1.15 - 0.5) / 0.1 is 6.4999…, which must round as the 6.5 it means.
  const stops = Math.round(Number(((Math.min(t.max, Math.max(t.min, x)) - t.min) / t.step).toFixed(9)));
  let v = Number((t.min + stops * t.step).toFixed(places));
  if (v > t.max) v = Number((v - t.step).toFixed(places)); // a max that isn't on a step: the last stop below it
  return Math.min(t.max, Math.max(t.min, v));
}

/** Words for numbers in the label and notes: 2600, 0.5, 1.25 (no trailing zeros). */
export const formatNumber = (x) => String(Number(x.toFixed(6)));

/**
 * Reads tuning.json's text. `tunables`: the valid entries in file order, each { name, label, min, max, step, default,
 * value } with value the saved one clamped (absent: the default). `errors`: every problem, in words the agent can act
 * on (the check fails on any; the panel just leaves a bad entry out).
 */
export function parseTuning(text) {
  const errors = [];
  const tunables = [];
  if (typeof text !== 'string') return { tunables, errors: ['tuning.json could not be read'] };
  if (Buffer.byteLength(text) > TUNING_MAX_BYTES) return { tunables, errors: [`tuning.json is over ${TUNING_MAX_BYTES / 1024} KB`] };
  let data;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    return { tunables, errors: [`tuning.json is not valid JSON: ${e.message}`] };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { tunables, errors: ['tuning.json must be one JSON object: { "name": { "label", "default", "min", "max", "step" }, … }'] };
  const names = Object.keys(data);
  if (!names.length) errors.push('tuning.json has no numbers: add the game\'s 4-8 main ones');
  if (names.length > TUNING_MAX_ENTRIES) errors.push(`tuning.json has ${names.length} numbers; at most ${TUNING_MAX_ENTRIES} (keep the ones a player would want to change)`);
  for (const name of names.slice(0, TUNING_MAX_ENTRIES)) {
    const e = data[name];
    const bad = (why) => errors.push(`tuning.json "${name}": ${why}`);
    if (!TUNING_NAME.test(name)) { bad('the name must be lower_case letters, digits and _ (a letter first, at most 32)'); continue; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) { bad('must be an object { "label", "default", "min", "max", "step" }'); continue; }
    const label = typeof e.label === 'string' ? e.label.trim() : '';
    if (!label || label.length > TUNING_LABEL_MAX || !LABEL.test(label)) { bad(`"label" must be plain words a player understands, 1-${TUNING_LABEL_MAX} letters ("Jump power")`); continue; }
    const missing = NUMBER_FIELDS.filter((f) => !isNum(e[f]));
    if (missing.length) { bad(`${missing.map((f) => `"${f}"`).join(', ')} must be a number`); continue; }
    if (!(e.min < e.max)) { bad('"min" must be below "max"'); continue; }
    if (!(e.step > 0)) { bad('"step" must be above 0'); continue; }
    const stops = (e.max - e.min) / e.step;
    if (stops < 2 - 1e-9) { bad('"step" is too big: the slider needs at least 2 steps between "min" and "max"'); continue; }
    if (stops > TUNING_MAX_STOPS + 1e-9) { bad(`"step" is too small: at most ${TUNING_MAX_STOPS} steps between "min" and "max"`); continue; }
    if (e.default < e.min || e.default > e.max) { bad('"default" must be between "min" and "max"'); continue; }
    const unit = e.unit === undefined ? '' : typeof e.unit === 'string' ? e.unit.trim() : null;
    if (unit === null || unit.length > TUNING_UNIT_MAX || (unit && !UNIT.test(unit))) { bad(`"unit" must be a short word after the number, at most ${TUNING_UNIT_MAX} letters ("×", "s", "lives"), or leave it out`); continue; }
    if (e.value !== undefined && !isNum(e.value)) { bad('"value" (the player\'s own number) must be a number, or leave it out'); continue; }
    const t = { name, label, unit, min: e.min, max: e.max, step: e.step, default: e.default, value: e.default };
    t.value = clampValue(t, e.value ?? e.default);
    tunables.push(t);
  }
  return { tunables, errors };
}

/**
 * The player's new numbers into tuning.json's text. `values`: name → number for any of its tunables (others keep theirs).
 * A number equal to the default removes `value` (a reset). Returns the new text (null when nothing changed), the
 * changes, and errors (unknown names, numbers that aren't numbers, a file that isn't valid): then nothing is written.
 */
export function applyValues(text, values) {
  const { tunables, errors } = parseTuning(text);
  if (errors.length) return { text: null, changes: [], tunables, errors: ['the game\'s tuning.json is not valid', ...errors] };
  if (!values || typeof values !== 'object' || Array.isArray(values)) return { text: null, changes: [], tunables, errors: ['values must be an object of name → number'] };
  const byName = new Map(tunables.map((t) => [t.name, t]));
  const errs = [];
  for (const [name, x] of Object.entries(values)) {
    if (!byName.has(name)) errs.push(`"${name}" is not one of this game's numbers`);
    else if (!isNum(x)) errs.push(`"${name}" must be a number`);
  }
  if (errs.length) return { text: null, changes: [], tunables, errors: errs };
  const data = JSON.parse(text.replace(/^﻿/, ''));
  const changes = [];
  for (const [name, x] of Object.entries(values)) {
    const t = byName.get(name);
    const to = clampValue(t, x);
    if (to === t.value) continue;
    changes.push({ name, label: t.label, from: t.value, to, default: t.default });
    if (to === t.default) delete data[name].value;
    else data[name].value = to;
    t.value = to;
  }
  if (!changes.length) return { text: null, changes, tunables, errors: [] };
  return { text: JSON.stringify(data, null, 2) + '\n', changes, tunables, errors: [] };
}

/** The version's label: "Tuned: Gravity 1800 (was 2600), Jump power back to 1000". */
export function tuneLabel(changes) {
  const parts = changes.map((c) => (c.to === c.default ? `${c.label} back to ${formatNumber(c.to)}` : `${c.label} ${formatNumber(c.to)} (was ${formatNumber(c.from)})`));
  const label = `Tuned: ${parts.join(', ')}`;
  return label.length > TUNE_LABEL_MAX ? label.slice(0, TUNE_LABEL_MAX - 1).trimEnd() + '…' : label;
}

/** NOTES.md with its Tune block for these tunables: in place of the old block, at the end when there was none, gone when
 * every number is at its default. The next AI session reads it (rules/BASE.md "Tunable numbers"). */
export function updateNotes(notes, tunables) {
  const tuned = tunables.filter((t) => t.value !== t.default);
  const block = tuned.length
    ? `${NOTES_START}\n## Tuned by the player (Tune panel)\nKeep these numbers in tuning.json unless the player asks to change them: ${tuned
        .map((t) => `${t.label} ${formatNumber(t.value)} (default ${formatNumber(t.default)})`)
        .join(', ')}.\n${NOTES_END}`
    : '';
  const text = typeof notes === 'string' ? notes.replace(/\r\n/g, '\n') : '';
  const at = text.indexOf(NOTES_START);
  const end = at >= 0 ? text.indexOf(NOTES_END, at) : -1;
  let out;
  if (at >= 0 && end >= 0) out = text.slice(0, at) + block + text.slice(end + NOTES_END.length);
  else out = block ? `${text.replace(/\s*$/, '')}${text.trim() ? '\n\n' : ''}${block}\n` : text;
  return out.replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
}

/** A regular file in the folder, never through a symlink (the agent controls the folder); null when there is none. */
function readPlain(dir, rel, maxBytes) {
  const p = join(dir, rel);
  try {
    if (!lstatSync(p).isFile()) throw new Error(`${rel} is not a plain file`);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  const fd = openSync(p, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > maxBytes) throw new Error(`${rel} is not a plain file under ${maxBytes} bytes`);
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) {
      const n = readSync(fd, buf, off, st.size - off, off);
      if (!n) break;
      off += n;
    }
    return buf.subarray(0, off).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** Writes through a new file renamed over the old one: a symlink at the name is replaced, never followed. */
function writePlain(dir, rel, text) {
  const tmp = join(dir, `.${rel}.${process.pid}.tmp`);
  writeFileSync(tmp, text, { flag: 'wx', mode: 0o644 });
  renameSync(tmp, join(dir, rel));
}

/** The save, in the game folder `dir`: tuning.json and NOTES.md written and committed. */
export function applyInFolder(dir, values) {
  const text = readPlain(dir, TUNING_FILE, TUNING_MAX_BYTES);
  if (text === null) return { ok: false, errors: ['This game has no numbers to tune yet.'] };
  const r = applyValues(text, values);
  if (r.errors.length) return { ok: false, errors: r.errors };
  if (!r.text) return { ok: true, changed: false, changes: [], tunables: r.tunables };
  writePlain(dir, TUNING_FILE, r.text);
  const notes = readPlain(dir, 'NOTES.md', 256 * 1024);
  writePlain(dir, 'NOTES.md', updateNotes(notes ?? '', r.tunables));
  const label = tuneLabel(r.changes);
  const git = (...a) => spawnSync('git', ['-c', 'user.name=game-agent', '-c', 'user.email=agent@local', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8' });
  const add = git('add', '--', TUNING_FILE, 'NOTES.md');
  if (add.status !== 0) return { ok: false, errors: [`git add failed: ${(add.stderr || '').trim().slice(0, 300)}`] };
  const commit = git('commit', '-q', '-m', label);
  if (commit.status !== 0) return { ok: false, errors: [`git commit failed: ${(commit.stderr || commit.stdout || '').trim().slice(0, 300)}`] };
  const head = git('rev-parse', 'HEAD').stdout.trim();
  return { ok: true, changed: true, changes: r.changes, tunables: r.tunables, label, commit: head };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd] = process.argv.slice(2);
  const opt = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const dir = process.cwd();
  if (cmd === 'apply') {
    let values;
    try {
      values = JSON.parse(opt('values') ?? '');
    } catch {
      console.log(`@@tune ${JSON.stringify({ ok: false, errors: ['--values must be a JSON object'] })}`);
      process.exit(2);
    }
    let r;
    try {
      r = applyInFolder(dir, values);
    } catch (e) {
      r = { ok: false, errors: [String(e?.message ?? e)] };
    }
    console.log(`@@tune ${JSON.stringify(r)}`);
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'show') {
    const text = readPlain(dir, TUNING_FILE, TUNING_MAX_BYTES);
    if (text === null) {
      console.log('no tuning.json');
      process.exit(1);
    }
    const { tunables, errors } = parseTuning(text);
    for (const t of tunables) console.log(`${t.name}: ${t.label} = ${formatNumber(t.value)} (default ${formatNumber(t.default)}, ${t.min}..${t.max} step ${t.step})`);
    for (const e of errors) console.log(`ERROR ${e}`);
    process.exit(errors.length ? 1 : 0);
  } else {
    console.error('usage: node tools/tuning.mjs apply --values \'{"name":number}\' | show   (in the game folder)');
    process.exit(2);
  }
}
