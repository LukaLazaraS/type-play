// The Steam store pictures through the real API path on this PC (no fake capture): two of our real games (Rooftop Ninja,
// landscape: packages/agent/output/fix-show-runner; Gem Crush, portrait: big-match3-haiku), laid in by the fake agent's
// FROM: word (no AI is called), as a Medium user: POST /projects/:id/steam/pictures (the store job with --device steam:
// Godot's web export, the hidden browser, the capsules drawn), every picture read back through GET .../steam/files/:name,
// checked for Valve's size and format, for a blank or black frame and for a picture that is all one colour, then a contact
// sheet per game (at most 960 px a side) to look at. Its own API on a free port and a database of its own.
//   npm run build -w @typeplay/server
//   node packages/agent/tools/cpu.mjs npm run test:steam:pictures:real -w @typeplay/server   [-- --game <output folder>]
// The pictures, the sheets and summary.json go to data/steam-pictures-real/<time>/ (git-ignored). The games are deleted
// at the end.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const i = process.argv.indexOf("--game");
const GAMES = i > 0 ? [process.argv[i + 1]] : ["fix-show-runner", "big-match3-haiku"];
await useTestDatabase();
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const DATA = resolve(process.env.DATA_DIR || join(root, "data"));
const OUT = join(DATA, "steam-pictures-real", new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"));
mkdirSync(OUT, { recursive: true });
const USER = `dev:steam-pictures-${Date.now().toString(36)}@test.local`;
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A kept-alive socket the API closed while the PC was busy resets before the request is sent (android-real.mjs): asked
 * again, up to 3 times. */
async function api(method, path, body, tries = 3) {
  try {
    return await ask(method, path, body);
  } catch (e) {
    if (tries <= 1) throw e;
    await sleep(1000);
    return api(method, path, body, tries - 1);
  }
}
async function ask(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${USER}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const admin = (...args) => spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { windowsHide: true, cwd: here, encoding: "utf8" });

const SIZES = { header: [920, 430], small: [462, 174], main: [1232, 706], vertical: [748, 896], library_capsule: [600, 900], library_hero: [3840, 1240], library_logo: [1280, 720] };

/** What a picture holds: its size, format and alpha; how much of it is near black, and the spread of its pixels' brightness
 * (a blank or one-colour frame has almost none). */
async function look(buf) {
  const meta = await sharp(buf).metadata();
  const { data, info } = await sharp(buf).resize(96, 96, { fit: "fill" }).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  let dark = 0;
  let sum = 0;
  let sq = 0;
  for (const v of data) {
    if (v < 12) dark++;
    sum += v;
    sq += v * v;
  }
  const n = info.width * info.height;
  const mean = sum / n;
  return { width: meta.width, height: meta.height, format: meta.format, alpha: !!meta.hasAlpha, dark: dark / n, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

/** A contact sheet at most 960 px a side: each picture scaled into a cell, on a checker for the logo's transparency. */
async function sheet(path, items) {
  const W = 960;
  const cols = 3;
  const cell = Math.floor((W - (cols + 1) * 8) / cols);
  const rows = Math.ceil(items.length / cols);
  const cellH = Math.floor(Math.min(cell * 0.75, (W - (rows + 1) * 8) / rows));
  const tiles = [];
  for (const [k, it] of items.entries()) {
    const img = await sharp(it.buf).resize(cell, cellH, { fit: "contain", background: { r: 60, g: 60, b: 60, alpha: 1 } }).flatten({ background: { r: 60, g: 60, b: 60 } }).png().toBuffer();
    tiles.push({ input: img, left: 8 + (k % cols) * (cell + 8), top: 8 + Math.floor(k / cols) * (cellH + 8) });
  }
  const height = Math.min(W, 8 + rows * (cellH + 8));
  await sharp({ create: { width: W, height, channels: 3, background: { r: 17, g: 17, b: 17 } } }).composite(tiles).png().toFile(path);
}

const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", WINDOWS_EXPORT: "1", WINDOWS_FAKE: "", ANDROID_FAKE: "", BILLING_JOBS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let output = "";
child.stdout.on("data", (d) => (output = (output + d).slice(-20000)));
child.stderr.on("data", (d) => (output = (output + d).slice(-20000)));
const stop = () => {
  if (child.exitCode === null) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
};

const summary = { at: new Date().toISOString(), games: [] };
const made = [];
try {
  for (let n = 0; n < 120; n++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the API exited: ${output.slice(-1500)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.agent === "fake") break;
    if (n === 119) throw new Error(`the API did not start: ${output.slice(-1500)}`);
  }
  await api("GET", "/me");
  ok(/->/.test(admin("plan", USER.slice(4), "medium").stdout), "the test user on Medium");
  for (const game of GAMES) {
    console.log(`a real game: ${game}`);
    const created = await api("POST", "/projects", { prompt: `FROM:${game}`, model: "fast" });
    if (!ok(created.status === 201, `POST /projects: ${created.status}`)) continue;
    const id = created.body.id;
    made.push(id);
    let project;
    for (let n = 0; n < 120; n++) {
      project = (await api("GET", `/projects/${id}`)).body;
      if (project?.currentVersion === 1 && project.status === "idle") break;
      await sleep(500);
    }
    const row = { game, name: project?.name, orientation: project?.orientation, pictures: [] };
    const t0 = Date.now();
    const posted = await api("POST", `/projects/${id}/steam/pictures`);
    if (!ok(posted.status === 202, `POST /steam/pictures: ${posted.status} ${posted.status === 202 ? "" : JSON.stringify(posted.body)}`)) continue;
    let st;
    for (;;) {
      st = (await api("GET", `/projects/${id}/steam`)).body;
      if (st.assets.status !== "making") break;
      if (Date.now() - t0 > 10 * 60_000) throw new Error("the pictures took over 10 minutes");
      await sleep(1000);
    }
    row.seconds = Math.round((Date.now() - t0) / 1000);
    if (!ok(st.assets.status === "done", `the set: ${st.assets.status} in ${row.seconds} s${st.assets.failMessage ? ` (${st.assets.failMessage})` : ""}`)) {
      summary.games.push(row);
      continue;
    }
    const playShots = st.assets.shots.filter((s) => !s.start).length;
    ok(playShots >= 5 && st.assets.shots.length <= 8, `${playShots} pictures of play and ${st.assets.shots.length - playShots} start screen (Valve: at least 5 of play)`);
    ok(st.assets.capsules.length === 7 && Object.keys(SIZES).every((r) => st.assets.capsules.some((c) => c.role === r)), "the seven capsules");
    const dir = join(OUT, game);
    mkdirSync(dir, { recursive: true });
    const items = [];
    for (const p of [...st.assets.capsules, ...st.assets.shots]) {
      const res = await fetch(`${API}/projects/${id}/steam/files/${encodeURIComponent(p.name)}`, { headers: { Authorization: `Bearer ${USER}` } }).catch(() => fetch(`${API}/projects/${id}/steam/files/${encodeURIComponent(p.name)}`, { headers: { Authorization: `Bearer ${USER}` } }));
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(join(dir, p.name), buf);
      const l = await look(buf);
      const want = p.role ? SIZES[p.role] : [1920, 1080];
      const label = p.role ?? p.name;
      ok(res.status === 200 && l.width === want[0] && l.height === want[1], `${label}: ${l.width}×${l.height} (Valve: ${want.join("×")})`);
      if (p.role === "library_logo") ok(l.format === "png" && l.alpha, `${label}: a PNG with transparency`);
      else ok(l.dark < 0.9 && l.spread > 8, `${label}: not blank or black (dark ${(l.dark * 100).toFixed(0)}%, spread ${l.spread.toFixed(1)})`);
      row.pictures.push({ name: p.name, role: p.role, ...l, start: !!p.start });
      items.push({ name: p.name, buf });
    }
    await sheet(join(OUT, `sheet-${game}.png`), items);
    console.log(`  sheet: ${join(OUT, `sheet-${game}.png`)}`);
    summary.games.push(row);
  }
} catch (e) {
  ok(false, `stopped: ${e.message}`);
  console.log(output.slice(-2000));
} finally {
  for (const id of made) await api("DELETE", `/projects/${id}`).catch(() => null);
  await fetch(`${API}/me`, { method: "DELETE", headers: { Authorization: `Bearer ${USER}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) }).catch(() => null);
  stop();
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
}
console.log(`\n${failures ? `${failures} FAILED` : "all passed"}; pictures in ${OUT}`);
process.exit(failures ? 1 : 0);
