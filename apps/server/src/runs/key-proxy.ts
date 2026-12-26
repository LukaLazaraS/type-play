// The key proxy (AGENT_AUTH=api). The game agent's Claude Code is pointed at this proxy
// (ANTHROPIC_BASE_URL) with a run token as its "API key"; the proxy swaps in our real key and
// forwards to Anthropic. So the key is never in the agent's environment, files or shell: it lives
// only in this process (on the live server: the api container, which agent runs can't enter).
// A run token works only while its run lasts, only for the Messages API, only for the run's model
// family plus Haiku (genre pick, player message, Claude Code's own small calls), a few requests at a
// time. That bounds what a prompt-injected agent could spend by calling the proxy itself.
// Every answer that passes through is metered: the `usage` of a JSON answer, or the message_start /
// message_delta events of a stream, priced per family (credits/prices.ts). The run's charge is the
// larger of what the agent reports about itself and this count (runs.service.ts), so model calls
// the agent's shell makes on its own are paid for too.
// An error answer is read whole before it is passed on: one that says the Anthropic account is out of money (the monthly
// spend cap's 429, a low balance's 400) trips the spend stop (spend-guard.ts) and reaches the agent as a 400 it won't retry.
// A dollar limit per run (security review 11-30, "Left" 1): each token carries `maxUsd` (runs.service `limitOf`: the
// run's hold × RUN_LIMIT_HOLDS, or what the user has left, the smaller); a call once the metered cost has reached it is
// refused with a 400 Claude Code won't retry (CREDIT_LIMIT_FOR_AGENT), is never forwarded and costs nothing, and the run
// is told (`onLimit`) so it stops. An answer cut before its end (a Stop, a lost connection, or a caller doing it on purpose)
// is metered by the figures and text that came. The limit counts its whole reserve when the run cut it (launch check 12-25),
// and what is known of it when Anthropic or the network did (12-26; `cutByRun`). Calls in flight can each pass the limit after its check; see `reserveUsd` for the bound.
import { randomBytes } from "node:crypto";
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { StringDecoder } from "node:string_decoder";
import { Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { addUsage, NO_USAGE, usageCostUsd, type TokenUsage } from "../credits/prices.js";
import { config } from "../env.js";
import { outOfMoney, PAUSED_FOR_AGENT, SpendGuard } from "./spend-guard.js";

export type ModelFamily = "haiku" | "sonnet" | "opus";

interface Grant {
  label: string;
  families: Set<ModelFamily>;
  expires: number;
  inFlight: number;
  requests: number;
  /** Every answered call's tokens and their cost at list prices. */
  usage: TokenUsage;
  costUsd: number;
  /** What the answers cut before their end may have cost past costUsd: counted at the limit, never charged. */
  cutUsd: number;
  /** The run's dollar limit (Infinity: none); `setMaxUsd` moves it. */
  maxUsd: number;
  /** Bytes of its request bodies held now (MAX_BODY at most). */
  heldBytes: number;
  /** The worst case of the calls in flight now (reserveUsd each), released as each one ends. */
  reservedUsd: number;
  /** Reads the limit again (the user's credits now) before a call is refused at it: credits bought, or another run of
   * theirs ended, since it was set. At most once per LIMIT_REFRESH_MS. */
  refresh?: () => Promise<number>;
  refreshing: Promise<void> | null;
  refreshedAt: number;
  /** Told once, at the first call refused at the limit. */
  onLimit?: () => void;
  limited: boolean;
}

/** A run's limit and what to do at it (KeyProxy.issue). */
export interface RunLimit {
  maxUsd: number;
  refresh?: () => Promise<number>;
  onLimit?: () => void;
}

/** What the agent gets back at the limit: a 400 invalid_request_error, which Claude Code does not retry (as the spend
 * stop's PAUSED_FOR_AGENT). The player reads runs.service FAILED_TEXT.limit. */
export const CREDIT_LIMIT_FOR_AGENT = "TypePlay: this run reached its credit limit. Stop working on this game.";
const LIMIT_REFRESH_MS = 5_000;
/** max_tokens when a body names none (Claude Code always does; the API requires it). */
const DEFAULT_MAX_TOKENS = 64_000;

/**
 * The worst a call may cost before it is answered, for the in-flight bound: its max_tokens at the family's output price,
 * plus its body as input at the cache-write price (the dearest input; one token per 3 bytes of JSON, more than real text
 * gives; Haiku's 5x past 100K applied by usageCostUsd). count_tokens is free: 0.
 * The bound: a call is let through only while the metered cost plus every other in-flight call's reserve plus its own
 * stays within the limit; otherwise, with other calls in flight, it gets a 429 that Claude Code retries a moment later
 * (fewer calls at once near the limit). A call with none other in flight always goes while the cost is under the limit.
 * So a run ends at most one call past its limit (that call's reserve; Opus with 32K max_tokens and a 600 KB body: about
 * $1.6), the limit being checked between calls as hosted runners' per-run spend limits are.
 */
export function reserveUsd(family: ModelFamily, bodyBytes: number, maxTokens: unknown, countTokens = false): number {
  if (countTokens) return 0;
  const out = typeof maxTokens === "number" && Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : DEFAULT_MAX_TOKENS;
  return usageCostUsd(family, { input: 0, output: out, cacheWrite: Math.ceil(bodyBytes / 3), cacheRead: 0 });
}

/** An answer held up this long in all, because the run didn't read it, may have been cut for that. */
const HELD_MS = 10_000;
/** An answer in one piece (no stream) that takes this long may be cut for that: nothing is sent while it is made. */
const SILENT_MS = 5 * 60_000;

/**
 * Whether a run may have caused a cut on the way to Anthropic (its own closing of the connection always is its cut): it
 * read so slowly that the answer had to wait, or it asked for a long answer in one piece. Everything else (Anthropic
 * overloaded, the network) a run can't cause: an answer that streams keeps sending, a ping when there is nothing else.
 */
export const cutByRun = (stream: boolean, tookMs: number, heldMs: number) => heldMs > HELD_MS || (!stream && tookMs >= SILENT_MS);

/** What a run's model calls added up to (KeyProxy.usageOf). */
export interface RunUsage {
  requests: number;
  usage: TokenUsage;
  costUsd: number;
}

const PATHS = /^\/v1\/messages(\/count_tokens)?(\?[^#]*)?$/;
/** Claude Code calls the model one turn at a time (plus a small background call now and then). */
const MAX_IN_FLIGHT = 4;
/** Our longest builds take ~100 turns (two Haiku sessions of up to 50); this is a runaway stop. */
const MAX_REQUESTS = 1000;
/** One body, as the Messages API itself takes at most 32 MB; also what one run's bodies may hold in memory together. */
const MAX_BODY = 32 << 20;
/** What the bodies of every run may hold together, from their first byte until they are sent on (the api container has 1 GB,
 * its heap ~512 MB, which buffers are outside of; a body being parsed takes a few times its size more, one at a time). */
const MAX_HELD = 192 << 20;
/** JSON values in one body (launch check 12-25): 32 MB of `{},` is 11 million objects, which ran the API out of heap. The
 * longest of 1,508 Claude Code sessions on Luka's PC has under 13,000, a build fewer; a big body is big by its texts
 * and pictures. */
const MAX_VALUES = 200_000;
/** A body arrives from the same machine: seconds. Past this Node ends the request (408), so a stalled one holds no memory. */
const BODY_MS = 60_000;
/** An answer is metered from at most this much of its body (a message with its usage is far smaller). */
const METER_MAX = 8 << 20;
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "host"]);

/** Tools Anthropic runs on its side: web search and web fetch reach the internet for the caller, code execution and an
 * MCP server run things elsewhere, and none is metered by tokens alone. The game agent has only its own 7 tools
 * (packages/agent/tools/isolated.mjs), so a request that names one came from the agent's shell, not from Claude Code. */
const SERVER_TOOL = /^(web_search|web_fetch|code_execution|mcp_toolset)/;

/** Pictures and documents whose bytes are in the body itself. An address ("url") or a stored file ("file") is a few bytes
 * for up to a million tokens, so nothing would be reserved for it, and Anthropic would fetch the address for the run. */
const SENT_WHOLE = new Set(["base64", "text", "content"]);

/** The type of the first source that isn't sent whole: in a message, a tool's result, a document's own content or the system
 * prompt. A list and no recursion, so a deeply nested body can't run out of stack; MAX_VALUES bounds the list. */
function sourceElsewhere(b: { messages?: unknown; system?: unknown }): string | null {
  const left: unknown[] = [b.messages, b.system];
  while (left.length) {
    const v = left.pop();
    if (!v || typeof v !== "object") continue;
    if (Array.isArray(v)) {
      for (const x of v) left.push(x);
      continue;
    }
    const { content, source } = v as { content?: unknown; source?: unknown };
    left.push(content);
    if (!source || typeof source !== "object") continue; // a search result's source is a plain text
    const { type, content: inside } = source as { type?: unknown; content?: unknown };
    if (!SENT_WHOLE.has(type as string)) return `source ${String(type).slice(0, 20)}`;
    left.push(inside);
  }
  return null;
}

/** Why a run's request body asks for more than a game build needs (null when it doesn't): a server tool, an MCP server,
 * a container or a picture or document that isn't in the body (the runner has no internet; these would be its way out), or
 * fast mode (twice the price, metered at list). */
export function refusedFeature(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { tools?: unknown; mcp_servers?: unknown; container?: unknown; speed?: unknown; messages?: unknown; system?: unknown };
  if (b.mcp_servers !== undefined) return "mcp_servers";
  if (b.container !== undefined) return "container";
  if (b.speed !== undefined && b.speed !== "standard") return `speed ${String(b.speed).slice(0, 20)}`;
  if (Array.isArray(b.tools)) {
    for (const t of b.tools) {
      const type = t && typeof t === "object" ? (t as { type?: unknown }).type : undefined;
      if (typeof type === "string" && SERVER_TOOL.test(type)) return `tool ${type.slice(0, 40)}`;
    }
  }
  return sourceElsewhere(b);
}

const familyOf = (model: unknown): ModelFamily | null =>
  (typeof model === "string" ? /claude-(opus|sonnet|haiku)/i.exec(model)?.[1]?.toLowerCase() : null) as ModelFamily | null;

function error(res: ServerResponse, status: number, type: string, message: string) {
  if (res.headersSent) return void res.destroy();
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ type: "error", error: { type, message } }));
}

/** The body, or why not: "large" (over MAX_BODY) or "busy" (`hold` had no room for more bytes). What still arrives after a
 * refusal is read and dropped, so the caller gets the answer and not a cut connection. */
function readBody(req: IncomingMessage, hold: (bytes: number) => boolean): Promise<Buffer | "large" | "busy"> {
  return new Promise((resolve) => {
    let chunks: Buffer[] = [];
    let size = 0;
    let held = 0;
    let over = false;
    const refuse = (why: "large" | "busy") => {
      over = true;
      chunks = [];
      resolve(why);
    };
    const need = (bytes: number) => {
      if (bytes > MAX_BODY) return refuse("large");
      if (bytes <= held) return;
      if (hold(bytes - held)) held = bytes;
      else refuse("busy");
    };
    // Only what has come is held: a size that is announced and never sent would keep every run's calls out (12-26).
    if (Number(req.headers["content-length"]) > MAX_BODY) refuse("large");
    req.on("data", (c: Buffer) => {
      if (over) return;
      size += c.length;
      need(size);
      if (!over) chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    // A cut connection: nobody is left to answer.
    req.on("error", () => refuse("busy"));
  });
}

/** Whether a JSON text has more than `max` values, read off its bytes without parsing it: each value but the first follows a
 * comma, a colon or an opening bracket, counted outside its texts (game code is full of all three). */
export function tooManyValues(body: Buffer, max = MAX_VALUES): boolean {
  let n = 0;
  let text = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (text) {
      if (c === 0x5c) i++; // a backslash: the next letter is part of the text, a quote too
      else if (c === 0x22) text = false;
    } else if (c === 0x22) text = true;
    else if ((c === 0x2c || c === 0x3a || c === 0x5b || c === 0x7b) && ++n > max) return true;
  }
  return false;
}

/** What the proxy needs of a body; null when it is not JSON. The parsed body itself (as big again) is not kept. */
function readFields(body: Buffer): { model: unknown; maxTokens: unknown; stream: boolean; refused: string | null } | null {
  try {
    const p = JSON.parse(body.toString("utf8")) as { model?: unknown; max_tokens?: unknown; stream?: unknown } | null;
    return { model: p?.model, maxTokens: p?.max_tokens, stream: p?.stream === true, refused: refusedFeature(p) };
  } catch {
    return null;
  }
}

/** The API's usage object (a JSON answer's `usage`, a stream's message_start / message_delta). */
interface ApiUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

/** Reads the usage out of one answer as it streams through: tokens only, nothing is kept. */
class ResponseMeter {
  private readonly dec = new StringDecoder("utf8");
  private text = "";
  private bytes = 0;
  /** Letters of the answer that came (its text, code and thinking). */
  private letters = 0;
  /** The same in bytes, with the signature that stands for thinking not shown. */
  private written = 0;
  /** The answer's last figures came: a JSON answer's usage, a stream's message_delta. */
  complete = false;
  private usage: ApiUsage | null = null;

  constructor(private readonly stream: boolean) {}

  feed(chunk: Buffer) {
    if (this.bytes > METER_MAX) return;
    this.bytes += chunk.length;
    this.text += this.dec.write(chunk);
    if (this.stream) this.drainEvents();
  }

  /** The answer's tokens, or null when it carried no usage. A cut stream's output is what came of it, at 4 letters a token. */
  end(): TokenUsage | null {
    this.text += this.dec.end();
    if (this.stream) this.drainEvents(true);
    else this.takeJson(this.text);
    const u = this.usage;
    if (!u) return null;
    const output = Math.max(u.output_tokens ?? 0, this.complete ? 0 : Math.ceil(this.letters / 4));
    return { input: u.input_tokens ?? 0, output, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 };
  }

  /** The most tokens the answer that came can be: one per 2 bytes (real text has 3 to 4 to a token). */
  most(): number {
    return Math.ceil((this.stream ? this.written : this.bytes) / 2);
  }

  /** Server-sent events: `data: {...}` blocks separated by a blank line. */
  private drainEvents(final = false) {
    for (;;) {
      const cut = this.text.indexOf("\n\n");
      if (cut < 0) {
        if (final && this.text.trim()) this.takeEvent(this.text);
        return;
      }
      this.takeEvent(this.text.slice(0, cut));
      this.text = this.text.slice(cut + 2);
    }
  }

  private takeEvent(block: string) {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("\n");
    if (data) this.takeJson(data);
  }

  private takeJson(text: string) {
    let e: { type?: string; usage?: ApiUsage; message?: { usage?: ApiUsage }; delta?: { text?: string; partial_json?: string; thinking?: string; signature?: string } };
    try {
      e = JSON.parse(text);
    } catch {
      return;
    }
    // message_start carries the input side (and the first output tokens); each message_delta the
    // output total so far (newer API versions repeat the input fields there too). A plain JSON
    // answer carries everything at once. Later figures replace earlier ones, field by field.
    if (e.type === "content_block_delta") {
      const came = e.delta?.text ?? e.delta?.partial_json ?? e.delta?.thinking ?? "";
      this.letters += came.length;
      this.written += Buffer.byteLength(came) + (e.delta?.signature?.length ?? 0);
    }
    const u = e.type === "message_start" ? e.message?.usage : e.usage;
    if (!u || typeof u !== "object") return;
    if (e.type !== "message_start" && typeof u.output_tokens === "number") this.complete = true;
    this.usage = { ...(this.usage ?? {}) };
    for (const k of ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"] as const) {
      if (typeof u[k] === "number") this.usage[k] = u[k];
    }
  }
}

@Injectable()
export class KeyProxy implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("key-proxy");
  private readonly grants = new Map<string, Grant>();
  private server: Server | null = null;
  /** Bytes of request bodies held now, every run's (MAX_HELD at most). */
  private heldBytes = 0;

  constructor(@Optional() private readonly spend?: SpendGuard) {}

  get enabled() {
    // FAKE_METER (tests only, env.ts): fake runs go through the proxy too, so the e2e can check what it meters.
    return config.agentAuth === "api" && (!config.agentFake || config.fakeMeter);
  }

  async onModuleInit() {
    if (!this.enabled) return;
    await this.listen();
    this.log.log(`key proxy on ${config.keyProxy.host}:${config.keyProxy.port} → ${config.keyProxy.upstream}; agents use ${config.keyProxy.url}`);
  }

  /** Starts the proxy server (tests call this directly). */
  async listen(port = config.keyProxy.port, host = config.keyProxy.host): Promise<number> {
    const server = createServer({ requestTimeout: BODY_MS }, (req, res) => void this.handle(req, res).catch(() => error(res, 500, "api_error", "proxy error")));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => resolve());
    });
    this.server = server;
    const addr = server.address();
    return typeof addr === "object" && addr ? addr.port : port;
  }

  onModuleDestroy() {
    this.server?.close();
    this.server?.closeAllConnections();
  }

  /** A token for one run, valid until revoked or `minutes` have passed; `limit`: its dollar limit (none: no limit). */
  issue(label: string, family: ModelFamily, minutes: number, limit?: RunLimit): string {
    const token = "tp-run-" + randomBytes(24).toString("base64url");
    this.grants.set(token, {
      label,
      families: new Set([family, "haiku"]),
      expires: Date.now() + minutes * 60_000,
      inFlight: 0,
      requests: 0,
      usage: NO_USAGE,
      costUsd: 0,
      cutUsd: 0,
      maxUsd: limit?.maxUsd ?? Infinity,
      heldBytes: 0,
      reservedUsd: 0,
      refresh: limit?.refresh,
      refreshing: null,
      refreshedAt: 0,
      onLimit: limit?.onLimit,
      limited: false,
    });
    return token;
  }

  /** Moves a run's dollar limit (its hold or the user's credits changed); calls refused at the old one go again. */
  setMaxUsd(token: string, usd: number) {
    const g = this.grants.get(token);
    if (g && !Number.isNaN(usd)) g.maxUsd = Math.max(0, usd);
  }

  /** The run's limit read again (the user's credits now), at most once per LIMIT_REFRESH_MS; never throws. */
  private async refreshLimit(g: Grant) {
    if (!g.refresh) return;
    if (!g.refreshing && Date.now() - g.refreshedAt >= LIMIT_REFRESH_MS) {
      g.refreshedAt = Date.now();
      g.refreshing = g
        .refresh()
        .then((usd) => {
          if (!Number.isNaN(usd)) g.maxUsd = Math.max(0, usd);
        })
        .catch((e) => this.log.warn(`${g.label}: limit not read again: ${e}`))
        .finally(() => (g.refreshing = null));
    }
    await g.refreshing;
  }

  /** What the run's model calls have cost so far (null for a token this proxy doesn't know). */
  usageOf(token: string): RunUsage | null {
    const g = this.grants.get(token);
    return g ? { requests: g.requests, usage: g.usage, costUsd: g.costUsd } : null;
  }

  /**
   * A stopped run's calls still going: no new one starts, and this waits until the ones cut off by the Stop are counted
   * (their connections close as the agent is killed), so `usageOf` right after it says what the run really used. At most
   * `ms`: a Stop never hangs on a connection that doesn't close.
   */
  async drain(token: string, ms = 3_000): Promise<void> {
    const g = this.grants.get(token);
    if (!g) return;
    g.expires = 0;
    for (const end = Date.now() + ms; g.inFlight > 0 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 25));
    if (g.inFlight > 0) this.log.warn(`${g.label}: ${g.inFlight} model call(s) still open ${ms} ms after its Stop, counted as far as known`);
  }

  revoke(token: string) {
    const g = this.grants.get(token);
    if (g) this.log.log(`${g.label}: ${g.requests} model request(s), $${g.costUsd.toFixed(4)} metered`);
    this.grants.delete(token);
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const token = (req.headers["x-api-key"] as string | undefined) ?? bearer ?? "";
    const grant = this.grants.get(token);
    if (!grant || grant.expires < Date.now()) return error(res, 401, "authentication_error", "This run's key is not valid (the run has ended).");
    const url = req.url ?? "/";
    if (req.method !== "POST" || !PATHS.test(url)) {
      this.log.warn(`${grant.label}: blocked ${req.method} ${url.split("?")[0]}`);
      return error(res, 404, "not_found_error", "Not available through TypePlay's proxy.");
    }
    if (grant.inFlight >= MAX_IN_FLIGHT) return error(res, 429, "rate_limit_error", "Too many requests at once for this run.");
    if (grant.requests >= MAX_REQUESTS) return error(res, 429, "rate_limit_error", "This run has made too many requests.");
    // Counted before the body is read: requests whose bodies are still arriving count as in flight,
    // or the 4-at-once bound would let any number through at the same time.
    grant.requests++;
    grant.inFlight++;
    let released = false;
    let reserved = 0;
    let held = 0;
    const hold = (bytes: number) => {
      if (released || grant.heldBytes + bytes > MAX_BODY || this.heldBytes + bytes > MAX_HELD) return false;
      held += bytes;
      grant.heldBytes += bytes;
      this.heldBytes += bytes;
      return true;
    };
    const letGo = () => {
      grant.heldBytes -= held;
      this.heldBytes -= held;
      held = 0;
    };
    const release = () => {
      if (!released) {
        released = true;
        letGo();
        grant.inFlight--;
        grant.reservedUsd -= reserved;
      }
    };
    const refuse = (status: number, type: string, message: string) => {
      release();
      error(res, status, type, message);
    };
    const body = await readBody(req, hold);
    if (body === "large") return refuse(413, "request_too_large", "Request too large.");
    if (body === "busy") return refuse(429, "rate_limit_error", "Too many large requests at once; try again in a moment.");
    if (tooManyValues(body)) {
      this.log.warn(`${grant.label}: refused a body of ${body.length} bytes with more than ${MAX_VALUES} JSON values`);
      return refuse(413, "request_too_large", "Request too large: too many JSON values.");
    }
    const fields = readFields(body);
    if (!fields) return refuse(400, "invalid_request_error", "The body is not JSON.");
    const { model, maxTokens } = fields;
    if (fields.refused) {
      this.log.warn(`${grant.label}: refused ${fields.refused}`);
      return refuse(403, "permission_error", "That feature is not available through TypePlay's proxy.");
    }
    const family = familyOf(model);
    if (!family || !grant.families.has(family)) {
      this.log.warn(`${grant.label}: refused model ${String(model).slice(0, 60)}`);
      return refuse(403, "permission_error", "That model is not allowed for this run.");
    }
    // The run's dollar limit: at it, refused before anything goes upstream (read again first: credits bought meanwhile).
    const spent = () => grant.costUsd + grant.cutUsd;
    if (spent() >= grant.maxUsd) await this.refreshLimit(grant);
    if (spent() >= grant.maxUsd) {
      this.log.warn(`${grant.label}: refused at its limit ($${spent().toFixed(4)} of $${grant.maxUsd.toFixed(4)})`);
      if (!grant.limited) {
        grant.limited = true;
        grant.onLimit?.();
      }
      return refuse(400, "invalid_request_error", CREDIT_LIMIT_FOR_AGENT);
    }
    // In flight near the limit (reserveUsd): this one waits (a 429 Claude Code retries) while others could cross it.
    const reserve = reserveUsd(family, body.length, maxTokens, url.startsWith("/v1/messages/count_tokens"));
    if (grant.inFlight > 1 && spent() + grant.reservedUsd + reserve > grant.maxUsd) {
      return refuse(429, "rate_limit_error", "Too many requests at once near this run's credit limit; try again in a moment.");
    }
    reserved = reserve;
    grant.reservedUsd += reserve;
    const size = body.length;
    this.forward(url, req.headers, body, fields.stream, res, letGo, release, (u, cut) => {
      const usd = u ? usageCostUsd(family, u) : 0;
      if (u) grant.usage = addUsage(grant.usage, u);
      grant.costUsd += usd;
      if (!cut) return;
      // Cut on Anthropic's side: its input as metered (or what its body can be), and the most that the text that came can be.
      const input = u ?? { input: 0, cacheWrite: Math.ceil(size / 3), cacheRead: 0 };
      const known = usageCostUsd(family, { ...input, output: Math.max(u?.output ?? 0, cut.most) });
      grant.cutUsd += Math.max(0, (cut.byRun ? reserve : Math.min(reserve, known)) - usd);
    });
  }

  private forward(url: string, inHeaders: IncomingHttpHeaders, body: Buffer, stream: boolean, res: ServerResponse, sent: () => void, release: () => void, metered: (u: TokenUsage | null, cut: { byRun: boolean; most: number } | null) => void) {
    const began = Date.now();
    // How long the answer has waited for the run to read it.
    let heldMs = 0;
    let heldSince = 0;
    const byRun = () => cutByRun(stream, Date.now() - began, heldMs + (heldSince ? Date.now() - heldSince : 0));
    // Counted once per answer, a stream's too (its usage is the last figures its events carry, never a sum of them).
    let meter: ResponseMeter | null = null;
    let counted = false;
    const count = (byRun: boolean) => {
      if (counted) return;
      counted = true;
      const u = meter?.end() ?? null;
      metered(u, meter?.complete ? null : { byRun, most: meter?.most() ?? 0 });
    };
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(inHeaders)) {
      // No accept-encoding: the answer comes back plain, so its usage can be read as it passes.
      if (v === undefined || HOP.has(k) || k === "x-api-key" || k === "authorization" || k === "content-length" || k === "accept-encoding") continue;
      headers[k] = v;
    }
    headers["x-api-key"] = config.anthropicApiKey;
    headers["content-length"] = String(body.length);
    const target = new URL(config.keyProxy.upstream + url);
    const send = target.protocol === "https:" ? httpsRequest : httpRequest;
    const up = send(target, { method: "POST", headers }, (upRes) => {
      const out: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(upRes.headers)) if (v !== undefined && !HOP.has(k)) out[k] = v;
      const status = upRes.statusCode ?? 502;
      const ok = status >= 200 && status < 300;
      if (!ok) counted = true; // an error answer costs nothing
      if (status >= 400) {
        // An error answer is small: read it whole, then pass it on, unless it says the account is out of money.
        const chunks: Buffer[] = [];
        let size = 0;
        upRes.on("data", (c: Buffer) => {
          size += c.length;
          if (size <= METER_MAX) chunks.push(c);
        });
        upRes.on("end", () => {
          const body = Buffer.concat(chunks);
          const broke = outOfMoney(status, body.toString("utf8"));
          if (broke && this.spend) {
            this.log.error(`upstream ${status}: out of money (${broke})`);
            this.spend.trip(broke);
            release();
            return error(res, 400, "invalid_request_error", PAUSED_FOR_AGENT);
          }
          delete out["content-length"];
          res.writeHead(status, { ...out, "content-length": String(body.length) });
          res.end(body);
        });
        upRes.on("close", release);
        return;
      }
      res.writeHead(status, out);
      if (ok) {
        this.spend?.ok();
        const m = (meter = new ResponseMeter(/text\/event-stream/i.test(String(upRes.headers["content-type"] ?? ""))));
        upRes.on("data", (c: Buffer) => m.feed(c));
      }
      upRes.on("pause", () => (heldSince ||= Date.now()));
      res.on("drain", () => {
        if (heldSince) heldMs += Date.now() - heldSince;
        heldSince = 0;
      });
      upRes.pipe(res);
      upRes.on("end", () => count(byRun()));
      upRes.on("close", () => {
        count(byRun());
        release();
        // Cut on Anthropic's side: the agent must see it, or it waits for the rest for ever.
        if (!upRes.complete) res.destroy();
      });
    });
    up.on("finish", sent);
    up.setTimeout(15 * 60_000, () => up.destroy(new Error("upstream timeout")));
    up.on("error", (e) => {
      // No answer came: nothing is known of it (once one has begun, `close` above counts it).
      if (!meter && byRun()) count(true);
      if (!meter) counted = true;
      release();
      this.log.warn(`upstream: ${e.message}`);
      error(res, 502, "api_error", "Could not reach the model API.");
    });
    // The agent stopped (run cancelled): stop the upstream call too.
    res.on("close", () => {
      if (!res.writableFinished) {
        // Sent and not answered yet: its input may be billed all the same.
        if (up.writableFinished) count(true);
        up.destroy();
      }
      release();
    });
    up.end(body);
  }
}
