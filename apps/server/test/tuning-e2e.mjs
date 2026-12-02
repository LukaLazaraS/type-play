// End-to-end test of the Tune panel's API (2026-11-22; apps/server/README.md "The Tune panel"): a game's numbers read and
// kept with no AI and no credits, against an API of its own on a free port with fake builds (DEV_AUTH=1 AGENT_FAKE=1), on a
// database of the run's own (test/test-db.mjs). The fake agent's TUNE word gives the game a tuning.json and a main scene that
// prints and draws its numbers, so every save is a real Godot web export of it.
//   npm run build -w @typeplay/server && node packages/agent/tools/cpu.mjs npm run test:tuning:e2e -w @typeplay/server
//   ... -- --android    also one real APK of the tuned game (the Windows toolchain: scripts/android-setup-win.mjs), unzipped
// GET lists the numbers; PUT checks the body before anything runs, clamps and snaps, makes no version when nothing changed,
// and otherwise a new version "Tuned: …" whose published pack carries the number, NOTES.md's block and a git commit, with
// the credits, the ledger and the chat unchanged; who may (owner, member; anyone else 404); 409 while a build or another
// save holds the game; a reset to the default; Restore of the version before brings its tuning.json back; the clean-exit
// test on the tuned game; and a hidden browser that loads the published build through the dev games origin's play.html
// with `tune` inside a page of a local site origin (the numbers tried reach the game after "--") and on its own (ignored).
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const ANDROID = process.argv.includes("--android");
// A checkout without the root .env (a fresh worktree): the site's public Supabase values stand in, as in e2e.mjs.
{
  const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
  const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
  process.env.SUPABASE_URL ||= pick("supabase:url");
  process.env.SUPABASE_PUBLISHABLE_KEY ||= pick("supabase:publishableKey");
}
const tool = ANDROID ? (await import("../scripts/android-setup-win.mjs")).toolchainEnv() : null;
if (ANDROID && !tool) {
  console.error("✗ --android: no Android toolchain on this PC (node packages/agent/tools/cpu.mjs node apps/server/scripts/android-setup-win.mjs setup, then warm)");
  process.exit(2);
}
await useTestDatabase();
const [PORT, GAMES_PORT, SITE_PORT] = [await freePort(), await freePort(), await freePort()];
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const BUILDS = resolve(process.env.GAMES_BUILDS_DIR || join(root, "apps/games/builds"));
const GODOT = process.env.GODOT_EXE || "C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe";
const stamp = Date.now().toString(36);
const who = (name) => `dev:tune-${stamp}-${name}@test.local`;
const O = who("owner"); // owns the game: Medium, credits
const E = who("editor"); // let in to the game
const X = who("outsider"); // never let in
const emailOf = (t) => t.slice(4);
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

/** `raw`: a body sent as given (JSON can't carry Infinity, but a body's text can say 1e999). */
async function api(token, method, path, body, raw) {
  const send = () =>
    fetch(API + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined || raw ? { "Content-Type": "application/json" } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  // A kept-alive socket the server closed while idle resets before the request reaches it: sent again once (e2e.mjs).
  const res = await send().catch((e) => (["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(e?.cause?.code) ? send() : Promise.reject(e)));
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}
const tune = (token, id, values) => api(token, "PUT", `/projects/${id}/tuning`, { values });
const until = async (test, ms = 30_000) => {
  for (let t = 0; t < ms; t += 250) {
    if (await test()) return true;
    await sleep(250);
  }
  return false;
};
/** The game once nothing builds on it any more. */
async function settled(token, id) {
  for (let i = 0; i < 150; i++) {
    const p = (await api(token, "GET", `/projects/${id}`)).body;
    if (p && p.status === "idle" && !["running", "queued"].includes(p.messages?.at(-1)?.status)) return p;
    await sleep(400);
  }
  throw new Error(`${id} never finished`);
}
const balance = async (token) => (await api(token, "GET", "/me")).body.credits.available;
const ledgerRows = async (userId) => Number((await db.query(`SELECT count(*)::int AS n FROM "CreditEntry" WHERE "userId" = $1`, [userId])).rows[0].n);
const freeSpend = async () => (await db.query(`SELECT coalesce(sum("usd"), 0)::float AS usd FROM "FreeSpend"`).catch(() => ({ rows: [{ usd: null }] }))).rows[0].usd;
const git = (dir, ...a) => spawnSync("git", ["-C", dir, ...a], { windowsHide: true, encoding: "utf8" }).stdout.trim();
const valueIn = (t, name) => t.tunables.find((x) => x.name === name)?.value;

let child = null;
let log = "";
const servers = [];
const projects = [];
const stopApi = () => {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else child.kill("SIGKILL");
};
try {
  child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: {
      ...process.env,
      ...(tool ?? {}),
      PORT: String(PORT),
      DEV_AUTH: "1",
      AGENT_FAKE: "1",
      BILLING_JOBS: "0",
      BETA_INVITE_ONLY: "",
      ...(ANDROID ? { ANDROID_EXPORT: "1", ANDROID_KEY_MASTER: (await import("node:crypto")).randomBytes(32).toString("hex") } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", (d) => (log = (log + d).slice(-30_000)));
  child.stderr.on("data", (d) => (log = (log + d).slice(-30_000)));
  if (!(await until(async () => (await fetch(`${API}/health`).then((r) => r.json()).catch(() => null))?.agent === "fake", 60_000))) throw new Error(`the API did not start: ${log.slice(-1500)}`);
  for (const t of [O, E, X]) await api(t, "GET", "/me");
  const ownerId = (await api(O, "GET", "/me")).body.id;
  ok(admin("plan", emailOf(O), "medium").status === 0 && admin("grant", emailOf(O), "80").status === 0, "the owner on Medium + 80 credits");

  console.log("a game with numbers (TUNE)");
  const made = await api(O, "POST", "/projects", { prompt: "A cat that jumps over boxes TUNE", model: "fast" });
  ok(made.status === 201, `POST /projects: ${made.status}`);
  const id = made.body.id;
  projects.push(id);
  let game = await settled(O, id);
  ok(game.currentVersion === 1 && !!game.buildId, `built: version ${game.currentVersion}, ${game.buildId}`);
  const dir = join(DATA, "projects", id);

  console.log("GET /projects/:id/tuning");
  const got = await api(O, "GET", `/projects/${id}/tuning`);
  ok(got.status === 200 && got.body.version === 1 && got.body.tunables.length === 3, `the owner: 200, version ${got.body?.version}, ${got.body?.tunables?.length} numbers`);
  const jump = got.body.tunables?.find((t) => t.name === "jump");
  ok(
    JSON.stringify(got.body.tunables?.map((t) => t.name)) === '["gravity","jump","lives"]' &&
      jump?.label === "Jump power" && jump.unit === "×" && jump.min === 0.5 && jump.max === 2 && jump.step === 0.1 && jump.default === 1 && jump.value === 1 &&
      got.body.tunables[0].unit === "",
    `in the file's order, with label, unit ("" when none), min, max, step, default and value: ${JSON.stringify(jump)}`,
  );
  const plain = await api(O, "POST", "/projects", { prompt: "A game without numbers", model: "fast" });
  projects.push(plain.body.id);
  await settled(O, plain.body.id);
  const none = await api(O, "GET", `/projects/${plain.body.id}/tuning`);
  ok(none.status === 200 && none.body.version === 1 && none.body.tunables.length === 0, `a game without tuning.json: 200, tunables [] (${JSON.stringify(none.body)})`);
  const noneSave = await tune(O, plain.body.id, { gravity: 1 });
  ok(noneSave.status === 400 && /no numbers/.test(noneSave.body?.message), `... and a save there: 400 "${noneSave.body?.message}"`);

  console.log("who may");
  ok((await api(X, "GET", `/projects/${id}/tuning`)).status === 404, "someone not in the game: GET 404");
  ok((await tune(X, id, { gravity: 1800 })).status === 404, "someone not in the game: PUT 404");
  ok((await api(null, "GET", `/projects/${id}/tuning`)).status === 401 && (await tune(null, id, { gravity: 1800 })).status === 401, "no sign-in: 401 on both");
  ok((await api(O, "GET", "/projects/nosuchgame/tuning")).status === 404, "a game that isn't there: 404");
  // The site is another origin than the API: the browser asks first whether it may PUT.
  const pre = await fetch(`${API}/projects/${id}/tuning`, { method: "OPTIONS", headers: { Origin: "http://localhost:3000", "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type" } });
  ok(pre.status < 300 && /\bPUT\b/.test(pre.headers.get("access-control-allow-methods") ?? ""), `CORS: the site may PUT (preflight ${pre.status}, allows ${pre.headers.get("access-control-allow-methods")})`);

  console.log("the body is checked before anything runs");
  const before = { credits: await balance(O), ledger: await ledgerRows(ownerId), free: await freeSpend(), messages: game.messages.length, head: git(dir, "rev-parse", "HEAD") };
  const bad = [
    ["no values", {}],
    ["values an array", { values: [1800] }],
    ["a number as a string", { values: { gravity: "1800" } }],
    ["null", { values: { gravity: null } }],
    ["a name the game lacks", { values: { speed: 2 } }],
    ["a name against the rule", { values: { Gravity: 1800 } }],
    ["13 names", { values: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`n${i}`, 1])) }],
  ];
  for (const [what, body] of bad) {
    const r = await api(O, "PUT", `/projects/${id}/tuning`, body);
    ok(r.status === 400 && r.body?.error === "bad_request" && typeof r.body.message === "string", `${what}: 400 "${r.body?.message}"`);
  }
  const inf = await api(O, "PUT", `/projects/${id}/tuning`, undefined, '{"values":{"gravity":1e999}}');
  ok(inf.status === 400, `Infinity (1e999 in the body's text): 400 "${inf.body?.message}"`);
  const same = await tune(O, id, { gravity: 2600, jump: 1.04 });
  ok(same.status === 200 && same.body.project.currentVersion === 1 && same.body.tuning.version === 1, `no number changed (2600, and 1.04 snaps to 1): 200, still version ${same.body?.project?.currentVersion}`);
  ok(git(dir, "rev-parse", "HEAD") === before.head && (await api(O, "GET", `/projects/${id}`)).body.versions.length === 1, "... no commit, no version");

  console.log("a save: clamped, snapped, a new version with no AI and no credits");
  const t0 = Date.now();
  const saved = await tune(O, id, { gravity: 99999, jump: 1.23 });
  const saveMs = Date.now() - t0;
  ok(saved.status === 200, `PUT: ${saved.status} in ${(saveMs / 1000).toFixed(1)} s ${saved.status === 200 ? "" : JSON.stringify(saved.body)}`);
  ok(valueIn(saved.body.tuning, "gravity") === 4000 && valueIn(saved.body.tuning, "jump") === 1.2 && valueIn(saved.body.tuning, "lives") === 3, `above max → max (4000), 1.23 → 1.2 on the step, the rest kept: ${JSON.stringify(saved.body.tuning?.tunables?.map((t) => t.value))}`);
  game = saved.body.project;
  const v2 = game.versions?.find((v) => v.n === 2);
  ok(game.currentVersion === 2 && saved.body.tuning.version === 2 && v2?.buildId === `${id}-v2`, `version 2 playing, build ${v2?.buildId}`);
  ok(v2?.label === "Tuned: Gravity 4000 (was 2600), Jump power 1.2 (was 1)", `its label: "${v2?.label}"`);
  const pck = existsSync(join(BUILDS, `${id}-v2`, "index.pck")) ? readFileSync(join(BUILDS, `${id}-v2`, "index.pck")) : Buffer.alloc(0);
  ok(pck.length > 0 && pck.includes('"value": 4000') && pck.includes('"value": 1.2'), `the published index.pck (${pck.length} bytes) carries "value": 4000 and "value": 1.2 (a real export of this commit)`);
  ok(game.poster === true && existsSync(join(BUILDS, `${id}-v2`, "poster.png")), "the version before's poster went with it");
  ok(JSON.parse(readFileSync(join(BUILDS, `${id}-v2`, "game.json"), "utf8")).badge === false, "game.json: no Free mark (the owner is on Medium)");
  const notes = readFileSync(join(dir, "NOTES.md"), "utf8");
  ok(/<!-- tuning -->[\s\S]*Gravity 4000 \(default 2600\), Jump power 1\.2 \(default 1\)[\s\S]*<!-- \/tuning -->/.test(notes), "NOTES.md has the Tune block for the next AI session");
  // Untracked files may stay (Godot's .uid files from the export of a game no check ever imported): the next run commits them.
  ok(git(dir, "log", "-1", "--format=%s") === v2?.label && git(dir, "status", "--porcelain", "--untracked-files=no") === "", `git: the commit "${git(dir, "log", "-1", "--format=%s")}", no tracked change left`);
  ok(!existsSync(join(dir, "export/web/index.wasm")) && existsSync(join(dir, "export/web/index.pck")), "the export trimmed (engine files gone, the pack kept)");
  ok(
    (await balance(O)) === before.credits && (await ledgerRows(ownerId)) === before.ledger && (await freeSpend()) === before.free,
    `credits (${before.credits}), the ledger (${before.ledger} rows) and the Free kill switch unchanged`,
  );
  ok(game.messages.length === before.messages, `no message in the chat (${game.messages.length} as before)`);
  ok(!(await db.query(`SELECT dirty FROM "Project" WHERE id = $1`, [id])).rows[0].dirty, "the game isn't left dirty");
  const again = await api(O, "GET", `/projects/${id}/tuning`);
  ok(again.status === 200 && again.body.version === 2 && valueIn(again.body, "gravity") === 4000, "GET after it: version 2, gravity 4000");

  console.log("the preview's numbers in a real browser (play.html tune, the dev games origin)");
  const games = spawn(process.execPath, [join(root, "apps/games/scripts/serve.mjs"), String(GAMES_PORT)], { stdio: "ignore", windowsHide: true });
  servers.push({ close: () => games.kill() });
  const tried = encodeURIComponent(JSON.stringify({ gravity: 1500, lives: 99, jump: "x", Bad: 1 }));
  const frame = `http://127.0.0.1:${GAMES_PORT}/play.html?g=${id}-v2&tune=${tried}`;
  const site = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>site</title><body style="margin:0"><iframe src="${frame}" style="border:0;width:360px;height:640px" allow="autoplay"></iframe></body>`);
  });
  await new Promise((r) => site.listen(SITE_PORT, "127.0.0.1", r));
  servers.push(site);
  await until(async () => (await fetch(`http://127.0.0.1:${GAMES_PORT}/play.html`).catch(() => null))?.ok, 10_000);
  const { openPage } = await import(pathToFileURL(join(root, "packages/agent/tools/web.mjs")).href);
  const shots = join(DATA, "tuning-e2e");
  mkdirSync(shots, { recursive: true });
  const line = (p) => p.console.map((l) => l.text).find((t) => /TUNED gravity=/.test(t));
  {
    const page = await openPage(`http://127.0.0.1:${SITE_PORT}/`, { viewport: { width: 360, height: 640 } });
    try {
      await until(() => !!line(page), 90_000);
      const seen = line(page) ?? "";
      ok(/TUNED gravity=1500(\.0)? jump=1\.2 lives=9\b/.test(seen), `inside the site's page: the numbers tried win (1500; lives 99 clamped to 9 by the game; "x" and "Bad" dropped, so the kept jump 1.2): "${seen}"`);
      await sleep(1500);
      await page.shot(join(shots, `${stamp}-site.png`));
    } finally {
      page.close();
    }
  }
  {
    const page = await openPage(frame, { viewport: { width: 360, height: 640 } });
    try {
      await until(() => !!line(page), 90_000);
      const seen = line(page) ?? "";
      ok(/TUNED gravity=4000(\.0)? jump=1\.2 lives=3\b/.test(seen), `the same address on its own (no site around it): tune ignored, the kept numbers play: "${seen}"`);
      await page.shot(join(shots, `${stamp}-alone.png`));
    } finally {
      page.close();
    }
  }
  console.log(`    screenshots: ${shots}\\${stamp}-site.png, -alone.png`);

  console.log("a member saves too; anyone else can't");
  const inv = await api(O, "POST", `/projects/${id}/invites`, { email: emailOf(E) });
  ok(inv.status === 201 && (await api(E, "POST", `/invites/${inv.body.invite.id}/accept`)).status === 200, "the editor is let in");
  ok((await api(E, "GET", `/projects/${id}/tuning`)).status === 200, "the editor: GET 200");
  const tE = Date.now();
  const byE = await tune(E, id, { lives: 5 });
  console.log(`    (a second save, Godot's import cache warm: ${((Date.now() - tE) / 1000).toFixed(1)} s)`);
  ok(byE.status === 200 && byE.body.project.currentVersion === 3 && byE.body.project.versions.find((v) => v.n === 3)?.label === "Tuned: Lives 5 (was 3)", `the editor: PUT 200, version 3 "${byE.body?.project?.versions?.find((v) => v.n === 3)?.label}"`);
  ok((await balance(O)) === before.credits && (await ledgerRows(ownerId)) === before.ledger, "the owner's credits and ledger still unchanged");

  console.log("busy: 409 while a build or another save holds the game");
  const held = await api(O, "POST", `/projects/${id}/messages`, { text: "Add a hat HOLD", model: "fast" });
  ok(held.status === 201, `a change that holds (HOLD): ${held.status}`);
  await until(async () => (await api(O, "GET", `/projects/${id}`)).body.status === "running", 10_000);
  const during = await tune(O, id, { gravity: 1800 });
  ok(during.status === 409 && during.body?.error === "busy", `PUT during the build: 409 "${during.body?.message}"`);
  const view = await api(O, "GET", `/projects/${id}/tuning`);
  ok(view.status === 200 && view.body.version === 3 && valueIn(view.body, "lives") === 5, "GET during the build: 200, version 3's numbers (kept from before it)");
  await api(O, "POST", `/projects/${id}/cancel`);
  await settled(O, id);
  const both = await Promise.all([tune(O, id, { gravity: 1300 }), tune(E, id, { gravity: 1400 })]);
  const codes = both.map((r) => r.status).sort();
  ok(codes.join() === "200,409" && /being saved/.test(both.find((r) => r.status === 409)?.body?.message ?? ""), `two saves at once: ${codes.join(" and ")} ("${both.find((r) => r.status === 409)?.body?.message}")`);
  const restoreDuring = await (async () => {
    const p = tune(O, id, { gravity: 1200 });
    await sleep(300);
    const r = await api(O, "POST", `/projects/${id}/restore`, { n: 1 });
    await p;
    return r;
  })();
  ok(restoreDuring.status === 409, `a restore during a save: 409 "${restoreDuring.body?.message}"`);

  console.log("reset to the default, then Restore of the version before");
  game = await settled(O, id);
  const n0 = game.currentVersion;
  const reset = await tune(O, id, { gravity: 2600 });
  const resetV = reset.body?.project?.versions?.find((v) => v.n === n0 + 1);
  ok(reset.status === 200 && resetV?.label === "Tuned: Gravity back to 2600" && !("value" in JSON.parse(readFileSync(join(dir, "tuning.json"), "utf8")).gravity), `the default again: "${resetV?.label}", "value" gone from the file`);
  const restored = await api(O, "POST", `/projects/${id}/restore`, { n: n0 });
  ok(restored.status === 200 && restored.body.currentVersion === n0 + 2, `restore version ${n0}: ${restored.status}, as version ${restored.body?.currentVersion}`);
  const back = await api(O, "GET", `/projects/${id}/tuning`);
  ok(back.status === 200 && back.body.version === n0 + 2 && valueIn(back.body, "gravity") === 1200 && valueIn(back.body, "lives") === 5, `its tuning.json back: gravity ${valueIn(back.body, "gravity")}, lives ${valueIn(back.body, "lives")}`);
  ok((await balance(O)) === before.credits && (await ledgerRows(ownerId)) === before.ledger, `at version ${n0 + 2}: credits and ledger as at the start`);

  console.log("the clean-exit test on the tuned game (lib/tuning.gd: static vars, no lambdas)");
  const exit = spawnSync(process.execPath, [join(root, "packages/agent/tools/exit-check.mjs"), "--godot", GODOT, dir], { windowsHide: true, encoding: "utf8", timeout: 180_000 });
  ok(exit.status === 0 && /EXIT-CHECK: OK/.test(exit.stdout), `exit-check.mjs: ${exit.stdout.trim().split(/\r?\n/)[0]}`);

  if (ANDROID) {
    console.log("an APK of the tuned game (the real Android export)");
    const tuned = await tune(O, id, { gravity: 3300 });
    ok(tuned.status === 200, `a save of gravity 3300: ${tuned.status}`);
    const setup = await api(O, "POST", `/projects/${id}/android`, {});
    ok(setup.status === 201, `Android set up: ${setup.status}`);
    const posted = await api(O, "POST", `/projects/${id}/android/builds`, { format: "apk" });
    ok(posted.status === 202, `APK queued: ${posted.status} ${posted.status === 202 ? "" : JSON.stringify(posted.body)}`);
    const ta = Date.now();
    let b = null;
    await until(async () => {
      b = (await api(O, "GET", `/projects/${id}/android`)).body?.builds?.find((x) => x.id === posted.body.id);
      return b && !["queued", "running", "signing"].includes(b.status);
    }, 16 * 60_000);
    ok(b?.status === "done", `the APK: ${b?.status} in ${Math.round((Date.now() - ta) / 1000)} s${b?.failCode ? ` (${b.failCode}: ${b.failMessage})` : ""}; checks ${(b?.checks ?? []).map((c) => `${c.ok ? "ok" : "RED"} ${c.id}`).join(", ")}`);
    if (b?.status === "done") {
      const res = await fetch(`${API}/projects/${id}/android/builds/${b.id}/download`, { headers: { Authorization: `Bearer ${O}` } });
      const apk = join(shots, `${stamp}.apk`);
      (await import("node:fs")).writeFileSync(apk, Buffer.from(await res.arrayBuffer()));
      // Windows' own tar (bsdtar) reads a zip; Git's GNU tar, often first in PATH, doesn't.
      const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:/Windows", "System32", "tar.exe") : "bsdtar";
      const list = spawnSync(tar, ["-tf", apk], { windowsHide: true, encoding: "utf8" }).stdout.split(/\r?\n/);
      const entry = list.find((f) => /(^|\/)tuning\.json$/.test(f));
      const text = entry ? spawnSync(tar, ["-xOf", apk, entry], { windowsHide: true, encoding: "utf8" }).stdout : "";
      ok(!!entry && /"value": 3300/.test(text), `the APK holds ${entry} with "value": 3300 (${apk})`);
    }
  }
} catch (e) {
  failures++;
  console.error(`  FAIL ${e.stack ?? e}`);
  console.error(log.split("\n").filter((l) => !/RouterExplorer|RoutesResolver|InstanceLoader/.test(l)).join("\n").slice(-3000));
} finally {
  for (const id of projects) await api(O, "DELETE", `/projects/${id}`).catch(() => {});
  for (const s of servers) s.close();
  stopApi();
  await db.end().catch(() => {});
  for (const id of projects) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) rmSync(join(BUILDS, `${id}-v${n}`), { recursive: true, force: true });
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"}`);
}
process.exit(failures ? 1 : 0);
