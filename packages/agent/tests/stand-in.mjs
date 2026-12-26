// For tests/time-left.mjs and tests/early.mjs (node --import): run.mjs as it is, with a stand-in for the Agent SDK, the
// check and the capture, and a clock a test can move. STAND_IN: { core: minutes the core takes, polish: 'ok' | 'fails' |
// 'hang' | 'check hangs', said: a file for the ids of the processes it started, pack: the check exports a pack and a picture
// (the step's name in them) and the capture stamps its commit, pitch: the public line's answer, icon: what each of the icon's
// calls costs (they draw nothing, so it makes two and gives up) }.
import childProcess from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const { core, polish, said, pack, pitch, icon } = JSON.parse(process.env.STAND_IN);
const realNow = Date.now, spawn = childProcess.spawn;
let ahead = 0, step = '';
Date.now = () => realNow() + ahead;
const pass = (minutes) => { ahead += minutes * 60_000; };
const HANG = 'setInterval(() => {}, 1000)';

childProcess.spawn = (command, args = [], options = {}) => {
  const tool = /(check|capture)\.mjs$/.exec(String(args[0]))?.[1];
  if (!tool) return spawn(command, args, options);
  const hangs = tool === 'check' && step === 'polish' && polish === 'check hangs';
  if (pack && tool === 'check') {
    mkdirSync(join(options.cwd, 'export', 'web'), { recursive: true });
    for (const f of ['web/index.pck', 'screenshot-start.png']) writeFileSync(join(options.cwd, 'export', f), step);
  } else if (pack) {
    mkdirSync(join(options.cwd, 'export', 'assets'), { recursive: true });
    const commit = childProcess.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: options.cwd, encoding: 'utf8', windowsHide: true }).stdout.trim();
    writeFileSync(join(options.cwd, 'export', 'assets', 'captured.json'), JSON.stringify({ commit }));
  }
  if (tool === 'check' && step === 'polish' && polish === 'fails') return spawn(process.execPath, ['-e', "console.log('CHECK: FAIL (1 error)'); process.exit(1)"], options);
  const child = spawn(process.execPath, ['-e', hangs ? HANG : `console.log(${JSON.stringify(tool === 'check' ? 'CHECK: OK' : 'CAPTURE: none')})`], options);
  if (hangs) { writeFileSync(said, JSON.stringify({ check: child.pid })); pass(30); }
  return child;
};
syncBuiltinESMExports();

const success = (result, cost) => ({ type: 'result', subtype: 'success', result, total_cost_usd: cost, num_turns: 1, modelUsage: {} });
globalThis.standInQuery = async function* ({ options }) {
  if (options.permissionMode !== 'bypassPermissions') { yield success((pitch && /public sentence/.test(options.systemPrompt) && pitch) || '[]', 0); return; } // the small calls around a build
  if (/app icon/.test(options.systemPrompt)) { yield success('', icon); return; }
  step = step ? 'polish' : 'core';
  writeFileSync(join(options.cwd, `${step}.gd`), 'extends Node\n');
  if (pitch) writeFileSync(join(options.cwd, 'NOTES.md'), 'A cat jumps over boxes.\n');
  if (step === 'polish' && polish === 'hang') {
    // Claude Code with a command of its own running; the time then runs out
    const grandchild = `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(HANG)}]); require('fs').writeFileSync(${JSON.stringify(said)}, JSON.stringify({ pid: process.pid, child: c.pid })); console.log('up'); ${HANG}`;
    const start = options.spawnClaudeCodeProcess ?? ((o) => spawn(o.command, o.args, { stdio: 'pipe' }));
    const claude = start({ command: process.execPath, args: ['-e', grandchild], cwd: options.cwd, env: process.env });
    await new Promise((up) => claude.stdout.once('data', up));
    pass(30);
    const code = await new Promise((exit) => claude.once('exit', (c, signal) => exit(signal ?? c)));
    throw new Error(`Claude Code process terminated by signal ${code}`);
  }
  pass(step === 'core' ? core : 3);
  yield success(`The ${step} is done.`, 0.1);
};
registerHooks({
  resolve: (name, context, next) => (name === '@anthropic-ai/claude-agent-sdk'
    ? { url: 'data:text/javascript,export const query = globalThis.standInQuery;', shortCircuit: true } : next(name, context)),
});
