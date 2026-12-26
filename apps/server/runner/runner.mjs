// The runner (live server only): everything that executes inside a game folder happens here, in its
// own container with no secrets and no internet (deploy/api/compose.yaml). The API asks for jobs
// over a Unix socket only it can open (apps/server/src/runs/runner-client.ts):
//   agent   node packages/agent/run.mjs --dir <game> … (the game agent: Claude Code, Godot, browser)
//   export  Godot import + web export (Godot runs a game's @tool scripts while importing)
//   android Godot Android export of one commit, unsigned, in a scratch copy of the game (one at a
//           time; android-prepare.mjs; docs/android-export-design.md §3). No key ever comes here.
//   git     git in the game folder (its config and hooks are the agent's to write)
//   tune    the Tune panel's save: packages/agent/tools/tuning.mjs apply --values <json> in the game folder (writes
//           tuning.json and NOTES.md, commits "Tuned: …"; its git is the agent's .git, so as the job's user). The API
//           runs an `export` job after it.
//   windows Godot Windows export of one commit (2026-12-15, the Steam guide): a scratch copy as for Android,
//           windows-prepare.mjs (our preset, the desktop helper), the close check, the export, windows-pack.mjs (the zip:
//           the .exe and README.txt) into the game's gdignored export/windows/, which the API reads and removes. Shares
//           the Android jobs' turn.
//   store   the Google Play wizard's store pictures (2026-11-22): one commit's committed files exported for the web in a
//           scratch copy, captured headless by packages/agent/tools/store-shots.mjs (feature graphic + screenshots), copied
//           into the game's gdignored export/store/<setId>/, which the API reads and removes. Shares the Android jobs' turn.
//   remove  delete the game folder
// A first build's playable core is handed to the API while the job goes on (takeEarly, 2026-12-26).
// An agent job may name the pictures the player's message carries (by attachment id): they are copied from the API's
// own folder into the job's home, like the prompt file (2026-11-04).
// Each job runs as a throwaway user (slot N = uid 10000+N) that owns only that game's folder and an
// empty home while the job lasts. Afterwards every process of that user is killed, its files in
// /tmp are removed, the folder goes back to the API's user (uid 1000) and the home is wiped.
// Runs as root (to switch users, with only the capabilities that needs); refuses to start if a
// server secret is in its environment.
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync, chmodSync, chownSync, closeSync, constants, existsSync, fstatSync, lchownSync, lstatSync, mkdirSync,
  openSync, readFileSync, readSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

const env = process.env;
const DATA = env.DATA_DIR || '/data';
const PROJECTS = join(DATA, 'projects');
const AGENT_LOGS = join(DATA, 'agent-logs');
/** The pictures players attach (apps/server/src/attachments/store.ts): the API's, mode 0700; only this root process reads
 * them, to copy a job's own into its home. */
const ATTACHMENTS = join(DATA, 'attachments');
/** The playable core of a first build, one folder per game (takeEarly): the API's, mode 0700; it publishes from here and
 * removes it at the run's end. */
const EARLY = join(DATA, 'early');
const SOCKET = env.RUNNER_SOCKET || '/run/typeplay/runner.sock';
const SLOTS = Number(env.RUNNER_SLOTS || 6);
const UID_BASE = Number(env.RUNNER_UID_BASE || 10001);
const OWNER = { uid: Number(env.API_UID || 1000), gid: Number(env.API_GID || 1000) };
const HOMES = env.RUNNER_HOMES || '/home/runs';
const AGENT = env.AGENT_SCRIPT || '/app/packages/agent/run.mjs';
const GODOT = env.GODOT_EXE || '/opt/godot/godot';
const TEMPLATES = env.GODOT_TEMPLATES || '/opt/godot/export_templates';
const TMP_DIRS = ['/tmp', '/var/tmp', '/dev/shm', '/run/lock'];
const LIMIT_MS = { agent: (Number(env.RUN_TIMEOUT_MIN || 40) + 5) * 60_000, export: 8 * 60_000, android: 15 * 60_000, windows: 10 * 60_000, ios: 6 * 60_000, git: 2 * 60_000, remove: 2 * 60_000, tune: 2 * 60_000, store: 7 * 60_000 };
/** Android jobs at once (a Gradle JVM each; the API counts one as two run slots): MAX_ANDROID_JOBS. */
const MAX_ANDROID = Number(env.MAX_ANDROID_JOBS || 1);
/** The Android toolchain the job sees (deploy/api/Dockerfile); the API passes nothing of it. */
const ANDROID = {
  javaHome: env.JAVA_HOME || '/opt/android/jdk',
  androidHome: env.ANDROID_HOME || '/opt/android/sdk',
  gradleSeed: env.GRADLE_SEED || '/opt/android/gradle-home',
  icons: env.ANDROID_ICONS || '/opt/typeplay/android/icons',
};
const PREPARE = join(dirname(fileURLToPath(import.meta.url)), 'android-prepare.mjs');
const WINDOWS_PREPARE = join(dirname(fileURLToPath(import.meta.url)), 'windows-prepare.mjs');
const WINDOWS_PACK = join(dirname(fileURLToPath(import.meta.url)), 'windows-pack.mjs');
const IOS_PREPARE = join(dirname(fileURLToPath(import.meta.url)), 'ios-prepare.mjs');
/** The close check every store build passes first (packages/agent/tools/exit-check.mjs). */
const EXIT_CHECK = join(dirname(AGENT), 'tools', 'exit-check.mjs');
/** The Tune panel's save (a `tune` job): the one place tuning.json's rules live. */
const TUNING = join(dirname(AGENT), 'tools', 'tuning.mjs');
/** The store pictures' capture (a `store` job): the game's web export in the hidden browser, at Play's sizes. */
const STORE_SHOTS = join(dirname(AGENT), 'tools', 'store-shots.mjs');
const GENRES = ['runner', 'platformer', 'puzzle', 'racer', 'shooter', 'towerdefence', 'arcade', 'adventure'];
/** A tune job's numbers, as tools/tuning.mjs takes them: at most 12, each name lower_case (a letter first, ≤ 32). */
const TUNE_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const TUNE_MAX = 12;
const TUNE_MAX_JSON = 2048;
/** A job body may carry at most one small file (the Android icon), written into the job's home. */
const MAX_BODY = 2 << 20;
const MAX_FILE = 1 << 20;
/** An agent job's pictures: at most 10 (a message's), each file at most 16 MB (a clean picture is at most 2048 px). */
const MAX_IMAGES = 10;
const MAX_IMAGE_FILE = 16 << 20;
const IMAGE_EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
/** What run.mjs --early keeps of the core (packages/agent/tools/early.mjs) and how big each may be, as the API reads them. */
const EARLY_FILES = {
  'export/web/index.pck': 64 << 20, 'export/screenshot-start.png': 8 << 20, 'export/screenshot-card.png': 8 << 20,
  'export/screenshot-play.png': 8 << 20, 'project.godot': 1 << 20, PLATFORM: 64, GENRE: 64,
};
const CORE_LINE = '@@event {"type":"core"';
const GIT_COMMANDS = new Set(['rev-parse', 'reset', 'clean', 'read-tree', 'commit', 'add', 'init', 'status', 'log']);
const PASS_ENV = new Set(['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'AGENT_AUTH']);
/** Processes one job's user may have at once (prlimit --nproc): a fork bomb from an agent's shell
 * can't take the runner-wide pids_limit (compose.yaml) from the other jobs. */
const MAX_PROCS = Number(env.RUNNER_MAX_PROCS || 512);
// Browser slots (2026-12-04, docs/research/build-capacity-2026-11-07.md sections 2 and 5): at most BROWSER_SLOTS hidden
// browsers at once across all jobs (1 on the CPX32, measured 12-04; deploy/api/compose.yaml), so three runs in their checks at once neither fill the
// container's memory nor starve each other's CPU into false "the game froze" verdicts. The runner makes the K slot files
// (root's, readable by every job user); a job's browser takes a flock on one and holds it, so the kernel frees the slot
// when the browser dies, however it dies (packages/agent/tools/web.mjs). BROWSER_MEM_MB: each browser's memory cap, its
// kill reported as such ("the game needed more than 2.5 GB in the browser").
const BROWSER_SLOTS = Math.max(1, Math.floor(Number(env.BROWSER_SLOTS || 1)));
const BROWSER_SLOT_DIR = env.BROWSER_SLOT_DIR || '/run/typeplay-browser-slots';
const BROWSER_MEM_MB = String(Math.max(0, Number(env.BROWSER_MEM_MB ?? 2560)));
// The container's memory events (cgroup v2): `oom_kill` counts the kernel's OOM kills inside it. A job whose process died
// by a SIGKILL we didn't send while it rose was killed for memory: the API retries it once (runs.service `retry`).
const MEMORY_EVENTS = env.RUNNER_MEMORY_EVENTS || '/sys/fs/cgroup/memory.events';
const oomKills = () => { try { return Number(/^oom_kill (\d+)$/m.exec(readFileSync(MEMORY_EVENTS, 'utf8'))?.[1] ?? 0); } catch { return 0; } };
const PRLIMIT = existsSync('/usr/bin/prlimit') ? '/usr/bin/prlimit' : null;
const FIND = existsSync('/usr/bin/find') ? '/usr/bin/find' : null;
/** A game folder bigger than this after an agent job fails the job (the API resets the folder). */
const MAX_PROJECT_BYTES = Number(env.RUNNER_MAX_PROJECT_MB || 512) * (1 << 20);
/** What one job may have on disk while it runs (its game folder, its home, its files in the shared temp folders),
 * counted every DISK_CHECK_MS; past it the job is stopped. Not a quota (the disk has none per user): it bounds how much one
 * job fills before it is stopped, where before it could fill the disk until its time limit. An Android job's home needs
 * ~2 GB (the seed copy and the Gradle build, README "Android export"). Every file counts at least 4 KB, so a million empty
 * files (the disk's inodes) count too. */
const MAX_JOB_DISK_BYTES = Number(env.RUNNER_MAX_JOB_DISK_MB || 4096) * (1 << 20);
const DISK_CHECK_MS = Number(env.RUNNER_DISK_CHECK_MS || 10_000);
/** A job's output: one line is at most this long, and past MAX_OUTPUT bytes the rest is dropped. */
const MAX_LINE = 64 << 10;
const MAX_OUTPUT = 50 << 20;
const SECRET = /^(DATABASE_URL|DIRECT_URL|SUPABASE_\w+|R2_\w+|CLOUDFLARE_\w+|HETZNER_\w+|GOOGLE_\w+|ANTHROPIC_\w+|CLAUDE_CODE_OAUTH_\w+|ANDROID_KEY_\w+|IOS_KEY_\w+|GODOT_ANDROID_KEYSTORE_\w+|SIGNER_\w+|PADDLE_\w+|VAPID_\w+|TELEGRAM_\w+|HEALTHCHECKS_\w+)$/;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const die = (msg) => { console.error(`runner: ${msg}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- start-up checks -----------------------------------------------------------------------------

if (process.getuid?.() !== 0) die('must run as root: it switches every job to a throwaway user');
const leaked = Object.keys(env).filter((k) => SECRET.test(k));
if (leaked.length) die(`refusing to start: ${leaked.join(', ')} must not be in the runner's environment`);
// On the server a job never runs without its process limit or its disk count (both from Debian's required packages).
if (env.TYPEPLAY_SERVER && !PRLIMIT) die('prlimit (util-linux) is missing: jobs would run without their process limit');
if (env.TYPEPLAY_SERVER && !FIND) die('find (findutils) is missing: jobs would run without their disk count');

// /data and /data/projects: the API's, traversable (not listable) by the slot users, who reach only
// the folder they own during their job.
for (const d of [DATA, PROJECTS]) {
  mkdirSync(d, { recursive: true });
  chownSync(d, OWNER.uid, OWNER.gid);
  chmodSync(d, 0o711);
}
// The API's own folders under /data (run records; the run logs, which carry players' prompts; the pictures players
// attach; the playable cores): the API's, and nobody else's: slot users traverse /data but can't enter these.
for (const d of [AGENT_LOGS, join(DATA, 'logs'), ATTACHMENTS, EARLY]) {
  mkdirSync(d, { recursive: true });
  chownSync(d, OWNER.uid, OWNER.gid);
  chmodSync(d, 0o700);
}
mkdirSync(HOMES, { recursive: true });
chmodSync(HOMES, 0o711);
// The browser slots: root's folder and files, readable (a flock needs no more) and never writable by a job's user.
mkdirSync(BROWSER_SLOT_DIR, { recursive: true });
chownSync(BROWSER_SLOT_DIR, 0, 0);
chmodSync(BROWSER_SLOT_DIR, 0o755);
for (let i = 0; i < BROWSER_SLOTS; i++) {
  const f = join(BROWSER_SLOT_DIR, `slot-${i}`);
  if (!existsSync(f)) writeFileSync(f, '');
  chownSync(f, 0, 0);
  chmodSync(f, 0o644);
}

// --- users, files, processes ---------------------------------------------------------------------

const uidOf = (slot) => UID_BASE + slot - 1;

/** lchown a whole tree without following symlinks. `normalize` (on the way back to the API) also
 * drops setuid/setgid/sticky bits and makes sure the owner can read and enter everything. */
function chownTree(path, uid, gid, normalize = false) {
  let st;
  try { st = lstatSync(path); } catch { return; }
  lchownSync(path, uid, gid);
  if (st.isSymbolicLink()) return;
  if (normalize) chmodSync(path, (st.mode & 0o777) | (st.isDirectory() ? 0o700 : 0o600));
  if (st.isDirectory()) for (const name of readdirSync(path)) chownTree(join(path, name), uid, gid, normalize);
}

function uidsOfProcess(pid) {
  try {
    const line = readFileSync(`/proc/${pid}/status`, 'utf8').match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)/m);
    return line ? line.slice(1, 4).map(Number) : [];
  } catch { return []; }
}

function pidsOf(uid) {
  const pids = [];
  for (const name of readdirSync('/proc')) {
    if (/^\d+$/.test(name) && uidsOfProcess(name).includes(uid)) pids.push(Number(name));
  }
  return pids;
}

/** Freezes (SIGSTOP), then kills every process of `uid` until none is left: a fork bomb can't
 * refill the pids the kills free while it is stopped. True when the uid is clean. */
async function killUser(uid) {
  for (let round = 0; round < 40; round++) {
    let found = 0;
    for (const sig of ['SIGSTOP', 'SIGKILL']) {
      for (const pid of pidsOf(uid)) {
        found++;
        try { process.kill(pid, sig); } catch { /* gone already */ }
      }
    }
    if (!found) return true;
    await sleep(50);
  }
  return pidsOf(uid).length === 0;
}

/** How big a tree is, counted only up to `budget` (symlinks are not followed). */
function treeSize(path, budget) {
  let st;
  try { st = lstatSync(path); } catch { return 0; }
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const name of readdirSync(path)) {
    total += treeSize(join(path, name), budget - total);
    if (total > budget) break;
  }
  return total;
}

/** A job's stdout as lines, never holding more than MAX_LINE of one line (the rest is dropped,
 * "…[cut]" appended) and reading no more than MAX_OUTPUT in all: a newline-free flood from an
 * agent's shell must not grow this process, which every player's build goes through. Past
 * MAX_OUTPUT, `onOverflow` runs once (the job is stopped: it would otherwise run on to its limit). */
function readLines(stream, onLine, onOverflow) {
  const dec = new StringDecoder('utf8');
  let buf = '', dropping = false, total = 0, over = false;
  stream.on('data', (chunk) => {
    total += chunk.length;
    if (total > MAX_OUTPUT) { if (!over) { over = true; onOverflow?.(); } return; }
    let text = dec.write(chunk);
    for (let i; (i = text.indexOf('\n')) >= 0; ) {
      const head = text.slice(0, i);
      text = text.slice(i + 1);
      if (dropping) dropping = false;
      else { onLine(buf + head); buf = ''; }
    }
    if (dropping || !text) return;
    buf += text;
    if (buf.length > MAX_LINE) { onLine(buf.slice(0, MAX_LINE) + '…[cut]'); buf = ''; dropping = true; }
  });
  stream.on('end', () => { buf += dec.end(); if (buf && !dropping && total <= MAX_OUTPUT) onLine(buf); });
}

/** The disk every file `uid` owns under `paths` takes (find as root, symlinks not followed; each file at least 4 KB);
 * null when find could not run. */
function diskOf(uid, paths) {
  const roots = paths.filter((p) => existsSync(p));
  if (!FIND || !roots.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const p = spawn(FIND, [...roots, '-user', String(uid), '-printf', '%b\\n'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let total = 0, rest = '';
    const add = (l) => { if (l) total += Math.max((Number(l) || 0) * 512, 4096); };
    p.stdout.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); lines.forEach(add); });
    p.on('error', () => resolve(null));
    p.on('close', () => { add(rest); resolve(total); });
  });
}

/** Deletes a tree a job may have made. Never rmSync: it works with whole paths, so folders nested deeper than a path may be
 * long (4,096 bytes) make it throw; rm walks by relative steps. A link is removed, never followed. Throws when something is left. */
function removeTree(path) {
  const r = spawnSync('/bin/rm', ['-rf', '--', path], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: {} });
  if (r.error || r.status !== 0) throw new Error(`could not delete ${path}: ${r.error?.message ?? String(r.stderr).slice(0, 200)}`);
}

/** What the user left in the shared temp folders (the hidden-browser lock, browser profiles…). */
function cleanTemp(uid) {
  for (const dir of TMP_DIRS) {
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const p = join(dir, name);
      try { if (lstatSync(p).uid === uid) removeTree(p); } catch { /* gone already */ }
    }
  }
}

/** A fresh, private home: Godot's export templates (shared, read-only) are linked in. */
function prepareHome(home, uid) {
  removeTree(home);
  mkdirSync(join(home, '.local', 'share', 'godot'), { recursive: true });
  symlinkSync(TEMPLATES, join(home, '.local', 'share', 'godot', 'export_templates'));
  mkdirSync(join(home, 'tmp'));
  mkdirSync(join(home, 'logs'));
  chownTree(home, uid, uid);
  chmodSync(home, 0o700);
}

/** Reads a small regular file the job wrote, never following a symlink. */
function readOwnFile(path, max = 5 << 20) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(st.size);
    readSync(fd, buf, 0, st.size, 0);
    return buf;
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

/** The run's records (runs.jsonl) and check errors (errors.jsonl) into /data/agent-logs. */
function collectLogs(home) {
  try { if (!lstatSync(join(home, 'logs')).isDirectory()) return; } catch { return; }
  for (const f of ['runs.jsonl', 'errors.jsonl']) {
    const buf = readOwnFile(join(home, 'logs', f));
    if (buf?.length) appendFileSync(join(AGENT_LOGS, f), buf.toString('utf8').replace(/\n?$/, '\n'));
  }
}

// --- slots and per-project order ------------------------------------------------------------------

const free = Array.from({ length: SLOTS }, (_, i) => i + 1);
const waiting = [];
const acquire = () => (free.length ? Promise.resolve(free.shift()) : new Promise((r) => waiting.push(r)));
const releaseSlot = (slot) => { const next = waiting.shift(); if (next) next(slot); else free.push(slot); };
/** Slots whose user still had processes after the job: never reused while that is so (they would own
 * the next tenant's folder and home). Tried again every 30 s; back in use once the uid is clean. */
const retired = new Set();
function retireSlot(slot) {
  const uid = uidOf(slot);
  retired.add(slot);
  console.error(`${new Date().toISOString()} slot ${slot} (uid ${uid}) still has processes that would not die: retired until they are gone`);
  const timer = setInterval(async () => {
    if (!(await killUser(uid))) return;
    clearInterval(timer);
    retired.delete(slot);
    cleanTemp(uid);
    log(`slot ${slot} is clean again: back in use`);
    releaseSlot(slot);
  }, 30_000);
}
// Android jobs: at most MAX_ANDROID at once across all projects (a Gradle JVM each), in order of arrival.
let androidActive = 0;
const androidWaiting = [];
const acquireAndroid = () => (androidActive < MAX_ANDROID ? (androidActive++, Promise.resolve()) : new Promise((r) => androidWaiting.push(r)));
const releaseAndroid = () => { const next = androidWaiting.shift(); if (next) next(); else androidActive--; };

// Jobs on one project run one after another (a cancel's clean-up finishes before the API's git reset).
const projectTail = new Map();
function lockProject(project) {
  const before = projectTail.get(project) ?? Promise.resolve();
  let unlock;
  const mine = new Promise((r) => (unlock = r));
  const tail = before.then(() => mine);
  projectTail.set(project, tail);
  return before.then(() => () => { unlock(); if (projectTail.get(project) === tail) projectTail.delete(project); });
}

// --- jobs -----------------------------------------------------------------------------------------

class JobError extends Error {}

/** Checks the job and gets the folder ready; returns the commands to run, in order. */
function plan(job, dir, uid, home) {
  let args = Array.isArray(job.args) ? job.args : [];
  // A prompt may be longer than a flag (a player's is at most 4,000 letters; TypePlay's own changes, `admin run`, carry a
  // reference fix of up to 30,000): every other value stays within 8,000.
  const long = (i) => i > 0 && args[i - 1] === '--prompt';
  if (args.length > 24 || !args.every((a, i) => typeof a === 'string' && a.length <= (long(i) ? 32000 : 8000))) throw new JobError('bad args');
  const git = existsSync(join(dir, '.git'));
  if (job.kind === 'remove') {
    removeTree(dir);
    return [];
  }
  if (job.kind === 'agent') {
    // The prompt goes in a file only this job's user can read, not in argv: /proc/<pid>/cmdline is
    // readable by every other job's user. It is moved out first, so the flag checks below look at
    // flags only (a player's prompt may be any text, "--dir" included).
    const at = args.indexOf('--prompt');
    let prompt = null;
    if (at >= 0 && at + 1 < args.length) {
      prompt = args[at + 1];
      args = [...args.slice(0, at), ...args.slice(at + 2)];
    }
    if (args.includes('--dir') || args.includes('--game')) throw new JobError('the runner sets the folder');
    if (args.includes('--prompt-file')) throw new JobError('the runner sets the prompt file');
    if (args.includes('--images')) throw new JobError('the runner sets the pictures');
    if (args.includes('--early')) throw new JobError('the runner sets the early folder');
    if (prompt !== null) {
      const file = join(home, 'prompt.txt');
      writeFileSync(file, prompt, { mode: 0o600 });
      chownSync(file, uid, uid);
      args = ['--prompt-file', file, ...args];
    }
    const images = takeImages(job.images, home, uid);
    if (images) args = ['--images', images, ...args];
    if (args.includes('--edit')) {
      if (!git) throw new JobError('no game in this project');
      chownTree(dir, uid, uid);
    } else {
      removeTree(dir); // a first build always starts clean
      mkdirSync(dir, { mode: 0o700 });
      chownSync(dir, uid, uid);
      args = ['--early', join(home, 'early'), ...args]; // the core, to play while the rest is built (takeEarly)
    }
    return [{ cmd: process.execPath, args: [AGENT, '--dir', dir, ...args], cwd: dirname(AGENT) }];
  }
  if (job.kind === 'export') {
    if (!existsSync(join(dir, 'project.godot'))) throw new JobError('no game in this project');
    chownTree(dir, uid, uid);
    const godot = (...a) => ({ cmd: GODOT, args: ['--headless', '--path', dir, ...a], cwd: dir });
    // As the job's user, never as root: the folder is the agent's, symlinks included.
    const folders = { cmd: '/bin/sh', args: ['-c', 'mkdir -p export/web && : > export/.gdignore'], cwd: dir };
    return [folders, godot('--import'), godot('--export-release', 'Web', 'export/web/index.html')];
  }
  if (job.kind === 'android') {
    if (!git) throw new JobError('no game in this project');
    const a = androidArgs(args);
    const icon = takeIcon(job, home, uid);
    chownTree(dir, uid, uid);
    const build = join(home, 'build');
    const game = join(build, 'game');
    const out = join(build, 'out', `game.${a.format}`);
    const godot = (...x) => ({ cmd: GODOT, args: ['--headless', '--path', game, ...x], cwd: game });
    // Committed files only (no .godot/, no export/, no hooks run): the agent's folder is never written.
    const archive = { cmd: '/bin/sh', args: ['-c', `mkdir -p "$HOME/build/game" "$HOME/build/out" && git -c safe.directory='*' -C "${dir}" archive --format=tar ${a.commit} | tar -x -C "$HOME/build/game"`], cwd: dir };
    const prepare = { cmd: process.execPath, args: [PREPARE, '--game', game, '--format', a.format, '--package', a.packageName, '--version-code', String(a.versionCode),
      '--version-name', a.versionName, '--app-name', a.appName, '--orientation', a.orientation, '--out', join(build, 'out'), '--icons', ANDROID.icons,
      '--godot', GODOT, '--gradle-seed', ANDROID.gradleSeed, '--gradle-home', join(home, '.gradle'), ...(icon ? ['--icon', icon, '--icon-kind', a.iconKind] : [])], cwd: build };
    const exportFlags = a.format === 'aab' ? ['--install-android-build-template'] : [];
    // No store build of a game that crashes when it closes (Black Hole Galaxy 1.3 did at every Back / swipe-away): its code
    // is checked for lambdas that outlive their script, then it runs headless and quits, and must exit 0.
    const closeCheck = { cmd: process.execPath, args: [EXIT_CHECK, '--godot', GODOT, game], cwd: build };
    // The unsigned file goes into the game's gdignored export/ folder, where the API reads it (readGameFile) and removes it.
    const deliver = { cmd: '/bin/sh', args: ['-c', `mkdir -p "${dir}/export/android" && cp "${out}" "${dir}/export/android/unsigned-${a.buildId}.${a.format}"`], cwd: dir };
    return [archive, prepare, godot('--import'), closeCheck, godot(...exportFlags, '--export-release', 'Android', out), deliver];
  }
  if (job.kind === 'windows') {
    if (!git) throw new JobError('no game in this project');
    const a = windowsArgs(args);
    const icon = takeIcon(job, home, uid);
    chownTree(dir, uid, uid);
    const build = join(home, 'build');
    const game = join(build, 'game');
    const out = join(build, 'out', 'game.exe');
    const godot = (...x) => ({ cmd: GODOT, args: ['--headless', '--path', game, ...x], cwd: game });
    // Committed files only, as for Android: the agent's folder is never written.
    const archive = { cmd: '/bin/sh', args: ['-c', `mkdir -p "$HOME/build/game" "$HOME/build/out" && git -c safe.directory='*' -C "${dir}" archive --format=tar ${a.commit} | tar -x -C "$HOME/build/game"`], cwd: dir };
    const prepare = { cmd: process.execPath, args: [WINDOWS_PREPARE, '--game', game, '--app-name', a.appName, '--version', a.version, ...(icon ? ['--icon', icon] : [])], cwd: build };
    const closeCheck = { cmd: process.execPath, args: [EXIT_CHECK, '--godot', GODOT, game], cwd: build };
    const zip = join(build, 'out', 'game.zip');
    const pack = { cmd: process.execPath, args: [WINDOWS_PACK, '--exe', out, '--exe-name', a.exeName, '--app-name', a.appName, '--out', zip], cwd: build };
    // The zip goes into the game's gdignored export/ folder, where the API reads it (readGameFile) and removes it.
    const deliver = { cmd: '/bin/sh', args: ['-c', `mkdir -p "${dir}/export/windows" && { [ -e "${dir}/export/.gdignore" ] || : > "${dir}/export/.gdignore"; } && cp "${zip}" "${dir}/export/windows/${a.buildId}.zip"`], cwd: dir };
    return [archive, prepare, godot('--import'), closeCheck, godot('--export-release', 'Windows Desktop', out), pack, deliver];
  }
  if (job.kind === 'ios') {
    // The Xcode project of one iOS build (docs/ios-export-design.md section 4; src/ios/job.ts): the game at one commit, the
    // server's preset (ios-prepare.mjs), the close check, then Godot's export with export-project-only, which writes
    // game.xcodeproj and the game/ folder beside the .ipa's name and no .ipa. The api trims, checks and zips it.
    if (!git) throw new JobError('no game in this project');
    const a = iosArgs(args);
    const icon = takeIcon(job, home, uid);
    chownTree(dir, uid, uid);
    const build = join(home, 'build');
    const game = join(build, 'game');
    const out = join(build, 'out');
    const godot = (...x) => ({ cmd: GODOT, args: ['--headless', '--path', game, ...x], cwd: game });
    // Committed files only, as for Android: the agent's folder is never written.
    const archive = { cmd: '/bin/sh', args: ['-c', `mkdir -p "$HOME/build/game" "$HOME/build/out" && git -c safe.directory='*' -C "${dir}" archive --format=tar ${a.commit} | tar -x -C "$HOME/build/game"`], cwd: dir };
    const prepare = { cmd: process.execPath, args: [IOS_PREPARE, '--game', game, '--bundle-id', a.bundleId, '--version', a.version, '--build-number', String(a.buildNumber),
      '--app-name', a.appName, '--team-id', a.teamId, '--orientation', a.orientation, ...(icon ? ['--icon', icon] : [])], cwd: build };
    const closeCheck = { cmd: process.execPath, args: [EXIT_CHECK, '--godot', GODOT, game], cwd: build };
    // The project goes into the game's gdignored export/ios/<buildId>/ (links and modes kept), where the api reads it and
    // removes it (src/ios/job.ts: `out` for a runner job).
    const target = `${dir}/export/ios/${a.buildId}`;
    const deliver = { cmd: '/bin/sh', args: ['-c', `rm -rf "${target}" && mkdir -p "${target}" && { [ -e "${dir}/export/.gdignore" ] || : > "${dir}/export/.gdignore"; } && cp -a "${out}"/. "${target}/"`], cwd: dir };
    return [archive, prepare, godot('--import'), closeCheck, godot('--export-release', 'iOS', join(out, 'game.ipa')), deliver];
  }
  if (job.kind === 'store') {
    if (!git) throw new JobError('no game in this project');
    const a = storeArgs(args);
    const icon = takeIcon(job, home, uid);
    chownTree(dir, uid, uid);
    const build = join(home, 'build');
    const game = join(build, 'game');
    const out = join(build, 'out');
    const godot = (...x) => ({ cmd: GODOT, args: ['--headless', '--path', game, ...x], cwd: game });
    // Committed files only, as for Android; then the export folder Godot writes into, gdignored.
    const archive = { cmd: '/bin/sh', args: ['-c', `mkdir -p "$HOME/build/game" "$HOME/build/out" && git -c safe.directory='*' -C "${dir}" archive --format=tar ${a.commit} | tar -x -C "$HOME/build/game" && mkdir -p "$HOME/build/game/export/web" && : > "$HOME/build/game/export/.gdignore"`], cwd: dir };
    const shots = { cmd: process.execPath, args: [STORE_SHOTS, '--web', join(game, 'export', 'web'), '--out', out, '--orientation', a.orientation, '--name', a.name,
      ...(icon ? ['--icon', icon] : []), ...(a.genre ? ['--genre', a.genre] : []), ...(a.device ? ['--device', a.device] : [])], cwd: build };
    // The pictures go into the game's gdignored export/store/<setId>/, where the API reads them (readGameFile) and removes them.
    const target = `${dir}/export/store/${a.buildId}`;
    // Steam's set adds its capsules (capsule-*.jpg, library-*.jpg|png; only the files the tool wrote).
    const steamFiles = a.device === 'steam' ? ` && for f in "${out}"/capsule-*.jpg "${out}"/library-*.jpg "${out}"/library-*.png; do [ -f "$f" ] && cp "$f" "${target}/"; done; true` : '';
    const deliver = { cmd: '/bin/sh', args: ['-c', `rm -rf "${target}" && mkdir -p "${target}" && { [ -e "${dir}/export/.gdignore" ] || : > "${dir}/export/.gdignore"; } && cp "${out}"/shot-*.png "${out}"/feature.* "${target}/"${steamFiles}`], cwd: dir };
    return [archive, godot('--import'), godot('--export-release', 'Web', join(game, 'export', 'web', 'index.html')), shots, deliver];
  }
  if (job.kind === 'git') {
    if (!GIT_COMMANDS.has(args[0])) throw new JobError(`git ${args[0]} is not allowed`);
    if (!existsSync(dir)) throw new JobError('no such project folder');
    chownTree(dir, uid, uid);
    return [{ cmd: 'git', args: ['-c', 'user.name=game-agent', '-c', 'user.email=agent@local', '-c', 'safe.directory=*', ...args], cwd: dir }];
  }
  if (job.kind === 'tune') {
    const values = tuneArgs(args);
    if (!git || !existsSync(join(dir, 'project.godot'))) throw new JobError('no game in this project');
    chownTree(dir, uid, uid);
    return [{ cmd: process.execPath, args: [TUNING, 'apply', '--values', values], cwd: dir }];
  }
  throw new JobError(`unknown job kind ${job.kind}`);
}

/**
 * A tune job's only flag, `--values <json>`: one JSON object of name → number, at most 12 names by tuning.json's rule and
 * finite numbers only, at most 2 KB. Written out again from what was parsed, so nothing but names and numbers reaches the
 * command line.
 */
function tuneArgs(args) {
  if (args.length !== 2 || args[0] !== '--values' || args[1].length > TUNE_MAX_JSON) throw new JobError('bad tune args');
  let values;
  try { values = JSON.parse(args[1]); } catch { throw new JobError('bad tune values'); }
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new JobError('bad tune values');
  const names = Object.keys(values);
  if (names.length > TUNE_MAX) throw new JobError('too many tune values');
  const clean = {};
  for (const name of names) {
    const x = values[name];
    if (!TUNE_NAME.test(name) || typeof x !== 'number' || !Number.isFinite(x)) throw new JobError('bad tune values');
    clean[name] = x;
  }
  return JSON.stringify(clean);
}

/**
 * An agent job's pictures, by attachment id, copied from the API's folder into <home>/refs as run.mjs --images reads them
 * (`<n>.<png|jpg|webp>`, the clean picture, and `<n>.view.webp`, what the AI sees; n from 1, in the message's order): a
 * folder only the job's user can enter (0700) and files only it can read (0600), wiped with the home after the job. Never
 * following a link, regular files only. A picture whose files are missing is left out (logged), as on a developer PC.
 */
function takeImages(list, home, uid) {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list) || list.length > MAX_IMAGES) throw new JobError('bad images');
  if (!list.length) return null;
  const dir = join(home, 'refs');
  mkdirSync(dir, { mode: 0o700 });
  let n = 0;
  for (const img of list) {
    if (!img || typeof img.id !== 'string' || !/^[a-z0-9]{24}$/.test(img.id) || !Object.hasOwn(IMAGE_EXT, img.format)) throw new JobError('bad image');
    const src = join(ATTACHMENTS, img.id.slice(0, 2), img.id);
    const full = readOwnFile(`${src}.${IMAGE_EXT[img.format]}`, MAX_IMAGE_FILE);
    const view = readOwnFile(`${src}.view.webp`, MAX_IMAGE_FILE);
    if (!full || !view) {
      log(`picture ${img.id} left out: its files are missing`);
      continue;
    }
    n++;
    writeFileSync(join(dir, `${n}.${IMAGE_EXT[img.format]}`), full, { mode: 0o600 });
    writeFileSync(join(dir, `${n}.view.webp`), view, { mode: 0o600 });
  }
  chownTree(dir, uid, uid);
  return n ? dir : null;
}

/** Copies the first `max` bytes of a job's file into `fd`, read as the job's own user: it owns its home, so a "file" there
 * may be a link to another player's game, which root would follow and that user can't open. False when it could not be
 * read (missing, not allowed, or a pipe nobody writes to, after 10 s). */
function copyAs(uid, from, fd, max) {
  return new Promise((resolve) => {
    const p = spawn('head', ['-c', String(max), '--', from], { windowsHide: true, uid, gid: uid, env: { PATH: '/usr/bin:/bin' }, cwd: '/', stdio: ['ignore', fd, 'ignore'], timeout: 10_000, killSignal: 'SIGKILL' });
    p.on('error', () => resolve(false));
    p.on('close', (code) => resolve(code === 0));
  });
}

/**
 * The core of a first build, kept by run.mjs in <home>/early when it passed its check, handed to the API as
 * <DATA>/early/<project>: the API publishes it while the job goes on (runs.service `publishCore`), and the game folder is
 * the job's until it ends. False when there is no whole pack: the player then gets the game at the end, as ever.
 */
async function takeEarly(home, project, uid) {
  const to = join(EARLY, project);
  try {
    removeTree(to);
    for (const [f, max] of Object.entries(EARLY_FILES)) {
      const file = join(to, f);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const fd = openSync(file, 'wx', 0o600);
      const read = await copyAs(uid, join(home, 'early', f), fd, max + 1).finally(() => closeSync(fd));
      const { size } = lstatSync(file);
      if (!read || !size || size > max) rmSync(file);
    }
    if (!existsSync(join(to, 'export/web/index.pck'))) throw new Error('no pack');
    chownTree(to, OWNER.uid, OWNER.gid, true);
    return true;
  } catch (e) {
    log(`agent ${project}: the core could not be handed over: ${String(e?.message ?? e).slice(0, 200)}`);
    try { removeTree(to); } catch (err) { log(err.message); }
    return false;
  }
}

/** The icon the API passed (an Android job's poster or user PNG; a store job's 512 store icon): at most one file, named
 * icon.png, at most 1 MB, into the home, the job user's, before the chown. '' when there is none. */
function takeIcon(job, home, uid) {
  const files = job.files && typeof job.files === 'object' ? Object.entries(job.files) : [];
  if (files.length > 1) throw new JobError('at most one file');
  let icon = '';
  for (const [name, b64] of files) {
    if (name !== 'icon.png' || typeof b64 !== 'string') throw new JobError('bad file');
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_FILE) throw new JobError('file too big');
    mkdirSync(join(home, 'in'));
    icon = join(home, 'in', 'icon.png');
    writeFileSync(icon, bytes, { mode: 0o600 });
    chownTree(join(home, 'in'), uid, uid);
  }
  return icon;
}

/**
 * A store job's flags (facts.md "Runner job store"), each checked like the Android job's, and nothing else: --commit
 * <40 hex>, --orientation portrait|landscape, --name <the app name, 1-30, no control characters, not a flag>, --build-id
 * <the set id>, optionally --genre <a genre>. Every value reaches the tools as its own argument, never through a shell,
 * except the commit and the set id, whose patterns leave nothing a shell would read.
 */
function storeArgs(args) {
  const allowed = ['--commit', '--orientation', '--name', '--build-id', '--genre', '--device'];
  if (args.length % 2 || args.length > 12) throw new JobError('bad store args');
  const a = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    if (!allowed.includes(k) || Object.hasOwn(a, k.slice(2))) throw new JobError('bad store args');
    a[k.slice(2)] = args[i + 1];
  }
  if (!/^[0-9a-f]{40}$/.test(a.commit ?? '')) throw new JobError('bad commit');
  if (a.orientation !== 'portrait' && a.orientation !== 'landscape') throw new JobError('bad orientation');
  const name = a.name ?? '';
  if (!name.trim() || [...name].length > 30 || /[\p{Cc}\p{Cf}]/u.test(name) || name.startsWith('-')) throw new JobError('bad app name');
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(a['build-id'] ?? '')) throw new JobError('bad build id');
  if (a.genre !== undefined && !GENRES.includes(a.genre)) throw new JobError('bad genre');
  if (a.device !== undefined && a.device !== 'android' && a.device !== 'iphone' && a.device !== 'steam') throw new JobError('bad device');
  return { commit: a.commit, orientation: a.orientation, name, buildId: a['build-id'], genre: a.genre ?? '', device: a.device ?? '' };
}

/** The Windows job's flags (src/steam/job.ts windowsArgsOf), each checked: nothing from them reaches a shell unchecked. */
function windowsArgs(args) {
  const allowed = ['--commit', '--app-name', '--version', '--build-id', '--exe-name'];
  if (!Array.isArray(args) || args.length !== 10) throw new JobError('bad windows args');
  const a = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    if (!allowed.includes(k) || Object.hasOwn(a, k.slice(2)) || typeof args[i + 1] !== 'string') throw new JobError('bad windows args');
    a[k.slice(2)] = args[i + 1];
  }
  if (!/^[0-9a-f]{40}$/.test(a.commit ?? '')) throw new JobError('bad commit');
  const name = a['app-name'] ?? '';
  if (!name.trim() || [...name].length > 30 || /[\p{Cc}\p{Cf}"<>&\\]/u.test(name) || name.startsWith('-')) throw new JobError('bad app name');
  const v = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(a.version ?? '');
  if (!v || v.slice(1).some((x) => Number(x) > 65535)) throw new JobError('bad version');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}-w\d{1,6}$/.test(a['build-id'] ?? '')) throw new JobError('bad build id');
  if (!/^[a-z0-9][a-z0-9-]{0,47}\.exe$/.test(a['exe-name'] ?? '')) throw new JobError('bad exe name');
  return { commit: a.commit, appName: name, version: a.version, buildId: a['build-id'], exeName: a['exe-name'] };
}

/** The iOS job's flags (src/ios/job.ts iosArgsOf), each checked as ios-prepare.mjs checks them: nothing from them reaches
 * a shell unchecked. */
function iosArgs(args) {
  const allowed = ['--commit', '--bundle-id', '--version', '--build-number', '--app-name', '--team-id', '--orientation', '--build-id'];
  if (!Array.isArray(args) || args.length !== 16) throw new JobError('bad ios args');
  const a = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    if (!allowed.includes(k) || Object.hasOwn(a, k.slice(2)) || typeof args[i + 1] !== 'string') throw new JobError('bad ios args');
    a[k.slice(2)] = args[i + 1];
  }
  if (!/^[0-9a-f]{40}$/.test(a.commit ?? '')) throw new JobError('bad commit');
  const bundleId = a['bundle-id'] ?? '';
  if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(bundleId) || bundleId.length > 155) throw new JobError('bad bundle id');
  if (!/^\d{1,4}(\.\d{1,4}){0,2}$/.test(a.version ?? '')) throw new JobError('bad version');
  const buildNumber = Number(a['build-number']);
  if (!/^\d{1,8}$/.test(a['build-number'] ?? '') || buildNumber < 1) throw new JobError('bad build number');
  const name = a['app-name'] ?? '';
  // As ios-prepare.mjs argsProblem and the api's appNameProblem: the name only ever goes in an argv, never a shell.
  if (!name.trim() || [...name].length > 30 || /[\p{Cc}\p{Cf}"<>&]/u.test(name)) throw new JobError('bad app name');
  if (!/^[A-Z0-9]{0,12}$/.test(a['team-id'] ?? '')) throw new JobError('bad team id');
  if (a.orientation !== 'portrait' && a.orientation !== 'landscape') throw new JobError('bad orientation');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}-i\d{1,8}$/.test(a['build-id'] ?? '')) throw new JobError('bad build id');
  return { commit: a.commit, bundleId, version: a.version, buildNumber, appName: name, teamId: a['team-id'], orientation: a.orientation, buildId: a['build-id'] };
}

/** The Android job's flags, each checked: nothing from them reaches a shell unchecked. */
function androidArgs(args) {
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : '';
  };
  const a = {
    commit: flag('--commit'), format: flag('--format'), packageName: flag('--package'), versionCode: Number(flag('--version-code')),
    versionName: flag('--version-name'), appName: flag('--app-name'), orientation: flag('--orientation') || 'portrait', buildId: flag('--build-id'),
    iconKind: flag('--icon-kind') || 'poster',
  };
  if (!/^[0-9a-f]{40}$/.test(a.commit)) throw new JobError('bad commit');
  if (a.format !== 'apk' && a.format !== 'aab') throw new JobError('bad format');
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(a.packageName) || a.packageName.length > 80) throw new JobError('bad package name');
  if (!Number.isInteger(a.versionCode) || a.versionCode < 1 || a.versionCode > 2100000000) throw new JobError('bad version code');
  if (!/^[0-9][0-9.]{0,30}$/.test(a.versionName)) throw new JobError('bad version name');
  if (!a.appName || a.appName.length > 30 || /[\p{Cc}]/u.test(a.appName)) throw new JobError('bad app name');
  if (a.orientation !== 'portrait' && a.orientation !== 'landscape') throw new JobError('bad orientation');
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(a.buildId)) throw new JobError('bad build id');
  if (!['poster', 'own', 'game', 'placeholder'].includes(a.iconKind)) throw new JobError('bad icon kind');
  return a;
}

function jobEnv(slot, home, extra, kind) {
  const e = {
    PATH: `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, // the runner's node first
    HOME: home,
    USER: `run${slot}`,
    LOGNAME: `run${slot}`,
    SHELL: '/bin/bash', // Claude Code's Bash tool
    LANG: 'C.UTF-8',
    TMPDIR: join(home, 'tmp'),
    CLAUDE_CODE_TMPDIR: join(home, 'tmp'),
    GODOT_EXE: GODOT,
    GODOT_VERSION: env.GODOT_VERSION || '4.7.2',
    BROWSER_EXE: env.BROWSER_EXE || '/usr/bin/chromium',
    // In a container Chromium's own sandbox can't start; the job's user and container are the sandbox.
    BROWSER_ARGS: env.BROWSER_ARGS ?? '--no-sandbox --disable-dev-shm-usage',
    ...BROWSER_ENV,
    // The live server (compose.yaml): the check uses every core the container gives it (packages/agent/tools/cpu.mjs).
    // Without it, as in the WSL tests, the check keeps cores free as on a developer PC.
    ...(env.TYPEPLAY_SERVER ? { TYPEPLAY_SERVER: env.TYPEPLAY_SERVER } : {}),
    ASSET_LIBRARY: env.ASSET_LIBRARY || '/assets',
    AGENT_LOG_DIR: join(home, 'logs'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  };
  for (const [k, v] of Object.entries(extra ?? {})) if (PASS_ENV.has(k) && typeof v === 'string') e[k] = v;
  if (kind === 'android') {
    // Godot's editor settings default to these on a fresh home; Gradle runs from the job's own copy of the seed.
    Object.assign(e, {
      JAVA_HOME: ANDROID.javaHome, ANDROID_HOME: ANDROID.androidHome, GRADLE_SEED: ANDROID.gradleSeed, ANDROID_ICONS: ANDROID.icons,
      GRADLE_USER_HOME: join(home, '.gradle'), GRADLE_OPTS: '-Dorg.gradle.daemon=false', PATH: `${ANDROID.javaHome}/bin:${e.PATH}`,
    });
  }
  return e;
}
// Not the developer PC's browser lock (a folder a dead job's user would leave behind for every other job to wait on): the
// browser slots above, held by flock, which the kernel frees with the browser (packages/agent/tools/web.mjs).
const BROWSER_ENV = { TYPEPLAY_BROWSER_LOCK: '0', BROWSER_SLOT_DIR, BROWSER_SLOTS: String(BROWSER_SLOTS), BROWSER_MEM_MB };

async function runJob(job, req, res) {
  const project = String(job.project ?? '');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(project)) return answer(res, 400, 'bad project id');
  if (!(job.kind in LIMIT_MS)) return answer(res, 400, 'bad job kind');
  let gone = false;
  let stop = null;
  res.on('close', () => { gone = true; stop?.(); });
  const unlock = await lockProject(project);
  // A store job (Godot + the hidden browser) takes the Android jobs' turn: one heavy export at a time.
  if (job.kind === 'android' || job.kind === 'store' || job.kind === 'windows' || job.kind === 'ios') await acquireAndroid();
  const slot = await acquire();
  const uid = uidOf(slot);
  const home = join(HOMES, `slot${slot}`);
  const dir = join(PROJECTS, project);
  const t0 = Date.now();
  const send = (o) => { if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
  // The answer goes out only after the clean-up: when the API hears "done", the folder is its own again.
  let refusal = null, exit = null;
  let diskWatch = null, diskOver = false;
  try {
    if (gone) return;
    let steps;
    try {
      prepareHome(home, uid);
      steps = plan(job, dir, uid, home);
    } catch (e) {
      refusal = [e instanceof JobError ? 400 : 500, e.message];
      return;
    }
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    let code = 0, signal = null, killed = null;
    // TypePlay's own change to a game (`admin run`, run.mjs --maintenance) reworks a whole game: twice an agent job's time,
    // as the API's own timer gives it (runs.service).
    const maintenance = job.kind === 'agent' && Array.isArray(job.args) && job.args.includes('--maintenance');
    const deadline = Date.now() + LIMIT_MS[job.kind] * (maintenance ? 2 : 1);
    let counting = false;
    diskWatch = setInterval(async () => {
      if (counting || diskOver) return;
      counting = true;
      const used = await diskOf(uid, [dir, home, ...TMP_DIRS]);
      counting = false;
      if (used === null || used <= MAX_JOB_DISK_BYTES || diskOver) return;
      diskOver = true;
      send({ e: `stopped: the job used more than ${MAX_JOB_DISK_BYTES >> 20} MB of disk (${used >> 20} MB)\n` });
      stop?.();
    }, DISK_CHECK_MS);
    const onCore = job.kind === 'agent' && Array.isArray(job.args) && !job.args.includes('--edit') ? () => takeEarly(home, project, uid) : null;
    for (const step of steps) {
      if (gone || diskOver) break;
      ({ code, signal, killed } = await runStep(step, slot, home, job.env, send, deadline, (fn) => (stop = fn), job.kind, onCore));
      if (code !== 0) break;
    }
    if (gone) return;
    if (diskOver) {
      refusal = [500, `the job used more than ${MAX_JOB_DISK_BYTES >> 20} MB of disk: stopped`];
      return;
    }
    // A game folder that grew past the limit fails the job (the API then resets the folder): there
    // is no disk quota per job, so this is what keeps one run from filling the disk for good.
    if (job.kind === 'agent' && code === 0) {
      const size = treeSize(dir, MAX_PROJECT_BYTES);
      if (size > MAX_PROJECT_BYTES) {
        refusal = [500, `the game folder is over ${Math.round(MAX_PROJECT_BYTES / (1 << 20))} MB (${Math.round(size / (1 << 20))} MB): too big to keep`];
        return;
      }
    }
    // k: the job was killed by something other than us (the API retries it once): "oom" when the container's OOM kill
    // count rose meanwhile.
    exit = { x: code, s: signal, ...(killed ? { k: killed } : {}) };
  } finally {
    clearInterval(diskWatch);
    stop = null;
    // Each step on its own: what a job left on the disk may make one fail (it is logged), and the slot, the export turn and
    // the game's turn must still be given back, or every later build waits for ever.
    const step = async (what, fn) => { try { return await fn(); } catch (e) { log(`${job.kind} ${project} on slot ${slot}: clean-up, ${what}: ${String(e?.message ?? e).slice(0, 300)}`); } };
    const clean = await step('processes', () => killUser(uid));
    await step('temp folders', () => cleanTemp(uid));
    await step('the folder back to the API', () => { if (existsSync(dir)) chownTree(dir, OWNER.uid, OWNER.gid, true); });
    await step('the folder closed', () => { if (existsSync(dir)) chmodSync(dir, 0o700); });
    await step('logs', () => collectLogs(home));
    await step('home', () => removeTree(home));
    if (clean) releaseSlot(slot);
    else retireSlot(slot);
    if (job.kind === 'android' || job.kind === 'store' || job.kind === 'windows' || job.kind === 'ios') releaseAndroid();
    unlock();
    if (refusal) answer(res, ...refusal);
    else if (exit) { send(exit); res.end(); }
    log(`${job.kind} ${project} on slot ${slot}: ${((Date.now() - t0) / 1000).toFixed(1)} s` +
      (refusal ? ` (refused: ${refusal[1]})` : exit ? ` (exit ${exit.x ?? exit.s})` : ' (stopped by the API)'));
  }
}

function runStep(step, slot, home, extraEnv, send, deadline, setStop, kind, onCore = null) {
  return new Promise((resolve) => {
    const uid = uidOf(slot);
    // prlimit (util-linux, in the image) caps the user's process count, then runs the step.
    // --core=0: a crashing Godot or browser leaves no core file (a dump the size of its memory) on the disk.
    const [cmd, args] = PRLIMIT ? [PRLIMIT, [`--nproc=${MAX_PROCS}`, '--core=0', '--', step.cmd, ...step.args]] : [step.cmd, step.args];
    const child = spawn(cmd, args, { windowsHide: true,
      cwd: step.cwd, env: jobEnv(slot, home, extraEnv, kind), uid, gid: uid, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Under memory pressure the kernel kills game work before the runner itself.
    try { writeFileSync(`/proc/${child.pid}/oom_score_adj`, '800'); } catch { /* gone already */ }
    const oomBefore = oomKills();
    let ours = false; // a kill below (the API's stop, the deadline, too much output or disk) is ours, not the kernel's
    const kill = () => { ours = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone already */ } void killUser(uid); };
    setStop(kill);
    const timer = setTimeout(kill, Math.max(1000, deadline - Date.now()));
    const flood = () => { send({ e: `stopped: the job wrote more than ${MAX_OUTPUT >> 20} MB of output\n` }); kill(); };
    // The core's line goes out once its files are the API's (takeEarly), and not at all when they aren't; what the job
    // says meanwhile waits behind it, in order.
    let behind = null;
    readLines(child.stdout, (line) => {
      if (onCore && line.startsWith(CORE_LINE)) {
        const take = onCore;
        onCore = null; // one core per run
        behind = take().then((there) => { if (there) send({ o: line }); });
      } else if (behind) behind = behind.then(() => send({ o: line }));
      else send({ o: line });
    }, flood);
    // stderr: the first 1 MB goes to the API; past MAX_OUTPUT the job is stopped, like stdout.
    let stderrBytes = 0, stderrOver = false;
    child.stderr.on('data', (d) => {
      stderrBytes += d.length;
      if (stderrBytes <= 1 << 20) send({ e: String(d) });
      else if (stderrBytes > MAX_OUTPUT && !stderrOver) { stderrOver = true; flood(); }
    });
    child.on('error', (e) => { clearTimeout(timer); send({ e: `could not start ${step.cmd}: ${e.message}\n` }); resolve({ code: 127, signal: null, killed: null }); });
    // A SIGKILL we didn't send: only the kernel sends one here (a job's user can't signal another's, and run.mjs ends
    // itself so when its Claude Code was killed). With the OOM count up meanwhile, it was memory.
    child.on('close', async (code, signal) => {
      clearTimeout(timer);
      const killed = signal === 'SIGKILL' && !ours ? (oomKills() > oomBefore ? 'oom' : 'killed') : null;
      await behind;
      resolve({ code, signal, killed });
    });
  });
}

function answer(res, status, err) {
  if (res.headersSent) { if (!res.writableEnded) res.end(JSON.stringify({ err }) + '\n'); return; }
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ err }));
}

// --- server ---------------------------------------------------------------------------------------

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, slots: SLOTS, free: free.length, waiting: waiting.length, retired: retired.size, android: androidActive }));
  }
  if (req.method !== 'POST' || req.url !== '/jobs') return answer(res, 404, 'not found');
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
  req.on('end', () => {
    let job;
    try { job = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return answer(res, 400, 'bad JSON'); }
    if (size > MAX_BODY) return answer(res, 413, 'too large');
    runJob(job, req, res).catch((e) => { log(`job failed: ${e.stack ?? e}`); answer(res, 500, 'runner error'); });
  });
});

// Left over from a runner that stopped mid-job: no user owns a game folder between jobs, and each
// folder is closed again (0700) as at the normal end of a job: the agent may have opened it up.
for (const name of existsSync(PROJECTS) ? readdirSync(PROJECTS) : []) {
  const p = join(PROJECTS, name);
  try {
    const st = lstatSync(p);
    if (st.uid !== OWNER.uid) chownTree(p, OWNER.uid, OWNER.gid, true);
    if (st.isDirectory()) chmodSync(p, 0o700);
  } catch { /* gone already */ }
}
for (let slot = 1; slot <= SLOTS; slot++) {
  await killUser(uidOf(slot));
  cleanTemp(uidOf(slot));
  // One that won't go doesn't stop the runner from starting: prepareHome tries again, and refuses the job if it must.
  try { removeTree(join(HOMES, `slot${slot}`)); } catch (e) { log(e.message); }
}

// The socket: only root and the API's group may open it (not the slot users).
mkdirSync(dirname(SOCKET), { recursive: true });
chownSync(dirname(SOCKET), 0, OWNER.gid);
chmodSync(dirname(SOCKET), 0o750);
rmSync(SOCKET, { force: true });
server.listen(SOCKET, () => {
  chownSync(SOCKET, 0, OWNER.gid);
  chmodSync(SOCKET, 0o660);
  log(`runner on ${SOCKET}: ${SLOTS} slots (uid ${UID_BASE}-${uidOf(SLOTS)}), projects in ${PROJECTS}`);
});

const shutdown = async () => {
  server.close();
  for (let slot = 1; slot <= SLOTS; slot++) await killUser(uidOf(slot));
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
