// The runner's isolation on a real runner (security review 11-30): root on Linux only, e.g. in WSL with a Linux Node 22:
//   wsl -u root -e <linux node> apps/server/test/runner-isolation.mjs
// Starts runner/runner.mjs with throwaway folders under /tmp (its own DATA_DIR, socket and homes; nothing of the server's)
// and a probe as the agent script, which only reads and lists, then fills its own home past a small disk limit:
//   - a job's user has no capabilities, at most 512 processes, no core files, and from the API only the run token,
//     the proxy address and AGENT_AUTH (a DATABASE_URL in the job's env is dropped);
//   - it can't list /data or the projects folder, enter another game's folder, read the API's folders (agent-logs,
//     attachments, logs) or the runner's environment;
//   - afterwards the folder is the API's (uid 1000, 0700), no process of the slot's user is left, the home is gone;
//   - a job past RUNNER_MAX_JOB_DISK_MB is stopped within seconds, not at its time limit;
//   - a job that leaves a folder tree deeper than a path may be long (4,096 bytes) in its home, its game folder or /tmp gives its
//     slot, its game's turn and the export turn back, and the tree is deleted (launch check 12-25);
//   - a job that names its own folder, and git push, are refused; a runner with DATABASE_URL in its env won't start;
//   - an `ios` job (2026-12-15) with a stand-in Godot and close check runs its steps as the slot's user on a copy of the
//     game at its commit and delivers the Xcode project to export/ios/<buildId>/ (links kept); bad flags are refused.
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${what}`);
  if (!cond) failures++;
};
if (process.platform !== 'linux' || process.getuid?.() !== 0) {
  console.error('runner-isolation: run as root on Linux (WSL: wsl -u root -e <linux node> apps/server/test/runner-isolation.mjs)');
  process.exit(1);
}

const RUNNER = join(dirname(fileURLToPath(import.meta.url)), '..', 'runner', 'runner.mjs');
const T = mkdtempSync('/tmp/tp-runner-');
chmodSync(T, 0o755);
const DATA = join(T, 'data');
const SOCK = join(T, 'run', 'runner.sock');
const PROBE = join(T, 'app', 'probe.mjs');
mkdirSync(join(DATA, 'projects', 'pb'), { recursive: true });
writeFileSync(join(DATA, 'projects', 'pb', 'secret.txt'), "another player's game\n");
mkdirSync(dirname(PROBE), { recursive: true });
// The probe: with the prompt "read" it reports what it can reach; with "disk" it writes 64 MB into its own home, then waits.
writeFileSync(PROBE, `
import { readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
const arg = (f) => process.argv[process.argv.indexOf(f) + 1];
const dir = arg('--dir'), data = dir.replace(/\\/projects\\/[^/]+$/, '');
if (readFileSync(arg('--prompt-file'), 'utf8') === 'selfkill') process.kill(process.pid, 'SIGKILL'); // as the OOM killer would
if (readFileSync(arg('--prompt-file'), 'utf8') === 'wait') await new Promise((r) => setTimeout(r, 60_000));
if (readFileSync(arg('--prompt-file'), 'utf8').startsWith('deep')) {
  // 40 folders with 200-letter names inside each other, by relative steps: 8,000 bytes deep, no path reaches the end.
  const { mkdirSync, mkdtempSync } = await import('node:fs');
  const where = readFileSync(arg('--prompt-file'), 'utf8');
  process.chdir(where === 'deep-home' ? process.env.HOME + '/tmp' : where === 'deep-tmp' ? mkdtempSync('/tmp/tp-nest-') : dir);
  for (let i = 0; i < 40; i++) { mkdirSync('d'.repeat(200)); process.chdir('d'.repeat(200)); }
  writeFileSync('leaf', 'x');
  process.exit(0);
}
if (readFileSync(arg('--prompt-file'), 'utf8') === 'slots') {
  // The browser slots (web.mjs): readable and lockable, never writable or removable by a job's user.
  const { execFileSync } = await import('node:child_process');
  const d = process.env.BROWSER_SLOT_DIR;
  const tryIt = (fn) => { try { fn(); return 'ALLOWED'; } catch (e) { return e.code ?? String(e.message); } };
  let lock = 'no';
  try { execFileSync('flock', ['-n', d + '/slot-0', 'true']); lock = 'ALLOWED'; } catch (e) { lock = String(e.status); }
  console.log(JSON.stringify({ slots: { files: readdirSync(d).sort(), lock, write: tryIt(() => appendFileSync(d + '/slot-0', 'x')), create: tryIt(() => writeFileSync(d + '/mine', '')), k: process.env.BROWSER_SLOTS, mem: process.env.BROWSER_MEM_MB } }));
  process.exit(0);
}
if (readFileSync(arg('--prompt-file'), 'utf8') === 'disk') {
  const mb = Buffer.alloc(1 << 20, 1);
  writeFileSync(process.env.HOME + '/tmp/fill', '');
  for (let i = 0; i < 64; i++) appendFileSync(process.env.HOME + '/tmp/fill', mb);
  console.log('wrote 64 MB');
  await new Promise((r) => setTimeout(r, 60_000));
  process.exit(0);
}
const tryIt = (fn) => { try { fn(); return 'ALLOWED'; } catch (e) { return e.code ?? String(e.message); } };
const status = readFileSync('/proc/self/status', 'utf8');
const limits = readFileSync('/proc/self/limits', 'utf8');
console.log(JSON.stringify({ probe: {
  uid: process.getuid(),
  capEff: /^CapEff:\\s+(\\S+)/m.exec(status)[1],
  envNames: Object.keys(process.env).sort(),
  nproc: /^Max processes\\s+(\\S+)/m.exec(limits)[1],
  core: /^Max core file size\\s+(\\S+)/m.exec(limits)[1],
  listData: tryIt(() => readdirSync(data)),
  listProjects: tryIt(() => readdirSync(data + '/projects')),
  listSibling: tryIt(() => readdirSync(data + '/projects/pb')),
  readSibling: tryIt(() => readFileSync(data + '/projects/pb/secret.txt')),
  agentLogs: tryIt(() => readdirSync(data + '/agent-logs')),
  attachments: tryIt(() => readdirSync(data + '/attachments')),
  logs: tryIt(() => readdirSync(data + '/logs')),
  runnerEnv: tryIt(() => readFileSync('/proc/' + process.ppid + '/environ')),
  ownFolder: tryIt(() => readdirSync(dir)),
} }));
`);
chmodSync(join(T, 'app'), 0o755);
chmodSync(PROBE, 0o644);
// For the ios job: a stand-in Godot (an export writes an Xcode project and a link beside the .ipa's name; anything else
// succeeds) and close check (the runner's EXIT_CHECK is tools/exit-check.mjs beside the agent script).
const GODOT_STUB = join(T, 'app', 'godot');
writeFileSync(GODOT_STUB, `#!/bin/sh
for a in "$@"; do last="$a"; done
# A game with a file "deep" leaves a tree too deep for any path in the job's home, as a game's @tool script could.
if [ -e deep ]; then
  "${process.execPath}" -e "process.chdir(process.env.HOME + '/tmp'); for (let i = 0; i < 40; i++) { fs.mkdirSync('d'.repeat(200)); process.chdir('d'.repeat(200)); }"; exit 1
fi
case " $* " in *" --export-release iOS "*)
  d=$(dirname "$last"); mkdir -p "$d/game.xcodeproj" "$d/game" && echo pbx > "$d/game.xcodeproj/project.pbxproj" && grep -q 'platform="iOS"' export_presets.cfg && ln -s game.xcodeproj "$d/link" ;;
esac
exit 0
`);
chmodSync(GODOT_STUB, 0o755);
mkdirSync(join(T, 'app', 'tools'), { recursive: true });
writeFileSync(join(T, 'app', 'tools', 'exit-check.mjs'), "console.log('[close] exit 0 (stand-in)');\n");
chmodSync(join(T, 'app', 'tools'), 0o755);
chmodSync(join(T, 'app', 'tools', 'exit-check.mjs'), 0o644);
const GAME_I = join(DATA, 'projects', 'pi');
mkdirSync(GAME_I, { recursive: true });
writeFileSync(join(GAME_I, 'project.godot'), '[application]\n\nconfig/name="Cat Jump"\n');
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', GAME_I, ...a], { encoding: 'utf8' }).trim();
git('init', '-q');
git('add', '-A');
git('commit', '-qm', 'v1');
const COMMIT_I = git('rev-parse', 'HEAD');

const baseEnv = {
  PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', DATA_DIR: DATA, RUNNER_SOCKET: SOCK, RUNNER_HOMES: join(T, 'homes'),
  AGENT_SCRIPT: PROBE, RUNNER_SLOTS: '2', RUNNER_MAX_JOB_DISK_MB: '16', RUNNER_DISK_CHECK_MS: '500', TYPEPLAY_SERVER: '1',
  BROWSER_SLOT_DIR: join(T, 'slots'), BROWSER_SLOTS: '3', GODOT_EXE: GODOT_STUB,
};
const exitOf = (child) => new Promise((r) => child.on('exit', (code) => r(code)));

/** POSTs a job; resolves to { status, lines } (the NDJSON lines, parsed), within `ms`. */
function job(body, ms = 60_000) {
  return new Promise((resolve) => {
    const req = request({ socketPath: SOCK, path: '/jobs', method: 'POST', headers: { 'content-type': 'application/json' }, timeout: ms }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, lines: text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } }) }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ status: 0, lines: [{ err: e.message }] }));
    req.end(JSON.stringify(body));
  });
}
const pidsOf = (uid) => readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
  try { return new RegExp(`^Uid:\\s+(\\d+\\s+)*${uid}\\b`, 'm').test(readFileSync(`/proc/${n}/status`, 'utf8')); } catch { return false; }
});

let runner;
try {
  console.log('a runner with a server secret in its environment');
  const bad = spawn(process.execPath, [RUNNER], { windowsHide: true, env: { ...baseEnv, DATABASE_URL: 'postgres://test-only' }, stdio: 'ignore' });
  ok((await exitOf(bad)) === 1, 'exits 1');

  runner = spawn(process.execPath, [RUNNER], { windowsHide: true, env: baseEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let runnerLog = '';
  runner.stdout.on('data', (d) => (runnerLog += d));
  runner.stderr.on('data', (d) => (runnerLog += d));
  for (let i = 0; i < 100 && !existsSync(SOCK); i++) await new Promise((r) => setTimeout(r, 100));
  ok(existsSync(SOCK), 'the runner starts (TYPEPLAY_SERVER=1: prlimit and find are there)');

  console.log('an agent job: what its user can reach');
  const read = await job({ kind: 'agent', project: 'pa', args: ['--prompt', 'read'], env: { ANTHROPIC_API_KEY: 'tp-run-test', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', DATABASE_URL: 'postgres://must-not-pass' } });
  const p = read.lines.map((l) => (l.o ? (() => { try { return JSON.parse(l.o).probe; } catch { return null; } })() : null)).find(Boolean);
  ok(!!p, 'the probe ran');
  if (p) {
    ok(p.uid === 10001 || p.uid === 10002, `as a slot user (uid ${p.uid})`);
    ok(/^0+$/.test(p.capEff), `no capabilities (CapEff ${p.capEff})`);
    const allowed = new Set(['AGENT_LOG_DIR', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ASSET_LIBRARY', 'BROWSER_ARGS', 'BROWSER_EXE', 'BROWSER_MEM_MB', 'BROWSER_SLOTS', 'BROWSER_SLOT_DIR', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
      'CLAUDE_CODE_TMPDIR', 'DISABLE_AUTOUPDATER', 'GODOT_EXE', 'GODOT_VERSION', 'HOME', 'LANG', 'LOGNAME', 'PATH', 'SHELL', 'TMPDIR', 'TYPEPLAY_BROWSER_LOCK', 'TYPEPLAY_SERVER', 'USER']);
    const extra = p.envNames.filter((k) => !allowed.has(k));
    ok(extra.length === 0, `its environment: only the job's own names${extra.length ? ` (also: ${extra.join(', ')})` : ''}`);
    ok(p.nproc === '512' && p.core === '0', `limits: ${p.nproc} processes, core files ${p.core}`);
    for (const k of ['listData', 'listProjects', 'listSibling', 'readSibling', 'agentLogs', 'attachments', 'logs', 'runnerEnv']) ok(p[k] === 'EACCES', `${k}: ${p[k]}`);
    ok(p.ownFolder === 'ALLOWED', 'its own game folder: allowed');
  }
  ok(read.lines.at(-1)?.x === 0, 'the job ends with exit 0');
  const st = statSync(join(DATA, 'projects', 'pa'));
  ok(st.uid === 1000 && (st.mode & 0o777) === 0o700, `afterwards the folder is the API's (uid ${st.uid}, mode ${(st.mode & 0o777).toString(8)})`);
  ok(pidsOf(10001).length === 0 && pidsOf(10002).length === 0, 'no process of a slot user is left');
  ok(readdirSync(join(T, 'homes')).length === 0, 'the homes are wiped');

  console.log('a job that fills its home past RUNNER_MAX_JOB_DISK_MB (16 MB here)');
  const t0 = Date.now();
  const disk = await job({ kind: 'agent', project: 'pd', args: ['--prompt', 'disk'] }, 40_000);
  const secs = (Date.now() - t0) / 1000;
  const said = JSON.stringify(disk.lines);
  ok(/MB of disk/.test(said), 'stopped for its disk use');
  ok(secs < 20, `within seconds (${secs.toFixed(1)} s; the probe would wait 60 s)`);
  ok(pidsOf(10001).length === 0 && pidsOf(10002).length === 0 && readdirSync(join(T, 'homes')).length === 0, 'nothing of it is left');

  console.log('browser slots and killed jobs (2026-12-04)');
  const slots = (await job({ kind: 'agent', project: 'pa', args: ['--prompt', 'slots'] })).lines.map((l) => (l.o ? (() => { try { return JSON.parse(l.o).slots; } catch { return null; } })() : null)).find(Boolean);
  ok(slots?.files?.join(',') === 'slot-0,slot-1,slot-2' && slots.k === '3' && slots.mem === '2560', `the runner made BROWSER_SLOTS (3) slot files and passes K and the browser cap (${JSON.stringify(slots)})`);
  ok(slots?.lock === 'ALLOWED' && slots.write === 'EACCES' && slots.create === 'EACCES', 'a job can lock a slot, never write one or add its own');
  const selfKilled = await job({ kind: 'agent', project: 'pa', args: ['--prompt', 'selfkill'] });
  const end = selfKilled.lines.at(-1);
  ok(end?.s === 'SIGKILL' && (end.k === 'killed' || end.k === 'oom'), `a job killed by a SIGKILL we didn't send says so (k: ${end?.k}): the API retries it once`);
  const stopped = await job({ kind: 'agent', project: 'pa', args: ['--prompt', 'wait'] }, 3000);
  await new Promise((r) => setTimeout(r, 1500));
  ok(stopped.status === 0 || !stopped.lines.some((l) => l.k), 'a job we stop (the request closed) carries no k');
  const timedOut = await job({ kind: 'agent', project: 'pa', args: ['--prompt', 'read'] });
  ok(!('k' in (timedOut.lines.at(-1) ?? {})), 'a job that ends by itself carries no k');

  console.log('an ios job (a stand-in Godot)');
  const iosFlags = ['--commit', COMMIT_I, '--bundle-id', 'app.typeplay.cat-jump-pi', '--version', '1.0', '--build-number', '1', '--app-name', 'Cat Jump',
    '--team-id', '', '--orientation', 'portrait', '--build-id', 'pi-i1'];
  const ios = await job({ kind: 'ios', project: 'pi', args: iosFlags });
  ok(ios.lines.at(-1)?.x === 0, `the job ends with exit 0${ios.lines.at(-1)?.x === 0 ? '' : `: ${JSON.stringify(ios.lines.slice(-4))}`}`);
  const target = join(GAME_I, 'export', 'ios', 'pi-i1');
  ok(readFileSync(join(target, 'game.xcodeproj', 'project.pbxproj'), 'utf8').trim() === 'pbx' && existsSync(join(target, 'game')), 'the Xcode project is in export/ios/<buildId>/');
  let link = false;
  try { link = (await import('node:fs')).lstatSync(join(target, 'link')).isSymbolicLink(); } catch { /* none */ }
  ok(link, 'links kept as links (cp -a)');
  ok(existsSync(join(GAME_I, 'export', '.gdignore')), 'export/ is gdignored');
  ok(!existsSync(join(GAME_I, 'export_presets.cfg')) && readFileSync(join(GAME_I, 'project.godot'), 'utf8') === '[application]\n\nconfig/name="Cat Jump"\n', "the server's preset went into the copy only: the agent's folder is unchanged");
  const sti = statSync(GAME_I);
  ok(sti.uid === 1000 && statSync(target).uid === 1000, `afterwards the folder and the project are the API's (uid ${sti.uid})`);
  ok(pidsOf(10001).length === 0 && pidsOf(10002).length === 0 && readdirSync(join(T, 'homes')).length === 0, 'nothing of it is left');
  const badIos = await job({ kind: 'ios', project: 'pi', args: iosFlags.map((a) => (a === 'pi-i1' ? '../x-i1' : a)) });
  ok(badIos.status === 400 || badIos.lines.at(-1)?.x !== 0, 'a build id with a path is refused');
  ok((await job({ kind: 'ios', project: 'pi', args: [...iosFlags, '--icon', '/etc/passwd'] })).lines.at(-1)?.x !== 0, 'an extra flag is refused');

  console.log('a job that leaves a tree too deep for any path');
  const health = () => new Promise((resolve) => request({ socketPath: SOCK, path: '/health' }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve(JSON.parse(t))); }).end());
  const allFree = async (what) => { const h = await health(); ok(h.free === 2 && h.waiting === 0 && h.retired === 0 && h.android === 0, `${what}: every slot is free again (${JSON.stringify(h)})`); };
  for (const where of ['deep-home', 'deep-tmp', 'deep-game']) {
    const deep = await job({ kind: 'agent', project: 'pdeep', args: ['--prompt', where] }, 15_000);
    ok(deep.lines.at(-1)?.x === 0, `${where}: the job ends with exit 0 (${JSON.stringify(deep.lines.at(-1))})`);
    await allFree(where);
  }
  ok(readdirSync(join(T, 'homes')).length === 0 && !readdirSync('/tmp').some((n) => n.startsWith('tp-nest-')), 'the trees in the home and in /tmp are deleted');
  ok((await job({ kind: 'agent', project: 'pdeep', args: ['--prompt', 'read'] }, 15_000)).lines.at(-1)?.x === 0, 'the same game builds again (its turn was given back), from a clean folder');
  await job({ kind: 'agent', project: 'pdeep', args: ['--prompt', 'deep-game'] }, 15_000);
  ok((await job({ kind: 'remove', project: 'pdeep', args: [] }, 15_000)).lines.at(-1)?.x === 0 && !existsSync(join(DATA, 'projects', 'pdeep')), 'a game with such a tree is removed whole');
  writeFileSync(join(GAME_I, 'deep'), '');
  execFileSync('chown', ['-R', '0:0', GAME_I]);
  git('add', 'deep');
  git('commit', '-qm', 'v2');
  const deepIos = iosFlags.map((a) => (a === COMMIT_I ? git('rev-parse', 'HEAD') : a === 'pi-i1' ? 'pi-i2' : a));
  await job({ kind: 'ios', project: 'pi', args: deepIos }, 15_000);
  await allFree('an export job');
  ok((await job({ kind: 'ios', project: 'pi', args: iosFlags }, 15_000)).lines.at(-1)?.x === 0, 'the next export goes (the one export turn was given back)');

  console.log('refused jobs');
  ok((await job({ kind: 'agent', project: 'pa', args: ['--dir', '/'] })).status === 400, 'an agent job that names its folder: 400');
  ok((await job({ kind: 'git', project: 'pa', args: ['push'] })).status === 400, 'git push: 400');
  if (failures) console.log(`runner log:\n${runnerLog.split('\n').slice(-15).join('\n')}`);
} finally {
  runner?.kill('SIGTERM');
  if (runner) await exitOf(runner);
  execFileSync('rm', ['-rf', T]); // not rmSync: a failed run may leave the too-deep tree
}
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
