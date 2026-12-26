// End-to-end test of a new game that can be played before it is finished (2026-12-26; runs/early.ts, runs.service
// `publishCore`, README "How a message runs"): APIs of its own with fake builds in steps (fake-agent.ts "CORE"), metered as
// on the live server (AGENT_AUTH=api, FAKE_METER=1, a mock Anthropic here), on a database of the run's own (test/test-db.mjs):
//   npm run build -w @typeplay/server && npm run test:playearly:e2e -w @typeplay/server
// While it builds: the game is version 1 with its files served, the message still running, nothing charged. Then every end:
// the finished game in its place, no later step or only one in it, a failure, a refusal, our server's kill, a restart, a
// timeout, the credit limit, a Stop (paid and Free, also as the first or the finished build is being published), the game
// deleted; one charge each, with its amount.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const { CORE_TEXT } = await import("../dist/runs/runs.service.js");
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const BUILDS = resolve(process.env.GAMES_BUILDS_DIR || join(root, "apps/games/builds"));
const stamp = Date.now().toString(36);
const who = (name) => `dev:early-${stamp}-${name}@test.local`;
const emailOf = (t) => t.slice(4);
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const gitIn = (id, ...args) => spawnSync("git", args, { windowsHide: true, cwd: join(DATA, "projects", id), encoding: "utf8" }).stdout.trim();
const served = (buildId, file = "index.pck") => existsSync(join(BUILDS, buildId, file));
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

// The mock Anthropic: a call answers with as many output tokens as it asked for.
const upstream = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const usage = { input_tokens: 0, output_tokens: JSON.parse(body).max_tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_e2e", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], usage }));
  });
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));

const apis = new Set();
/** What every API of this run wrote, for its warnings when something failed. */
const logs = [];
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
  child.stdout.on("data", (d) => (log = (log + d).slice(-60_000)));
  child.stderr.on("data", (d) => (log = (log + d).slice(-60_000)));
  const url = `http://127.0.0.1:${port}`;
  const it = {
    url,
    log: () => log,
    /** On Windows this ends it at once, as a crash does: no shutdown hook runs. */
    stop: async () => {
      child.kill();
      await new Promise((r) => (child.exitCode !== null || child.signalCode !== null ? r() : child.once("exit", r)));
      apis.delete(it);
    },
  };
  apis.add(it);
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (child.exitCode !== null) break;
    if ((await fetch(`${url}/health`).then((r) => r.json()).catch(() => null))?.agent === "fake") return it;
  }
  throw new Error(`the test API did not start: ${log.slice(-1500)}`);
}
let api;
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
/** An SSE stream's `data:` lines, collected. */
async function stream(token, path) {
  const ctrl = new AbortController();
  const res = await fetch(`${api.url}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
  const events = [];
  (async () => {
    const dec = new TextDecoder();
    let buf = "";
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) for (const line of buf.slice(0, i).split("\n")) if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)));
      }
    } catch {
      // closed
    }
  })();
  return { events, close: () => ctrl.abort() };
}
const read = async (token, id) => (await call(token, "GET", `/projects/${id}`)).body;
const last = (p) => p.messages.at(-1);
/** The game as soon as it can be played, its build still going on. */
async function playable(token, id) {
  for (let i = 0; i < 200; i++) {
    const p = await read(token, id);
    if (p?.currentVersion != null) {
      if (last(p).status !== "running") throw new Error(`${id}: ended (${last(p).status}, "${last(p).text}") before it could be played early`);
      return p;
    }
    if (p && !["running", "queued"].includes(last(p).status)) throw new Error(`${id}: ended with no early game (${last(p).status}, "${last(p).text}")`);
    await sleep(100);
  }
  throw new Error(`${id}: never playable`);
}
/** The game once nothing builds on it any more. */
async function settled(token, id) {
  for (let i = 0; i < 300; i++) {
    const p = await read(token, id);
    if (p?.status === "idle" && !["running", "queued"].includes(last(p)?.status)) return p;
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
/** An account on Medium with credits. */
async function paid(name, credits = 100) {
  const t = who(name);
  await call(t, "GET", "/me");
  if (admin("plan", emailOf(t), "medium").status !== 0 || admin("grant", emailOf(t), String(credits)).status !== 0) throw new Error(`plan ${name}`);
  return t;
}
async function free(name) {
  const t = who(name);
  await call(t, "GET", "/me");
  return t;
}
const charges = async (messageId) => (await db.query(`SELECT count(*)::int AS n, coalesce(-sum(tenths), 0)::int AS tenths FROM "CreditEntry" WHERE "messageId" = $1`, [messageId])).rows[0];
const row = async (messageId) => (await db.query(`SELECT "costUsd"::float AS cost, "meteredUsd"::float AS metered, attempt, "runSpec" AS spec FROM "Message" WHERE id = $1`, [messageId])).rows[0];
const failedDay = async (t) => (await db.query(`SELECT f.usd::float AS usd FROM "FreeFailedSpend" f JOIN "User" u ON u.id = f."userId" WHERE u.email = $1`, [emailOf(t)])).rows[0]?.usd ?? 0;
/** The Free kill switch's number today; read only while no other Free build ends. */
const freeToday = async () => Number((await db.query(`SELECT coalesce(sum(usd), 0)::float AS usd FROM "FreeSpend"`)).rows[0].usd);
const near = (a, b) => Math.abs(a - b) < 1e-4;

const CORE = 1; // $0.06: what the first step cost
const WHOLE = 1.7; // $0.10: the whole build
const OUT = 600_000; // Haiku output tokens: $0.30, 5 credits
const used = creditsForUsd(usageCostUsd("haiku", { input: 0, output: OUT, cacheWrite: 0, cacheRead: 0 }));
const HUGE = 3_000_000; // $1.50, past a new Fast game's cap (24 credits)

/** What every end that keeps the first game has in common; `p`: the game after it, `before`: the balance before the build. */
async function keptTheFirst(token, p, before, { credits, text, what }) {
  const m = last(p);
  const c = await charges(m.id);
  ok(m.status === "done" && m.versionN === 1 && m.text === text && !m.stopPays, `${what}: done with version 1, "${m.text}"`);
  ok(p.currentVersion === 1 && p.buildId === `${p.id}-v0` && p.versions.length === 1 && served(`${p.id}-v0`) && !served(`${p.id}-v1`), "…the game is the one they could play, its files served, nothing else left");
  ok(m.credits === credits && c.n === (credits ? 1 : 0) && c.tenths === tenths(credits) && tenths(before) - tenths(await balance(token)) === tenths(credits), `…${m.credits} credits, charged once (${c.n} line)`);
  const commit = (await db.query(`SELECT commit FROM "Version" WHERE "projectId" = $1`, [p.id])).rows.map((r) => r.commit);
  ok(commit.length === 1 && gitIn(p.id, "rev-parse", "HEAD") === commit[0] && gitIn(p.id, "status", "--porcelain") === "", "…its folder at that game, clean");
  ok(!existsSync(join(DATA, "early", p.id)), "…its early folder gone");
}

try {
  api = await startApi();
  const [A, B, C, D, E, G] = [await paid("whole", 200), await paid("ends", 200), await paid("stop", 200), await paid("limit"), await paid("late", 200), await paid("gone")];
  const F = await free("free");
  const F2 = await free("free2");
  let lostId = ""; // the game whose saved answers got lost

  await Promise.all([
    (async () => {
      const before = await balance(A);
      const g = await newGame(A, "CORE LONG:3 A runner I can play early"); // ~10 s to look at it, on a busy PC too
      const events = await stream(A, `/projects/${g.id}/events`);
      const account = await stream(A, "/me/events");
      ok(g.currentVersion == null && g.buildId == null, "a new game: nothing to play yet");
      const p = await playable(A, g.id);
      const m = last(p);
      const v = p.versions[0];
      ok(p.status === "running" && m.versionN === 1 && m.credits == null && p.versions.length === 1 && v.n === 1, `while it builds: version 1 is there, its message still ${m.status}`);
      ok(p.buildId === `${g.id}-v0` && ["index.pck", "game.json", "poster.png"].every((f) => served(p.buildId, f)), `…its files are served (${p.buildId})`);
      ok(p.name !== g.name || p.name.length > 0, `…with the game's own name ("${p.name}")`);
      ok((await charges(m.id)).n === 0 && (await usage(A)).length === 0, "…nothing charged");
      ok(m.stopPays === true, "…and a Stop now is charged (stopPays)");
      const inTheWay = await call(A, "POST", `/projects/${g.id}/messages`, { text: "Make it night", model: "fast" });
      ok(inTheWay.status === 409, `a change sent meanwhile: ${inTheWay.status}, as during any build`);
      const share = await call(A, "PATCH", `/projects/${g.id}`, { shared: true });
      const listed = await call(A, "PATCH", `/projects/${g.id}`, { listed: true });
      const page = await fetch(`${api.url}/public/games/${g.id}`).then((r) => r.json());
      const end = await settled(A, g.id);
      const done = last(end);
      ok(done.status === "done" && done.versionN === 1 && end.currentVersion === 1 && end.versions.length === 1, "finished: still version 1, the only one");
      ok(end.buildId === `${g.id}-v1` && served(end.buildId) && served(end.buildId, "icon.png"), `…the finished game in its place (${end.buildId})`);
      ok(served(`${g.id}-v0`), "…the first one's files still served, for a player still in it");
      ok(gitIn(g.id, "rev-parse", "HEAD") === (await db.query(`SELECT commit FROM "Version" WHERE "projectId" = $1`, [g.id])).rows[0].commit && readFileSync(join(DATA, "projects", g.id, "FAKE.md"), "utf8").includes("a later step"), "…and version 1 is the finished game's commit");
      const c = await charges(done.id);
      ok(done.credits === WHOLE && c.n === 1 && c.tenths === tenths(WHOLE) && tenths(before) - tenths(await balance(A)) === tenths(WHOLE), `…${done.credits} credits, charged once, for the whole build`);
      ok(!existsSync(join(DATA, "early", g.id)), "…its early folder gone");
      const said = events.events.map((e) => e.type).filter((t) => t !== "progress");
      ok(said.join() === "snapshot,playable,done", `the game's stream: ${said.join(", ")}`);
      const [first, second] = ["playable", "done"].map((t) => events.events.find((e) => e.type === t));
      ok(first.message.status === "running" && first.version.buildId === `${g.id}-v0` && first.project.buildId === `${g.id}-v0` && second.version.buildId === `${g.id}-v1` && second.project.buildId === second.version.buildId, "…playable carries the first game, done the finished one");
      const noticesOf = () => account.events.map((e) => e.notice).filter((n) => n?.projectId === g.id);
      for (let i = 0; i < 50 && noticesOf().length < 2; i++) await sleep(100);
      const notices = noticesOf();
      ok(notices.length === 2 && notices.every((n) => n.kind === "ready" && n.messageId === done.id), `the person is told twice, about the same answer (${notices.length})`);
      ok(notices[0]?.early === true && notices[0].title === `${p.name} is ready to try` && !notices[1]?.early && notices[1]?.title === `${end.name} is finished`, `…"${notices[0]?.title}. ${notices[0]?.body}", then "${notices[1]?.title}. ${notices[1]?.body}"`);
      ok(listed.status === 200 && share.status === 200, `shared and put in the gallery while it builds: ${share.status}, ${listed.status}`);
      const after = await fetch(`${api.url}/public/games/${g.id}`).then((r) => r.json());
      ok(JSON.stringify(page).includes(`${g.id}-v0`) && JSON.stringify(after).includes(`${g.id}-v1`), "…its page plays the first game, then the finished one");
      events.close();
      account.close();
      const change = await call(A, "POST", `/projects/${g.id}/messages`, { text: "Make it night", model: "fast" });
      const p2 = await settled(A, g.id);
      ok(change.status === 201 && p2.currentVersion === 2 && p2.buildId === `${g.id}-v2` && last(p2).credits === WHOLE, "the next change makes version 2");
      const back = await call(A, "POST", `/projects/${g.id}/restore`, { n: 1 });
      ok(back.status < 300, `…and version 1 can be brought back (${back.status})`);
    })(),
    (async () => {
      let before = await balance(B);
      const none = await newGame(B, "COREONLY A runner whose later steps fail");
      const early = await playable(B, none.id);
      const p = await settled(B, none.id);
      await keptTheFirst(B, p, before, { credits: CORE, text: `Your game is ready! Tap or press Space to play. (This is a test build.) ${CORE_TEXT.same}`, what: "no later step made it" });
      ok(p.icon !== null && served(`${p.id}-v0`, "icon.png") && p.versions[0].createdAt === early.versions[0].createdAt, "…with the icon made at the end");
      ok(gitIn(p.id, "log", "--format=%s").split("\n").length === 3 && gitIn(p.id, "rev-parse", "HEAD~1") === (await row(last(p).id)).spec.core.commit, "…its icon and line in a commit after the first game's, which is still there");

      // Its icon ($0.06), in what was metered by the time the first game was out ($0.12) or paid for after it: counted once.
      for (const [words, credits, what] of [[`ICONFIRST AFTERCORE:${OUT}`, 2, "its icon was paid for before it"], ["", 3, "its icon was paid for after it"]]) {
        before = await balance(B);
        const g = await newGame(B, `COREONLY METER:240000 ICONUSD:0.06 ${words} A runner with an icon`);
        await playable(B, g.id);
        await keptTheFirst(B, await settled(B, g.id), before, { credits, text: `Your game is ready! Tap or press Space to play. (This is a test build.) ${CORE_TEXT.same}`, what });
        const warned = api.log().split("\n").find((l) => l.includes(g.id) && l.includes("only its core is charged"));
        ok(!!warned === (credits === 2), `…${warned ? "the log says how little of the metered work was charged" : "nothing in the log: more than half of the metered work was charged"}`);
      }

      before = await balance(B);
      const some = await newGame(B, "CORE LASTBAD A runner whose last step fails");
      await playable(B, some.id);
      const s = await settled(B, some.id);
      ok(last(s).status === "done" && s.buildId === `${some.id}-v1` && last(s).text === "Your game is ready! Tap or press Space to play. (This is a test build.)", "one later step made it, the last didn't: the better game is there");
      ok(served(s.buildId, "poster.png") && last(s).credits === WHOLE && (await charges(last(s).id)).n === 1, `…with the first game's picture (the folder's is of the thrown-away step), ${last(s).credits} credits`);

      for (const [word, what] of [["FAIL", "the build fails after it"], ["REFUSED", "the AI refuses after it"], ["INFRAKILL1", "our server kills the build after it"], ["METER:240000 ICONUSD:0.06 ICONFIRST FAIL", "the build fails after it, its icon paid for but never in the game"]]) {
        before = await balance(B);
        const g = await newGame(B, `CORE ${word} A runner`);
        await playable(B, g.id);
        const q = await settled(B, g.id);
        await keptTheFirst(B, q, before, { credits: CORE, text: CORE_TEXT.kept, what });
        const r = await row(last(q).id);
        const line = (await db.query(`SELECT count(*)::int AS n FROM "QueuedRun" WHERE "messageId" = $1`, [last(q).id])).rows[0].n;
        ok(r.attempt === 1 && line === 0, "…never built again");
      }
    })(),
    (async () => {
      let before = await balance(C);
      const g = await newGame(C, `CORE AFTERCORE:${OUT} LONG A runner I stop`);
      await playable(C, g.id);
      await sleep(1000);
      const [r1, r2] = await Promise.all([call(C, "POST", `/projects/${g.id}/cancel`), call(C, "POST", `/projects/${g.id}/cancel`)]);
      const p = await settled(C, g.id);
      ok(r1.status === 200 && r2.status === 200, "Stop, pressed twice at once: 200 both");
      await keptTheFirst(C, p, before, { credits: used, text: `Stopped. Your game is yours to play. The AI it used until then cost ${used} credits.`, what: "a Stop on a paid plan" });
      ok((await usage(C))[0].what === "New game on Fast", `…the credit history: "${(await usage(C))[0].what}"`);

      before = await balance(C);
      const cut = await newGame(C, "SLOWCORE LONG A runner stopped as its first game goes out");
      await sleep(3000);
      const during = await read(C, cut.id);
      await call(C, "POST", `/projects/${cut.id}/cancel`);
      const q = await settled(C, cut.id);
      ok(during.currentVersion == null && existsSync(join(BUILDS, `${cut.id}-v0`)) === false && q.currentVersion == null && q.versions.length === 0, "a Stop while the first game is being published: no game, its files gone");
      ok(last(q).status === "failed" && last(q).stopped && last(q).text === "Stopped. Nothing was charged." && (await balance(C)) === before, `…"${last(q).text}"`);

      before = await balance(C);
      const end = await newGame(C, "CORE SLOW A runner stopped as the finished game goes out");
      await playable(C, end.id);
      for (let i = 0; i < 100 && !served(`${end.id}-v1`); i++) await sleep(100);
      await call(C, "POST", `/projects/${end.id}/cancel`);
      const e = await settled(C, end.id);
      await keptTheFirst(C, e, before, { credits: WHOLE, text: `Stopped. Your game is yours to play. The AI it used until then cost ${WHOLE} credits.`, what: "a Stop while the finished game is being published" });
    })(),
    (async () => {
      const before = await balance(D);
      const g = await newGame(D, `CORE AFTERCORE:${HUGE},1 LONG A runner past its limit`);
      await playable(D, g.id);
      const p = await settled(D, g.id);
      await keptTheFirst(D, p, before, { credits: 24, text: CORE_TEXT.limit, what: "the credit limit" });
    })(),
    (async () => {
      const spent = await freeToday();
      const before = await balance(F);
      const g = await newGame(F, `CORE AFTERCORE:${OUT} LONG A free runner I stop`);
      ok(last(g).stopPays === undefined, "Free: a Stop is free while there is nothing to play");
      const early = await playable(F, g.id);
      ok(last(early).stopPays === true, "…and is charged once there is (stopPays)");
      await sleep(1000);
      await call(F, "POST", `/projects/${g.id}/cancel`);
      const p = await settled(F, g.id);
      await keptTheFirst(F, p, before, { credits: CORE, text: `Stopped. Your game is yours to play. Building it cost ${CORE} credit.`, what: "a Stop on Free" });
      ok(near((await freeToday()) - spent, 0.3) && (await failedDay(F)) === 0, `…its AI counted once for the day's Free spend ($${((await freeToday()) - spent).toFixed(2)}), not as an unfinished build`);

      const mid = await freeToday();
      const f = await newGame(F2, "CORE FAIL A free runner that fails");
      await playable(F2, f.id);
      const has = (await balance(F2)) ;
      const q = await settled(F2, f.id);
      ok(last(q).status === "done" && last(q).credits === CORE && (await charges(last(q).id)).n === 1 && has >= CORE, `Free, a build that fails after it: the game stays, ${last(q).credits} credit`);
      ok(near((await freeToday()) - mid, 0.06) && (await failedDay(F2)) === 0, `…counted once ($${((await freeToday()) - mid).toFixed(2)})`);
    })(),
    (async () => {
      // A first game that can't be published: something is in its place already.
      const before = await balance(E);
      const g = await newGame(E, "CORE A runner whose first game can't go out");
      writeFileSync(join(BUILDS, `${g.id}-v0`), "in the way");
      const p = await settled(E, g.id);
      ok(last(p).status === "done" && p.currentVersion === 1 && p.buildId === `${g.id}-v1` && last(p).credits === WHOLE && (await charges(last(p).id)).n === 1, "the first game can't be published: the build goes on and ends as ever");
      ok(tenths(before) - tenths(await balance(E)) === tenths(WHOLE), "…charged once");

      // The database saved the first game, then the finished one, but the connection dropped before it said so.
      const had = await balance(E);
      const lost = await newGame(E, "CORE LOSTANSWER A runner on a bad connection");
      lostId = lost.id;
      const first = await playable(E, lost.id);
      await sleep(500);
      ok(first.buildId === `${lost.id}-v0` && served(first.buildId), "the first game was saved but the answer got lost: its files stay");
      const end = await settled(E, lost.id);
      ok(last(end).status === "done" && end.currentVersion === 1 && end.versions.length === 1 && end.buildId === `${lost.id}-v1` && served(end.buildId), "…the finished game the same: version 1, its files there");
      ok(last(end).credits === WHOLE && (await charges(last(end).id)).n === 1 && tenths(had) - tenths(await balance(E)) === tenths(WHOLE), "…charged once");
    })(),
    (async () => {
      const before = await balance(G);
      const g = await newGame(G, `CORE AFTERCORE:${OUT} LONG A runner I delete`);
      await playable(G, g.id);
      await sleep(1000);
      ok((await call(G, "DELETE", `/projects/${g.id}`)).status === 200, "deleted while it is being finished: 200");
      ok(tenths(before) - tenths(await balance(G)) === tenths(used) && (await usage(G)).length === 1, `…charged as a Stop, once: ${used}`);
      ok(!existsSync(join(BUILDS, `${g.id}-v0`)) && !existsSync(join(BUILDS, `${g.id}-v1`)) && !existsSync(join(DATA, "projects", g.id)) && !existsSync(join(DATA, "early", g.id)), "…every file of it gone");
    })(),
  ]);

  console.log("the API goes down after the first game is out");
  const spent = await freeToday();
  const R = await free("restart");
  const had = await balance(R);
  const r = await newGame(R, "CORE HOLD A runner through a restart");
  await playable(R, r.id);
  // Two finished ones, two days old: what the start clears (the first build's files, unless that is the game).
  const old = (await call(A, "GET", "/projects")).body;
  const [done] = (Array.isArray(old) ? old : old.projects).map((p) => p.id);
  const [kept] = (await db.query(`SELECT p.id FROM "Project" p JOIN "Version" v ON v."projectId" = p.id JOIN "User" u ON u.id = p."ownerId" WHERE u.email = $1 AND v."buildId" = p.id || '-v0' LIMIT 1`, [emailOf(B)])).rows.map((x) => x.id);
  await db.query(`UPDATE "Message" SET "finishedAt" = "finishedAt" - interval '2 days' WHERE "projectId" IN ($1, $2)`, [done, kept]);
  ok(served(`${done}-v0`) && served(`${kept}-v0`), "two finished games of two days ago, their first builds still there");
  // An older one before them whose files can't be deleted: a folder where a file should be.
  await db.query(`UPDATE "Message" SET "createdAt" = "createdAt" - interval '3 days', "finishedAt" = "finishedAt" - interval '2 days' WHERE "projectId" = $1`, [lostId]);
  rmSync(join(BUILDS, `${lostId}-v0`, "index.pck"));
  mkdirSync(join(BUILDS, `${lostId}-v0`, "index.pck", "x"), { recursive: true });
  await api.stop();
  api = await startApi();
  const p = await settled(R, r.id);
  await keptTheFirst(R, p, had, { credits: CORE, text: CORE_TEXT.kept, what: "a restart" });
  ok((await row(last(p).id)).attempt === 1 && near((await freeToday()) - spent, 0.06), "…never built again, its AI counted once");
  for (let i = 0; i < 50 && served(`${done}-v0`); i++) await sleep(200);
  ok(!existsSync(join(BUILDS, `${done}-v0`)) && served(`${done}-v1`), "a finished game's first build goes a day after its end, the finished one stays");
  ok(served(`${kept}-v0`), "…and one that is the game stays");
  ok(existsSync(join(BUILDS, `${lostId}-v0`)) && api.log().includes(`${lostId} left for the next sweep`), "…one that can't be deleted stops none of the others, and is logged");
  rmSync(join(BUILDS, `${lostId}-v0`, "index.pck"), { recursive: true });
  await api.stop();
  api = await startApi();
  const again = await settled(R, r.id);
  ok(last(again).credits === CORE && (await charges(last(again).id)).n === 1 && near((await freeToday()) - spent, 0.06), "a second restart changes nothing");
  for (let i = 0; i < 50 && existsSync(join(BUILDS, `${lostId}-v0`)); i++) await sleep(200);
  ok(!existsSync(join(BUILDS, `${lostId}-v0`)) && served(`${lostId}-v1`), "…but clears the one it couldn't delete before");
  await api.stop();

  console.log("the run's time is up");
  api = await startApi({ RUN_TIMEOUT_MIN: "0.2" }); // 12 s: well after the first game (2 to 5 s), well before the end (45 s)
  const t0 = await balance(E);
  const slow = await newGame(E, "CORE LONG A runner out of time");
  await playable(E, slow.id);
  await keptTheFirst(E, await settled(E, slow.id), t0, { credits: CORE, text: CORE_TEXT.kept, what: "a timeout" });

  const audit = admin("audit");
  ok(audit.status === 0 && /^ok:/m.test(audit.stdout), "the ledger's invariants hold (admin audit)");
  for (const t of [A, B, C, D, E, F, F2, G, R]) await call(t, "DELETE", "/me", { confirm: "DELETE" });
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
  console.log(api?.log().slice(-3000));
} finally {
  for (const a of [...apis]) await a.stop();
  upstream.closeAllConnections();
  upstream.close();
  await db.end().catch(() => {});
}
if (failures) console.log(logs.join("").split("\n").filter((l) => /WARN|ERROR/.test(l)).slice(-40).join("\n"));
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
