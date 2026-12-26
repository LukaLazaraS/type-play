// End-to-end test of the Free plan's first day (2026-12-26, docs/pricing.md "The free plan"): 10 credits on the account's
// first day (UTC), 5 a day after it, 20 a month; no second first day for an email that closed an account in the last 90
// days; the $20 a day of all Free use stops a first-day account too. Its own API with fake builds on a database of the
// run's own (test/test-db.mjs):
//   npm run build -w @typeplay/server && npm run test:firstday:e2e -w @typeplay/server
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
const { emailHash } = await import("../dist/auth/tombstone.js");
const stamp = Date.now().toString(36);
const who = (name) => `dev:day-${stamp}-${name}@test.local`;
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
const TODAY = `date_trunc('day', now() AT TIME ZONE 'UTC')`;
/** The account signed up at this moment (SQL). */
const signedUp = (t, at) => db.query(`UPDATE "User" SET "createdAt" = ${at} WHERE email = $1`, [emailOf(t)]);

const port = await freePort();
const url = `http://127.0.0.1:${port}`;
let log = "";
const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, PORT: String(port), KEY_PROXY_PORT: String(await freePort()), DEV_AUTH: "1", AGENT_FAKE: "1", AGENT_AUTH: "max", BILLING_JOBS: "0", BETA_INVITE_ONLY: "", HEALTH_REPORT: "0", HQ_ALERT_URL: "", MAX_RUNS: "8" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (log = (log + d).slice(-30_000)));

async function call(token, method, path, body) {
  const send = () =>
    fetch(url + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  // The server closes idle keep-alive sockets after 5 s: a request that picks one up just then is sent again once.
  const res = await send().catch((e) => (e?.cause?.code === "ECONNRESET" || e?.cause?.code === "UND_ERR_SOCKET" ? send() : Promise.reject(e)));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const credits = async (token) => (await call(token, "GET", "/me")).body.credits;
const game = (token, prompt) => call(token, "POST", "/projects", { prompt, model: "fast" });
/** A Fast new game of about this many credits (the fake's $0.10 and CHECKUSD), built to its end: its charge. */
async function build(token, n) {
  const r = await game(token, `A runner CHECKUSD:${(n * 0.06 - 0.1).toFixed(3)}`);
  if (r.status !== 201) return { refused: r.body };
  for (let i = 0; i < 150; i++) {
    await sleep(300);
    const p = (await call(token, "GET", `/projects/${r.body.id}`)).body;
    if (p.status === "idle") return { id: r.body.id, charged: p.messages.at(-1).credits };
  }
  throw new Error(`${r.body.id} never finished`);
}

try {
  for (let i = 0; i < 240; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error("the test API did not start");
    if ((await fetch(`${url}/health`).then((r) => r.json()).catch(() => null))?.agent === "fake") break;
  }
  const [A, B, C, D, E, P] = ["new", "yesterday", "again", "longago", "paused", "paid"].map(who);

  await Promise.all([
    (async () => {
      const at = await credits(A);
      ok(at.available === 20 && at.todayLeft === 10 && at.todayLimit === 10, `a new account: ${at.available} credits, ${at.todayLeft} of ${at.todayLimit} today`);
      const one = await build(A, 5);
      const mid = await credits(A);
      ok(one.charged === 5 && mid.todayLeft === 5 && mid.available === 15, `one Fast game of 5 credits: ${mid.todayLeft} left today (a day of 5 would be used up)`);
      const two = await build(A, 4);
      const left = await credits(A);
      ok(two.charged === 4 && left.todayLeft === 1, "a second one builds too: 1 left today");
      const third = await game(A, "A third runner");
      ok(third.status === 402 && third.body.error === "daily_limit" && third.body.message === "Not enough of today's 10 free credits left for this (1 left; it needs at least 3). More tomorrow.", `a third: 402, "${third.body.message}"`);
      const change = await call(A, "POST", `/projects/${two.id}/messages`, { text: "Make it night", model: "fast" });
      ok(change.status === 201, "a change still fits in the last credit");
      for (let i = 0; i < 100 && (await call(A, "GET", `/projects/${two.id}`)).body.status !== "idle"; i++) await sleep(300);
      const end = await credits(A);
      const over = await call(A, "POST", `/projects/${two.id}/messages`, { text: "Make it day", model: "fast" });
      ok(end.todayLeft === 0 && end.available === 9.3 && over.status === 402 && over.body.message === "You've used today's 10 free credits. More tomorrow.", `then: "${over.body.message}", ${end.available} of the month left`);
      const stats = admin("stats").stdout;
      const mine = stats.slice(stats.lastIndexOf(emailOf(A))).split("\n").slice(0, 4).join("\n"); // its place in the Free part, after the accounts
      ok(/a day's most 10\.7; days out of the day's credits 1, days too short for a new game 1/.test(mine), "admin stats: its first day counted as a day of 10");
      // The next day: the same account, the day's charges and the sign-up a day earlier.
      await db.query(`UPDATE "CreditEntry" SET "createdAt" = "createdAt" - interval '1 day' WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)`, [emailOf(A)]);
      await signedUp(A, `"createdAt" - interval '1 day'`);
      const next = await credits(A);
      ok(next.todayLeft === 5 && next.todayLimit === 5 && next.available === 9.3, `the day after: ${next.todayLeft} of ${next.todayLimit} today, the month goes on (${next.available})`);
    })(),
    (async () => {
      await credits(B);
      await signedUp(B, TODAY);
      ok((await credits(B)).todayLimit === 10, "signed up at 00:00 UTC today: its first day");
      await signedUp(B, `${TODAY} - interval '1 millisecond'`);
      const c = await credits(B);
      ok(c.todayLimit === 5 && c.todayLeft === 5, "signed up a millisecond before 00:00 UTC: its second day, 5");
      await build(B, 5);
      const r = await game(B, "One more");
      ok(r.status === 402 && r.body.message === "You've used today's 5 free credits. More tomorrow.", `and out at 5: "${r.body.message}"`);
    })(),
    (async () => {
      // The same email as an account closed 10 days ago (planted: a dev sign-in keeps its id). Credits given by hand, so
      // the daily limit is what counts.
      const closed = (t, days) => db.query(`INSERT INTO "ClosedAccount" (id, "emailHash", "closedAt") VALUES ($1, $2, now() - make_interval(days => $3))`, [`dev-day-${stamp}-old-${days}`, emailHash(emailOf(t)), days]);
      await closed(C, 10);
      const c = await credits(C);
      ok(c.available === 0 && c.todayLimit === 5, "an account closed and opened again: no credits, and no second first day");
      admin("grant", emailOf(C), "20");
      await build(C, 5);
      const r = await game(C, "One more");
      ok(r.status === 402 && r.body.error === "daily_limit" && /today's 5 free/.test(r.body.message), "…with 15 credits given by hand left, out at 5 today");
      await closed(D, 91);
      ok((await credits(D)).todayLimit === 10, "closed 91 days ago: a new account like any other, 10");
    })(),
    (async () => {
      await credits(P);
      admin("plan", emailOf(P), "medium");
      const c = await credits(P);
      ok(c.todayLeft === null && c.todayLimit === null, "a paid plan: no daily limit on its first day either");
    })(),
  ]);

  await credits(E);
  await db.query(`INSERT INTO "FreeSpend" (day, usd) VALUES (${TODAY}, 20) ON CONFLICT (day) DO UPDATE SET usd = 20`);
  const paused = await game(E, "A runner");
  ok(paused.status === 402 && paused.body.error === "free_paused" && (await credits(E)).todayLeft === 10, "Free use at $20 of AI today: a first-day account with its 10 left can't build either (free_paused)");
  await db.query(`UPDATE "FreeSpend" SET usd = 19.99 WHERE day = ${TODAY}`);
  const last = await build(E, 5);
  const after = await game(E, "Another");
  ok(last.charged === 5 && after.status === 402 && after.body.error === "free_paused", "at $19.99 it builds, its cost is counted, and the next one is stopped by the $20");

  ok(/^ok:/m.test(admin("audit").stdout), "the ledger's invariants hold (admin audit)");
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
  console.log(log.slice(-3000));
} finally {
  child.kill();
  await db.end().catch(() => {});
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
