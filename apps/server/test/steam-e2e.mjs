// End-to-end test of the Windows build and the Steam guide in fake mode (DEV_AUTH=1 AGENT_FAKE=1 WINDOWS_EXPORT=1
// WINDOWS_FAKE=1: no Godot, no browser, no network), on an API and a database of its own (test/test-db.mjs). Run after
// `npm run build -w @typeplay/server`:
//   npm run test:steam:e2e -w @typeplay/server
// Covers: the flag and Free (reads 200, writes 403); another user 404 on every route; the saved progress (400s, a reload);
// a build on the event stream, its download (the .exe and README in the zip), 409 while busy, a failing build keeping the
// last good one, the daily limit; the Steam picture set at Valve's sizes, its files and zip (with the owner's edited
// AI text and the build script); /me/export; an interrupted build at restart; the game's delete; the flag off.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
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
const stamp = Date.now().toString(36);
const A = `dev:steam-${stamp}-a@test.local`;
const B = `dev:steam-${stamp}-b@test.local`;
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
    env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", WINDOWS_EXPORT: "1", WINDOWS_FAKE: "1", ANDROID_FAKE: "1", BILLING_JOBS: "0", ...extraEnv },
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

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
let server = await spawnApi();
const outputs = [];
async function settledBuild(t, pid, ms = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const st = (await api(t, "GET", `/projects/${pid}/steam`)).body;
    if (st.build.status !== "making") return st;
    if (Date.now() - t0 > ms) throw new Error("the build did not finish");
    await sleep(200);
  }
}
async function settledSet(t, pid, ms = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const st = (await api(t, "GET", `/projects/${pid}/steam`)).body;
    if (st.assets.status !== "making") return st;
    if (Date.now() - t0 > ms) throw new Error("the picture set did not finish");
    await sleep(200);
  }
}

try {
  console.log("health, flag and Free");
  ok(server.health.windows?.enabled === true && server.health.windows.building === 0, "/health: windows enabled, 0 building");
  ok((await api(A, "GET", "/me")).body.features?.windows === true, "GET /me features.windows true");
  const created = await api(A, "POST", "/projects", { prompt: "A cat that jumps over boxes", model: "fast" });
  const p = created.body;
  ok(created.status === 201, "a game (fake run)");
  const s = await openEvents(A, p.id);
  await s.until((e) => e.type === "done" || e.type === "failed");
  const free = await api(A, "GET", `/projects/${p.id}/steam`);
  ok(free.status === 200 && free.body.build.status === "none" && free.body.steps.length === 6 && free.body.draft.steamAi.startsWith("Pre-Generated: yes."), "Free: GET state 200, no build, six steps, the AI draft");
  ok(free.body.upload.scriptName === "app_build_YOUR_APP_ID.vdf" && free.body.dates.earliest === null, "Free: the upload script waits for the IDs; no dates yet");
  const freeBuild = await api(A, "POST", `/projects/${p.id}/windows/build`);
  ok(freeBuild.status === 403 && freeBuild.body.error === "plan_no_export", "Free: build 403 plan_no_export");
  ok((await api(A, "PATCH", `/projects/${p.id}/steam`, { appId: "480" })).status === 403, "Free: saving progress 403");
  ok((await api(A, "POST", `/projects/${p.id}/steam/pictures`)).status === 403, "Free: pictures 403");
  ok(/->/.test(admin("plan", emailOf(A), "medium").stdout), "admin: A on Medium");
  await api(B, "GET", "/me");
  admin("plan", emailOf(B), "medium");

  console.log("another user");
  for (const [m, path] of [["GET", "steam"], ["PATCH", "steam"], ["POST", "windows/build"], ["GET", "windows/download"], ["POST", "steam/pictures"], ["GET", "steam/files/shot-1.png"], ["GET", "steam/pictures.zip"]]) {
    const r = await api(B, m, `/projects/${p.id}/${path}`, m === "PATCH" ? { appId: "480" } : undefined);
    ok(r.status === 404, `B ${m} ${path}: 404`);
  }

  console.log("the saved progress");
  const bad = await api(A, "PATCH", `/projects/${p.id}/steam`, { appId: "12a" });
  ok(bad.status === 400 && /appId/.test(bad.body.message), "a bad App ID: 400 naming the field");
  ok((await api(A, "PATCH", `/projects/${p.id}/steam`, { secret: 1 })).status === 400, "an unknown field: 400");
  const saved = await api(A, "PATCH", `/projects/${p.id}/steam`, { account: { ready: true, feePaidOn: "2026-12-01" }, appId: "1000", depotId: "1001", texts: { steamAi: "My own words." } });
  ok(saved.status === 200 && saved.body.progress.appId === "1000" && saved.body.upload.scriptName === "app_build_1000.vdf" && saved.body.dates.afterFee === "2026-12-22", "saved: the IDs fill the script; the fee's wait");
  const again = (await api(A, "GET", `/projects/${p.id}/steam`)).body;
  ok(again.progress.texts.steamAi === "My own words." && again.steps.find((x) => x.id === "account").status === "done", "a reload keeps the text and the ticked step");

  console.log("the Windows build");
  ok((await api(A, "GET", `/projects/${p.id}/windows/download`)).status === 404, "no build: download 404");
  const started = await api(A, "POST", `/projects/${p.id}/windows/build`);
  ok(started.status === 202 && started.body.build.status === "making", "build: 202 making");
  ok((await api(A, "POST", `/projects/${p.id}/windows/build`)).status === 409, "a second build at once: 409");
  ok((await api(A, "POST", `/projects/${p.id}/steam/pictures`)).status === 409, "pictures while it builds: 409");
  await s.until((e) => e.type === "steam");
  const built = await settledBuild(A, p.id);
  ok(built.build.status === "done" && built.build.versionN === built.currentVersion && built.build.bytes > 100 && /^[0-9a-f]{64}$/.test(built.build.sha256) && built.build.leftToday === 9, "done: this version, its size and sha256, 9 left today");
  ok(built.steps.find((x) => x.id === "build").status === "done" && built.build.zipName.endsWith("-windows-v1.zip"), "the build step is done; the zip's name");
  const dl = await raw(A, `/projects/${p.id}/windows/download`);
  const files = unzip(dl.buf);
  ok(dl.status === 200 && dl.type.includes("zip") && dl.buf.length === built.build.bytes && files.has(built.build.exeName) && files.has("README.txt"), "download: the zip with the .exe and the README");
  ok(/attachment/.test(dl.headers.get("content-disposition") ?? "") && dl.headers.get("cache-control")?.includes("no-store"), "download: an attachment, not stored by caches");
  ok(String(files.get("README.txt")).includes("Run anyway"), "README: what to do at SmartScreen");

  console.log("a failing build and the daily limit");
  await db.query(`update "Project" set name = 'FAIL Cat' where id = $1`, [p.id]);
  await api(A, "POST", `/projects/${p.id}/windows/build`);
  const failed = await settledBuild(A, p.id);
  ok(failed.build.status === "failed" && failed.build.failMessage && failed.build.id === built.build.id, "a failed build says why; the last good one stays to download");
  ok(failed.build.failCode === "game", `a script error in the game's code is the game's to fix in the chat (failCode ${failed.build.failCode})`);
  ok((await raw(A, `/projects/${p.id}/windows/download`)).status === 200, "the last good build still downloads");
  await db.query(`update "Project" set name = 'Cat Jump' where id = $1`, [p.id]);
  await db.query(`update "SteamGuide" set "buildStarts" = array_fill(now(), array[10]) where "projectId" = $1`, [p.id]);
  const limit = await api(A, "POST", `/projects/${p.id}/windows/build`);
  ok(limit.status === 429 && limit.body.error === "too_many", "the 11th build today: 429");
  await db.query(`update "SteamGuide" set "buildStarts" = '{}' where "projectId" = $1`, [p.id]);

  console.log("the Steam pictures");
  const early = await raw(A, `/projects/${p.id}/steam/pictures.zip`);
  ok(early.status === 200 && [...unzip(early.buf).keys()].every((n) => !n.startsWith("screenshots/")) && unzip(early.buf).has("about-this-game.txt"), "no set yet: the zip has the texts and script, no pictures");
  const ps = await api(A, "POST", `/projects/${p.id}/steam/pictures`);
  ok(ps.status === 202 && ps.body.assets.status === "making", "pictures: 202 making");
  const set = await settledSet(A, p.id);
  ok(set.assets.status === "done" && set.assets.shots.length >= 5 && set.assets.shots.every((x) => x.width === 1920 && x.height === 1080), "done: 5+ screenshots at 1920×1080");
  const roles = Object.fromEntries(set.assets.capsules.map((c) => [c.role, `${c.width}x${c.height}`]));
  ok(roles.header === "920x430" && roles.small === "462x174" && roles.main === "1232x706" && roles.vertical === "748x896" && roles.library_capsule === "600x900" && roles.library_hero === "3840x1240" && roles.library_logo === "1280x720", "capsules at Valve's sizes");
  const shot = await raw(A, `/projects/${p.id}/steam/files/${set.assets.shots[0].name}`);
  ok(shot.status === 200 && /image\//.test(shot.type) && shot.headers.get("x-content-type-options") === "nosniff", "a picture: 200, an image, nosniff");
  ok((await raw(A, `/projects/${p.id}/steam/files/..%2F..%2Fsecret.png`)).status === 404 && (await raw(A, `/projects/${p.id}/steam/files/other.png`)).status === 404, "names outside the set: 404");
  const zip = await raw(A, `/projects/${p.id}/steam/pictures.zip`);
  const zf = unzip(zip.buf);
  const names = [...zf.keys()];
  ok(zip.status === 200 && names.some((n) => n.startsWith("screenshots/")) && names.some((n) => n.startsWith("capsules/")) && names.some((n) => /app_build_1000\.vdf$/.test(n)), "the zip: screenshots, capsules, the build script");
  const aiFile = names.find((n) => /steam.*ai/i.test(n));
  ok(aiFile && String(zf.get(aiFile)).includes("My own words."), "the zip carries the owner's edited AI text");

  console.log("/me/export and secrets");
  const exp = await api(A, "GET", "/me/export");
  const g = exp.body.games?.find((x) => x.id === p.id);
  ok(g?.steam?.progress?.appId === "1000" && g.steam.build?.id === built.build.id, "/me/export carries the guide's progress and build");
  ok(!seen.some((t) => /DATABASE_URL|ANTHROPIC_API_KEY|postgres:\/\//.test(t)), "no secret in any answer");

  console.log("restart and delete");
  await db.query(`update "SteamGuide" set "buildStatus" = 'making', "makingBuildId" = $2, "makingBuildAt" = now() where "projectId" = $1`, [p.id, `${p.id}-w9`]);
  outputs.push(server.output());
  await server.kill();
  server = await spawnApi();
  const after = (await api(A, "GET", `/projects/${p.id}/steam`)).body;
  ok(after.build.status === "failed" && /interrupt|restart/i.test(after.build.failMessage ?? ""), "a build left making: failed after the restart");
  s.close();
  const del = await api(A, "DELETE", `/projects/${p.id}`);
  ok(del.status === 200 || del.status === 204, `delete the game: ${del.status}`);
  const rows = await db.query(`select count(*) as n from "SteamGuide" where "projectId" = $1`, [p.id]);
  ok(Number(rows.rows[0].n) === 0 && !existsSync(join(DATA, "steam", p.id)) && !existsSync(join(DATA, "windows", p.id)), "its guide, build and pictures are gone");
  outputs.push(server.output());
  await server.kill();
  server = await spawnApi({ WINDOWS_EXPORT: "" });
  const q = (await api(A, "POST", "/projects", { prompt: "A frog crossing a road", model: "fast" })).body;
  const off = await api(A, "GET", `/projects/${q.id}/steam`);
  ok(off.status === 503 && off.body.error === "windows_off" && (await api(A, "GET", "/me")).body.features?.windows === false, "WINDOWS_EXPORT off: 503 windows_off, features.windows false");
  await sleep(1500);
  await api(A, "DELETE", `/projects/${q.id}`);
  outputs.push(server.output());
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack}`);
} finally {
  await server.kill();
  await db.end();
}
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
