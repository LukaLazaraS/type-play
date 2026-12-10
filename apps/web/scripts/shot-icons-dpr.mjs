// The game icons' sharpness (2026-12-10, HQ job typeplay-icons-round3): the home page, /explore and a share page in the icons look at
// 1440x900 and 2560x1440, each at DPR 1, 1.5 and 2, plus crops of a few icons at device pixels beside their 1024 original
// scaled to the same size (the crops show what the screen draws, so a soft icon shows as soft). A stack of its own
// (dev-env.mjs useOwnStack: its own database and free ports; the API with AGENT_FAKE=1, the games origin, the site on
// `next dev`), the six showcase games put in the gallery (`admin gallery showcase`). Build the API first
// (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-icons-dpr.mjs [outDir]
// Shots (jpg) in docs/research/game-icons-2026-12-04/shots/round3/ by default; tsconfig.json is put back afterwards.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { useOwnStack } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const webDir = join(root, "apps/web");
const serverDir = join(root, "apps/server");
const out = process.argv[2] ?? join(root, "docs/research/game-icons-2026-12-04/shots/round3");
mkdirSync(out, { recursive: true });
const [SITE_PORT, API_PORT, GAMES_PORT] = await useOwnStack("icons-dpr", 3);
const base = `http://localhost:${SITE_PORT}`;
const apiBase = `http://127.0.0.1:${API_PORT}`;

const children = [];
function start(name, args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let log = "";
  child.stdout.on("data", (d) => (log = (log + d).slice(-4000)));
  child.stderr.on("data", (d) => (log = (log + d).slice(-4000)));
  children.push({ name, child });
  return { child, log: () => log };
}
function stopAll() {
  for (const { child } of children.reverse()) {
    if (child.exitCode !== null) continue;
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  }
}
async function until(what, test, seconds, log) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await test().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} did not start: ${log?.() ?? ""}`);
}
const admin = (...args) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });

const tsconfig = join(webDir, "tsconfig.json");
const tsconfigBefore = readFileSync(tsconfig, "utf8");
let browser = null;
const report = [];
try {
  const apiProc = start("api", ["dist/main.js"], serverDir, { PORT: String(API_PORT), DEV_AUTH: "1", AGENT_FAKE: "1", ADMIN_EMAILS: "", CORS_ORIGINS: base, BILLING_JOBS: "0" });
  await until("the API", async () => (await (await fetch(`${apiBase}/health`)).json()).agent === "fake", 60, apiProc.log);
  const gamesProc = start("games", [join(root, "apps/games/scripts/serve.mjs"), String(GAMES_PORT)], root, {});
  await until("the games origin", async () => (await fetch(`http://127.0.0.1:${GAMES_PORT}/play.html`)).ok, 30, gamesProc.log);
  const siteProc = start("site", [join(root, "node_modules/next/dist/bin/next"), "dev", "-p", String(SITE_PORT)], webDir, {
    NEXT_DIST_DIR: ".next/icons-dpr",
    NEXT_PUBLIC_APP: "1",
    NEXT_PUBLIC_DEV_AUTH: "1",
    NEXT_PUBLIC_GAME_ICONS: "1",
    NEXT_PUBLIC_CLOSED_BETA: "",
    NEXT_PUBLIC_API_ORIGIN: apiBase,
    NEXT_PUBLIC_GAMES_ORIGIN: `http://127.0.0.1:${GAMES_PORT}`,
    NEXT_PUBLIC_PADDLE_ENV: "",
    NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "",
  });
  await until("the site", async () => (await fetch(`${base}/pricing`)).ok, 180, siteProc.log);
  const added = admin("gallery", "showcase");
  console.log("admin gallery showcase:", (added.stdout || added.stderr).trim().split("\n").at(-1));

  const firstId = (await (await fetch(`${apiBase}/public/gallery?sort=all&limit=1`)).json()).games?.[0]?.id;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  for (const [vw, vh] of [[1440, 900], [2560, 1440]]) {
    for (const dpr of [1, 1.5, 2]) {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
      const page = await ctx.newPage();
      // the icons' bytes per page: the optimizer's answers and the games origin's icon.png
      let bytes = 0;
      page.on("response", async (r) => {
        if (/\/_next\/image\?|\/icon\.png/.test(r.url())) bytes += (await r.body().catch(() => Buffer.alloc(0))).length;
      });
      for (const [name, path, sel] of [["home", "/?look=icons", ".app__icon img"], ["explore", "/explore?look=icons", ".gamecard__icon"], ["share", `/play/${firstId}?look=icons`, ".play__icon"]]) {
        bytes = 0;
        await page.goto(base + path, { waitUntil: "networkidle" });
        await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
        // every icon drawn: scrolled into view and decoded
        await page.evaluate(async (sel) => {
          for (const img of document.querySelectorAll(sel)) {
            img.scrollIntoView({ block: "center" });
            for (let i = 0; i < 40 && !(img.complete && img.naturalWidth > 0); i++) await new Promise((r) => setTimeout(r, 100));
          }
          window.scrollTo(0, 0);
        }, sel);
        await page.waitForTimeout(600);
        const icons = await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((i) => ({ src: i.currentSrc, nat: i.naturalWidth, css: Math.round(i.getBoundingClientRect().width) })), sel);
        report.push({ vw, dpr, page: name, bytes, icons });
        const file = `${name}-${vw}x${vh}-dpr${dpr}`;
        await page.screenshot({ path: join(out, `${file}.jpg`), type: "jpeg", quality: 80 });
        // crops: the first three icons at device pixels, beside the 1024 original drawn at the same device size
        const first = await page.locator(sel).first();
        await first.scrollIntoViewIfNeeded();
        const boxes = await page.evaluate((sel) => [...document.querySelectorAll(sel)].slice(0, 3).map((i) => { const r = i.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, src: i.currentSrc }; }), sel);
        for (const [n, b] of boxes.entries()) {
          if (!b.w) continue;
          await page.screenshot({ path: join(out, `crop-${file}-${n}.png`), clip: { x: b.x, y: b.y, width: b.w, height: b.h } });
        }
        console.log("wrote", file, icons.map((i) => `${i.css}css/${i.nat}nat`).join(" "));
      }
      await ctx.close();
    }
  }
  writeFileSync(join(out, "served.json"), JSON.stringify(report, null, 1));
} catch (e) {
  console.error("FAIL", e);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  stopAll();
  writeFileSync(tsconfig, tsconfigBefore);
}
