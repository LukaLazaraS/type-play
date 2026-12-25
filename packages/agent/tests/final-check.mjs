// Checks when the build's own final check is run a second time, with no browser and no AI call: node tests/final-check.mjs
import assert from 'node:assert/strict';
import { engineCrashOnly, finalCheck } from '../tools/final-check.mjs';

const OK = { status: 0, stdout: 'CHECK: OK\ntests: core_test.tscn: 10 passed, 0 failed\n' };
const fail = (...errors) => ({
  status: 1,
  stdout: `CHECK: FAIL (${errors.length} error${errors.length > 1 ? 's' : ''})\n${errors.map((e) => `  ${e}\n`).join('')}tests: core_test.tscn: 10 passed, 0 failed\n`,
});
const CRASH = '[browser] RuntimeError: memory access out of bounds'; // the line of 2026-12-25 (a finished space shooter thrown away)
const SCRIPT = "[browser] SCRIPT ERROR: Invalid access to property 'x' on a base object of type 'Nil'.";

/** What the build gets when its checks end like this, one after another, and how many were run. */
async function after(checks, again = true) {
  const left = [...checks], log = [];
  const result = await finalCheck(async () => left.shift(), { again, log: (line) => log.push(line) });
  return { ok: result.status === 0, runs: checks.length - left.length, log };
}

let r = await after([fail(CRASH), OK]);
assert.deepEqual([r.ok, r.runs], [true, 2], 'a crash, then a pass: the game is kept');
assert.ok(r.log.length === 1 && /once more/.test(r.log[0]) && r.log[0].includes('memory access out of bounds'), 'the log says that the check was repeated, and why');
r = await after([fail(CRASH), fail(CRASH), OK]);
assert.deepEqual([r.ok, r.runs], [false, 2], 'a crash twice: failed, and no third check');
r = await after([fail(CRASH), fail(SCRIPT), OK]);
assert.deepEqual([r.ok, r.runs], [false, 2], 'the second result counts, whatever it is');
for (const [what, first] of [['a crash and another error', fail(CRASH, SCRIPT)], ['a script error', fail(SCRIPT)], ['a check that died without a word', { status: 1, stdout: '' }]]) {
  r = await after([first, OK]);
  assert.deepEqual([r.ok, r.runs, r.log.length], [false, 1, 0], `${what}: failed, not repeated`);
}
r = await after([OK, OK]);
assert.deepEqual([r.ok, r.runs], [true, 1], 'a pass: one check');
r = await after([fail(CRASH), OK], false);
assert.deepEqual([r.ok, r.runs], [false, 1], 'a session that failed anyway: not repeated');

// Which errors are the browser engine's own.
for (const e of ['memory access out of bounds', 'null function or function signature mismatch', 'null function', 'unreachable', 'unreachable executed', 'table index is out of bounds']) {
  assert.ok(engineCrashOnly(fail(`[browser] RuntimeError: ${e}`).stdout), e);
  assert.ok(engineCrashOnly(fail(`[browser] Uncaught RuntimeError: ${e}`).stdout), `Uncaught: ${e}`);
}
assert.ok(engineCrashOnly(fail(CRASH, '[browser] RuntimeError: null function').stdout), 'two engine crashes');
for (const e of ['[tests] memory access out of bounds', '[browser] ERROR: RuntimeError: unreachable', '[browser] the game froze: the page stopped responding while it played']) {
  assert.ok(!engineCrashOnly(fail(e).stdout), e);
}
assert.ok(!engineCrashOnly(`CHECK: FAIL (2 errors)\n  ${CRASH}\n`), 'an error the list does not show');
console.log('final check: ok');
