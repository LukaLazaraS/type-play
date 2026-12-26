// A build our server killed is retried at the front of the line, at most twice (2026-12-04, Luka 2026-12-05; apps/server/
// README.md "The build queue"; docs/research/build-capacity-2026-11-07.md section 4), the retries' breaker (3 kills in 15
// min: retries off and HQ told once, until a clean finish), the line-growth alert to HQ and the queue's numbers in
// `admin stats`. On a database of its own (test/test-db.mjs) with an API of its own on a free port: one builder
// (MAX_RUNS=1), fake runs (AGENT_FAKE=1; INFRAKILL1 = the kernel kills the first attempt, INFRAKILL2 = every attempt,
// FAIL = the game's own failure, HOLD = keeps the builder until stopped), a mock HQ alert path.
//   npm run test:retry:e2e -w @typeplay/server        (after npm run build)
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import pg from "pg";
import sharp from "sharp";

import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
await useTestDatabase();
const { FAILED_TEXT, RETRY_TEXT } = await import("../dist/runs/runs.service.js");
const { EXPIRED_TEXT } = await import("../dist/runs/queue.service.js");
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const gitIn = (id, ...args) => spawnSync("git", args, { windowsHide: true, cwd: join(DATA, "projects", id), encoding: "utf8" }).stdout.trim();

// HQ's alert path, mocked: every text it is sent.
const alerts = [];
const hq = createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => {
    alerts.push(b);
    res.end("OK");
  });
});
await new Promise((r) => hq.listen(0, "127.0.0.1", r));
const env = {
  MAX_RUNS: "1", QUEUE_WAIT_MIN: "0.4", QUEUE_ALERT_MIN: "0.05", QUEUE_ALERT_EVERY_MIN: "60", BILLING_JOBS: "0",
  HQ_ALERT_URL: `http://127.0.0.1:${hq.address().port}/alert`,
  // No daily health report from a test API: started after 09:00 Tbilisi it would send one to the mock HQ and mark the
  // day sent in the PC's own <DATA_DIR>/health-report-sent (health-report.ts dueOnBoot).
  HEALTH_REPORT: "0",
};

async function spawnApi(port = null) {
  port ??= await freePort();
  const child = spawn(process.execPath, ["dist/main.js"], { cwd: here, env: { ...process.env, PORT: String(port), DEV_AUTH: "1", AGENT_FAKE: "1", ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  for (let i = 0; i < 180; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the test API exited: ${output.slice(-800)}`);
    const h = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") return { url: `http://127.0.0.1:${port}`, port, kill: () => child.kill(), output: () => output };
  }
  child.kill();
  throw new Error(`the test API did not start: ${output.split(String.fromCharCode(10)).filter((l) => /WARN|ERROR|rror/.test(l)).slice(-8).join(" | ")}`);
}

let api = await spawnApi();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
async function call(token, method, path, body) {
  const init = { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined };
  // Sent once more on a reset socket: the API closes an idle keep-alive socket after 5 s (an admin CLI call blocks here).
  const res = await fetch(api.url + path, init).catch((e) => (["ECONNRESET", "UND_ERR_SOCKET"].includes(e?.cause?.code) ? fetch(api.url + path, init) : Promise.reject(e)));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
/** The project's SSE events, collected (progress lines included). */
async function watch(token, id) {
  const ctrl = new AbortController();
  const res = await fetch(`${api.url}/projects/${id}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
  const events = [];
  (async () => {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          for (const line of buf.slice(0, i).split("\n")) if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)));
          buf = buf.slice(i + 2);
        }
      }
    } catch {
      /* closed */
    }
  })();
  return { events, close: () => ctrl.abort() };
}
const stamp = Date.now().toString(36);
const P = `dev:e2e-${stamp}-ra@test.local`;
const P2 = `dev:e2e-${stamp}-rb@test.local`;
const message = async (id) => (await db.query(`SELECT status, text, attempt, credits::float AS credits, "costUsd"::float AS cost, "startedAt", "finishedAt" FROM "Message" WHERE id = $1`, [id])).rows[0];
const charges = async (id) => (await db.query(`SELECT count(*)::int AS n, coalesce(sum(tenths), 0)::int AS tenths FROM "CreditEntry" WHERE "messageId" = $1`, [id])).rows[0];
/** Each game's owner (ended() reads the game's status as them). */
const owners = new Map();
/** Waits until the message's build has ended (done, failed or refused) AND its game is free again: the API frees the game
 * only after the row says done (assets.afterBuild, trimExport), and a message sent before that is refused as busy. */
async function ended(id, ms = 180_000) { // an upper bound: a busy PC slowed one fake attempt to 2 min (12-05)
  const t0 = Date.now();
  let m = null;
  for (; Date.now() - t0 < ms; await sleep(300)) {
    m = await message(id);
    if (m && !["queued", "running"].includes(m.status)) break;
  }
  if (!m || ["queued", "running"].includes(m.status)) return message(id);
  const { projectId } = (await db.query(`SELECT "projectId" FROM "Message" WHERE id = $1`, [id])).rows[0];
  for (; Date.now() - t0 < ms + 30_000; await sleep(300)) {
    const p = await call(owners.get(projectId), "GET", `/projects/${projectId}`);
    if (p.status !== 200 || !["running", "queued"].includes(p.body?.status)) break;
  }
  return m;
}
async function send(token, id, text) {
  const r = await call(token, "POST", `/projects/${id}/messages`, { text, model: "fast" });
  const mid = r.body?.messages?.at(-1)?.id;
  if (!mid) throw new Error(`sending "${text}" got no message: ${r.status} ${JSON.stringify(r.body)?.slice(0, 300)}`);
  return mid;
}
const breakerAlerts = () => alerts.filter((a) => a.startsWith("TypePlay builds: 3 runs killed by our server within 15 min")).length;
const lineAlerts = () => alerts.filter((a) => a.startsWith("TypePlay build line:"));

let g1 = null, g2 = null;
try {
  for (const t of [P, P2]) await call(t, "GET", "/me");
  for (const t of [P, P2]) ok(admin("plan", t.slice(4), "medium").status === 0 && admin("grant", t.slice(4), "40").status === 0, `${t.slice(4).split("@")[0]}: Medium + 40 credits`);
  g1 = (await call(P, "POST", "/projects", { prompt: "A maze game", model: "fast" })).body;
  owners.set(g1.id, P);
  ok((await ended(g1.messages.at(-1).id)).status === "done", "P's first game is built (v1)");

  console.log('the cap: killed on every attempt, it ends after 3 (2 retries) with the plain "try again" line, nothing charged');
  const before = (await call(P, "GET", `/projects/${g1.id}`)).body;
  const kill2 = await send(P, g1.id, "Add snow INFRAKILL2");
  const k2 = await ended(kill2);
  ok(k2.status === "failed" && k2.attempt === 3 && k2.text === FAILED_TEXT.busy, `failed after 3 attempts: "${k2.text}"`);
  ok(/killed by our server \(oom\): given up after 3 attempt\(s\)/.test(api.output()), "the API logged the give-up at the cap");
  ok(k2.credits === 0 && (await charges(kill2)).n === 0, "nothing charged (no ledger row)");
  const after = (await call(P, "GET", `/projects/${g1.id}`)).body;
  ok(after.currentVersion === before.currentVersion && gitIn(g1.id, "status", "--porcelain") === "", `the game is unchanged (v${after.currentVersion}, folder clean)`);

  console.log("the breaker: those 3 kills within 15 min turned retries off, HQ told once; a kill now is not retried");
  await sleep(300);
  ok(breakerAlerts() === 1, `one Telegram line to HQ (${breakerAlerts()})`);
  const kill3 = await send(P, g1.id, "Add hail INFRAKILL1");
  const k3 = await ended(kill3);
  ok(k3.status === "failed" && k3.attempt === 1 && k3.text === FAILED_TEXT.busy && k3.credits === 0 && (await charges(kill3)).n === 0, `not retried while open: attempt ${k3.attempt}, "${k3.text}", nothing charged`);
  ok(/given up after 1 attempt\(s\) \(retries off\)/.test(api.output()) && breakerAlerts() === 1, "logged as retries off, and still one alert");

  console.log("a game's own failure is never retried");
  const fail = await send(P, g1.id, "Add a boss FAIL");
  const f = await ended(fail);
  ok(f.status === "failed" && f.attempt === 1 && f.text === FAILED_TEXT.edit, `failed once, the usual text, attempt ${f.attempt}`);
  ok(!/retries are on again/.test(api.output()), "a game's own failure doesn't turn retries back on");

  console.log("a clean finish turns retries on again");
  const clean = await send(P, g1.id, "Add clouds");
  ok((await ended(clean)).status === "done" && /a run finished cleanly: retries are on again/.test(api.output()), "a build finished cleanly: retries on again");
  console.log("after it, a run the kernel kills (out of memory) is retried again: at the front of the line, charged once");
  const s1 = await watch(P, g1.id);
  const kill1 = await send(P, g1.id, "Add rain INFRAKILL1");
  await sleep(800);
  g2 = (await call(P2, "POST", "/projects", { prompt: "A racing game", model: "fast" })).body;
  owners.set(g2?.id, P2);
  ok(g2?.status === "queued", "another player's new game waits for the one builder");
  const k1 = await ended(kill1);
  const g2Msg = await ended(g2.messages.at(-1).id);
  ok(k1.status === "done" && k1.attempt === 2, `the change is built on its second attempt (${k1.status}, attempt ${k1.attempt})`);
  ok(g2Msg.status === "done" && new Date(g2Msg.startedAt) >= new Date(k1.finishedAt), "it went back to the FRONT: the waiting game started only after the retry had finished");
  const c1 = await charges(kill1);
  ok(c1.n === 1 && Math.abs(c1.tenths) === Math.round(k1.credits * 10) && k1.credits > 0, `charged once, for the attempt that delivered (${k1.credits} credits, ${c1.n} ledger row)`);
  const paid1 = (await db.query(`SELECT ("runSpec"->>'absorbedUsd')::float AS usd FROM "Message" WHERE id = $1`, [kill1])).rows[0].usd;
  ok(paid1 > 0 && paid1 < k1.cost, `what the killed attempt cost us is still on the message for the health report ($${paid1} of $${k1.cost})`);
  ok(s1.events.some((e) => e.type === "progress" && e.text === RETRY_TEXT), `the chat said so, in plain words: "${RETRY_TEXT}"`);
  // The words the chat shows (not ids: a random id can hold "gb").
  const said = s1.events.flatMap((e) => [e.text, e.message?.text]).filter(Boolean);
  ok(!said.some((t) => /\bGB\b|memory|server ran|build server/i.test(t)), `nothing technical in what the chat said (${said.length} lines)`);
  ok(/killed by our server \(oom\), back at the front of the line \(attempt 2\)/.test(api.output()), "the API logged the retry");
  ok(gitIn(g1.id, "status", "--porcelain") === "", "the game folder is clean (the killed attempt's half-written files were reset first)");
  s1.close();
  const putBack = api.output().split(`run ${g1.id}: killed by our server (oom), back at the front`).length - 1;
  ok(putBack === 3, `the API put back only killed runs below the cap with retries on (${putBack} lines: 2 + 1), never the failed one`);

  console.log("a change sent while the first build ends is a change to that game, never a second first build");
  {
    // The send reads the game (still without a version), then waits for its picture's row, which this test's lock holds until
    // the first build is over: the order of a send that lands within a few hundredths of a second of the end.
    const g3 = (await call(P2, "POST", "/projects", { prompt: "A bubble game", model: "fast" })).body;
    owners.set(g3.id, P2);
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } }).png().toBuffer();
    const up = await fetch(`${api.url}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${P2}`, "Content-Type": "image/png" }, body: png }).then((r) => r.json());
    await db.query("BEGIN");
    await db.query('LOCK TABLE "Attachment" IN ACCESS EXCLUSIVE MODE');
    const sent = call(P2, "POST", `/projects/${g3.id}/messages`, { text: "Make the sky red", model: "fast", images: [up.id] });
    await sleep(300);
    const early = (await db.query('SELECT "currentVersion" AS v FROM "Project" WHERE id = $1', [g3.id])).rows[0].v;
    for (let i = 0; i < 400 && !api.output().includes(`run ${g3.id} done: v1`); i++) await sleep(300);
    await db.query("COMMIT");
    const r = await sent;
    ok(early === null && r.status < 300, `sent before version 1, taken after it (${r.status})`);
    await ended(r.body.messages.at(-1).id);
    const kinds = (await db.query(`SELECT "runSpec"->>'kind' AS kind FROM "Message" WHERE "projectId" = $1 AND role = 'agent' ORDER BY "createdAt"`, [g3.id])).rows.map((x) => x.kind).join();
    ok(kinds === "new,edit", `the first build, then a change (${kinds})`);
    await call(P2, "DELETE", `/projects/${g3.id}`);
  }

  console.log("the line grows: one Telegram line to HQ, at most once an hour; a build that waits too long is counted");
  const hold = await send(P, g1.id, "Hold the builder HOLD");
  await sleep(500);
  const waiting = await send(P2, g2.id, "Add fog");
  await sleep(9_000); // past QUEUE_ALERT_MIN (3 s here), two looks of the queue
  ok(lineAlerts().length === 1 && /^TypePlay build line: 1 build waiting, the longest for \d+ min \(1 builders, MAX_RUNS\)/.test(lineAlerts()[0]), `one alert, with the line's length and the longest wait: "${lineAlerts()[0]?.slice(0, 110)}"`);
  const P3 = `dev:e2e-${stamp}-rc@test.local`; // a first build in the same line: no game yet that could be unchanged
  await call(P3, "GET", "/me");
  ok(admin("plan", P3.slice(4), "medium").status === 0 && admin("grant", P3.slice(4), "40").status === 0, "its player is on Medium too: a Free build's turn comes 10 min later");
  const firstWaiting = (await call(P3, "POST", "/projects", { prompt: "A kite game", model: "fast" })).body;
  owners.set(firstWaiting.id, P3);
  const w = await ended(waiting, 120_000); // QUEUE_WAIT_MIN 24 s after its turn + a dispatch tick (<= 30 s), on a busy PC
  ok(w.status === "failed" && w.text === EXPIRED_TEXT, `the waiting build left the line after QUEUE_WAIT_MIN (24 s here; ${w.status})`);
  const fw = await ended(firstWaiting.messages.at(-1).id, 120_000);
  ok(fw.status === "failed" && /waited too long/.test(fw.text) && !/unchanged/.test(fw.text), `a first build that waited too long: "${fw.text}"`);
  ok(lineAlerts().length === 1, `still one alert after ${Math.round(9 + 24)} s of a long line (at most once an hour)`);
  await call(P, "POST", `/projects/${g1.id}/cancel`);
  ok((await ended(hold)).status === "failed", "the held build is stopped");

  console.log("admin stats: the queue's numbers");
  const stats = admin("stats");
  const q = stats.stdout.split("== The build queue ==")[1] ?? "";
  ok(/waited too long \(left the line after QUEUE_WAIT_MIN, nothing charged\): 2\b/.test(q), "waited too long: 2");
  ok(/retried at the front of the line: 2 \(built 1, "too busy" 2\)/.test(q), `killed by our server and retried: 2 (built 1, "too busy" 2: the cap and the one with retries off)${/retried/.test(q) ? "" : ` (got: ${q.slice(0, 400)})`}`);

  console.log("Free: builds that charged nothing count against their own account, so one can't close Free for everyone");
  const F1 = `dev:e2e-${stamp}-fa@test.local`, F2 = `dev:e2e-${stamp}-fb@test.local`;
  const tries = [];
  for (let i = 0; i < 3; i++) {
    const r = await call(F1, "POST", "/projects", { prompt: `A maze game FAIL ASKUSD:0.5 ${i}`, model: "fast", ask: true });
    tries.push(r);
    if (r.status !== 201) break;
    owners.set(r.body.id, F1);
    await ended(r.body.messages.at(-1).id);
    await call(F1, "DELETE", `/projects/${r.body.id}`); // the game gone: its cost still counts
  }
  const last = tries.at(-1);
  ok(tries.length === 3 && last.status === 402 && last.body.error === "free_failed_limit" && /after 00:00 UTC/.test(last.body.message), `two failed builds of $0.52, then refused until midnight (${tries.map((r) => r.status)}: ${last.body?.message})`);
  const spendRows = async () => (await db.query(`SELECT count(*)::int AS n FROM "FreeFailedSpend" f JOIN "User" u ON u.id = f."userId" WHERE u.email = $1`, [F1.slice(4)])).rows[0].n;
  const f1 = (await call(F1, "GET", "/me")).body.id;
  const mine = (await call(F1, "GET", "/me/export")).body;
  const today = new Date().toISOString().slice(0, 10);
  ok(mine.unfinishedBuilds?.length >= 1 && mine.unfinishedBuilds.every((d) => d.day <= today) && Math.abs(mine.unfinishedBuilds.reduce((n, d) => n + d.usd, 0) - 1.04) < 0.05, `the account's file has it (${JSON.stringify(mine.unfinishedBuilds)}; ${await spendRows()} row(s))`);
  ok((await call(F1, "DELETE", "/me", { confirm: "DELETE" })).status === 200 && (await db.query(`SELECT count(*)::int AS n FROM "FreeFailedSpend" WHERE "userId" = $1`, [f1])).rows[0].n === 0, "and it goes when the account is closed");
  const other = await call(F2, "POST", "/projects", { prompt: "A racing game", model: "fast" });
  ok(other.status === 201, `another Free account still builds (${other.status})`);
  if (other.body?.id) {
    owners.set(other.body.id, F2);
    await ended(other.body.messages.at(-1).id);
    await call(F2, "DELETE", `/projects/${other.body.id}`);
  }

  console.log("streams: at most 10 a user, and none of a closed account's");
  const S = `dev:e2e-${stamp}-sa@test.local`;
  await call(S, "GET", "/me");
  /** The account's stream, with whether it has ended and what came last. */
  const listen = async () => {
    const s = { ended: false, text: "", ctrl: new AbortController() };
    const res = await fetch(`${api.url}/me/events`, { headers: { Authorization: `Bearer ${S}` }, signal: s.ctrl.signal });
    (async () => {
      const dec = new TextDecoder();
      for await (const c of res.body) s.text += dec.decode(c, { stream: true });
      s.ended = true;
    })().catch(() => {});
    return s;
  };
  const streams = [];
  for (let i = 0; i < 20; i++) streams.push(await listen());
  await sleep(1000);
  const gone = streams.map((s, i) => (s.ended ? i : -1)).filter((i) => i >= 0);
  ok(gone.join() === "0,1,2,3,4,5,6,7,8,9", `20 opened: the oldest 10 ended (${gone.join() || "none"})`);
  ok(streams.slice(0, 10).every((s) => /event: replaced\n\n$/.test(s.text)), "each told it was replaced");
  ok((await call(S, "DELETE", "/me", { confirm: "DELETE" })).status === 200, "the account closed");
  await sleep(1000);
  ok(streams.every((s) => s.ended), `its other streams end (${streams.filter((s) => !s.ended).length} still open)`);
  for (const s of streams) s.ctrl.abort();

  console.log("the same create sent twice makes one game");
  const H = `dev:e2e-${stamp}-ha@test.local`;
  await call(H, "GET", "/me");
  admin("plan", H.slice(4), "high");
  const twice = { prompt: "A tower game", model: "fast", key: "3f0c9a52-7a0e-4a55-9d0e-0a4c5b7f1e11" };
  const both = await Promise.all([call(H, "POST", "/projects", twice), call(H, "POST", "/projects", twice)]);
  const again = await call(H, "POST", "/projects", twice);
  const made = new Set([...both, again].map((r) => r.body?.id));
  ok([...both, again].every((r) => r.status === 201) && made.size === 1, `two at once and one after: one game (${[...both, again].map((r) => r.status)}, ${made.size} game(s))`);
  for (const r of [...both, again]) if (r.body?.id) owners.set(r.body.id, H);
  for (const r of [...both, again]) if (r.body?.messages) await ended(r.body.messages.at(-1).id);
  for (const gid of made) if (gid) await call(H, "DELETE", `/projects/${gid}`);
  // On a plan that builds one game at a time, the same create is not a second build either.
  const L = `dev:e2e-${stamp}-la@test.local`;
  await call(L, "GET", "/me");
  const five = await Promise.all(Array.from({ length: 5 }, () => call(L, "POST", "/projects", twice)));
  const one = new Set(five.map((r) => r.body?.id));
  ok(five.every((r) => r.status === 201) && one.size === 1, `five at once on the Free plan: the same game for each (${five.map((r) => r.status)}, ${one.size} game(s))`);
  for (const gid of one) if (gid) owners.set(gid, L);
  for (const r of five) if (r.body?.messages) await ended(r.body.messages.at(-1).id);
  for (const gid of one) if (gid) await call(L, "DELETE", `/projects/${gid}`);

  console.log("a restart in the middle of a build: back at the front twice, then interrupted");
  const held = await send(P, g1.id, "Add stars HOLD");
  await sleep(1500);
  api.kill(); // no shutdown hooks: as if the server died
  await sleep(1500);
  api = await spawnApi(api.port);
  await sleep(1500);
  const r1 = await message(held);
  ok(r1.status === "running" && r1.attempt === 2, `after the first restart it runs again (${r1.status}, attempt ${r1.attempt})`);
  api.kill();
  await sleep(1500);
  api = await spawnApi(api.port);
  await sleep(1500);
  const r3 = await message(held);
  ok(r3.status === "running" && r3.attempt === 3, `after the second restart it runs again (${r3.status}, attempt ${r3.attempt})`);
  api.kill();
  await sleep(1500);
  api = await spawnApi(api.port);
  const r2 = await ended(held, 10_000);
  ok(r2.status === "failed" && r2.attempt === 3 && r2.text === FAILED_TEXT.interrupted && r2.credits === 0, `after a third restart: interrupted, nothing charged ("${r2.text}")`);
  ok((await db.query(`SELECT count(*)::int AS n FROM "QueuedRun"`)).rows[0].n === 0, "database: the line is empty at the end");
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
} finally {
  // The games and their folders go (the database is this run's own and is made fresh the next time).
  for (const [t, g] of [[P, g1], [P2, g2]]) if (g?.id) await call(t, "DELETE", `/projects/${g.id}`).catch(() => {});
  api.kill();
  hq.close();
  await db.end();
}
if (failures) console.log(api.output().split("\n").slice(-30).join("\n"));
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
