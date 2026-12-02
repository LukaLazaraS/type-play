// The live server's path for the Tune panel's save (2026-11-22), tried as root on Linux, as the runner only runs there: a
// `tune` job runs packages/agent/tools/tuning.mjs apply in the game folder as the slot's own user (the folder and its .git
// are the agent's), which clamps the number, writes tuning.json and NOTES.md and commits "Tuned: …"; the folder goes back
// to the API's user after it. Refused before anything runs: args other than exactly `--values <json>`, JSON that isn't an
// object of at most 12 lower_case names with finite numbers, a project without a game. A tuning.json that is a symlink
// is never followed. Everything happens in /tmp/rtt (deleted first). In WSL, with a Linux Node the slot users can run (the
// official tarball unpacked into /opt/node-test: WSL's /tmp is emptied when the distro idles, and /root is shut to them):
//   MSYS_NO_PATHCONV=1 wsl -u root -- sh -c 'export PATH=/opt/node-test/bin:/usr/bin:/bin; node \
//     /mnt/c/<checkout>/apps/server/test/runner-tune.mjs'
// Passed 2026-11-22 (23 checks). Not part of npm run test:e2e (it needs root on Linux).
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const runnerPath = join(here, "../runner/runner.mjs");
const agentScript = join(here, "../../../packages/agent/run.mjs"); // the runner finds tools/tuning.mjs beside it
const T = "/tmp/rtt";
rmSync(T, { recursive: true, force: true });
mkdirSync(T, { recursive: true });
chmodSync(T, 0o755);
const DATA = join(T, "data");
const SOCKET = join(T, "sock", "runner.sock");
const HOMES = join(T, "homes");
let failures = 0;
const ok = (c, what) => {
  console.log(`${c ? "  ok  " : "  FAIL"} ${what}`);
  if (!c) failures++;
};
const sh = (cwd, cmd, ...args) => spawnSync(cmd, args, { windowsHide: true, cwd, encoding: "utf8" });

/** A game folder as a build leaves it: a git repo with tuning.json and NOTES.md, the API's (uid 1000), 0700. */
function game(name, tuning) {
  const dir = join(DATA, "projects", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "project.godot"), "config_version=5\n");
  writeFileSync(join(dir, "NOTES.md"), "# Notes\n\nA cat that jumps.\n");
  if (typeof tuning === "string") symlinkSync(tuning, join(dir, "tuning.json"));
  else writeFileSync(join(dir, "tuning.json"), JSON.stringify(tuning, null, 2) + "\n");
  sh(dir, "git", "init", "-q");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "build");
  sh(dir, "chown", "-R", "1000:1000", dir);
  chmodSync(dir, 0o700);
  return dir;
}
const TUNING = {
  gravity: { label: "Gravity", default: 2600, min: 1200, max: 4000, step: 100 },
  lives: { label: "Lives", default: 3, min: 1, max: 9, step: 1 },
};
mkdirSync(join(DATA, "projects"), { recursive: true });
const dir = game("tune1", TUNING);
writeFileSync(join(T, "secret.txt"), "not for the game\n");
game("tune2", join(T, "secret.txt"));
mkdirSync(join(DATA, "projects", "empty"), { recursive: true });

const env = { PATH: process.env.PATH, DATA_DIR: DATA, RUNNER_SOCKET: SOCKET, RUNNER_HOMES: HOMES, AGENT_SCRIPT: agentScript, RUNNER_SLOTS: "2", API_UID: "1000", API_GID: "1000", GODOT_TEMPLATES: T };
const runner = spawn(process.execPath, [runnerPath], { windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
runner.stdout.on("data", (d) => (log += d));
runner.stderr.on("data", (d) => (log += d));
for (let i = 0; i < 50 && !existsSync(SOCKET); i++) await new Promise((r) => setTimeout(r, 100));
ok(existsSync(SOCKET), "the runner is up");

const job = (body) =>
  new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = request({ socketPath: SOCKET, path: "/jobs", method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data) } }, (res) => {
      let out = "";
      res.on("data", (c) => (out += c));
      res.on("end", () => resolve({ status: res.statusCode, out }));
    });
    req.on("error", (e) => resolve({ status: 0, out: e.message }));
    req.end(data);
  });
/** The job's @@tune line, parsed; and its exit code. */
const result = (r) => {
  const lines = r.out.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const tune = lines.find((m) => typeof m.o === "string" && m.o.startsWith("@@tune "));
  return { tune: tune ? JSON.parse(tune.o.slice(7)) : null, exit: lines.find((m) => "x" in m)?.x };
};

const r = await job({ kind: "tune", project: "tune1", args: ["--values", JSON.stringify({ gravity: 99999, lives: 5 })] });
const { tune, exit } = result(r);
ok(r.status === 200 && exit === 0 && tune?.ok === true && tune.changed === true, `the job ran: ${r.status}, exit ${exit}, ${JSON.stringify(tune)?.slice(0, 160)}`);
ok(tune?.label === "Tuned: Gravity 4000 (was 2600), Lives 5 (was 3)", `clamped, labelled: "${tune?.label}"`);
const file = JSON.parse(readFileSync(join(dir, "tuning.json"), "utf8"));
ok(file.gravity.value === 4000 && file.lives.value === 5, "tuning.json holds the kept numbers");
ok(/<!-- tuning -->/.test(readFileSync(join(dir, "NOTES.md"), "utf8")), "NOTES.md has the Tune block");
const head = sh(dir, "git", "-c", "safe.directory=*", "log", "-1", "--format=%H %an %s").stdout.trim();
ok(head.startsWith(tune?.commit ?? "none") && head.includes("game-agent Tuned: Gravity 4000"), `the commit, by the job: ${head.slice(0, 90)}`);
ok(lstatSync(dir).uid === 1000 && lstatSync(join(dir, "tuning.json")).uid === 1000 && lstatSync(join(dir, ".git")).uid === 1000, "the folder is the API's again after the job");
ok((lstatSync(dir).mode & 0o777) === 0o700, "and closed (0700)");

const refused = [
  ["no --values", ["--x", "{}"]],
  ["a third arg", ["--values", "{}", "--dir"]],
  ["not JSON", ["--values", "{gravity: 1}"]],
  ["an array", ["--values", "[1800]"]],
  ["a name against the rule", ["--values", '{"Gravity":1800}']],
  ["__proto__", ["--values", '{"__proto__":1}']],
  ["a string", ["--values", '{"gravity":"1800"}']],
  ["null", ["--values", '{"gravity":null}']],
  ["Infinity", ["--values", '{"gravity":1e999}']],
  ["13 names", ["--values", JSON.stringify(Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`n${i}`, 1])))]],
  ["over 2 KB", ["--values", JSON.stringify({ gravity: 1, pad: Number("1".repeat(300)) }).padEnd(2100, " ")]],
];
for (const [what, args] of refused) {
  const x = await job({ kind: "tune", project: "tune1", args });
  ok(x.status === 400 && /tune/.test(x.out), `${what}: refused before it runs (${x.status} ${x.out.trim().slice(0, 60)})`);
}
const noGame = await job({ kind: "tune", project: "empty", args: ["--values", '{"gravity":1800}'] });
ok(noGame.status === 400 && /no game/.test(noGame.out), `a project without a game: refused (${noGame.status} ${noGame.out.trim()})`);
const unknown = result(await job({ kind: "tune", project: "tune1", args: ["--values", '{"speed":2}'] }));
ok(unknown.exit === 1 && unknown.tune?.ok === false && /not one of this game's numbers/.test(unknown.tune.errors?.[0]), `a name the game lacks: the CLI says so, exit 1 (${unknown.tune?.errors?.[0]})`);
const link = result(await job({ kind: "tune", project: "tune2", args: ["--values", '{"gravity":1800}'] }));
ok(link.exit === 1 && link.tune?.ok === false && readFileSync(join(T, "secret.txt"), "utf8") === "not for the game\n", `tuning.json a symlink: not followed (${link.tune?.errors?.[0]})`);
ok(sh(dir, "git", "-c", "safe.directory=*", "rev-list", "--count", "HEAD").stdout.trim() === "2", "the refused jobs made no commit");

runner.kill("SIGTERM");
await new Promise((r) => setTimeout(r, 300));
console.log(failures ? `\n${failures} FAILED\n${log.slice(-1500)}` : "\nall passed");
process.exit(failures ? 1 : 0);
