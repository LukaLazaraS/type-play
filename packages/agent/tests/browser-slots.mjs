// Browser slots across runs and the per-browser memory cap (tools/web.mjs, 2026-12-04; docs/research/build-capacity-
// 2026-11-07.md sections 2 and 5). Linux only (util-linux flock), e.g. this PC's WSL after scripts/capacity/setup-wsl.sh:
//   wsl -d Ubuntu -- bash -lc 'cd /mnt/c/.../type-play && ~/tp-android/node/bin/node packages/agent/tests/browser-slots.mjs'
// Separate processes, as separate runs are: K = 2 slots; a third browser waits for one; a holder killed with SIGKILL
// (its check, or its browser, as the kernel's OOM killer would) frees its slot; a browser past BROWSER_MEM_MB is stopped
// and says so (memoryKill) instead of reading as a frozen game.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ME = fileURLToPath(import.meta.url);
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? def : process.argv[i + 1]; };

if (arg('hold')) {
  // A holder: one hidden browser, held `hold` ms (a page that eats memory with --eat), then closed.
  const { openPage, sleep } = await import('../tools/web.mjs');
  const t0 = Date.now();
  const eat = arg('eat') ? 'data:text/html,<script>const a=[];setInterval(()=>{for(let i=0;i<16;i++)a.push(new Float64Array(1<<17).fill(Math.random()))},50)</script>' : 'about:blank';
  const page = await openPage(eat);
  // The browser's main process: the watchdog's child (the watchdog is this process's child).
  const stat = (pid) => { try { const s = readFileSync(`/proc/${pid}/stat`, 'utf8'); return s.slice(s.lastIndexOf(')') + 2).split(' '); } catch { return null; } };
  const kids = (ppid) => readdirSync('/proc').filter((n) => /^\d+$/.test(n) && stat(n)?.[1] === String(ppid));
  const browser = kids(process.pid).flatMap((w) => kids(w)).find((p) => !readFileSync(`/proc/${p}/cmdline`, 'latin1').includes('--type='));
  console.log(JSON.stringify({ tag: arg('tag'), got: Date.now(), waitedMs: page.slotWaitMs, startedMs: Date.now() - t0, browser: Number(browser) }));
  const until = Date.now() + Number(arg('hold'));
  while (Date.now() < until && !page.memoryKill) await sleep(200);
  console.log(JSON.stringify({ tag: arg('tag'), closed: Date.now(), memoryKill: page.memoryKill }));
  await page.close();
  process.exit(0);
}

if (process.platform === 'win32') { console.log('browser-slots: Linux only (flock); skipped on Windows'); process.exit(0); }
let failures = 0;
const ok = (cond, what) => { console.log(`${cond ? '  ok  ' : '  FAIL'} ${what}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slots = mkdtempSync(join(tmpdir(), 'tp-slots-'));
for (let i = 0; i < 2; i++) writeFileSync(join(slots, `slot-${i}`), '');
const M = join(homedir(), 'tp-measure');
const env = {
  ...process.env, BROWSER_SLOT_DIR: slots, BROWSER_SLOTS: '2', TYPEPLAY_BROWSER_LOCK: '0', TYPEPLAY_SERVER: '1',
  BROWSER_EXE: process.env.BROWSER_EXE || join(M, 'dl', 'cft', 'chrome-linux64', 'chrome'),
  BROWSER_ARGS: process.env.BROWSER_ARGS ?? '--no-sandbox --disable-dev-shm-usage',
  LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH || join(M, 'libs', 'usr', 'lib', 'x86_64-linux-gnu'),
};
/** A holder process: its JSON lines arrive in `said`. */
function holder(tag, hold, extra = {}, more = []) {
  const child = spawn(process.execPath, [ME, '--hold', String(hold), '--tag', tag, ...more], { env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  const said = [];
  let err = '';
  child.stdout.on('data', (d) => { for (const l of String(d).split('\n').filter(Boolean)) { try { said.push(JSON.parse(l)); } catch {} } });
  child.stderr.on('data', (d) => { err += d; });
  const done = new Promise((r) => child.on('close', (code, signal) => r({ code, signal, err })));
  const until = async (fn, ms = 60_000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) { const x = said.find(fn); if (x) return x; } return null; };
  return { child, said, done, until };
}

try {
  console.log('K = 2 slots, three browsers from three processes at once: the third waits for a slot');
  const t0 = Date.now();
  const [a, b, c] = ['a', 'b', 'c'].map((t) => holder(t, 6000));
  const got = await Promise.all([a, b, c].map((h) => h.until((x) => x.got)));
  const closed = await Promise.all([a, b, c].map((h) => h.until((x) => x.closed)));
  ok(got.every(Boolean), `all three got a browser (start ${got.map((g) => `${g?.startedMs} ms`).join(', ')})`);
  const order = got.map((g, i) => ({ ...g, closed: closed[i]?.closed })).sort((x, y) => x.got - y.got);
  ok(order[0].waitedMs < 3000 && order[1].waitedMs < 3000, `two at once without waiting (${order[0].waitedMs} and ${order[1].waitedMs} ms)`);
  ok(order[2].waitedMs > 3000 && order[2].got >= Math.min(order[0].closed, order[1].closed) - 50, `the third waited ${order[2].waitedMs} ms, until one closed (never 3 at once)`);
  ok(order[2].startedMs - order[2].waitedMs < 15_000, `its start counted from the slot: ${order[2].startedMs - order[2].waitedMs} ms after it got one`);
  await Promise.all([a, b, c].map((h) => h.done));
  console.log(`  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

  console.log('a dead holder frees its slot: its check killed (SIGKILL), then a browser killed (SIGKILL, as the OOM killer would)');
  const d = holder('d', 60_000), e = holder('e', 60_000);
  const [dGot, eGot] = await Promise.all([d.until((x) => x.got), e.until((x) => x.got)]);
  const f = holder('f', 1000), g = holder('g', 1000);
  await sleep(2500);
  ok(!f.said.length && !g.said.length && dGot && eGot, 'two slots held: two more browsers wait');
  d.child.kill('SIGKILL'); // the check process dies without its exit handlers: its watchdog takes the browser down
  const tKill = Date.now();
  const fg = await Promise.race([f.until((x) => x.got, 15_000), g.until((x) => x.got, 15_000)]);
  ok(!!fg && fg.got - tKill < 4000, `a waiting browser got the slot ${fg ? fg.got - tKill : '?'} ms after its holder's check was killed`);
  process.kill(eGot.browser, 'SIGKILL'); // the browser itself, killed by "the kernel"
  const tKill2 = Date.now();
  const other = fg?.tag === 'f' ? g : f;
  const og = await other.until((x) => x.got, 15_000);
  ok(!!og && og.got - tKill2 < 4000, `and the other got one ${og ? og.got - tKill2 : '?'} ms after a holder's browser was killed`);
  await Promise.all([f.done, g.done, e.done, d.done]);

  console.log('the memory cap: a page that grows past BROWSER_MEM_MB (600 here) is stopped and says why');
  const m = holder('m', 40_000, { BROWSER_MEM_MB: '600' }, ['--eat', '1']);
  const mEnd = await m.until((x) => x.closed, 60_000);
  ok(mEnd?.memoryKill?.mb > 600 && mEnd.memoryKill.capMb === 600, `stopped at ${mEnd?.memoryKill?.mb} MB of a 600 MB cap (memoryKill), not left to run or to read as "froze"`);
  await m.done;
} finally {
  rmSync(slots, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
