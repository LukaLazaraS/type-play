// The tuning file's rules (tools/tuning.mjs) with no Godot and no model call: node tests/tuning.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyInFolder, applyValues, clampValue, parseTuning, tuneLabel, TUNE_LABEL_MAX, TUNING_MAX_ENTRIES, updateNotes } from '../tools/tuning.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const good = {
  gravity: { label: 'Gravity', default: 2600, min: 1200, max: 4000, step: 100 },
  jump: { label: 'Jump power', default: 1, min: 0.5, max: 2, step: 0.1, unit: '×' },
  lives: { label: 'Lives', default: 3, min: 1, max: 9, step: 1, unit: 'lives', value: 5 },
};
const text = JSON.stringify(good, null, 2);

// Reading: every entry in order, the player's value clamped, the default when there is none.
{
  const { tunables, errors } = parseTuning(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(tunables.map((t) => t.name), ['gravity', 'jump', 'lives']);
  assert.equal(tunables[0].value, 2600);
  assert.equal(tunables[1].unit, '×');
  assert.equal(tunables[0].unit, '');
  assert.equal(tunables[2].value, 5);
}

// Clamp and snap: to [min, max], to the nearest step, no float dust.
{
  const t = { min: 0.5, max: 2, step: 0.1, default: 1 };
  assert.equal(clampValue(t, 1.23), 1.2);
  assert.equal(clampValue(t, 0.1 + 0.2), 0.5);
  assert.equal(clampValue(t, 99), 2);
  assert.equal(clampValue(t, -5), 0.5);
  assert.equal(clampValue(t, NaN), 1, 'not a number: the default');
  assert.equal(clampValue(t, 1.15), 1.2);
  assert.equal(clampValue({ min: 0, max: 10, step: 3, default: 3 }, 10), 9, 'a max off the steps: the last stop below it');
  assert.equal(clampValue({ min: 1200, max: 4000, step: 100, default: 2600 }, 1849), 1800);
}

// What the check fails on, in words the agent can act on.
const fails = (data, why) => {
  const { errors } = parseTuning(typeof data === 'string' ? data : JSON.stringify(data));
  assert.ok(errors.some((e) => why.test(e)), `expected ${why} in ${JSON.stringify(errors)}`);
};
fails('{ not json', /not valid JSON/);
fails([1, 2], /one JSON object/);
fails({}, /no numbers/);
fails(Object.fromEntries(Array.from({ length: TUNING_MAX_ENTRIES + 1 }, (_, i) => [`n${i}`, good.gravity])), /at most 12/);
fails({ Gravity: good.gravity }, /lower_case/);
fails({ g: { ...good.gravity, label: '' } }, /label/);
fails({ g: { ...good.gravity, label: '<b>Gravity</b>' } }, /label/);
fails({ g: { ...good.gravity, label: 'A very long label that goes on' } }, /label/);
fails({ g: { ...good.gravity, min: 'low' } }, /"min" must be a number/);
fails({ g: { ...good.gravity, min: 5000 } }, /below "max"/);
fails({ g: { ...good.gravity, step: 0 } }, /above 0/);
fails({ g: { ...good.gravity, step: 2000 } }, /too big/);
fails({ g: { ...good.gravity, step: 1 } }, /too small/);
fails({ g: { ...good.gravity, default: 9000 } }, /between/);
fails({ g: { ...good.gravity, value: '1800' } }, /"value"/);
fails({ g: { ...good.gravity, unit: 'metres per second' } }, /"unit"/);
fails({ g: { ...good.gravity, unit: '<i>' } }, /"unit"/);
// A bad entry is left out of the panel; the good ones stay.
assert.deepEqual(parseTuning(JSON.stringify({ ok: good.gravity, bad: { label: 'x' } })).tunables.map((t) => t.name), ['ok']);
// Labels in any language.
assert.deepEqual(parseTuning(JSON.stringify({ g: { ...good.gravity, label: 'Гравитация' } })).errors, []);

// Saving: clamped, a default removes `value`, unknown names and non-numbers refused, nothing written for no change.
{
  const r = applyValues(text, { gravity: 1849, lives: 3 });
  assert.deepEqual(r.errors, []);
  const saved = JSON.parse(r.text);
  assert.equal(saved.gravity.value, 1800);
  assert.equal(saved.lives.value, undefined, 'back to the default: no value');
  assert.deepEqual(r.changes.map((c) => [c.name, c.from, c.to]), [['gravity', 2600, 1800], ['lives', 5, 3]]);
  assert.equal(tuneLabel(r.changes), 'Tuned: Gravity 1800 (was 2600), Lives back to 3');
  assert.equal(applyValues(text, { gravity: 2600 }).text, null, 'no change');
  assert.match(applyValues(text, { speed: 1 }).errors[0], /not one of/);
  assert.match(applyValues(text, { gravity: '1' }).errors[0], /must be a number/);
  assert.match(applyValues(text, { gravity: Infinity }).errors[0], /must be a number/);
  assert.match(applyValues('{', { gravity: 1 }).errors[0], /not valid/);
  assert.equal(applyValues(text, { gravity: 99999 }).changes[0].to, 4000, 'clamped to max');
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, label: 'Some long label here', from: 1000, to: 2000, default: 1000 }));
  assert.ok(tuneLabel(many).length <= TUNE_LABEL_MAX);
}

// NOTES.md's block: added, replaced, removed; the rest untouched.
{
  const notes = '# Fox Run\n\nJump over logs.\n';
  const { tunables } = parseTuning(text);
  const once = updateNotes(notes, tunables);
  assert.match(once, /^# Fox Run\n\nJump over logs\.\n\n<!-- tuning -->\n## Tuned by the player/);
  assert.match(once, /Lives 5 \(default 3\)/);
  assert.equal(updateNotes(once, tunables), once, 'the same numbers: the same text');
  const back = updateNotes(once, tunables.map((t) => ({ ...t, value: t.default })));
  assert.equal(back, notes, 'every number at its default: the block goes');
  assert.match(updateNotes('', tunables), /^<!-- tuning -->/);
}

// The save in a real folder: written, committed; a symlinked tuning.json is refused.
{
  const dir = mkdtempSync(join(tmpdir(), 'tuning-test-'));
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8' });
  try {
    writeFileSync(join(dir, 'tuning.json'), text);
    writeFileSync(join(dir, 'NOTES.md'), '# Fox Run\n');
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'build');
    const r = applyInFolder(dir, { gravity: 3000 });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.changed, true);
    assert.equal(JSON.parse(readFileSync(join(dir, 'tuning.json'), 'utf8')).gravity.value, 3000);
    assert.match(readFileSync(join(dir, 'NOTES.md'), 'utf8'), /Gravity 3000 \(default 2600\)/);
    assert.equal(git('log', '-1', '--format=%s').stdout.trim(), 'Tuned: Gravity 3000 (was 2600)');
    assert.equal(r.commit, git('rev-parse', 'HEAD').stdout.trim());
    assert.equal(git('status', '--porcelain').stdout.trim(), '', 'nothing left uncommitted');
    assert.equal(applyInFolder(dir, { gravity: 3000 }).changed, false, 'the same number again: no commit');
    // The CLI prints its one line.
    const cli = spawnSync(process.execPath, [join(HERE, '..', 'tools', 'tuning.mjs'), 'apply', '--values', '{"jump":1.5}'], { windowsHide: true, cwd: dir, encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    const line = JSON.parse(cli.stdout.trim().replace(/^@@tune /, ''));
    assert.equal(line.label, 'Tuned: Jump power 1.5 (was 1)');
    const badCli = spawnSync(process.execPath, [join(HERE, '..', 'tools', 'tuning.mjs'), 'apply', '--values', '{"nope":1}'], { windowsHide: true, cwd: dir, encoding: 'utf8' });
    assert.equal(badCli.status, 1);
    // A symlink where tuning.json should be: refused (the agent controls the folder).
    rmSync(join(dir, 'tuning.json'));
    let linked = true;
    try {
      symlinkSync(join(dir, 'NOTES.md'), join(dir, 'tuning.json'));
    } catch {
      linked = false; // Windows without the symlink right: nothing to test here
    }
    if (linked) assert.throws(() => applyInFolder(dir, { gravity: 1 }), /not a plain file/);
    rmSync(join(dir, 'tuning.json'), { force: true });
    assert.equal(applyInFolder(dir, { gravity: 1 }).ok, false, 'no file: nothing to tune');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log('tuning: ok');
