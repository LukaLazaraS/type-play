// The key proxy's metering, against a mock Anthropic on this machine (no key, no network):
//   npm run test:proxy -w @typeplay/server        (after npm run build)
// A run token makes a plain JSON call and a streamed one (with cache fields); the proxy must swap in
// the key, pass the answers through unchanged, and add the usage up priced per family
// (src/credits/prices.ts): the run's charge is the larger of this and what the agent reports.
// The spend stop (src/runs/spend-guard.ts, 2026-11-30): a fake 429 enforced_spend_limit_reached and a fake 400 "credit
// balance is too low" trip it (builds paused, HQ told once, the agent gets a 400 it won't retry); other errors pass
// through unchanged; the pause clears by itself; the $300 month warning goes out once per UTC month.
// Launch check 12-25: a body of many tiny JSON values (32 MB of `{},`), which used to run the API out of heap, is refused
// before it is parsed and the process (512 MB heap, as the 1 GB api container gives itself) lives; the biggest real request
// (10 pictures and a long session) passes; one run holds at most 32 MB of bodies at once, all runs together at most 192 MB.
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The proxy alone in a process of its own (`node key-proxy.mjs proxy-child`), started below with a small heap.
if (process.argv[2] === "proxy-child") {
  const { KeyProxy } = await import("../dist/runs/key-proxy.js");
  const p = new KeyProxy();
  const port = await p.listen(0, "127.0.0.1");
  console.log(`READY ${port} ${Array.from({ length: 8 }, (_, i) => p.issue(`run ${i}`, "haiku", 5)).join(" ")}`);
  let t = Date.now();
  setInterval(() => {
    if (Date.now() - t > 100) console.log(`BLOCKED ${Date.now() - t - 50}`);
    t = Date.now();
  }, 50);
  await new Promise(() => {});
}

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
    if (max_tokens === 32000) {
      // An answer the test cuts: 400 letters, then it goes on for ever (or, "upstream cuts", its connection ends).
      event("content_block_delta", { index: 0, delta: { type: "text_delta", text: "x".repeat(400) } });
      if (body.includes("upstream cuts")) setTimeout(() => res.destroy(), 50);
      if (body.includes("upstream is busy")) {
        event("error", { error: { type: "overloaded_error", message: "Overloaded" } });
        res.end();
      }
      if (body.includes("nobody reads")) {
        // More than the connections on the way hold, then an upstream that gives up on a caller who doesn't read.
        for (let i = 0; i < 40; i++) event("ping", { pad: "x".repeat(1 << 20) });
        setTimeout(() => res.destroy(), 12_000);
      }
      return;
    }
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
const call = (body, key = token, path = "/v1/messages") =>
  fetch(`http://127.0.0.1:${port}${path}`, {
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
// Launch check 12-26: a picture or document named by an address or a file id is ~130 bytes for up to a million tokens (nothing
// is reserved for it), and Anthropic would fetch the address for a runner that has no internet. Refused wherever it can sit.
const url = { type: "url", url: "https://example.invalid/a.pdf" };
const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "aGk=" } };
const inResult = (...content) => ({ type: "tool_result", tool_use_id: "t", content });
const inDocument = (...content) => ({ type: "document", source: { type: "content", content } });
const asked = (content, path) => call({ model: "claude-haiku-5-5", max_tokens: 10, messages: [{ role: "user", content }] }, token, path).then((r) => r.status);
const beforeSources = seenKeys.length;
for (const [content, what] of [
  [[{ type: "text", text: "read it" }, { type: "document", source: url }], "a document by its address"],
  [[{ type: "image", source: url }], "an image by its address"],
  [[{ type: "document", source: { type: "file", file_id: "file_x" } }], "a document by its file id"],
  [[inResult(image, { type: "image", source: url })], "an address in a tool's result"],
  [[inDocument({ type: "image", source: url })], "an address in a document's own content"],
  [[inResult(inDocument({ type: "image", source: { type: "file", file_id: "file_x" } }))], "a file id in a document in a tool's result"],
]) {
  const got = [await asked(content), await asked(content, "/v1/messages/count_tokens")];
  ok(got.join() === "403,403", `${what}: 403, count_tokens too (${got})`);
}
const system = (await call({ model: "claude-haiku-5-5", max_tokens: 10, messages: [], system: [{ type: "document", source: url }] })).status;
ok(system === 403, `an address in the system prompt: 403 (${system})`);
ok(seenKeys.length === beforeSources, `none of them reached upstream (${seenKeys.length - beforeSources})`);
for (const [content, what] of [
  [[image, { type: "document", source: { type: "text", media_type: "text/plain", data: "hi" } }, inDocument({ type: "text", text: "hi" }, image)], "a picture and documents sent whole"],
  [[inResult({ type: "text", text: "hi" }, image), { type: "tool_result", tool_use_id: "u", content: "hi" }], "ordinary tool results"],
  [[{ type: "tool_use", id: "t", name: "Write", input: { content: [{ source: url }], source: url } }], "a tool call whose own input has a source"],
]) {
  const got = await asked(content);
  ok(got === 200, `${what}: passed through (${got})`);
}
const deep = (end) => JSON.parse(`${'{"type":"tool_result","content":['.repeat(3)}${JSON.stringify(end)}${"]}".repeat(3)}`);
ok((await asked([deep({ type: "image", source: url })])) === 403, "an address three results deep: 403");
// Looked through without a call per level, so a deep body can't run the API out of stack.
const { refusedFeature } = await import("../dist/runs/key-proxy.js");
const well = (end) => {
  let block = end;
  for (let i = 0; i < 30_000; i++) block = inResult(block);
  return { messages: [{ role: "user", content: [block] }] };
};
ok(refusedFeature(well(image)) === null && refusedFeature(well({ type: "image", source: url })) !== null, "nested 30,000 deep: still found, and nothing breaks");
proxy.revoke(token);
ok(proxy.usageOf(token) === null, "revoked: no usage to read");

// Security review 11-30, "Left" 1: a dollar limit per run. The limit is the run's hold × RUN_LIMIT_HOLDS or what the user has
// left (available minus their other runs' holds), the smaller; a call once the meter reached it is a 400 Claude Code won't
// retry, never forwarded; the charge is capped the same way and never passes what the user has.
console.log("the run's dollar limit");
const { runLimitCredits, runLimitUsd, cappedCharge, CREDIT_USD, RUN_LIMIT_HOLDS } = await import("../dist/credits/credits.js");
const { reserveUsd, CREDIT_LIMIT_FOR_AGENT, cutByRun } = await import("../dist/runs/key-proxy.js");
ok(RUN_LIMIT_HOLDS === 3 && CREDIT_USD === 0.06, "the limit is 3 holds, priced at 1 credit = $0.06 (credits.ts, the one rate)");
ok(runLimitCredits(8, 100, 0) === 24, "hold 8, 100 credits: limit 24 (3 holds)");
ok(runLimitCredits(8, 5, 0) === 5, "hold 8, 5 credits: limit 5 (what the user has)");
ok(runLimitCredits(8, 30, 10) === 20, "hold 8, 30 credits, another run holding 10: limit 20");
ok(runLimitCredits(8, 3, 10) === 0 && runLimitCredits(8, -0.4, 0) === 0, "less than nothing left (or debt): limit 0, never below");
ok(runLimitCredits(0.7, 100, 0) === 5 && cappedCharge(2.7, 0.7, 1000) === 2.7 && cappedCharge(9, 0.7, 1000) === 5, "a small hold (Fast change, 0.7): the limit is at least 5 credits, not 2.1");
ok(Math.abs(runLimitUsd(8, 5, 0) - 0.3) < 1e-12, "in dollars: 5 credits = $0.30");
ok(cappedCharge(3.4, 8, 30) === 3, "charge 3.4 with 3.0 left: 3 (never past what the user has, no debt)");
ok(cappedCharge(30, 8, 1000) === 24 && cappedCharge(2.5, 8, 1000) === 2.5, "charge 30 on hold 8: 24 (the limit); 2.5: 2.5");
ok(cappedCharge(2, null, 1000) === 2 && cappedCharge(2, 8, -4) === 0, "no hold: only the balance caps; in debt already: 0");
const streamCost = usageCostUsd("sonnet", { input: 1000, output: 50, cacheWrite: 200, cacheRead: 300 });
const sonnetStream = { model: "claude-sonnet-5-5", max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] };
let limitCalls = 0;
const ltoken = proxy.issue("limited run", "sonnet", 5, { maxUsd: 0.005, onLimit: () => limitCalls++ });
const lcall = (body = sonnetStream, key = ltoken) => call(body, key).then(async (r) => ({ status: r.status, text: await r.text() }));
const l1 = await lcall();
await new Promise((r) => setTimeout(r, 20));
ok(l1.status === 200 && /message_stop/.test(l1.text), "under the limit ($0 of $0.005): passes");
const lu1 = proxy.usageOf(ltoken);
ok(lu1.requests === 1 && lu1.costUsd === streamCost && lu1.usage.input === 1000 && lu1.usage.output === 50, `a streamed answer counted once: $${lu1.costUsd} (message_start + message_delta, not summed)`);
const l2 = await lcall();
await new Promise((r) => setTimeout(r, 20));
ok(l2.status === 200 && proxy.usageOf(ltoken).costUsd === 2 * streamCost, "still under ($0.00306): passes, and the run is now past its limit ($0.00612)");
const upBefore = seenKeys.length;
const costBefore = proxy.usageOf(ltoken).costUsd;
const l3 = await lcall();
const l3err = JSON.parse(l3.text).error;
ok(l3.status === 400 && l3err?.type === "invalid_request_error" && /this run reached its credit limit/.test(l3err.message) && l3err.message === CREDIT_LIMIT_FOR_AGENT, "past the limit: a 400 invalid_request_error (not retried) saying this run reached its credit limit");
ok(seenKeys.length === upBefore && proxy.usageOf(ltoken).costUsd === costBefore, "the refused call never reached upstream and cost nothing");
ok(limitCalls === 1, "the run was told once (it stops)");
proxy.setMaxUsd(ltoken, proxy.usageOf(ltoken).costUsd);
const l4 = await lcall();
ok(l4.status === 400 && seenKeys.length === upBefore && limitCalls === 1, "exactly at the limit: refused too, not forwarded, not told twice");
proxy.setMaxUsd(ltoken, 1);
const l5 = await lcall();
ok(l5.status === 200 && seenKeys.length === upBefore + 1, "setMaxUsd raises the limit (the hold or credits changed): calls go through again");
proxy.revoke(ltoken);
// The limit read again at the limit (credits bought meanwhile): the proxy asks before it refuses.
let reads = 0;
let fresh = 1;
const rtoken = proxy.issue("refreshed run", "sonnet", 5, { maxUsd: 0, refresh: async () => (reads++, fresh) });
ok((await lcall(sonnetStream, rtoken)).status === 200 && reads === 1, "a limit of $0 read again as $1 (credits bought): the call goes");
proxy.revoke(rtoken);
const r2token = proxy.issue("refreshed run 2", "sonnet", 5, { maxUsd: 0, refresh: async () => (reads++, 0) });
ok((await lcall(sonnetStream, r2token)).status === 400 && reads === 2, "read again and still $0: refused");
proxy.revoke(r2token);
// In flight: each call reserves its worst case (max_tokens at the output price, its body as input); with others in flight a
// call that could take the run past its limit waits (a 429 Claude Code retries), so a run ends at most one call past it.
const bodyBytes = Buffer.byteLength(JSON.stringify(sonnetStream));
const reserve = reserveUsd("sonnet", bodyBytes, 10);
ok(Math.abs(reserve - (10 * 10 + Math.ceil(bodyBytes / 3) * 2.5) / 1e6) < 1e-15 && reserveUsd("sonnet", 100, 10, true) === 0, `a call's reserve: max_tokens × $10/M + body/3 × $2.5/M = $${reserve.toFixed(6)}; count_tokens: 0`);
ok(reserveUsd("haiku", 450_000, 1000) === usageCostUsd("haiku", { input: 0, output: 1000, cacheWrite: 150_000, cacheRead: 0 }), "Haiku past 100K input: the 5x price (usageCostUsd, the one price list)");
const ftoken = proxy.issue("in-flight run", "sonnet", 5, { maxUsd: reserve * 1.5 });
const both = await Promise.all([lcall(sonnetStream, ftoken), lcall(sonnetStream, ftoken)]);
ok(both.map((r) => r.status).sort().join() === "200,429", "two calls at once whose reserves pass the limit: one goes, the other gets a 429 (retried later)");
const fu = proxy.usageOf(ftoken);
ok(fu.costUsd === streamCost, "only the one that went was metered");
ok((await lcall(sonnetStream, ftoken)).status === 400, "then the run is past its limit: refused");
proxy.revoke(ftoken);
const utoken = proxy.issue("unlimited run", "sonnet", 5);
ok((await lcall(sonnetStream, utoken)).status === 200 && (await lcall(sonnetStream, utoken)).status === 200, "no limit given (TypePlay's own change): no dollar limit");
proxy.revoke(utoken);

// Launch check 12-25: an answer cut before its end was not metered at all, so a run could make any number of Opus answers and
// close each one after its content. The run's charge counts the figures so far; its limit counts the call's whole reserve.
console.log("a streamed answer cut before its end");
{
  const cutBody = (text = "hi") => ({ model: "claude-sonnet-5-5", max_tokens: 32000, stream: true, messages: [{ role: "user", content: text }] });
  /** Reads until the answer's text has come, then closes the connection as a Stop or the agent's shell does. */
  const cut = async (key) => {
    const stop = new AbortController();
    const r = await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: "POST", headers: { "x-api-key": key }, body: JSON.stringify(cutBody()), signal: stop.signal });
    let text = "";
    if (r.status === 200) for await (const c of r.body) if (/xxxx/.test((text += Buffer.from(c)))) break;
    stop.abort();
    await new Promise((d) => setTimeout(d, 500));
    return r.status;
  };
  const ctoken = proxy.issue("cut run", "sonnet", 5, { maxUsd: 0.5 });
  ok((await cut(ctoken)) === 200, "an answer cut after its first text");
  const cu = proxy.usageOf(ctoken);
  const soFar = usageCostUsd("sonnet", { input: 1000, output: 100, cacheWrite: 200, cacheRead: 300 });
  ok(Math.abs(cu.costUsd - soFar) < 1e-12 && cu.usage.input === 1000 && cu.usage.output === 100, `metered: $${cu.costUsd} (message_start's input, and the 400 letters that came as 100 tokens)`);
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push(await cut(ctoken));
  ok(statuses.join() === "200,400,400,400", `a $0.50 limit holds two cut answers of up to $0.32 each, then refuses (${statuses.join()})`);
  proxy.revoke(ctoken);
  const utok = proxy.issue("upstream cut run", "sonnet", 5);
  const ended = await Promise.race([call(cutBody("upstream cuts"), utok).then((r) => r.text()).then(() => "ended", () => "cut"), new Promise((d) => setTimeout(() => d("still waiting"), 3000))]);
  ok(ended === "cut", `Anthropic cuts the answer: the agent's connection is cut too, so it tries again (${ended})`);
  ok(Math.abs(proxy.usageOf(utok).costUsd - soFar) < 1e-12, "and that answer is metered");
  proxy.revoke(utok);
  // Broken on Anthropic's side or by the network: the limit counts what is known of it, or a few of them would end a
  // healthy run as "reached its credit limit" (12-26). $0.50 holds one whole reserve of $0.32, not two.
  for (const why of ["upstream cuts", "upstream is busy"]) {
    const t = proxy.issue("healthy run", "sonnet", 5, { maxUsd: 0.5 });
    for (let i = 0; i < 6; i++) await call(cutBody(why), t).then((r) => r.text()).catch(() => {});
    const s = (await call({ model: "claude-sonnet-5-5", max_tokens: 1000, stream: true, messages: [] }, t)).status;
    ok(s === 200, `6 answers that broke by themselves (${why}), then the next call goes (${s}; metered $${proxy.usageOf(t).costUsd.toFixed(4)} of $0.50)`);
    proxy.revoke(t);
  }
  // A run can make the other side cut too: it stops reading, and the answer has nowhere to go. That one is its own.
  const slow = proxy.issue("run that doesn't read", "sonnet", 5, { maxUsd: 0.5 });
  const unread = () =>
    new Promise((resolve) => {
      const q = request({ host: "127.0.0.1", port, path: "/v1/messages", method: "POST", headers: { "x-api-key": slow } }, (res) => {
        res.on("error", () => {});
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(res.statusCode);
        }
        res.on("close", () => resolve(200));
        setTimeout(() => res.resume(), 13_000); // reads on once it is cut
      });
      q.on("error", () => resolve("error"));
      q.end(JSON.stringify(cutBody("nobody reads")));
    });
  const unreads = [await unread(), await unread(), await unread()];
  ok(unreads.join() === "200,200,400", `an answer cut because the run didn't read it counts its whole reserve (${unreads.join()})`);
  proxy.revoke(slow);
  ok(cutByRun(true, 60_000, 10_001) && !cutByRun(true, 14 * 60_000, 200), "a stream is the run's own cut when it held it up for over 10 s, however long it took");
  ok(cutByRun(false, 5 * 60_000, 0) && !cutByRun(false, 60_000, 0), "an answer in one piece is the run's own cut when it took minutes: nothing is sent meanwhile, so a line on the way may close");
}

console.log("bodies that would take the API down (a process with a 512 MB heap)");
{
  // Its own upstream, which only counts what reaches it: nothing is parsed here either.
  let reached = 0;
  const sink = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      reached++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ content: [], usage: JSON_USAGE }));
    });
  });
  await new Promise((r) => sink.listen(0, "127.0.0.1", r));
  const child = spawn(process.execPath, ["--max-old-space-size=512", fileURLToPath(import.meta.url), "proxy-child"], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, ANTHROPIC_UPSTREAM: `http://127.0.0.1:${sink.address().port}` },
  });
  let exit = null;
  child.on("exit", (code, signal) => (exit = code ?? signal));
  let said = "";
  child.stdout.on("data", (d) => (said += d));
  for (let i = 0; i < 300 && !/READY.*\n/.test(said); i++) await new Promise((r) => setTimeout(r, 100));
  const [, cport, ...tokens] = /READY (.*)/.exec(said)[1].split(" ").reduce((a, x) => (a.push(x), a), [""]);
  /** Sends `body` (a Buffer) with a run's token; `stall`: all but its last byte, then waits. The answer's status, or the
   * connection's error; `end()` sends the rest. */
  const post = (body, key, stall = false) => {
    let req;
    const status = new Promise((resolve) => {
      req = request({ host: "127.0.0.1", port: cport, path: "/v1/messages", method: "POST", headers: { "x-api-key": key, "content-type": "application/json", "content-length": body.length } }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
        res.on("error", () => resolve("cut"));
      });
      req.on("error", (e) => resolve(e.code));
      if (stall) req.write(body.subarray(0, body.length - 1));
      else req.end(body);
    });
    return { status, end: () => req.end(body.subarray(body.length - 1)) };
  };
  const head = '{"model":"claude-haiku-5-5","max_tokens":10,"messages":[';
  const MB32 = 32 * 1024 * 1024;
  const fill = (unit) => Buffer.from(head + unit.repeat(Math.floor((MB32 - 200) / unit.length)) + "0]}");
  for (const [unit, what] of [["{},", "empty objects"], ["[],", "empty lists"], ['"",', "empty texts"], ["1,", "numbers"], ['{"a":{"b":1}},', "nested objects"]]) {
    const s = await post(fill(unit), tokens[0]).status;
    ok(s === 413, `32 MB of ${what}: 413 (${s})`);
    await new Promise((r) => setTimeout(r, 100));
    if (exit !== null) break;
  }
  ok(exit === null, `the process is alive (${exit === null ? "yes" : `it exited with ${exit}`})`);
  if (exit === null) {
    ok(reached === 0, "none of them reached upstream");
    // The biggest real request: 10 pictures of 2 MB each (a view of 1.15 megapixels is at most ~1 MB) in base64, and a
    // session of 600 turns, each a tool call and its answer with 4 KB of game code (its braces are text, not JSON).
    const code = 'func _process(delta): var a = {"x": [1, 2], "y": {"z": 3}}\n'.repeat(70);
    const turns = Array.from({ length: 600 }, (_, i) => [
      { role: "assistant", content: [{ type: "text", text: "Next step." }, { type: "tool_use", id: `t${i}`, name: "Edit", input: { file_path: "/data/a.gd", old_string: "x", new_string: "y", replace_all: false } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: [{ type: "text", text: code }] }] },
    ]).flat();
    const pictures = Array.from({ length: 10 }, () => ({ type: "image", source: { type: "base64", media_type: "image/webp", data: "Ab3/".repeat(700_000) } }));
    const real = Buffer.from(JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 32000, system: "s".repeat(20_000), messages: [{ role: "user", content: pictures }, ...turns] }));
    const s = await post(real, tokens[0]).status;
    ok(s === 200 && reached === 1, `the biggest real request passes: ${(real.length / 1048576).toFixed(1)} MB, 10 pictures and 600 turns (${s})`);
    ok((await post(Buffer.alloc(33 * 1024 * 1024, 32), tokens[0]).status) === 413, "33 MB: 413, an answer and not a cut connection");
    // Bodies held at once. One run: a second big one waits its turn (429, which Claude Code tries again); a small one goes.
    const big = Buffer.from(head + '"' + "A".repeat(30 * 1024 * 1024) + '"]}');
    const small = Buffer.from(head + '"hi"]}');
    const held = [post(big, tokens[0], true)];
    await new Promise((r) => setTimeout(r, 500));
    ok((await post(big, tokens[0]).status) === 429, "a second 30 MB body of the same run while the first still arrives: 429");
    ok((await post(small, tokens[0]).status) === 200, "a small one of the same run goes");
    for (let i = 1; i < 6; i++) held.push(post(big, tokens[i], true));
    await new Promise((r) => setTimeout(r, 1500));
    ok((await post(big, tokens[6]).status) === 429, "six runs hold 180 MB: a seventh run's 30 MB waits (429)");
    ok((await post(small, tokens[7]).status) === 200, "another run's ordinary request still goes");
    for (const h of held) h.end();
    const done = await Promise.all(held.map((h) => h.status));
    ok(done.every((x) => x === 200), `the six held ones all pass once they are whole (${done.join()})`);
    ok((await post(big, tokens[6]).status) === 200, "then the seventh goes too");
    // Bodies that are announced and never come hold nothing (12-26: six of 32 MB stopped every run's calls for over a minute).
    const idle = tokens.slice(0, 6).map((key) => {
      const s = connect(Number(cport), "127.0.0.1", () => s.write(`POST /v1/messages HTTP/1.1\r\nHost: x\r\nx-api-key: ${key}\r\ncontent-length: ${MB32}\r\n\r\n{`));
      s.on("error", () => {});
      return s;
    });
    await new Promise((r) => setTimeout(r, 500));
    const others = [await post(small, tokens[7]).status, await post(real, tokens[6]).status];
    ok(others.join() === "200,200", `six runs announce 32 MB and send one byte: the others' calls go, a big one too (${others.join()})`);
    for (const s of idle) s.destroy();
    const blocked = Math.max(0, ...[...said.matchAll(/BLOCKED (\d+)/g)].map((m) => Number(m[1])));
    ok(exit === null && blocked < 2000, `the process is alive, its longest pause ${blocked} ms`);
  }
  child.kill();
  sink.close();
}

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
