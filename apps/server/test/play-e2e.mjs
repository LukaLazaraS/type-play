// End-to-end test of the Google Play publish wizard's API against an API of its own on a free port, with fake runs, a
// fake Android job and a fake pictures job (DEV_AUTH=1 AGENT_FAKE=1 ANDROID_EXPORT=1 ANDROID_FAKE=1): no Godot, no
// browser, no network. Run after `npm run build -w @typeplay/server`; on a database of the run's own (test/test-db.mjs):
//   npm run test:play:e2e -w @typeplay/server
// Free → 403 plan_no_export on every route; before Android is set up 404; another user 404, a member 403 owner_only,
// signed out 401 on every route; GET state (drafts, steps, checks, rating, the icon, the privacy URL); PATCH read back
// after a fresh GET and after an API restart, and its 400s naming the field; the pictures job: the { type: "play" }
// event, then done with the exact sizes, the game reserved meanwhile (chat 409 busy, a second set 409), an AAB asked for
// meanwhile waiting in line until it is done; no pictures during an Android build; a failed set keeping the set before,
// a set of the wrong size refused, the day's 429; an interrupted set failed at the next start; the files and the
// listing zip (its file list and sizes, never the key); the public privacy page (404, its fields once on, 404 again
// when off, 404 on a server without privacy pages); the R2 store (a folder standing in for the bucket); delete during a
// pictures job stops it and removes the row and the stored pictures (as delete does with an Android build). Tester r1's
// fixes: one aab line without an AAB, the cut icon a warning until the owner's own (the Android page's PATCH), the start
// screen out of the default pick, the words check's status, How to play from a real NOTES.md, an AAB past its 30 days.
// The fake job's app-name words: FAIL (a failed capture), BADSIZE (a shot 80 px narrow), SLOW (8 s instead of 2.5).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import pg from "pg";
import sharp from "sharp";
import { freePort } from "../../../scripts/test-run.mjs";
import { CONTROLS } from "./play-controls.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
await useTestDatabase(); // typeplay_autotest_play_e2e_<id>, made fresh
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const MASTER = randomBytes(32).toString("hex");
const SITE = "https://site.typeplay.test";
const stamp = Date.now().toString(36);
const A = `dev:play-${stamp}-a@test.local`; // the owner
const B = `dev:play-${stamp}-b@test.local`; // someone else
const M = `dev:play-${stamp}-m@test.local`; // a member of A's game
const emailOf = (t) => t.slice(4);
const devId = (t) => `dev-${emailOf(t).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const resetBeforeSent = (e) => ["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code);
async function api(token, method, path, body, again = true) {
  try {
    const res = await fetch(API + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed, headers: res.headers };
  } catch (e) {
    if (!again || !resetBeforeSent(e)) throw e;
    return api(token, method, path, body, false);
  }
}
async function raw(token, path) {
  const res = await fetch(API + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
}
async function openEvents(token, id) {
  const ctrl = new AbortController();
  const res = await fetch(`${API}/projects/${id}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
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
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          for (const line of chunk.split("\n")) if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)));
        }
      }
    } catch {
      // aborted
    }
  })();
  return { events, plays: () => events.filter((e) => e.type === "play").length, close: () => ctrl.abort() };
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
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });

async function spawnApi(extraEnv = {}) {
  if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) throw new Error(`something already answers on :${PORT}: stop it first`);
  const child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", ANDROID_EXPORT: "1", ANDROID_FAKE: "1", ANDROID_KEY_MASTER: MASTER, BILLING_JOBS: "0", PLAY_PRIVACY_PAGES: "1", SITE_URL: SITE, ...extraEnv },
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
      return { kill, output: () => output };
    }
  }
  child.kill();
  throw new Error(`the test API on :${PORT} did not start: ${output.slice(-800)}`);
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
let server = await spawnApi();
const projects = [];
const made = [];
const ROUTES = (id) => [
  ["GET", `/projects/${id}/play`],
  ["PATCH", `/projects/${id}/play`, { account: { ready: true } }],
  ["POST", `/projects/${id}/play/pictures`],
  ["GET", `/projects/${id}/play/files/icon.png`],
  ["GET", `/projects/${id}/play/files/feature.jpg`],
  ["GET", `/projects/${id}/play/listing.zip`],
];
/** Every route's answer for `token`: "status error" each, as one string to compare. */
async function every(token, id) {
  const out = [];
  for (const [method, path, body] of ROUTES(id)) {
    const r = await api(token, method, path, body);
    out.push(`${r.status}${r.body?.error ? ` ${r.body.error}` : ""}`);
  }
  return out;
}
const state = async (token, id) => (await api(token, "GET", `/projects/${id}/play`)).body;
/** Polls the state until the pictures job is over and the game is free again. */
async function settled(id, ms = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const s = await state(A, id);
    const p = (await api(A, "GET", `/projects/${id}`)).body;
    if (s.assets.status !== "making" && p.status === "idle") return s;
    if (Date.now() - t0 > ms) throw new Error(`the pictures job of ${id} did not finish (${s.assets.status}, ${p.status})`);
    await sleep(250);
  }
}
async function waitIdle(id, ms = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const p = (await api(A, "GET", `/projects/${id}`)).body;
    if (p.status === "idle" && !["running", "queued"].includes(p.messages?.at(-1)?.status)) return p;
    if (Date.now() - t0 > ms) throw new Error(`${id} never finished`);
    await sleep(300);
  }
}
const androidBuild = async (id, buildId) => (await api(A, "GET", `/projects/${id}/android`)).body.builds.find((x) => x.id === buildId);
async function buildOver(id, buildId, ms = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const b = await androidBuild(id, buildId);
    if (b && !["queued", "running", "signing"].includes(b.status)) return b;
    if (Date.now() - t0 > ms) throw new Error(`build ${buildId} did not finish (${b?.status})`);
    await sleep(300);
  }
}
const playDir = (id) => join(DATA, "play", id);
const FAKE_R2 = { ANDROID_STORE: "r2", R2_EXPORTS_BUCKET: "typeplay-exports", CLOUDFLARE_ACCOUNT_ID: "fakeaccount", R2_ACCESS_KEY_ID: "FAKEKEYID", R2_SECRET_ACCESS_KEY: "fakesecret" };
const BUCKET = join(DATA, "android", "_r2", "typeplay-exports");
const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).length : 0);

try {
  console.log("a game");
  const created = await api(A, "POST", "/projects", { prompt: "A cat that jumps over boxes", model: "fast" });
  const p = created.body;
  ok(created.status === 201, `POST /projects: ${created.status}`);
  projects.push(p.id);
  made.push(p.id);
  await waitIdle(p.id);
  ok((await api(A, "GET", `/projects/${p.id}`)).body.currentVersion === 1, "version 1 built (fake run)");

  console.log("who may: Free, before setup, another user, a member, signed out");
  ok((await every(A, p.id)).every((x) => x === "403 plan_no_export"), `Free: 403 plan_no_export on every route (${(await every(A, p.id)).join(", ")})`);
  ok(admin("plan", emailOf(A), "medium").status === 0, "admin: A on Medium");
  const before = await every(A, p.id);
  ok(before.every((x) => x === "404 not_found"), `before Android is set up: 404 on every route (${before.join(", ")})`);
  ok(/Set up Android/.test((await api(A, "GET", `/projects/${p.id}/play`)).body.message), "…saying to set up Android first");
  const setup = await api(A, "POST", `/projects/${p.id}/android`, {});
  ok(setup.status === 201 && setup.body.app?.appName === "A cat that jumps over boxes", "Android set up");
  await api(B, "GET", "/me");
  ok((await every(B, p.id)).every((x) => x === "404 not_found"), "another user: 404 on every route");
  await api(M, "GET", "/me");
  const inv = await api(A, "POST", `/projects/${p.id}/invites`, { email: emailOf(M) });
  const acc = await api(M, "POST", `/invites/${inv.body?.invite?.id}/accept`);
  ok(inv.status === 201 && acc.status === 200, `M invited and in (${inv.status}, ${acc.status})`);
  ok(admin("plan", emailOf(M), "high").status === 0, "admin: M on High (a paid member is still not the owner)");
  const member = await every(M, p.id);
  ok(member.every((x) => x === "403 owner_only"), `a member: 403 owner_only on every route (${member.join(", ")})`);
  ok((await every(null, p.id)).every((x) => x.startsWith("401")), "signed out: 401 on every route");

  console.log("GET state");
  const s0 = await api(A, "GET", `/projects/${p.id}/play`);
  const st = s0.body;
  ok(s0.status === 200 && st.app.packageName === setup.body.app.packageName && st.key?.certSha256.length === 64 && st.currentVersion === 1, "200: the app, the key's fingerprint, version 1");
  ok(!JSON.stringify(st).includes("FAKE-PKCS12") && !/password/i.test(JSON.stringify(st.key)), "no keystore, no password in the state");
  ok(st.aab === null && st.olderAab === null, "no AAB yet");
  ok(st.steps.map((x) => x.id).join() === "account,key,aab,pictures,text,check,console" && st.steps.every((x) => x.status === "todo" || x.status === "attention" || x.status === "done"), `7 steps (${st.steps.map((x) => `${x.id}:${x.status}`).join(" ")})`);
  ok(st.steps.find((x) => x.id === "account").status === "todo" && st.steps.find((x) => x.id === "key").status === "todo" && st.steps.find((x) => x.id === "aab").status === "todo", "account, key and aab todo on a new game");
  ok(st.progress.account.kind === null && st.progress.consoleDone.length === 0 && st.progress.listing.title === null, "progress: the defaults");
  ok(st.draft.title === "A cat that jumps over boxes" && st.draft.short.length <= 80 && st.draft.full.length <= 4000 && /Privacy policy for A cat that jumps over boxes/.test(st.draft.privacy), `drafts: the title from the app name, a short and full text, the privacy text (short "${st.draft.short}")`);
  ok(st.assets.status === "none" && st.assets.icon?.width === 512 && st.assets.icon.alpha === true && st.assets.feature === null && st.assets.shots.length === 0 && st.assets.leftToday === 6, "assets: none yet but the icon (512, alpha); 6 sets left today");
  ok(st.checks.length === 13 && st.checks.filter((c) => c.group === "file").map((c) => c.id).join() === "package,aab" && st.checks.find((c) => c.id === "aab").status === "todo" && new Set(st.checks.map((c) => c.text)).size === 13, "checks: 13 items without an AAB, the file group one todo line (no sentence 8 times, tester r1 m4)");
  const cutIcon = st.checks.find((c) => c.id === "icon");
  ok(st.app.hasIcon === false && cutIcon.status === "warn" && cutIcon.step === "pictures" && /start screen/.test(cutIcon.text), `the icon cut from the start screen: worth a look, fixed in the pictures step (tester r1 M2: ${cutIcon.text})`);
  ok(st.rating.answers.length === 15 && /PEGI/.test(st.rating.likely), `rating: 15 answers, likely ${st.rating.likely}`);
  ok(st.testersLink === `https://play.google.com/apps/testing/${st.app.packageName}`, "the testers' link");
  ok(st.privacyPage?.url === `${SITE}/privacy/${p.id}` && st.privacyPage.live === false, `privacyPage: ${JSON.stringify(st.privacyPage)}`);
  const icon = await raw(A, `/projects/${p.id}/play/files/icon.png`);
  const iconMeta = await sharp(icon.buf).metadata();
  ok(icon.status === 200 && icon.headers.get("content-type") === "image/png" && iconMeta.width === 512 && iconMeta.height === 512 && iconMeta.channels === 4 && icon.buf[25] === 6 && icon.buf.length <= 1024 * 1024, `the icon: a 512×512 32-bit PNG of ${Math.round(icon.buf.length / 1024)} KB`);
  ok(icon.headers.get("cache-control") === "private, no-store" && /Authorization/i.test(icon.headers.get("vary") ?? "") && icon.headers.get("x-content-type-options") === "nosniff" && /^inline; filename="a-cat-that-jumps-over-boxes-icon.png"$/.test(icon.headers.get("content-disposition") ?? ""), "its headers: private no-store, Vary Authorization, nosniff, inline with the game's name");
  ok((await raw(A, `/projects/${p.id}/play/files/feature.jpg`)).status === 404 && (await raw(A, `/projects/${p.id}/play/files/..%2F..%2Fetc`)).status === 404 && (await raw(A, `/projects/${p.id}/play/files/shot-9.png`)).status === 404, "no feature graphic yet, no such names: 404");

  console.log("PATCH");
  const body = { account: { kind: "personal", madeAfterRule: true, ready: true }, listing: { title: "Cat Jump", developer: "Luka Test", email: "  luka@example.com " }, ratingConfirmed: true, consoleDone: ["privacy", "create"] };
  const up = await api(A, "PATCH", `/projects/${p.id}/play`, body);
  ok(up.status === 200 && up.body.progress.listing.title === "Cat Jump" && up.body.progress.listing.email === "luka@example.com" && up.body.progress.consoleDone.join() === "create,privacy", `200: the fields, the email trimmed, the Console steps in order (${up.status})`);
  ok(up.body.steps.find((x) => x.id === "account").status === "done" && up.body.draft.title === "A cat that jumps over boxes", "account step done; the draft stays the draft");
  const fresh = await state(A, p.id);
  ok(JSON.stringify(fresh.progress) === JSON.stringify(up.body.progress), "a fresh GET reads it back");
  ok(/Luka Test/.test(fresh.draft.privacy) && /luka@example\.com/.test(fresh.draft.privacy), "the privacy text names the developer and the email");
  const bads = [
    [{ nope: 1 }, "nope"],
    [{ listing: { title: "t".repeat(31) } }, "listing.title"],
    [{ listing: { short: "s".repeat(81) } }, "listing.short"],
    [{ listing: { email: "not an email" } }, "listing.email"],
    [{ listing: { privacyUrl: "http://example.com/p" } }, "listing.privacyUrl"],
    [{ listing: { category: "Cats" } }, "listing.category"],
    [{ account: { kind: "company" } }, "account.kind"],
    [{ shots: ["shot-1.png", "shot-2.png"] }, "shots"],
    [{ consoleDone: ["launch"] }, "consoleDone"],
    [{ uploadedVersionCode: -2 }, "uploadedVersionCode"],
    [{ closedTest: { startedOn: "2099-01-01" } }, "closedTest.startedOn"],
    [[1, 2], "body"],
  ];
  for (const [b, field] of bads) {
    const r = await api(A, "PATCH", `/projects/${p.id}/play`, b);
    ok(r.status === 400 && r.body.error === "bad_request" && r.body.message.startsWith(`${field}: `), `400 ${field}: ${r.body?.message}`);
  }
  ok(JSON.stringify((await state(A, p.id)).progress) === JSON.stringify(up.body.progress), "a refused PATCH changed nothing");

  console.log("the public privacy page");
  const pub = (id) => api(null, "GET", `/public/privacy/${id}`);
  ok((await pub(p.id)).status === 404, "not turned on: 404");
  const on = await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { hostedPrivacy: true } });
  ok(on.status === 200 && on.body.privacyPage.live === true && on.body.checks.find((c) => c.id === "privacy").status === "ok", "turned on with a developer and an email: live, the privacy check ok");
  const page = await pub(p.id);
  ok(page.status === 200 && page.body.appName === "A cat that jumps over boxes" && page.body.packageName === st.app.packageName && page.body.developer === "Luka Test" && page.body.email === "luka@example.com" && Date.parse(page.body.updatedAt) > 0, "200 without a sign-in: the app, the package, the developer, the email, the date");
  ok(page.body.text === on.body.draft.privacy && page.body.text.split("\n\n").length === 9, "its text is the draft's privacy text");
  ok(page.headers.get("cache-control") === "public, max-age=60" && page.headers.get("x-robots-tag") === "noindex", "a minute in a cache, never indexed");
  ok(Object.keys(page.body).sort().join() === "appName,developer,email,packageName,text,updatedAt", "nothing else in it");
  ok((await pub("nope-not-a-game")).status === 404 && (await pub("..%2Fx")).status === 404, "another id: 404");
  await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { email: "" } });
  ok((await pub(p.id)).status === 404, "no email any more: 404");
  await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { email: "luka@example.com" } });
  ok((await pub(p.id)).status === 200, "the email back: 200");
  await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { hostedPrivacy: false } });
  ok((await pub(p.id)).status === 404 && (await state(A, p.id)).privacyPage.live === false, "turned off: 404 again, live false");
  await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { hostedPrivacy: true } });

  console.log("the pictures job");
  const ev = await openEvents(A, p.id);
  await sleep(300);
  ok((await api(A, "PATCH", `/projects/${p.id}/android`, { appName: "Cat Jump SLOW" })).status === 200, "the app name with SLOW (the fake job takes 8 s)");
  const t0 = Date.now();
  const go = await api(A, "POST", `/projects/${p.id}/play/pictures`);
  ok(go.status === 202 && go.body.assets.status === "making" && go.body.assets.leftToday === 5, `202 making, 5 left today (${go.status} ${go.body?.message ?? ""})`);
  ok((await api(A, "GET", `/projects/${p.id}`)).body.status === "exporting", "the game is reserved: exporting");
  const again = await api(A, "POST", `/projects/${p.id}/play/pictures`);
  ok(again.status === 409 && again.body.error === "busy" && /already/.test(again.body.message), `a second set meanwhile: 409 busy (${again.body?.message})`);
  const chat = await api(A, "POST", `/projects/${p.id}/messages`, { text: "Add coins", model: "fast" });
  ok(chat.status === 409 && chat.body.error === "busy" && /store pictures/.test(chat.body.message), `chat meanwhile: 409 busy (${chat.body?.message})`);
  const build = await api(A, "POST", `/projects/${p.id}/android/builds`, { format: "aab" });
  ok(build.status === 202 && build.body.status === "queued", `an AAB asked for meanwhile: 202, it waits in line (${build.status} ${build.body?.status ?? build.body?.message})`);
  await sleep(Math.max(0, 6000 - (Date.now() - t0)));
  ok((await androidBuild(p.id, build.body.id))?.status === "queued", "…still waiting 6 s in, while the pictures are made");
  const s1 = await settled(p.id);
  const secs = (Date.now() - t0) / 1000;
  const first = await buildOver(p.id, build.body.id);
  ok(first.status === "done", `…then built once the pictures were done (${first.status})`);
  await waitIdle(p.id);
  ok(ev.plays() >= 2, `{ type: "play" } at the start and the end (${ev.plays()})`);
  const portrait = s1.assets.orientation === "portrait";
  const [W, H] = portrait ? [1080, 1920] : [1920, 1080];
  ok(s1.assets.status === "done" && s1.assets.versionN === 1 && Date.parse(s1.assets.madeAt) > 0, `done in ${secs.toFixed(1)} s: of version 1`);
  ok(s1.assets.feature?.name === "feature.jpg" && s1.assets.feature.width === 1024 && s1.assets.feature.height === 500 && s1.assets.feature.format === "jpeg" && s1.assets.feature.alpha === false, "the feature graphic: 1024×500 JPEG, no alpha");
  const shotOf = (s, name) => s.assets.shots.find((x) => x.name === name);
  ok(s1.assets.shots.length === 3 && [1, 2, 3].every((n) => { const x = shotOf(s1, `shot-${n}.png`); return x && x.width === W && x.height === H && x.format === "png" && x.alpha === false && x.bytes > 0; }), `3 screenshots of exactly ${W}×${H}, PNG without alpha`);
  // The fake capture's shot-1 is the start screen: out of the default pick while 2 play shots are left (tester r1 m11).
  ok(shotOf(s1, "shot-1.png").start === true && !shotOf(s1, "shot-2.png").start && s1.assets.shots.map((x) => x.name).join() === "shot-2.png,shot-3.png,shot-1.png", `the start screen marked and listed after the default pick (${s1.assets.shots.map((x) => `${x.name}${x.start ? "*" : ""}`).join(",")})`);
  const shotsCheck = s1.checks.find((c) => c.id === "shots");
  ok(s1.steps.find((x) => x.id === "pictures").status === "done" && s1.checks.find((c) => c.id === "feature").status === "ok" && shotsCheck.status === "warn" && /^2 screenshots/.test(shotsCheck.text) && s1.checks.find((c) => c.id === "icon").status === "warn", `the pictures step done; the feature ok, 2 screenshots picked by default (a warning: 3 for the big spots), the cut icon a warning (${shotsCheck.text})`);
  const feat = await raw(A, `/projects/${p.id}/play/files/feature.jpg`);
  const featMeta = await sharp(feat.buf).metadata();
  ok(feat.status === 200 && feat.headers.get("content-type") === "image/jpeg" && feat.buf.length === s1.assets.feature.bytes && featMeta.width === 1024 && featMeta.height === 500, "GET the feature graphic: image/jpeg, its bytes");
  const shot = await raw(A, `/projects/${p.id}/play/files/shot-2.png`);
  ok(shot.status === 200 && shot.headers.get("content-type") === "image/png" && shot.buf.length === shotOf(s1, "shot-2.png").bytes && shot.headers.get("cache-control") === "private, no-store", "GET a screenshot: image/png, its bytes, no-store");
  ok((await raw(B, `/projects/${p.id}/play/files/shot-2.png`)).status === 404 && (await raw(M, `/projects/${p.id}/play/files/shot-2.png`)).status === 403, "another user 404, a member 403 on the pictures");
  const rowDone = (await db.query('select "setId", "setFiles", "setStarts" from "PlayListing" where "projectId" = $1', [p.id])).rows[0];
  ok(rowDone.setFiles.length === 4 && rowDone.setFiles.every((f) => f.path === `data/play/${p.id}/${rowDone.setId}/${f.name}` && /^[0-9a-f]{64}$/.test(f.sha256)) && filesUnder(playDir(p.id)) === 4, "the row: 4 files with their store paths and sha256, in data/play/<game>/<set>/");
  ok(!existsSync(join(DATA, "projects", p.id, "export", "store", rowDone.setId)), "the delivery folder in the game is gone");

  console.log("the shots picked, the zip");
  const pick = await api(A, "PATCH", `/projects/${p.id}/play`, { shots: ["shot-3.png", "shot-1.png"] });
  ok(pick.status === 200 && pick.body.assets.shots.map((x) => x.name).join() === "shot-3.png,shot-1.png,shot-2.png", "picked: those first, then the rest");
  const z = await raw(A, `/projects/${p.id}/play/listing.zip`);
  const files = z.status === 200 ? unzip(z.buf) : new Map();
  const names = [...files.keys()];
  ok(z.status === 200 && z.headers.get("content-type") === "application/zip" && z.headers.get("content-disposition") === 'attachment; filename="a-cat-that-jumps-over-boxes-play-listing.zip"' && z.headers.get("cache-control") === "private, no-store", "200 zip, the game's name, no-store");
  ok(names.join() === "icon.png,feature.jpg,screenshot-1.png,screenshot-2.png,title.txt,short-description.txt,full-description.txt,privacy-policy.txt,README.txt", `the files: ${names.join(", ")}`);
  ok(files.get("icon.png")?.length === icon.buf.length && files.get("feature.jpg")?.length === s1.assets.feature.bytes && files.get("screenshot-1.png")?.length === shotOf(s1, "shot-3.png").bytes && files.get("screenshot-2.png")?.length === shotOf(s1, "shot-1.png").bytes, "the sizes: the icon, the feature graphic, the picked screenshots in their order");
  ok(files.get("title.txt")?.toString() === "Cat Jump\r\n" && files.get("privacy-policy.txt")?.toString().includes("Luka Test") && /\r\n/.test(files.get("README.txt")?.toString() ?? ""), "the texts: the typed title, the privacy text, Windows line ends");
  const readme = files.get("README.txt")?.toString() ?? "";
  ok(readme.includes(st.app.packageName) && readme.includes(`${SITE}/privacy/${p.id}`) && readme.includes("12 testers"), "README: the package, the hosted privacy page, the 12 testers rule");
  const all = Buffer.concat([...files.values(), Buffer.from(names.join("\n"))]);
  ok(!names.some((n) => /\.(jks|keystore|p12|pfx)$/i.test(n)) && !all.includes("FAKE-PKCS12") && !/password/i.test(readme), "never the key: no keystore, no password");
  ok(readme.includes("Sign-in details (called App access before)"), "README: Play's section name today, Sign-in details (tester r1 m2)");

  console.log("the owner's own icon, from the pictures step (tester r1 M2)");
  const ownPng = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 240, g: 90, b: 40, alpha: 1 } } }).png().toBuffer();
  const upIcon = await api(A, "PATCH", `/projects/${p.id}/android`, { iconPng: ownPng.toString("base64") });
  const sIcon = await state(A, p.id);
  const ownIcon = await raw(A, `/projects/${p.id}/play/files/icon.png`);
  const ownMeta = await sharp(ownIcon.buf).metadata();
  const px = await sharp(ownIcon.buf).raw().toBuffer();
  ok(upIcon.status === 200 && sIcon.app.hasIcon === true && sIcon.checks.find((c) => c.id === "icon").status === "ok" && /your own picture/.test(sIcon.checks.find((c) => c.id === "icon").text), `the same PATCH as the Android page: the icon check ok (${sIcon.checks.find((c) => c.id === "icon").text})`);
  ok(ownIcon.status === 200 && ownMeta.width === 512 && ownMeta.height === 512 && ownMeta.channels === 4 && px[0] === 240 && px[1] === 90 && px[2] === 40 && sIcon.assets.icon.bytes === ownIcon.buf.length && !ownIcon.buf.equals(icon.buf), "the store icon is now cut from the upload: 512×512 RGBA, its colour");
  ok((await api(A, "PATCH", `/projects/${p.id}/android`, { iconPng: (await sharp({ create: { width: 600, height: 400, channels: 4, background: "#fff" } }).png().toBuffer()).toString("base64") })).status === 400, "a picture that isn't square: 400, the Android page's rule");

  console.log("words: the status matches the sentence (tester r1 m5)");
  const sure = (await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { title: "Best Cat Jump" } })).body.checks.find((c) => c.id === "words");
  ok(sure.status === "fail" && /refuses/.test(sure.text) && sure.text.includes('"Best"'), `a claim in the title: fail (${sure.text})`);
  const maybe = (await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { title: "Sonic Cat Jump" } })).body.checks.find((c) => c.id === "words");
  ok(maybe.status === "warn" && /\bmay\b/.test(maybe.text) && (maybe.text.match(/"/g) ?? []).length === 2, `a possible brand: a warning that says "may", one level of quotes (${maybe.text})`);
  ok((await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { title: "Cat Jump" } })).body.checks.find((c) => c.id === "words").status === "ok", "the title back: ok");

  console.log("How to play from a real NOTES.md Controls section (tester r1 m9)");
  const notesFile = join(DATA, "projects", p.id, "NOTES.md");
  const notesBefore = existsSync(notesFile) ? readFileSync(notesFile) : null;
  writeFileSync(notesFile, `# A cat that jumps\n\n${CONTROLS["show-racer-polished"].notes}\n## Scripts\n- main.gd\n`);
  const howTo = (await state(A, p.id)).draft.full;
  ok(howTo.includes("How to play\n• Hold the left or right half of the screen to steer. The car accelerates by itself. Tap the round Nitro button when its ring is full.\n• Tap starts or restarts.\n") && !/Phone:|Keys:|NITRO|\//.test(howTo), "the draft's How to play: player sentences, no 'Phone:' label, no keys, no capitals, no '/'");
  if (notesBefore) writeFileSync(notesFile, notesBefore);
  else rmSync(notesFile, { force: true });

  console.log("failed sets keep the set before");
  await api(A, "PATCH", `/projects/${p.id}/android`, { appName: "Cat Jump FAIL" });
  ok((await api(A, "POST", `/projects/${p.id}/play/pictures`)).status === 202, "FAIL: 202");
  const s2 = await settled(p.id);
  ok(s2.assets.status === "failed" && /blank screen/.test(s2.assets.failMessage ?? "") && s2.assets.shots.length === 3 && s2.assets.feature?.bytes === s1.assets.feature.bytes, `failed with the tool's sentence, the set before still shown (${s2.assets.failMessage})`);
  ok(filesUnder(playDir(p.id)) === 4 && (await raw(A, `/projects/${p.id}/play/files/feature.jpg`)).status === 200, "the set before's files still there");
  await api(A, "PATCH", `/projects/${p.id}/android`, { appName: "Cat Jump BADSIZE" });
  ok((await api(A, "POST", `/projects/${p.id}/play/pictures`)).status === 202, "BADSIZE: 202");
  const s3 = await settled(p.id);
  ok(s3.assets.status === "failed" && (s3.assets.failMessage ?? "").includes(`came out ${W - 80}×${H} instead of ${W}×${H}`) && s3.assets.shots.length === 3 && filesUnder(playDir(p.id)) === 4, `a screenshot of the wrong size: failed, nothing of it kept (${s3.assets.failMessage})`);
  ok(s3.assets.leftToday === 3 && s3.progress.shots?.join() === "shot-3.png,shot-1.png", "3 sets left today; the pick kept");

  console.log("a new set replaces the old one");
  await api(A, "PATCH", `/projects/${p.id}/android`, { appName: "Cat Jump" });
  ok((await api(A, "POST", `/projects/${p.id}/play/pictures`)).status === 202, "202");
  const s4 = await settled(p.id);
  const rowNew = (await db.query('select "setId" from "PlayListing" where "projectId" = $1', [p.id])).rows[0];
  ok(s4.assets.status === "done" && rowNew.setId !== rowDone.setId && filesUnder(playDir(p.id)) === 4 && !existsSync(join(playDir(p.id), rowDone.setId)), "done: a new set id, the old set's files deleted");
  ok(s4.progress.shots?.join() === "shot-3.png,shot-1.png", "the same names in the new set: the pick kept");

  console.log("the day's limit");
  await db.query(`update "PlayListing" set "setStarts" = array_fill(now() - interval '1 hour', array[6]) where "projectId" = $1`, [p.id]);
  const many = await api(A, "POST", `/projects/${p.id}/play/pictures`);
  ok(many.status === 429 && many.body.error === "too_many" && /6 picture sets/.test(many.body.message) && (await state(A, p.id)).assets.leftToday === 0, `the 7th set in 24 hours: 429 too_many (${many.body?.message})`);
  await db.query(`update "PlayListing" set "setStarts" = array_fill(now() - interval '25 hours', array[6]) where "projectId" = $1`, [p.id]);
  ok((await state(A, p.id)).assets.leftToday === 6, "a day later: 6 again");

  console.log("not during an Android build; the AAB in the state");
  await db.query('update "AndroidBuild" set "queuedAt" = now() - interval \'2 minutes\' where "projectId" = $1', [p.id]); // past the one-a-minute guard
  const aab = await api(A, "POST", `/projects/${p.id}/android/builds`, { format: "aab" });
  ok(aab.status === 202, `a second AAB: 202 (${aab.status} ${aab.body?.message ?? ""})`);
  const during = await api(A, "POST", `/projects/${p.id}/play/pictures`);
  ok(during.status === 409 && during.body.error === "busy" && /Android build/.test(during.body.message), `pictures during it: 409 busy (${during.body?.message})`);
  await buildOver(p.id, aab.body.id);
  await waitIdle(p.id);
  const s5 = await state(A, p.id);
  ok(s5.aab?.id === aab.body.id && s5.aab.status === "done" && s5.olderAab === null, "the state: this version's AAB, done");
  ok(s5.checks.filter((c) => c.group === "file").every((c) => c.status !== "todo"), `the file checks ran on it (${s5.checks.filter((c) => c.group === "file").map((c) => `${c.id}:${c.status}`).join(" ")})`);
  ok(s5.steps.find((x) => x.id === "aab").status !== "todo", `the aab step: ${s5.steps.find((x) => x.id === "aab").status}`);

  console.log("an AAB past its 30 days before the hourly sweep: expired everywhere (tester r1 m12)");
  const until = (await db.query('select "expiresAt" from "AndroidBuild" where id = $1', [aab.body.id])).rows[0].expiresAt;
  await db.query(`update "AndroidBuild" set "expiresAt" = now() - interval '1 minute' where id = $1`, [aab.body.id]);
  const past = await state(A, p.id);
  const pastDl = await raw(A, `/projects/${p.id}/android/builds/${aab.body.id}/download`);
  ok(past.aab?.status === "expired" && past.aab.checks.length === 0 && (await androidBuild(p.id, aab.body.id))?.status === "expired", `the wizard's AAB and the Android page's list: expired (${past.aab?.status})`);
  ok(past.steps.find((x) => x.id === "aab").status === "attention" && past.checks.filter((c) => c.group === "file").map((c) => c.id).join() === "package,aab" && /gone/.test(past.checks.find((c) => c.id === "aab").text), "the aab step needs a look; one 'gone' line for the file");
  ok(pastDl.status === 410, `its download: 410 gone (${pastDl.status})`);
  ok((await db.query('select status from "AndroidBuild" where id = $1', [aab.body.id])).rows[0].status === "done", "the row itself waits for the sweep (only the view says expired)");
  await db.query('update "AndroidBuild" set "expiresAt" = $2 where id = $1', [aab.body.id, until]);
  ok((await state(A, p.id)).aab?.status === "done", "its 30 days back: done again");

  console.log("an API restart: the progress read back, an interrupted set failed");
  const kept = JSON.stringify(s5.progress);
  await db.query(`update "PlayListing" set "setStatus" = 'making', "makingId" = 'sinterrupted01', "makingAt" = now() where "projectId" = $1`, [p.id]);
  await server.kill();
  server = await spawnApi();
  const s6 = await state(A, p.id);
  ok(JSON.stringify(s6.progress) === kept, "the progress after the restart: the same");
  ok(s6.assets.status === "failed" && /interrupted by a restart/.test(s6.assets.failMessage ?? "") && s6.assets.shots.length === 3, `making at the start → failed (${s6.assets.failMessage}), the set before still shown`);
  ok((await api(A, "GET", `/projects/${p.id}`)).body.status === "idle", "the game is free");

  console.log("a server without privacy pages");
  await server.kill();
  server = await spawnApi({ PLAY_PRIVACY_PAGES: "0" });
  const off = await state(A, p.id);
  ok(off.privacyPage === null && (await pub(p.id)).status === 404, "privacyPage null, the public page 404");
  const offPatch = await api(A, "PATCH", `/projects/${p.id}/play`, { listing: { hostedPrivacy: true } });
  ok(offPatch.status === 400 && offPatch.body.message.startsWith("listing.hostedPrivacy: "), `turning it on: 400 (${offPatch.body?.message})`);
  ok(off.checks.find((c) => c.id === "privacy").status === "fail", "the privacy check fails without an address of the owner's");
  await server.kill();
  server = await spawnApi();

  console.log("the R2 store, a folder standing in for the bucket (ANDROID_FAKE=1 ANDROID_STORE=r2)");
  await server.kill();
  server = await spawnApi(FAKE_R2);
  const bucketDir = join(BUCKET, "play", p.id);
  ok((await api(A, "POST", `/projects/${p.id}/play/pictures`)).status === 202, "a set with ANDROID_STORE=r2: 202");
  const s7 = await settled(p.id);
  const rowR2 = (await db.query('select "setId", "setFiles" from "PlayListing" where "projectId" = $1', [p.id])).rows[0];
  ok(s7.assets.status === "done" && rowR2.setFiles.every((f) => f.path === `play/${p.id}/${rowR2.setId}/${f.name}`), "done: the row holds the R2 keys play/<game>/<set>/<name>");
  ok(filesUnder(bucketDir) === 4 && filesUnder(playDir(p.id)) === 0, "the 4 pictures in the bucket; the set before (in the folder) deleted");
  const r2shot = await raw(A, `/projects/${p.id}/play/files/shot-1.png`);
  ok(r2shot.status === 200 && r2shot.buf.length === s7.assets.shots.find((x) => x.name === "shot-1.png").bytes, "a picture read back from the bucket");
  const z2 = unzip((await raw(A, `/projects/${p.id}/play/listing.zip`)).buf);
  ok(z2.get("feature.jpg")?.length === s7.assets.feature.bytes && z2.has("screenshot-2.png"), "the zip reads the bucket too");

  console.log("delete during a pictures job: the job stopped, the row and the pictures removed (as with an Android build)");
  ok(filesUnder(bucketDir) === 4, "4 stored pictures before");
  await api(A, "PATCH", `/projects/${p.id}/android`, { appName: "Cat Jump SLOW" });
  ok((await api(A, "POST", `/projects/${p.id}/play/pictures`)).status === 202, "a SLOW set: 202");
  await sleep(500);
  const tDel = Date.now();
  ok((await api(A, "DELETE", `/projects/${p.id}`)).status === 200, `DELETE /projects/:id while it runs: 200 in ${((Date.now() - tDel) / 1000).toFixed(1)} s (the job stopped first)`);
  await sleep(9000); // past the fake job's 8 s: nothing it would have written comes back
  ok(!existsSync(join(DATA, "projects", p.id)), "the game's folder gone, the delivery folder with it");
  ok((await db.query('select count(*)::int as n from "PlayListing" where "projectId" = $1', [p.id])).rows[0].n === 0, "the PlayListing row gone (cascade)");
  ok(!existsSync(playDir(p.id)) && !existsSync(bucketDir), "data/play/<game> gone, and the bucket's play/<game>/");
  ok(!readdirSync(join(DATA, "logs")).some((f) => f.startsWith(`play-${p.id}-`)), "the pictures jobs' logs gone");
  ok((await pub(p.id)).status === 404, "the privacy page: 404");
  projects.length = 0;
  ev.close();
} catch (e) {
  console.log(`  FAIL ${e.stack ?? e}`);
  console.log(`  server output (tail):\n${server.output().slice(-2000)}`);
  failures++;
} finally {
  for (const id of projects) await api(A, "DELETE", `/projects/${id}`).catch(() => {});
  for (const id of made) for (const d of [playDir(id), join(BUCKET, "play", id)]) rmSync(d, { recursive: true, force: true });
  // The fake bucket's folders, once empty (what another test keeps there is not touched).
  for (const d of [join(BUCKET, "play"), BUCKET, join(DATA, "android", "_r2")]) {
    try {
      rmdirSync(d);
    } catch {
      // not there, or not empty
    }
  }
  for (const t of [A, B, M]) await db.query('delete from "User" where id = $1', [devId(t)]).catch(() => {});
  for (const t of [A, B, M]) rmSync(join(DATA, "android", devId(t)), { recursive: true, force: true });
  for (const f of existsSync(join(DATA, "logs")) ? readdirSync(join(DATA, "logs")) : []) if (made.some((id) => f.startsWith(`play-${id}-`) || f.startsWith(`android-${id}-a`))) rmSync(join(DATA, "logs", f), { force: true });
  await server.kill();
  await db.end();
}
console.log(failures ? `${failures} FAILED` : "play e2e: all good");
process.exit(failures ? 1 : 0);
