// End-to-end test of the API, on a database of the run's own (typeplay_autotest_e2e_<id>, made fresh: test/test-db.mjs):
//   npm run test:e2e -w @typeplay/server     (after npm run build) starts its API on a free port with DEV_AUTH=1 and
//                                            AGENT_FAKE=1; API_URL runs it against a server of yours instead
// Every API it starts takes a port picked free for this run (scripts/test-run.mjs), so runs from several checkouts go at once.
// Uses fresh dev users (dev:e2e-<time>-a@test.local) and deletes them, their games and builds at the end.
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createECDH, createHash, createHmac, createPublicKey, randomBytes, randomUUID, verify as cryptoVerify } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import pg from "pg";

import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
// A checkout without the root .env (a fresh worktree): the site's public Supabase values (content/app.ts) stand in, as
// the walk-throughs do (apps/web/scripts/dev-env.mjs startStack). Nothing secret: the URL and the publishable key.
{
  const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
  const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
  process.env.SUPABASE_URL ||= pick("supabase:url");
  process.env.SUPABASE_PUBLISHABLE_KEY ||= pick("supabase:publishableKey");
}
// Every API this run starts reads the sitemap's list fresh, so the checks see each change at once; the list kept in
// memory is checked on an API of its own (galleryChecks, "kept 5 minutes").
process.env.SITEMAP_CACHE_MS ??= "0";
await useTestDatabase();
// The API under test: one of our own on the test database (stopped at the end), unless API_URL names one.
const mainApi = process.env.API_URL ? null : await spawnApi();
const API = process.env.API_URL || mainApi.url;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const BUILDS = resolve(process.env.GAMES_BUILDS_DIR || join(root, "apps/games/builds"));
const { creditsForUsd, estimate } = await import("../dist/credits/credits.js");

const stamp = Date.now().toString(36);
const A = `dev:e2e-${stamp}-a@test.local`;
const B = `dev:e2e-${stamp}-b@test.local`;
const C = `dev:e2e-${stamp}-c@test.local`; // closes their account
const D = `dev:e2e-${stamp}-d@test.local`; // Free, for the per-user and global run caps
const E = `dev:e2e-${stamp}-e@test.local`;
const F = `dev:e2e-${stamp}-f@test.local`; // signs up with an email that closed an account lately
const emailOf = (token) => token.slice(4);
let failures = 0;
const projects = [];

function ok(cond, what) {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
}

/**
 * fetch, sent once more when the socket was reset: the API closes an idle keep-alive socket after 5 s, and a request
 * that picks one up just then (right after an admin CLI call: spawnSync blocks this process) is reset before it
 * reaches the server. Every request to an API of ours goes through it (the push section's had no retry: 11-19).
 */
function fetchAgain(url, init) {
  return fetch(url, init).catch((e) => (e?.cause?.code === "ECONNRESET" ? fetch(url, init) : Promise.reject(e)));
}

async function api(token, method, path, body, base = API) {
  const send = () =>
    fetchAgain(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const res = await send();
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** Reads the project's SSE stream with fetch (as the site does) and collects the events (`base`: another API of ours). */
async function openEvents(token, id, base = API) {
  const ctrl = new AbortController();
  const res = await fetchAgain(`${base}/projects/${id}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
  const events = [];
  const wake = new Set();
  if (res.ok) {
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
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            for (const line of chunk.split("\n")) if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)));
            wake.forEach((w) => w());
          }
        }
      } catch {
        // aborted
      }
    })();
  }
  const until = (pred, ms = 30_000) =>
    new Promise((resolveP, reject) => {
      const check = () => {
        const e = events.find(pred);
        if (e) {
          wake.delete(check);
          clearTimeout(timer);
          resolveP(e);
        }
      };
      const timer = setTimeout(() => {
        wake.delete(check);
        reject(new Error(`timed out waiting; got ${events.map((e) => e.type).join(",")}`));
      }, ms);
      wake.add(check);
      check();
    });
  return { status: res.status, contentType: res.headers.get("content-type"), events, until, close: () => ctrl.abort() };
}

/** A download: status, headers and the raw bytes. */
async function raw(token, path) {
  const send = () => fetchAgain(API + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const res = await send();
  return { status: res.status, type: res.headers.get("content-type") ?? "", disposition: res.headers.get("content-disposition") ?? "", buf: Buffer.from(await res.arrayBuffer()) };
}

/** Reads a .zip (central directory, stored or deflated): name -> bytes. Checks every CRC. */
function unzip(buf) {
  const end = buf.length - 22;
  if (buf.readUInt32LE(end) !== 0x06054b50) throw new Error("no zip end record");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("bad central directory");
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const skip = buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.subarray(start, start + size);
    const data = method === 8 ? inflateRawSync(body) : body;
    if (crc32(data) >>> 0 !== crc) throw new Error(`CRC mismatch in ${name}`);
    files.set(name, data);
    at += 46 + nameLen + skip;
  }
  return files;
}

const finished = (e) => e.type === "done" || e.type === "failed";
const admin = (...args) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
/** `admin audit [email]`: exit 0 and "ok:" when the ledger's invariants hold. */
const auditOk = (email) => {
  const r = admin("audit", ...(email ? [email] : []));
  if (r.status !== 0) console.log(r.stdout);
  return r.status === 0 && /^ok:/m.test(r.stdout);
};
const daysUntil = (iso) => (Date.parse(iso) - Date.now()) / 86_400_000;
const devId = (token) => `dev-${emailOf(token).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
const gitIn = (id, ...args) => spawnSync("git", args, { windowsHide: true, cwd: join(DATA, "projects", id), encoding: "utf8" }).stdout.trim();
/** A database connection for the checks that look at rows directly. */
const dbMain = new pg.Client({ connectionString: process.env.DATABASE_URL });
await dbMain.connect();
/**
 * The kill switch's number: today's Free spend (FreeSpend, one row per UTC day; a deleted game's runs still count).
 * The day is computed in SQL: Prisma writes UTC into timestamp(3) columns, while pg would send a JS Date in local time.
 */
const UTC_TODAY = `date_trunc('day', now() AT TIME ZONE 'UTC')`;
/** The account signed up a day earlier, so today has Free's usual 5 credits (the first day's 10: test/first-day-e2e.mjs). */
const signedUpYesterday = (email) => dbMain.query(`UPDATE "User" SET "createdAt" = "createdAt" - interval '1 day' WHERE email = $1`, [email]);
const freeToday = async () => Number((await dbMain.query(`SELECT usd FROM "FreeSpend" WHERE day = ${UTC_TODAY}`)).rows[0]?.usd ?? 0);

/**
 * A second API of our own (another port, fake runs), for what can't be driven through a running
 * server: the run timeout and the recovery of a run interrupted by a restart. Stopped with kill(). On a port picked free
 * for this run, or `port` (an earlier one's, kept for this run: a restart on the same address).
 */
async function spawnApi(extraEnv = {}, port = null) {
  port ??= await freePort();
  const child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: { ...process.env, PORT: String(port), DEV_AUTH: "1", AGENT_FAKE: "1", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (child.exitCode !== null) throw new Error(`the test API on :${port} exited: ${output.slice(-800)}`);
    const h = await fetchAgain(`http://127.0.0.1:${port}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") return { url: `http://127.0.0.1:${port}`, port, kill: () => child.kill(), output: () => output };
  }
  child.kill();
  throw new Error(`the test API on :${port} did not start: ${output.slice(-800)}`);
}

/**
 * Security review 10-20 (apps/server/README.md "Security review 10-20"), against an API of our own with
 * AGENT_AUTH=api and FAKE_METER=1: fake runs make one model call through the key proxy, to a mock Anthropic here. The Free
 * kill switch counts what the proxy metered, so a Stop (the agent cut before its record: $0 reported) still counts what
 * the model cost; a build is charged the larger of what the agent reports and the meter. And a body past the API's limit
 * is a 413 in one plain sentence (it was a 500 with a stack in the log), while 1.2 MB is still read.
 */
async function securityChecks() {
  console.log("security review 10-20: the kill switch counts the key proxy's meter (an API of our own, a mock Anthropic); 413 for a big body");
  const { usageCostUsd } = await import("../dist/credits/prices.js");
  const usd = (tokens) => usageCostUsd("haiku", { input: 0, output: tokens, cacheWrite: 0, cacheRead: 0 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const keys = [];
  // The mock Anthropic: every call answers with as many output tokens as it asked for (max_tokens).
  const upstream = createServer((req, res) => {
    keys.push(req.headers["x-api-key"]);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let tokens = 0;
      try {
        tokens = Number(JSON.parse(body).max_tokens) || 0;
      } catch {
        /* not JSON: no usage */
      }
      // The spend stop (2026-11-30): max_tokens 429 is Anthropic's answer at the org's monthly spend cap.
      if (tokens === 429) {
        res.writeHead(429, { "content-type": "application/json" });
        return res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "enforced_spend_limit_reached: You have reached your specified API usage limits." } }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_e2e", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 0, output_tokens: tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }));
    });
  });
  await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
  // HQ's alert path, mocked (the spend stop tells HQ through it), and a spend state of this API's own.
  const hqAlerts = [];
  const hq = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      hqAlerts.push(b);
      res.end("OK");
    });
  });
  await new Promise((r) => hq.listen(0, "127.0.0.1", r));
  const spendState = join(DATA, `e2e-spend-${stamp}.json`);
  const proxyPort = await freePort();
  const sec = await spawnApi({
    AGENT_AUTH: "api",
    ANTHROPIC_API_KEY: "sk-ant-api-e2e-only",
    ANTHROPIC_UPSTREAM: `http://127.0.0.1:${upstream.address().port}`,
    KEY_PROXY_PORT: String(proxyPort),
    KEY_PROXY_URL: `http://127.0.0.1:${proxyPort}`,
    FAKE_METER: "1",
    BILLING_JOBS: "0",
    HQ_ALERT_URL: `http://127.0.0.1:${hq.address().port}/internal/api-alert`,
    SPEND_STATE_FILE: spendState,
    // The daily health report off: with HQ_ALERT_URL set, an API started after 09:00 Tbilisi sends a missed report at
    // once (health-report.ts dueOnBoot, 2026-12-05), which would be one more HQ line here (test:health covers it).
    HEALTH_REPORT: "0",
  });
  const M = `dev:e2e-${stamp}-m@test.local`;
  const call = async (method, path, body) => {
    const res = await fetchAgain(sec.url + path, {
      method,
      headers: { Authorization: `Bearer ${M}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const idle = async (id) => {
    for (let i = 0; i < 60 && id; i++) {
      const r = await call("GET", `/projects/${id}`);
      if (r.body?.status === "idle") return r.body;
      await sleep(500);
    }
    return null;
  };
  const agentRow = async (id) =>
    (await dbMain.query(`SELECT status, credits::float AS credits, "costUsd"::float AS cost, "meteredUsd"::float AS metered FROM "Message" WHERE "projectId" = $1 AND role = 'agent' ORDER BY "createdAt" DESC LIMIT 1`, [id])).rows[0];
  try {
    // A Stop 1.5 s in: the fake agent is cut before its record ($0 reported), after one model call the proxy metered (below FREE_DAILY_FAILED_USD, or the build after it is refused).
    const before = await freeToday();
    const stopped = (await call("POST", "/projects", { prompt: "METER:1600000 A runner I stop", model: "fast" })).body;
    if (stopped?.id) projects.push(stopped.id);
    await sleep(1500);
    await call("POST", `/projects/${stopped?.id}/cancel`);
    await idle(stopped?.id);
    const s = await agentRow(stopped?.id);
    ok(s?.status === "failed" && s.credits === 0 && s.cost === 0 && Math.abs(s.metered - usd(1_600_000)) < 1e-6, `a Stop: nothing charged, $0 reported, $${usd(1_600_000).toFixed(2)} metered (one model call through the proxy)`);
    const afterStop = await freeToday();
    ok(afterStop - before >= usd(1_600_000) - 1e-4, `... and the Free kill switch counts it: +$${(afterStop - before).toFixed(2)} today (before 10-20: +$0.00)`);
    ok(keys.length === 1 && keys[0] === "sk-ant-api-e2e-only", "only our key reached the model API, never the run's token");
    // A build with $0.30 metered: charged the larger of the agent's $0.10 and the meter; the kill switch counts the larger of $0.14 and $0.30.
    const built = (await call("POST", "/projects", { prompt: "METER:600000 A runner I keep", model: "fast" })).body;
    if (built?.id) projects.push(built.id);
    await idle(built?.id);
    const b = await agentRow(built?.id);
    ok(b?.status === "done" && b.credits === creditsForUsd(usd(600_000)) && Math.abs(b.metered - usd(600_000)) < 1e-6, `a build: ${creditsForUsd(usd(600_000))} credits, from the metered $${usd(600_000).toFixed(2)} (more than the agent's $0.10)`);
    ok((await freeToday()) - afterStop >= usd(600_000) - 1e-4, `... and the kill switch counts the metered $${usd(600_000).toFixed(2)}, not the reported $0.14`);
    // Bodies past the limit (1.5 MB; it was 1 MB, too small for a 1 MB Android icon as base64).
    const post = (n) =>
      fetchAgain(`${sec.url}/public/games/abcdefghij/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "other", text: "x".repeat(n) }) }).then(async (r) => ({
        status: r.status,
        body: await r.json().catch(() => null),
      }));
    const tooBig = await post(1_600_000);
    ok(tooBig.status === 413 && tooBig.body?.error === "bad_request" && /too big/.test(tooBig.body?.message ?? ""), "a body past 1.5 MB, signed out: 413 in one plain sentence (it was a 500)");
    const read = await post(1_200_000);
    ok(read.status === 400 && /under 500 letters/.test(read.body?.message ?? ""), "1.2 MB is read (a 1 MB icon is 1.4 MB as base64): the route's own 400");
    ok(!/PayloadTooLargeError/.test(sec.output()), "no error with a stack in the API's log for it");

    // The spend stop (src/runs/spend-guard.ts): a build whose model call gets Anthropic's 429 enforced_spend_limit_reached
    // stops at once, nothing charged, with one plain line; new builds are refused with it; HQ is told once.
    console.log("the spend stop: a fake 429 enforced_spend_limit_reached");
    // Past the Free plan's 5 a day by now: a paid plan with credits, so only the pause can refuse.
    ok(admin("plan", M.slice(4), "high").status === 0 && admin("grant", M.slice(4), "50", "spend stop test").status === 0, "the account on High with 50 more credits");
    const creditsBefore = (await call("GET", "/me")).body?.credits?.available;
    const capped = (await call("POST", "/projects", { prompt: "METER:429 A runner when the money runs out", model: "fast" })).body;
    if (capped?.id) projects.push(capped.id);
    await idle(capped?.id);
    const cappedRow = (await dbMain.query(`SELECT status, credits::float AS credits, text FROM "Message" WHERE "projectId" = $1 AND role = 'agent' ORDER BY "createdAt" DESC LIMIT 1`, [capped?.id])).rows[0];
    ok(cappedRow?.status === "failed" && cappedRow.credits === 0 && /Builds are paused for now\. Your credits are safe/.test(cappedRow.text ?? ""), `the build stopped: failed, 0 credits, "${cappedRow?.text}"`);
    ok((await call("GET", "/me")).body?.credits?.available === creditsBefore, `the credits are all back (${creditsBefore})`);
    const refusedNew = await call("POST", "/projects", { prompt: "Another runner while paused", model: "fast" });
    ok(refusedNew.status === 503 && refusedNew.body?.error === "builds_paused" && /Builds are paused for now/.test(refusedNew.body?.message ?? ""), `a new build: 503 builds_paused, the same line (${refusedNew.status} ${refusedNew.body?.error})`);
    const refusedEdit = await call("POST", `/projects/${built?.id}/messages`, { text: "Make it night", model: "fast" });
    ok(refusedEdit.status === 503 && refusedEdit.body?.error === "builds_paused", `a change to a built game: 503 builds_paused (${refusedEdit.status})`);
    await sleep(300);
    ok(hqAlerts.length === 1 && /monthly spend limit is reached/.test(hqAlerts[0]), `HQ told at once, once (${hqAlerts.length} alert)`);
    const state = JSON.parse(readFileSync(spendState, "utf8"));
    ok(state.paused?.kind === "spend_limit" && Date.parse(state.paused.until) === Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1), `paused until 00:00 UTC on the 1st (${state.paused?.until})`);
    // `admin builds resume` (the cap raised mid-month) ends the pause; the API sees the file change.
    const resumed = spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", "builds", "resume"], { windowsHide: true, cwd: here, encoding: "utf8", env: { ...process.env, SPEND_STATE_FILE: spendState } });
    ok(resumed.status === 0 && /pause ended/.test(resumed.stdout), `admin builds resume: "${resumed.stdout.trim()}"`);
    const again = (await call("POST", "/projects", { prompt: "METER:1000 A runner after the resume", model: "fast" })).body;
    if (again?.id) projects.push(again.id);
    await idle(again?.id);
    ok((await agentRow(again?.id))?.status === "done", "after the resume a build runs again");
    await sleep(300);
    ok(hqAlerts.length === 2 && /work again/.test(hqAlerts[1]), "HQ told builds work again");
  } finally {
    sec.kill();
    upstream.close();
    hq.close();
    rmSync(spendState, { force: true });
  }
}

/** A browser's side of Web Push, for the stand-in push service: its subscription and the decryption of what reaches it (RFC 8291, aes128gcm). */
function fakeDevice(endpoint) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
  return {
    subscription: { endpoint, expirationTime: null, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } },
    /** The push's JSON, as the service worker reads it. */
    open(body) {
      const salt = body.subarray(0, 16);
      const idlen = body[20];
      const serverKey = body.subarray(21, 21 + idlen);
      const sealed = body.subarray(21 + idlen);
      const ikm = hmac(hmac(auth, ecdh.computeSecret(serverKey)), Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), serverKey, Buffer.from([1])]));
      const prk = hmac(salt, ikm);
      const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
      const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
      const d = createDecipheriv("aes-128-gcm", cek, nonce);
      d.setAuthTag(sealed.subarray(sealed.length - 16));
      const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
      let end = plain.length - 1;
      while (end >= 0 && plain[end] === 0) end--;
      if (plain[end] !== 2) throw new Error("no last-record delimiter");
      return JSON.parse(plain.subarray(0, end).toString("utf8"));
    },
  };
}

/** The VAPID header's token, checked against the API's public key: its claims, or null when the signature is wrong. */
function vapidClaims(authorization, publicKey) {
  const m = /^vapid t=([^,]+),\s*k=(\S+)$/.exec(authorization ?? "");
  if (!m || m[2] !== publicKey) return null;
  const [head, claims, sig] = m[1].split(".");
  const raw = Buffer.from(publicKey, "base64url");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
  const good = cryptoVerify("sha256", Buffer.from(`${head}.${claims}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  return good ? JSON.parse(Buffer.from(claims, "base64url").toString("utf8")) : null;
}

/**
 * Notifications (2026-10-29, apps/server/README.md "Notifications"), against an API of our own with a stand-in push
 * service on this PC (PUSH_ALLOW_LOCAL=1, a VAPID pair made here) and a 12-second run limit: devices turn notifications
 * on and off; a finished build, a change the size check stopped (TOOBIG), a failed change and a timed-out one each send
 * exactly one push per device, encrypted for it and signed with our key, and one notice on the account's stream; the
 * player's own Stop sends none; a device the push service says is gone (410) is deleted; Last-Event-ID brings back what a
 * page missed; a restart tells the player of the build it interrupted.
 */
async function pushChecks(db) {
  console.log("notifications: devices on and off, one push per build end (not for a Stop), 410 removes a device, the account stream");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const { default: webpush } = await import("web-push");
  const vapid = webpush.generateVAPIDKeys();
  // The stand-in push service: every push it gets, by device; /push/gone answers 410 as an expired subscription does.
  const got = [];
  const service = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      got.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(req.url === "/push/gone" ? 410 : 201).end();
    });
  });
  await new Promise((r) => service.listen(0, "127.0.0.1", r));
  const at = (name) => `http://127.0.0.1:${service.address().port}/push/${name}`;
  const P = `dev:e2e-${stamp}-push@test.local`;
  const Q = `dev:e2e-${stamp}-push-q@test.local`;
  const env = { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, PUSH_ALLOW_LOCAL: "1", RUN_TIMEOUT_MIN: "0.2", BILLING_JOBS: "0" };
  let push = await spawnApi(env);
  const call = async (token, method, path, body) => {
    const res = await fetchAgain(push.url + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  /** GET /me/events, read as the site reads it: the notices, and the last event id seen (`id:` lines, heartbeats too). */
  const accountEvents = async (token, lastEventId) => {
    const ctrl = new AbortController();
    const res = await fetchAgain(`${push.url}/me/events`, { headers: { Authorization: `Bearer ${token}`, ...(lastEventId ? { "Last-Event-ID": String(lastEventId) } : {}) }, signal: ctrl.signal });
    const s = { status: res.status, notices: [], lastId: 0, close: () => ctrl.abort() };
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
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            for (const line of block.split("\n")) {
              if (line.startsWith("id: ")) s.lastId = Number(line.slice(4));
              if (line.startsWith("data: ")) s.notices.push({ id: s.lastId, ...JSON.parse(line.slice(6)).notice });
            }
          }
        }
      } catch {
        // closed
      }
    })();
    return s;
  };
  const devices = { a: fakeDevice(at("a")), b: fakeDevice(at("b")), gone: fakeDevice(at("gone")) };
  /** What reached a device, opened as its service worker would. */
  const pushesTo = (name) => got.filter((g) => g.path === `/push/${name}`).map((g) => ({ ...devices[name].open(g.body), headers: g.headers }));
  const rows = async () => (await db.query(`SELECT endpoint, "userId", "lastSentAt" FROM "PushSubscription" WHERE "userId" IN ($1, $2) ORDER BY endpoint`, [devId(P), devId(Q)])).rows;
  /** Waits until `name` has `n` pushes (and a moment more, so a second one would have arrived too). */
  const pushes = async (name, n) => {
    for (let i = 0; i < 60 && got.filter((g) => g.path === `/push/${name}`).length < n; i++) await sleep(250);
    await sleep(1200);
    return pushesTo(name);
  };
  const idle = async (id) => {
    for (let i = 0; i < 120; i++) {
      const r = await call(P, "GET", `/projects/${id}`);
      if (r.body?.status === "idle") return r.body;
      await sleep(500);
    }
    return null;
  };
  let stream = null;
  try {
    await call(P, "GET", "/me");
    ok(admin("plan", emailOf(P), "medium").status === 0 && admin("grant", emailOf(P), "40").status === 0, "a maker on Medium + 40 credits");
    // Turning on: three devices; addresses that aren't a push service's, and keys of the wrong size, are refused.
    for (const name of ["a", "b", "gone"]) ok((await call(P, "POST", "/me/push", devices[name].subscription)).status === 201, `device ${name} turns notifications on: 201`);
    const refused = [
      { ...devices.a.subscription, endpoint: "https://evil.example.com/push/x" },
      { ...devices.a.subscription, endpoint: "http://169.254.169.254/latest/meta-data" },
      { ...devices.a.subscription, endpoint: "https://fcm.googleapis.com:8443/fcm/send/x" },
      { ...devices.a.subscription, keys: { p256dh: devices.a.subscription.keys.p256dh.slice(0, 40), auth: devices.a.subscription.keys.auth } },
      { ...devices.a.subscription, keys: { p256dh: devices.a.subscription.keys.p256dh, auth: "short" } },
      { endpoint: at("x") },
    ];
    const answers = await Promise.all(refused.map((b) => call(P, "POST", "/me/push", b)));
    ok(answers.every((a) => a.status === 400 && a.body?.error === "bad_request" && /notification address/.test(a.body.message)), `not a push service, an odd port, bad keys, no keys: 400 each (${answers.map((a) => a.status).join(",")})`);
    ok((await call(P, "POST", "/me/push", devices.a.subscription)).status === 201 && (await rows()).length === 3, "the same device again: still one row each (3)");
    ok((await call(null, "POST", "/me/push", devices.a.subscription)).status === 401, "no sign-in: 401");
    stream = await accountEvents(P);
    ok(stream.status === 200, "GET /me/events: 200");

    // A first build that works: one push per device, the notice on the account's stream.
    const made = (await call(P, "POST", "/projects", { prompt: "A cat that jumps over spikes", model: "fast" })).body;
    if (!made?.id) return ok(false, "the maker's game starts");
    projects.push(made.id);
    const v1 = await idle(made.id);
    const v1Answer = v1?.messages.at(-1);
    const [a1, b1, gone1] = await Promise.all([pushes("a", 1), pushes("b", 1), pushes("gone", 1)]);
    ok(a1.length === 1 && b1.length === 1, `a finished build: one push to each device (${a1.length}, ${b1.length})`);
    ok(a1[0]?.v === 1 && a1[0].kind === "ready" && a1[0].title === `${v1.name} is ready` && a1[0].body === "Your new game is built. Play it now." && a1[0].url === `/games/${made.id}`, `... decrypted on the device: "${a1[0]?.title}", "${a1[0]?.body}", ${a1[0]?.url}`);
    ok(a1[0]?.tag === `run-${v1Answer?.id}` && a1[0].messageId === v1Answer?.id && a1[0].projectId === made.id, "... tagged with its answer (one notification per build end on a device)");
    const claims = vapidClaims(a1[0]?.headers.authorization, vapid.publicKey);
    ok(!!claims && claims.aud === new URL(at("a")).origin && claims.sub === "mailto:hello@typeplay.app" && claims.exp > Date.now() / 1000, "... signed with our VAPID key (the signature checks out; audience, subject, expiry)");
    ok(a1[0]?.headers["content-encoding"] === "aes128gcm" && Number(a1[0].headers.ttl) === 86400 && a1[0].headers.urgency === "high" && a1[0].headers.topic === `game-${made.id}`, "... aes128gcm, TTL a day, urgent, one topic per game");
    ok(gone1.length === 1, "the gone device was tried once (its push service answers 410)");
    const after1 = await rows();
    ok(after1.length === 2 && !after1.some((r) => r.endpoint === at("gone")) && after1.every((r) => r.lastSentAt), "... its 410 removed it; the two others have a last push");
    ok(stream.notices.length === 1 && stream.notices[0].messageId === v1Answer?.id && stream.notices[0].kind === "ready" && stream.notices[0].title === a1[0]?.title, "the account's stream: the same notice, once");

    // The size check stops a change: told, with the bigger AI.
    await call(P, "POST", `/projects/${made.id}/messages`, { text: "Add 10 new levels and flying traps TOOBIG", model: "fast" });
    await idle(made.id);
    const [a2, b2] = await Promise.all([pushes("a", 2), pushes("b", 2)]);
    ok(a2.length === 2 && b2.length === 2, "a change too big for Fast: one more push to each device");
    ok(a2[1]?.kind === "toobig" && a2[1].title === `${v1.name}: that change is too big for Fast` && /^Smart can do it in one go/.test(a2[1].body), `... "${a2[1]?.title}", "${a2[1]?.body}"`);
    const beforeFail = stream.lastId;

    // A change that fails: told, nothing charged.
    await call(P, "POST", `/projects/${made.id}/messages`, { text: "Add a boss FAIL", model: "fast" });
    await idle(made.id);
    const a3 = await pushes("a", 3);
    ok(a3.length === 3 && a3[2]?.kind === "failed" && a3[2].title === `${v1.name}: your change didn't work` && a3[2].body === "Your game is unchanged, and nothing was charged.", `a failed change: one push, "${a3[2]?.title}"`);

    // The player's own Stop: nothing.
    await call(P, "POST", `/projects/${made.id}/messages`, { text: "Add rain HOLD", model: "fast" });
    await sleep(1500);
    await call(P, "POST", `/projects/${made.id}/cancel`);
    await idle(made.id);
    const a4 = await pushes("a", 4);
    ok(a4.length === 3 && pushesTo("b").length === 3, "the player's Stop: no push to any device");
    ok(stream.notices.length === 3, `... and no notice on the account's stream (${stream.notices.length} in all: ready, too big, failed)`);

    // Device b turns notifications off; a timed-out change reaches a alone.
    ok((await call(P, "DELETE", "/me/push", { endpoint: at("b") })).status === 200 && !(await rows()).some((r) => r.endpoint === at("b")), "device b turns them off: its row is gone");
    ok((await call(P, "DELETE", "/me/push", { endpoint: at("b") })).status === 200, "... a second time: still ok");
    await call(P, "POST", `/projects/${made.id}/messages`, { text: "Add a slow ocean LONG", model: "fast" });
    await idle(made.id);
    const a5 = await pushes("a", 4);
    ok(a5.length === 4 && a5[3]?.kind === "failed" && a5[3].title === `${v1.name} took too long` && /stopped after 0\.2 minutes/.test(a5[3].body), `a change past the run limit: one push, "${a5[3]?.title}"`);
    ok(pushesTo("b").length === 3, "... none to the device that turned them off");

    // A page that lost its stream: Last-Event-ID brings back the notices it missed, once each.
    const again = await accountEvents(P, beforeFail);
    await sleep(800);
    again.close();
    ok(again.notices.map((n) => n.title).join(" | ") === [a3[2]?.title, a5[3]?.title].join(" | "), `Last-Event-ID: the two notices after it again (${again.notices.length})`);

    // A device that moves to another account: the address goes with it.
    await call(Q, "GET", "/me");
    ok((await call(Q, "POST", "/me/push", devices.a.subscription)).status === 201, "another account turns notifications on with device a");
    const moved = await rows();
    ok(moved.length === 1 && moved[0].userId === devId(Q), "... the device is that account's now (one row)");
    ok((await call(Q, "POST", "/me/push", devices.a.subscription)).status === 201 && (await call(P, "POST", "/me/push", devices.a.subscription)).status === 201, "... and back");

    // A restart in the middle of a build: it starts again at the front of the line, nobody told (runs.service
    // recoverInterrupted), up to MAX_ATTEMPTS 3 (2026-12-05: up to 2 automatic retries); the third restart marks it
    // interrupted and tells the player. Each attempt is a new 12 s run limit, and a restart here takes a few seconds.
    const restart = (await call(P, "POST", `/projects/${made.id}/messages`, { text: "Add snow HOLD", model: "fast" })).body;
    const held = restart?.messages?.at(-1)?.id;
    await sleep(1500);
    stream.close();
    push.kill();
    await sleep(1500);
    push = await spawnApi(env, push.port);
    await sleep(1500);
    const retried = (await dbMain.query(`SELECT status, attempt FROM "Message" WHERE id = $1`, [held])).rows[0];
    ok(retried?.attempt === 2 && retried.status === "running", `a restart mid-build: the build starts again first (attempt ${retried?.attempt}, ${retried?.status})`);
    push.kill();
    await sleep(1500);
    push = await spawnApi(env, push.port);
    await sleep(1500);
    const retried2 = (await dbMain.query(`SELECT status, attempt FROM "Message" WHERE id = $1`, [held])).rows[0];
    ok(retried2?.attempt === 3 && retried2.status === "running", `... a second restart: started again first once more, the last time (attempt ${retried2?.attempt}, ${retried2?.status})`);
    ok(pushesTo("a").length === 4, "... and nobody told while it is started again");
    push.kill();
    await sleep(1500);
    push = await spawnApi(env, push.port);
    const a6 = await pushes("a", 5);
    ok(a6.length === 5 && a6[4]?.messageId === held && a6[4].kind === "failed" && a6[4].title === `${v1.name}: the build was interrupted`, `a restart mid-build: the next start tells the device ("${a6[4]?.title}")`);
    const back = await accountEvents(P, stream.lastId);
    await sleep(800);
    back.close();
    ok(back.notices.length === 1 && back.notices[0].messageId === held, "... and a page that reconnects with its Last-Event-ID gets that notice from the new API");
    const exported = (await call(P, "GET", "/me/export")).body;
    ok(exported?.notifications?.length === 1 && exported.notifications[0].service === "127.0.0.1" && !JSON.stringify(exported).includes(at("a")), "the data export lists the device and its service, not its address");
    ok(!push.output().includes(at("a")) && !push.output().includes("/push/a"), "no device address in the API's log");
  } finally {
    stream?.close();
    push.kill();
    service.close();
  }
}

/**
 * The build queue (2026-10-26, apps/server/README.md "The build queue"), against an API of our own with one
 * builder (MAX_RUNS=1), a 3-second free delay and a 15-second wait limit; "HOLD" builds keep the builder busy until
 * stopped. Paid before free, first come first served; no starvation (a free build whose turn has come stays ahead of
 * paid builds that come later); nothing charged while a build waits, charged once it has run; Stop and deleting the game
 * take a build out of the line; the wait limit; the Free kill switch checked at a build's turn; a restart keeps the line.
 */
async function queueChecks(db) {
  console.log("the build queue (an API of our own: one builder, a 3 s free delay, a 15 s wait limit)");
  const env = { MAX_RUNS: "1", QUEUE_FREE_DELAY_MIN: "0.05", QUEUE_WAIT_MIN: "0.25", BILLING_JOBS: "0" };
  let q = await spawnApi(env);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = (token, method, path, body) => api(token, method, path, body, q.url);
  const events = (token, id) => openEvents(token, id, q.url);
  const user = (name) => `dev:e2e-${stamp}-q${name}@test.local`;
  const [P, P2, F, F2, F3, F4, F5] = ["p", "p2", "f", "f2", "f3", "f4", "f5"].map(user);
  const credits = async (token) => (await call(token, "GET", "/me")).body.credits;
  const rowOf = async (id) => (await db.query(`SELECT lane, extract(epoch FROM "turnAt" - "queuedAt")::float AS delay FROM "QueuedRun" WHERE "projectId" = $1`, [id])).rows[0];
  const game = async (token, prompt) => {
    const r = await call(token, "POST", "/projects", { prompt, model: "fast" });
    if (r.body?.id) projects.push(r.body.id);
    return r;
  };
  const stop = (token, id) => call(token, "POST", `/projects/${id}/cancel`);
  const streams = [];
  const watch = async (token, id) => {
    const s = await events(token, id);
    streams.push(s);
    await s.until((e) => e.type === "snapshot");
    return s;
  };
  let tripped = false;
  try {
    for (const t of [P, P2, F, F2, F3, F4, F5]) await call(t, "GET", "/me");
    for (const t of [P, P2]) ok(admin("plan", emailOf(t), "medium").status === 0 && admin("grant", emailOf(t), "40").status === 0, `${emailOf(t).split("@")[0]}: Medium + 40 credits`);

    // Paid before free; nothing charged while waiting; the place changes live.
    const hold1 = await game(P, "Keep the builder busy HOLD");
    ok(hold1.status === 201 && hold1.body.status === "running", "one builder: P's build starts at once");
    const fBefore = await credits(F);
    const f1 = await game(F, "A free game that waits");
    ok(f1.status === 201 && f1.body.status === "queued" && f1.body.queue?.ahead === 0 && f1.body.queue.lane === "free" && f1.body.queue.waitMin >= 1, `F's build while the builder is busy: 201, queued, next in line, free, about ${f1.body.queue?.waitMin} min (no more 409 busy)`);
    const f1Msg = f1.body.messages?.[1];
    ok(f1Msg?.status === "queued" && f1Msg.credits === undefined && f1Msg.startedAt === undefined, "its agent message: queued, no credits, not started");
    const f1Leaves = (Date.parse(f1.body.queue?.leavesAt) - Date.parse(f1Msg?.createdAt)) / 1000;
    ok(Math.abs(f1Leaves - 18) < 0.5, `its place says when it leaves the line if it hasn't started: ${f1Leaves.toFixed(1)} s after it was sent (its turn at 3 s + the 15 s limit)`);
    const sF1 = await watch(F, f1.body.id);
    ok(sF1.events[0].project.status === "queued" && sF1.events[0].project.queue?.ahead === 0, "a stream opened now: the snapshot says queued, with its place");
    const p1 = await game(P2, "A paid game that comes later");
    ok(p1.status === 201 && p1.body.status === "queued" && p1.body.queue?.ahead === 0 && p1.body.queue.lane === "paid", "P2's paid build a moment later: queued ahead of the free one (next)");
    const p1Leaves = (Date.parse(p1.body.queue?.leavesAt) - Date.parse(p1.body.messages?.[1]?.createdAt)) / 1000;
    ok(Math.abs(p1Leaves - 15) < 0.5, `…and a paid build leaves the line 15 s after it was sent (${p1Leaves.toFixed(1)} s): its turn is at once`);
    const moved = await sF1.until((e) => e.type === "queued" && e.queue.ahead === 1).catch(() => null);
    ok(!!moved && moved.messageId === f1Msg?.id, "F hears it live: 1 build ahead of it now");
    const fWhile = await credits(F);
    ok(fWhile.available === fBefore.available && fWhile.todayLeft === fBefore.todayLeft, `nothing charged while it waits (${fWhile.available} credits, ${fWhile.todayLeft} today, as before)`);
    const r1 = await rowOf(f1.body.id);
    const r2 = await rowOf(p1.body.id);
    ok(r1?.lane === "free" && Math.abs(r1.delay - 3) < 0.01 && r2?.lane === "paid" && r2.delay === 0, "database: both in QueuedRun; the free build's turn 3 s after it was queued, the paid one's at once");
    const second = await game(F, "Another free game");
    ok(second.status === 409 && second.body.error === "busy" && /one game at a time/.test(second.body.message), "F's second game while one waits: 409 busy (Free builds one at a time; waiting counts)");
    ok((await call(F, "POST", `/projects/${f1.body.id}/messages`, { text: "Add coins", model: "fast" })).body?.error === "busy", "a message to the waiting game: 409 busy");
    const sP1 = await watch(P2, p1.body.id);
    await stop(P, hold1.body.id);
    await sP1.until((e) => e.type === "started");
    ok(!sF1.events.some((e) => e.type === "started"), "the builder free: the paid build starts, the free one still waits");
    const movedAt = sF1.events.indexOf(moved);
    ok(!!(await sF1.until((e) => sF1.events.indexOf(e) > movedAt && e.type === "queued" && e.queue.ahead === 0).catch(() => null)), "…and F hears it is next again");
    const p1Done = await sP1.until(finished);
    const f1Started = await sF1.until((e) => e.type === "started");
    const f1Done = await sF1.until(finished);
    ok(p1Done.type === "done" && f1Started && f1Done.type === "done", "then the free build starts by itself and is built");
    ok(f1Done.message.credits === 1.7 && f1Done.credits.available === fBefore.available - 1.7, `charged once it ran: 1.7 credits (${f1Done.credits.available} left)`);
    // Differences only: pg reads timestamp(3) columns, which hold UTC, as local time.
    const f1Row = (await db.query(`SELECT extract(epoch FROM "startedAt" - "createdAt")::float AS waited, "finishedAt" > "startedAt" AS ended, plan FROM "Message" WHERE id = $1`, [f1Msg?.id])).rows[0];
    ok(f1Row?.waited >= 4 && f1Row.ended && f1Row.plan === "free", `database: its message started ${f1Row?.waited.toFixed(1)} s after it was sent (its wait in line), then finished; the plan it started on`);
    const f1Seen = (Date.parse(f1Done.message.startedAt) - Date.parse(f1Done.message.createdAt)) / 1000;
    ok(Math.abs(f1Seen - (f1Row?.waited ?? 0)) < 0.01, "the message says when it started (startedAt)");
    // How long it ran, as the chat's answer line says it (11-04): its start to its end, without its wait in line.
    const f1Ran = (Date.parse(f1Done.message.finishedAt) - Date.parse(f1Done.message.startedAt)) / 1000;
    ok(f1Ran > 0 && f1Ran < 60, `the message says when it ended (finishedAt): it ran ${f1Ran.toFixed(1)} s, after its ${f1Row?.waited.toFixed(1)} s in line`);
    ok(f1Msg?.finishedAt === undefined, "…and a message still waiting has no end");

    // No starvation: a free build whose turn has come is ahead of the paid builds that come after it.
    const hold2 = await game(P, "Keep it busy again HOLD");
    const f2 = await game(F2, "A free game that ages in line");
    ok(f2.body?.status === "queued" && f2.body.queue?.ahead === 0, "F2's free build waits, next in line");
    await sleep(3500); // past the 3 s free delay: its turn has come
    const p2 = await game(P2, "A paid game after the free one's turn");
    ok(p2.body?.status === "queued" && p2.body.queue?.ahead === 1, "a paid build after the free build's turn: behind it (no starvation)");
    const sF2 = await watch(F2, f2.body.id);
    const sP2 = await watch(P2, p2.body.id);
    await stop(P, hold2.body.id);
    await sF2.until((e) => e.type === "started");
    ok(!sP2.events.some((e) => e.type === "started"), "the builder free: the free build starts first");
    await sF2.until(finished);
    await sP2.until(finished);
    ok(sP2.events.some((e) => e.type === "started"), "…then the paid one");

    // Stop takes a build out of the line; so does deleting its game.
    const hold3 = await game(P, "Busy for the stops HOLD");
    const f3Before = await credits(F3);
    const f3 = await game(F3, "A free game I stop in line");
    const stopped = await stop(F3, f3.body.id);
    const last = stopped.body?.messages?.at(-1);
    ok(stopped.status === 200 && stopped.body.status === "idle" && stopped.body.queue === undefined, "Stop on a waiting build: 200, idle");
    ok(last?.status === "failed" && last.credits === 0 && /^Stopped/.test(last.text), `its message: "${last?.text}", 0 credits`);
    ok(!(await rowOf(f3.body.id)) && (await credits(F3)).available === f3Before.available, "database: out of QueuedRun; nothing charged");
    const f3b = await game(F3, "A free game whose game I delete");
    ok(f3b.body?.status === "queued", "F3 can queue again (its one build at a time is free)");
    const removed = await call(F3, "DELETE", `/projects/${f3b.body.id}`);
    ok(removed.status === 200 && !(await rowOf(f3b.body.id)), "deleting a game whose build waits: 200, its row gone with it");

    // The wait limit: 15 s after its turn (a free build's turn: 3 s after it was queued), the build leaves the line.
    const f3c = await game(F3, "A free game that waits too long");
    const sF3c = await watch(F3, f3c.body.id);
    const gone = await sF3c.until(finished, 40_000).catch(() => null);
    const waited = gone ? (Date.now() - Date.parse(f3c.body.messages[1].createdAt)) / 1000 : 0;
    ok(gone?.type === "failed" && /waited too long/.test(gone.message.text) && gone.message.credits === 0 && gone.project.status === "idle", `past the wait limit it leaves the line: "${gone?.message.text}", 0 credits`);
    ok(waited >= 18 && waited < 30, `…after ${waited.toFixed(1)} s: its turn (3 s) + the limit (15 s), not before`);
    ok(!sF3c.events.some((e) => e.type === "started") && (await credits(F3)).available === f3Before.available, "it never started; nothing charged");
    ok(gone?.message.startedAt === undefined && gone?.message.finishedAt === undefined, "…and its answer has no build time (it never ran)");

    // The kill switch at a build's turn: tripped while two wait, the paid one still starts and the free one doesn't.
    const f4Before = await credits(F4);
    const f4 = await game(F4, "A free game when the switch trips");
    const p3 = await game(P2, "A paid game when the switch trips");
    ok(f4.body?.status === "queued" && p3.body?.status === "queued", "a free and a paid build wait");
    await db.query(`INSERT INTO "FreeSpend" (day, usd) VALUES (${UTC_TODAY}, 25) ON CONFLICT (day) DO UPDATE SET usd = "FreeSpend".usd + 25`);
    tripped = true;
    const sF4 = await watch(F4, f4.body.id);
    const sP3 = await watch(P2, p3.body.id);
    await stop(P, hold3.body.id);
    const p3Done = await sP3.until(finished);
    const refused = await sF4.until(finished);
    ok(p3Done.type === "done", "the Free kill switch tripped while they waited: the paid build starts and is built");
    ok(refused.type === "failed" && /Free builds were paused/.test(refused.message.text) && refused.message.credits === 0, `at its turn the free one doesn't start: "${refused.message.text.slice(0, 60)}…", 0 credits`);
    ok(!sF4.events.some((e) => e.type === "started") && (await credits(F4)).available === f4Before.available, "it never started; nothing charged");
    await db.query(`UPDATE "FreeSpend" SET usd = greatest(0, usd - 25) WHERE day = ${UTC_TODAY}`);
    tripped = false;

    // A restart keeps the line: the build going goes back to its front once (2026-12-04) and starts again first, the waiting
    // ones keep their order behind it and run.
    const hold4 = await game(P, "Running when the API dies HOLD");
    const p4 = await game(P2, "A paid game waiting through a restart");
    const f5Before = await credits(F5);
    const f5 = await game(F5, "A free game waiting through a restart");
    ok(hold4.body?.status === "running" && p4.body?.status === "queued" && f5.body?.status === "queued" && f5.body.queue?.ahead === 1, "one build going, a paid and a free one waiting (the free one second)");
    for (const s of streams.splice(0)) s.close();
    q.kill(); // no shutdown hooks: as if the server died
    await sleep(1500);
    // A longer wait limit for the API after the restart: the builds that waited through it must not leave the line while
    // the interrupted build, started again first, holds the one builder.
    q = await spawnApi({ ...env, QUEUE_WAIT_MIN: "3" }, q.port);
    let hold4After = null;
    for (let i = 0; i < 20 && hold4After?.status !== "running"; i++) {
      hold4After = (await call(P, "GET", `/projects/${hold4.body.id}`)).body;
      if (hold4After?.status !== "running") await sleep(250);
    }
    const p4After = (await call(P2, "GET", `/projects/${p4.body.id}`)).body;
    const f5After = (await call(F5, "GET", `/projects/${f5.body.id}`)).body;
    const attempt4 = (await db.query(`SELECT attempt FROM "Message" WHERE id = $1`, [hold4After?.messages.at(-1).id ?? ""])).rows[0]?.attempt;
    ok(hold4After?.status === "running" && attempt4 === 2, `after the restart: the build that was going starts again first, from the front of the line (attempt ${attempt4})`);
    const ordered = p4After?.status === "queued" && p4After.queue?.ahead === 0 && f5After?.status === "queued" && f5After.queue?.ahead === 1;
    ok(ordered, `the line kept its order behind it: the paid build next, the free one second${ordered ? "" : ` (got: paid ${p4After?.status} ahead ${p4After?.queue?.ahead}, free ${f5After?.status}, ahead ${f5After?.queue?.ahead})`}`);
    ok(/3 build\(s\) waiting in line/.test(q.output()), "the new API logged the three builds in line (the interrupted one back at the front)");
    ok((await stop(P, hold4.body.id)).status < 300, "the build started again is stopped (HOLD)");
    const sF5 = await watch(F5, f5.body.id);
    const f5Done = await sF5.until(finished, 45_000);
    const f5Ok = f5Done.type === "done" && f5Done.message.credits === 1.7 && f5Done.credits.available === f5Before.available - 1.7;
    ok(f5Ok, `then the free build runs: charged once, 1.7 credits (its hold was taken again, never doubled)${f5Ok ? "" : ` (got: ${f5Done.type}, ${f5Done.message?.credits} credits, "${f5Done.message?.text?.slice(0, 80)}", ${f5Before.available} -> ${f5Done.credits?.available})`}`);
    ok((await db.query(`SELECT count(*)::int AS n FROM "QueuedRun"`)).rows[0].n === 0, "database: the line is empty at the end");
  } finally {
    if (tripped) await db.query(`UPDATE "FreeSpend" SET usd = greatest(0, usd - 25) WHERE day = ${UTC_TODAY}`).catch(() => {});
    for (const s of streams) s.close();
    q.kill();
  }
}

/**
 * The public gallery, play counts and reports, against an API of our own started with TRUST_PROXY=1: a
 * test can then be several visitors (CF-Connecting-IP), and the in-memory limits start from nothing.
 */
/**
 * `admin gallery showcase` (src/gallery/showcase.ts): our six showcase games in the gallery under a TypePlay account, from
 * builds in a games folder of this run's own (GAMES_BUILDS_DIR, for the admin CLI only). On the empty gallery: a missing
 * poster stops it before anything is written; then the six with their names, orientations, kinds, posters and builds, at
 * 0 plays; run again, nothing changes. Beside a tester's game: Popular, New, All and a genre; their share pages, a play
 * and a report work; no player can open or change them. The account and the tester's game go at the end (the gallery
 * checks after this start from an empty gallery).
 */
async function showcaseChecks(db) {
  console.log("the showcase games: admin gallery showcase (an empty gallery, run twice, a tester's game beside them)");
  const OWNER = "typeplay-showcase";
  const SIX = [
    { id: "showracer", build: "show-racer-polished-v3", genre: "racer", name: "Island Rush", orientation: "portrait" },
    { id: "showarcade", build: "show-arcade-polished-v3", genre: "arcade", name: "Sky Stack", orientation: "portrait" },
    { id: "showtd", build: "show-td-polished-v3", genre: "towerdefence", name: "Gingerbread Guard", orientation: "portrait" },
    { id: "showmatch3", build: "show-match3-polished-v3", genre: "puzzle", name: "Petal Pop", orientation: "portrait" },
    { id: "showrunner", build: "show-runner-polished-v3", genre: "runner", name: "Rooftop Ninja", orientation: "landscape" },
    { id: "show3d", build: "show-3d-polished-v3", genre: "platformer", name: "Sky Hopper", orientation: "landscape" },
    // 2026-12-10: the home page's other eight and Black Hole Galaxy (src/gallery/showcase-list.ts).
    { id: "showrobot", build: "robot-runner-v2", genre: "runner", name: "Robot Runner", orientation: "landscape" },
    { id: "showfruit", build: "fruit-match-v2", genre: "puzzle", name: "Fruit Match", orientation: "landscape" },
    { id: "showtown", build: "town-driver-v2", genre: "racer", name: "Town Driver 3D", orientation: "landscape" },
    { id: "shownight", build: "night-runner-v2", genre: "runner", name: "Night Runner", orientation: "landscape" },
    { id: "showfruitnight", build: "fruit-match-night-v2", genre: "puzzle", name: "Fruit Match Night", orientation: "landscape" },
    { id: "showdash", build: "desert-dash-v2", genre: "runner", name: "Desert Dash", orientation: "landscape" },
    { id: "showbox", build: "box-push-v2", genre: "puzzle", name: "Box Push", orientation: "landscape" },
    { id: "showcar", build: "little-car-v2", genre: "racer", name: "Little Car", orientation: "landscape" },
    { id: "showblackhole", build: "black-hole-galaxy-v1", genre: "arcade", name: "Black Hole Galaxy", orientation: "portrait" },
    // 2026-12-26: two more store games of ours.
    { id: "showwheel", build: "almost-a-wheel-v1", genre: "arcade", name: "Almost a Wheel", orientation: "portrait" },
    { id: "showpress", build: "splitpress-v1", genre: "arcade", name: "Splitpress", orientation: "portrait" },
  ];
  // Our store games (`staysOurs`): never handed to a player account.
  const STORE = ["showblackhole", "showwheel", "showpress"];
  const N = SIX.length;
  const builds = join(DATA, `e2e-showcase-builds-${stamp}`);
  for (const g of SIX) {
    mkdirSync(join(builds, g.build), { recursive: true });
    writeFileSync(join(builds, g.build, "game.json"), JSON.stringify({ name: g.name, engine: "4.7.2", pack: "index.pck", orientation: g.orientation }));
    writeFileSync(join(builds, g.build, "index.pck"), "pack");
    if (g.id !== "showtd") writeFileSync(join(builds, g.build, "poster.png"), "png");
  }
  const showcase = () =>
    spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", "gallery", "showcase"], { windowsHide: true, cwd: here, encoding: "utf8", env: { ...process.env, GAMES_BUILDS_DIR: builds } });
  const gallery = async (query) => (await api(null, "GET", `/public/gallery?limit=48&${query}`)).body;
  const rows = async () =>
    JSON.stringify([
      (await db.query(`SELECT * FROM "User" WHERE id = $1`, [OWNER])).rows,
      (await db.query(`SELECT * FROM "Project" WHERE "ownerId" = $1 ORDER BY id`, [OWNER])).rows,
      (await db.query(`SELECT v.* FROM "Version" v JOIN "Project" p ON p.id = v."projectId" WHERE p."ownerId" = $1 ORDER BY v."projectId"`, [OWNER])).rows,
    ]);
  const SC = `dev:e2e-${stamp}-sc@test.local`;
  const OWN_EMAIL = `e2e-${stamp}-own@test.local`;
  const bundles = join(DATA, `e2e-showcase-src-${stamp}`);
  let tester = null;
  try {
    ok((await gallery("sort=new")).total === 0, "the gallery starts empty");
    const early = showcase();
    ok(early.status === 1 && /nothing changed/.test(early.stderr) && /show-td-polished-v3/.test(early.stderr) && /poster\.png/.test(early.stderr), "a poster missing: exit 1, nothing changed, it names the file");
    ok((await gallery("sort=new")).total === 0 && (await db.query(`SELECT 1 FROM "User" WHERE id = $1`, [OWNER])).rowCount === 0, "…the gallery still empty, no account made");
    writeFileSync(join(builds, "show-td-polished-v3", "poster.png"), "png");

    const first = showcase();
    ok(first.status === 0 && new RegExp(`${N} added to the gallery`).test(first.stdout), `admin gallery showcase: ${N} added (${(first.stderr || first.stdout).trim().split("\n").at(-1)})`);
    const page = await gallery("sort=popular");
    const shown = (page?.games ?? []).map((g) => g.id);
    ok(page?.total === N && shown.join() === SIX.map((g) => g.id).join(), `Popular: the ${N}, in the home page's order (${shown.join()})`);
    const same = (page?.games ?? []).every((g, i) => {
      const want = SIX[i];
      return g.name === want.name && g.orientation === want.orientation && g.genre === want.genre && g.buildId === want.build && g.poster === true && g.plays === 0 && g.playsWeek === 0 && g.platform === null;
    });
    ok(same, "each with its name, orientation, kind, build and poster, at 0 plays");
    ok(JSON.stringify(page?.genres) === JSON.stringify({ runner: 4, platformer: 1, puzzle: 4, racer: 3, towerdefence: 1, arcade: 4 }), `the kinds count in the filter (${JSON.stringify(page?.genres)})`);
    ok((await gallery("sort=all&genre=platformer")).games?.map((g) => g.id).join() === "show3d", "the platformer filter: Sky Hopper");
    const before = await rows();
    const again = showcase();
    ok(again.status === 0 && /nothing to change/.test(again.stdout) && (await rows()) === before, "run again: exit 0, nothing to change, the rows exactly as they were");
    const audits = (await db.query(`SELECT details FROM "BillingAudit" WHERE "userId" = $1 AND action = 'gallery_showcase' ORDER BY at`, [OWNER])).rows;
    ok(audits.length === 2 && audits[0].details.added.length === N && audits[1].details.added.length === 0, `the audit: a row per run (${N} added, then none)`);

    console.log("  a newer build: the game's next version (2026-11-07)");
    // A game whose version points at another build than src/gallery/showcase.ts names (as after the 11-04 night's faster
    // builds) moves to the named one as its next version; the old version stays (restorable).
    await db.query(`UPDATE "Version" SET "buildId" = 'show-td-old' WHERE "projectId" = 'showtd' AND n = 1`);
    const moved = showcase();
    const tdVersions = (await db.query(`SELECT n, "buildId", label FROM "Version" WHERE "projectId" = 'showtd' ORDER BY n`)).rows;
    const tdNow = (await db.query(`SELECT "currentVersion", listed, shared FROM "Project" WHERE id = 'showtd'`)).rows[0];
    ok(moved.status === 0 && /1 moved to a newer build/.test(moved.stdout) && /showtd.*as version 2/.test(moved.stdout), `run again with showtd on an older build: it moves (${moved.stdout.trim().split("\n").at(-1)})`);
    ok(tdVersions.map((v) => `${v.n}:${v.buildId}`).join() === "1:show-td-old,2:show-td-polished-v3" && tdNow.currentVersion === 2 && tdNow.listed && tdNow.shared, "…version 2 on the named build, version 1 kept, still listed and shared");
    ok((await gallery("sort=new")).games.find((g) => g.id === "showtd")?.buildId === "show-td-polished-v3", "…and the gallery plays the new build");
    const settled = await rows();
    ok(showcase().status === 0 && (await rows()) === settled, "run once more: nothing changes");
    ok(auditOk(), "admin audit: the ledger's invariants hold with the showcase account (no credits)");

    console.log("  beside a tester's game");
    await api(SC, "GET", "/me");
    const made = await api(SC, "POST", "/projects", { prompt: "A tester's runner GENRE:runner", model: "fast" });
    tester = made.body?.id ?? null;
    if (tester) projects.push(tester);
    const s = tester ? await openEvents(SC, tester) : null;
    const built = s ? await s.until(finished, 60_000).finally(() => s.close()) : null;
    const listed = tester ? await api(SC, "PATCH", `/projects/${tester}`, { shared: true, listed: true }) : null;
    ok(built?.type === "done" && listed?.body?.listed === true, "a tester's game, built, shared and in the gallery");
    ok((await api(null, "POST", `/public/games/${tester}/play`)).status === 204, "…played once");
    const popular = (await gallery("sort=popular")).games.map((g) => g.id);
    ok(popular.join() === [tester, ...SIX.map((g) => g.id)].join(), `Popular: the tester's game (a play this week) first, then the ${N} at 0 plays`);
    const newest = (await gallery("sort=new")).games.map((g) => g.id);
    ok(newest.join() === [tester, ...SIX.map((g) => g.id)].join(), `New: the tester's game (listed after them) first, then the ${N}`);
    const all = (await gallery("sort=all")).games;
    const az = [...all].sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : a.id < b.id ? -1 : 1));
    ok(all.length === N + 1 && all.map((g) => g.id).join() === az.map((g) => g.id).join(), `All: the ${N + 1} A to Z (${all.map((g) => g.name).join(", ")})`);
    ok((await gallery("sort=all&genre=runner")).games.map((g) => g.id).sort().join() === [tester, "showrunner", "showrobot", "shownight", "showdash"].sort().join(), "the runner filter: the four runners and the tester's");

    console.log("  their share pages, plays and reports");
    const pub = await api(null, "GET", "/public/games/showracer");
    ok(pub.status === 200 && pub.body.name === "Island Rush" && pub.body.buildId === "show-racer-polished-v3" && pub.body.poster === true && pub.body.plays === 0, "the share page: Island Rush, its build and poster, 0 plays");
    ok((await api(null, "POST", "/public/games/showracer/play")).status === 204, "a play: 204");
    const counted = (await db.query(`SELECT coalesce(sum(count), 0)::int AS n FROM "PlayCount" WHERE "projectId" = 'showracer'`)).rows[0].n;
    ok(counted === 1 && (await gallery("sort=new")).games.find((g) => g.id === "showracer")?.plays === 1, "…counted: 1 play, in the gallery too");
    ok((await api(null, "POST", "/public/games/showracer/report", { reason: "other", text: "e2e" })).status === 204, "a report: 204");
    ok((await db.query(`SELECT reason, text FROM "GameReport" WHERE "projectId" = 'showracer' AND "handledAt" IS NULL`)).rows.map((r) => `${r.reason}:${r.text}`).join() === "other:e2e", "…stored, open");

    console.log("  no player's to open or change");
    const notMine = await Promise.all([
      api(SC, "GET", "/projects/showracer"),
      api(SC, "PATCH", "/projects/showracer", { name: "Mine now" }),
      api(SC, "PATCH", "/projects/showracer", { listed: false }),
      api(SC, "POST", "/projects/showracer/messages", { text: "Make it mine", model: "fast" }),
      raw(SC, "/projects/showracer/download"),
      api(SC, "DELETE", "/projects/showracer"),
    ]);
    ok(notMine.every((r) => r.status === 404), `a signed-in player: open, rename, unlist, change, download, delete: all 404 (${notMine.map((r) => r.status).join()})`);
    ok(!(await api(SC, "GET", "/projects")).body.some((p) => SIX.some((g) => g.id === p.id)), "…and none of them in the player's own list");
    const taken = await api("dev:showcase@typeplay.invalid", "GET", "/me");
    ok(taken.status === 401 && /another account/.test(taken.body?.message ?? ""), "a sign-in with the account's email: 401, it belongs to another account");
    const still = (await db.query(`SELECT name, listed, shared, "ownerId" FROM "Project" WHERE id = 'showracer'`)).rows[0];
    ok(still?.name === "Island Rush" && still.listed && still.shared && still.ownerId === OWNER, "showracer unchanged after all that");

    console.log("  admin gallery own: the showcase games become one account's projects, with their folders (2026-12-10)");
    // One small game folder as a git repo (as run.mjs keeps every game), bundled once per game: deploy.mjs showcase-src's
    // shape (<id>.bundle in a folder).
    const src = join(bundles, "src");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "NOTES.md"), "# A showcase game\nThe source as the agent left it.\n");
    writeFileSync(join(src, "project.godot"), '[application]\nconfig/name="Showcase"\n');
    const g = (...a) => spawnSync("git", ["-C", src, "-c", "user.name=e2e", "-c", "user.email=e2e@local", ...a], { windowsHide: true, encoding: "utf8" });
    g("init", "-q");
    g("add", "-A");
    g("commit", "-qm", "new: a showcase game");
    const srcHead = g("rev-parse", "HEAD").stdout.trim();
    const bundle = (id) => g("bundle", "create", "-q", join(bundles, `${id}.bundle`), "HEAD", g("symbolic-ref", "--short", "HEAD").stdout.trim());
    const OURS = SIX.filter((x) => !STORE.includes(x.id));
    for (const x of OURS) bundle(x.id);
    const own = (...a) =>
      spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", "gallery", "own", ...a], { windowsHide: true, cwd: here, encoding: "utf8", env: { ...process.env, DATA_DIR: DATA, GAMES_BUILDS_DIR: builds } });
    const OWNT = `dev:${OWN_EMAIL}`;
    await api(OWNT, "GET", "/me");
    ok(admin("plan", OWN_EMAIL, "medium").status === 0 && admin("grant", OWN_EMAIL, "40").status === 0, "Luka's stand-in: an account on Medium + 40 credits");
    ok(own("nobody@test.local", "--from", bundles).status === 1, "an email with no account: exit 1");
    const owners = async () => (await db.query(`SELECT id, "ownerId" FROM "Project" WHERE id = ANY($1) ORDER BY id`, [SIX.map((x) => x.id)])).rows.map((r) => `${r.id}:${r.ownerId}`).join();
    const beforeOwn = await owners();
    const dry = own(OWN_EMAIL, "--from", bundles);
    ok(dry.status === 0 && new RegExp(`${OURS.length} would move`).test(dry.stdout) && STORE.every((id) => new RegExp(`${id}.*stays TypePlay's`).test(dry.stdout)), `the dry run: ${OURS.length} would move, our store games stay ours (${(dry.stderr || dry.stdout).trim().split("\n").at(-1)})`);
    ok((await owners()) === beforeOwn && !existsSync(join(DATA, "projects", "showracer")), "…nothing changed: owners as before, no folder");
    unlinkSync(join(bundles, "showbox.bundle"));
    const missing = own(OWN_EMAIL, "--from", bundles, "--write");
    ok(missing.status === 1 && /nothing changed/.test(missing.stderr) && /showbox\.bundle/.test(missing.stderr) && (await owners()) === beforeOwn, "a bundle missing: exit 1, nothing changed, it names the file");
    bundle("showbox");
    const handed = own(OWN_EMAIL, "--from", bundles, "--write");
    const ownRows = (await db.query(`SELECT p.id, p."ownerId", p.listed, p.shared, v.commit FROM "Project" p JOIN "Version" v ON v."projectId" = p.id AND v.n = p."currentVersion" WHERE p.id = ANY($1)`, [SIX.map((x) => x.id)])).rows;
    const lukaId = (await db.query(`SELECT id FROM "User" WHERE email = $1`, [OWN_EMAIL])).rows[0]?.id;
    ok(handed.status === 0 && new RegExp(`${OURS.length} moved`).test(handed.stdout), `--write: ${OURS.length} moved (${(handed.stderr || handed.stdout).trim().split("\n").at(-1)})`);
    ok(ownRows.filter((r) => r.ownerId === lukaId && r.commit === srcHead && r.listed && r.shared).length === OURS.length && STORE.every((id) => ownRows.find((r) => r.id === id)?.ownerId === OWNER), "…each the account's, its playing version at the folder's commit, still listed and shared; Black Hole Galaxy still ours");
    ok(OURS.every((x) => existsSync(join(DATA, "projects", x.id, ".git", "HEAD")) && existsSync(join(DATA, "projects", x.id, "NOTES.md"))), "…each with its project folder (a git repo with NOTES.md)");
    ok(own(OWN_EMAIL, "--from", bundles).stdout.includes("already this account's"), "run again: already this account's, nothing to move");
    const mine = await api(OWNT, "GET", "/projects/showracer");
    ok(mine.status === 200 && mine.body?.name === "Island Rush", "the new owner opens it in the app");
    ok((await api(OWNT, "GET", "/projects")).body.filter((p) => SIX.some((x) => x.id === p.id)).length === OURS.length, `…and finds the ${OURS.length} in their list`);
    const edit = await api(OWNT, "POST", "/projects/showracer/messages", { text: "Make the car blue", model: "fast" });
    const es = edit.status < 300 ? await openEvents(OWNT, "showracer") : null;
    const edited = es ? await es.until(finished, 60_000).finally(() => es.close()) : null;
    const after = (await db.query(`SELECT "currentVersion" FROM "Project" WHERE id = 'showracer'`)).rows[0];
    ok(edited?.type === "done" && after.currentVersion === 2, `an edit by chat with the fake agent: done, version 2 (${edited?.type ?? edit.status})`);
    const restoreOld = await api(OWNT, "POST", "/projects/showtd/restore", { n: 1 });
    ok(restoreOld.status === 400 && /before this game had its files/.test(restoreOld.body?.message ?? ""), `restoring a version from before its folder: 400, said plainly (${restoreOld.status})`);
    const listedNow = (await gallery("sort=new")).games.map((x) => x.id);
    const pubNow = await api(null, "GET", "/public/games/showracer");
    ok(SIX.every((x) => listedNow.includes(x.id)) && pubNow.status === 200 && !JSON.stringify(pubNow.body).includes(OWN_EMAIL.split("@")[0]), "the gallery still lists all of them; the share page names no maker (TypePlay's game to a visitor)");
    const again2 = showcase();
    ok(again2.status === 0 && /showracer.*'s game since admin gallery own/.test(again2.stdout) && (await db.query(`SELECT "ownerId" FROM "Project" WHERE id = 'showracer'`)).rows[0].ownerId === lukaId, "admin gallery showcase afterwards: exit 0, the moved games left to their owner");
    const icons = spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", "gallery", "icons"], { windowsHide: true, cwd: here, encoding: "utf8" });
    ok(icons.status === 0 && !SIX.some((x) => icons.stdout.includes(x.id)), "admin gallery icons (dry run): no showcase game in its list, whoever owns it");
  } finally {
    await db.query(`DELETE FROM "Project" WHERE id = ANY($1)`, [SIX.map((g) => g.id)]);
    await db.query(`DELETE FROM "User" WHERE email = $1`, [OWN_EMAIL]).catch(() => {});
    for (const g of SIX) rmSync(join(DATA, "projects", g.id), { recursive: true, force: true });
    rmSync(bundles, { recursive: true, force: true });
    if (tester) await api(SC, "DELETE", `/projects/${tester}`).catch(() => {});
    await db.query(`DELETE FROM "User" WHERE id = $1`, [OWNER]);
    await db.query(`DELETE FROM "BillingAudit" WHERE "userId" = $1`, [OWNER]);
    rmSync(builds, { recursive: true, force: true });
  }
  ok((await gallery("sort=new")).total === 0, "afterwards: the gallery empty again for the checks below");
}

/**
 * TypePlay's own change to a player's game (`admin run`, 2026-11-07): the admin CLI writes it into the line, the API takes
 * it in (queue.service `adopt`, every 15 s), the fake agent builds it, and it lands as the game's next version: free, its
 * messages by the TypePlay account, the player's credits untouched, the version before restorable.
 */
async function maintenanceChecks(db) {
  console.log("TypePlay's own changes: admin run (written by the CLI, taken in by the API, free, the next version)");
  const OWNER = "typeplay-showcase";
  const MT = `dev:e2e-${stamp}-mt@test.local`;
  const promptFile = join(DATA, `e2e-maintenance-${stamp}.txt`);
  writeFileSync(promptFile, "Make the game faster and fix its colours (e2e).");
  let id = null;
  try {
    await api(MT, "GET", "/me");
    const made = await api(MT, "POST", "/projects", { prompt: "A tester's runner GENRE:runner", model: "fast" });
    id = made.body?.id ?? null;
    if (id) projects.push(id);
    const s = id ? await openEvents(MT, id) : null;
    const built = s ? await s.until(finished, 60_000).finally(() => s.close()) : null;
    ok(built?.type === "done", "a tester's game, built (version 1)");
    const before = (await api(MT, "GET", "/me")).body.credits.available;

    ok(admin("run", id).status === 1 && admin("run", id, "--text", "x").status === 1, "no --text or no --prompt-file: exit 1");
    ok(admin("run", "nosuchgame1", "--text", "x", "--prompt-file", promptFile).status === 1, "an unknown game: exit 1");
    ok(admin("run", id, "--text", "x", "--prompt-file", promptFile, "--model", "huge").status === 1, "an unknown model: exit 1");

    const live = await openEvents(MT, id);
    const queued = admin("run", id, "--text", "TypePlay update: smoother and clearer colours", "--prompt-file", promptFile, "--model", "smart", "--effort", "high", "--label", "Faster, clearer colours");
    ok(queued.status === 0 && /queued TypePlay's change/.test(queued.stdout), `admin run: queued (${(queued.stderr || queued.stdout).trim().split("\n").at(-1)})`);
    ok(admin("run", id, "--text", "again", "--prompt-file", promptFile).status === 1, "a second one while it waits: exit 1, busy");
    const ended = await live.until(finished, 60_000).finally(() => live.close());
    ok(ended?.type === "done" && ended.version?.n === 2, `taken in by the API within 15 s and built: version 2 (${ended?.type ?? "nothing"})`);

    const game = (await api(MT, "GET", `/projects/${id}`)).body;
    const [ask, answer] = game.messages.slice(-2);
    ok(ask?.role === "user" && ask.text === "TypePlay update: smoother and clearer colours" && ask.by?.name === "TypePlay", "the chat: the request, sent by TypePlay");
    ok(answer?.role === "agent" && answer.status === "done" && answer.credits === 0 && answer.versionN === 2 && answer.model === "smart" && answer.effort === "high", "…the answer: done, 0 credits, version 2, Smart high");
    ok(game.versions.map((v) => `${v.n}:${v.label}`).join("|").endsWith("2:Faster, clearer colours") && game.currentVersion === 2, "version 2 with its label; version 1 still listed (restorable)");
    ok((await api(MT, "GET", "/me")).body.credits.available === before, `the player's credits untouched (${before})`);
    const row = (await db.query(`SELECT m."costUsd", m.plan, m."authorId", (SELECT count(*)::int FROM "CreditEntry" e WHERE e."messageId" = m.id) AS entries, (SELECT count(*)::int FROM "QueuedRun" q WHERE q."messageId" = m.id) AS waiting FROM "Message" m WHERE m.id = $1`, [answer.id])).rows[0];
    ok(row?.authorId === OWNER && row.plan === null && row.entries === 0 && row.waiting === 0 && row.costUsd !== null, "in the database: by the TypePlay account, no plan, no ledger entry, out of the line, its cost kept for us");
    ok((await db.query(`SELECT count(*)::int AS n FROM "CreditBucket" WHERE "userId" = $1`, [OWNER])).rows[0].n === 0, "…and the TypePlay account got no credits (no Free month settled for it)");
    const restored = await api(MT, "POST", `/projects/${id}/restore`, { n: 1 });
    ok(restored.status < 300 && (await api(MT, "GET", `/projects/${id}`)).body.currentVersion === 3, "the player can restore version 1 (as version 3)");
    const status = admin("run", "status", id);
    ok(status.status === 0 && status.stdout.includes(id) && /done/.test(status.stdout) && /→ v2/.test(status.stdout), "admin run status: done → v2");
    ok((await db.query(`SELECT count(*)::int AS n FROM "BillingAudit" WHERE action = 'game_run' AND details->>'projectId' = $1`, [id])).rows[0].n === 1, "the audit: one game_run row");
    ok(admin("run", "showracer", "--text", "x", "--prompt-file", promptFile).status === 1, "a showcase game (no folder here): exit 1");
    ok(auditOk(), "admin audit: the ledger's invariants hold");
  } finally {
    if (id) await api(MT, "DELETE", `/projects/${id}`).catch(() => {});
    rmSync(promptFile, { force: true });
    await db.query(`DELETE FROM "User" WHERE id = $1`, [OWNER]);
    await db.query(`DELETE FROM "BillingAudit" WHERE action = 'game_run'`);
  }
}

async function galleryChecks(db) {
  console.log("the gallery: opt-in, play counts and their limits, the gallery's pages, reports, admin (an API of our own)");
  const { addressKey } = await import("../dist/gallery/limits.js");
  ok(addressKey("203.0.113.9") === "203.0.113.9" && addressKey("::ffff:203.0.113.9") === "203.0.113.9", "an IPv4 address, also when written as IPv6, is one address");
  ok(addressKey("2001:db8:1:2::1") === addressKey("2001:0db8:0001:0002:ffff:0:0:3") && addressKey("2001:db8:1:2::1") !== addressKey("2001:db8:1:3::1"), "IPv6: a whole /64 is one address, the next /64 another");
  const gal = await spawnApi({ TRUST_PROXY: "1" });
  const GA = `dev:e2e-${stamp}-ga@test.local`;
  const GB = `dev:e2e-${stamp}-gb@test.local`;
  const call = async (token, method, path, body, ip) => {
    const send = () =>
      fetchAgain(gal.url + path, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(ip ? { "CF-Connecting-IP": ip } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    const res = await send();
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const play = (id, ip) => call(null, "POST", `/public/games/${id}/play`, undefined, ip);
  const report = (id, body, ip) => call(null, "POST", `/public/games/${id}/report`, body, ip);
  // In search (2026-11-20): the share page's `listed` (index only then) and the sitemap's list.
  const publicOf = (id) => call(null, "GET", `/public/games/${id}`);
  const sitemap = async () => {
    const res = await fetchAgain(`${gal.url}/public/sitemap`);
    return { status: res.status, cache: res.headers.get("cache-control"), games: (await res.json()).games ?? [] };
  };
  const sitemapIds = async () => (await sitemap()).games.map((g) => g.id);
  const playsInDb = async (id) => (await db.query(`SELECT coalesce(sum(count), 0)::int AS n FROM "PlayCount" WHERE "projectId" = $1`, [id])).rows[0].n;
  const listedAt = async (id) => (await db.query(`SELECT "listedAt" FROM "Project" WHERE id = $1`, [id])).rows[0]?.listedAt ?? null;
  const build = async (token, prompt) => {
    const r = await call(token, "POST", "/projects", { prompt, model: "fast" });
    if (r.body?.id) projects.push(r.body.id);
    return r.body?.id ?? null;
  };
  const untilIdle = async (token, id) => {
    for (let i = 0; i < 120 && id; i++) {
      const r = await call(token, "GET", `/projects/${id}`);
      if (r.body?.status === "idle") return r.body;
      await new Promise((res) => setTimeout(res, 500));
    }
    return null;
  };
  /** Every page of the gallery, `limit` at a time: the games in the order served. `also`: more of the query (&genre=, &q=). */
  const gallery = async (sort, limit, also = "") => {
    const games = [];
    let cursor = null;
    for (let i = 0; i < 200; i++) {
      const r = await call(null, "GET", `/public/gallery?sort=${sort}${also}${limit ? `&limit=${limit}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (r.status !== 200) return { status: r.status, games };
      games.push(...r.body.games);
      cursor = r.body.next;
      if (!cursor) break;
    }
    return { status: 200, games };
  };
  try {
    await call(GA, "GET", "/me");
    await call(GB, "GET", "/me");
    ok(admin("plan", emailOf(GA), "high").status === 0 && admin("plan", emailOf(GB), "high").status === 0, "two makers on High (two builds at a time)");
    // GENRE: the fake agent writes the word into the game's GENRE file, as run.mjs does with the genre skill it picked.
    const g1 = await build(GA, "A gallery game, one GENRE:runner");
    const g2 = await build(GA, "A gallery game, two");
    const g4 = await build(GB, "A gallery game, four GENRE:puzzle");
    for (const [t, id] of [[GA, g1], [GA, g2], [GB, g4]]) await untilIdle(t, id);
    const g3 = await build(GA, "A gallery game, three GENRE:<b>runner</b>");
    const g5 = await build(GB, "A gallery game that will FAIL");
    await untilIdle(GA, g3);
    await untilIdle(GB, g5);
    const ours = [g1, g2, g3, g4];
    const mine = (games) => games.filter((g) => ours.includes(g.id)).map((g) => g.id).join();
    ok(ours.every(Boolean) && !!g5 && (await call(GB, "GET", `/projects/${g5}`)).body?.buildId === null, "four built games, and one whose build failed");

    console.log("  opt-in: share first, then the gallery");
    const fresh = (await call(GA, "GET", `/projects/${g1}`)).body;
    ok(fresh.listed === false && fresh.plays === 0 && fresh.galleryHidden === false, "a new game: not in the gallery, 0 plays, not hidden");
    const early = await call(GA, "PATCH", `/projects/${g1}`, { listed: true });
    ok(early.status === 400 && early.body.error === "bad_request" && /Share the game first/.test(early.body.message), "the gallery before sharing: 400, share it first");
    ok((await call(GA, "PATCH", `/projects/${g1}`, { listed: "yes" })).body?.error === "bad_request", "listed must be true or false");
    ok((await call(GA, "PATCH", `/projects/${g1}`, { shared: false, listed: true })).status === 400, "unshare and list at once: 400");
    ok((await call(GB, "PATCH", `/projects/${g1}`, { shared: true, listed: true })).status === 404, "another user can't list it (404)");
    const both = await call(GA, "PATCH", `/projects/${g1}`, { shared: true, listed: true });
    ok(both.status === 200 && both.body.shared === true && both.body.listed === true, "share and list in one go");
    const pubListed = await publicOf(g1);
    ok(pubListed.status === 200 && pubListed.body.listed === true && pubListed.body.genre === "runner", "its share page: listed (so it may be in search), with its genre");
    ok(Object.keys(pubListed.body).sort().join() === "buildId,builtAt,genre,icon,id,listed,listedAt,name,orientation,pitch,platform,plays,poster,shot,updatedAt", "the share page's game carries nothing about its maker");
    // Milliseconds from SQL: node-postgres reads a timestamp without a time zone as this PC's local time, the API as UTC.
    const listedMs = (await db.query(`SELECT round(extract(epoch FROM "listedAt") * 1000)::bigint AS ms FROM "Project" WHERE id = $1`, [g1])).rows[0]?.ms;
    ok(Date.parse(pubListed.body.listedAt) === Number(listedMs) && Number.isFinite(Date.parse(pubListed.body.builtAt)), "…when it went into the gallery, and when its playing version was made");
    const firstListed = await listedAt(g1);
    ok(firstListed instanceof Date, "database: listedAt set");
    const unshared = (await call(GA, "PATCH", `/projects/${g1}`, { shared: false })).body;
    ok(unshared.shared === false && unshared.listed === false, "unsharing takes it out of the gallery too");
    ok((await call(GA, "PATCH", `/projects/${g1}`, { shared: true })).body?.listed === false, "sharing again doesn't put it back in the gallery by itself");
    const linkOnly = await publicOf(g1);
    ok(linkOnly.status === 200 && linkOnly.body.listed === false && linkOnly.body.listedAt === null, "shared by link only: the share page plays, not listed (it stays out of search), no gallery date");
    await new Promise((r) => setTimeout(r, 30));
    const back = await call(GA, "PATCH", `/projects/${g1}`, { listed: true });
    ok(back.body?.listed === true && (await listedAt(g1))?.getTime() === firstListed.getTime(), "back in the gallery: listedAt stays the first one (no jumping up in New)");
    ok((await publicOf(g1)).body?.listed === true, "…and its share page is listed again");
    ok((await play(g2, "198.51.100.1")).status === 204 && (await playsInDb(g2)) === 0, "a play of a private game: 204, nothing counted");
    ok((await play("NOPE!", "198.51.100.1")).status === 404, "a play of something that isn't a game id: 404");
    for (const [t, id] of [[GA, g2], [GA, g3], [GB, g4]]) {
      await new Promise((r) => setTimeout(r, 20));
      await call(t, "PATCH", `/projects/${id}`, { shared: true, listed: true });
    }

    console.log("  play counts");
    const sent = [];
    for (let i = 0; i < 4; i++) sent.push((await play(g1, "198.51.100.7")).status);
    ok(sent.every((s) => s === 204) && (await playsInDb(g1)) === 3, "one address: 3 plays an hour of a game count, the 4th doesn't (204 all the same)");
    await play(g1, "198.51.100.8");
    ok((await playsInDb(g1)) === 4, "another address counts");
    for (const ip of ["2001:db8:7:7::1", "2001:db8:7:7::2", "2001:db8:7:7:abcd::3", "2001:db8:7:7::4"]) await play(g3, ip);
    ok((await playsInDb(g3)) === 3, "IPv6: four addresses in one /64 count as one (3 plays)");
    // 60 plays an hour from one address in all: 60 plays of games that don't exist use them up, then a real one doesn't count.
    for (let i = 0; i < 60; i++) await play(`zz${stamp}p${i}`, "198.51.100.9");
    await play(g2, "198.51.100.9");
    ok((await playsInDb(g2)) === 0, "one address past 60 plays an hour (of any games): not counted");
    await play(g2, "198.51.100.10");
    ok((await playsInDb(g2)) === 1, "another address still counts meanwhile");
    const flood = await Promise.all(Array.from({ length: 125 }, (_, i) => play(g4, `203.0.113.${i + 1}`)));
    ok(flood.every((r) => r.status === 204) && (await playsInDb(g4)) === 120, "a game takes at most 120 plays a minute, whatever the addresses (125 sent, 120 counted)");
    const view = (await call(GA, "GET", `/projects/${g1}`)).body;
    const list = (await call(GA, "GET", "/projects")).body;
    ok(view.plays === 4 && list.find((g) => g.id === g1)?.plays === 4, "the maker sees 4 plays on the game page and in the list");
    ok((await call(null, "GET", `/public/games/${g1}`)).body?.plays === 4, "the share page gets the 4 plays");
    const columns = async (table) => (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name`, [table])).rows.map((r) => r.column_name).join();
    ok((await columns("PlayCount")) === "count,day,projectId", "database: a play count is a game, a day and a number: no address, no visitor id");
    ok((await columns("GameReport")) === "createdAt,handledAt,id,projectId,reason,text", "database: a report keeps nothing about who sent it");
    // Plays from before the week: in the total, not in Popular.
    await db.query(`INSERT INTO "PlayCount" ("projectId", day, count) VALUES ($1, (now() AT TIME ZONE 'UTC')::date - 10, 1000)`, [g2]);

    console.log("  the gallery's pages");
    const pop = await gallery("popular");
    ok(pop.status === 200 && mine(pop.games) === [g4, g1, g3, g2].join(), "Popular: most plays in the last 7 days first (120, 4, 3, 1)");
    const g2Card = pop.games.find((g) => g.id === g2);
    ok(g2Card?.plays === 1001 && g2Card.playsWeek === 1, "a card shows all-time plays (1001); Popular sorts by the week's (1)");
    const neu = await gallery("new");
    ok(neu.status === 200 && mine(neu.games) === [g4, g3, g2, g1].join(), "New: the latest to join the gallery first");
    const paged = await gallery("popular", 2);
    ok(mine(paged.games) === [g4, g1, g3, g2].join() && new Set(paged.games.map((g) => g.id)).size === paged.games.length && paged.games.length === pop.games.length, "Popular two at a time: the same order, every game once");
    const pagedNew = await gallery("new", 1);
    ok(mine(pagedNew.games) === [g4, g3, g2, g1].join() && pagedNew.games.length === neu.games.length, "New one at a time: the same order, every game once");
    const card = pop.games.find((g) => g.id === g1);
    ok(Object.keys(card ?? {}).sort().join() === "buildId,genre,icon,id,listedAt,name,orientation,platform,plays,playsWeek,poster,shot", "a card carries the game and its figures, nothing about its maker");
    const genres = (await gallery("new")).games;
    ok(genres.find((g) => g.id === g1)?.genre === "runner" && genres.find((g) => g.id === g4)?.genre === "puzzle" && genres.find((g) => g.id === g3)?.genre === null && genres.find((g) => g.id === g2)?.genre === null, "genre: the build's GENRE file when it names a genre skill, else null");
    ok((await db.query(`SELECT genre::text AS genre FROM "Project" WHERE id = $1`, [g1])).rows[0]?.genre === "runner", "database: the build kept the genre on the game (what the filter reads)");

    console.log("  the gallery as a library: genre, search, A to Z, the counts");
    // Listing again reads the genre from the folder (games built before builds kept it); a fresh API fills in the rest.
    writeFileSync(join(DATA, "projects", g3, "GENRE"), "racer\n");
    await call(GA, "PATCH", `/projects/${g3}`, { listed: true });
    ok((await gallery("new")).games.find((g) => g.id === g3)?.genre === "racer", "listing (again) takes the genre from the game's folder");
    writeFileSync(join(DATA, "projects", g2, "GENRE"), "towerdefence\n");
    const fresh2 = await spawnApi();
    fresh2.kill();
    ok((await db.query(`SELECT genre::text AS genre FROM "Project" WHERE id = $1`, [g2])).rows[0]?.genre === "towerdefence" && fresh2.output().includes("filled in from their folders"), "an API that starts fills in the genre of gallery games that have none, from their folders");
    for (const [t, id, name] of [[GA, g1, "banana run"], [GA, g2, "Zebra Quest 100%_off"], [GA, g3, "Cherry drift"], [GB, g4, "apple zebra dash"]]) await call(t, "PATCH", `/projects/${id}`, { name });
    const az = await gallery("all");
    ok(az.status === 200 && mine(az.games) === [g4, g1, g3, g2].join(), "All: A to Z by name, in any case (apple, banana, Cherry, Zebra)");
    const azPaged = await gallery("all", 1);
    ok(mine(azPaged.games) === [g4, g1, g3, g2].join() && azPaged.games.length === az.games.length && new Set(azPaged.games.map((g) => g.id)).size === az.games.length, "All one at a time: the same order, every game once");
    const byGenre = await gallery("new", 1, "&genre=runner");
    ok(mine(byGenre.games) === g1 && byGenre.games.every((g) => g.genre === "runner"), "genre=runner: only runners, page by page");
    const search = async (q, also = "") => mine((await gallery("popular", undefined, `&q=${encodeURIComponent(q)}${also}`)).games);
    ok((await search("zebra")).split(",").sort().join() === [g2, g4].sort().join(), "search: a word anywhere in the name, any case");
    ok((await search("quest zebra")) === g2 && (await search("  ZEBRA   dash ")) === g4, "search: every word, in any order; spaces tidied");
    ok((await search("%")) === g2 && (await search("_")) === g2, "search: % and _ are letters, not wildcards");
    ok((await search("zebra", "&genre=puzzle")) === g4 && (await search("nothing like this")) === "", "search within a genre; no match: no games");
    const head = (await call(null, "GET", "/public/gallery?sort=new&limit=1")).body;
    const everyGame = (await gallery("new")).games;
    const per = (genre) => everyGame.filter((g) => g.genre === genre).length;
    ok(head.total === everyGame.length && ["runner", "puzzle", "racer", "towerdefence"].every((g) => (head.genres[g] ?? 0) === per(g)) && Object.values(head.genres).every((n) => n > 0), "a first page counts the games, and the whole gallery's per genre (none: left out)");
    const headZebra = (await call(null, "GET", "/public/gallery?sort=all&q=zebra&genre=puzzle")).body;
    ok(headZebra.total === 1 && headZebra.genres.runner === per("runner"), "the total counts what matches the genre and the search; the genres don't follow them");
    const later = (await call(null, "GET", `/public/gallery?sort=new&limit=1&cursor=${encodeURIComponent(head.next)}`)).body;
    ok(later.games.length === 1 && later.total === undefined && later.genres === undefined, "a later page: no counts");
    await db.query(`UPDATE "Project" SET shared = true, listed = true, "listedAt" = now() AT TIME ZONE 'UTC' WHERE id = $1`, [g5]);
    ok(!(await gallery("new")).games.some((g) => g.id === g5), "listed and shared but never built (planted): not in the gallery");
    ok((await publicOf(g5)).status === 404 && !(await sitemapIds()).includes(g5), "…no share page (404) and not in the sitemap");
    await db.query(`UPDATE "Project" SET shared = false, listed = false WHERE id = $1`, [g5]);
    await call(GA, "PATCH", `/projects/${g3}`, { shared: false });
    ok(!mine((await gallery("new")).games).includes(g3), "unshared: out of the gallery");
    await call(GA, "PATCH", `/projects/${g3}`, { shared: true });
    ok(!mine((await gallery("new")).games).includes(g3), "shared again, not listed: still out");

    console.log("  in search: the sitemap's list (GET /public/sitemap)");
    const sm = await sitemap();
    const inGalleryNow = (await gallery("new")).games.map((g) => g.id);
    ok(sm.status === 200 && sm.cache === "public, max-age=300", `200, cached 5 minutes (${sm.cache})`);
    ok(sm.games.map((g) => g.id).sort().join() === [...inGalleryNow].sort().join() && mine(sm.games).split(",").sort().join() === [g1, g2, g4].sort().join(), "it lists exactly the gallery's games");
    ok(!sm.games.some((g) => g.id === g3) && (await publicOf(g3)).body?.listed === false, "a game shared by link only: not in it, its share page not listed");
    ok(sm.games.every((g) => Object.keys(g).sort().join() === "id,updatedAt" && Number.isFinite(Date.parse(g.updatedAt))), "each game: its id and a date, nothing else");
    ok(sm.games.every((g, i) => i === 0 || Date.parse(sm.games[i - 1].updatedAt) >= Date.parse(g.updatedAt)), "newest first");
    // As milliseconds in SQL: node-postgres reads a timestamp without a time zone as this PC's local time, Prisma as UTC.
    const changedMs = (await db.query(`SELECT round(extract(epoch FROM GREATEST(v."createdAt", p."listedAt")) * 1000)::bigint AS ms FROM "Project" p JOIN "Version" v ON v."projectId" = p.id AND v.n = p."currentVersion" WHERE p.id = $1`, [g1])).rows[0]?.ms;
    const g1Date = sm.games.find((g) => g.id === g1)?.updatedAt;
    ok(changedMs != null && Date.parse(g1Date) === Number(changedMs), `a game's date: the later of its playing version and its going into the gallery (${g1Date})`);
    const { SITEMAP_MAX } = await import("../dist/gallery/gallery.service.js");
    ok(SITEMAP_MAX === 50_000, "at most 50,000 games (one sitemap file's limit)");
    {
      // Kept in memory (SITEMAP_CACHE_MS, 5 minutes on the live server): a flood of sitemap.xml reads asks once.
      const kept = await spawnApi({ TRUST_PROXY: "1", SITEMAP_CACHE_MS: "60000" });
      try {
        const read = async (url) => (await (await fetchAgain(`${url}/public/sitemap`)).json()).games.map((g) => g.id);
        const before = await read(kept.url);
        await db.query(`UPDATE "Project" SET listed = false WHERE id = $1`, [g4]);
        const again = await read(kept.url);
        const fresh = await read(gal.url);
        ok(before.includes(g4) && again.join() === before.join() && !fresh.includes(g4), "kept: a second read within its time gives the same list (an API with it off sees the change)");
      } finally {
        await db.query(`UPDATE "Project" SET listed = true WHERE id = $1`, [g4]);
        kept.kill();
      }
    }
    const popCursor = (await call(null, "GET", "/public/gallery?sort=popular&limit=1")).body.next;
    const bad = await Promise.all(
      ["sort=best", "cursor=nonsense", "limit=49", "limit=0", "genre=space", `q=${"a".repeat(61)}`, `sort=all&cursor=${encodeURIComponent(popCursor)}`].map((q) => call(null, "GET", `/public/gallery?${q}`)),
    );
    ok(bad.every((r) => r.status === 400 && r.body?.error === "bad_request"), "a bad sort, cursor, limit or genre, a search past 60 letters, another order's cursor: 400");
    ok((await call(null, "GET", `/public/gallery?q=${"a".repeat(60)}`)).status === 200, "a search of 60 letters is fine");

    console.log("  admin: hide and unhide");
    const before = (await call(GA, "GET", `/projects/${g2}`)).body;
    ok(admin("gallery", "hide", g2, "e2e", "check").status === 0, "admin gallery hide");
    ok(!mine((await gallery("new")).games).includes(g2) && (await call(null, "GET", `/public/games/${g2}`)).status === 200, "hidden: out of the gallery, its share link still works");
    ok((await publicOf(g2)).body?.listed === false && !(await sitemapIds()).includes(g2), "hidden: its share page isn't listed (out of search), not in the sitemap");
    const hiddenView = (await call(GA, "GET", `/projects/${g2}`)).body;
    ok(hiddenView.galleryHidden === true && hiddenView.listed === true, "the maker's view: still listed, and hidden (the Share menu says so)");
    ok((await db.query(`SELECT "hiddenReason" FROM "Project" WHERE id = $1`, [g2])).rows[0]?.hiddenReason === "e2e check", "database: the admin's reason");
    ok(admin("gallery", "unhide", g2).status === 0 && mine((await gallery("new")).games).includes(g2), "admin gallery unhide: back in");
    ok((await publicOf(g2)).body?.listed === true && (await sitemapIds()).includes(g2), "unhidden: listed and in the sitemap again");
    ok((await call(GA, "GET", `/projects/${g2}`)).body.updatedAt === before.updatedAt, "hide and unhide don't move the game up its maker's list");

    console.log("  reports");
    ok((await report(g5, { reason: "other" }, "192.0.2.1")).status === 404, "a report on a game that isn't shared: 404");
    ok((await report(g1, { reason: "rude" }, "192.0.2.1")).body?.error === "bad_request", "a reason not on the list: 400");
    ok((await report(g1, { reason: "other", text: "x".repeat(501) }, "192.0.2.1")).body?.error === "bad_request", "501 letters: 400");
    ok((await report(g1, { reason: "other", text: 5 }, "192.0.2.1")).body?.error === "bad_request", "text that isn't text: 400");
    ok((await report(g4, { reason: "copied", text: "  Looks like\u0007 a copy\nof Mario  " }, "192.0.2.1")).status === 204, "a report: 204");
    const rows = (await db.query(`SELECT reason, text, "handledAt" FROM "GameReport" WHERE "projectId" = $1`, [g4])).rows;
    ok(rows.length === 1 && rows[0].reason === "copied" && rows[0].text === "Looks like a copy of Mario" && rows[0].handledAt === null, "database: the reason and the line, tidied to one line without control characters");
    const twice = await report(g4, { reason: "copied" }, "192.0.2.1");
    ok(twice.status === 429 && twice.body.error === "too_many", "the same address about the same game again: 429 too_many");
    for (let i = 0; i < 5; i++) await report(`zz${stamp}r${i}`, { reason: "other" }, "192.0.2.2");
    ok((await report(g1, { reason: "other" }, "192.0.2.2")).status === 429, "5 reports an hour from one address, then 429");
    ok((await report(g4, { reason: "copied" }, "192.0.2.3")).status === 204 && (await call(GB, "GET", `/projects/${g4}`)).body.galleryHidden === false, "2 open reports: still in the gallery");
    ok((await report(g4, { reason: "scam" }, "192.0.2.4")).status === 204, "a third report from a third address");
    const auto = (await call(GB, "GET", `/projects/${g4}`)).body;
    ok(auto.galleryHidden === true && !mine((await gallery("new")).games).includes(g4) && (await call(null, "GET", `/public/games/${g4}`)).status === 200, "3 open reports: out of the gallery by itself; the share link still works");
    ok((await publicOf(g4)).body?.listed === false && !(await sitemapIds()).includes(g4), "…its share page isn't listed, not in the sitemap");
    ok((await db.query(`SELECT count(*)::int AS n FROM "BillingAudit" WHERE "userId" = $1 AND actor = 'job:reports' AND action = 'gallery_hide'`, [devId(GB)])).rows[0].n === 1, "audited (actor job:reports)");
    const open = admin("gallery", "reports");
    ok(open.status === 0 && open.stdout.includes(g4) && open.stdout.includes("3 reports, waiting for a look") && open.stdout.includes('"Looks like a copy of Mario"'), "admin gallery reports: the game, why it is hidden, the reports' words");
    ok(admin("gallery", "unhide", g4).status === 0 && (await call(GB, "GET", `/projects/${g4}`)).body.galleryHidden === false && mine((await gallery("new")).games).includes(g4), "admin gallery unhide: back in the gallery");
    ok(!admin("gallery", "reports").stdout.includes(g4) && admin("gallery", "reports", "--all").stdout.includes("(handled)"), "its reports are handled: off the open list, still in --all");
    await report(g1, { reason: "hate" }, "192.0.2.5");
    ok(admin("gallery", "dismiss", g1).status === 0 && !admin("gallery", "reports").stdout.includes(g1) && mine((await gallery("new")).games).includes(g1), "admin gallery dismiss: the reports handled, the game stays");
    // Security review 10-20: a game keeps at most MAX_OPEN_REPORTS open reports; past that a report is thanked and not
    // stored, so made-up addresses (an IPv6 /48 is 65,536 /64s) can't fill the database with one game's reports.
    const { MAX_OPEN_REPORTS } = await import("../dist/gallery/gallery.service.js");
    const reportFlood = [];
    for (let i = 0; i < MAX_OPEN_REPORTS + 5; i++) reportFlood.push((await report(g1, { reason: "other", text: "a flood" }, `198.51.100.${i + 1}`)).status);
    const keptOpen = (await db.query(`SELECT count(*)::int AS n FROM "GameReport" WHERE "projectId" = $1 AND "handledAt" IS NULL`, [g1])).rows[0].n;
    ok(reportFlood.every((s) => s === 204) && keptOpen === MAX_OPEN_REPORTS, `${MAX_OPEN_REPORTS + 5} reports from as many addresses: all thanked (204), ${MAX_OPEN_REPORTS} kept (${keptOpen})`);
    ok(admin("gallery", "unshare", g1, "e2e").status === 0, "admin gallery unshare");
    const un = (await call(GA, "GET", `/projects/${g1}`)).body;
    ok(un.shared === false && un.listed === false && (await call(null, "GET", `/public/games/${g1}`)).status === 404 && !mine((await gallery("new")).games).includes(g1), "unshared by an admin: the share page 404s, out of the gallery");
    ok(!(await sitemapIds()).includes(g1), "…and out of the sitemap");
    ok(admin("gallery", "hide").status === 1 && admin("gallery", "hide", "nosuchgame1").status === 1, "a missing game id, or an unknown one: exit 1");
    const actions = (await db.query(`SELECT action FROM "BillingAudit" WHERE "userId" = $1 AND actor LIKE 'admin:%' ORDER BY at`, [devId(GA)])).rows.map((r) => r.action).join();
    ok(actions === "plan,gallery_hide,gallery_unhide,gallery_dismiss,gallery_unshare", `every gallery command wrote an audit row (${actions})`);
  } finally {
    gal.kill();
  }
}

/**
 * "Send feedback" (beta 1) against the main API: POST /feedback's checks (nothing stored for a bad one), what a note keeps
 * (the words as written, the page without its query, the browser, the game, its answer and the version then), the 10 a
 * day, the export, `admin feedback list | show | done` and their audit rows, a deleted game, a closed account.
 */
async function feedbackChecks(db, othersGame) {
  console.log("feedback: the note and its checks, the 10 a day, the export, admin feedback list | show | done");
  const FB = `dev:e2e-${stamp}-fb@test.local`;
  const fbId = devId(FB);
  const UA = "Mozilla/5.0 (e2e) TypePlayTest/1.0";
  const post = (token, body) =>
    fetchAgain(API + "/feedback", {
      method: "POST",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const notes = async () => Number((await db.query(`SELECT count(*) FROM "Feedback" WHERE "userId" = $1`, [fbId])).rows[0].count);
  const game = (await api(FB, "POST", "/projects", { prompt: "A frog that hops over logs", model: "fast" })).body;
  projects.push(game.id);
  const ev = await openEvents(FB, game.id);
  await ev.until(finished);
  ev.close();
  const full = (await api(FB, "GET", `/projects/${game.id}`)).body;
  const answer = full.messages.findLast((m) => m.role === "agent");
  ok(full.currentVersion === 1 && answer?.status === "done", "a game at version 1, its answer done");

  ok((await post(null, { text: "Hi", page: "/create" })).status === 401, "no sign-in: 401");
  const bad = [
    [{ page: "/create" }, 400, "no text"],
    [{ text: "  \n\t ", page: "/create" }, 400, "only spaces"],
    [{ text: 42, page: "/create" }, 400, "text that isn't text"],
    [{ text: "x".repeat(4001), page: "/create" }, 400, "4,001 letters"],
    [{ text: "Hi", expected: "y".repeat(4001), page: "/create" }, 400, "what they expected: 4,001 letters"],
    [{ text: "Hi" }, 400, "no page"],
    [{ text: "Hi", page: "create" }, 400, "a page without its slash"],
    [{ text: "Hi", page: "/a b" }, 400, "a page with a space"],
    [{ text: "Hi", page: "/x".repeat(101) }, 400, "a page over 200 characters"],
    [{ text: "Hi", page: "/games", gameId: othersGame }, 404, "another user's game"],
    [{ text: "Hi", page: "/games", gameId: "nosuchgame" }, 404, "no such game"],
    [{ text: "Hi", page: "/games", messageId: answer.id }, 400, "a message without its game"],
    [{ text: "Hi", page: "/games", gameId: game.id, messageId: randomUUID() }, 400, "a message that isn't the game's"],
  ];
  for (const [body, status, what] of bad) {
    const r = await post(FB, body);
    ok(r.status === status && r.body?.error === (status === 404 ? "not_found" : "bad_request") && r.body.message, `${what}: ${status}, said plainly`);
  }
  ok((await notes()) === 0, "none of them stored a note");

  const words = "Le jeu s'est figé \u{1F438}\u{1F468}‍\u{1F469}‍\u{1F467}\nთამაში გაიყინა\u0007 after the second log";
  const r1 = await post(FB, { text: `  ${words}\r\n`, expected: "  The third log  ", page: `/games/${game.id}?tab=play#top`, gameId: game.id, messageId: answer.id });
  ok(r1.status === 201 && /^[a-z0-9]{10}$/.test(r1.body?.id ?? ""), "a note with the game attached: 201 and a 10-letter id");
  const row = (await db.query(`SELECT * FROM "Feedback" WHERE id = $1`, [r1.body?.id])).rows[0];
  ok(row?.text === words.replace("\u0007", "") && row.expected === "The third log", "kept as written: the line break, emoji and Georgian; the control character dropped; trimmed");
  ok(row?.page === `/games/${game.id}` && row.browser === UA, "the page without its query, the browser from the User-Agent header");
  ok(row?.projectId === game.id && row.messageId === answer.id && row.versionN === 1 && row.buildId === `${game.id}-v1`, "the game, its answer and the version playing then (build v1)");
  ok((await post(FB, { text: "ა".repeat(4000), page: "/create" })).status === 201, "4,000 Georgian letters: 201");
  const r3 = await post(FB, { text: "No game this time", expected: "", page: "/account" });
  const row3 = (await db.query(`SELECT expected, "projectId", "versionN" FROM "Feedback" WHERE id = $1`, [r3.body?.id])).rows[0];
  ok(r3.status === 201 && row3?.expected === null && row3.projectId === null && row3.versionN === null, "without a game, and an empty 'expected': stored as nothing");
  for (let i = 0; i < 7; i++) await post(FB, { text: `Note ${i + 4}`, page: "/games" });
  const over = await post(FB, { text: "One more", page: "/games" });
  ok(over.status === 429 && over.body?.error === "too_many" && /10 notes today/.test(over.body.message), "the 11th note in a day: 429 too_many, said plainly");
  ok((await notes()) === 10, "10 notes stored");

  const exp = await raw(FB, "/me/export");
  const data = exp.status === 200 ? JSON.parse(exp.buf.toString("utf8")) : {};
  ok(
    data.feedback?.length === 10 && data.feedback.some((f) => f.id === r1.body.id && f.gameId === game.id && f.messageId === answer.id && f.text === row.text && f.done === false),
    "the export carries the account's notes",
  );

  const open = admin("feedback", "list", "--open");
  ok(open.status === 0 && open.stdout.includes(r1.body.id) && open.stdout.includes(emailOf(FB)) && /OPEN/.test(open.stdout), "admin feedback list --open: the note, who sent it, OPEN");
  const show = admin("feedback", "show", r1.body.id);
  ok(
    show.status === 0 &&
      show.stdout.includes(`play.html?g=${game.id}-v1`) &&
      show.stdout.includes("თამაში") &&
      show.stdout.includes("The third log") &&
      show.stdout.includes(UA) &&
      !show.stdout.includes("\u0007"),
    "admin feedback show: the build to play, the words (Georgian kept), what they expected, the browser",
  );
  ok(
    admin("feedback", "done", r1.body.id).status === 0 && !admin("feedback", "list", "--open").stdout.includes(r1.body.id) && admin("feedback", "list").stdout.includes(r1.body.id),
    "admin feedback done: out of list --open, still in list",
  );
  ok(/already done/.test(admin("feedback", "done", r1.body.id).stdout), "done twice: says so");
  ok(admin("feedback", "show", "nosuchnote").status === 1 && admin("feedback", "show").status === 1 && admin("feedback", "nothing").status === 1, "an unknown id, no id, an unknown command: exit 1");
  const actions = (await db.query(`SELECT action FROM "BillingAudit" WHERE "userId" = $1 AND actor LIKE 'admin:%' ORDER BY at`, [fbId])).rows.map((r) => r.action).join();
  ok(actions === "feedback_show,feedback_done,feedback_done", `admin show and done wrote audit rows (${actions})`);

  ok((await api(FB, "DELETE", `/projects/${game.id}`)).status === 200, "the game deleted");
  const kept = (await db.query(`SELECT "projectId", "messageId", text FROM "Feedback" WHERE id = $1`, [r1.body.id])).rows[0];
  ok(kept?.projectId === null && kept.messageId === null && kept.text === row.text, "a deleted game leaves the note, without the game");
  ok(/deleted since/.test(admin("feedback", "show", r1.body.id).stdout), "admin feedback show: the game was deleted since");
  ok((await api(FB, "DELETE", "/me", { confirm: "DELETE" })).status === 200 && (await notes()) === 0, "closing the account deletes its notes");
}

/**
 * The closed beta (BETA_INVITE_ONLY), against an API of our own started with it on: an uninvited email is 403
 * invite_only on every signed-in route and makes no user; an invite lets it in (Gmail's dots, a +tag and capitals don't
 * matter), admin grant works for it, removing the invite locks the account out again; ADMIN_EMAILS always get in;
 * admin invite add | list | remove and their audit rows. The main API runs with it off (this PC's default): every other
 * check in this file is "as today".
 */
async function inviteChecks(db) {
  console.log("the closed beta: invite only on an API of our own (BETA_INVITE_ONLY=1); admin invite add | list | remove");
  const { inviteMatch } = await import("../dist/beta/invites.js");
  const { emailHash } = await import("../dist/auth/tombstone.js");
  ok(
    inviteMatch("Luka.L+beta@Gmail.com") === "lukal@gmail.com" && inviteMatch("a.b@googlemail.com") === "ab@gmail.com" && inviteMatch("A.B+x@Example.com") === "a.b+x@example.com",
    "matching: Gmail without its dots and +tag, other domains as they are",
  );
  ok((await (await fetchAgain(`${API}/health`)).json()).inviteOnly === false, "the main API (this PC's default): invite only off, so every check above ran as today");
  const BOSS = `dev:e2e-${stamp}-boss@test.local`;
  const beta = await spawnApi({ BETA_INVITE_ONLY: "1", ADMIN_EMAILS: emailOf(BOSS) });
  const U = `dev:e2e-${stamp}-u@test.local`; // never invited
  const I = `dev:e2e-${stamp}-inv@gmail.com`; // invited as written below
  const given = `E2E-${stamp}-I.N.V+beta@Gmail.com`;
  const call = async (token, method, path, body) => {
    const send = () =>
      fetchAgain(beta.url + path, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    const res = await send();
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 80) };
    }
    return { status: res.status, body: parsed };
  };
  try {
    ok((await (await fetchAgain(`${beta.url}/health`)).json()).inviteOnly === true, "/health says inviteOnly: true");
    const routes = [
      ["GET", "/me"],
      ["GET", "/estimate?kind=new&model=fast"],
      ["GET", "/me/usage"],
      ["GET", "/me/export"],
      ["DELETE", "/me", { confirm: "DELETE" }],
      ["GET", "/projects"],
      ["POST", "/projects", { prompt: "A game for a stranger", model: "fast" }],
      ["GET", "/projects/abcdefghij"],
      ["GET", "/projects/abcdefghij/events"],
      ["POST", "/projects/abcdefghij/messages", { text: "Add coins", model: "fast" }],
      ["POST", "/projects/abcdefghij/restore", { n: 1 }],
      ["POST", "/projects/abcdefghij/cancel"],
      ["PATCH", "/projects/abcdefghij", { name: "Mine" }],
      ["DELETE", "/projects/abcdefghij"],
      ["GET", "/projects/abcdefghij/download"],
      ["GET", "/projects/abcdefghij/android"],
      ["GET", "/billing"],
      ["POST", "/billing/checkout", { item: "plan:medium", consentVersion: "v1", acceptedTerms: true }],
      ["POST", "/feedback", { text: "Let me in", page: "/create" }],
    ];
    // Security review 10-20: and every other signed-in route in the contract's route list (packages/shared/src/index.ts):
    // its downloads, the Android routes, the billing routes, whatever is added there later. The sign-in check is global,
    // so a route is public only with @Public() (checked after).
    const contractRoutes = new Set();
    for (const line of readFileSync(join(root, "packages/shared/src/index.ts"), "utf8").split("\n")) {
      if (line.startsWith("//")) for (const m of line.matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[^\s,?]*)/g)) contractRoutes.add(`${m[1]} ${m[2]}`);
    }
    const isPublicRoute = (r) => /^(GET|POST) \/(public|webhooks|android\/dl)\//.test(r);
    // POST /beta/code is the way in for an email that isn't invited (codeChecks below), and /beta/waitlist the way to be
    // told when it opens (waitlistChecks): they answer them, by design.
    const wayIn = new Set(["POST /beta/code", "GET /beta/waitlist", "POST /beta/waitlist", "DELETE /beta/waitlist"]);
    const signedIn = [...contractRoutes].filter((r) => !isPublicRoute(r) && !wayIn.has(r));
    const asked = new Set(routes.map(([method, path]) => `${method} ${path.split("?")[0]}`));
    for (const r of signedIn) {
      const [method, template] = r.split(" ");
      const path = template.replace(":bid", "abcdefghij-a1").replace(":id", "abcdefghij");
      if (!asked.has(`${method} ${path}`)) routes.push([method, path, method === "GET" || method === "DELETE" ? undefined : {}]);
      asked.add(`${method} ${path}`);
    }
    ok(signedIn.length >= 35 && [...contractRoutes].filter(isPublicRoute).length >= 6, `the contract lists ${signedIn.length} signed-in routes and ${[...contractRoutes].filter(isPublicRoute).length} public ones`);
    const answers = [];
    for (const [method, path, body] of routes) answers.push([`${method} ${path}`, await call(U, method, path, body)]);
    const wrong = answers.filter(([, r]) => r.status !== 403 || r.body?.error !== "invite_only");
    ok(!wrong.length, `uninvited: 403 invite_only on all ${routes.length} signed-in routes${wrong.length ? ` (not: ${wrong.map(([p, r]) => `${p} ${r.status}`).join(", ")})` : ""}`);
    ok(/closed beta/.test(answers[0][1].body?.message ?? ""), "GET /me says why, in one sentence the site can show");
    const left = (await db.query(`SELECT (SELECT count(*) FROM "User" WHERE id = $1) AS users, (SELECT count(*) FROM "CreditEntry" WHERE "userId" = $1) AS credits`, [devId(U)])).rows[0];
    ok(left.users === "0" && left.credits === "0", "no user row and no credits for the uninvited email");
    ok((await call(null, "GET", "/public/gallery")).status === 200 && (await call(null, "GET", "/me")).status === 401, "the public routes still answer everyone; no sign-in is still 401");
    // The public surface (security review 10-20): @Public() only on the phone link, the Paddle webhook and /public/* (the Play wizard's hosted privacy page too, 11-22), and
    // main.ts's one route of its own is /health. A new @Public() fails here until it is looked at.
    const publicIn = [];
    const identityOnlyIn = [];
    const walk = (dir) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, d.name);
        if (d.isDirectory()) {
          if (d.name !== "generated") walk(p);
        } else if (p.endsWith(".ts")) {
          const text = readFileSync(p, "utf8");
          const name = p.slice(join(here, "src").length + 1).replace(/\\/g, "/");
          const n = (text.match(/^\s*@Public\(\)/gm) ?? []).length;
          if (n) publicIn.push(`${name}:${n}`);
          const m = (text.match(/^\s*@IdentityOnly\(\)/gm) ?? []).length;
          if (m) identityOnlyIn.push(`${name}:${m}`);
        }
      }
    };
    walk(join(here, "src"));
    const ownRoutes = readFileSync(join(here, "src/main.ts"), "utf8").match(/\)\.(get|post|put|patch|delete|all|use)\("[^"]*"/g) ?? [];
    ok(
      publicIn.sort().join() === "admin/admin.controller.ts:1,android/android.controller.ts:1,billing/webhooks.controller.ts:1,play/play.controller.ts:1,public.controller.ts:1" && ownRoutes.join() === ').get("/health"',
      `the public surface: @Public() on ${publicIn.join(", ")}; main.ts's own route ${ownRoutes.join(", ")}`,
    );
    // Signed in but before the invite check (no user row): only the beta code's route and the waitlist's three. A new one
    // fails here until looked at.
    ok(identityOnlyIn.sort().join() === "beta/codes.controller.ts:1,beta/waitlist.controller.ts:3", `@IdentityOnly() on ${identityOnlyIn.join(", ") || "nothing"}`);
    ok((await call(BOSS, "GET", "/me")).status === 200, "ADMIN_EMAILS get in without an invite");
    ok((await call(I, "GET", "/me")).status === 403, "the tester before the invite: 403");

    const add = admin("invite", "add", given, "e2e", "tester");
    ok(add.status === 0 && /invited/.test(add.stdout), "admin invite add: invited");
    const meI = await call(I, "GET", "/me");
    ok(meI.status === 200 && meI.body?.credits?.available === 20, "invited (written with dots, a +tag and capitals): signs in with the Free plan's 20 credits");
    const inv = (await db.query(`SELECT email, note, "usedAt" FROM "Invite" WHERE match = $1`, [emailOf(I)])).rows[0];
    ok(inv?.email === given.toLowerCase() && inv.note === "e2e tester" && inv.usedAt, "the invite: the address as given (lower case), its note, the first sign-in noted");
    ok(
      (await call(I, "GET", "/projects")).status === 200 && (await call(I, "POST", "/feedback", { text: "I'm in", page: "/create" })).status === 201,
      "the invited tester uses the app as anyone: their games, a note",
    );
    ok(admin("grant", emailOf(I), "5", "Beta 1").status === 0 && (await call(I, "GET", "/me")).body?.credits?.available === 25, "admin grant works for an invited tester: 25 credits");
    ok(/already invited/.test(admin("invite", "add", emailOf(I)).stdout), "inviting again (another spelling): already invited");
    ok(/note changed/.test(admin("invite", "add", emailOf(I), "a", "new", "note").stdout), "... with a note: the note changes");
    const list = admin("invite", "list");
    ok(
      list.status === 0 &&
        list.stdout.includes(given.toLowerCase()) &&
        /first sign-in \d{4}-\d\d-\d\d/.test(list.stdout) &&
        list.stdout.includes(`signs in as ${emailOf(I)}`) &&
        /25 credits/.test(list.stdout) &&
        list.stdout.includes('"a new note"'),
      "admin invite list: the invite, its first sign-in, the account it lets in and its credits, the note",
    );
    ok(admin("invite", "remove", emailOf(I)).status === 0, "admin invite remove (the address as Google has it)");
    const again = await call(I, "GET", "/me");
    ok(again.status === 403 && again.body?.error === "invite_only", "removed: 403 invite_only again");
    ok((await db.query(`SELECT count(*) FROM "User" WHERE id = $1`, [devId(I)])).rows[0].count === "1", "the account stays (its games and credits), locked out until invited again");
    ok(admin("invite", "remove", emailOf(I)).status === 1 && admin("invite", "add", "not-an-email").status === 1 && admin("invite").status === 1, "removing twice, a bad address, no command: exit 1");
    const audits = (await db.query(`SELECT action, details FROM "BillingAudit" WHERE actor LIKE 'admin:%' AND details->>'emailHash' = $1 ORDER BY at`, [emailHash(emailOf(I))])).rows;
    ok(
      audits.map((a) => a.action).join() === "invite_add,invite_add,invite_add,invite_remove" && !JSON.stringify(audits).includes("@"),
      `every invite command wrote an audit row, the address scrambled (${audits.map((a) => a.action).join()})`,
    );
  } finally {
    beta.kill();
  }
}

/**
 * Beta codes (Luka, 10-24), against an API of our own with the closed beta on and the overall limit lowered to
 * 9 wrong codes an hour (BETA_CODE_TRIES_PER_HOUR_ALL; 50 live): admin code add | list | remove; an account that isn't
 * invited types a code (POST /beta/code, the one route it may call): six digits only; 5 wrong an hour per account
 * (403 code_wrong saying the tries left, then 429 too_many, even for the right code); a right code invites the email and
 * makes the account with the Free plan's 20 credits plus the code's; used up; the same account and code twice; a removed
 * code; admins and invited accounts pass without using one; invite add as before; the overall limit; the audit rows.
 */
async function codeChecks(db) {
  console.log("beta codes: an API of our own (BETA_INVITE_ONLY=1, 9 wrong codes an hour in all); admin code add | list | remove");
  const BOSS = `dev:e2e-${stamp}-cboss@test.local`;
  const beta = await spawnApi({ BETA_INVITE_ONLY: "1", ADMIN_EMAILS: emailOf(BOSS), BETA_CODE_TRIES_PER_HOUR_ALL: "9" });
  const tok = (name) => `dev:e2e-${stamp}-c${name}@test.local`;
  const [A, B, C, D, W] = ["a", "b", "c", "d", "w"].map(tok);
  const ask = async (token, method, path, body) => {
    const send = () =>
      fetchAgain(beta.url + path, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    const res = await send();
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const redeem = (token, code) => ask(token, "POST", "/beta/code", code === undefined ? {} : { code });
  const me = (token) => ask(token, "GET", "/me");
  try {
    const add = admin("code", "add", "424242", "--uses", "2", "--credits", "50", "e2e", "testers");
    ok(add.status === 0 && /424242: lets in 2 accounts, 50 credits each \("e2e testers"\)/.test(add.stdout), "admin code add 424242 --uses 2 --credits 50 with a note");
    const random = admin("code", "add");
    const other = /^(\d{6}):/m.exec(random.stdout)?.[1];
    ok(random.status === 0 && other && other !== "424242" && /lets in 20 accounts, 50 credits each/.test(random.stdout), "admin code add alone: a random six-digit code, 20 uses, 50 credits each");
    ok(
      admin("code", "add", "424242").status === 1 && admin("code", "add", "12345").status === 1 && admin("code", "add", "--uses", "0").status === 1 && admin("code", "remove", "000").status === 1,
      "the same code twice, five digits, 0 uses, a bad code to remove: exit 1",
    );
    const bad = ["111111", "222222"].find((c) => c !== other);

    ok((await me(A)).status === 403, "before a code: 403 invite_only, as anyone who isn't invited");
    ok((await redeem(A, "42424")).status === 400 && (await redeem(A)).status === 400 && (await redeem(A, "42a424")).status === 400, "not six digits: 400 (not counted as a try)");
    const wrongs = [];
    for (let i = 0; i < 5; i++) wrongs.push(await redeem(W, bad));
    ok(wrongs.every((r) => r.status === 403 && r.body?.error === "code_wrong"), "a wrong code: 403 code_wrong");
    ok(
      /4 tries left this hour/.test(wrongs[0].body?.message) &&
        /1 try left this hour/.test(wrongs[3].body?.message) &&
        /last try for now\. Try again in (60|59) minutes\./.test(wrongs[4].body?.message),
      `each answer says the tries left ("${wrongs[0].body?.message}" … "${wrongs[4].body?.message}")`,
    );
    const sixth = await redeem(W, "424242");
    ok(sixth.status === 429 && sixth.body?.error === "too_many" && /Try again in (60|59) minutes\./.test(sixth.body?.message), `the 6th in the hour: 429, the right code too ("${sixth.body?.message}")`);
    ok((await me(W)).status === 403, "... and still not in");

    const inA = await redeem(A, "424 242");
    ok(inA.status === 200 && inA.body?.credits === 50, "a right code (a space in it is fine): 200, 50 credits added");
    const meA = await me(A);
    ok(meA.status === 200 && meA.body?.credits?.available === 70, `in: GET /me answers, 20 Free credits + 50 from the code (${meA.body?.credits?.available})`);
    const invA = (await db.query(`SELECT code, note, "usedAt" FROM "Invite" WHERE match = $1`, [emailOf(A)])).rows[0];
    ok(invA?.code === "424242" && invA.usedAt && invA.note === "code 424242", "the code made an invite for that email");
    const history = await ask(A, "GET", "/me/usage");
    ok(JSON.stringify(history.body).includes("Beta code"), "the account's credit history names it: Beta code");
    const againA = await redeem(A, "424242");
    ok(againA.status === 200 && againA.body?.credits === 0, "the same account again while in: 200, nothing added, no use counted");
    ok((await redeem(B, "424242")).body?.credits === 50, "a second account: in, 50 credits");
    const usedUp = await redeem(C, "424242");
    ok(usedUp.status === 403 && /used up\. Write to hello@typeplay\.app/.test(usedUp.body?.message), "the third account: used up (2 uses), and where to ask for a new one");
    const list = admin("code", "list");
    ok(
      list.status === 0 && /424242\s+2 of 2 used, 50 credits each, made \d{4}-\d\d-\d\d, used up\s+"e2e testers"/.test(list.stdout) && list.stdout.includes(emailOf(A)) && list.stdout.includes(emailOf(B)),
      "admin code list: 2 of 2 used, used up, the note, the two accounts",
    );
    ok(/by code 424242/.test(admin("invite", "list").stdout), "admin invite list: the accounts a code let in say so");

    ok(admin("invite", "remove", emailOf(A)).status === 0 && (await me(A)).status === 403, "invite remove takes a code's account out too");
    const twice = await redeem(A, "424242");
    ok(twice.status === 403 && /used that code already/.test(twice.body?.message), "the same account and code once more: refused, no second grant");
    ok(admin("code", "remove", other).status === 0, "admin code remove");
    const removed = await redeem(D, other);
    ok(removed.status === 403 && /isn't right/.test(removed.body?.message), "a removed code: as a wrong one");
    ok((await me(B)).status === 200, "... the accounts let in before stay");
    ok((await redeem(BOSS, "424242")).body?.credits === 0 && (await me(BOSS)).status === 200, "an admin: let through without using a code");
    ok(admin("invite", "add", emailOf(D)).status === 0 && (await me(D)).status === 200 && (await redeem(D, "424242")).body?.credits === 0, "invite add as before; an invited account passes without using a code");

    // A code with a plan (Luka, 10-27): the account gets the plan once, if its plan is below; never lowered; audited.
    const planOf = async (token) => (await db.query(`SELECT plan FROM "User" WHERE email = $1`, [emailOf(token)])).rows[0]?.plan;
    const addP = admin("code", "add", "535353", "--uses", "5", "--credits", "300", "--plan", "ultra", "ultra", "testers");
    ok(addP.status === 0 && /535353: lets in 5 accounts, 300 credits each, plan ultra/.test(addP.stdout), "admin code add --plan ultra");
    ok(admin("code", "add", "--plan", "gold").status === 1 && admin("code", "add", "--plan").status === 1, "a plan that doesn't exist, or none after --plan: exit 1");
    ok(/535353 .*300 credits each, plan ultra/.test(admin("code", "list").stdout), "admin code list shows the plan");
    const [P, Q, R, T] = ["p", "q", "r", "t"].map(tok);
    const inP = await redeem(P, "535353");
    ok(inP.status === 200 && inP.body?.credits === 300 && (await planOf(P)) === "ultra", "a new account with the code: 300 credits and the Ultra plan");
    const meP = await me(P);
    ok(meP.status === 200 && meP.body?.credits?.available === 320 && meP.body?.credits?.todayLeft === null, `... no Free daily limit (${meP.body?.credits?.available} credits)`);
    const againP = await redeem(P, "535353");
    ok(againP.status === 200 && againP.body?.credits === 0, "the same account and code again: let through, nothing added");
    ok((await planOf(P)) === "ultra" && (await me(P)).body?.credits?.available === 320, "... the plan and the credits stay");
    // An account on a higher plan keeps it; one on a lower plan goes up. (Existing accounts get here with their invite removed.)
    ok(admin("code", "add", "646464", "--credits", "10", "--plan", "medium").status === 0, "a Medium code");
    const exist = async (token, plan) => {
      admin("invite", "add", emailOf(token));
      await me(token);
      admin("plan", emailOf(token), plan);
      admin("invite", "remove", emailOf(token));
    };
    await exist(R, "ultraplus");
    ok((await redeem(R, "646464")).body?.credits === 10 && (await planOf(R)) === "ultraplus", "an Ultra+ account types a Medium code: credits added, the plan is not lowered");
    await exist(Q, "medium");
    ok((await redeem(Q, "535353")).body?.credits === 300 && (await planOf(Q)) === "ultra", "a Medium account types the Ultra code: raised to Ultra");
    // code set: the next accounts get the new numbers; the ones in keep theirs.
    ok(
      admin("code", "set", "535353").status === 1 && admin("code", "set", "12345", "--credits", "5").status === 1 && admin("code", "set", "535353", "--uses", "1").status === 1 && admin("code", "set", "535353", "--plan", "gold").status === 1,
      "code set: nothing to change, a bad code, fewer uses than taken, a bad plan: exit 1",
    );
    const set = admin("code", "set", "535353", "--credits", "100", "--plan", "high", "--uses", "7");
    ok(set.status === 0 && /535353: 7 uses \(2 taken\), 100 credits each, plan high/.test(set.stdout), `admin code set: ${set.stdout.trim()}`);
    ok((await redeem(T, "535353")).body?.credits === 100 && (await planOf(T)) === "high" && (await planOf(P)) === "ultra", "the next account gets 100 credits and High; the first stays on Ultra");
    ok(admin("code", "set", "535353", "--plan", "free").status === 0 && !/535353 .*, plan /.test(admin("code", "list").stdout), "code set --plan free takes the plan off");
    const planAudits = (await db.query(`SELECT action, details FROM "BillingAudit" WHERE action IN ('beta_code_plan', 'code_set') ORDER BY at`)).rows;
    const raised = planAudits.filter((a) => a.action === "beta_code_plan").map((a) => `${a.details.from}>${a.details.to}`);
    ok(
      raised.join() === "free>ultra,medium>ultra,free>high" && planAudits.filter((a) => a.action === "code_set").length === 2 && !JSON.stringify(planAudits).includes("@"),
      `audit rows: beta_code_plan for each raise (${raised.join(", ")}, none for Ultra+), code_set for each change`,
    );

    // The overall limit: so far W 5, C 1 (used up), D 1 (removed) = 7 wrong this hour; two more from new accounts make 9.
    for (const name of ["e", "f"]) await redeem(tok(name), bad);
    const capped = await redeem(tok("g"), "424242");
    ok(capped.status === 429 && /typed on TypePlay this hour/.test(capped.body?.message), "the overall limit (9 here, 50 live): then 429 for every account");
    const audits = (await db.query(`SELECT action, details FROM "BillingAudit" WHERE action IN ('code_add', 'code_list', 'code_remove', 'beta_code') ORDER BY at`)).rows;
    ok(
      audits.filter((a) => a.action === "beta_code" && a.details.code === "424242").length === 2 && ["code_add", "code_list", "code_remove"].every((a) => audits.some((r) => r.action === a)) && !JSON.stringify(audits).includes("@"),
      "audit rows: code_add, code_list, code_remove, and beta_code for each account's credits (no email in them)",
    );
    ok(auditOk(), "admin audit: the ledger's invariants hold");
  } finally {
    beta.kill();
  }
}

/**
 * The closed beta's waitlist (2026-11-19; apps/server/README.md "The waitlist"), against an API of our own with the closed
 * beta on: an email that isn't invited joins (GET, POST, DELETE /beta/waitlist, before the invite check: no user row),
 * again (one row, its first ask kept), leaves twice; an invited email and an admin are refused; a Gmail address spelled two
 * ways is one row; a right beta code and `admin invite add` take the row away; 10 changes an hour, then 429; `admin
 * waitlist list | remove` and their audit rows. The main API (the closed beta off) refuses it: everyone is in.
 */
async function waitlistChecks(db) {
  console.log("the waitlist: an API of our own (BETA_INVITE_ONLY=1); GET, POST, DELETE /beta/waitlist; admin waitlist list | remove");
  const { inviteMatch } = await import("../dist/beta/invites.js");
  const { emailHash } = await import("../dist/auth/tombstone.js");
  const BOSS = `dev:e2e-${stamp}-wboss@test.local`;
  const beta = await spawnApi({ BETA_INVITE_ONLY: "1", ADMIN_EMAILS: emailOf(BOSS) });
  const tok = (name) => `dev:e2e-${stamp}-w${name}@test.local`;
  const [U, V, C, L, I] = ["u", "v", "c", "l", "i"].map(tok);
  // One Gmail address two ways: Google signs in with the plain one, the other has dots, a +tag and capitals.
  const G = `dev:e2e-${stamp}-wg@gmail.com`;
  const G2 = `dev:E2E-${stamp}-W.G+later@Gmail.com`;
  const ask = async (token, method, body) => {
    const send = () =>
      fetchAgain(`${beta.url}/beta/waitlist`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    const res = await send();
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const row = async (token) => (await db.query(`SELECT email, "askedAt" FROM "WaitlistEntry" WHERE match = $1`, [inviteMatch(emailOf(token))])).rows[0] ?? null;
  const me = async (token) => {
    const res = await fetchAgain(`${beta.url}/me`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try {
    ok((await ask(null, "GET")).status === 401 && (await ask(null, "POST")).status === 401, "no sign-in: 401");
    const before = await ask(U, "GET");
    ok(before.status === 200 && before.body?.on === false && before.body.email === emailOf(U) && before.body.askedAt === null, "not on the list yet: on false, the address signed in");
    const joined = await ask(U, "POST");
    ok(joined.status === 200 && joined.body?.on === true && joined.body.email === emailOf(U) && !Number.isNaN(Date.parse(joined.body.askedAt)), "join: 200, on the list, the address and when");
    const first = await row(U);
    ok(first?.email === emailOf(U), "the row: the address as signed in");
    const again = await ask(U, "POST");
    ok(again.status === 200 && again.body?.on === true && again.body.askedAt === joined.body.askedAt, "join again: the same, its first ask kept");
    ok((await db.query(`SELECT count(*)::int AS n FROM "WaitlistEntry" WHERE match = $1`, [inviteMatch(emailOf(U))])).rows[0].n === 1, "… one row");
    ok((await ask(U, "GET")).body?.on === true, "GET: on the list");
    const stillOut = await me(U);
    ok(stillOut.status === 403 && stillOut.body?.error === "invite_only", "on the list is not in: GET /me still 403 invite_only");
    ok((await db.query(`SELECT count(*) FROM "User" WHERE id = $1`, [devId(U)])).rows[0].count === "0", "… and no user row");
    const left = await ask(U, "DELETE");
    ok(left.status === 200 && left.body?.on === false && left.body.askedAt === null && (await row(U)) === null, "leave: off the list, the row gone");
    ok((await ask(U, "DELETE")).body?.on === false, "leave again: the same");

    ok((await ask(G, "POST")).body?.on === true && (await ask(G2, "GET")).body?.on === true, "a Gmail address spelled two ways: one place on the list");
    ok((await ask(G2, "POST")).body?.email === emailOf(G) && (await db.query(`SELECT count(*)::int AS n FROM "WaitlistEntry" WHERE match = $1`, [inviteMatch(emailOf(G))])).rows[0].n === 1, "… one row, the address it first asked with");

    ok(admin("invite", "add", emailOf(I)).status === 0 && (await me(I)).status === 200, "an invited tester");
    const invitedJoin = await ask(I, "POST");
    ok(invitedJoin.status === 400 && invitedJoin.body?.error === "bad_request" && /make games already/.test(invitedJoin.body.message) && (await row(I)) === null, `an invited email can't join: 400 ("${invitedJoin.body?.message}"), no row`);
    ok((await ask(BOSS, "POST")).status === 400, "nor an admin (ADMIN_EMAILS)");

    ok((await ask(V, "POST")).body?.on === true, "V joins");
    const inviteV = admin("invite", "add", emailOf(V));
    ok(inviteV.status === 0 && /taken off the waitlist/.test(inviteV.stdout) && (await row(V)) === null, "admin invite add takes the row away, and says so");
    ok((await me(V)).status === 200, "… and V is in");
    ok(admin("code", "add", "616161", "--uses", "1", "--credits", "0", "e2e", "waitlist").status === 0, "a code for C");
    ok((await ask(C, "POST")).body?.on === true, "C joins");
    const inC = await fetchAgain(`${beta.url}/beta/code`, { method: "POST", headers: { Authorization: `Bearer ${C}`, "Content-Type": "application/json" }, body: JSON.stringify({ code: "616161" }) });
    ok(inC.status === 200 && (await row(C)) === null && (await me(C)).status === 200, "a right beta code lets C in and takes the row away");

    // The hour's limit: 10 joins and leaves per email (U has made 4 so far), then 429; GET is not counted.
    const changes = [];
    for (let i = 0; i < 6; i++) changes.push(await ask(U, i % 2 ? "DELETE" : "POST"));
    ok(changes.every((r) => r.status === 200), "up to 10 changes in an hour: 200");
    const capped = await ask(U, "POST");
    ok(capped.status === 429 && capped.body?.error === "too_many" && /a lot of changes/.test(capped.body.message) && (await row(U)) === null, `the 11th: 429 too_many, nothing changed ("${capped.body?.message}")`);
    ok((await ask(U, "GET")).status === 200, "… GET still answers");

    ok((await ask(L, "POST")).body?.on === true, "L joins (after G)");
    const list = admin("waitlist", "list");
    const lines = list.stdout.split("\n").filter((l) => l.includes(`e2e-${stamp}-w`));
    ok(
      list.status === 0 && lines.length === 2 && lines[0].startsWith(emailOf(G)) && lines[1].startsWith(emailOf(L)) && /asked \d{4}-\d\d-\d\d/.test(lines[0]),
      `admin waitlist list: the address and the day, oldest first (${lines.map((l) => l.split(" ")[0]).join(", ")})`,
    );
    const removed = admin("waitlist", "remove", emailOf(G2));
    ok(removed.status === 0 && /off the waitlist/.test(removed.stdout) && (await row(G)) === null, "admin waitlist remove (another spelling of the address)");
    ok(admin("waitlist", "remove", emailOf(G)).status === 1 && admin("waitlist", "remove", "not-an-email").status === 1 && admin("waitlist").status === 1, "removing twice, a bad address, no command: exit 1");
    const audits = (await db.query(`SELECT action, details FROM "BillingAudit" WHERE actor LIKE 'admin:%' AND action IN ('waitlist_list', 'waitlist_remove') ORDER BY at`)).rows;
    ok(
      audits.some((a) => a.action === "waitlist_list") && audits.filter((a) => a.action === "waitlist_remove" && a.details.emailHash === emailHash(inviteMatch(emailOf(G)))).length === 1 && !JSON.stringify(audits).includes("@"),
      "audit rows: waitlist_list, waitlist_remove with the address scrambled",
    );
    const open = await api(A, "POST", "/beta/waitlist");
    ok(open.status === 400 && open.body?.error === "bad_request", "the main API (the closed beta off): 400, everyone is in");
  } finally {
    beta.kill();
  }
}

/**
 * The Free plan's mark (game.json `badge`, which apps/games/play.html shows) and Godot's import cache. A build follows its
 * owner's plan when it is published: Free true, a paid plan false. A later plan change rewrites no build, and a restore
 * plays the old build, so it keeps that build's mark. A restore and a failed run's reset take the game folder's `.godot/`
 * with them (git-ignored, so git alone would leave it).
 */
async function badgeChecks() {
  console.log("the Free plan's mark (game.json badge); Godot's import cache after a restore and a reset");
  const { mkdirSync } = await import("node:fs");
  const K = `dev:e2e-${stamp}-badge@test.local`;
  const gameJson = (buildId) => {
    try {
      return JSON.parse(readFileSync(join(BUILDS, buildId, "game.json"), "utf8"));
    } catch {
      return {};
    }
  };
  const cache = (id) => join(DATA, "projects", id, ".godot");
  /** A stale import cache like the one Godot leaves (every game's .gitignore lists .godot/, the fake runs' too). */
  const plantCache = (id) => {
    mkdirSync(join(cache(id), "imported"), { recursive: true });
    writeFileSync(join(cache(id), "imported", "gone.png-0123abcd.ctex"), "stale");
    writeFileSync(join(cache(id), "uid_cache.bin"), "stale");
  };
  ok((await api(K, "GET", "/me")).body?.plan === "free", "a maker on Free");
  const made = await api(K, "POST", "/projects", { prompt: "A fox that collects berries", model: "fast" });
  const id = made.body?.id;
  if (!id) return ok(false, `the Free maker's game starts (${made.status})`);
  projects.push(id);
  const s = await openEvents(K, id);
  try {
    const v1 = await s.until(finished);
    ok(v1.type === "done" && gameJson(`${id}-v1`).badge === true, "a Free owner's build: game.json badge true");
    ok(admin("plan", emailOf(K), "medium").status === 0, "admin plan medium");
    await api(K, "POST", `/projects/${id}/messages`, { text: "Add a river", model: "fast" });
    const v2 = await s.until((e) => (e.type === "done" && e.version?.n === 2) || e.type === "failed");
    ok(v2.type === "done" && gameJson(`${id}-v2`).badge === false, "a paid owner's (Medium) next build: badge false");
    ok(gameJson(`${id}-v1`).badge === true, "the plan change rewrote no build: version 1 keeps its badge");
    plantCache(id);
    ok(gitIn(id, "status", "--porcelain", "--ignored").split("\n").includes("!! .godot/"), "a stale import cache planted (.godot/, ignored by git)");
    const restored = await api(K, "POST", `/projects/${id}/restore`, { n: 1 });
    const v3 = restored.body?.versions?.at(-1);
    ok(restored.status === 200 && v3?.n === 3 && v3.buildId === `${id}-v1` && gameJson(v3.buildId).badge === true, "restore 1 on Medium: version 3 plays v1's build, so it keeps the badge");
    ok(!existsSync(cache(id)), "the restore cleared Godot's import cache (.godot/ gone)");
    ok(existsSync(join(DATA, "projects", id, "project.godot")) && gitIn(id, "status", "--porcelain") === "", "the game's files stay, the folder clean");
    plantCache(id);
    await api(K, "POST", `/projects/${id}/messages`, { text: "Please FAIL now", model: "fast" });
    const failed = await s.until((e) => e.type === "failed");
    ok(failed.message?.credits === 0 && !existsSync(cache(id)), "a failed run's reset clears the import cache too");
    ok(gitIn(id, "status", "--porcelain") === "" && !existsSync(join(DATA, "projects", id, "junk.txt")), "and leaves the folder clean at version 3");
    const back = await api(K, "POST", `/projects/${id}/restore`, { n: 2 });
    ok(back.status === 200 && back.body.buildId === `${id}-v2` && gameJson(`${id}-v2`).badge === false, "restore 2: its own build, no badge");
  } finally {
    s.close();
  }
}

/**
 * The screens a game is made for (the platform choice, 2026-10-25): the new-game request's pick reaches the agent, the
 * project records what the game's folder says after each build (the agent's own pick resolved to a shape, a change
 * that makes it fill every screen), and a restore puts the older version's back.
 */
async function platformChecks() {
  console.log("the platform: phone, computer, every screen; a change that makes it fill; a restore");
  const P = `dev:e2e-${stamp}-platform@test.local`;
  await api(P, "GET", "/me");
  ok(admin("plan", emailOf(P), "medium").status === 0, "a maker on Medium (six builds in a row)");
  ok((await api(P, "POST", "/projects", { prompt: "A cat on a tablet", model: "fast", platform: "tablet" })).body?.error === "bad_request", "platform tablet: bad_request");
  const s = { stream: null };
  const build = async (body) => {
    const made = await api(P, "POST", "/projects", { model: "fast", ...body });
    if (!made.body?.id) return null;
    projects.push(made.body.id);
    s.stream = await openEvents(P, made.body.id);
    const end = await s.stream.until(finished);
    s.stream.close();
    return { id: made.body.id, made: made.body, end };
  };
  const word = (id) => readFileSync(join(DATA, "projects", id, "PLATFORM"), "utf8").trim();
  const phone = await build({ prompt: "A frog that hops over logs", platform: "phone" });
  ok(phone?.made.platform === "phone", "the pick is on the project at once (the preview opens on it)");
  ok(phone?.end.type === "done" && phone.end.project.platform === "phone" && phone.end.project.orientation === "portrait" && word(phone.id) === "phone", "phone: recorded, portrait, the folder says phone");
  const computer = await build({ prompt: "A car that races on a wide road", platform: "computer" });
  ok(computer?.end.type === "done" && computer.end.project.platform === "computer" && computer.end.project.orientation === "landscape", "computer: recorded, landscape");
  const fill = await build({ prompt: "A puzzle for every screen", platform: "fill" });
  ok(fill?.end.type === "done" && fill.end.project.platform === "fill" && word(fill.id) === "fill", "every screen: recorded as fill");
  const auto = await build({ prompt: "A game with no pick" });
  ok(auto?.made.platform === null && auto?.end.type === "done" && auto.end.project.platform === "phone" && word(auto.id) === "auto", "no pick: the agent's own shape (the template's portrait), recorded as phone");
  if (!phone) return;
  const list = (await api(P, "GET", "/projects")).body;
  ok(Array.isArray(list) && list.find((g) => g.id === phone.id)?.platform === "phone", "the games list carries it");
  // The "Made for phones" hint's request: the fake agent fills on a change with FILL, as the agent switches on "fit here too".
  const ev = await openEvents(P, phone.id);
  try {
    await api(P, "POST", `/projects/${phone.id}/messages`, { text: "Make it fit computer screens too FILL", model: "fast" });
    const v2 = await ev.until((e) => (e.type === "done" && e.version?.n === 2) || e.type === "failed");
    ok(v2.type === "done" && v2.project.platform === "fill", "a change that makes it fill every screen: the project says fill");
    const back = await api(P, "POST", `/projects/${phone.id}/restore`, { n: 1 });
    ok(back.status === 200 && back.body.platform === "phone", "restore version 1: phone again");
  } finally {
    ev.close();
  }
}

/**
 * The genre and tags a player picks on /create (2026-10-27): a wrong pick is refused; the picks reach the first build (the
 * fake agent writes them where run.mjs does: GENRE, TAGS) and the project records them; a change keeps them; a first
 * build that failed builds again with them; and one that waits in line (an API of our own with one builder)
 * starts with them.
 */
/**
 * The game's public line (2026-11-20; packages/agent/tools/pitch.mjs, the fake agent's PITCH file): a new build writes it
 * into the folder and its commit, the server reads it onto the project; a change keeps or rewrites it, a bad file is no
 * line; its call is inside the build's charge; the share page shows the owner's line, else the AI's; the owner's line
 * (cleaned, 400 with the reason, the AI's typed back is the AI's again) survives builds; a restore leaves both.
 */
async function pitchChecks(db) {
  console.log("the game's public line: written by the build, kept or rewritten by a change, the owner's own, the share page, the charge");
  const { FAKE_PITCH } = await import("../dist/runs/fake-agent.js");
  const L = `dev:e2e-${stamp}-pitch@test.local`;
  await api(L, "GET", "/me");
  ok(admin("plan", emailOf(L), "medium").status === 0 && admin("grant", emailOf(L), "40").status === 0, "a maker on Medium + 40 credits");
  const made = await api(L, "POST", "/projects", { prompt: "A robot runner PITCHUSD:0.06", model: "fast" });
  const id = made.body.id;
  projects.push(id);
  const s = await openEvents(L, id);
  const fileOf = () => (existsSync(join(DATA, "projects", id, "PITCH")) ? readFileSync(join(DATA, "projects", id, "PITCH"), "utf8").trim() : null);
  // A change's end: the done (or failed) event of the agent message its POST answered with.
  const change = async (text) => {
    const sent = await api(L, "POST", `/projects/${id}/messages`, { text, model: "fast" });
    const answer = sent.body?.messages?.at(-1)?.id;
    return s.until((e) => finished(e) && e.message.id === answer);
  };
  const publicLine = async () => (await api(null, "GET", `/public/games/${id}`)).body?.pitch;
  const end1 = await s.until(finished);
  ok(end1.type === "done" && end1.project.pitch === FAKE_PITCH.new && end1.project.ownerPitch === null, "a new build: its line on the project (the done event's summary), no owner's line");
  ok(fileOf() === FAKE_PITCH.new && gitIn(id, "show", "HEAD:PITCH") === FAKE_PITCH.new && gitIn(id, "status", "--porcelain") === "", "…in the folder's PITCH, inside the build's own commit");
  const row1 = (await db.query(`SELECT credits::float AS credits, "costUsd"::float AS cost FROM "Message" WHERE id = $1`, [end1.message.id])).rows[0];
  ok(end1.message.credits === creditsForUsd(0.16) && Math.abs(row1.cost - 0.2) < 1e-9, `its call is inside the build's charge: $0.10 + $0.06 = ${creditsForUsd(0.16)} credits, $0.20 in our accounting`);

  const end2 = await change("Add coins");
  ok(end2.type === "done" && end2.project.pitch === FAKE_PITCH.new && fileOf() === FAKE_PITCH.new, "a change that keeps it: the same line");
  const end3 = await change("Make it night REPITCH");
  ok(end3.project.pitch === FAKE_PITCH.edit && gitIn(id, "show", "HEAD:PITCH") === FAKE_PITCH.edit, "a change that rewrites it: the new line, in its commit");

  ok((await api(null, "GET", `/public/games/${id}`)).status === 404, "private: no share page");
  await api(L, "PATCH", `/projects/${id}`, { shared: true });
  const pub = (await api(null, "GET", `/public/games/${id}`)).body;
  ok(pub.pitch === FAKE_PITCH.edit && pub.listed === false, "shared by link: the share page gets the AI's line (not in the gallery)");

  const own = await api(L, "PATCH", `/projects/${id}`, { ownerPitch: "  Help a tiny robot\n outrun the desert\u0007 night,   one jump at a time.  " });
  ok(own.status === 200 && own.body.ownerPitch === "Help a tiny robot outrun the desert night, one jump at a time." && own.body.pitch === FAKE_PITCH.edit, "the owner's line: one line, spaces tidied; the AI's kept beside it");
  ok((await publicLine()) === own.body.ownerPitch, "the share page shows the owner's line");
  for (const [body, what, words] of [
    [{ ownerPitch: "   " }, "empty", /Write a description/],
    [{ ownerPitch: "x".repeat(151) }, "151 letters", /150 letters at most/],
    [{ ownerPitch: "Race the robot home, then grab free coins at robots.example.com before they run out." }, "a link", /links/],
    [{ ownerPitch: "Race the robot home with friends: follow @robotfan for the next levels and secrets." }, "an @name", /links/],
    [{ ownerPitch: 42 }, "not text", /text/],
  ]) {
    const r = await api(L, "PATCH", `/projects/${id}`, body);
    ok(r.status === 400 && r.body?.error === "bad_request" && words.test(r.body.message), `the owner's line, ${what}: 400 "${r.body?.message}"`);
  }
  const wide = "ნ".repeat(147) + " 🤖🤖";
  ok((await api(L, "PATCH", `/projects/${id}`, { ownerPitch: wide })).body?.ownerPitch === wide, "150 letters in any script, emoji too: the owner's to write");
  const typedBack = await api(L, "PATCH", `/projects/${id}`, { ownerPitch: FAKE_PITCH.edit });
  ok(typedBack.body?.ownerPitch === null && (await publicLine()) === FAKE_PITCH.edit, "the AI's line typed back is the AI's again (its later lines show)");
  await api(L, "PATCH", `/projects/${id}`, { ownerPitch: own.body.ownerPitch });

  const end4 = await change("Add a boss NOPITCH");
  ok(end4.project.pitch === null && end4.project.ownerPitch === own.body.ownerPitch && fileOf() === null, "a build with no line: the AI's is gone, the owner's stays");
  ok((await publicLine()) === own.body.ownerPitch, "…and the share page keeps the owner's");
  const reset = await api(L, "PATCH", `/projects/${id}`, { ownerPitch: null });
  ok(reset.status === 200 && reset.body.ownerPitch === null && (await publicLine()) === null, "back to the AI's line (none now): the share page has none (the site says its genre's line)");
  const end5 = await change("Add sparkles BADPITCH");
  ok(end5.type === "done" && end5.project.pitch === null, "a PITCH file with a link in it is no line");

  const restored = await api(L, "POST", `/projects/${id}/restore`, { n: 3 });
  ok(restored.status === 200 && restored.body.pitch === null && fileOf() === FAKE_PITCH.edit, "a restore leaves the project's line as it is (as the name); the folder has that version's PITCH");
  const end6 = await change("Add a second level");
  ok(end6.project.pitch === FAKE_PITCH.edit, "the next build reads the folder's line again (kept)");
  s.close();
}

async function iconChecks(db) {
  console.log("the game's icon: made by the build in its commit, kept by a change, a new one when asked, the owner's own, the charge, the share page and the gallery");
  const sharp = (await import("sharp")).default;
  const L = `dev:e2e-${stamp}-icon@test.local`;
  await api(L, "GET", "/me");
  ok(admin("plan", emailOf(L), "medium").status === 0 && admin("grant", emailOf(L), "40").status === 0, "a maker on Medium + 40 credits");
  const made = await api(L, "POST", "/projects", { prompt: "A robot runner ICONUSD:0.04", model: "fast" });
  const id = made.body.id;
  projects.push(id);
  const s = await openEvents(L, id);
  const change = async (text) => {
    const sent = await api(L, "POST", `/projects/${id}/messages`, { text, model: "fast" });
    const answer = sent.body?.messages?.at(-1)?.id;
    return s.until((e) => finished(e) && e.message.id === answer);
  };
  const blob = () => gitIn(id, "rev-parse", "HEAD:meta/ICON.png");
  const end1 = await s.until(finished);
  const b1 = end1.version?.buildId ?? end1.project.buildId;
  const file1 = readFileSync(join(DATA, "projects", id, "meta", "ICON.png"));
  const meta1 = await sharp(file1).metadata();
  ok(end1.type === "done" && meta1.format === "png" && meta1.width === 1024 && meta1.height === 1024, "a new build: meta/ICON.png, a 1024x1024 PNG");
  ok(/^[0-9a-f]{40}$/.test(blob()) && gitIn(id, "status", "--porcelain") === "", "…inside the build's own commit");
  ok(end1.project.icon === `builds/${b1}/icon.png` && end1.project.ownIcon === false && readFileSync(join(BUILDS, b1, "icon.png")).equals(file1), "…published with the build as builds/<id>/icon.png, the project's icon");
  const row1 = (await db.query(`SELECT credits::float AS credits, "costUsd"::float AS cost FROM "Message" WHERE id = $1`, [end1.message.id])).rows[0];
  ok(end1.message.credits === creditsForUsd(0.14) && Math.abs(row1.cost - 0.18) < 1e-9, `its cost is inside the build's charge: $0.10 + $0.04 = ${creditsForUsd(0.14)} credits, $0.18 in our accounting`);
  ok((await db.query(`SELECT icon, shot FROM "Version" WHERE "projectId" = $1 AND n = 1`, [id])).rows[0].icon === true, "Version.icon says so");

  // One build fewer than at first (the whole e2e runs long): "a change keeps the icon" is checked on the change after the
  // owner's upload below, which also shows the owner's icon wins over the build's.
  const before = blob();
  const end3 = await change("Make a new icon NEWICON");
  ok(end3.type === "done" && blob() !== before && end3.project.icon === `builds/${end3.project.buildId}/icon.png`, "asked for a new one: a new picture in the change's commit");

  await api(L, "PATCH", `/projects/${id}`, { shared: true, listed: true });
  const pub = (await api(null, "GET", `/public/games/${id}`)).body;
  ok(pub.icon === end3.project.icon && typeof pub.shot === "boolean", "the share page gets the icon (and whether a picture of play is there)");
  const card = (await api(null, "GET", `/public/gallery?sort=new&limit=48`)).body.games.find((g) => g.id === id);
  ok(card?.icon === end3.project.icon && typeof card.shot === "boolean", "the gallery card gets the same icon");

  // The owner's own: a JPEG with EXIF, wide, made a 1024x1024 PNG without metadata.
  const jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#d94f2b" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle cx="150" cy="150" r="140" fill="#ffe14d"/></svg>'), left: 300, top: 150 }]).jpeg().withExif({ IFD0: { Artist: "Someone private", Copyright: "secret" } }).toBuffer();
  ok(!!(await sharp(jpeg).metadata()).exif, "(the upload carries EXIF)");
  const up = await api(L, "PUT", `/projects/${id}/icon`, { png: `data:image/jpeg;base64,${jpeg.toString("base64")}` });
  const ownPath = up.body?.icon;
  ok(up.status === 200 && up.body.ownIcon === true && /^builds\/icons\/[a-z0-9]+-[0-9a-f]{12}\.png$/.test(ownPath ?? ""), `the owner's upload: 200, its own path (${ownPath})`);
  const ownFile = readFileSync(join(BUILDS, ownPath.slice("builds/".length)));
  const ownMeta = await sharp(ownFile).metadata();
  ok(ownMeta.format === "png" && ownMeta.width === 1024 && ownMeta.height === 1024 && !ownMeta.exif && !ownMeta.xmp && !ownMeta.icc, "…a 1024x1024 PNG, every metadata block gone");
  ok((await api(null, "GET", `/public/games/${id}`)).body.icon === ownPath, "…and it is what the share page shows");
  const kept = blob();
  const end4 = await change("Add a boss");
  ok(end4.type === "done" && blob() === kept && existsSync(join(BUILDS, end4.project.buildId, "icon.png")), "a change keeps the icon (the same picture, published with the new build)");
  ok(end4.project.icon === ownPath && end4.project.ownIcon === true, "builds never touch the owner's icon");
  for (const [body, what, words] of [
    [{ png: Buffer.from("not a picture at all").toString("base64") }, "not a picture", /picture we can read/],
    [{ png: (await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).png().toBuffer()).toString("base64") }, "too small", /too small/],
    [{}, "no picture", /PNG, JPEG or WebP/],
  ]) {
    const r = await api(L, "PUT", `/projects/${id}/icon`, body);
    ok(r.status === 400 && r.body?.error === "bad_request" && words.test(r.body.message), `the owner's icon, ${what}: 400 "${r.body?.message}"`);
  }
  const overJson = await api(L, "PUT", `/projects/${id}/icon`, { png: "A".repeat(2_100_000) });
  ok(overJson.status === 413 && /too big: 8 MB/.test(overJson.body?.message ?? ""), `the owner's icon, over the JSON limit as base64: ${overJson.status} "${overJson.body?.message}"`);
  // As the picture's own bytes (a phone photo is several MB, over the JSON limit as base64): read, and its own limits.
  const putBytes = async (bytes, type) => {
    const res = await fetchAgain(`${API}/projects/${id}/icon`, { method: "PUT", headers: { Authorization: `Bearer ${L}`, "Content-Type": type }, body: bytes });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const photo = await sharp({ create: { width: 2400, height: 1800, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg({ quality: 95 }).toBuffer();
  const asBytes = await putBytes(photo, "image/jpeg");
  ok(asBytes.status === 200 && /^builds\/icons\/[a-z0-9]+-[0-9a-f]{12}\.png$/.test(asBytes.body?.icon ?? ""), `the owner's icon as its bytes, a ${(photo.length / 1048576).toFixed(1)} MB photo: ${asBytes.status}, made the icon`);
  const huge = await putBytes(Buffer.alloc(9 << 20, 1), "image/png");
  ok(huge.status === 400 && /too big: 8 MB/.test(huge.body?.message ?? ""), `the owner's icon as its bytes, 9 MB: 400 "${huge.body?.message}"`);
  const past = await putBytes(Buffer.alloc(11 << 20, 1), "application/octet-stream");
  ok(past.status === 413 && /too big: 8 MB/.test(past.body?.message ?? ""), `the owner's icon as its bytes, past the upload limit: ${past.status} "${past.body?.message}"`);
  const back = await api(L, "DELETE", `/projects/${id}/icon`);
  ok(back.status === 200 && back.body.ownIcon === false && back.body.icon === `builds/${end4.project.buildId}/icon.png` && !existsSync(join(BUILDS, ownPath.slice("builds/".length))) && !(asBytes.body?.icon && existsSync(join(BUILDS, asBytes.body.icon.slice("builds/".length)))), "back to the build's icon: the owner's files taken down");
  const other = `dev:e2e-${stamp}-icon2@test.local`;
  await api(other, "GET", "/me");
  ok((await api(other, "PUT", `/projects/${id}/icon`, { png: jpeg.toString("base64") })).status === 404, "someone else's game: 404");

  const end5 = await change("Add a second level NOICON");
  ok(end5.type === "done" && end5.project.icon === null, "a build without an icon: none (the site shows its picture as before)");
  const restored = await api(L, "POST", `/projects/${id}/restore`, { n: 2 });
  ok(restored.status === 200 && restored.body.icon === `builds/${end3.project.buildId}/icon.png`, "a restore plays the old build, icon and all");
  s.close();
}

async function pickChecks(db) {
  console.log("the genre and tags: wrong ones refused, they reach the build and are recorded; a change, a retry, the queue");
  const K = `dev:e2e-${stamp}-picks@test.local`;
  await api(K, "GET", "/me");
  ok(admin("plan", emailOf(K), "medium").status === 0 && admin("grant", emailOf(K), "40").status === 0, "a maker on Medium + 40 credits (several builds)");
  for (const [body, what] of [
    [{ genre: "moba" }, "a genre with no skill"],
    [{ genre: ["puzzle", "runner"] }, "two genres"],
    [{ tags: ["2d", "3d"] }, "2D and 3D together"],
    [{ tags: ["cozy", "hard"] }, "Cozy and Hard together"],
    [{ tags: ["2d", "firstperson"] }, "First-person and 2D together (First-person is 3D)"],
    [{ tags: ["2d", "25d"] }, "2D and 2.5D together"],
    [{ tags: ["25d", "3d"] }, "2.5D and 3D together"],
    [{ tags: ["25d", "firstperson"] }, "First-person and 2.5D together (First-person is 3D)"],
    [{ tags: ["2d", "thirdperson"] }, "Third-person and 2D together (Third-person is 3D)"],
    [{ tags: ["25d", "thirdperson"] }, "Third-person and 2.5D together"],
    [{ tags: ["firstperson", "thirdperson"] }, "First-person and Third-person together"],
    [{ tags: ["sparkly"] }, "a tag that isn't one"],
    [{ tags: "3d" }, "tags that aren't a list"],
    [{ tags: ["3d", "3d"] }, "a tag twice"],
  ]) {
    const r = await api(K, "POST", "/projects", { prompt: "A game with a wrong pick", model: "fast", ...body });
    ok(r.status === 400 && r.body?.error === "bad_request", `${what}: 400 bad_request`);
  }
  const build = async (body, token = K, base = API) => {
    const made = await api(token, "POST", "/projects", { model: "fast", ...body }, base);
    if (!made.body?.id) return null;
    projects.push(made.body.id);
    const stream = await openEvents(token, made.body.id, base);
    try {
      return { id: made.body.id, made: made.body, end: await stream.until(finished) };
    } finally {
      stream.close();
    }
  };
  const file = (id, name) => (existsSync(join(DATA, "projects", id, name)) ? readFileSync(join(DATA, "projects", id, name), "utf8").trim() : null);
  const row = async (id) => (await db.query(`SELECT "pickedGenre", tags FROM "Project" WHERE id = $1`, [id])).rows[0];

  const puzzle = await build({ prompt: "A puzzle with fruit", genre: "puzzle" });
  ok(puzzle?.made.pickedGenre === "puzzle" && puzzle.made.tags.length === 0, "Puzzle alone: on the project at once (genre puzzle, no tags)");
  ok(puzzle?.end.type === "done" && file(puzzle.id, "GENRE") === "puzzle" && file(puzzle.id, "TAGS") === null, "…and the build got it: GENRE says puzzle, no TAGS file");
  // The gallery's genre (Project.genre, the folder's GENRE after each build) says the same, so /explore's filter shows it there.
  if (puzzle) {
    const genreRow = (await db.query(`SELECT genre::text AS genre FROM "Project" WHERE id = $1`, [puzzle.id])).rows[0];
    ok(genreRow?.genre === "puzzle", "the gallery's genre for it: puzzle, as picked");
    await api(K, "PATCH", `/projects/${puzzle.id}`, { shared: true });
    const listed = await api(K, "PATCH", `/projects/${puzzle.id}`, { listed: true });
    const inGenre = async (g) => ((await api(null, "GET", `/public/gallery?sort=new&limit=48&genre=${g}`)).body?.games ?? []).some((x) => x.id === puzzle.id);
    ok(listed.status === 200 && (await inGenre("puzzle")) && !(await inGenre("racer")), "in the gallery: under Puzzle, not under Racer");
  }
  const racer = await build({ prompt: "A race through a city", genre: "racer", tags: ["3d"] });
  ok(racer?.end.type === "done" && file(racer.id, "GENRE") === "racer" && file(racer.id, "TAGS") === "3d", "Racer + 3D: GENRE racer, TAGS 3d");
  const runner = await build({ prompt: "A robot runs over rooftops", genre: "runner", tags: ["retro", "2d"] });
  ok(runner?.made.tags.join() === "2d,retro", "Runner + Retro + 2D: the tags kept in the list's order (2d, retro)");
  const runnerRow = runner && (await row(runner.id));
  ok(runner?.end.type === "done" && file(runner.id, "TAGS") === "2d retro" && runnerRow?.pickedGenre === "runner" && runnerRow.tags.join() === "2d,retro", "…in TAGS and in the database");
  const none = await build({ prompt: "A game with nothing picked" });
  ok(none?.made.pickedGenre === null && none.made.tags.length === 0 && none.end.type === "done" && file(none.id, "TAGS") === null, "nothing picked: no genre, no tags (the agent picks a genre itself)");
  const tagOnly = await build({ prompt: "A game in 3D with no genre picked", tags: ["3d"] });
  ok(tagOnly?.made.pickedGenre === null && tagOnly.end.type === "done" && file(tagOnly.id, "TAGS") === "3d", "a tag without a genre: TAGS 3d, the genre left to the agent");
  // The genres and tags added later on 10-27: each new genre (the library's Genre type got them in 20261027180000_more_genres)
  // and every new tag, accepted, recorded (in the list's order) and given to the build.
  for (const [genre, tags, order] of [
    ["shooter", ["2players", "scifi", "firstperson", "3d"], "3d,firstperson,scifi,2players"],
    ["platformer", ["cozy", "2d"], "2d,cozy"],
    ["arcade", ["hard", "retro"], "retro,hard"],
    ["adventure", ["turnbased", "fantasy", "roguelike"], "fantasy,roguelike,turnbased"],
    // Added 10-29: 2.5D, and Third-person (with the 3D that /create picks with it).
    ["platformer", ["retro", "25d"], "25d,retro"],
    ["adventure", ["fantasy", "thirdperson", "3d"], "3d,thirdperson,fantasy"],
  ]) {
    const g = await build({ prompt: `A new kind of game: ${genre}`, genre, tags });
    const r = g && (await row(g.id));
    const shown = g && (await db.query(`SELECT genre::text AS genre FROM "Project" WHERE id = $1`, [g.id])).rows[0]?.genre;
    ok(g?.made.pickedGenre === genre && g.made.tags.join() === order, `${genre} + ${tags.join(", ")}: accepted, the tags in the list's order (${order})`);
    ok(g?.end.type === "done" && file(g.id, "GENRE") === genre && file(g.id, "TAGS") === order.replaceAll(",", " ") && r?.pickedGenre === genre && r.tags.join() === order && shown === genre,
      `…the build got them (GENRE ${genre}, TAGS ${order.replaceAll(",", " ")}), the project and the gallery's genre say ${genre}`);
  }
  ok((await api(null, "GET", "/public/gallery?sort=new&genre=adventure")).status === 200, "the gallery's filter takes a new genre (adventure)");
  const list = (await api(K, "GET", "/projects")).body;
  ok(Array.isArray(list) && list.find((g) => g.id === racer?.id)?.tags.join() === "3d", "the games list carries the tags");

  // A change follows the game's own files (run.mjs reads them): nothing is passed, both stay.
  if (racer) {
    const ev = await openEvents(K, racer.id);
    try {
      await api(K, "POST", `/projects/${racer.id}/messages`, { text: "Add a turbo", model: "fast" });
      const v2 = await ev.until((e) => (e.type === "done" && e.version?.n === 2) || e.type === "failed");
      ok(v2.type === "done" && file(racer.id, "GENRE") === "racer" && file(racer.id, "TAGS") === "3d" && v2.project.tags.join() === "3d", "a change: GENRE and TAGS stay, the project still says 3d");
    } finally {
      ev.close();
    }
  }

  // A first build that failed builds again with the picks (the folder starts clean, so they come from the project).
  const failed = await build({ prompt: "Fail this first build FAIL", genre: "towerdefence", tags: ["retro"] });
  ok(failed?.end.type === "failed" && failed.end.project.tags.join() === "retro", "a first build that failed: the picks stay on the project");
  if (failed) {
    const ev = await openEvents(K, failed.id);
    try {
      await api(K, "POST", `/projects/${failed.id}/messages`, { text: "Build it again, please", model: "fast" });
      const again = await ev.until((e) => (e.type === "done" && e.version?.n === 1) || e.type === "failed");
      ok(again.type === "done" && file(failed.id, "GENRE") === "towerdefence" && file(failed.id, "TAGS") === "retro", "…built again: GENRE towerdefence, TAGS retro");
    } finally {
      ev.close();
    }
  }

  // A first build that waits in line keeps its picks (in its QueuedRun row) and starts with them. Another maker keeps
  // the one builder busy (Medium builds one game at a time, waiting ones included).
  const K2 = `dev:e2e-${stamp}-picks2@test.local`;
  await api(K2, "GET", "/me");
  ok(admin("plan", emailOf(K2), "medium").status === 0, "a second maker on Medium");
  const q = await spawnApi({ MAX_RUNS: "1", BILLING_JOBS: "0" });
  try {
    const hold = await api(K2, "POST", "/projects", { prompt: "Keep the builder busy HOLD", model: "fast" }, q.url);
    if (hold.body?.id) projects.push(hold.body.id);
    const waiting = await api(K, "POST", "/projects", { prompt: "A queued puzzle in 3D", model: "fast", genre: "puzzle", tags: ["3d", "retro"] }, q.url);
    if (waiting.body?.id) projects.push(waiting.body.id);
    ok(hold.body?.status === "running" && waiting.body?.status === "queued", "one builder busy: the picked game waits in line");
    const qRow = waiting.body?.id && (await db.query(`SELECT genre, tags FROM "QueuedRun" WHERE "projectId" = $1`, [waiting.body.id])).rows[0];
    ok(qRow?.genre === "puzzle" && qRow.tags.join() === "3d,retro", "database: its QueuedRun row keeps the genre and tags");
    if (waiting.body?.id) {
      const ev = await openEvents(K, waiting.body.id, q.url);
      try {
        await api(K2, "POST", `/projects/${hold.body.id}/cancel`, undefined, q.url);
        const end = await ev.until(finished);
        ok(end.type === "done" && file(waiting.body.id, "GENRE") === "puzzle" && file(waiting.body.id, "TAGS") === "3d retro", "its turn: built with them (GENRE puzzle, TAGS 3d retro)");
      } finally {
        ev.close();
      }
    }
  } finally {
    q.kill();
  }
}

/**
 * The size check (2026-10-29, packages/agent/tools/size-check.mjs; the fake's TOOBIG and CHECKUSD:<n>): a change too big
 * for Fast or Smart stops before the build (no version, the folder untouched), charged like any answer for the check (0.1
 * credits), in the ledger with its message and counted by the Free kill switch; its answer offers the bigger AI the plan
 * has, none on Free. A change that fits builds as before with the check's cost in its charge; Best makes no check; a new
 * game's genre call is in its charge too.
 */
async function sizeChecks(db) {
  console.log("the size check: a change too big for Fast or Smart stops before the build, charged like an answer; Best makes none");
  const FREE = `dev:e2e-${stamp}-size-free@test.local`;
  const PAID = `dev:e2e-${stamp}-size-paid@test.local`;
  const row = async (messageId) =>
    (await db.query(`SELECT status, credits::float AS credits, "costUsd"::float AS cost, "versionN", "biggerModel", plan FROM "Message" WHERE id = $1`, [messageId])).rows[0];
  const charge = async (messageId) => (await db.query(`SELECT tenths, kind FROM "CreditEntry" WHERE "messageId" = $1`, [messageId])).rows;
  /** Sends a change and waits for its answer: the done or failed event, the agent message's id. */
  const change = async (token, id, s, text, model) => {
    const sent = await api(token, "POST", `/projects/${id}/messages`, { text, model });
    const messageId = sent.body?.messages?.at(-1)?.id;
    const end = await s.until((e) => finished(e) && e.message?.id === messageId);
    return { sent, messageId, end };
  };

  console.log("  Free: one part at a time is the only way");
  await api(FREE, "GET", "/me");
  await signedUpYesterday(emailOf(FREE));
  const made = await api(FREE, "POST", "/projects", { prompt: "A robot that runs", model: "fast" });
  const id = made.body?.id;
  if (!id) return ok(false, `the Free maker's game starts (${made.status})`);
  projects.push(id);
  const s = await openEvents(FREE, id);
  try {
    const v1 = await s.until(finished);
    ok(v1.type === "done" && v1.version?.n === 1 && v1.credits.available === 18.3, "a game at version 1 (18.3 credits left)");
    const head = gitIn(id, "rev-parse", "HEAD");
    const spentBefore = await freeToday();
    const big = await change(FREE, id, s, "Add 10 new levels and flying traps TOOBIG CHECKUSD:0.003", "fast");
    const m = big.end.message;
    ok(big.sent.status === 201 && big.end.type === "done" && big.end.version === null, "too big for Fast: a done answer, no version");
    ok(m.status === "done" && m.credits === 0.1 && m.versionN === undefined && /more than Fast can finish/.test(m.text) && !/pick/.test(m.text), "the answer: why, one part to send, no bigger AI on Free; 0.1 credits");
    ok(m.biggerModel === undefined, "no one tap on Free (no biggerModel)");
    ok(big.end.project.buildId === `${id}-v1` && big.end.project.status === "idle", "the game still plays version 1, idle");
    ok(gitIn(id, "rev-parse", "HEAD") === head && gitIn(id, "status", "--porcelain") === "" && readFileSync(join(DATA, "projects", id, "FAKE.md"), "utf8").trim().split("\n").length === 1, "the folder untouched (no commit, no change)");
    ok(big.end.credits.available === 18.2 && big.end.credits.todayLeft === 3.2, "charged 0.1: 18.2 left, 3.2 today");
    const r = await row(big.messageId);
    ok(r?.status === "done" && r.credits === 0.1 && Math.abs(r.cost - 0.003) < 1e-9 && r.versionN === null && r.biggerModel === null && r.plan === "free", "database: done, 0.1 credits, $0.003 cost (the check), no version, no bigger AI");
    const entries = await charge(big.messageId);
    ok(entries.length === 1 && entries[0].tenths === -1 && entries[0].kind === "charge", "the ledger: one charge of 0.1 with the message");
    ok(Math.abs((await freeToday()) - spentBefore - 0.003) < 1e-6, "the Free kill switch counts the check's $0.003");
    const usage = (await api(FREE, "GET", "/me/usage?limit=1")).body.entries[0];
    ok(
      usage?.amount === -0.1 && usage.what === "Change on Fast, stopped: too big for Fast" && usage.prompt === "Add 10 new levels and flying traps TOOBIG CHECKUSD:0.003" && usage.game?.id === id,
      "credit history: -0.1, Change on Fast, stopped: too big for Fast, on this game, with the player's message",
    );
    const full = (await api(FREE, "GET", `/projects/${id}`)).body;
    ok(full.versions.length === 1 && full.currentVersion === 1 && full.messages.length === 4, "the project: one version, four messages");
    ok(full.messages.at(-2).text === "Add 10 new levels and flying traps TOOBIG CHECKUSD:0.003" && full.messages.at(-1).id === big.messageId && full.messages.at(-1).credits === 0.1, "the chat: the message, then the answer with its credits");

    const fit = await change(FREE, id, s, "Add coins CHECKUSD:0.06", "fast");
    ok(fit.end.type === "done" && fit.end.version?.n === 2, "a change that fits Fast builds as before: version 2");
    ok(fit.end.message.credits === creditsForUsd(0.1 + 0.06) && fit.end.message.credits === 2.7, "its charge has the check's cost in it: $0.10 + $0.06 -> 2.7 credits (1.7 without)");
    ok(Math.abs((await row(fit.messageId)).cost - 0.2) < 1e-9, "database: $0.20 (the work and the check)");
    // The daily rule is the balance rule: 0.5 left today is under a Fast new game's low (3), the same line the site shows.
    ok(fit.end.credits.todayLeft === 0.5, `0.5 of today's 5 left (${fit.end.credits.todayLeft})`);
    const nearly = await api(FREE, "POST", "/projects", { prompt: "A big game", model: "fast" });
    ok(nearly.status === 402 && nearly.body.error === "daily_limit" && /^Not enough of today's 5 free credits left for this \(0\.5 left; it needs at least 3\)/.test(nearly.body.message), "0.5 left today, a Fast new game needs 3: 402 daily_limit, says what's left");
  } finally {
    s.close();
  }

  console.log("  Medium: the bigger AI, one tap away");
  await api(PAID, "GET", "/me");
  ok(admin("plan", emailOf(PAID), "medium").status === 0 && admin("grant", emailOf(PAID), "40").status === 0, "a maker on Medium + 40 credits");
  const pm = await api(PAID, "POST", "/projects", { prompt: "A frog that hops CHECKUSD:0.06", model: "fast" });
  const pid = pm.body?.id;
  if (!pid) return ok(false, `the Medium maker's game starts (${pm.status})`);
  projects.push(pid);
  const ps = await openEvents(PAID, pid);
  try {
    const v1 = await ps.until(finished);
    ok(v1.type === "done" && v1.message.credits === 2.7, "a new game's genre call is in its charge: $0.10 + $0.06 -> 2.7 credits");
    const fast = await change(PAID, pid, ps, "Add 10 new levels and flying traps TOOBIG", "fast");
    ok(fast.end.type === "done" && fast.end.version === null && fast.end.message.credits === 0.1, "too big for Fast: stopped, 0.1 credits (the minimum)");
    ok(fast.end.message.biggerModel === "smart" && /or pick Smart/.test(fast.end.message.text), "the answer offers Smart, and so does its one tap (biggerModel smart)");
    const smart = await change(PAID, pid, ps, "Add 10 new levels and flying traps TOOBIG", "smart");
    ok(smart.end.type === "done" && smart.end.version === null && smart.end.message.biggerModel === "best" && /or pick Best/.test(smart.end.message.text), "too big for Smart: stopped, offers Best");
    const best = await change(PAID, pid, ps, "Add 10 new levels and flying traps TOOBIG CHECKUSD:0.06", "best");
    ok(best.end.type === "done" && best.end.version?.n === 2 && best.end.message.credits === 1.7, "Best makes no check: built, 1.7 credits (no check's cost)");
    ok(best.end.message.biggerModel === undefined && Math.abs((await row(best.messageId)).cost - 0.14) < 1e-9, "database: $0.14, the work alone");
    ok((await api(PAID, "GET", `/projects/${pid}`)).body.versions.length === 2, "two versions: the stops made none");
  } finally {
    ps.close();
  }
}

/**
 * Pictures with a message (2026-11-04; apps/server/README.md "Pictures"): what an upload takes and refuses (by content,
 * at most 10 MB, at most 10 a message), metadata removed, the owner alone fetching them, the run getting them byte for
 * byte (the fake agent writes each one's SHA-256 into FAKE.md), also from a build that waited in line, a picture sent
 * again copied, nothing in the game's files or download, and deleted with the game, the account, or a day unsent.
 */
async function pictureChecks(db) {
  console.log("pictures: uploads checked by content, metadata removed, the owner's alone, into the run, deleted with the game");
  const sharp = (await import("sharp")).default;
  const P = `dev:e2e-${stamp}-pic@test.local`;
  const Q = `dev:e2e-${stamp}-pic2@test.local`;
  const R = `dev:e2e-${stamp}-pic3@test.local`; // closes their account
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const files = (id) => {
    const dir = join(DATA, "attachments", id.slice(0, 2));
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(id)) : [];
  };
  const upload = async (token, body, type = "image/png", base = API) => {
    const res = await fetchAgain(`${base}/attachments`, { method: "POST", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": type }, body });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const idle = async (token, id, base = API) => {
    for (let i = 0; i < 120; i++) {
      const r = await api(token, "GET", `/projects/${id}`, undefined, base);
      if (r.body?.status === "idle") return r.body;
      await new Promise((res) => setTimeout(res, 500));
    }
    throw new Error(`${id} never went idle`);
  };
  /** The "- pictures: …" lines the fake agent wrote: per run, [{ name, bytes, sha, view }]. */
  const pictureLines = (gameId) =>
    readFileSync(join(DATA, "projects", gameId, "FAKE.md"), "utf8")
      .split("\n")
      .filter((l) => l.startsWith("- pictures: "))
      .map((l) => l.slice(12).split(" | ").map((part) => { const [name, bytes, hash, , view] = part.split(" "); return { name, bytes: Number(bytes), sha: hash, view: Number(view) }; }));
  const square = (color, size = 300) => sharp({ create: { width: size, height: size, channels: 3, background: color } });
  for (const who of [P, Q, R]) await api(who, "GET", "/me");
  // Several builds in one day: past the Free plan's 5 credits a day.
  ok(admin("plan", emailOf(P), "medium").status === 0 && admin("grant", emailOf(P), "60").status === 0, "the picture maker on Medium + 60 credits");

  // --- what an upload takes ---
  ok((await upload(null, await square("#ff5a36").png().toBuffer())).status === 401, "no sign-in: 401");
  const red = await upload(P, await square("#ff5a36").png().toBuffer());
  ok(red.status === 201 && /^[a-z0-9]{24}$/.test(red.body?.id) && red.body.format === "png" && red.body.width === 300 && red.body.height === 300 && red.body.bytes > 0, "a PNG: 201, its id (24 letters and digits), format, size");
  ok(files(red.body.id).length === 3, "three files kept: the picture, the AI's view, the thumbnail");
  const asJpeg = await upload(P, await square("#2f9e44").jpeg().toBuffer(), "application/octet-stream");
  ok(asJpeg.status === 201 && asJpeg.body.format === "jpeg", "a JPEG sent as application/octet-stream: the content decides (jpeg)");
  const webp = await upload(P, await square("#3d206b", 900).webp().toBuffer(), "image/png");
  ok(webp.status === 201 && webp.body.format === "webp", "a WebP labelled image/png: still a WebP");
  const exe = Buffer.concat([Buffer.from("4d5a90000300000004000000ffff0000b8000000000000004000000000000000", "hex"), randomBytes(4096)]);
  const before = (await db.query(`SELECT count(*)::int AS n FROM "Attachment" WHERE "userId" = $1`, [devId(P)])).rows[0].n;
  const renamed = await upload(P, exe, "image/png");
  ok(renamed.status === 400 && renamed.body?.error === "bad_request" && renamed.body.message === "That file isn't a PNG, JPG or WebP picture.", `a program renamed cat.png: 400 "${renamed.body?.message}"`);
  ok((await db.query(`SELECT count(*)::int AS n FROM "Attachment" WHERE "userId" = $1`, [devId(P)])).rows[0].n === before, "…and nothing kept");
  const gif = await upload(P, await square("#ffb347").gif().toBuffer(), "image/gif");
  ok(gif.status === 400 && /PNG, JPG or WebP/.test(gif.body?.message), "a GIF: 400");
  const big = await upload(P, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(12 * 1024 * 1024)]));
  ok(big.status === 413 && big.body?.error === "bad_request" && big.body.message === "That picture is over 10 MB. Make it smaller and attach it again.", `a 12 MB file: 413 "${big.body?.message}"`);
  const empty = await upload(P, Buffer.alloc(0));
  ok(empty.status === 400, "an empty body: 400");
  const cut = await square("#d9645a", 600).jpeg().toBuffer();
  ok((await upload(P, cut.subarray(0, cut.length >> 1), "image/jpeg")).status === 400, "a JPEG cut in half: 400");

  // --- a location in the picture: gone ---
  const gps = { IFD0: { Copyright: "e2e location test" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "41/1 42/1 54/1", GPSLongitudeRef: "E", GPSLongitude: "44/1 47/1 37/1" } };
  const tagged = await square("#8fd3ff", 400).withExif(gps).png().toBuffer();
  const pngChunks = (buf) => {
    const types = [];
    for (let at = 8; at + 8 <= buf.length; at += 12 + buf.readUInt32BE(at)) types.push(buf.toString("latin1", at + 4, at + 8));
    return types;
  };
  ok(pngChunks(tagged).includes("eXIf") && tagged.includes(Buffer.from("e2e location test")), "the test PNG carries GPS EXIF (an eXIf chunk)");
  const located = await upload(P, tagged);
  const back = await raw(P, `/attachments/${located.body?.id}`);
  ok(located.status === 201 && back.status === 200 && back.type === "image/png", "a PNG with GPS EXIF: taken, and fetched back as a PNG");
  ok(!pngChunks(back.buf).some((t) => ["eXIf", "tEXt", "iTXt", "zTXt"].includes(t)) && !back.buf.includes(Buffer.from("e2e location test")) && !(await sharp(back.buf).metadata()).exif, `…without its EXIF: ${pngChunks(back.buf).join(" ")}`);
  const photo = await upload(P, await square("#e01e1e", 400).withMetadata({ orientation: 6 }).withExif(gps).jpeg().toBuffer(), "image/jpeg");
  const photoBack = await raw(P, `/attachments/${photo.body?.id}`);
  const photoMeta = await sharp(photoBack.buf).metadata();
  ok(photo.status === 201 && !photoMeta.exif && !photoMeta.xmp && !photoBack.buf.includes(Buffer.from("e2e location test")), "a JPEG photo with GPS: fetched back without EXIF");

  // --- only its owner fetches it ---
  const own = await raw(P, `/attachments/${red.body.id}`);
  const ownThumb = await raw(P, `/attachments/${red.body.id}/thumb`);
  const headers = await fetchAgain(`${API}/attachments/${red.body.id}`, { headers: { Authorization: `Bearer ${P}` } });
  ok(own.status === 200 && own.type === "image/png" && ownThumb.status === 200 && ownThumb.type === "image/webp", "the owner: the picture (image/png) and its thumbnail (image/webp)");
  ok(headers.headers.get("cache-control") === "private, no-store" && headers.headers.get("x-content-type-options") === "nosniff", "never kept by a shared cache, never sniffed as anything else");
  await headers.arrayBuffer().catch(() => {});
  ok((await raw(Q, `/attachments/${red.body.id}`)).status === 404 && (await raw(Q, `/attachments/${red.body.id}/thumb`)).status === 404, "another account: 404 (as for one that isn't there)");
  ok((await raw(null, `/attachments/${red.body.id}`)).status === 401, "no sign-in: 401");
  ok((await raw(P, "/attachments/not-an-id")).status === 404 && (await raw(P, `/attachments/${"z".repeat(24)}`)).status === 404, "a bad or unknown id: 404");
  ok((await api(Q, "DELETE", `/attachments/${red.body.id}`)).status === 404 && files(red.body.id).length === 3, "another account can't take it back either");

  // --- a message carries at most 10 ---
  const eleven = [];
  for (let i = 0; i < 11; i++) eleven.push((await upload(P, await square(`#${(0x101010 * (i + 1)).toString(16).padStart(6, "0").slice(-6)}`, 64).png().toBuffer())).body.id);
  const games = (await api(P, "GET", "/projects")).body.length;
  const tooMany = await api(P, "POST", "/projects", { prompt: "A cat that jumps over boxes", model: "fast", images: eleven });
  ok(tooMany.status === 400 && tooMany.body?.message === "A message can carry up to 10 pictures.", `the 11th picture: 400 "${tooMany.body?.message}"`);
  ok((await api(P, "GET", "/projects")).body.length === games, "…and no game made");
  ok((await api(P, "POST", "/projects", { prompt: "A cat that jumps", model: "fast", images: [eleven[0], eleven[0]] })).status === 400, "the same picture twice: 400");
  ok((await api(P, "POST", "/projects", { prompt: "A cat that jumps", model: "fast", images: "abc" })).status === 400, "images not a list: 400");
  const foreign = (await upload(Q, await square("#ffffff", 64).png().toBuffer())).body.id;
  ok((await api(P, "POST", "/projects", { prompt: "A cat that jumps", model: "fast", images: [foreign] })).body?.message === "One of the pictures is no longer there. Attach it again.", "another account's picture: 400, and it stays theirs");
  for (const id of eleven) await api(P, "DELETE", `/attachments/${id}`);
  ok(eleven.every((id) => files(id).length === 0), "taken back before sending (DELETE): its files are gone");

  // --- a new game with three pictures: they reach the run, byte for byte ---
  const three = [red.body.id, asJpeg.body.id, webp.body.id];
  const made = await api(P, "POST", "/projects", { prompt: "A robot runner that looks like my drawings", model: "fast", images: three });
  projects.push(made.body.id);
  const asked = made.body?.messages?.[0];
  ok(made.status === 201 && asked?.role === "user" && asked.images?.map((i) => i.id).join() === three.join() && asked.images[0].width === 300 && asked.images[2].width === 900, "201: the player's message carries its 3 pictures, in their order, with their sizes");
  const runDir = join(DATA, "run-images", made.body.messages[1].id);
  let during = false;
  for (let i = 0; i < 20 && !during; i++) {
    during = existsSync(runDir) && statSync(runDir).isDirectory() && readdirSync(runDir).sort().join() === "1.png,1.view.webp,2.jpg,2.view.webp,3.view.webp,3.webp";
    if (!during) await new Promise((r) => setTimeout(r, 100));
  }
  ok(during, "while it builds, the run's pictures are in a folder of its own (1.png, 2.jpg, 3.webp and their AI views)");
  const built = await idle(P, made.body.id);
  ok(built.currentVersion === 1, "built (version 1)");
  const got = pictureLines(made.body.id)[0] ?? [];
  const want = await Promise.all(three.map(async (id) => sha((await raw(P, `/attachments/${id}`)).buf)));
  ok(got.length === 3 && got.map((g) => g.name).join() === "1.png,2.jpg,3.webp", `the run got 3 pictures in their order: ${got.map((g) => g.name).join(", ")}`);
  ok(got.every((g, i) => g.sha === want[i] && g.view > 0), "…each the clean picture byte for byte (SHA-256), with its AI view");
  ok(!existsSync(runDir), "after the run its picture folder is gone");
  const inFolder = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.name === ".git") continue;
      if (f.isDirectory()) walk(join(dir, f.name));
      else inFolder.push(sha(readFileSync(join(dir, f.name))));
    }
  };
  walk(join(DATA, "projects", made.body.id));
  ok(inFolder.length > 0 && inFolder.every((h) => !want.includes(h)), "nor does the game's folder");
  ok((await api(P, "POST", `/projects/${made.body.id}/messages`, { text: "Use it again", model: "fast", images: [red.body.id] })).status === 201, "a picture sent before with this game, named again: taken (a copy)");
  const again = await idle(P, made.body.id);
  const copied = again.messages.at(-2);
  ok(copied.images?.length === 1 && copied.images[0].id !== red.body.id && files(copied.images[0].id).length === 3, "…copied for the new message: its own id and files");
  const gotAgain = pictureLines(made.body.id).at(-1) ?? [];
  ok(gotAgain.length === 1 && gotAgain[0].sha === want[0], "…and the run got the same picture");
  const sentAgain = await upload(P, await square("#123456", 64).png().toBuffer());
  ok((await api(P, "POST", `/projects/${made.body.id}/messages`, { text: "Add this", model: "fast", images: [sentAgain.body.id] })).status === 201, "a change with a picture: 201");
  await idle(P, made.body.id);
  ok((await api(P, "POST", `/projects/${made.body.id}/messages`, { text: "Add this", model: "fast", images: [sentAgain.body.id] })).status === 201, "the same picture in the next change: copied again (it was sent with this game)");
  await idle(P, made.body.id);
  ok((await api(P, "DELETE", `/attachments/${sentAgain.body.id}`)).status === 404 && files(sentAgain.body.id).length === 3, "a picture that was sent can't be taken back: it stays with its message");
  ok((await api(Q, "POST", `/projects/${made.body.id}/messages`, { text: "x", model: "fast", images: [red.body.id] })).status === 404, "another account can't send to this game at all (404)");
  const exported = (await api(P, "GET", "/me/export")).body;
  ok(exported.games.find((g) => g.id === made.body.id)?.messages[0].images?.length === 3, "the data export lists each message's pictures");

  // --- a build that waits in line keeps its pictures (an API of our own with one builder) ---
  const lineApi = await spawnApi({ MAX_RUNS: "1" });
  try {
    const first = await api(Q, "POST", "/projects", { prompt: "A game that builds first", model: "fast" }, lineApi.url);
    if (first.body?.id) projects.push(first.body.id);
    const waiting = await upload(P, await square("#ffb347", 120).png().toBuffer(), "image/png", lineApi.url);
    const queued = await api(P, "POST", "/projects", { prompt: "A game that waits with a picture", model: "fast", images: [waiting.body.id] }, lineApi.url);
    if (queued.body?.id) projects.push(queued.body.id);
    ok(queued.status === 201 && queued.body.status === "queued", "a build with a picture waits in line (one builder, busy)");
    ok((await db.query(`SELECT images FROM "QueuedRun" WHERE "projectId" = $1`, [queued.body.id])).rows[0]?.images.join() === waiting.body.id, "its line row keeps the picture's id");
    await idle(Q, first.body.id, lineApi.url);
    await idle(P, queued.body.id, lineApi.url);
    const late = pictureLines(queued.body.id)[0] ?? [];
    ok(late.length === 1 && late[0].sha === sha((await raw(P, `/attachments/${waiting.body.id}`)).buf), "at its turn the run got the picture");
  } finally {
    lineApi.kill();
  }

  // --- deleted with the game ---
  const ofGame = (await db.query(`SELECT a.id FROM "Attachment" a JOIN "Message" m ON m.id = a."messageId" WHERE m."projectId" = $1`, [made.body.id])).rows.map((r) => r.id);
  ok(ofGame.length === 6 && ofGame.every((id) => files(id).length === 3), `the game holds 6 pictures (3, the copy, 2 changes) with their files`);
  ok((await api(P, "DELETE", `/projects/${made.body.id}`)).status === 200, "the game deleted");
  ok((await db.query(`SELECT count(*)::int AS n FROM "Attachment" WHERE id = ANY($1)`, [ofGame])).rows[0].n === 0 && ofGame.every((id) => files(id).length === 0), "its pictures went with it: no rows, no files");
  ok((await raw(P, `/attachments/${ofGame[0]}`)).status === 404, "…and fetching one is 404");

  // --- at most 30 waiting to be sent ---
  const staged = [];
  for (let i = 0; i < 30; i++) {
    const r = await upload(P, await square("#ffffff", 32).png().toBuffer());
    if (r.status !== 201) break;
    staged.push(r.body.id);
  }
  const over = await upload(P, await square("#ffffff", 32).png().toBuffer());
  ok(staged.length >= 25 && over.status === 429 && over.body?.error === "too_many", `past 30 waiting to be sent: 429 "${over.body?.message}"`);
  for (const id of staged) await api(P, "DELETE", `/attachments/${id}`);

  // --- a day unsent, a file nobody names, a closed account: all gone ---
  const old = await upload(P, await square("#000000", 32).png().toBuffer());
  await db.query(`UPDATE "Attachment" SET "createdAt" = now() - interval '25 hours' WHERE id = $1`, [old.body.id]);
  const orphan = join(DATA, "attachments", "zz", `${"z".repeat(24)}.thumb.webp`);
  mkdirSync(join(DATA, "attachments", "zz"), { recursive: true });
  writeFileSync(orphan, "left by a crash");
  const hoursAgo = new Date(Date.now() - 2 * 3600_000);
  utimesSync(orphan, hoursAgo, hoursAgo);
  const fresh = join(DATA, "attachments", "zy", `${"y".repeat(24)}.png`);
  mkdirSync(join(DATA, "attachments", "zy"), { recursive: true });
  writeFileSync(fresh, "an upload being written");
  const sweeper = await spawnApi({}); // the sweep runs at start
  try {
    let swept = false;
    for (let i = 0; i < 20 && !swept; i++) {
      await new Promise((r) => setTimeout(r, 500));
      swept = (await db.query(`SELECT count(*)::int AS n FROM "Attachment" WHERE id = $1`, [old.body.id])).rows[0].n === 0;
    }
    ok(swept && files(old.body.id).length === 0, "a picture never sent, a day later: deleted by the sweep (row and files)");
    ok(!existsSync(orphan) && existsSync(fresh), "a file no row names, an hour old: deleted; a fresh one (an upload being written): left");
  } finally {
    sweeper.kill();
    rmSync(fresh, { force: true });
  }
  const closing = await upload(R, await square("#a63e68", 64).png().toBuffer());
  ok(files(closing.body.id).length === 3, "a picture waiting to be sent…");
  ok((await api(R, "DELETE", "/me", { confirm: "DELETE" })).status === 200 && files(closing.body.id).length === 0, "…goes with its account when it closes");
}

/**
 * Questions before a build (2026-11-04; apps/server/README.md "Questions before a build"; the fake's VAGUE and ASKUSD:<n>):
 * with "Ask me first" a vague idea stops before the build with the AI's questions as its answer, charged at once like the
 * size check's stop; a clear one builds at once with the call in its charge; the tick off never asks. The answers (tapped,
 * You decide, or typed in the box) reach the build, which never asks again and is charged alone; a change answered on the
 * same AI skips its size check; a size-check stop wins over questions; an unanswered question costs nothing more; the
 * price agreed holds for Build it; builds in line keep their flags; the tick is remembered per account (PATCH /me).
 */
async function questionChecks(db) {
  console.log("questions before a build: a vague idea asks, a clear one builds, the answers reach the build, charged once");
  const { noticeOf } = await import("../dist/notify/notices.js");
  const { cleanAsked, parseAnswers, replyTo } = await import("../dist/projects/questions.js");
  const FREE = `dev:e2e-${stamp}-ask-free@test.local`;
  const PAID = `dev:e2e-${stamp}-ask-paid@test.local`;
  const LINE = `dev:e2e-${stamp}-ask-line@test.local`;
  const fake = (id) => readFileSync(join(DATA, "projects", id, "FAKE.md"), "utf8");
  const row = async (messageId) =>
    (await db.query(`SELECT status, credits::float AS credits, "costUsd"::float AS cost, "versionN", questions, plan FROM "Message" WHERE id = $1`, [messageId])).rows[0];
  const charges = async (messageId) => (await db.query(`SELECT tenths FROM "CreditEntry" WHERE "messageId" = $1 AND kind = 'charge'`, [messageId])).rows.map((r) => r.tenths);
  const lastUsage = async (token, n = 1) => (await api(token, "GET", `/me/usage?limit=${n}`)).body.entries;
  /** Starts a game and waits for its first answer. */
  const start = async (token, body, base = API) => {
    const made = await api(token, "POST", "/projects", body, base);
    const id = made.body?.id;
    if (id) projects.push(id);
    const s = id ? await openEvents(token, id, base) : null;
    const end = s ? await s.until(finished) : null;
    return { id, s, end, made };
  };
  /** Sends a message and waits for its answer. */
  const send = async (token, id, s, body) => {
    const sent = await api(token, "POST", `/projects/${id}/messages`, body);
    const messageId = sent.body?.messages?.at(-1)?.id;
    const end = sent.status === 201 ? await s.until((e) => finished(e) && e.message?.id === messageId) : null;
    return { sent, messageId, end };
  };

  console.log("  the words and the shapes");
  const facts = { why: "asked", projectId: "p", messageId: "m", name: "Spike Cat", first: true, model: "fast", bigger: null, version: null, text: "", timeoutMin: 40, at: new Date() };
  const one = noticeOf({ ...facts, asked: 1 });
  const two = noticeOf({ ...facts, asked: 2 });
  ok(one.kind === "asked" && one.title === "Spike Cat: one question before the build" && one.body === "Answer it, or leave it to the AI, and the build starts.", `the notice for one: "${one.title}", "${one.body}"`);
  ok(two.title === "Spike Cat: 2 questions before the build" && two.body === "Answer them, or leave them to the AI, and the build starts.", `the notice for two: "${two.title}"`);
  const ru = { decide: "Решайте сами", items: [{ label: "Герой", text: "Кем вы играете?", options: ["Драконом", "Рыцарем"] }] };
  const r1 = replyTo("игра про драконов", ru, { answers: [null] });
  ok(r1.text === "Герой: Решайте сами" && r1.prompt.endsWith("- Кем вы играете? -> You decide") && r1.label === "игра про драконов · Герой: Решайте сами", "You decide: the player's line in their language, the build's request says it plainly");
  ok(cleanAsked({ decide: "x", items: [{ label: "A", text: "One?", options: ["a"] }] }, "Hi") === null && cleanAsked({ items: [] }, "Hi") === null, "a question with one answer, or none: nothing to ask (a failed run, free)");
  let threw = 0;
  for (const bad of [["a"], ["a", 5], ["a", "x".repeat(121)], "a"]) {
    try {
      parseAnswers(bad, 2);
    } catch {
      threw++;
    }
  }
  ok(threw === 4 && parseAnswers(["  a  ", ""], 2).join("|") === "a|", "answers: one per question, words or null, 120 letters at most; an empty one is You decide");

  console.log("  the tick, remembered per account");
  const me0 = (await api(PAID, "GET", "/me")).body;
  ok(me0.askFirst?.new === true && me0.askFirst?.edit === false, "Ask me first starts on for a new game, off for a change");
  const me1 = await api(PAID, "PATCH", "/me", { askFirst: { edit: true } });
  ok(me1.status === 200 && me1.body.askFirst?.new === true && me1.body.askFirst?.edit === true, "PATCH /me keeps the chat's tick (and answers with Me)");
  const me2 = await api(PAID, "PATCH", "/me", { askFirst: { new: false } });
  ok(me2.body.askFirst?.new === false && me2.body.askFirst?.edit === true && (await api(PAID, "GET", "/me")).body.askFirst?.new === false, "… and /create's, for the account");
  ok((await api(PAID, "PATCH", "/me", {})).status === 400 && (await api(PAID, "PATCH", "/me", { askFirst: { new: "yes" } })).status === 400, "PATCH /me with nothing to change, or a word for a tick: 400");
  await api(PAID, "PATCH", "/me", { askFirst: { new: true, edit: false } });
  ok(admin("plan", emailOf(PAID), "medium").status === 0 && admin("grant", emailOf(PAID), "200").status === 0, "a maker on Medium + 200 credits");

  console.log("  Free: a vague idea asks, Build it builds with the answers");
  await api(FREE, "GET", "/me");
  const spentBefore = await freeToday();
  const v = await start(FREE, { prompt: "Make a game VAGUE ASKUSD:0.003", model: "fast", ask: true });
  if (!v.id || !v.end) return ok(false, `the Free maker's vague game starts (${v.made.status})`);
  try {
    const m = v.end.message;
    ok(v.end.type === "done" && v.end.version === null && m.status === "done", "a vague idea with Ask me first: a done answer, no version");
    ok(m.questions?.items.length === 2 && m.questions.decide === "You decide" && m.questions.items[0].options.length === 3 && /Two quick questions/.test(m.text), "the answer: the AI's line, two questions with tap answers");
    ok(m.credits === 0.1 && v.end.credits.available === 19.9 && v.end.credits.todayLeft === 9.9, "charged at once like the size check's stop: 0.1 credits");
    ok(v.end.project.status === "idle" && v.end.project.buildId === null, "the game waits, idle, nothing built");
    const listed = async () => (await api(FREE, "GET", "/projects")).body.find((p) => p.id === v.id)?.asking;
    ok(v.end.project.asking === true && (await listed()) === true, "the games list says that it waits for answers");
    ok(!existsSync(join(DATA, "projects", v.id, "project.godot")), "no game files on disk");
    const r = await row(m.id);
    ok(r.status === "done" && r.credits === 0.1 && Math.abs(r.cost - 0.003) < 1e-9 && r.versionN === null && r.questions?.items?.length === 2 && r.plan === "free", "database: done, 0.1 credits, $0.003 (the call), the questions kept, no version");
    ok((await charges(m.id)).join() === "-1", "the ledger: one charge of 0.1 with the answer");
    ok(Math.abs((await freeToday()) - spentBefore - 0.003) < 1e-6, "the Free kill switch counts the call's $0.003");
    const u0 = (await lastUsage(FREE))[0];
    ok(u0?.amount === -0.1 && u0.what === "Questions before a new game on Fast" && u0.prompt === "Make a game VAGUE ASKUSD:0.003" && u0.game?.id === v.id, `credit history: -0.1, "${u0?.what}", the idea as its prompt`);

    const b = await send(FREE, v.id, v.s, { answers: ["A cat", null], model: "fast" });
    ok(b.sent.status === 201, `Build it with the answers, no text: 201 (${b.sent.status} ${b.sent.body?.message ?? ""})`);
    const said = b.sent.body?.messages?.at(-2);
    ok(said?.role === "user" && said.text === "You play: A cat\nGoal: You decide", `the player's message reads their answers: "${said?.text}"`);
    ok(b.end?.type === "done" && b.end.version?.n === 1 && !b.end.message.questions, "the build: version 1, no second questions");
    ok(b.end?.project.asking === false && (await listed()) === false, "… and the list no longer waits for answers");
    const f = fake(v.id);
    ok(f.includes("[The player's answers to your questions before this build]\n- Who do you play as? -> A cat\n- What is the goal? -> You decide") && f.includes("- answered\n") && !f.includes("sized"), "the answers reached the build (You decide said as such), marked answered");
    ok(b.end?.message.credits === 1.7, "its charge is the build's alone: 1.7 credits (the questions were paid already)");
    const [u1, u2] = await lastUsage(FREE, 2);
    const label = "Make a game VAGUE ASKUSD:0.003 · You play: A cat · Goal: You decide";
    ok(u1?.what === "New game on Fast" && u1.amount === -1.7 && u1.prompt === label && u2?.what === "Questions before a new game on Fast", "credit history: the questions, then the build, each once");
    const full = (await api(FREE, "GET", `/projects/${v.id}`)).body;
    ok(full.versions[0]?.label === label, "the version's label is the player's own words (the idea, their answers)");
    ok(full.messages.length === 4 && full.messages[1].questions?.items.length === 2 && full.messages[3].versionN === 1, "the chat keeps the questions (closed now), the answers, the build");
    const again = await api(FREE, "POST", `/projects/${v.id}/messages`, { answers: ["A dog", null], model: "fast" });
    ok(again.status === 400 && /answered already/.test(again.body?.message ?? ""), `answers with none open: 400 "${again.body?.message}"`);
  } finally {
    v.s?.close();
  }
  const off = await start(FREE, { prompt: "Make a game VAGUE ASKUSD:0.003", model: "fast" });
  ok(off.end?.type === "done" && off.end.version?.n === 1 && !off.end.message.questions && off.end.message.credits === 1.7, "the tick off (ask left out): the same idea builds at once, no question, no call paid (1.7)");
  off.s?.close();

  console.log("  Medium: a clear idea builds at once; a change asks; the size check's stop wins");
  const clear = await start(PAID, { prompt: "A robot runner that jumps over cactuses ASKUSD:0.003", model: "fast", ask: true });
  if (!clear.id || !clear.end) return ok(false, `the clear game starts (${clear.made.status})`);
  const cs = clear.s;
  try {
    ok(clear.end.type === "done" && clear.end.version?.n === 1 && !clear.end.message.questions, "a clear idea with Ask me first: built at once, no questions");
    ok(clear.end.message.credits === creditsForUsd(0.1 + 0.003) && clear.end.message.credits === 1.8, "the call is part of its charge: $0.10 + $0.003 -> 1.8 credits");
    ok(Math.abs((await row(clear.end.message.id)).cost - 0.143) < 1e-9, "database: $0.143 (the work and the call)");
    const head = gitIn(clear.id, "rev-parse", "HEAD");
    const ch = await send(PAID, clear.id, cs, { text: "add a second player VAGUE ASKUSD:0.002 CHECKUSD:0.001", model: "fast", ask: true });
    ok(ch.end?.type === "done" && ch.end.version === null && ch.end.message.questions?.items.length === 1, "a change with Ask me first that could mean two things: one question, nothing built");
    ok(ch.end?.message.credits === 0.1 && Math.abs((await row(ch.messageId)).cost - 0.003) < 1e-9, "charged 0.1 for its calls: the question and the size check beside it ($0.003)");
    ok(gitIn(clear.id, "rev-parse", "HEAD") === head && gitIn(clear.id, "status", "--porcelain") === "", "the game's folder untouched");
    ok((await lastUsage(PAID))[0]?.what === "Questions before a change on Fast", "credit history: Questions before a change on Fast");
    const chb = await send(PAID, clear.id, cs, { answers: ["Both at once"], model: "fast" });
    ok(chb.end?.type === "done" && chb.end.version?.n === 2 && chb.end.message.credits === 1.7, "Build it: version 2, 1.7 credits (no question or size check paid twice)");
    ok(/- answered sized\n/.test(fake(clear.id)), "a change answered on the same AI skips its size check (it ran with the question)");
    const big = await send(PAID, clear.id, cs, { text: "Add 10 levels and flying traps TOOBIG VAGUE ASKUSD:0.002 CHECKUSD:0.001", model: "fast", ask: true });
    ok(big.end?.type === "done" && big.end.version === null && big.end.message.biggerModel === "smart" && !big.end.message.questions, "too big for Fast and vague: the size check's stop wins, no questions");
    ok(big.end?.message.credits === 0.1 && Math.abs((await row(big.messageId)).cost - 0.003) < 1e-9, "its charge has the question call that went beside it ($0.003 -> 0.1)");
    ok((await lastUsage(PAID))[0]?.what === "Change on Fast, stopped: too big for Fast", "credit history: the size check's stop as before");
  } finally {
    cs?.close();
  }

  console.log("  a reply typed instead, an unanswered question, the price agreed");
  const t = await start(PAID, { prompt: "a game VAGUE", model: "fast", ask: true });
  try {
    ok(t.end?.message.questions?.items.length === 2, "another vague idea: two questions");
    const tr = await send(PAID, t.id, t.s, { text: "a dragon who collects gold", model: "fast", ask: true });
    const tf = fake(t.id);
    ok(tr.end?.type === "done" && tr.end.version?.n === 1 && !tr.end.message.questions, "a message typed in the box answers them: built, never asked again (its tick was on)");
    ok(tf.includes("[You asked the player before this build]\n- Who do you play as? (A robot / A cat / A dragon)") && tf.includes("[The player's reply, in their own words]\na dragon who collects gold") && tf.includes("- answered"), "the build got the questions and the reply in the player's words");
    ok(tr.sent.body?.messages?.at(-2)?.text === "a dragon who collects gold", "the player's message is what they typed");
  } finally {
    t.s?.close();
  }
  const both = await start(PAID, { prompt: "one more game VAGUE", model: "fast", ask: true });
  try {
    ok(both.end?.message.questions?.lang === "en", "the questions carry their language's code (the page's lang)");
    const bt = await send(PAID, both.id, both.s, { text: "and make it at night", answers: ["A cat", null], model: "fast" });
    const bf = fake(both.id);
    ok(bt.sent.body?.messages?.at(-2)?.text === "You play: A cat\nGoal: You decide\nand make it at night", `taps sent with words typed in the box: both in the player's message ("${bt.sent.body?.messages?.at(-2)?.text}")`);
    ok(bf.includes("- Who do you play as? -> A cat") && bf.includes("[The player also wrote, in their own words]\nand make it at night"), "… and both reach the build: no tap is lost");
  } finally {
    both.s?.close();
  }
  const un = await start(PAID, { prompt: "something VAGUE", model: "fast", ask: true });
  try {
    const before = (await api(PAID, "GET", "/me")).body.credits.available;
    await new Promise((res) => setTimeout(res, 1500));
    const left = (await api(PAID, "GET", `/projects/${un.id}`)).body;
    ok(left.status === "idle" && left.messages.at(-1)?.questions && (await api(PAID, "GET", "/me")).body.credits.available === before, "unanswered: the game waits idle, nothing more is charged");
    ok((await db.query(`SELECT count(*)::int AS n FROM "QueuedRun" WHERE "projectId" = $1`, [un.id])).rows[0].n === 0, "… and nothing waits in line for it");
    ok((await api(PAID, "DELETE", `/projects/${un.id}`)).status === 200, "a game with open questions can be deleted");
    const kept = (await lastUsage(PAID, 5)).find((e) => e.gameDeleted && e.amount === -0.1);
    ok(!!kept, "its 0.1 stays in the credit history (game deleted)");
  } finally {
    un.s?.close();
  }
  const pb = await start(PAID, { prompt: "a world VAGUE", model: "best", effort: "high", confirm: true, ask: true });
  try {
    ok(pb.end?.message.questions && pb.end.message.model === "best" && pb.end.message.effort === "high", "Best, high effort, its price confirmed: asks first");
    const pa = await send(PAID, pb.id, pb.s, { answers: [null, null], model: "best", effort: "high" });
    ok(pa.sent.status === 201 && pa.end?.type === "done", `Build it on the same AI and effort: no second price question (${pa.sent.status} ${pa.sent.body?.error ?? ""})`);
    const need = await api(PAID, "POST", "/projects", { prompt: "another world", model: "best", effort: "high" });
    ok(need.status === 409 && need.body?.error === "needs_confirm", "… while a new send at that price still asks first (needs_confirm)");
  } finally {
    pb.s?.close();
  }

  console.log("  a build in line keeps what it is (an API of our own with one builder)");
  await api(LINE, "GET", "/me");
  ok(admin("plan", emailOf(LINE), "medium").status === 0 && admin("grant", emailOf(LINE), "40").status === 0, "a second maker on Medium");
  const lineApi = await spawnApi({ MAX_RUNS: "1" });
  try {
    const hold = await api(PAID, "POST", "/projects", { prompt: "HOLD the builder", model: "fast" }, lineApi.url);
    if (hold.body?.id) projects.push(hold.body.id);
    const w = await api(LINE, "POST", "/projects", { prompt: "a thing VAGUE", model: "fast", ask: true }, lineApi.url);
    if (w.body?.id) projects.push(w.body.id);
    ok(w.status === 201 && w.body.status === "queued", "a vague idea with Ask me first waits in line like any build");
    ok((await db.query(`SELECT ask FROM "QueuedRun" WHERE "projectId" = $1`, [w.body?.id])).rows[0]?.ask === true, "its line row keeps Ask me first");
    const ws = await openEvents(LINE, w.body.id, lineApi.url);
    try {
      const stoppedFirst = (await api(PAID, "POST", `/projects/${hold.body.id}/cancel`, undefined, lineApi.url)).body.messages.at(-1);
      ok(stoppedFirst.stopped === true && stoppedFirst.text === "Stopped. Nothing was charged.", `a stopped first build: stopped, and no word of an unchanged game (${JSON.stringify([stoppedFirst.stopped, stoppedFirst.text])})`);
      const asked = await ws.until(finished);
      ok(asked.message.questions?.items.length === 2, "at its turn it asked");
      const hold2 = await api(PAID, "POST", "/projects", { prompt: "HOLD again", model: "fast" }, lineApi.url);
      if (hold2.body?.id) projects.push(hold2.body.id);
      const wa = await api(LINE, "POST", `/projects/${w.body.id}/messages`, { answers: ["A robot", "Collect the stars"], model: "fast" }, lineApi.url);
      ok(wa.status === 201 && wa.body?.status === "queued", "Build it while the builder is busy: the answer waits in line");
      const qr = (await db.query(`SELECT ask, answered, sized, label FROM "QueuedRun" WHERE "projectId" = $1`, [w.body.id])).rows[0];
      ok(qr?.answered === true && qr.ask === false && qr.sized === false && qr.label === "a thing VAGUE · You play: A robot · Goal: Collect the stars", "its line row keeps answered and the label in the player's words");
      await api(PAID, "POST", `/projects/${hold2.body.id}/cancel`, undefined, lineApi.url);
      const built = await ws.until((e) => finished(e) && e.message?.id === wa.body.messages.at(-1).id);
      ok(built.type === "done" && built.version?.n === 1 && fake(w.body.id).includes("- answered"), "at its turn it built with the answers");
      ok((await api(LINE, "GET", `/projects/${w.body.id}`, undefined, lineApi.url)).body.versions[0]?.label === "a thing VAGUE · You play: A robot · Goal: Collect the stars", "… and its version's label");
    } finally {
      ws.close();
    }
  } finally {
    lineApi.kill();
  }
}

async function main() {
  console.log(`e2e against ${API}`);
  // Never against a real server: a run would burn the agent, and cleanup deletes users under it.
  const health = await (await fetchAgain(`${API}/health`)).json().catch(() => null);
  if (health?.agent !== "fake") throw new Error("the e2e needs a server started with DEV_AUTH=1 AGENT_FAKE=1 (GET /health says agent: fake)");

  console.log("credit math");
  ok(creditsForUsd(0.1) === 1.7, "$0.10 -> 1.7 credits");
  ok(creditsForUsd(0) === 0.1, "minimum 0.1");
  ok(creditsForUsd(0.06) === 1 && creditsForUsd(0.0601) === 1.1, "rounds up to 0.1");
  ok(
    !estimate("new", "fast", "free").needsConfirm && estimate("new", "fast", "free", "high").needsConfirm && estimate("new", "smart", "free").needsConfirm && !estimate("new", "smart", "medium").needsConfirm && estimate("new", "best", "medium").needsConfirm,
    "ask-first limits 8 / 25: a Fast new game (up to 8) goes straight through on Free, at high effort (up to 10) it asks; a Smart one (up to 22) asks on Free, not on a paid plan; a Best one (up to 60) asks there too",
  );

  console.log("auth and /me");
  ok((await api(null, "GET", "/me")).status === 401, "no token: 401");
  ok((await api("not-a-jwt", "GET", "/me")).body?.error === "unauthorized", "bad token: unauthorized");
  // Forged sign-ins: a well-formed ES256 token from a key that isn't Supabase's, alg "none", and
  // HS256 with a made-up secret. Each is refused everywhere, and none makes a user.
  const { SignJWT, generateKeyPair } = await import("jose");
  const issuer = `${process.env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1`;
  const forgedSub = randomUUID();
  const claims = { sub: forgedSub, email: `forged-${stamp}@test.local`, role: "authenticated", user_metadata: { name: "Forged" } };
  const { privateKey } = await generateKeyPair("ES256");
  const es256 = await new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: "not-supabase" }).setIssuer(issuer).setAudience("authenticated").setIssuedAt().setExpirationTime("1h").sign(privateKey);
  const hs256 = await new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuer(issuer).setAudience("authenticated").setIssuedAt().setExpirationTime("1h").sign(randomBytes(32));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const none = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...claims, iss: issuer, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  for (const [name, token] of [["ES256 from another key", es256], ["alg none", none], ["HS256 with a made-up secret", hs256]]) {
    const me = await api(token, "GET", "/me");
    ok(me.status === 401 && me.body?.error === "unauthorized", `${name}: GET /me 401 unauthorized`);
  }
  const me = await api(A, "GET", "/me");
  ok(me.status === 200 && me.body.plan === "free" && me.body.models.join() === "fast", "new user: Free, fast only");
  ok(me.body.credits.available === 20 && me.body.credits.todayLeft === 10 && me.body.credits.todayLimit === 10, "20 credits, 10 today: its first day");
  await signedUpYesterday(emailOf(A));
  const dayTwo = (await api(A, "GET", "/me")).body.credits;
  ok(dayTwo.available === 20 && dayTwo.todayLeft === 5 && dayTwo.todayLimit === 5, "the day after: 5 today");
  ok(me.body.credits.expiring?.amount === 20 && daysUntil(me.body.credits.expiring.at) >= 27 && daysUntil(me.body.credits.expiring.at) <= 32, "the 20 free credits end in a month (credits.expiring)");
  const est = await api(A, "GET", "/estimate?kind=new&model=fast");
  ok(est.body.typical === 4.8 && est.body.low === 3 && est.body.high === 8 && est.body.needsConfirm === false, "estimate fast new: 4.8 (3-8), no ask on Free");
  ok((await api(A, "GET", "/estimate?kind=x&model=fast")).body?.error === "bad_request", "bad estimate: bad_request");
  const high = (await api(A, "GET", "/estimate?kind=new&model=fast&effort=high")).body;
  ok(high.typical === 6.2 && high.low === 3.9 && high.high === 10.4 && high.needsConfirm && high.effort === "high", "estimate fast new, high effort: x1.3 (a new game's factor), past Free's ask-first 8: asks");
  const lowE = (await api(A, "GET", "/estimate?kind=edit&model=fast&effort=low")).body;
  ok(lowE.typical === 0.3 && lowE.low === 0.2 && lowE.high === 0.6 && lowE.effort === "low", "estimate fast edit, low effort: x0.8");
  const highE = (await api(A, "GET", "/estimate?kind=edit&model=fast&effort=high")).body;
  ok(highE.typical === 0.9 && highE.low === 0.4 && highE.high === 1.5 && highE.effort === "high", "estimate fast edit, high effort: x2.15 (a change's factor)");
  ok((await api(A, "GET", "/estimate?kind=new&model=fast&effort=max")).body?.error === "bad_request", "bad effort: bad_request");

  console.log("create a game");
  const smart = await api(A, "POST", "/projects", { prompt: "A cat that jumps", model: "smart" });
  ok(smart.status === 403 && smart.body.error === "model_not_in_plan", "Free + smart: 403 model_not_in_plan");
  ok((await api(A, "POST", "/projects", { model: "fast" })).body?.error === "bad_request", "no prompt: bad_request");
  const created = await api(A, "POST", "/projects", { prompt: "A cat that jumps over boxes", model: "fast" });
  const p = created.body;
  projects.push(p.id);
  ok(created.status === 201 && p.status === "running" && /^[a-z0-9]{10}$/.test(p.id), "201, running, 10-char id");
  ok(p.messages.length === 2 && p.messages[0].role === "user" && p.messages[1].status === "running", "prompt + running agent message");
  ok(p.versions.length === 0 && p.buildId === null && p.currentVersion === null, "no version yet");

  const s1 = await openEvents(A, p.id);
  ok(s1.status === 200 && /text\/event-stream/.test(s1.contentType), "events: 200 text/event-stream");
  const done1 = await s1.until(finished);
  ok(s1.events[0].type === "snapshot" && s1.events[0].project.id === p.id, "snapshot first");
  ok(s1.events.some((e) => e.type === "progress" && e.text), "progress events");
  ok(done1.type === "done" && done1.version?.n === 1 && done1.version.buildId === `${p.id}-v1`, "done: version 1");
  ok(done1.message.status === "done" && done1.message.credits === 1.7 && done1.message.versionN === 1, "agent message done, 1.7 credits");
  // The fake run reports $0.14 of work (costUsd, both attempts) and $0.10 in the game kept (chargeUsd).
  ok(creditsForUsd(0.14) === 2.4 && done1.message.credits === 1.7, "charged for the kept attempt ($0.10 -> 1.7), not every attempt ($0.14 -> 2.4)");
  ok(done1.credits.available === 18.3 && done1.credits.todayLeft === 3.3, "credits 18.3, 3.3 left today");
  ok(done1.project.status === "idle" && done1.project.buildId === `${p.id}-v1`, "project idle with build");
  const build1 = join(BUILDS, `${p.id}-v1`);
  const meta = existsSync(join(build1, "game.json")) ? JSON.parse(readFileSync(join(build1, "game.json"), "utf8")) : {};
  ok(existsSync(join(build1, "index.pck")) && meta.source === "user" && meta.pack === "index.pck" && meta.engine, "build folder published");
  const poster = existsSync(join(build1, "poster.png")) ? readFileSync(join(build1, "poster.png")) : Buffer.alloc(0);
  ok(poster.subarray(0, 4).toString("latin1") === "\x89PNG" && done1.project.poster === true, "poster.png published next to the build");
  ok(done1.project.shared === false, "private by default");

  console.log("edit, busy, restore");
  const edit = await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add coins", model: "fast" });
  ok(edit.status === 201 && edit.body.status === "running" && edit.body.messages.length === 4, "edit started");
  const busy = await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add more", model: "fast" });
  ok(busy.status === 409 && busy.body.error === "busy", "second message while running: 409 busy");
  ok((await api(A, "POST", `/projects/${p.id}/restore`, { n: 1 })).status === 409, "restore while running: 409");
  // A stream opened mid-run gets the snapshot, then the "building…" line so far (the last progress).
  const editMsgId = edit.body.messages.at(-1).id;
  await s1.until((e) => e.type === "progress" && e.messageId === editMsgId);
  const mid = await openEvents(A, p.id);
  await mid.until((e) => e.type === "snapshot");
  ok(mid.events[0].project.status === "running", "snapshot mid-run says running");
  await mid.until((e) => e.type === "progress");
  const seenLines = s1.events.filter((e) => e.type === "progress" && e.messageId === editMsgId).map((e) => e.text);
  ok(mid.events[1]?.type === "progress" && seenLines.includes(mid.events[1].text), `mid-run: the progress so far comes right after the snapshot ("${mid.events[1]?.text}")`);
  ok((await api(null, "GET", `/projects/${p.id}/events`)).status === 401, "events without a token: 401 (no stream)");
  ok((await api(es256, "GET", `/projects/${p.id}/events`)).status === 401, "events with a forged token: 401 (no stream)");
  const done2 = await s1.until((e) => e.type === "done" && e.version?.n === 2);
  ok(done2.message.credits === 1.7 && done2.credits.available === 16.6, "version 2, 16.6 credits");
  await mid.until((e) => e.type === "done");
  mid.close();
  ok(gitIn(p.id, "status", "--porcelain") === "", "folder clean after the edit");
  // (The daily rule's "not enough left today" line, some left but under the low: the size check's section, 0.5 left.)

  const restore = await api(A, "POST", `/projects/${p.id}/restore`, { n: 1 });
  const v3 = restore.body.versions?.at(-1);
  ok(restore.status === 200 && restore.body.currentVersion === 3 && v3?.label === "Restored version 1", "restore 1 -> version 3");
  ok(v3?.buildId === `${p.id}-v1` && restore.body.buildId === `${p.id}-v1`, "version 3 plays v1's build");
  ok(readFileSync(join(DATA, "projects", p.id, "FAKE.md"), "utf8").trim().split("\n").length === 1, "files are v1's again");
  ok((await api(A, "POST", `/projects/${p.id}/restore`, { n: 99 })).body?.error === "not_found", "restore missing version: not_found");

  console.log("failure and cancel are free");
  const commitBefore = gitIn(p.id, "rev-parse", "HEAD");
  await api(A, "POST", `/projects/${p.id}/messages`, { text: "Please FAIL now", model: "fast" });
  const failed = await s1.until((e) => e.type === "failed");
  ok(failed.message.status === "failed" && failed.message.credits === 0, "failed run: 0 credits");
  ok(Date.parse(failed.message.finishedAt) > Date.parse(failed.message.startedAt), "failed run: its start and end (the answer's build time)");
  ok(failed.credits.available === 16.6 && failed.project.buildId === `${p.id}-v1`, "balance and version unchanged");
  // The fake failure committed a half-done change and left junk.txt: both gone.
  ok(gitIn(p.id, "rev-parse", "HEAD") === commitBefore && gitIn(p.id, "status", "--porcelain") === "" && !existsSync(join(DATA, "projects", p.id, "junk.txt")), "folder back at version 3: the failed run's commit and its junk file gone");

  await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add stars", model: "fast" });
  const cancelled = await api(A, "POST", `/projects/${p.id}/cancel`);
  ok(cancelled.status === 200 && cancelled.body.status === "idle" && cancelled.body.currentVersion === 3, "cancel: idle, still version 3");
  ok(cancelled.body.messages.at(-1).status === "failed" && cancelled.body.messages.at(-1).credits === 0, "cancelled message: failed, 0 credits");
  ok(cancelled.body.messages.at(-1).stopped === true && failed.message.stopped === undefined && /Your game is unchanged/.test(cancelled.body.messages.at(-1).text), "it says that it was stopped; a failed one doesn't");
  ok(Date.parse(cancelled.body.messages.at(-1).finishedAt) >= Date.parse(cancelled.body.messages.at(-1).startedAt), "a stopped run: its start and end too");
  ok(gitIn(p.id, "rev-parse", "HEAD") === commitBefore && gitIn(p.id, "status", "--porcelain") === "", "folder clean after cancel");

  // A Stop that lands after the agent finished, while the build is being published ("SLOW" makes
  // the fake run's publish take 3 s): still no version, no charge, no build on the games origin.
  await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add rain SLOW", model: "fast" });
  await new Promise((r) => setTimeout(r, 6500)); // the fake agent exits at ~5.3 s; publishing then waits 3 s
  const late = await api(A, "POST", `/projects/${p.id}/cancel`);
  ok(late.status === 200 && late.body.status === "idle" && late.body.currentVersion === 3 && late.body.versions.length === 3, "stop after the agent finished: still version 3, no version 4");
  ok(late.body.messages.at(-1).status === "failed" && late.body.messages.at(-1).credits === 0 && /Stopped/.test(late.body.messages.at(-1).text), "late stop: message says stopped, 0 credits");
  ok((await api(A, "GET", "/me")).body.credits.available === 16.6 && !existsSync(join(BUILDS, `${p.id}-v4`)), "late stop: balance unchanged, the published build taken back");
  ok(gitIn(p.id, "rev-parse", "HEAD") === commitBefore && gitIn(p.id, "status", "--porcelain") === "", "folder clean after the late stop");

  console.log("Free daily limit");
  await api(A, "POST", `/projects/${p.id}/messages`, { text: "Make it night", model: "fast" });
  const done4 = await s1.until((e) => e.type === "done" && e.version?.n === 4);
  ok(done4.credits.available === 14.9 && done4.credits.todayLeft === 0, "after 5.1 credits today: 0 left");
  const daily = await api(A, "POST", `/projects/${p.id}/messages`, { text: "One more", model: "fast" });
  ok(daily.status === 402 && daily.body.error === "daily_limit" && /used today's 5/.test(daily.body.message), "402 daily_limit");
  s1.close();
  const meA = await api(A, "GET", "/me");
  ok(meA.body.credits.available === 14.9, "ledger: 20 - 3 x 1.7 = 14.9");
  const list = await api(A, "GET", "/projects");
  ok(list.body.length === 1 && list.body[0].id === p.id && list.body[0].buildId === `${p.id}-v4`, "project list");
  const full = await api(A, "GET", `/projects/${p.id}`);
  ok(full.body.versions.map((v) => v.n).join() === "1,2,3,4" && full.body.messages.length === 12, "4 versions, 12 messages");
  // admin stats' Free part (beta 2, 2026-11-19, to size the Free plan): A's day, counted as the daily limit counted it.
  const stats = admin("stats");
  const freePart = stats.stdout.slice(stats.stdout.indexOf("== The Free plan"));
  const aStats = freePart.slice(freePart.indexOf(emailOf(A))).split("\n").slice(0, 4).join("\n");
  const statsOk =
    stats.status === 0 &&
    /^\S+ {2}Free, signed up /.test(aStats) &&
    /Free runs 6: new game 1, change 2, failed 1, stopped 2; AI \$/.test(aStats) &&
    /credits on Free 5\.1 on 1 day\(s\), a day's most 5\.1; days out of the day's credits 1, days too short for a new game 1/.test(aStats) &&
    /first 30 days: 5\.1 of the first 20 \(day \d+ now\); now 14\.9 of this month's 20 left, 20 more on \d{4}-\d\d-\d\d/.test(aStats);
  if (!statsOk) console.log(stats.status, stats.stderr.slice(-400), aStats);
  ok(statsOk, "admin stats, the Free part: A's 6 runs, 5.1 credits in a day of 5 (out for the day), 14.9 of the month's 20 left");

  console.log("another user");
  ok((await api(B, "GET", `/projects/${p.id}`)).status === 404, "can't read A's project (404)");
  ok((await api(B, "POST", `/projects/${p.id}/messages`, { text: "hi", model: "fast" })).status === 404, "can't send to it (404)");
  ok((await openEvents(B, p.id)).status === 404, "can't stream it (404)");
  ok((await api(B, "GET", "/projects")).body.length === 0, "B sees no projects");

  console.log("no credits, paid plan, holds, capacity");
  await api(B, "GET", "/me");
  ok(admin("grant", emailOf(B), "-20", "e2e").status === 0, "admin grant -20");
  const broke = await api(B, "POST", "/projects", { prompt: "A frog game", model: "fast" });
  ok(broke.status === 402 && broke.body.error === "no_credits", "402 no_credits");
  ok(admin("plan", emailOf(B), "high").status === 0 && admin("grant", emailOf(B), "23").status === 0, "admin plan high + 23 credits");
  const meB = await api(B, "GET", "/me");
  ok(meB.body.plan === "high" && meB.body.models.length === 3 && meB.body.credits.todayLeft === null && meB.body.credits.available === 23, "paid: 3 models, no daily limit");
  ok(admin("list").stdout.includes(emailOf(B)), "admin list shows the user");
  // Holds: a run going holds its estimate's high (a Smart new game: 22 of the 23), so a second
  // message can't spend the same credits (1.0 left, under a Fast new game's low of 3); the charge (1.7)
  // replaces the hold when it finishes.
  const first = await api(B, "POST", "/projects", { prompt: "Game number 0", model: "smart" });
  ok(first.status === 201, "Smart new game with 23 credits: starts (its low is 10; holds 22)");
  projects.push(first.body.id);
  const held = await api(B, "POST", "/projects", { prompt: "Another while it builds", model: "fast" });
  ok(held.status === 402 && held.body.error === "no_credits" && /build that's going/.test(held.body.message), "a second game while the first holds the credits: 402 no_credits, says why");
  const sFirst = await openEvents(B, first.body.id);
  await sFirst.until(finished);
  sFirst.close();
  ok((await api(B, "GET", "/me")).body.credits.available === 21.3, "charged 1.7, not the 22 held: 21.3 left");
  // The race: two messages at the same moment on credits that cover one (5.0 for a Fast new game,
  // low 3, hold 8): exactly one starts, the other is refused in the same tick.
  ok(admin("grant", emailOf(B), "-16.3").status === 0, "admin grant -16.3 (5.0 left)");
  const race = await Promise.all([0, 1].map((i) => api(B, "POST", "/projects", { prompt: `Race ${i}`, model: "fast" })));
  const raceWon = race.filter((r) => r.status === 201);
  ok(raceWon.length === 1 && race.some((r) => r.status === 402 && r.body.error === "no_credits"), "two parallel messages on credits for one: one starts, one 402");
  for (const r of raceWon) {
    projects.push(r.body.id);
    const s = await openEvents(B, r.body.id);
    await s.until(finished);
    s.close();
  }
  ok((await api(B, "GET", "/me")).body.credits.available === 3.3, "the one that started was charged: 3.3 left");
  ok(admin("grant", emailOf(B), "27").status === 0, "admin grant 27 (30.3)");
  // Runs at once: High builds two at a time, Free and Medium one; MAX_RUNS (3 on this PC) over everyone.
  const runs = [first.body.id];
  for (let i = 1; i < 3; i++) {
    const r = await api(B, "POST", "/projects", { prompt: `Game number ${i}`, model: "fast" });
    if (r.body?.id) {
      projects.push(r.body.id);
      runs.push(r.body.id);
    }
  }
  ok(runs.length === 3, "High: two builds at once");
  const third = await api(B, "POST", "/projects", { prompt: "Game number 3", model: "fast" });
  ok(third.status === 409 && third.body.error === "busy" && /2 games at a time/.test(third.body.message), "a third at once on High: 409 busy (the plan's two)");
  ok((await api(D, "GET", "/me")).body.credits.available === 20, "D signs up (Free)");
  const dRun = await api(D, "POST", "/projects", { prompt: "D's game", model: "fast" });
  ok(dRun.status === 201, "D's build starts: 3 running in all");
  if (dRun.body?.id) projects.push(dRun.body.id);
  const dSecond = await api(D, "POST", "/projects", { prompt: "D's second game", model: "fast" });
  ok(dSecond.status === 409 && dSecond.body.error === "busy" && /one game at a time/.test(dSecond.body.message), "D's second at once: 409 busy (Free: one at a time)");
  // MAX_RUNS used: no more 409 busy (2026-10-26). E's build waits in line and starts by itself once a builder is free.
  const eBefore = (await api(E, "GET", "/me")).body.credits.available;
  const eRun = await api(E, "POST", "/projects", { prompt: "E's game", model: "fast" });
  ok(eRun.status === 201 && eRun.body.status === "queued" && eRun.body.queue?.ahead === 0 && eRun.body.queue.lane === "free", "E, with 3 running in all (MAX_RUNS): 201, waits in line, next (was 409 busy)");
  if (eRun.body?.id) projects.push(eRun.body.id);
  // All the streams open before waiting: the three fake runs end within the same second, so a stream opened after the
  // first one ended would only get the snapshot, never its run's end.
  const streams = [];
  for (const [token, id] of [[B, runs[1]], [B, runs[2]], [D, dRun.body?.id]]) if (id) streams.push(await openEvents(token, id));
  const sE = eRun.body?.id ? await openEvents(E, eRun.body.id) : null;
  for (const s of streams) {
    await s.until(finished);
    s.close();
  }
  ok((await api(B, "GET", "/me")).body.credits.available === 26.9, "B's 3 runs charged: 30.3 - 5.1 = 26.9");
  if (sE) {
    await sE.until((e) => e.type === "started");
    const eDone = await sE.until(finished);
    sE.close();
    ok(eDone.type === "done" && eDone.message.credits === 1.7 && eDone.credits.available === eBefore - 1.7, "E's build started by itself once a builder was free, and was charged once it had run (1.7)");
  }
  // Ask first, then confirm: a Best new game at high effort (up to 75 credits) needs confirm: true
  // exactly; the string "true" doesn't count. It needs at least its low (31.3) to ask at all.
  ok(admin("grant", emailOf(B), "10").status === 0, "admin grant 10 (36.9)");
  const bestHigh = { prompt: "An epic game", model: "best", effort: "high" };
  ok((await api(B, "POST", "/projects", bestHigh)).body?.error === "needs_confirm", "Best new game at high effort: 409 needs_confirm");
  ok((await api(B, "POST", "/projects", { ...bestHigh, confirm: "true" })).body?.error === "needs_confirm", 'confirm: "true" (a string) still asks');
  const confirmed = await api(B, "POST", "/projects", { ...bestHigh, confirm: true });
  ok(confirmed.status === 201 && confirmed.body.messages[1].effort === "high" && confirmed.body.messages[1].model === "best", "confirm: true starts it, at high effort on Best");
  if (confirmed.body?.id) {
    projects.push(confirmed.body.id);
    const s = await openEvents(B, confirmed.body.id);
    await s.until(finished);
    s.close();
  }
  ok((await api(B, "GET", "/me")).body.credits.available === 35.2, "the confirmed build charged 1.7 (the hold of 75 released): 35.2");

  console.log("rename");
  const listBefore = (await api(A, "GET", "/projects")).body;
  const renamed = await api(A, "PATCH", `/projects/${p.id}`, { name: "  My   Cat\nGame " });
  ok(renamed.status === 200 && renamed.body.name === "My Cat Game", "rename: spaces and line breaks tidied");
  ok((await api(A, "GET", "/projects")).body[0].updatedAt === listBefore[0].updatedAt, "a rename doesn't move the game up the list");
  ok((await api(A, "PATCH", `/projects/${p.id}`, { name: "   " })).body?.error === "bad_request", "empty name: bad_request");
  ok((await api(A, "PATCH", `/projects/${p.id}`, { name: "x".repeat(61) })).body?.error === "bad_request", "61 letters: bad_request");
  ok((await api(A, "PATCH", `/projects/${p.id}`, { name: "🐱".repeat(60) })).status === 200, "60 emoji are 60 letters: ok");
  await api(A, "PATCH", `/projects/${p.id}`, { name: "My Cat Game" });
  ok((await api(A, "PATCH", `/projects/${p.id}`, {})).body?.error === "bad_request", "nothing to change: bad_request");
  ok((await api(B, "PATCH", `/projects/${p.id}`, { name: "Mine now" })).status === 404, "another user can't rename it (404)");
  ok((await api(A, "GET", `/projects/${p.id}`)).body.name === "My Cat Game", "name unchanged by the other user");

  // The game agent names games in project.godot; a player's rename wins over it, an unrenamed game takes it.
  const setAgentName = (id) => {
    const file = join(DATA, "projects", id, "project.godot");
    const text = readFileSync(file, "utf8").replace(/^config\/name=.*$/m, 'config/name="Agent Picked"');
    writeFileSync(file, text.includes('config/name="Agent Picked"') ? text : text.replace(/^\[application\]\s*$/m, '[application]\n\nconfig/name="Agent Picked"'));
  };
  const [keepId, takeId] = runs.slice(1);
  await api(B, "PATCH", `/projects/${keepId}`, { name: "Frog Boss" });
  for (const id of [keepId, takeId]) {
    setAgentName(id);
    const s = await openEvents(B, id);
    await s.until((e) => e.type === "snapshot");
    await api(B, "POST", `/projects/${id}/messages`, { text: "Add a lily pad", model: "fast" });
    await s.until((e) => e.type === "done");
    s.close();
  }
  ok((await api(B, "GET", `/projects/${keepId}`)).body.name === "Frog Boss", "renamed game keeps its name after a build");
  ok((await api(B, "GET", `/projects/${takeId}`)).body.name === "Agent Picked", "an unrenamed game takes the game agent's name");

  console.log("share page: edges");
  // A game with no build can't be shared; a shared game keeps serving its last build while a new one
  // is made, and a build whose picture isn't a PNG publishes without a poster (NOPOSTER).
  const noBuild = (await api(B, "POST", "/projects", { prompt: "A game that will FAIL", model: "fast" })).body;
  projects.push(noBuild.id);
  {
    const s = await openEvents(B, noBuild.id);
    await s.until(finished);
    s.close();
  }
  const shareNoBuild = await api(B, "PATCH", `/projects/${noBuild.id}`, { shared: true });
  ok(shareNoBuild.status === 400 && shareNoBuild.body.error === "bad_request" && (await api(B, "GET", `/projects/${noBuild.id}`)).body.shared === false, "no build yet: can't share (400), stays private");
  const takeBefore = (await api(B, "GET", `/projects/${takeId}`)).body.buildId;
  ok((await api(B, "PATCH", `/projects/${takeId}`, { shared: true })).body.shared === true, "share the built game");
  const sTake = await openEvents(B, takeId);
  await sTake.until((e) => e.type === "snapshot");
  await api(B, "POST", `/projects/${takeId}/messages`, { text: "Add fog NOPOSTER", model: "fast" });
  const duringRebuild = await api(null, "GET", `/public/games/${takeId}`);
  ok(duringRebuild.status === 200 && duringRebuild.body.buildId === takeBefore, "while a new version is being made, the public page serves the last build");
  const noPoster = await sTake.until((e) => e.type === "done");
  sTake.close();
  ok(noPoster.project.poster === false && !existsSync(join(BUILDS, noPoster.version.buildId, "poster.png")), "NOPOSTER: the build publishes without a poster");
  const pubTake = await api(null, "GET", `/public/games/${takeId}`);
  ok(pubTake.body.buildId === noPoster.version.buildId && pubTake.body.poster === false, "the public page now has the new build, poster false");
  ok((await api(B, "PATCH", `/projects/${takeId}`, { shared: false })).body.shared === false, "unshare it again");

  console.log("share page");
  ok((await api(null, "GET", `/public/games/${p.id}`)).status === 404, "private game: public page 404");
  ok((await api(B, "PATCH", `/projects/${p.id}`, { shared: true })).status === 404, "another user can't share it (404)");
  ok((await api(A, "PATCH", `/projects/${p.id}`, { shared: "yes" })).body?.error === "bad_request", "shared must be true or false");
  const shared = await api(A, "PATCH", `/projects/${p.id}`, { shared: true });
  ok(shared.status === 200 && shared.body.shared === true, "share: shared true");
  const pub = await api(null, "GET", `/public/games/${p.id}`);
  ok(pub.status === 200 && pub.body.name === "My Cat Game" && pub.body.buildId === `${p.id}-v4` && pub.body.poster === true, "public page: name, build, poster, no sign-in");
  ok(Object.keys(pub.body).sort().join() === "buildId,builtAt,genre,icon,id,listed,listedAt,name,orientation,pitch,platform,plays,poster,shot,updatedAt", "public page shows nothing else (no prompts, no owner)");
  ok(pub.body.listed === false, "shared by link only: not listed (the share page stays out of search)");
  ok((await api(B, "GET", `/projects/${p.id}`)).status === 404, "sharing doesn't open the project itself to others");
  ok((await api(null, "GET", "/public/games/../me")).status === 404 && (await api(null, "GET", "/public/games/NOPE!")).status === 404, "odd ids: 404");
  const sharedAt = async () => (await dbMain.query(`SELECT "sharedAt" FROM "Project" WHERE id = $1`, [p.id])).rows[0]?.sharedAt ?? null;
  ok((await sharedAt()) instanceof Date, "database: sharedAt set when shared");
  ok((await api(A, "PATCH", `/projects/${p.id}`, { shared: false })).body.shared === false, "unshare");
  ok((await sharedAt()) === null, "database: sharedAt cleared when unshared");
  ok((await api(null, "GET", `/public/games/${p.id}`)).status === 404, "after unsharing: public page 404 at once");

  console.log("no project download for users; the support path (admin game zip)");
  const goneDl = await raw(A, `/projects/${p.id}/download`);
  const goneBody = JSON.parse(goneDl.buf.toString("utf8") || "{}");
  ok(goneDl.status === 410 && goneBody.error === "gone" && /APK and AAB/.test(goneBody.message ?? ""), `the owner: 410 gone, pointing at the Android files (${goneDl.status} ${goneBody.error})`);
  ok((await raw(B, `/projects/${p.id}/download`)).status === 404, "another user: 404, as before");
  const zipOut = join(DATA, `e2e-zip-${stamp}.zip`);
  const zipRun = admin("game", "zip", p.id, zipOut);
  ok(zipRun.status === 0 && existsSync(zipOut), `admin game zip writes the file (exit ${zipRun.status}${zipRun.status ? `: ${zipRun.stderr.slice(-200)}` : ""})`);
  let files = new Map();
  try {
    files = unzip(existsSync(zipOut) ? readFileSync(zipOut) : Buffer.alloc(0));
  } catch (e) {
    ok(false, `zip reads: ${e.message}`);
  }
  rmSync(zipOut, { force: true });
  const names = [...files.keys()];
  ok(names.includes("my-cat-game/project.godot") && names.includes("my-cat-game/main.tscn"), "has project.godot and the scenes");
  ok(!names.some((n) => /\/(\.git|\.godot|export)\//.test(n) || n.endsWith(".agent-log.jsonl")), "no .git, .godot, export or agent log");
  const readmeText = files.get("my-cat-game/README.txt")?.toString("utf8") ?? "";
  ok(readmeText.startsWith("My Cat Game") && readmeText.includes("Godot 4.7") && readmeText.includes("project.godot"), "README.txt: how to open it in Godot 4.7");
  ok(files.get("my-cat-game/FAKE.md")?.toString("utf8").trim().split("\n").length === 2, "files are the current version's (v4 = v1 + 1 change)");

  console.log("credit history");
  const page1 = await api(A, "GET", "/me/usage?limit=2");
  const page2 = await api(A, "GET", `/me/usage?limit=2&cursor=${page1.body.next}`);
  const all = [...page1.body.entries, ...(page2.body.entries ?? [])];
  ok(page1.status === 200 && page1.body.entries.length === 2 && page1.body.next, "page 1: 2 entries and a cursor");
  ok(page2.body.entries.length === 2 && page2.body.next === null, "page 2: the other 2, last page");
  ok(new Set(all.map((e) => e.id)).size === 4, "no entry twice across pages");
  ok(all.map((e) => e.what).join("|") === "Change on Fast|Change on Fast|New game on Fast|Free plan credits", "what: change, change, new game, Free plan");
  ok(all.map((e) => e.prompt).join("|") === "Make it night|Add coins|A cat that jumps over boxes|", "the prompt of each charge");
  ok(all.slice(0, 3).every((e) => e.game?.name === "My Cat Game" && e.amount === -1.7 && e.kind === "charge"), "charges: -1.7 on My Cat Game");
  ok(all[3].amount === 20 && all[3].kind === "grant" && all[3].game === null, "the signup grant: +20");
  ok(Math.round(all.reduce((s, e) => s + e.amount, 0) * 10) / 10 === 14.9, "entries add up to the balance");
  ok((await api(A, "GET", "/me/usage?limit=0")).body?.error === "bad_request", "limit 0: bad_request");
  ok((await api(B, "GET", "/me/usage?limit=100")).body.entries.every((e) => e.game?.id !== p.id), "B's history has none of A's game");

  console.log("download my data");
  const exp = await raw(A, "/me/export");
  const data = exp.status === 200 ? JSON.parse(exp.buf.toString("utf8")) : {};
  ok(exp.status === 200 && /attachment; filename="typeplay-data-\d{4}-\d\d-\d\d\.json"/.test(exp.disposition), "export: a JSON file to save");
  ok(data.account?.email === emailOf(A) && data.account?.plan === "free" && data.account?.createdAt, "export: the account");
  ok(data.games?.length === 1 && data.games[0].messages.length === 12 && data.games[0].versions.length === 4, "export: the game with its 12 messages and 4 versions");
  ok(data.credits?.available === 14.9 && data.credits.entries.length === 4 && data.notes?.length >= 3, "export: credits, history and notes");
  ok(Array.isArray(data.payments) && data.payments.length === 0 && data.billing === null && data.notes.some((n) => /payments/.test(n)), "export: the payments list (none on Free) and the subscription (none), with a note on where invoices are");

  console.log("delete a game");
  const [gone] = runs;
  const goneBuilds = () => (existsSync(BUILDS) ? readdirSync(BUILDS).filter((b) => b.startsWith(`${gone}-v`)) : []);
  ok(goneBuilds().length === 1 && existsSync(join(DATA, "projects", gone)), "before: one build, the folder");
  ok((await api(A, "DELETE", `/projects/${gone}`)).status === 404 && (await api(B, "GET", `/projects/${gone}`)).status === 200, "another user can't delete it (404), it stays");
  const balanceB = (await api(B, "GET", "/me")).body.credits.available;
  const del = await api(B, "DELETE", `/projects/${gone}`);
  ok(del.status === 200 && del.body.ok === true, "delete: ok");
  ok((await api(B, "GET", `/projects/${gone}`)).status === 404 && !(await api(B, "GET", "/projects")).body.some((g) => g.id === gone), "gone from the API and the list");
  ok(!existsSync(join(DATA, "projects", gone)) && goneBuilds().length === 0, "its folder and builds are gone");
  // A new checkout has no data/logs until a real run writes one (the fake runs write none).
  ok(!(existsSync(join(DATA, "logs")) && readdirSync(join(DATA, "logs")).some((f) => f.startsWith(`${gone}-`))), "its run logs are gone");
  ok((await api(B, "GET", "/me")).body.credits.available === balanceB, "the balance stays (the ledger keeps the charge)");
  const deletedEntry = (await api(B, "GET", "/me/usage?limit=100")).body.entries.find((e) => e.prompt === "Game number 0" || (e.gameDeleted && e.kind === "charge"));
  ok(deletedEntry?.gameDeleted === true && deletedEntry.game === null, "history: the charge says the game was deleted");
  ok((await api(B, "DELETE", `/projects/${gone}`)).status === 404, "deleting twice: 404");

  const building = await api(B, "POST", "/projects", { prompt: "A game to throw away", model: "fast" });
  projects.push(building.body.id);
  const delRunning = await api(B, "DELETE", `/projects/${building.body.id}`);
  ok(delRunning.status === 200 && !existsSync(join(DATA, "projects", building.body.id)), "delete while building: stops it, then deletes");
  ok((await api(B, "GET", "/me")).body.credits.available === balanceB, "the stopped build cost nothing");

  console.log("close an account");
  ok((await api(C, "GET", "/me")).body?.credits?.available === 20, "C signs up: 20 credits");
  const cGame = (await api(C, "POST", "/projects", { prompt: "A bird that flaps", model: "fast" })).body;
  projects.push(cGame.id);
  const sc = await openEvents(C, cGame.id);
  await sc.until(finished);
  sc.close();
  const freeSpentBefore = await freeToday();
  ok(freeSpentBefore >= 0.14, `C's Free build counts towards today's Free spend ($${freeSpentBefore.toFixed(2)} today)`);
  await api(C, "PATCH", `/projects/${cGame.id}`, { shared: true });
  ok((await api(null, "GET", `/public/games/${cGame.id}`)).status === 200, "C's game is shared");
  ok((await api(C, "DELETE", "/me")).body?.error === "bad_request", "no confirm: bad_request");
  ok((await api(C, "DELETE", "/me", { confirm: "delete" })).body?.error === "bad_request", "confirm must be DELETE exactly");
  ok((await api(C, "GET", "/me")).status === 200, "still there after a wrong confirm");
  const closed = await api(C, "DELETE", "/me", { confirm: "DELETE" });
  ok(closed.status === 200 && closed.body.ok === true, "DELETE /me: ok");
  ok((await api(C, "GET", "/me")).status === 401, "the old sign-in no longer works (401), and doesn't make a new account");
  ok((await freeToday()) >= freeSpentBefore, "the game and its messages are gone, but today's Free spend did not go down (the kill switch keeps counting it)");
  ok((await api(null, "GET", `/public/games/${cGame.id}`)).status === 404, "its share page is gone");
  const cLeft = [...(existsSync(join(DATA, "projects", cGame.id)) ? [`data/projects/${cGame.id}`] : []), ...readdirSync(BUILDS).filter((b) => b.startsWith(`${cGame.id}-v`))];
  const cLog = (mainApi?.output() ?? "").split("\n").filter((l) => l.includes(cGame.id) && /remove folder|unpublish/.test(l));
  ok(!cLeft.length, `its game files and builds are gone${cLeft.length ? ` (left: ${cLeft.join(", ")}; the API said: ${cLog.join(" | ").slice(0, 300) || "nothing"})` : ""}`);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const cId = `dev-${emailOf(C).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  const counts = await db.query(
    `SELECT (SELECT count(*) FROM "User" WHERE id = $1) AS users, (SELECT count(*) FROM "Project" WHERE "ownerId" = $1) AS games,
            (SELECT count(*) FROM "CreditEntry" WHERE "userId" = $1) AS credits, (SELECT count(*) FROM "Message" WHERE "projectId" = $2) AS messages`,
    [cId, cGame.id],
  );
  const row = counts.rows[0];
  ok(row.users === "0" && row.games === "0" && row.credits === "0" && row.messages === "0", "database: no user, games, messages or credit entries left");
  const tomb = await db.query(`SELECT "emailHash" FROM "ClosedAccount" WHERE id = $1`, [cId]);
  const { emailHash } = await import("../dist/auth/tombstone.js");
  ok(tomb.rows[0]?.emailHash === emailHash(emailOf(C)) && !tomb.rows[0].emailHash.includes("test.local"), "database: the tombstone stays (old id, the email scrambled), so a restart can't bring the account back");
  // A sign-up whose email closed an account in the last 90 days gets no free credits (planted as a
  // 10-day-old tombstone: a dev sign-in keeps its id, so the real path, a fresh Supabase id, is this one).
  await db.query(`INSERT INTO "ClosedAccount" (id, "emailHash", "closedAt") VALUES ($1, $2, now() - interval '10 days')`, [`dev-e2e-${stamp}-old-id`, emailHash(emailOf(F))]);
  const meF = await api(F, "GET", "/me");
  ok(meF.status === 200 && meF.body.credits.available === 0 && /closed less than 90 days ago/.test(meF.body.notice ?? ""), "F (same email as an account closed 10 days ago): signs in, 0 credits, told why");
  ok((await api(F, "POST", "/projects", { prompt: "A free game", model: "fast" })).body?.error === "no_credits", "F can't build for free again");
  const costRow = await db.query(`SELECT max("costUsd")::text AS cost FROM "Message" WHERE "projectId" = $1 AND status = 'done'`, [p.id]);
  ok(Number(costRow.rows[0]?.cost) === 0.14, "database: the run's whole cost ($0.14, both attempts) is kept for our accounting");
  ok((await db.query(`SELECT count(*) FROM "User" WHERE id = $1`, [forgedSub])).rows[0].count === "0", "database: the forged sign-ins made no user");

  console.log("credit ledger: the Free month, expiry, debt, the kill switch, admin audit");
  const G = `dev:e2e-${stamp}-g@test.local`;
  const gId = devId(G);
  const meG = await api(G, "GET", "/me");
  ok(meG.body.credits.available === 20 && meG.body.credits.expiring?.amount === 20, "G signs up: 20 free credits, all of them ending in a month");
  ok(auditOk(emailOf(G)), "admin audit: the invariants hold after sign-up");
  const gGame = (await api(G, "POST", "/projects", { prompt: "G's game", model: "fast" })).body;
  projects.push(gGame.id);
  {
    const s = await openEvents(G, gGame.id);
    await s.until(finished);
    s.close();
  }
  ok((await api(G, "GET", "/me")).body.credits.available === 18.3, "G builds once: 18.3");
  ok((await db.query(`SELECT plan FROM "Message" WHERE "projectId" = $1 AND role = 'agent'`, [gGame.id])).rows[0]?.plan === "free", "database: the run's message carries the plan it started on (the kill switch's key)");
  const gAlloc = await db.query(`SELECT b.source, a.tenths FROM "CreditAllocation" a JOIN "CreditBucket" b ON b.id = a."bucketId" JOIN "CreditEntry" e ON e.id = a."entryId" WHERE e."userId" = $1 AND e.kind = 'charge'`, [gId]);
  ok(gAlloc.rows.length === 1 && gAlloc.rows[0].source === "free" && gAlloc.rows[0].tenths === 17, "database: the charge was taken from the free bucket (one allocation of 17 tenths)");
  ok(auditOk(emailOf(G)), "audit holds after a charge");
  // The Free month, with the rows moved back in time: the bucket is 32 days old and the cycle ended yesterday.
  await db.query(`UPDATE "CreditBucket" SET "startsAt" = now() - interval '32 days', "expiresAt" = now() - interval '1 day' WHERE "userId" = $1 AND source = 'free'`, [gId]);
  await db.query(`UPDATE "User" SET "freeCycleEndsAt" = now() - interval '1 day', "nextSettleAt" = now() - interval '1 day' WHERE id = $1`, [gId]);
  const month = await api(G, "GET", "/me");
  ok(month.body.credits.available === 20 && month.body.credits.todayLeft === 8.3, "a month on: the unused 18.3 ended and 20 new credits came; today's 1.7 still counts against the day");
  ok(month.body.credits.expiring?.amount === 20 && daysUntil(month.body.credits.expiring.at) >= 27 && daysUntil(month.body.credits.expiring.at) <= 32, "the new credits end in a month");
  const gHist = (await api(G, "GET", "/me/usage?limit=10")).body.entries;
  ok(
    gHist.map((e) => `${e.kind}:${e.what}:${e.amount}`).join("|") === "grant:Free plan credits:20|expire:Free credits ended:-18.3|charge:New game on Fast:-1.7|grant:Free plan credits:20",
    'history: "Free plan credits" +20, "Free credits ended" -18.3, the charge, the first grant',
  );
  ok(auditOk(emailOf(G)), "audit holds after the month's refresh");
  // At most one free grant a month: the cycle due again an hour ago, but the last grant was just now.
  await db.query(`UPDATE "User" SET "freeCycleEndsAt" = now() - interval '1 hour', "nextSettleAt" = now() - interval '1 hour' WHERE id = $1`, [gId]);
  ok((await api(G, "GET", "/me")).body.credits.available === 20 && (await api(G, "GET", "/me/usage?limit=10")).body.entries.length === 4, "the cycle due again: no second grant this month (a cancel-and-return can't farm it)");
  const cycle = (await db.query(`SELECT "freeCycleEndsAt" > now() + interval '27 days' AS pushed, "nextSettleAt" = "freeCycleEndsAt" AS due FROM "User" WHERE id = $1`, [gId])).rows[0];
  ok(cycle.pushed && cycle.due, "database: the cycle now ends a month after the last grant, and that is the next settle");
  // Credits that end by date: an admin grant made to look like October's plan credits, ended an hour ago.
  ok(admin("grant", emailOf(G), "5", "Medium plan, October").status === 0 && (await api(G, "GET", "/me")).body.credits.available === 25, "admin grant 5: 25");
  await db.query(`UPDATE "CreditBucket" SET source = 'plan', "startsAt" = '2026-10-01', "expiresAt" = now() - interval '1 hour' WHERE "userId" = $1 AND source = 'admin'`, [gId]);
  await db.query(`UPDATE "User" SET "nextSettleAt" = now() - interval '1 hour' WHERE id = $1`, [gId]);
  ok((await api(G, "GET", "/me")).body.credits.available === 20, "plan credits past their date ended: 25 -> 20");
  const gHist2 = (await api(G, "GET", "/me/usage?limit=2")).body.entries;
  ok(gHist2[0].kind === "expire" && gHist2[0].what === "Credits from October ended" && gHist2[0].amount === -5, 'history: "Credits from October ended", -5');
  ok(gHist2[1].kind === "grant" && gHist2[1].what === "Medium plan, October" && gHist2[1].amount === 5, "the grant row shows its note as written");
  const closedBucket = (await db.query(`SELECT "closedWhy", "remainingTenths" FROM "CreditBucket" WHERE "userId" = $1 AND source = 'plan'`, [gId])).rows[0];
  ok(closedBucket?.closedWhy === "expired" && closedBucket.remainingTenths === 0, "database: the bucket is closed (expired) with 0 left");
  ok((await api(G, "GET", "/me/export").then((r) => r.body?.credits?.entries?.length)) === 6, "export: all 6 ledger rows, expiries included");
  ok(auditOk(emailOf(G)), "audit holds after an expiry");
  // The kill switch: $20 of AI on Free runs today across TypePlay (planted in FreeSpend, the day's row that a
  // deleted game can't lower; a planted Message would count for nothing) pauses Free, not paid plans.
  // The planted $20 comes out again in `finally`: this database is the live beta's too (security review 10-20), so a test
  // that stopped here would otherwise pause Free builds for real testers until midnight UTC.
  await db.query(`INSERT INTO "FreeSpend" (day, usd) VALUES (${UTC_TODAY}, 20) ON CONFLICT (day) DO UPDATE SET usd = "FreeSpend".usd + 20`);
  try {
    const paused = await api(G, "POST", `/projects/${gGame.id}/messages`, { text: "One more", model: "fast" });
    ok(paused.status === 402 && paused.body.error === "free_paused" && /paused until 00:00 UTC/.test(paused.body.message), "Free runs past $20 of AI today: 402 free_paused, says until when");
    const paidStill = await api(B, "POST", "/projects", { prompt: "Paid plans keep building", model: "fast" });
    ok(paidStill.status === 201, "a paid plan builds on while Free is paused");
    if (paidStill.body?.id) {
      projects.push(paidStill.body.id);
      const s = await openEvents(B, paidStill.body.id);
      await s.until(finished);
      s.close();
    }
  } finally {
    await db.query(`UPDATE "FreeSpend" SET usd = usd - 20 WHERE day = ${UTC_TODAY}`);
  }
  const resumed = await api(G, "POST", `/projects/${gGame.id}/messages`, { text: "Add a sun", model: "fast" });
  ok(resumed.status === 201, "under $20 again: Free builds");
  {
    const s = await openEvents(G, gGame.id);
    await s.until((e) => e.type === "done" && e.version?.n === 2);
    s.close();
  }
  ok((await api(G, "GET", "/me")).body.credits.available === 18.3, "charged from the new month's credits: 18.3");
  // Debt: a paid user whose run cost more than they had (the check passes on the low estimate).
  const H = `dev:e2e-${stamp}-h@test.local`;
  const hId = devId(H);
  await api(H, "GET", "/me");
  ok(admin("plan", emailOf(H), "medium").status === 0 && admin("grant", emailOf(H), "-17").status === 0 && (await api(H, "GET", "/me")).body.credits.available === 3, "H: Medium with 3 credits (a Fast new game's low is 3)");
  // CHECKUSD: the genre call reports $0.10, so the run costs $0.20 in all (3.4 credits), more than H has.
  const hGame = await api(H, "POST", "/projects", { prompt: "H's game CHECKUSD:0.1", model: "fast" });
  ok(hGame.status === 201, "H's build starts on 3");
  if (hGame.body?.id) {
    projects.push(hGame.body.id);
    const s = await openEvents(H, hGame.body.id);
    await s.until(finished);
    s.close();
  }
  // Since the run limit (security review 11-30): a run's charge never passes what the user has, so 3.4 on 3 is 3 and no debt.
  ok((await api(H, "GET", "/me")).body.credits.available === 0, "cost 3.4 on 3: charged 3, what H had (no debt from a run)");
  // Debt still comes from credits taken back (a refund's reversal, admin grant -): 0.4 more.
  ok(admin("grant", emailOf(H), "-0.4").status === 0 && (await api(H, "GET", "/me")).body.credits.available === -0.4, "0.4 taken back on 0: -0.4 (debt)");
  ok((await api(H, "POST", "/projects", { prompt: "Another", model: "fast" })).body?.error === "no_credits", "in debt: 402 no_credits");
  ok((await db.query(`SELECT "debtTenths" FROM "User" WHERE id = $1`, [hId])).rows[0].debtTenths === 4, "database: debt 4 tenths, as a null-bucket allocation");
  ok(auditOk(emailOf(H)), "audit holds with debt");
  ok(admin("grant", emailOf(H), "10").status === 0 && (await api(H, "GET", "/me")).body.credits.available === 9.6, "admin grant 10 settles the debt first: 9.6");
  const hBucket = (await db.query(`SELECT "remainingTenths", (SELECT "debtTenths" FROM "User" WHERE id = $1) AS debt FROM "CreditBucket" WHERE "userId" = $1 AND source = 'admin' ORDER BY "startsAt" DESC LIMIT 1`, [hId])).rows[0];
  ok(hBucket.remainingTenths === 96 && hBucket.debt === 0, "database: the new bucket holds 9.6, debt 0 (the debt allocation moved onto it)");
  ok(auditOk(emailOf(H)), "audit holds after the debt was settled");
  const userOut = admin("user", emailOf(H));
  ok(userOut.status === 0 && /buckets \(2\)/.test(userOut.stdout) && !/owes/.test(userOut.stdout) && /admin\s+9\.6 of 10/.test(userOut.stdout), "admin user: the two buckets (free, admin), what is left of each");
  await db.query(`UPDATE "User" SET "billingFlag" = 'chargeback' WHERE id = $1`, [hId]);
  ok(/FLAG chargeback/.test(admin("list").stdout), "admin list shows a flag");
  ok(admin("flag", emailOf(H), "clear").status === 0 && (await db.query(`SELECT "billingFlag" FROM "User" WHERE id = $1`, [hId])).rows[0].billingFlag === null, "admin flag clear");
  const auditRows = (await db.query(`SELECT action FROM "BillingAudit" WHERE "userId" = $1 ORDER BY at, action`, [hId])).rows.map((r) => r.action);
  ok(auditRows.join() === "plan,grant,grant,audit,grant,audit,user,flag_clear", `every admin command wrote a BillingAudit row (${auditRows.join()})`);
  ok(auditOk(), "admin audit over everyone: the invariants hold");

  console.log("run timeout and an interrupted run (an API of our own)");
  // RUN_TIMEOUT_MIN=0.05: 3 s, less than the fake run's 5.3 s, so every build times out.
  const { FAILED_TEXT, MAX_ATTEMPTS } = await import("../dist/runs/runs.service.js");
  const T = `dev:e2e-${stamp}-t@test.local`;
  const slow = await spawnApi({ RUN_TIMEOUT_MIN: "0.05" });
  let tGame = null;
  try {
    const tApi = (method, path, body) => api(T, method, path, body).catch(() => ({ status: 0, body: null }));
    const send = (method, path, body) =>
      fetchAgain(slow.url + path, { method, headers: { Authorization: `Bearer ${T}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(
        async (r) => ({ status: r.status, body: await r.json().catch(() => null) }),
      );
    void tApi;
    tGame = (await send("POST", "/projects", { prompt: "A slow game", model: "fast" })).body;
    projects.push(tGame.id);
    let full;
    for (let i = 0; i < 40 && !full; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const r = await send("GET", `/projects/${tGame.id}`);
      if (r.body?.status === "idle") full = r.body;
    }
    const last = full?.messages.at(-1);
    const timedOut = full && last?.status === "failed" && last.credits === 0 && /took too long/.test(last.text) && !/unchanged/.test(last.text); // no game yet that could be unchanged
    ok(timedOut, `a build past RUN_TIMEOUT_MIN: failed, 'took too long', 0 credits${timedOut ? "" : ` (got: ${full ? `${last?.status}, ${last?.credits}, "${last?.text?.slice(0, 80)}"` : "not idle within 20 s"})`}`);
    ok(!existsSync(join(DATA, "projects", tGame.id)), "timed out before a first version: the folder is gone");
    ok((await send("GET", "/me")).body.credits.available === 20, "nothing charged for the timed-out build");
    // Now pretend the API died mid-run: the message is 'running' again when a new API starts.
    // On its last attempt (runs.service MAX_ATTEMPTS, 3 since 2026-12-05: up to 2 automatic retries): an earlier attempt
    // left "running" goes back to the front of the line instead (recoverInterrupted; test:retry:e2e and the queue checks
    // cover that).
    await db.query(`UPDATE "Message" SET status = 'running', text = '', attempt = $2 WHERE id = $1`, [last.id, MAX_ATTEMPTS]);
    slow.kill();
    await new Promise((r) => setTimeout(r, 1500));
    const again = await spawnApi({ RUN_TIMEOUT_MIN: "0.05" }, slow.port);
    try {
      const after = (await send("GET", `/projects/${tGame.id}`)).body;
      const recovered = after?.messages.at(-1);
      ok(recovered?.status === "failed" && recovered.text === FAILED_TEXT.interrupted && recovered.credits === 0, `a run left 'running' on its last attempt by a dead API: marked failed ("${recovered?.text}"), 0 credits, at the next start`);
      ok(/marked 1 interrupted run/.test(again.output()), "the new API logged the interrupted run");
    } finally {
      again.kill();
    }
  } finally {
    slow.kill();
  }

  await queueChecks(db);
  await showcaseChecks(db);
  await maintenanceChecks(db);
  await galleryChecks(db);
  await feedbackChecks(db, p.id);
  await inviteChecks(db);
  await codeChecks(db);
  await waitlistChecks(db);
  await badgeChecks();
  await platformChecks();
  await pickChecks(db);
  await pitchChecks(db);
  await iconChecks(db);
  await sizeChecks(db);
  await securityChecks();
  await pushChecks(db);
  await pictureChecks(db);
  await questionChecks(db);

  // The Supabase sign-in record: the API deletes it with this statement (account.service.ts). Real
  // Google users can't sign in here, so try it on a throwaway Supabase user made with the admin API.
  // Only where the database is a Supabase project's (the online test environment, later): a run's database on this PC
  // has no auth schema, and the tests never touch the live project's sign-ins (docs/environments.md).
  const supabaseDb = (await db.query("SELECT to_regclass('auth.users') AS t")).rows[0].t !== null;
  if (!supabaseDb) {
    console.log("  skip  the sign-in record check (the database isn't a Supabase project's: it runs in the online test environment)");
  } else if (process.env.SUPABASE_SECRET_KEY) {
    const key = process.env.SUPABASE_SECRET_KEY;
    const admin = (method, path, body) =>
      fetch(`${process.env.SUPABASE_URL}/auth/v1/admin${path}`, {
        method,
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    const made = await admin("POST", "/users", { email: `e2e-${stamp}@test.local`, email_confirm: true });
    const authId = made.ok ? (await made.json()).id : null;
    if (authId) {
      const r = await db.query("DELETE FROM auth.users WHERE id = $1::uuid", [authId]);
      ok(r.rowCount === 1 && (await admin("GET", `/users/${authId}`)).status === 404, "the sign-in record goes too (auth.users, same statement as the API)");
      if (r.rowCount !== 1) await admin("DELETE", `/users/${authId}`);
    } else {
      ok(false, `could not make a throwaway Supabase user (${made.status})`);
    }
  } else {
    console.log("  skip  the sign-in record check (no SUPABASE_SECRET_KEY in .env)");
  }
  await db.end();
}

async function cleanup() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  // What this run's Free builds added to today's FreeSpend comes out again (the rows are deleted below with
  // their users; the dev database's kill switch must not trip on test runs).
  const spent = await db.query(
    // As runs.service adds it (aiSpentUsd): what the agent reported, or the key proxy's meter when that is more.
    `SELECT coalesce(sum(greatest(m."costUsd", coalesce(m."meteredUsd", 0))), 0)::float AS usd FROM "Message" m JOIN "Project" p ON p.id = m."projectId" WHERE p."ownerId" LIKE $1 AND m.plan = 'free' AND m."createdAt" >= ${UTC_TODAY}`,
    [`dev-e2e-${stamp}-%`],
  );
  if (spent.rows[0].usd > 0) await db.query(`UPDATE "FreeSpend" SET usd = greatest(0, usd - $1) WHERE day = ${UTC_TODAY}`, [spent.rows[0].usd]);
  // The test users' pictures: their rows go with the users (cascade), their files here.
  const pics = await db.query(`SELECT id FROM "Attachment" WHERE "userId" LIKE $1`, [`dev-e2e-${stamp}-%`]);
  for (const { id } of pics.rows) {
    const dir = join(DATA, "attachments", id.slice(0, 2));
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.startsWith(id)) rmSync(join(dir, f), { force: true });
  }
  const r = await db.query(`DELETE FROM "User" WHERE id LIKE $1`, [`dev-e2e-${stamp}-%`]);
  await db.query(`DELETE FROM "ClosedAccount" WHERE id LIKE $1`, [`dev-e2e-${stamp}-%`]);
  // The closed beta's invites (no user relation) and their audit rows (the address scrambled: emailHash of the matched form).
  await db.query(`DELETE FROM "Invite" WHERE match LIKE $1`, [`e2e-${stamp}-%`]);
  await db.query(`DELETE FROM "WaitlistEntry" WHERE match LIKE $1`, [`e2e-${stamp}-%`]);
  const { emailHash } = await import("../dist/auth/tombstone.js");
  await db.query(`DELETE FROM "BillingAudit" WHERE details->>'emailHash' = $1`, [emailHash(`e2e-${stamp}-inv@gmail.com`)]);
  // The admin CLI's audit rows (no cascade: they outlive accounts), including this run's `list`, `audit`, `gallery reports`, `invite list` and
  // `feedback list` over everyone. The start as UTC text: `at` is a timestamp without a zone holding UTC, and pg would send a Date in
  // local time, which Postgres reads without its offset (on a PC east of UTC the rows of the run would look older than its start).
  await db.query(
    `DELETE FROM "BillingAudit" WHERE "userId" LIKE $1 OR ("userId" IS NULL AND at >= $2 AND action IN ('list', 'audit', 'gallery_reports', 'invite_list', 'feedback_list', 'waitlist_list', 'waitlist_remove'))`,
    [`dev-e2e-${stamp}-%`, new Date(parseInt(stamp, 36)).toISOString()],
  );
  await db.end();
  await dbMain.end().catch(() => {});
  for (const id of projects) {
    rmSync(join(DATA, "projects", id), { recursive: true, force: true });
    if (existsSync(BUILDS)) for (const b of readdirSync(BUILDS)) if (b.startsWith(`${id}-v`)) rmSync(join(BUILDS, b), { recursive: true, force: true });
    if (existsSync(join(DATA, "logs"))) for (const f of readdirSync(join(DATA, "logs"))) if (f.startsWith(id)) rmSync(join(DATA, "logs", f), { force: true });
  }
  console.log(`cleaned up: ${r.rowCount} test users, ${projects.length} games`);
}

try {
  await main();
} catch (e) {
  failures++;
  console.error("  FAIL", e);
} finally {
  await cleanup();
  mainApi?.kill();
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
