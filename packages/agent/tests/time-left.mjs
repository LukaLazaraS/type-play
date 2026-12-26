// A build whose time runs out after its core is finished still gives the player that game (tools/time-left.mjs, run.mjs
// --deadline): the time decisions, then whole builds with a stand-in for the AI, the check and the clock
// (tests/stand-in.mjs): no AI call, no Godot, no browser.
//   node tests/time-left.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLOSING_MS, STEP_MS, canStart, fitsAgain, mustEnd } from '../tools/time-left.mjs';
import { finalCheck } from '../tools/final-check.mjs';

const MIN = 60_000, now = 1_000_000, inMin = (m) => now + m * MIN;
assert.ok(CLOSING_MS >= 200_000 && STEP_MS >= 2 * MIN, 'the margins cover the capture (200 s at most) and the shortest step');
for (const [left, start, end] of [[40, true, false], [CLOSING_MS / MIN + STEP_MS / MIN, true, false], [CLOSING_MS / MIN + STEP_MS / MIN - 0.1, false, false], [CLOSING_MS / MIN + 0.1, false, false], [CLOSING_MS / MIN, false, true], [-1, false, true]]) {
  assert.equal(canStart(inMin(left), now), start, `${left} min left: ${start ? 'the step starts' : 'no new step'}`);
  assert.equal(mustEnd(inMin(left), now), end, `${left} min left: ${end ? 'the step ends' : 'it goes on'}`);
}
assert.ok(canStart(undefined, now) && !mustEnd(undefined, now) && fitsAgain(undefined, 60 * MIN, now), 'no time given: as before');
assert.equal(fitsAgain(inMin(CLOSING_MS / MIN + 2), 2 * MIN, now), true, 'a second check that fits');
assert.equal(fitsAgain(inMin(CLOSING_MS / MIN + 2), 3 * MIN, now), false, 'a second check that would not end in time');
let runs = 0;
const CRASH = { status: 1, stdout: 'CHECK: FAIL (1 error)\n  [browser] RuntimeError: unreachable\n' };
await finalCheck(async () => (runs++, CRASH), { fits: () => false, log: () => {} });
assert.equal(runs, 1, 'a crash with no time for a second check: not repeated');

// Whole builds: 40 minutes, a core that takes `core` of them, then a polish step that behaves as told.
const tmp = mkdtempSync(join(tmpdir(), 'typeplay-time-left-'));
function build(name, { core, polish, deadline = true }) {
  const dir = join(tmp, name), said = join(tmp, `${name}.json`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(import.meta.dirname, 'stand-in.mjs')).href, join(import.meta.dirname, '..', 'run.mjs'),
    '--dir', dir, '--prompt', 'a cat game', '--model', 'haiku', '--genre', 'puzzle', '--steps', '2', '--events', ...(deadline ? ['--deadline', String(Date.now() + 40 * MIN)] : [])], {
    encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, ANTHROPIC_API_KEY: '', TYPEPLAY_ICON: '0', AGENT_LOG_DIR: tmp, STAND_IN: JSON.stringify({ core, polish, said }) },
  });
  const line = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('@@event {"type":"result"')).at(-1);
  assert.ok(line, `${name}: a result (${r.status ?? r.signal}): ${(r.stdout + r.stderr).slice(-600)}`);
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8', windowsHide: true }).stdout.trim();
  return { result: JSON.parse(line.slice(8)), out: r.stdout, dir, head: git('log', '-1', '--format=%s'), dirty: git('status', '--porcelain'), said: existsSync(said) ? JSON.parse(readFileSync(said, 'utf8')) : {} };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const delivered = (b, what) => {
  assert.equal(b.result.ok, true, `${what}: the build succeeds`);
  assert.equal(b.head, 'new (core): a cat game', `${what}: the core is the game`);
  assert.equal(b.dirty, '', `${what}: nothing of the polish step is left in the folder`);
  assert.ok(existsSync(join(b.dir, 'core.gd')) && !existsSync(join(b.dir, 'polish.gd')), `${what}: the core's files only`);
  assert.equal(b.result.chargeUsd, 0.1, `${what}: only the core is charged`);
};
try {
  let b = build('never-ends', { core: 20, polish: 'hang' });
  delivered(b, 'a polish step that never ends');
  assert.ok(b.said.pid && !alive(b.said.pid) && !alive(b.said.child), 'its Claude Code and what that started are ended');
  b = build('check-hangs', { core: 20, polish: 'check hangs' });
  delivered(b, "a polish step whose check doesn't end");
  assert.ok(b.said.check && !alive(b.said.check), 'the check is ended');
  b = build('no-time', { core: 33, polish: 'ok' });
  delivered(b, 'a core with too little time left');
  assert.ok(!/step 2\/2/.test(b.out), 'the polish step is not started');
  b = build('in-time', { core: 20, polish: 'ok' });
  assert.deepEqual([b.result.ok, b.head, b.result.chargeUsd], [true, 'new (polish): a cat game', 0.2], 'time enough: polished, as before');
  b = build('no-flag', { core: 90, polish: 'ok', deadline: false });
  assert.equal(b.head, 'new (polish): a cat game', 'no time given: as before');
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('time left: ok');
