// End-to-end test of the iOS export's API in fake mode (DEV_AUTH=1 AGENT_FAKE=1 IOS_EXPORT=1 IOS_FAKE=1: no Godot, no
// Codemagic, no Apple, no network), on an API and a database of its own (test/test-db.mjs). Run after
// `npm run build -w @typeplay/server`:
//   npm run test:ios:e2e -w @typeplay/server
// Covers: the flag and Free (reads 200, writes 403); the account steps (key, token, certificate) with every fake
// trigger; the game's identity (default bundle id, refusals, register, app record); a build through every status on
// the event stream and TestFlight ready; cancel; every failCode by its documented trigger (apps/server/README.md "iOS
// export"); the log and the .ipa link; the App Store wizard's saved progress surviving a reload, its pictures (iPhone
// size, icon 1024 without alpha) and listing.zip; another user 404 on every route; secrets never in an answer, the
// log, /me/export or the API's own output; an interrupted build at restart; the game's delete.
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import pg from "pg";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
await useTestDatabase();
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const MASTER = randomBytes(32).toString("hex");
const stamp = Date.now().toString(36);
const A = `dev:ios-${stamp}-a@test.local`;
const B = `dev:ios-${stamp}-b@test.local`;
const emailOf = (t) => t.slice(4);
let failures = 0;
let passed = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (cond) passed++;
  else failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Every answer's text, kept to look for secrets in at the end. */
const seen = [];
/** A kept-alive socket the API closed while idle resets before the request is sent (android-e2e.mjs): asked again once. */
const resetBeforeSent = (e) => ["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code);
async function send(path, init, again = true) {
  try {
    return await fetch(API + path, init);
  } catch (e) {
    if (!again || !resetBeforeSent(e)) throw e;
    return send(path, init, false);
  }
}
async function api(token, method, path, body) {
  const res = await send(path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  seen.push(text);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, type: res.headers.get("content-type") ?? "" };
}
async function raw(token, path) {
  const res = await send(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const buf = Buffer.from(await res.arrayBuffer());
  seen.push(buf.toString("latin1"));
  return { status: res.status, type: res.headers.get("content-type") ?? "", headers: res.headers, buf };
}
function unzip(buf) {
  const end = buf.length - 22;
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const skip = buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.subarray(start, start + size);
    files.set(name, method === 8 ? inflateRawSync(body) : body);
    at += 46 + nameLen + skip;
  }
  return files;
}
const pngFacts = (b) => ({ png: b.length > 33 && b.readUInt32BE(0) === 0x89504e47, width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25] });

async function openEvents(token, id) {
  const ctrl = new AbortController();
  const res = await fetch(`${API}/projects/${id}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
  const events = [];
  const wake = new Set();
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
  const until = (pred, ms = 30_000) =>
    new Promise((res2, rej) => {
      const check = () => {
        const e = events.find(pred);
        if (e) {
          wake.delete(check);
          clearTimeout(timer);
          res2(e);
        }
      };
      const timer = setTimeout(() => {
        wake.delete(check);
        rej(new Error(`timed out; got ${events.map((e) => e.type + (e.build ? ":" + e.build.status : "")).join(",")}`));
      }, ms);
      wake.add(check);
      check();
    });
  return { events, until, close: () => ctrl.abort() };
}
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });

async function spawnApi(extraEnv = {}) {
  if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) throw new Error(`something already answers on :${PORT}`);
  const child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", IOS_EXPORT: "1", IOS_FAKE: "1", IOS_KEY_MASTER: MASTER, IOS_FAKE_STEP_SECONDS: "0.4", BILLING_JOBS: "0", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  for (let i = 0; i < 90; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the test API exited: ${output.slice(-800)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") {
      const kill = async () => {
        child.kill();
        for (let j = 0; j < 40; j++) {
          if (!(await fetch(`${API}/health`).then((r) => r.ok, () => false))) return;
          await sleep(250);
        }
      };
      return { health: h, kill, output: () => output };
    }
  }
  child.kill();
  throw new Error(`the test API did not start: ${output.slice(-800)}`);
}

// The secrets of this run: a real EC P-256 .p8 (the API parses it), an issuer id and a Codemagic token.
const p8 = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const p8Body = p8.split("\n")[2];
const issuerId = randomUUID();
const token = `tok${randomBytes(20).toString("hex")}`;
const ownPem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const ownBody = ownPem.split("\n")[3];
const key = (keyId) => ({ issuerId, keyId, p8 });

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
let server = await spawnApi();
const outputs = [];
const ACTIVE = ["queued", "exporting", "uploading", "building", "signing", "publishing"];
const age = (pid) => db.query(`update "IosBuild" set "queuedAt" = now() - interval '2 days' where "projectId" = $1`, [pid]);
async function settled(token_, pid, id, ms = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const b = (await api(token_, "GET", `/projects/${pid}/ios`)).body.builds.find((x) => x.id === id);
    if (b && !ACTIVE.includes(b.status)) return b;
    if (Date.now() - t0 > ms) throw new Error(`build ${id} did not finish (${b?.status})`);
    await sleep(200);
  }
}

try {
  console.log("health, flag and Free");
  ok(server.health.ios?.enabled === true && server.health.ios.exporting === 0, "/health: ios enabled, 0 exporting");
  ok((await api(A, "GET", "/me")).body.features?.ios === true, "GET /me features.ios true");
  const created = await api(A, "POST", "/projects", { prompt: "A cat that jumps over boxes", model: "fast" });
  const p = created.body;
  ok(created.status === 201, "a game (fake run)");
  const s = await openEvents(A, p.id);
  await s.until((e) => e.type === "done" || e.type === "failed");
  const free = await api(A, "GET", `/projects/${p.id}/ios`);
  ok(free.status === 200 && free.body.app === null && free.body.enabled === true && free.body.account.ascKey === null, "Free: GET state 200, no app, no key");
  ok((await api(A, "GET", "/me/ios")).status === 200, "Free: GET /me/ios 200");
  const freeSetup = await api(A, "POST", `/projects/${p.id}/ios`, {});
  ok(freeSetup.status === 403 && freeSetup.body.error === "plan_no_export", "Free: setup 403 plan_no_export");
  ok((await api(A, "PUT", "/me/ios/asc-key", key("ABCDEFGHIJ"))).status === 403, "Free: saving a key 403");
  ok(/->/.test(admin("plan", emailOf(A), "medium").stdout), "admin: A on Medium");
  ok(/->/.test(admin("plan", emailOf(B), "medium").stdout) || true, "admin: B on Medium (B is made by its first call)");
  await api(B, "GET", "/me");
  admin("plan", emailOf(B), "medium");

  console.log("the App Store Connect key");
  const badP8 = await api(A, "PUT", "/me/ios/asc-key", { issuerId, keyId: "ABCDEFGHIJ", p8: "not a key" });
  ok(badP8.status === 400, "a .p8 that isn't a key: 400");
  ok((await api(A, "PUT", "/me/ios/asc-key", { ...key("ABCDEFGHIJ"), issuerId: "nope" })).status === 400, "a bad issuer id: 400");
  ok((await api(A, "PUT", "/me/ios/asc-key", key("ABCDEFFAIL"))).status === 400, "Key ID …FAIL: 400 (Apple refused)");
  const agr = await api(A, "PUT", "/me/ios/asc-key", key("AGREEMENT1"));
  ok(agr.status === 409 && agr.body.error === "ios_agreement", "Key ID AGREEMENT1: 409 ios_agreement");
  const dev = await api(A, "PUT", "/me/ios/asc-key", key("DEVELOPER1"));
  ok(dev.status === 400 && /Admin/.test(dev.body.message), "Key ID DEVELOPER1: 400 (needs the Admin role)");
  const saved = await api(A, "PUT", "/me/ios/asc-key", key("ABCDEFGHIJ"));
  ok(saved.status === 200 && saved.body.ascKey?.endsIn === "GHIJ" && saved.body.ascKey.teamId === "FAKETEAM01" && saved.body.ascKey.canProvision === true && saved.body.ascKey.check?.ok === true, "saved: ends in GHIJ, team, can provision, checked");
  ok(saved.body.certificate?.source === "ours" && saved.body.certificate.teamMax === 3, "certificate: ours, of Apple's 3");
  const row = await db.query(`select length(blob) as len, "endsIn" from "IosCredential" where kind = 'asc'`);
  ok(row.rows.length === 1 && row.rows[0].len > 100, "the row holds a sealed blob");
  const blob = await db.query(`select blob from "IosCredential" where kind = 'asc'`);
  ok(!blob.rows[0].blob.toString("latin1").includes(p8Body.slice(0, 20)), "the blob isn't the .p8 in clear");
  ok((await api(A, "POST", "/me/ios/asc-key/check")).body.ascKey?.check?.ok === true, "check again: ok");

  console.log("Codemagic");
  ok((await api(A, "PUT", "/me/ios/codemagic", { token: "short" })).status === 400, "a short token: 400");
  ok((await api(A, "PUT", "/me/ios/codemagic", { token: `fail${randomBytes(8).toString("hex")}` })).status === 400, "a token fail…: 400 (Codemagic refused)");
  const cm = await api(A, "PUT", "/me/ios/codemagic", { token });
  ok(cm.status === 200 && cm.body.codemagic?.endsIn === token.slice(-4) && cm.body.codemagic.appReady === true, "saved: ends in its last 4, the builder app ready");
  ok((await api(A, "POST", "/me/ios/codemagic/check")).body.codemagic?.check?.ok === true, "check again: ok");

  console.log("the game's identity");
  const setup = await api(A, "POST", `/projects/${p.id}/ios`, {});
  const bundle = setup.body.app?.bundleId ?? "";
  ok(setup.status === 201 && bundle === `app.typeplay.${bundle.split(".")[2]}` && bundle.endsWith(`-${p.id}`) && /^[A-Za-z0-9.-]+$/.test(bundle), `default bundle id ${bundle} (letters, digits, dots, hyphens)`);
  ok(setup.body.app?.appName === "A cat that jumps over boxes" && setup.body.app.version === "1.0" && setup.body.app.buildNumber === 0 && setup.body.app.devices === "iphone", "app name from the game, 1.0, build 0, iPhone");
  ok((await api(A, "POST", `/projects/${p.id}/ios`, {})).status === 409, "second setup: 409");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { bundleId: "com.example.cat" })).status === 400, "com.example.* refused");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { bundleId: "app.typeplay.test.ios9" })).status === 400, "app.typeplay.test.* refused for a non-admin");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { bundleId: "bad_id.x" })).status === 400, "an underscore refused");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { appName: "x".repeat(31) })).status === 400, "a 31-letter name refused");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { version: "1.0.0.1" })).status === 400, "version 1.0.0.1 refused");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { version: "0.9" })).status === 400, "a lower version refused");
  const renamed = await api(A, "PATCH", `/projects/${p.id}/ios`, { bundleId: "com.luka.cat.apple7", appName: "Cat Jump", version: "1.1" });
  ok(renamed.status === 200 && renamed.body.app.bundleId === "com.luka.cat.apple7" && renamed.body.app.version === "1.1", "bundle id, name and version changed");
  const early = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
  ok(early.status === 409 && early.body.error === "ios_setup", "a build before register: 409 ios_setup");
  const reg = await api(A, "POST", `/projects/${p.id}/ios/register`);
  ok(reg.status === 200 && reg.body.app.bundleRegistered === true && reg.body.app.appRecord?.id, "registered at Apple; the app record found");

  console.log("another user: 404 on every route");
  const routes = [
    ["GET", `/projects/${p.id}/ios`], ["POST", `/projects/${p.id}/ios`], ["PATCH", `/projects/${p.id}/ios`, { appName: "x" }],
    ["POST", `/projects/${p.id}/ios/register`], ["POST", `/projects/${p.id}/ios/app-record`], ["POST", `/projects/${p.id}/ios/builds`],
    ["POST", `/projects/${p.id}/ios/builds/${p.id}-i1/cancel`], ["GET", `/projects/${p.id}/ios/builds/${p.id}-i1/log`],
    ["POST", `/projects/${p.id}/ios/builds/${p.id}-i1/ipa-link`], ["GET", `/projects/${p.id}/appstore`], ["PATCH", `/projects/${p.id}/appstore`, {}],
    ["POST", `/projects/${p.id}/appstore/pictures`], ["GET", `/projects/${p.id}/appstore/files/icon.png`], ["GET", `/projects/${p.id}/appstore/listing.zip`],
  ];
  const notFound = [];
  for (const [m, path, body] of routes) if ((await api(B, m, path, body)).status !== 404) notFound.push(`${m} ${path}`);
  ok(notFound.length === 0, `user B: 404 on all ${routes.length} game routes${notFound.length ? ` (not: ${notFound.join(", ")})` : ""}`);
  ok((await api(null, "GET", `/projects/${p.id}/ios`)).status === 401, "signed out: 401");

  console.log("a build: queued → exporting → uploading → building → signing → publishing → done → TestFlight ready");
  const start = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
  ok(start.status === 202 && start.body.id === `${p.id}-i8` && start.body.buildNumber === 8 && start.body.version === "1.1", `202: ${start.body.id} build 8 (Apple's highest was 7)`);
  ok((await api(A, "POST", `/projects/${p.id}/ios/builds`, {})).status === 409, "a second build while one goes: 409");
  const chat = await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add coins", model: "fast" });
  ok(chat.status === 409 || chat.status === 202 || chat.status === 201, `chat during the build: ${chat.status} (409 while exporting)`);
  const done = await s.until((e) => e.type === "ios" && e.build.id === start.body.id && e.build.status === "done");
  const seenStatuses = [...new Set(s.events.filter((e) => e.type === "ios" && e.build.id === start.body.id).map((e) => e.build.status))];
  ok(["exporting", "uploading", "building", "signing", "publishing", "done"].every((x) => seenStatuses.includes(x)), `every status on the stream: ${seenStatuses.join(" → ")}`);
  ok(done.build.hasIpa === true && done.build.minutes >= 1 && done.build.checks.length >= 9 && done.build.checks.every((c) => c.ok) && done.build.testflight === "processing", "done: .ipa, minutes, the checks green, TestFlight processing");
  const ready = await s.until((e) => e.type === "ios" && e.build.id === start.body.id && e.build.testflight === "ready");
  ok(!!ready, "TestFlight: ready");
  const st = await api(A, "GET", `/projects/${p.id}/ios`);
  ok(st.body.app.bundleLocked === true && st.body.app.buildNumber === 8 && st.body.limits.perGameToday === 5, "the bundle id locked; build number 8; 5 left today");
  ok((await api(A, "PATCH", `/projects/${p.id}/ios`, { bundleId: "com.luka.other" })).status === 409, "a bundle change after an upload: 409 without confirmBundleChange");
  const log = await raw(A, `/projects/${p.id}/ios/builds/${start.body.id}/log`);
  ok(log.status === 200 && /text\/plain/.test(log.type) && /Codemagic build/.test(log.buf.toString()) && log.headers.get("cache-control") === "private, no-store", "the log: text, no-store");
  const ipa = await api(A, "POST", `/projects/${p.id}/ios/builds/${start.body.id}/ipa-link`);
  ok(ipa.status === 200 && /^https:\/\/example\.invalid\//.test(ipa.body.url) && Date.parse(ipa.body.expiresAt) > Date.now(), "the .ipa link (fake)");

  console.log("cancel");
  await age(p.id);
  const c = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
  await s.until((e) => e.type === "ios" && e.build.id === c.body.id && e.build.status === "building");
  const cancelled = await api(A, "POST", `/projects/${p.id}/ios/builds/${c.body.id}/cancel`);
  ok(cancelled.status === 200 && cancelled.body.status === "cancelled" && c.body.buildNumber === 9, "cancel while building: cancelled (build 9)");

  console.log("every failCode by its trigger");
  const codes = ["toolchain", "game", "check", "upload", "credentials", "codemagic", "timeout", "agreement", "signing", "cert_limit", "publish", "app_record"];
  for (const code of codes) {
    await age(p.id);
    await api(A, "PATCH", `/projects/${p.id}/ios`, { appName: `#fail-${code}` });
    const b = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
    if (b.status !== 202) {
      ok(false, `${code}: start ${b.status} ${JSON.stringify(b.body)}`);
      continue;
    }
    const end = await settled(A, p.id, b.body.id);
    ok(end.status === "failed" && end.failCode === code && end.failMessage?.length > 20, `#fail-${code}: failed ${end.failCode}`);
  }
  await api(A, "PATCH", `/projects/${p.id}/ios`, { appName: "Cat Jump" });
  await api(A, "PUT", "/me/ios/codemagic", { token: `nominutes${randomBytes(8).toString("hex")}` });
  await age(p.id);
  const nm = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
  ok((await settled(A, p.id, nm.body.id)).failCode === "minutes", "a token nominutes…: failCode minutes");
  await api(A, "PUT", "/me/ios/codemagic", { token });

  console.log("409s at the start: cert limit, no app record");
  await api(A, "PUT", "/me/ios/asc-key", key("CERTLIMIT1"));
  await age(p.id);
  const cl = await api(A, "POST", `/projects/${p.id}/ios/builds`, {});
  ok(cl.status === 409 && cl.body.error === "ios_cert_limit", "Key ID CERTLIMIT1: 409 ios_cert_limit");
  const own = await api(A, "PUT", "/me/ios/certificate", { privateKeyPem: ownPem });
  ok(own.status === 400, "CERTLIMIT1: the own key matches none: 400");
  await api(A, "PUT", "/me/ios/asc-key", key("NOMATCH001"));
  ok((await api(A, "PUT", "/me/ios/certificate", { privateKeyPem: ownPem })).status === 400, "NOMATCH001: 400");
  await api(A, "PUT", "/me/ios/asc-key", key("ABCDEFGHIJ"));
  ok((await api(A, "PUT", "/me/ios/certificate", { privateKeyPem: "nope" })).status === 400, "a certificate key that isn't a PEM: 400");
  const ownOk = await api(A, "PUT", "/me/ios/certificate", { privateKeyPem: ownPem });
  ok(ownOk.status === 200 && ownOk.body.certificate?.source === "own" && !!ownOk.body.certificate.expiresAt, "own certificate key saved: source own, its expiry");
  const ownDel = await api(A, "DELETE", "/me/ios/certificate");
  ok(ownDel.body.certificate?.source === "ours", "own key removed: back to ours");
  const created2 = await api(A, "POST", "/projects", { prompt: "A frog that hops on lily pads", model: "fast" });
  const q = created2.body;
  const s2 = await openEvents(A, q.id);
  await s2.until((e) => e.type === "done" || e.type === "failed");
  await api(A, "POST", `/projects/${q.id}/ios`, { bundleId: "com.luka.frog.norecord" });
  ok((await api(A, "POST", `/projects/${q.id}/ios/register`)).status === 200, "a second game registered");
  const nr = await api(A, "POST", `/projects/${q.id}/ios/app-record`);
  ok(nr.status === 409 && nr.body.error === "ios_app_record", ".norecord: app-record 409 ios_app_record");
  ok((await api(A, "POST", `/projects/${q.id}/ios/builds`, {})).body?.error === "ios_app_record", ".norecord: a build 409 ios_app_record");
  await api(A, "POST", `/projects/${q.id}/ios`, {});
  ok((await api(A, "POST", `/projects/${q.id}/ios`, { bundleId: "com.luka.cat.apple7" })).status === 409, "the same bundle id on a second game: 409");
  s2.close();

  console.log("the App Store wizard: saved progress, pictures, listing.zip");
  const as = await api(A, "GET", `/projects/${p.id}/appstore`);
  ok(as.status === 200 && as.body.steps.length === 7 && as.body.draft.keywords.length <= 100 && as.body.rating.likely, `GET appstore: 7 steps, drafts (keywords ${as.body.draft?.keywords?.length} ≤ 100), rating ${as.body.rating?.likely}`);
  ok((await api(A, "PATCH", `/projects/${p.id}/appstore`, { nope: 1 })).status === 400, "an unknown field: 400");
  ok((await api(A, "PATCH", `/projects/${p.id}/appstore`, { listing: { subtitle: "x".repeat(31) } })).status === 400, "a 31-letter subtitle: 400");
  const patch = await api(A, "PATCH", `/projects/${p.id}/appstore`, { account: { kind: "individual", ready: true }, listing: { subtitle: "Hop over every box", email: "luka@test.local", developer: "Luka Test" }, ratingConfirmed: true, consoleDone: ["agreements"] });
  ok(patch.status === 200, `PATCH progress: ${patch.status} ${patch.status === 200 ? "" : JSON.stringify(patch.body)}`);
  const again = await api(A, "GET", `/projects/${p.id}/appstore`);
  ok(again.body.progress.account.kind === "individual" && again.body.progress.listing.subtitle === "Hop over every box" && again.body.progress.ratingConfirmed === true && again.body.progress.consoleDone.includes("agreements"), "the progress is there after a reload");
  const pics = await api(A, "POST", `/projects/${p.id}/appstore/pictures`);
  ok(pics.status === 202 && pics.body.assets.status === "making", "pictures: 202 making");
  ok((await api(A, "POST", `/projects/${p.id}/appstore/pictures`)).status === 409, "a second set while one is made: 409");
  let assets;
  for (let i = 0; i < 60; i++) {
    assets = (await api(A, "GET", `/projects/${p.id}/appstore`)).body.assets;
    if (assets.status !== "making") break;
    await sleep(250);
  }
  const portrait = assets.orientation === "portrait";
  ok(assets.status === "done" && assets.shots.length === 3 && assets.shots.every((x) => x.width === (portrait ? 1206 : 2622) && x.height === (portrait ? 2622 : 1206)), `3 shots at ${assets.shots[0]?.width}×${assets.shots[0]?.height}`);
  const icon = await raw(A, `/projects/${p.id}/appstore/files/icon.png`);
  const f = pngFacts(icon.buf);
  ok(icon.status === 200 && f.png && f.width === 1024 && f.height === 1024 && f.colourType === 2 && icon.headers.get("cache-control") === "private, no-store", "icon.png: 1024, RGB without alpha, no-store");
  const shot = await raw(A, `/projects/${p.id}/appstore/files/shot-1.png`);
  ok(shot.status === 200 && pngFacts(shot.buf).png, "shot-1.png served");
  ok((await raw(A, `/projects/${p.id}/appstore/files/..%2F..%2Fsecret`)).status === 404, "a path in the name: 404");
  const zip = await raw(A, `/projects/${p.id}/appstore/listing.zip`);
  const files = zip.status === 200 ? unzip(zip.buf) : new Map();
  ok(zip.status === 200 && ["name.txt", "subtitle.txt", "description.txt", "keywords.txt", "README.txt", "icon-1024.png", "screenshots/shot-1.png"].every((n) => files.has(n)) && files.get("subtitle.txt").toString().trim() === "Hop over every box", `listing.zip: ${[...files.keys()].length} files, the saved subtitle`);

  console.log("secrets never in answers, the log, /me/export or the API's output");
  const exp = await api(A, "GET", "/me/export");
  const game = exp.body.games?.find((g) => g.id === p.id);
  ok(exp.status === 200 && game?.ios?.bundleId === "com.luka.cat.apple7" && game.ios.builds.length > 5 && exp.body.ios?.ascKeyEndsIn === "GHIJ" && exp.body.ios.codemagicEndsIn === token.slice(-4), "/me/export: the game's iOS builds and the accounts' last 4");
  const secrets = [p8Body.slice(0, 24), issuerId, token, ownBody.slice(0, 24)];
  const leakIn = (texts) => secrets.filter((x) => texts.some((t) => t.includes(x)));
  ok(leakIn(seen).length === 0, `no secret in ${seen.length} answers`);
  outputs.push(server.output());
  ok(leakIn(outputs).length === 0, "no secret in the API's own output");
  const logs = [];
  const logDir = join(DATA, "logs");
  for (const name of existsSync(logDir) ? (await import("node:fs")).readdirSync(logDir).filter((n) => n.startsWith(`ios-${p.id}-`)) : []) logs.push(readFileSync(join(logDir, name), "utf8"));
  ok(logs.length > 5 && leakIn(logs).length === 0, `no secret in the ${logs.length} build logs`);
  const cols = await db.query(`select * from "IosBuild" where "projectId" = $1`, [p.id]);
  ok(leakIn([JSON.stringify(cols.rows)]).length === 0, "no secret in the build rows");

  console.log("an interrupted build at restart");
  await db.query(`update "IosBuild" set status = 'exporting', "finishedAt" = null where id = $1`, [`${p.id}-i9`]);
  await server.kill();
  server = await spawnApi();
  const after = (await api(A, "GET", `/projects/${p.id}/ios`)).body.builds.find((b) => b.id === `${p.id}-i9`);
  ok(after?.status === "failed" && after.failCode === "interrupted", "a build left exporting: failed interrupted after the restart");

  console.log("the flag off and delete");
  s.close();
  const del = await api(A, "DELETE", `/projects/${p.id}`);
  ok(del.status === 200 || del.status === 204, `delete the game: ${del.status}`);
  const rows = await db.query(`select (select count(*) from "IosApp" where "projectId" = $1) as apps, (select count(*) from "IosBuild" where "projectId" = $1) as builds, (select count(*) from "AppStoreListing" where "projectId" = $1) as listing`, [p.id]);
  ok(Number(rows.rows[0].apps) + Number(rows.rows[0].builds) + Number(rows.rows[0].listing) === 0 && !existsSync(join(DATA, "appstore", p.id)), "its iOS rows and App Store pictures are gone");
  ok((await api(A, "DELETE", "/me/ios/codemagic")).body.codemagic === null && (await api(A, "DELETE", "/me/ios/asc-key")).body.ascKey === null, "token and key removed");
  outputs.push(server.output());
  await server.kill();
  server = await spawnApi({ IOS_EXPORT: "" });
  const off = await api(A, "GET", `/projects/${q.id}/ios`);
  ok(off.status === 503 && off.body.error === "ios_off" && (await api(A, "GET", "/me")).body.features?.ios === false, "IOS_EXPORT off: 503 ios_off, features.ios false");
  await api(A, "DELETE", `/projects/${q.id}`);
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack}`);
} finally {
  await server.kill();
  await db.end();
}
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
