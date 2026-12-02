// The Play wizard's real store pictures job on this PC, end to end through the API: no fake job. One of our real games
// (the home page's Rooftop Ninja, packages/agent/output/fix-show-runner, laid in by the fake agent's FROM: word, so no
// AI is called) as a Medium user: Android set up, then POST …/play/pictures runs the local steps (git archive, Godot
// import and web export, packages/agent/tools/store-shots.mjs in the hidden browser), and every picture is fetched and
// measured, with the seconds the job took. Its own API on a free port and a database of its own (test/test-db.mjs),
// DEV_AUTH, an Android master key made for the run and thrown away. Needs the Android toolchain (the Android export
// must be on for the wizard: scripts/android-setup-win.mjs setup) and the server built:
//   npm run build -w @typeplay/server
//   node packages/agent/tools/cpu.mjs npm run test:play:real -w @typeplay/server   [-- --game <output folder>] [-- --keep]
// The pictures, the listing zip and summary.json go to data/play-real/<time>/ (git-ignored). The game is deleted at the
// end (--keep leaves it).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { freePort } from "../../../scripts/test-run.mjs";
import { toolchainEnv } from "../scripts/android-setup-win.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const GAME = arg("--game", "fix-show-runner");
const KEEP = process.argv.includes("--keep");
const tool = toolchainEnv();
if (!tool) {
  console.error("✗ no Android toolchain on this PC (the wizard needs the Android export on): node packages/agent/tools/cpu.mjs node apps/server/scripts/android-setup-win.mjs setup");
  process.exit(2);
}
await useTestDatabase(); // typeplay_autotest_play_real_<id>, made fresh
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const OUT = join(DATA, "play-real", stamp);
mkdirSync(OUT, { recursive: true });
const USER = `dev:play-real-${Date.now().toString(36)}@test.local`;
const email = USER.slice(4);
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resetBeforeSent = (e) => ["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code);
async function api(method, path, body, again = true) {
  try {
    const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${USER}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  } catch (e) {
    if (!again || !resetBeforeSent(e)) throw e;
    return api(method, path, body, false);
  }
}
const get = async (path) => {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${USER}` } });
  return { status: res.status, type: res.headers.get("content-type"), buf: Buffer.from(await res.arrayBuffer()) };
};
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, ...tool, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", ANDROID_EXPORT: "1", ANDROID_FAKE: "", ANDROID_KEY_MASTER: randomBytes(32).toString("hex"), BILLING_JOBS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let output = "";
child.stdout.on("data", (d) => (output = (output + d).slice(-20000)));
child.stderr.on("data", (d) => (output = (output + d).slice(-20000)));
/**
 * The CPU seconds the pictures job's processes used (Windows): the API's process tree sampled each second (Win32_Process
 * kernel + user time), each process at the most it was seen with, the API's own share counted from the job's start. A
 * process's last second before it ends is missed, so this is a slight undercount.
 */
function cpuSampler(rootPid) {
  const seen = new Map();
  let apiAtStart = null;
  let apiNow = 0;
  let running = true;
  const sample = () =>
    new Promise((resolveP) => {
      const ps = spawn("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,KernelModeTime,UserModeTime | ConvertTo-Json -Compress"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      let out = "";
      ps.stdout.on("data", (d) => (out += d));
      ps.on("close", () => {
        try {
          const all = JSON.parse(out);
          const kids = new Map();
          for (const p of all) kids.set(p.ParentProcessId, [...(kids.get(p.ParentProcessId) ?? []), p]);
          const byId = new Map(all.map((p) => [p.ProcessId, p]));
          const api = byId.get(rootPid);
          if (api) {
            apiNow = (api.KernelModeTime + api.UserModeTime) / 1e7;
            apiAtStart ??= apiNow;
          }
          const walk = (pid) => {
            for (const k of kids.get(pid) ?? []) {
              seen.set(k.ProcessId, Math.max(seen.get(k.ProcessId) ?? 0, (k.KernelModeTime + k.UserModeTime) / 1e7));
              walk(k.ProcessId);
            }
          };
          walk(rootPid);
        } catch {
          // a sample lost
        }
        resolveP();
      });
    });
  const loop = (async () => {
    while (running) {
      await sample();
      await sleep(1000);
    }
    await sample();
  })();
  return async () => {
    running = false;
    await loop;
    const children = [...seen.values()].reduce((a, b) => a + b, 0);
    return { children: Math.round(children * 10) / 10, api: Math.round((apiNow - (apiAtStart ?? apiNow)) * 10) / 10, processes: seen.size };
  };
}
const stop = () => {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else child.kill("SIGKILL");
};
const summary = { game: GAME, at: new Date().toISOString() };
let projectId = null;
try {
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the API exited: ${output.slice(-1500)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") {
      ok(h.android?.enabled === true, "the API's Android export: on (the wizard needs it)");
      break;
    }
    if (i === 119) throw new Error(`the API did not start: ${output.slice(-1500)}`);
  }
  await api("GET", "/me"); // the user is made on the first call
  ok(/->/.test(admin("plan", email, "medium").stdout), "the test user on Medium");
  const created = await api("POST", "/projects", { prompt: `FROM:${GAME}`, model: "fast" });
  if (!ok(created.status === 201, `POST /projects: ${created.status}`)) throw new Error(JSON.stringify(created.body));
  projectId = created.body.id;
  for (let i = 0; i < 120; i++) {
    const p = (await api("GET", `/projects/${projectId}`)).body;
    if (p?.currentVersion === 1 && p.status === "idle") break;
    if (i === 119) throw new Error(`the game was not built: ${output.slice(-2500)}`);
    await sleep(500);
  }
  const project = (await api("GET", `/projects/${projectId}`)).body;
  ok(project.currentVersion === 1, `version 1: "${project.name}", ${project.orientation}`);
  summary.orientation = project.orientation;
  const setup = await api("POST", `/projects/${projectId}/android`, {});
  ok(setup.status === 201, `Android set up: app name "${setup.body.app?.appName}"`);
  const before = (await api("GET", `/projects/${projectId}/play`)).body;
  summary.draft = before.draft;
  summary.rating = before.rating.likely;
  console.log("the pictures job (real)");
  const cpu = process.platform === "win32" ? cpuSampler(child.pid) : null;
  const t0 = Date.now();
  const go = await api("POST", `/projects/${projectId}/play/pictures`);
  if (!ok(go.status === 202, `POST pictures: ${go.status} ${go.body?.message ?? ""}`)) throw new Error(JSON.stringify(go.body));
  let s;
  for (;;) {
    s = (await api("GET", `/projects/${projectId}/play`)).body;
    if (s.assets.status !== "making") break;
    if (Date.now() - t0 > 10 * 60_000) throw new Error("the pictures job ran over 10 minutes");
    await sleep(1000);
  }
  summary.seconds = Math.round((Date.now() - t0) / 100) / 10;
  if (cpu) summary.cpuSeconds = await cpu();
  ok(s.assets.status === "done", `the pictures: ${s.assets.status} in ${summary.seconds} s${s.assets.failMessage ? ` (${s.assets.failMessage})` : ""}`);
  if (s.assets.status !== "done") {
    // The job's own log (data/logs/play-<game>-<set>.log), copied before the game's delete takes it.
    for (const f of readdirSync(join(DATA, "logs")).filter((x) => x.startsWith(`play-${projectId}-`))) {
      copyFileSync(join(DATA, "logs", f), join(OUT, f));
      console.log(readFileSync(join(DATA, "logs", f), "utf8").slice(-3000));
    }
  }
  const [W, H] = project.orientation === "portrait" ? [1080, 1920] : [1920, 1080];
  summary.assets = s.assets;
  if (s.assets.status === "done") {
    ok(s.assets.shots.length >= 2 && s.assets.shots.length <= 8 && s.assets.shots.every((x) => x.width === W && x.height === H && x.format === "png" && !x.alpha && x.bytes <= 8 << 20), `${s.assets.shots.length} screenshots, each ${W}×${H} PNG without alpha, ≤ 8 MB`);
    ok(s.assets.feature?.width === 1024 && s.assets.feature.height === 500 && !s.assets.feature.alpha, `the feature graphic 1024×500 (${s.assets.feature?.format}, ${Math.round((s.assets.feature?.bytes ?? 0) / 1024)} KB)`);
    ok(["icon", "feature", "shots"].every((id) => ["ok", "warn"].includes(s.checks.find((c) => c.id === id)?.status)), `the checks: ${["icon", "feature", "shots"].map((id) => `${id} ${s.checks.find((c) => c.id === id)?.status}`).join(", ")}`);
    let total = 0;
    for (const pic of [s.assets.icon, s.assets.feature, ...s.assets.shots]) {
      const f = await get(`/projects/${projectId}/play/files/${pic.name}`);
      const m = await sharp(f.buf).metadata();
      ok(f.status === 200 && f.buf.length === pic.bytes && m.width === pic.width && m.height === pic.height, `${pic.name}: ${m.width}×${m.height} ${m.format}, ${Math.round(f.buf.length / 1024)} KB`);
      writeFileSync(join(OUT, pic.name), f.buf);
      total += f.buf.length;
    }
    summary.storedBytes = total - s.assets.icon.bytes; // the icon is made on request, never stored
    const z = await get(`/projects/${projectId}/play/listing.zip`);
    ok(z.status === 200 && z.type === "application/zip", `listing.zip: ${Math.round(z.buf.length / 1024)} KB`);
    writeFileSync(join(OUT, "listing.zip"), z.buf);
  }
  const usage = /play \S+ \S+ done: .*\((\d+) ms capture\)/.exec(output);
  if (usage) summary.captureMs = Number(usage[1]);
  console.log(`    the job: ${summary.seconds} s in all (capture ${summary.captureMs ?? "?"} ms); CPU ${summary.cpuSeconds ? `${summary.cpuSeconds.children} s in ${summary.cpuSeconds.processes} processes + ${summary.cpuSeconds.api} s in the API` : "not measured"}; pictures stored: ${Math.round((summary.storedBytes ?? 0) / 1024)} KB`);
} catch (e) {
  failures++;
  console.error(`  FAIL ${e.message}`);
  console.error(output.slice(-3000));
} finally {
  summary.failures = failures;
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  if (projectId && !KEEP) await api("DELETE", `/projects/${projectId}`).catch(() => {});
  stop();
}
console.log(`${failures ? `${failures} FAILED` : "play real: all good"} (${OUT})`);
process.exit(failures ? 1 : 0);
