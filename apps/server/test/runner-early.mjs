// The live server's path for a first build's playable core (2026-12-26), tried as root on Linux, as the runner only runs
// there: run.mjs keeps the core in <home>/early and says so; the runner copies it to <DATA_DIR>/early/<project> (the API's,
// 0700, files 0600) before the API hears of it, in the order run.mjs spoke, and once per run. Copied as the job's own user:
// a link to another player's game, a pipe or an oversized file hands over nothing. An edit has no core, and --early from
// the API is refused. Everything happens in /tmp/rte (deleted first); a fake run.mjs plays the agent. In WSL, with a Linux
// Node (e.g. the official tarball unpacked into /opt/node-test):
//   MSYS_NO_PATHCONV=1 wsl -u root -- /opt/node-test/bin/node /mnt/c/<checkout>/apps/server/test/runner-early.mjs
// Not part of npm run test:e2e (it needs root on Linux).
import { spawn } from "node:child_process";
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const runnerPath = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "../runner/runner.mjs");
const T = "/tmp/rte";
rmSync(T, { recursive: true, force: true });
mkdirSync(T, { recursive: true });
chmodSync(T, 0o755);
const DATA = join(T, "data");
const EARLY = join(DATA, "early");
const SOCKET = join(T, "sock", "runner.sock");
const HOMES = join(T, "homes");
let failures = 0;
const ok = (c, what) => {
  console.log(`${c ? "  ok  " : "  FAIL"} ${what}`);
  if (!c) failures++;
};

// Another player's game (the API's, 0700): what a link in the job's home would point at.
const other = join(DATA, "projects", "other", "export", "web");
mkdirSync(other, { recursive: true });
writeFileSync(join(other, "index.pck"), "another player's game", { mode: 0o600 });
for (const p of [join(DATA, "projects"), join(DATA, "projects/other"), join(DATA, "projects/other/export"), other, join(other, "index.pck")]) chownSync(p, 1000, 1000);
chmodSync(join(DATA, "projects/other"), 0o700);

// The fake run.mjs: the prompt says what the core's folder holds.
const fake = join(T, "fake-run.mjs");
writeFileSync(
  fake,
  `import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
const a = process.argv.slice(2);
const val = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : null; };
const early = val("--early"), what = readFileSync(val("--prompt-file"), "utf8");
const say = (e) => console.log("@@event " + JSON.stringify(e));
say({ type: "progress", text: "early:" + early });
if (early) {
  mkdirSync(early + "/export/web", { recursive: true });
  const pack = early + "/export/web/index.pck";
  if (what === "link") symlinkSync("${other}/index.pck", pack);
  else if (what === "pipe") spawnSync("mkfifo", [pack]);
  else if (what === "big") spawnSync("truncate", ["-s", "65M", pack]);
  else writeFileSync(pack, "the core's pack");
  writeFileSync(early + "/project.godot", "config");
  writeFileSync(early + "/GENRE", what === "good" ? "puzzle" : "x".repeat(65));
}
for (const text of ["core", "core"]) say({ type: "core", commit: "a".repeat(40), costUsd: 0.05, text });
say({ type: "progress", text: "after" });
say({ type: "result", ok: true });
`,
  { mode: 0o644 },
);

const env = { PATH: process.env.PATH, DATA_DIR: DATA, RUNNER_SOCKET: SOCKET, RUNNER_HOMES: HOMES, AGENT_SCRIPT: fake, RUNNER_SLOTS: "2", API_UID: "1000", API_GID: "1000", GODOT_TEMPLATES: T };
const runner = spawn(process.execPath, [runnerPath], { windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
runner.stdout.on("data", (d) => (log += d));
runner.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 50 && !existsSync(SOCKET); i++) await new Promise((r) => setTimeout(r, 100));
ok(existsSync(SOCKET), "the runner is up");

/** Runs a job; `atCore` is what lies in the API's folder the moment the API hears of the core. */
const job = (project, prompt, extra = []) =>
  new Promise((resolve) => {
    const data = JSON.stringify({ kind: "agent", project, args: [...extra, "--prompt", prompt] });
    const pack = join(EARLY, project, "export/web/index.pck");
    const req = request({ socketPath: SOCKET, path: "/jobs", method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data) } }, (res) => {
      let out = "", atCore = null;
      res.on("data", (c) => {
        out += c;
        if (atCore === null && out.includes('\\"type\\":\\"core\\"')) atCore = existsSync(pack) ? readFileSync(pack, "utf8") : "";
      });
      res.on("end", () => {
        const lines = out.split("\n").map((l) => { try { return JSON.parse(l).o; } catch { return null; } });
        const events = lines.filter((o) => o?.startsWith("@@event ")).map((o) => JSON.parse(o.slice(8)));
        resolve({ status: res.statusCode, out, atCore, events, said: events.map((e) => (e.type === "progress" ? e.text.split(":")[0] : e.type)).join(" ") });
      });
    });
    req.on("error", (e) => resolve({ status: 0, out: e.message, atCore: null, events: [], said: "" }));
    req.end(data);
  });

const good = await job("good", "good");
ok(good.events[0]?.text.startsWith(`early:${HOMES}/slot`), `run.mjs got --early <home>/early (${good.events[0]?.text})`);
ok(good.atCore === "the core's pack", "the pack is the API's before it hears of the core");
ok(good.said === "early core core after result", `everything in the order run.mjs said it (${good.said})`);
const st = (p) => {
  const s = statSync(join(EARLY, "good", p));
  return `${s.uid} ${(s.mode & 0o777).toString(8)}`;
};
ok(st("") === "1000 700" && st("export/web") === "1000 700" && st("export/web/index.pck") === "1000 600", `the API's alone (${st("")}, ${st("export/web/index.pck")})`);
ok(readFileSync(join(EARLY, "good", "GENRE"), "utf8") === "puzzle" && !existsSync(join(EARLY, "good", "export/screenshot-start.png")), "with the words there are, without the pictures there aren't");

for (const [what, why] of [["link", "a link to another player's game"], ["big", "a pack over 64 MB"], ["pipe", "a pipe nobody writes to"]]) {
  const r = await job(what, what);
  // The second "core" line passes as any line does: agent.ts takes the first only, and finds no folder behind it.
  ok(r.said === "early core after result" && r.atCore === "" && !existsSync(join(EARLY, what)), `${why}: nothing handed over, the build goes on (${r.said})`);
}
mkdirSync(join(DATA, "projects/good/.git"), { recursive: true });
const edit = await job("good", "good", ["--edit"]);
ok(edit.status === 200 && edit.events[0]?.text === "early:null", "a change has no early folder");
const sneaky = await job("sneaky", "good", ["--early", "/tmp/rte/data/early/good"]);
ok(sneaky.status === 400 && /the runner sets the early folder/.test(sneaky.out), `--early from the API: refused (${sneaky.status} ${sneaky.out.trim()})`);

runner.kill("SIGTERM");
await new Promise((r) => setTimeout(r, 300));
rmSync(T, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILED\n${log.slice(-1500)}` : "\nall passed");
process.exit(failures ? 1 : 0);
