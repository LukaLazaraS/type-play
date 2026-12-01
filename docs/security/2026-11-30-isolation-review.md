# In-house isolation review of the build runner (2026-11-30)

Asked by `docs/parked.md` row 15 before the open launch: can one user's build (the agent's own shell, or the game code
it runs: Godot `@tool` scripts, git hooks, the check's browser) reach another user's work, our keys, the host, the
network, or more resources than its limits? Done in-house by HQ (job `typeplay-isolation-review-20261130`): the code
and the deploy files as written in the repo, plus harmless read-only probes against `runner.mjs` started as root in
WSL with temporary folders (the runner test that was stopped twice on 10-18/10-19 ran this time). Container settings
(capabilities, networks, seccomp) can't be probed without Docker on this PC: those are **read from config**. Nothing
was run against the live server, the live database or the real Anthropic API. This is not an outside review.

## Risk call for open sign-up

**Acceptable for open sign-up, with the fixes below shipped in Part 2's deploy.** No path was found by which one user
reaches another's games or our keys short of a Linux kernel exploit (shared kernel, one shared runner container). The
largest open risk is money, not isolation: a run has no dollar cap at the key proxy (finding 1). Metric served: no
user can reach another's work or our keys.

## The five questions

| | Question | Verdict | How checked |
|---|---|---|---|
| a | Another user's project files or builds | **holds** (gap only via a kernel exploit) | probe + code |
| b | Our API keys or any server secret | **holds** | probe + code |
| c | The host or other containers | **holds by config**; weaker than the market (below) | config + probe of a job's capabilities |
| d | The network beyond what it needs | **gap fixed** (model API side tools); **gap left** (the whole REST API is reachable) | config + code |
| e | More CPU, RAM, disk, processes or time | **two gaps fixed** (disk, core dumps); no per-job RAM/CPU cap | probe + code |

### (a) Other users' files and builds: holds
- Each job runs as a throwaway user (uid 10001+N) owning only its own game folder. `/data` and `/data/projects` are
  0711 (`apps/server/runner/runner.mjs:117`), the API's folders 0700 (`:124`), and a game folder between jobs is uid
  1000, mode 0700 (`:650`). **Probe:** listing `/data`, `projects`, another game's folder and its file, `agent-logs`,
  `attachments`, `logs` all gave EACCES; after the job no process of the slot user was left and the home was wiped.
- The check's browser takes commands over a pipe, not a port (`packages/agent/tools/web.mjs:176`); its file server
  answers only under a random token on 127.0.0.1 (`web.mjs:44`).
- Gap (structural): all users share one container and the server's kernel; a kernel exploit gives root there, which
  reads every game, attachment, log and signed build in `/data` (still no secrets: they are in the api container).
- Low: other jobs see a running job's project id (`/proc/<pid>/cmdline` shows `--dir /data/projects/<id>`); the id
  opens nothing. Files a job puts in the shared `/tmp` are readable by jobs running at the same time (`TMPDIR` points
  to the job's home, so little goes there; unverified). Each job appends to the shared `/data/agent-logs`, so a
  player can plant text there: treat it as untrusted data when the Builder reads it.

### (b) Keys and secrets: holds
- The runner service has no `env_file` and no secret in its environment (`deploy/api/compose.yaml:101-116`); it
  refuses to start with a secret name present. **Probe:** with `DATABASE_URL` set it exits 1.
- Only `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` (the run's token) and `AGENT_AUTH` pass from the API to a job
  (`runner.mjs:79`). **Probe:** a `DATABASE_URL` in the job's env was dropped.
- **Probe:** `/proc/<runner>/environ` and `/proc/1/environ` give EACCES; other runs' tokens sit behind the same
  protection. The real key exists only in the api container's proxy; a run token works only during its run, only for
  `/v1/messages` (+ `count_tokens`), only for its model family plus Haiku (`apps/server/src/runs/key-proxy.ts:216`).
- The image build folder (`deploy/.build-api`) holds no `.env` or key file; `deploy/deploy.mjs:44` copies only named keys.

### (c) Host and other containers: holds by config
- Read from config: `cap_drop: [ALL]` with only CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID, KILL added back
  (`compose.yaml:128-129`), `no-new-privileges` (`:130`), not privileged, no Docker socket, no host network/pid/ipc,
  Docker's default seccomp and AppArmor left on (AppArmor being active on the server: unverified).
- **Probe:** a job has no capabilities at all (CapEff/CapPrm 0).
- Short of the market: the runner's root is the server's root (no user-namespace remap, no rootless Docker), the root
  filesystem is writable, Chromium runs with `--no-sandbox` (`runner.mjs:553`), one shared kernel.

### (d) Network: one gap fixed, one left
- Read from config: the `agents` network is `internal: true` (`compose.yaml:210-211`): no internet, no cloud
  metadata address (169.254.169.254), no database (Supabase is outside). Unverified on the live server.
- **Fixed:** the key proxy passed the request body through untouched, so a run's shell could ask Anthropic to search
  or fetch the web, run code, attach MCP servers, start a container, or use fast mode (twice the price): a way to the
  internet and past the meter. Now 403 (`key-proxy.ts:56-73`, `:274`). The game agent's own 7 tools
  (`packages/agent/tools/isolated.mjs:5`) include none of these, so builds are unaffected.
- **Left:** the api container listens on 0.0.0.0 (`compose.yaml:30, 35`), so a job reaches the whole REST API on
  `api:3002`, not just the proxy: its public routes, floods that skip Cloudflare, and a `CF-Connecting-IP` header it
  can set. Signed-in routes still need a user's token.
- Unverified: Claude Code knows the advisor tool and server-side fallbacks (`advisor-tool-2026-03-01`,
  `server-side-fallback-2026-07-01` in its binary), which could run a model family other than the run's. Not blocked,
  so builds don't break; see finding 5.

### (e) Resources: partly holds, two gaps fixed
- Holds: 512 processes per job (**probe:** "Max processes 512"), 4096 for the container (`compose.yaml:125`); a time
  limit per job kind (`runner.mjs:49`); output lines cut at 64 KB, 50 MB per job (`:96`); game folder 512 MB (`:86`);
  the runner as a whole 3 vCPU and 5.5 GB (`compose.yaml:122-123`), so the API is never starved.
- **Fixed:** disk was unlimited while a job ran (a job could fill the server's disk until its time limit). Now
  counted every 10 s, every file at least 4 KB, and the job stopped past 4 GB (`RUNNER_MAX_JOB_DISK_MB`,
  `RUNNER_DISK_CHECK_MS`). **Probe:** 64 MB written against a 16 MB test limit, stopped in 0.5 s.
- **Fixed:** core dumps off (`prlimit --core=0`).
- Left: no RAM or CPU cap per job (one run can slow or OOM-fail another run, not the API).

## Compared with hosted code runners

Hosted runners (Cloud Run, Lambda, Fly, e2b) give each run its own kernel boundary (gVisor or a Firecracker microVM)
plus hardened Docker: no-new-privileges, `cap_drop ALL`, read-only root, no secrets in env, egress allow-list,
per-run pids/memory/disk limits.

- We meet: no-new-privileges, `cap_drop ALL` (jobs end with no capabilities), no secrets in the runner, the key behind
  a proxy with short-lived per-run tokens, no internet, per-job process limit, container memory and pids caps.
- We fall short: one container for all users, separated by uid only; container root = server root; writable root
  filesystem; no egress allow-list inside the network (the whole REST API is reachable); no per-job CPU/RAM/IO
  cgroup; disk is a stop, not a quota; Chromium without its sandbox; `/proc` not hidden between jobs.

## Fixed in this review (not deployed: ships with the open launch Part 2 deploy)

1. `apps/server/src/runs/key-proxy.ts` `refusedFeature()`: 403 for web search, web fetch, code execution, MCP,
   containers and fast mode. `npm run test:proxy` (8 new checks): all passed.
2. `apps/server/runner/runner.mjs`: the disk stop (`diskOf()` and a watcher; default 4 GB, every 10 s).
3. `runner.mjs`: no core dumps (`--core=0`).
4. `runner.mjs`: fails closed on the server (`TYPEPLAY_SERVER`) when `prlimit` or `find` is missing; before, a missing
   `prlimit` silently ran jobs without the process limit.
5. `runner.mjs`: the secret check also refuses `VAPID_*`, `TELEGRAM_*`, `HEALTHCHECKS_*`; temp cleanup also covers
   `/run/lock`.

New tests: `apps/server/test/runner-hardening.mjs` (`npm run test:hardening`, any OS: the compose file's and runner's
limits, and every key `deploy.mjs` copies is one the runner refuses; 22 checks, all passed) and
`apps/server/test/runner-isolation.mjs` (`npm run test:runner`, root on Linux/WSL: the isolation probe plus the disk
stop; 27 checks, all passed in WSL). `npm run check`: 5 of 5 tasks successful.

Before the deploy: one real Android export (`npm run test:android:real`) to confirm a real build stays under the 4 GB
disk stop (its home is about 2 GB per `apps/server/README.md`).

## Left, highest risk first (each with its fix)

1. **Fixed 2026-12-01 (not deployed): a dollar limit per run at the key proxy.** Each run token has a `maxUsd`: 3× the
   run's hold (at least 5 credits) or the user's credits left, the smaller (`credits.ts` `runLimitUsd`, read again at the limit); a call past
   it is a 400 Claude Code won't retry, never forwarded; the run stops, its game unchanged, charged for its work
   (`runs.service.ts` `fail`, FAILED_TEXT.limit). Calls in flight reserve their worst case (`reserveUsd`), so a run ends
   at most one call past its limit. Every run's charge is capped at that and at what the user has (no debt from
   a run). `npm run test:proxy` (the limit's checks).
   Left: no e2e drives a real capped run through `fail()` (proxy unit tests and the type-check cover it). Seam for
   open launch Part 2: the charge cap (`cappedCharge`, `ledger.availableTenthsIn`) sits in every charge path of
   `runs.service.ts`; a billing change there builds on it.
2. **One shared container and kernel; runner root = server root.** Fix: `runtime: runsc` (gVisor) for the runner, or a
   container/microVM per run; Godot and headless Chromium need a test under gVisor first.
3. **The whole REST API is reachable from jobs.** Fix: fixed addresses per network (compose `ipam`), bind 3002 to the
   web network only and the proxy to the agents network only; trust `CF-Connecting-IP` only from Caddy.
4. **No RAM/CPU cap per job.** Fix: a cgroup per job, or per-run containers (item 2 gives it).
5. **Advisor/fallbacks may run another model family** (unverified). Fix: log one real request body, then refuse
   `tools[].model` / `fallbacks[]` outside the run's families.
6. **The disk stop is a bound, not a quota** (up to ~24 GB across 6 jobs, 10 s between counts). Fix: XFS project
   quotas or a size-limited disk per slot.
7. **Writable root filesystem.** Fix: `read_only: true`, a size-limited tmpfs for `/tmp`, a volume for `/home/runs`.
8. **`/proc` not hidden between jobs** (project ids visible). Fix: gVisor or per-run containers.
9. **Planted text in `agent-logs`.** Fix: the Builder reads those files as untrusted data.
10. **Fixed 2026-12-01 (not deployed):** the `caddy` service has `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]` and
   `no-new-privileges`; the same image with those settings served HTTP and internal TLS on fresh volumes (Docker in
   WSL); `npm run test:hardening` checks the lines.

## What only Luka decides

Whether this in-house review is enough for the open launch or an outside reviewer is still wanted (parked row 15).
