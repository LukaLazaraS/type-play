// HQ heartbeat: a dead-man's switch for Luka's HQ PC, on the API server, in its own tiny container.
// Not part of the product: no database, no game, no user; touches nothing of the API, runner or queue.
//
//   POST /hq-heartbeat/<secret>        a good ping: stores the time (if the PC was marked silent: "back online")
//   POST /hq-heartbeat/<secret>/fail   HQ reports a problem: also stores the time (the PC is alive), then the text body
//                                      (at most 10 KB) goes to Telegram at once
//   POST /internal/api-alert           the TypePlay API tells HQ something (the Anthropic spend stop,
//                                      apps/server/src/notify/hq-alert.ts): the text body goes to Telegram; NOT a ping.
//                                      No secret: only the compose network reaches it (Caddy proxies /hq-heartbeat/* only),
//                                      and anything Caddy forwarded (X-Forwarded-For) is refused. At most 30 an hour.
//                                      A body starting "TypePlay daily report" is noted as the day's health report.
//   any other path or a wrong secret   a plain 404
//
// Every 5 minutes: no good ping for 70 minutes -> one Telegram message, repeated every 60 minutes while it stays silent.
// Before the very first ping nothing is "silent". State: one small JSON file. No dependencies, Node 22 only.
// Daily at 09:20 Tbilisi: no TypePlay daily report since 08:50 (the API sends it at 09:00, apps/server/src/notify/
// health-report.ts) -> one Telegram line that it is missing (the API is down or restarting). test/hq-heartbeat.mjs.
// Env: HQ_HEARTBEAT_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (from hq-heartbeat.env, never logged);
// optional PORT (8788), STATE_FILE, THRESHOLD_MIN (70), REPEAT_MIN (60), CHECK_INTERVAL_S (300), REPORT_CHECK_AT (09:20
// Tbilisi, "off" = no report check), TELEGRAM_API (https://api.telegram.org) for tests.
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const env = process.env;
const SECRET = env.HQ_HEARTBEAT_SECRET ?? "";
const TOKEN = env.TELEGRAM_BOT_TOKEN ?? "";
const CHAT = env.TELEGRAM_CHAT_ID ?? "";
if (SECRET.length < 32 || !TOKEN || !CHAT) {
  console.error("hq-heartbeat: HQ_HEARTBEAT_SECRET (32+ chars), TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required");
  process.exit(1);
}
const PORT = Number(env.PORT ?? 8788);
const STATE_FILE = env.STATE_FILE ?? "/state/state.json";
const THRESHOLD_MS = Number(env.THRESHOLD_MIN ?? 70) * 60_000;
const REPEAT_MS = Number(env.REPEAT_MIN ?? 60) * 60_000;
const CHECK_MS = Number(env.CHECK_INTERVAL_S ?? 300) * 1000;
const MAX_BODY = 10 * 1024;
const TELEGRAM_API = (env.TELEGRAM_API ?? "https://api.telegram.org").replace(/\/+$/, "");
/** Minutes after Tbilisi midnight of the daily report check (null: off); the report counts from 30 minutes before. */
const REPORT_CHECK_MIN = (() => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(env.REPORT_CHECK_AT ?? "09:20");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
})();

const log = (...a) => console.log(new Date().toISOString(), ...a);
const tbilisi = (ms) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tbilisi", hour: "2-digit", minute: "2-digit", hour12: false }).format(ms);

// { lastPing: ms | null, alerting: bool, lastAlert: ms | null, lastReport: ms | null, reportCheckedDay: "YYYY-MM-DD" | null }
let state = { lastPing: null, alerting: false, lastAlert: null, lastReport: null, reportCheckedDay: null };
try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, "utf8")) }; } catch { /* first start */ }
function save() {
  writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state));
  renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
}

/** Bot API sendMessage only. Returns Telegram's `ok`. Never logs the token (fetch errors can carry the URL). */
async function telegram(text) {
  try {
    const r = await fetch(`${TELEGRAM_API}/bot${TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT, text: text.slice(0, 4000) }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({}));
    log(`telegram sendMessage: ok=${j.ok === true} http=${r.status}${j.ok ? "" : ` ${j.description ?? ""}`}`);
    return j.ok === true;
  } catch (e) {
    log(`telegram sendMessage failed: ${e?.name ?? "error"}`);
    return false;
  }
}

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      if (size < MAX_BODY) chunks.push(c.subarray(0, MAX_BODY - size));
      size += c.length; // the rest is read and dropped
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

const notFound = (res) => { res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found\n"); };

let apiAlerts = [];
const server = createServer(async (req, res) => {
  if (req.url === "/internal/api-alert") {
    if (req.method !== "POST" || req.headers["x-forwarded-for"] !== undefined) return notFound(res);
    const body = (await readBody(req)).trim();
    apiAlerts = apiAlerts.filter((t) => t > Date.now() - 3600_000);
    if (apiAlerts.length >= 30) { res.writeHead(429, { "content-type": "text/plain" }); return res.end("Too many\n"); }
    apiAlerts.push(Date.now());
    if (body.startsWith("TypePlay daily report")) { state.lastReport = Date.now(); save(); }
    const sent = await telegram(`🟠 ${body || "TypePlay API: (no details)"}`);
    res.writeHead(sent ? 200 : 502, { "content-type": "text/plain" });
    return res.end(sent ? "OK\n" : "Telegram failed\n");
  }
  const m = /^\/hq-heartbeat\/([^/]+)(\/fail)?\/?$/.exec((req.url ?? "").split("?")[0]);
  if (!m || req.method !== "POST" || !same(m[1], SECRET)) return notFound(res); // the secret is URL-safe, so no decoding
  const body = await readBody(req);
  // Any authenticated ping, a /fail too, proves the PC is alive.
  const wasSilent = state.alerting;
  state = { ...state, lastPing: Date.now(), alerting: false, lastAlert: null };
  save();
  if (wasSilent) await telegram("✅ HQ PC back online");
  if (m[2]) await telegram(`🔴 HQ reports a problem:\n${body.trim() || "(no details)"}`);
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("OK\n");
});
server.headersTimeout = 10_000;
server.requestTimeout = 20_000;

async function check() {
  const now = Date.now();
  if (state.lastPing === null || now - state.lastPing <= THRESHOLD_MS) return;
  if (state.alerting && now - state.lastAlert < REPEAT_MS) return;
  const sent = await telegram(`🔴 HQ PC silent since ${tbilisi(state.lastPing)} (Tbilisi): power, internet or the PC is down.`);
  if (sent) { state.alerting = true; state.lastAlert = now; save(); } // not sent: try again in 5 minutes
}

const DAY_MS = 86_400_000, TBILISI_MS = 4 * 3_600_000; // UTC+4 all year: Georgia keeps no summer time

/** Past today's check time (Tbilisi) and not checked today: a daily report since 30 minutes before it, or one line. */
async function checkReport() {
  if (REPORT_CHECK_MIN === null) return;
  const now = Date.now();
  const local = now + TBILISI_MS;
  const day = new Date(local).toISOString().slice(0, 10);
  const checkAt = Math.floor(local / DAY_MS) * DAY_MS + REPORT_CHECK_MIN * 60_000 - TBILISI_MS;
  if (now < checkAt || state.reportCheckedDay === day) return;
  if ((state.lastReport ?? 0) >= checkAt - 30 * 60_000) { state.reportCheckedDay = day; return save(); }
  const sent = await telegram(`🟠 TypePlay daily report missing: the API did not send it (down or restarting?).`);
  if (sent) { state.reportCheckedDay = day; save(); } // not sent: try again at the next check
}

setInterval(() => {
  check().catch((e) => log("check failed:", e?.name));
  checkReport().catch((e) => log("report check failed:", e?.name));
}, CHECK_MS).unref?.();
server.listen(PORT, "0.0.0.0", () => log(`hq-heartbeat listening on ${PORT}, threshold ${THRESHOLD_MS / 60_000} min, last ping ${state.lastPing ? new Date(state.lastPing).toISOString() : "never"}`));
