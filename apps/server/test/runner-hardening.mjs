// Static check of the runner's isolation settings (security review 11-30), no Docker or Linux needed:
//   npm run test:hardening -w @typeplay/server
// Reads deploy/api/compose.yaml and runner/runner.mjs as text: the runner container keeps no capability beyond switching
// users, no new privileges, a process / memory / CPU cap, only the internal network, no secrets and no Docker socket; the
// signer stays offline and read-only; every key deploy.mjs copies to the server is one the runner refuses to start with;
// every job runs under prlimit (processes, no core files) with its disk counted, and the server never runs one without.
// What a running runner does is runner-isolation.mjs (root on Linux, e.g. WSL).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const compose = readFileSync(join(repo, "deploy", "api", "compose.yaml"), "utf8");
const runnerSrc = readFileSync(join(here, "..", "runner", "runner.mjs"), "utf8");
const deploySrc = readFileSync(join(repo, "deploy", "deploy.mjs"), "utf8");

/** One top-level block of the compose file (a service under `services:`, or `networks:`), comments dropped. */
function block(name, indent) {
  const lines = compose.split("\n");
  const start = lines.findIndex((l) => l === `${" ".repeat(indent)}${name}:`);
  if (start < 0) return "";
  const out = [];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() && !l.trim().startsWith("#") && l.search(/\S/) <= indent) break;
    if (!l.trim().startsWith("#")) out.push(l);
  }
  return out.join("\n");
}
const field = (b, key) => new RegExp(`^\\s+${key}:\\s*(.*)$`, "m").exec(b)?.[1]?.trim();
const list = (v) => (v ?? "").replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);

console.log("the runner container (deploy/api/compose.yaml)");
const runner = block("runner", 2);
ok(runner.length > 0, "found");
ok(list(field(runner, "cap_drop")).join() === "ALL", "cap_drop: [ALL]");
const allowedCaps = new Set(["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETUID", "SETGID", "KILL"]);
const caps = list(field(runner, "cap_add"));
ok(caps.every((c) => allowedCaps.has(c)), `cap_add only what switching users needs (${caps.join(", ")})`);
ok(list(field(runner, "security_opt")).includes("no-new-privileges:true"), "no-new-privileges (a setuid binary gives a job nothing)");
ok(!/seccomp[:=]unconfined|apparmor[:=]unconfined/.test(runner), "Docker's default seccomp and AppArmor profiles stay on");
ok(!/^\s+privileged:\s*true/m.test(runner), "not privileged");
ok(!/docker\.sock/.test(runner), "no Docker socket");
ok(!/^\s+(ports|env_file|network_mode|pid|ipc|userns_mode|devices):/m.test(runner), "no ports, env_file, host network / pid / ipc, userns_mode or devices");
ok(Number(field(runner, "pids_limit")) > 0 && Number(field(runner, "pids_limit")) <= 8192, `pids_limit ${field(runner, "pids_limit")}`);
ok(!!field(runner, "mem_limit") && field(runner, "mem_limit") === field(runner, "memswap_limit"), "mem_limit with no extra swap");
ok(Number(field(runner, "cpus")) > 0, `cpus ${field(runner, "cpus")}`);
ok(list(field(runner, "networks")).join() === "agents", "only the agents network");
ok(/^\s+internal:\s*true/m.test(block("agents", 2)), "the agents network is internal (no route out)");
const mounts = runner.split("\n").filter((l) => /^\s+- \.\/|^\s+- [a-z-]+:\//.test(l)).map((l) => l.trim().slice(2));
ok(mounts.every((m) => ["./data:/data", "./assets:/assets:ro", "runner-socket:/run/typeplay"].includes(m)), `mounts: ${mounts.join(", ")}`);

console.log("the signer: offline and read-only");
const signer = block("signer", 2);
ok(field(signer, "network_mode") === "none" && field(signer, "read_only") === "true" && list(field(signer, "cap_drop")).join() === "ALL", "network_mode none, read_only, cap_drop ALL");

console.log("caddy: no capability but binding 80/443, no new privileges (review 11-30, Left 10)");
const caddy = block("caddy", 2);
ok(caddy.length > 0, "found");
ok(list(field(caddy, "cap_drop")).join() === "ALL", "cap_drop: [ALL]");
ok(list(field(caddy, "cap_add")).join() === "NET_BIND_SERVICE", "cap_add: [NET_BIND_SERVICE] only");
ok(list(field(caddy, "security_opt")).includes("no-new-privileges:true"), "no-new-privileges");
ok(!/^\s+privileged:\s*true/m.test(caddy) && !/docker\.sock/.test(caddy), "not privileged, no Docker socket");

console.log("secrets: none reach the runner, and it refuses to start with any key the server holds");
const secretSrc = /^const SECRET = \/(.+)\/;$/m.exec(runnerSrc)?.[1];
ok(!!secretSrc, "runner.mjs has its SECRET pattern");
const SECRET = new RegExp(secretSrc ?? "$^");
const envBlock = (/^\s+environment:\n((?:\s{6}.*\n?)*)/m.exec(runner)?.[1] ?? "");
const runnerEnv = [...envBlock.matchAll(/^\s+([A-Z_][A-Z0-9_]*):/gm)].map((m) => m[1]);
ok(runnerEnv.length > 0 && runnerEnv.every((k) => !SECRET.test(k)), `the runner's environment holds no secret (${runnerEnv.length} names)`);
const apiKeys = [...(/const API_KEYS = \[([^\]]+)\]/.exec(deploySrc)?.[1] ?? "").matchAll(/"([A-Z0-9_]+)"/g)].map((m) => m[1]);
// The api.env names deploy.mjs writes besides API_KEYS (Paddle, notifications) and the heartbeat's own env file.
const others = ["PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET", "VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY", "TELEGRAM_BOT_TOKEN", "HEALTHCHECKS_PING_URL", "CLAUDE_CODE_OAUTH_TOKEN"];
const missed = [...apiKeys, ...others].filter((k) => !SECRET.test(k));
ok(apiKeys.length >= 8 && missed.length === 0, `every server key is refused (${apiKeys.length} from deploy.mjs + ${others.length} more)${missed.length ? `; not: ${missed.join(", ")}` : ""}`);

console.log("every job's limits (runner.mjs)");
ok(/\[`--nproc=\$\{MAX_PROCS\}`, '--core=0', '--'/.test(runnerSrc), "prlimit --nproc and --core=0 on every step");
ok(/TYPEPLAY_SERVER && !PRLIMIT\) die\(/.test(runnerSrc) && /TYPEPLAY_SERVER && !FIND\) die\(/.test(runnerSrc), "on the server it won't start without prlimit or find");
ok(/diskOf\(uid, \[dir, home, \.\.\.TMP_DIRS\]\)/.test(runnerSrc), "a job's disk is counted while it runs (game folder, home, temp folders)");
ok(/PASS_ENV = new Set\(\['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'AGENT_AUTH'\]\)/.test(runnerSrc), "only the run token, the proxy address and AGENT_AUTH pass from the API to a job");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
