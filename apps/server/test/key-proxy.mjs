// The key proxy's metering, against a mock Anthropic on this machine (no key, no network):
//   npm run test:proxy -w @typeplay/server        (after npm run build)
// A run token makes a plain JSON call and a streamed one (with cache fields); the proxy must swap in
// the key, pass the answers through unchanged, and add the usage up priced per family
// (src/credits/prices.ts): the run's charge is the larger of this and what the agent reports.
// The spend stop (src/runs/spend-guard.ts, 2026-11-30): a fake 429 enforced_spend_limit_reached and a fake 400 "credit
// balance is too low" trip it (builds paused, HQ told once, the agent gets a 400 it won't retry); other errors pass
// through unchanged; the pause clears by itself; the $300 month warning goes out once per UTC month.
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

const seenKeys = [];
const JSON_USAGE = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const upstream = createServer((req, res) => {
  seenKeys.push(req.headers["x-api-key"]);
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const { stream, max_tokens } = JSON.parse(body);
    // Fake Anthropic errors, by max_tokens: the spend cap's 429, a low balance's 400, an overload's 529.
    const fail = {
      429: [429, { type: "error", error: { type: "rate_limit_error", message: "enforced_spend_limit_reached: You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC." } }],
      400: [400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } }],
      529: [529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }],
    }[max_tokens];
    if (fail) {
      res.writeHead(fail[0], { "content-type": "application/json" });
      return res.end(JSON.stringify(fail[1]));
    }
    if (!stream) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", content: [{ type: "text", text: "hi" }], usage: JSON_USAGE }));
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    event("message_start", { message: { id: "msg_2", usage: { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 200, cache_read_input_tokens: 300 } } });
    event("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    // Split across writes: the meter must handle an event arriving in pieces.
    res.write("event: content_block_delta\ndata: {\"type\":\"content_block_delta\",");
    setTimeout(() => {
      res.write("\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"hello\"}}\n\n");
      event("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 50 } });
      event("message_stop", {});
      res.end();
    }, 30);
  });
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));

process.env.AGENT_AUTH = "api";
process.env.ANTHROPIC_API_KEY = "sk-ant-api-test-only";
process.env.ANTHROPIC_UPSTREAM = `http://127.0.0.1:${upstream.address().port}`;
// HQ's alert path, mocked: every text the API sends to HQ.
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
const stateDir = mkdtempSync(join(tmpdir(), "tp-spend-"));
process.env.SPEND_STATE_FILE = join(stateDir, "api-spend.json");
process.env.HQ_ALERT_URL = `http://127.0.0.1:${hq.address().port}/internal/api-alert`;
const { KeyProxy } = await import("../dist/runs/key-proxy.js");
const { SpendGuard, outOfMoney, nextMonthUtc, readSpendState, PAUSED_FOR_AGENT, LOW_BALANCE_PAUSE_MS } = await import("../dist/runs/spend-guard.js");
const { HqAlert } = await import("../dist/notify/hq-alert.js");
const { usageCostUsd } = await import("../dist/credits/prices.js");

const proxy = new KeyProxy();
const port = await proxy.listen(0, "127.0.0.1");
const token = proxy.issue("test run", "sonnet", 5);
const call = (body, key = token) =>
  fetch(`http://127.0.0.1:${port}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "accept-encoding": "gzip" },
    body: JSON.stringify(body),
  });

console.log("key proxy metering");
const plain = await call({ model: "claude-haiku-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
const plainBody = await plain.json();
ok(plain.status === 200 && plainBody.content?.[0]?.text === "hi", "a JSON answer passes through");
const streamed = await call({ model: "claude-sonnet-5-5", max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] });
const streamText = await streamed.text();
ok(streamed.status === 200 && /text_delta/.test(streamText) && /message_stop/.test(streamText), "a streamed answer passes through");
ok(seenKeys.every((k) => k === "sk-ant-api-test-only"), "only our key reached upstream");
await new Promise((r) => setTimeout(r, 50));
const u = proxy.usageOf(token);
ok(u?.requests === 2, "two requests counted");
ok(u?.usage.input === 1100 && u.usage.output === 70 && u.usage.cacheWrite === 200 && u.usage.cacheRead === 300, "tokens added up: 1100 in, 70 out, 200 cache written, 300 cache read");
const expected = usageCostUsd("haiku", { input: 100, output: 20, cacheWrite: 0, cacheRead: 0 }) + usageCostUsd("sonnet", { input: 1000, output: 50, cacheWrite: 200, cacheRead: 300 });
ok(Math.abs(u.costUsd - expected) < 1e-12 && Math.abs(expected - 0.00308) < 1e-12, `priced per family: $${u.costUsd.toFixed(5)} (Haiku 100/20 + Sonnet 1000/50, cache 200 written, 300 read)`);
ok(Math.abs(usageCostUsd("haiku", { input: 150_000, output: 0, cacheWrite: 0, cacheRead: 0 }) - 0.075) < 1e-12, "Haiku over 100K input tokens in one call: 5x");
ok((await call({ model: "claude-opus-5-5", messages: [] })).status === 403, "a model outside the run's family: 403");
ok((await call({ model: "claude-haiku-5-5", messages: [] }, "tp-run-nope")).status === 401, "an unknown token: 401");
// Security review 11-30: the runner has no internet, so Anthropic's own server tools, an MCP server, a container or fast mode
// would be a run's way around that (or past its meter). Refused before anything goes upstream; a custom tool still passes.
const before = seenKeys.length;
for (const [extra, what] of [
  [{ tools: [{ type: "web_fetch_20260209", name: "web_fetch" }] }, "web fetch"],
  [{ tools: [{ name: "Read", input_schema: { type: "object" } }, { type: "web_search_20250305", name: "web_search" }] }, "web search next to a custom tool"],
  [{ tools: [{ type: "code_execution_20260521", name: "code_execution" }] }, "code execution"],
  [{ mcp_servers: [{ type: "url", url: "https://example.invalid/mcp", name: "x" }], tools: [{ type: "mcp_toolset", mcp_server_name: "x" }] }, "an MCP server"],
  [{ container: { skills: [] } }, "a container"],
  [{ speed: "fast" }, "fast mode"],
]) ok((await call({ model: "claude-haiku-5-5", max_tokens: 10, messages: [], ...extra })).status === 403, `${what}: 403`);
ok(seenKeys.length === before, "none of them reached upstream");
const custom = await call({ model: "claude-haiku-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }], tools: [{ name: "Bash", description: "x", input_schema: { type: "object" } }] });
ok(custom.status === 200 && seenKeys.length === before + 1, "custom tools only (Claude Code's own): passed through");
proxy.revoke(token);
ok(proxy.usageOf(token) === null, "revoked: no usage to read");

proxy.onModuleDestroy();

console.log("the spend stop (a fake 429 and a fake 400)");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
ok(outOfMoney(429, '{"error":{"message":"enforced_spend_limit_reached"}}') === "spend_limit", "429 enforced_spend_limit_reached: the spend cap");
ok(outOfMoney(400, '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}') === "low_balance", "400 credit balance is too low: a low balance");
ok(outOfMoney(429, '{"error":{"type":"rate_limit_error","message":"Number of request tokens has exceeded your per-minute rate limit"}}') === null, "an ordinary 429 rate limit: not out of money");
ok(outOfMoney(529, "Overloaded") === null && outOfMoney(500, "credit balance is too low") === null, "529 and 5xx: not out of money");
ok(nextMonthUtc(new Date("2026-12-31T23:59:00Z")).toISOString() === "2027-01-01T00:00:00.000Z", "the cap's pause ends 00:00 UTC on the 1st (31 Dec -> 1 Jan)");
let monthUsd = 0;
const fakePrisma = { $queryRaw: async () => [{ usd: monthUsd }] };
const guard = new SpendGuard(fakePrisma, new HqAlert());
let trips = 0;
guard.onTrip(() => trips++);
const gp = new KeyProxy(guard);
const gport = await gp.listen(0, "127.0.0.1");
const gtoken = gp.issue("guarded run", "haiku", 5);
const gcall = (max_tokens) =>
  fetch(`http://127.0.0.1:${gport}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": gtoken },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens, messages: [{ role: "user", content: "hi" }] }),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const over = await gcall(529);
ok(over.status === 529 && over.body?.error?.type === "overloaded_error" && guard.pausedNow() === null && trips === 0, "a 529 passes through unchanged, no pause");
const capped = await gcall(429);
ok(capped.status === 400 && capped.body?.error?.message === PAUSED_FOR_AGENT, "the fake 429: the agent gets a 400 it won't retry, with the pause sentence");
const p1 = guard.pausedNow();
ok(trips === 1 && p1?.kind === "spend_limit" && p1.until === nextMonthUtc(new Date()).toISOString(), `builds paused until 00:00 UTC on the 1st (${p1?.until})`);
ok(readSpendState().paused?.kind === "spend_limit", "the pause is in the state file (it survives a restart; admin builds resume can end it)");
await sleep(100);
ok(alerts.length === 1 && /monthly spend limit is reached/.test(alerts[0]) && /builds resume/.test(alerts[0]), "HQ told at once: the cap, until when, how to restart");
await gcall(429);
await sleep(100);
ok(trips === 2 && alerts.length === 1, "a second 429 in the same pause: builds stopped again, HQ not told twice");
const later = new Date(nextMonthUtc(new Date()).getTime() + 1000);
ok(guard.pausedNow(later) === null, "on the 1st, 00:00 UTC, the pause is over by itself");
guard.ok();
await sleep(100);
ok(alerts.length === 2 && /work again/.test(alerts[1]) && readSpendState().paused === null && readSpendState().episode === null, "a model call that works ends the episode: HQ told builds work again");
const low = await gcall(400);
const p2 = guard.pausedNow();
const minutes = p2 ? (Date.parse(p2.until) - Date.now()) / 60_000 : 0;
ok(low.status === 400 && low.body?.error?.message === PAUSED_FOR_AGENT && p2?.kind === "low_balance" && minutes > 14 && minutes <= LOW_BALANCE_PAUSE_MS / 60_000, `the fake 400 low balance: paused for 15 minutes (${minutes.toFixed(1)} min left)`);
await sleep(100);
ok(alerts.length === 3 && /credit balance is too low/.test(alerts[2]) && /every 15 minutes/.test(alerts[2]), "HQ told: add credits, builds try again by themselves");
ok(guard.pausedNow(new Date(Date.now() + LOW_BALANCE_PAUSE_MS + 1000)) === null, "15 minutes later the next build may try again");
const fine = await gcall(10);
await sleep(100);
ok(fine.status === 200 && guard.pausedNow() === null && alerts.length === 4 && /low balance/.test(alerts[3]), "the next call works: paused no more, HQ told");
gp.onModuleDestroy();

console.log("the month's API spend warning ($300, once per UTC month)");
monthUsd = 299.99;
await guard.checkMonth(new Date("2026-12-10T10:00:00Z"), true);
ok(alerts.length === 4, "$299.99 this month: nothing said");
monthUsd = 300.5;
await guard.checkMonth(new Date("2026-12-10T10:10:00Z"), true);
ok(alerts.length === 5 && /\$300\.50/.test(alerts[4]) && /2026-12/.test(alerts[4]) && /tier/.test(alerts[4]), "$300.50: HQ told once, with the month and the tier step");
monthUsd = 420;
await guard.checkMonth(new Date("2026-12-20T10:00:00Z"), true);
ok(alerts.length === 5, "later the same month: not again");
await guard.checkMonth(new Date("2027-01-02T10:00:00Z"), true);
ok(alerts.length === 6 && /2027-01/.test(alerts[5]), "the next month past the line: told again");

hq.close();
rmSync(stateDir, { recursive: true, force: true });
upstream.close();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
