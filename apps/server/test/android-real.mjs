// The real Android export on this PC, end to end through the API: no fake job, no fake signer. One of our real games
// (the home page's Rooftop Ninja, packages/agent/output/fix-show-runner, laid in by the fake agent's FROM: word, so no
// AI is called) as a Medium user, set up, an APK and an AAB with the real Godot export, Gradle and the in-process signer,
// each downloaded and checked, with the minutes each step took. Its own API on a free port and a database of its own
// (test/test-db.mjs; docs/environments.md), DEV_AUTH, an Android master key made for the run and thrown away.
// Needs the Windows toolchain (scripts/android-setup-win.mjs setup + warm) and the server built:
//   npm run build -w @typeplay/server
//   node packages/agent/tools/cpu.mjs npm run test:android:real -w @typeplay/server   [-- --game <output folder>] [-- --keep]
// The signed files, their logs and summary.json go to data/android-real/<time>/ (git-ignored): the emulator install
// (adb, bundletool build-apks / install-apks) takes them from there. The game is deleted at the end (--keep leaves it).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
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
  console.error("✗ no Android toolchain on this PC: node packages/agent/tools/cpu.mjs node apps/server/scripts/android-setup-win.mjs setup, then warm");
  process.exit(2);
}
await useTestDatabase(); // typeplay_autotest_android_real_<id>, made fresh, dropped at the end
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const OUT = join(DATA, "android-real", stamp);
mkdirSync(OUT, { recursive: true });
const USER = `dev:android-real-${Date.now().toString(36)}@test.local`;
const email = USER.slice(4);
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10;

/** A kept-alive socket the API closed as it was reused (its 5 s keep-alive running out on a PC busy with Gradle, seen
 * 2026-11-21) resets before the request reaches the API: asked again once on a fresh socket. */
const resetBeforeSent = (e) => ["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code);
async function api(method, path, body, again = true) {
  try {
    const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${USER}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  } catch (e) {
    if (!again || !resetBeforeSent(e)) throw e;
    console.log(`    (${method} ${path}: ${e.cause.code}; asked again)`);
    return api(method, path, body, false);
  }
}
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });

const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, ...tool, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", ANDROID_EXPORT: "1", ANDROID_KEY_MASTER: randomBytes(32).toString("hex"), BILLING_JOBS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let output = "";
child.stdout.on("data", (d) => (output = (output + d).slice(-20000)));
child.stderr.on("data", (d) => (output = (output + d).slice(-20000)));
const stop = () => {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else child.kill("SIGKILL");
};

/** Polls a build until it is over, noting when each status was first seen. */
async function follow(projectId, id, minutes = 16) {
  const seen = {};
  const t0 = Date.now();
  for (;;) {
    const t = Date.now();
    let b;
    try {
      b = (await api("GET", `/projects/${projectId}/android`)).body.builds.find((x) => x.id === id);
    } catch (e) {
      console.log(`    (the state did not answer after ${Math.round((Date.now() - t) / 1000)} s: ${e.cause?.code ?? e.cause?.message ?? e.message}; asking again)`);
      await sleep(2000);
      continue;
    }
    if (Date.now() - t > 5000) console.log(`    (the state took ${Math.round((Date.now() - t) / 1000)} s to answer)`);
    if (b && !seen[b.status]) {
      seen[b.status] = new Date().toISOString();
      console.log(`    ${b.status} at ${Math.round((Date.now() - t0) / 1000)} s`);
    }
    if (b && !["queued", "running", "signing"].includes(b.status)) return { b, seen };
    if (Date.now() - t0 > minutes * 60_000) throw new Error(`build ${id} still ${b?.status} after ${minutes} min`);
    await sleep(500);
  }
}

const summary = { game: GAME, toolchain: tool.ANDROID_TOOLCHAIN, at: new Date().toISOString(), builds: [] };
let projectId = null;
try {
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the API exited: ${output.slice(-1500)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") {
      ok(h.android?.enabled === true, `the API's Android export: enabled with the real toolchain (${tool.ANDROID_TOOLCHAIN})`);
      break;
    }
    if (i === 119) throw new Error(`the API did not start: ${output.slice(-1500)}`);
  }
  ok((await api("GET", "/me")).body?.features?.android === true, "GET /me: features.android");
  ok(/->/.test(admin("plan", email, "medium").stdout), "the test user on Medium (admin plan, its own database)");

  console.log(`a real game: ${GAME}`);
  const created = await api("POST", "/projects", { prompt: `FROM:${GAME}`, model: "fast" });
  if (!ok(created.status === 201, `POST /projects: ${created.status}`)) throw new Error(JSON.stringify(created.body));
  projectId = created.body.id;
  for (let i = 0; i < 120; i++) {
    const p = (await api("GET", `/projects/${projectId}`)).body;
    if (p?.currentVersion === 1) break;
    if (i === 119) throw new Error(`the game was not built: ${JSON.stringify(p).slice(0, 300)}
${output.slice(-2500)}`);
    await sleep(500);
  }
  const project = (await api("GET", `/projects/${projectId}`)).body;
  ok(project.currentVersion === 1, `version 1: "${project.name}", ${project.orientation}`);
  summary.name = project.name;
  summary.orientation = project.orientation;

  console.log("setup");
  const t0 = Date.now();
  const setup = await api("POST", `/projects/${projectId}/android`, {});
  ok(setup.status === 201 && setup.body.key?.certSha256?.length === 64, `setup: ${setup.status}, package ${setup.body.app?.packageName}, app name "${setup.body.app?.appName}", upload key made (${Date.now() - t0} ms)`);
  summary.setup = { ms: Date.now() - t0, packageName: setup.body.app?.packageName, appName: setup.body.app?.appName, certSha256: setup.body.key?.certSha256 };

  for (const format of ["apk", "aab"]) {
    console.log(`${format.toUpperCase()}: the real export`);
    // One build a minute per game (android.service.ts): the AAB waits out the APK's minute.
    let posted;
    for (let i = 0; i < 70; i++) {
      posted = await api("POST", `/projects/${projectId}/android/builds`, { format });
      if (posted.status !== 429) break;
      await sleep(1000);
    }
    if (!ok(posted.status === 202, `POST builds ${format}: ${posted.status}`)) throw new Error(JSON.stringify(posted.body));
    const { b, seen } = await follow(projectId, posted.body.id);
    const done = ok(b.status === "done", `${format}: ${b.status}${b.failCode ? ` (${b.failCode}: ${b.failMessage})` : ""}`);
    const checks = b.checks ?? [];
    ok(checks.length > 0 && checks.every((c) => c.ok), `${format}: ${checks.length} checks green (${checks.filter((c) => !c.ok).map((c) => c.id).join(", ") || "none red"})`);
    // The game's own icon first (baaa839: kind "game"; the home games have one since 12-06), its start screen if it has none.
    ok(b.icon === "game" || b.icon === "poster", `${format}: the launcher icon from the game's icon or start screen (${b.icon})`);
    const log = join(DATA, "logs", `android-${b.id}.log`);
    if (existsSync(log)) copyFileSync(log, join(OUT, `${b.id}.log`));
    const row = { format, id: b.id, status: b.status, failCode: b.failCode ?? null, versionCode: b.versionCode, versionName: b.versionName, bytes: b.bytes ?? null, sha256: b.sha256 ?? null, icon: b.icon, checks: checks.map((c) => `${c.ok ? "ok" : "RED"} ${c.id}: ${c.text}`) };
    if (b.startedAt && b.finishedAt) {
      row.totalSeconds = secs(b.queuedAt, b.finishedAt);
      row.jobSeconds = seen.signing ? secs(b.startedAt, seen.signing) : null;
      row.signSeconds = seen.signing ? secs(seen.signing, b.finishedAt) : null;
    }
    if (!done) {
      row.logTail = b.logTail;
      console.log(b.logTail?.slice(-2000));
    } else {
      const res = await fetch(`${API}/projects/${projectId}/android/builds/${b.id}/download`, { headers: { Authorization: `Bearer ${USER}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `${b.id}.${format}`;
      ok(res.status === 200 && buf.length === b.bytes && buf.subarray(0, 2).toString() === "PK", `${format}: downloaded ${name}, ${(buf.length / 1048576).toFixed(1)} MB`);
      writeFileSync(join(OUT, name), buf);
      row.file = join(OUT, name);
    }
    console.log(`    ${format}: ${row.totalSeconds ?? "?"} s in all (job ${row.jobSeconds ?? "?"} s, signing ${row.signSeconds ?? "?"} s)`);
    summary.builds.push(row);
  }
  const key = await fetch(`${API}/projects/${projectId}/android/key`, { headers: { Authorization: `Bearer ${USER}` } });
  if (ok(key.status === 200, `the upload key zip: ${key.status}`)) writeFileSync(join(OUT, "upload-key.zip"), Buffer.from(await key.arrayBuffer()));
} catch (e) {
  failures++;
  console.error(`  FAIL ${e.message}`);
  const lines = output.split("\n").filter((l) => !/RouterExplorer|RoutesResolver|InstanceLoader/.test(l));
  console.error(`  the API ${child.exitCode === null ? "still runs" : `exited (${child.exitCode})`}; its last lines:\n${lines.join("\n").slice(-3000)}`);
} finally {
  if (projectId && !KEEP && !failures) await api("DELETE", `/projects/${projectId}`).catch(() => {});
  stop();
  summary.failures = failures;
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"}; files and summary.json in ${OUT}`);
}
process.exit(failures ? 1 : 0);
