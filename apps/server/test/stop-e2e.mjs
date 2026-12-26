// End-to-end test of what a Stop costs (2026-12-26, docs/pricing.md "The credit"), against APIs of its own with fake builds
// metered as on the live server: AGENT_AUTH=api and FAKE_METER=1, one model call a build through the key proxy to a mock
// Anthropic here, on a database of the run's own (test/test-db.mjs):
//   npm run build -w @typeplay/server && npm run test:stop:e2e -w @typeplay/server
// A paid plan: a stopped build is charged the AI it used (a finished call, one the Stop cut), once, never past what the
// account has, also when the Stop meets the end of the build, when a member's build is stopped by either of them or the
// member is removed, and when the game is deleted; nothing for a Stop before any AI, in the line, or a build that failed
// or was refused by itself. Free: nothing, counted toward the account's day.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import pg from "pg";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
{
  const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
  const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
  process.env.SUPABASE_URL ||= pick("supabase:url");
  process.env.SUPABASE_PUBLISHABLE_KEY ||= pick("supabase:publishableKey");
}
await useTestDatabase();
const { usageCostUsd } = await import("../dist/credits/prices.js");
const { creditsForUsd } = await import("../dist/credits/credits.js");
const stamp = Date.now().toString(36);
const who = (name) => `dev:stop-${stamp}-${name}@test.local`;
const emailOf = (t) => t.slice(4);
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

// The mock Anthropic: a plain call answers with as many output tokens as it asked for; a streamed one says its input
// (the same number) and then never ends, until the caller hangs up.
let hangups = 0;
const upstream = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const { max_tokens: n, stream } = JSON.parse(body);
    const usage = (input, output) => ({ input_tokens: input, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
    if (stream) {
      res.on("close", () => hangups++);
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "msg_e2e", type: "message", role: "assistant", content: [], usage: usage(n, 1) } })}\n\n`);
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_e2e", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], usage: usage(0, n) }));
  });
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));

let api = null;
async function startApi(extra = {}) {
  const port = await freePort();
  const proxyPort = await freePort();
  const child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: {
      ...process.env,
      PORT: String(port),
      DEV_AUTH: "1",
      AGENT_FAKE: "1",
      AGENT_AUTH: "api",
      ANTHROPIC_API_KEY: "sk-ant-api-e2e-only",
      ANTHROPIC_UPSTREAM: `http://127.0.0.1:${upstream.address().port}`,
      KEY_PROXY_PORT: String(proxyPort),
      KEY_PROXY_URL: `http://127.0.0.1:${proxyPort}`,
      FAKE_METER: "1",
      BILLING_JOBS: "0",
      BETA_INVITE_ONLY: "",
      HEALTH_REPORT: "0",
      HQ_ALERT_URL: "",
      MAX_RUNS: "8",
      ...extra,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  child.stdout.on("data", (d) => (log = (log + d).slice(-30_000)));
  child.stderr.on("data", (d) => (log = (log + d).slice(-30_000)));
  const url = `http://127.0.0.1:${port}`;
  api = {
    url,
    log: () => log,
    stop: async () => {
      child.kill();
      await new Promise((r) => (child.exitCode !== null || child.signalCode !== null ? r() : child.once("exit", r)));
    },
  };
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (child.exitCode !== null) break;
    if ((await fetch(`${url}/health`).then((r) => r.json()).catch(() => null))?.agent === "fake") return;
  }
  throw new Error(`the test API did not start: ${log.slice(-1500)}`);
}
async function call(token, method, path, body) {
  const send = () =>
    fetch(api.url + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const res = await send().catch((e) => (e?.cause?.code === "ECONNRESET" || e?.cause?.code === "UND_ERR_SOCKET" ? send() : Promise.reject(e)));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
/** The game once nothing builds on it any more. */
async function settled(token, id) {
  for (let i = 0; i < 150; i++) {
    const p = (await call(token, "GET", `/projects/${id}`)).body;
    if (p?.status === "idle" && !["running", "queued"].includes(p.messages?.at(-1)?.status)) return p;
    await sleep(300);
  }
  throw new Error(`${id} never finished`);
}
const balance = async (token) => (await call(token, "GET", "/me")).body.credits.available;
const tenths = (n) => Math.round(n * 10);
const usage = async (token) => (await call(token, "GET", "/me/usage?limit=100")).body.entries.filter((e) => e.kind === "charge");
async function newGame(token, prompt) {
  const r = await call(token, "POST", "/projects", { prompt, model: "fast" });
  if (r.status !== 201) throw new Error(`new game: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function change(token, id, text) {
  const r = await call(token, "POST", `/projects/${id}/messages`, { text, model: "fast" });
  if (r.status !== 201) throw new Error(`change: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function letIn(by, id, token) {
  await call(token, "GET", "/me");
  const made = await call(by, "POST", `/projects/${id}/invites`, { email: emailOf(token) });
  const r = await call(token, "POST", `/invites/${made.body.invite.id}/accept`);
  if (r.status !== 200) throw new Error(`accept: ${r.status} ${JSON.stringify(r.body)}`);
}
/** An account on Medium with this many credits. */
async function paid(name, credits) {
  const t = who(name);
  await call(t, "GET", "/me");
  if (admin("plan", emailOf(t), "medium").status !== 0 || admin("grant", emailOf(t), String(credits)).status !== 0) throw new Error(`plan ${name}`);
  return t;
}
const OUT = 600_000; // Haiku output tokens: $0.30, 5 credits
const used = creditsForUsd(usageCostUsd("haiku", { input: 0, output: OUT, cacheWrite: 0, cacheRead: 0 }));
const IN = 300_000; // cut mid-answer: 2.6 credits
const HUGE = 3_000_000; // cut mid-answer: 25.1 credits, past the cap of a new Fast game (3 times the 8 it holds)
const usedCut = creditsForUsd(usageCostUsd("haiku", { input: IN, output: 1, cacheWrite: 0, cacheRead: 0 }));
const said = (n) => `The AI it used until then cost ${n} credit${n === 1 ? "" : "s"}.`;

try {
  await startApi();
  const [A, B, C, D, O] = [await paid("mid", 200), await paid("cut", 100), await paid("little", 2), await paid("end", 100), await paid("owner", 100)];
  const E = who("editor"); // Free: the owner's plan rules
  const F = who("free");
  await call(F, "GET", "/me");

  await Promise.all([
    (async () => {
      const before = await balance(A);
      const g = await newGame(A, `METER:${OUT} A runner I stop LONG`);
      ok(g.messages.at(-1).stopPays === true, "a paid plan's build says that its Stop is charged (stopPays)");
      await sleep(1500);
      const [r1, r2] = await Promise.all([call(A, "POST", `/projects/${g.id}/cancel`), call(A, "POST", `/projects/${g.id}/cancel`)]);
      const p = await settled(A, g.id);
      const m = p.messages.at(-1);
      ok(r1.status === 200 && r2.status === 200, "Stop, pressed twice at once: 200 both");
      ok(m.status === "failed" && m.stopped && m.credits === used && m.text === `Stopped. ${said(used)}` && !m.stopPays, `a Stop on Medium: ${m.credits} credits (the metered $0.30), "${m.text}"`);
      ok(p.currentVersion == null && !p.buildId, "…no version");
      ok(tenths(before) - tenths(await balance(A)) === tenths(used), `…the balance down by ${used}, once`);
      const lines = await usage(A);
      ok(lines.length === 1 && lines[0].amount === -used && lines[0].what === "New game on Fast, stopped" && /A runner I stop/.test(lines[0].prompt ?? ""), `…one line in the credit history: "${lines[0]?.what}", ${lines[0]?.amount}, with its request`);

      const none = await newGame(A, "A runner stopped before any AI LONG");
      await sleep(400);
      await call(A, "POST", `/projects/${none.id}/cancel`);
      const n = (await settled(A, none.id)).messages.at(-1);
      ok(n.credits === 0 && n.stopped && n.text === "Stopped. Nothing was charged.", `a Stop before any AI ran: 0 credits, "${n.text}"`);

      for (const [word, what, state] of [["FAIL", "a build that fails by itself", "failed"], ["REFUSED", "a build the model refuses", "refused"]]) {
        const f = await newGame(A, `METER:${OUT} ${word} one`);
        const fm = (await settled(A, f.id)).messages.at(-1);
        await call(A, "POST", `/projects/${f.id}/cancel`);
        const again = (await call(A, "GET", `/projects/${f.id}`)).body.messages.at(-1);
        ok(fm.status === state && fm.credits === 0 && !fm.stopped && again.credits === 0 && !again.stopped, `${what} on a paid plan: 0 credits, a Stop after it changes nothing`);
      }

      const at = await balance(A);
      const gone = await newGame(A, `METER:${OUT} A runner I delete LONG`);
      await sleep(1500);
      ok((await call(A, "DELETE", `/projects/${gone.id}`)).status === 200, "a game deleted while its build runs: 200");
      ok(tenths(at) - tenths(await balance(A)) === tenths(used), `…charged as a Stop: ${used}`);
      const deleted = (await usage(A))[0];
      ok(deleted?.gameDeleted && deleted.amount === -used, `…its line stays in the history (${deleted?.amount}, a game you deleted)`);
    })(),
    (async () => {
      const before = await balance(B);
      const g = await newGame(B, `METER:${IN} HANG A runner stopped while the AI answers LONG`);
      await sleep(1500);
      const t0 = Date.now();
      await call(B, "POST", `/projects/${g.id}/cancel`);
      const took = Date.now() - t0;
      const m = (await settled(B, g.id)).messages.at(-1);
      ok(hangups >= 1 && m.credits === usedCut && tenths(before) - tenths(await balance(B)) === tenths(usedCut), `a Stop in the middle of an AI answer: the call is cut and counted, ${m.credits} credits`);
      ok(took < 5_000, `…and the Stop doesn't wait for it (${took} ms)`);
      const left = await balance(B);
      const big = await newGame(B, `METER:${HUGE} HANG A runner past its cap LONG`);
      await sleep(1500);
      await call(B, "POST", `/projects/${big.id}/cancel`);
      const capped = (await settled(B, big.id)).messages.at(-1).credits;
      ok(capped === 24 && tenths(left) - tenths(await balance(B)) === 240, `a Stop past the run's own cap: ${capped} credits, not the 25.1 it used`);
    })(),
    (async () => {
      const has = await balance(C); // the 20 of its first (Free) month and the 2 granted
      const g = await newGame(C, `METER:${HUGE} HANG A runner with few credits LONG`);
      await sleep(1500);
      await call(C, "POST", `/projects/${g.id}/cancel`);
      const m = (await settled(C, g.id)).messages.at(-1);
      ok(has === 22 && m.credits === has && (await balance(C)) === 0, `an account with ${has} credits: charged ${m.credits}, never below 0`);
    })(),
    (async () => {
      const g = await newGame(D, "A runner to change");
      await settled(D, g.id);
      const before = await balance(D);
      const lines = (await usage(D)).length;
      await change(D, g.id, "SLOW make it night");
      // The agent ends after ~5.3 s, then the slow publish takes 3 s: the Stop lands in it.
      await sleep(6_800);
      const running = (await call(D, "GET", `/projects/${g.id}`)).body.status;
      await call(D, "POST", `/projects/${g.id}/cancel`);
      const p = await settled(D, g.id);
      const m = p.messages.at(-1);
      ok(running === "running" && p.currentVersion === 1 && m.status === "failed" && m.credits === 1.7 && m.text === `Stopped. Your game is unchanged. ${said(1.7)}`, `a Stop as the build ends: no new version, what the finished change costs (${m.credits}), "${m.text}"`);
      ok(tenths(before) - tenths(await balance(D)) === 17 && (await usage(D)).length === lines + 1, "…charged once");
      await change(D, g.id, "Make it day");
      const done = (await settled(D, g.id)).messages.at(-1);
      await call(D, "POST", `/projects/${g.id}/cancel`);
      ok(done.status === "done" && done.credits === 1.7 && (await usage(D)).length === lines + 2, "a Stop after the build ended: the finished change, charged once");
      ok((await usage(D))[1].what === "Change on Fast, stopped", `the history: "${(await usage(D))[1].what}"`);
    })(),
    (async () => {
      const g = await newGame(O, "A runner we build together");
      await settled(O, g.id);
      await letIn(O, g.id, E);
      const free = await balance(E);
      let before = await balance(O);
      const stopBy = async (token, what) => {
        const sent = await change(E, g.id, `METER:${OUT} ${what} LONG`);
        const seen = sent.messages.at(-1).stopPays;
        await sleep(1500);
        await call(token, "POST", `/projects/${g.id}/cancel`);
        const m = (await settled(O, g.id)).messages.at(-1);
        const now = await balance(O);
        ok(seen === true && m.credits === used && tenths(before) - tenths(now) === tenths(used), `${what}: the owner is charged ${m.credits}`);
        before = now;
      };
      await stopBy(E, "a member stops their own build");
      await stopBy(O, "the owner stops a member's build");
      ok((await balance(E)) === free, "…the member (on Free) pays nothing");
      await change(E, g.id, `METER:${OUT} a change as I am removed LONG`);
      await sleep(1500);
      ok((await call(O, "DELETE", `/projects/${g.id}/members/dev-${emailOf(E).replace(/[^a-z0-9]+/g, "-")}`)).status === 200, "the member is removed while their change builds");
      const m = (await settled(O, g.id)).messages.at(-1);
      ok(m.stopped && m.credits === used && tenths(before) - tenths(await balance(O)) === tenths(used), `…it stops, the owner is charged ${m.credits}`);
      const line = (await usage(O))[0];
      ok(line.what === "Change on Fast, stopped" && line.by === emailOf(E).split("@")[0], `…the owner's history says whose it was ("${line.what}", ${line.by})`);
    })(),
    (async () => {
      const before = await balance(F);
      const g = await newGame(F, `METER:${OUT} A free runner I stop LONG`);
      ok(g.messages.at(-1).stopPays === undefined, "a Free build doesn't say its Stop is charged");
      await sleep(1500);
      await call(F, "POST", `/projects/${g.id}/cancel`);
      const m = (await settled(F, g.id)).messages.at(-1);
      ok(m.credits === 0 && m.stopped && m.text === "Stopped. Nothing was charged." && (await balance(F)) === before, "a Stop on Free: nothing charged");
      const failed = (await db.query(`SELECT f.usd::float AS usd FROM "FreeFailedSpend" f JOIN "User" u ON u.id = f."userId" WHERE u.email = $1`, [emailOf(F)])).rows[0]?.usd;
      ok(Math.abs(failed - 0.3) < 1e-6, `…and its $${failed} counts for the account's day of unfinished builds`);
    })(),
  ]);

  console.log("a Stop in the line (one builder)");
  await api.stop();
  await startApi({ MAX_RUNS: "1" });
  const busy = await newGame(A, "A runner that holds the builder LONG");
  const before = await balance(D);
  const waiting = await newGame(D, `METER:${OUT} A runner that waits`);
  ok(waiting.status === "queued", "a second build waits its turn");
  await call(D, "POST", `/projects/${waiting.id}/cancel`);
  const w = (await settled(D, waiting.id)).messages.at(-1);
  ok(w.credits === 0 && w.stopped && w.text === "Stopped. Nothing was charged." && (await balance(D)) === before, "stopped in the line on a paid plan: 0 credits");
  await call(A, "POST", `/projects/${busy.id}/cancel`);
  await settled(A, busy.id);

  const audit = admin("audit");
  ok(audit.status === 0 && /^ok:/m.test(audit.stdout), "the ledger's invariants hold (admin audit)");
  for (const t of [A, B, C, D, O, E, F]) await call(t, "DELETE", "/me", { confirm: "DELETE" });
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
  console.log(api?.log().slice(-3000));
} finally {
  await api?.stop();
  upstream.closeAllConnections();
  upstream.close();
  await db.end().catch(() => {});
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
