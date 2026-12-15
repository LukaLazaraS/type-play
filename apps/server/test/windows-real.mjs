// The real Windows export on this PC, end to end through the API: no fake job. Two of our real games (Rooftop Ninja,
// landscape: packages/agent/output/fix-show-runner; Gem Crush, portrait: big-match3-haiku), laid in by the fake agent's
// FROM: word (no AI is called), as a Medium user: POST /windows/build with the real Godot export (the API's local job:
// archive, prepare, import, close check, export, pack), the zip downloaded and unpacked, then the .exe started by
// scripts/windows-run-check.ps1: input sent, pictures of it running, full screen (F11), a resized window, closed with the
// window's X (WM_CLOSE) and its exit code read. Its own API on a free port and a database of its own (test/test-db.mjs).
// Needs Godot 4.7.2 and its export templates on this PC and the server built:
//   npm run build -w @typeplay/server
//   node packages/agent/tools/cpu.mjs npm run test:windows:real -w @typeplay/server   [-- --game <output folder>]
// The zips, the pictures and summary.json go to data/windows-real/<time>/ (git-ignored). The games are deleted at the end.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const i = process.argv.indexOf("--game");
const GAMES = i > 0 ? [process.argv[i + 1]] : ["fix-show-runner", "big-match3-haiku"];
if (process.platform !== "win32") {
  console.error("✗ the run check starts the .exe: Windows only");
  process.exit(2);
}
await useTestDatabase();
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const OUT = join(DATA, "windows-real", new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"));
mkdirSync(OUT, { recursive: true });
const USER = `dev:windows-real-${Date.now().toString(36)}@test.local`;
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A kept-alive socket the API closed while the PC was busy resets before the request is sent (android-real.mjs): asked again once. */
const resetBeforeSent = (e) => ["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code);
async function api(method, path, body, again = true) {
  try {
    return await ask(method, path, body);
  } catch (e) {
    if (!again || !resetBeforeSent(e)) throw e;
    return api(method, path, body, false);
  }
}
async function ask(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${USER}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const ps = (args) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { windowsHide: true, encoding: "utf8", timeout: 120_000 });

const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", WINDOWS_EXPORT: "1", WINDOWS_FAKE: "", BILLING_JOBS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let output = "";
child.stdout.on("data", (d) => (output = (output + d).slice(-20000)));
child.stderr.on("data", (d) => (output = (output + d).slice(-20000)));
const stop = () => {
  if (child.exitCode === null) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
};

const summary = { at: new Date().toISOString(), games: [] };
const made = [];
try {
  for (let n = 0; n < 120; n++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the API exited: ${output.slice(-1500)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") {
      ok(h.windows?.enabled === true, "the API's Windows export: enabled, real");
      break;
    }
    if (n === 119) throw new Error(`the API did not start: ${output.slice(-1500)}`);
  }
  await api("GET", "/me");
  ok(/->/.test(admin("plan", USER.slice(4), "medium").stdout), "the test user on Medium");
  for (const game of GAMES) {
    console.log(`a real game: ${game}`);
    const created = await api("POST", "/projects", { prompt: `FROM:${game}`, model: "fast" });
    if (!ok(created.status === 201, `POST /projects: ${created.status}`)) continue;
    const id = created.body.id;
    made.push(id);
    let project;
    for (let n = 0; n < 120; n++) {
      project = (await api("GET", `/projects/${id}`)).body;
      if (project?.currentVersion === 1) break;
      await sleep(500);
    }
    const row = { game, name: project?.name, orientation: project?.orientation };
    const t0 = Date.now();
    const posted = await api("POST", `/projects/${id}/windows/build`);
    if (!ok(posted.status === 202, `POST /windows/build: ${posted.status}`)) {
      console.log(JSON.stringify(posted.body));
      continue;
    }
    let st;
    for (;;) {
      st = (await api("GET", `/projects/${id}/steam`)).body;
      if (st.build.status !== "making") break;
      if (Date.now() - t0 > 12 * 60_000) throw new Error("the build took over 12 minutes");
      await sleep(1000);
    }
    row.seconds = Math.round((Date.now() - t0) / 1000);
    row.build = { status: st.build.status, bytes: st.build.bytes, icon: st.build.icon, failMessage: st.build.failMessage };
    if (!ok(st.build.status === "done", `the build: ${st.build.status} in ${row.seconds} s${st.build.failMessage ? ` (${st.build.failMessage})` : ""}`)) {
      console.log(st.build.logTail?.slice(-1500));
      summary.games.push(row);
      continue;
    }
    const res = await fetch(`${API}/projects/${id}/windows/download`, { headers: { Authorization: `Bearer ${USER}` } });
    const buf = Buffer.from(await res.arrayBuffer());
    const dir = join(OUT, game);
    mkdirSync(dir, { recursive: true });
    const zip = join(dir, st.build.zipName);
    writeFileSync(zip, buf);
    ok(res.status === 200 && buf.length === st.build.bytes, `downloaded ${st.build.zipName}: ${(buf.length / 1048576).toFixed(1)} MB, icon ${st.build.icon}`);
    const unpacked = join(dir, "game");
    ps(["-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${unpacked}' -Force`]);
    const exe = join(unpacked, st.build.exeName);
    row.exeBytes = statSync(exe).size;
    const keys = project?.orientation === "portrait" ? "Space" : "Space,Right";
    const run = ps(["-File", join(here, "scripts", "windows-run-check.ps1"), "-Exe", exe, "-Out", join(dir, "run"), "-Keys", keys, "-Fullscreen", "-Resize"]);
    const line = run.stdout.trim().split("\n").filter((l) => l.startsWith("{")).pop();
    const r = line ? JSON.parse(line) : null;
    row.run = r ?? { stderr: run.stderr.slice(-800) };
    ok(r?.ok === true && r.exitCode === 0, `the .exe ran: input changed the picture by ${r?.inputChange}, full screen ${r?.fullscreen?.width}×${r?.fullscreen?.height}, resized ${r?.resized?.width ?? "?"}×${r?.resized?.height ?? "?"}, closed with exit code ${r?.exitCode}`);
    summary.games.push(row);
  }
} catch (e) {
  failures++;
  console.error(`  FAIL ${e.message}`);
} finally {
  for (const id of made) await api("DELETE", `/projects/${id}`).catch(() => {});
  stop();
  summary.failures = failures;
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"}; files and summary.json in ${OUT}`);
}
process.exit(failures ? 1 : 0);
