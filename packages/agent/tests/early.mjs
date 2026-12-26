// The playable core of a first build, handed over while the later steps go on (run.mjs --early, tools/early.mjs): whole
// builds with a stand-in for the AI, the check and the clock (tests/stand-in.mjs): no AI call, no Godot, no browser.
//   node tests/early.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIN = 60_000;
const PITCH = 'Guide a small cat over falling boxes, collect every fish and get home before the evening rain begins.';
const tmp = mkdtempSync(join(tmpdir(), 'typeplay-early-'));
function build(name, { core = 10, polish = 'ok', pack = true, steps = '2', extra = [], early = true, icon = 0 }) {
  const dir = join(tmp, name), kept = join(tmp, `${name}-early`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(import.meta.dirname, 'stand-in.mjs')).href, join(import.meta.dirname, '..', 'run.mjs'),
    '--dir', dir, '--prompt', 'a cat game', '--model', 'haiku', '--genre', 'puzzle', '--steps', steps, '--deadline', String(Date.now() + 40 * MIN), ...(early ? ['--early', kept] : []), ...extra], {
    encoding: 'utf8', timeout: 60_000, windowsHide: true,
    env: { ...process.env, ANTHROPIC_API_KEY: '', TYPEPLAY_ICON: icon ? '1' : '0', AGENT_LOG_DIR: tmp, STAND_IN: JSON.stringify({ core, polish, pack, icon, pitch: PITCH, said: join(tmp, `${name}.json`) }) },
  });
  assert.equal(r.status, 0, `${name}: ${(r.stdout + r.stderr).slice(-600)}`);
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8', windowsHide: true }).stdout.trim();
  const events = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('@@event ')).map((l) => JSON.parse(l.slice(8)));
  return { events, core: events.filter((e) => e.type === 'core'), result: events.find((e) => e.type === 'result'), git, dir, read: (f) => readFileSync(join(kept, f), 'utf8'), kept, stamp: () => JSON.parse(readFileSync(join(dir, 'export', 'assets', 'captured.json'), 'utf8')).commit };
}
const EVENTS = ['--events'];
try {
  let b = build('polished', { extra: EVENTS });
  assert.equal(b.core.length, 1, 'the core is said once');
  const at = b.events.indexOf(b.core[0]);
  assert.ok(b.events.slice(at).some((e) => /Step 2 of 2/.test(e.text ?? '')), 'before the next step starts');
  assert.equal(b.core[0].commit, b.git('rev-parse', 'HEAD~1'), 'with its commit, which the finished game is built on');
  assert.deepEqual([b.core[0].costUsd, b.core[0].iconUsd, b.core[0].minutes], [0.1, 0, 10], 'what it cost until then, and how long it took');
  assert.equal(b.read('export/web/index.pck'), 'core', 'its pack stays the core while the next step exports its own');
  assert.equal(readFileSync(join(b.dir, 'export', 'web', 'index.pck'), 'utf8'), 'polish', 'the folder went on');
  assert.deepEqual([b.read('export/screenshot-start.png'), b.read('GENRE').trim(), b.read('PLATFORM').trim(), /config\/name=/.test(b.read('project.godot'))], ['core', 'puzzle', 'auto', true], 'with its picture, genre, screens and name');
  assert.deepEqual([b.git('log', '-1', '--format=%s'), b.git('show', 'HEAD:PITCH')], ['new (polish): a cat game', PITCH], "the public line joins the finished build's commit, as before");
  assert.equal(b.stamp(), b.git('rev-parse', 'HEAD'), 'and the capture is stamped with it');
  assert.equal(b.result.coreOnly, false, 'and the end is a better game than the core');

  b = build('polish-fails', { polish: 'fails', extra: EVENTS });
  assert.deepEqual([b.result.ok, b.result.chargeUsd, b.core.length, b.result.coreOnly], [true, 0.1, 1, true], 'a failed polish: the core is the game, and all that is charged');
  assert.equal(b.git('rev-parse', 'HEAD~1'), b.core[0].commit, "the core's commit stays as the server has it: the public line gets one after it");
  assert.deepEqual([b.git('show', 'HEAD:PITCH'), b.git('diff', '--name-only', 'HEAD~1', 'HEAD'), b.stamp()], [PITCH, 'PITCH', b.git('rev-parse', 'HEAD')], 'with the line alone, and the capture stamped with it');

  b = build('icon', { polish: 'fails', icon: 0.02, extra: EVENTS });
  assert.deepEqual([b.core[0].costUsd, b.core[0].iconUsd, b.result.iconCostUsd, b.result.chargeUsd], [0.1, 0.04, 0.04, 0.1], "the icon's calls that ended before the core was handed over are said apart from its own cost");

  b = build('no-server', { polish: 'fails', early: false, extra: EVENTS });
  assert.deepEqual([b.core.length, 'coreOnly' in b.result, b.git('log', '-1', '--format=%s'), b.git('show', 'HEAD:PITCH')], [0, false, 'new (core): a cat game', PITCH], 'nobody waiting for it: no core said, one commit, as before');
  b = build('no-time', { core: 33, extra: EVENTS });
  assert.deepEqual([b.core.length, existsSync(b.kept), b.result.ok], [0, false, true], 'no later step will start: the end is the core, said once');
  b = build('no-pack', { pack: false, extra: EVENTS });
  assert.deepEqual([b.core.length, b.result.ok], [0, true], 'nothing to play in the folder: no core said, the build goes on');
  b = build('one-step', { steps: '1', extra: EVENTS });
  assert.equal(b.core.length, 0, 'a build in one step has no core');
} finally {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('early core: ok');
