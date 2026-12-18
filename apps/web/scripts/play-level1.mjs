// How many moves a match-3 build's level 1 takes, played for real (2026-12-18, the level-1 rule in
// packages/agent/genres/puzzle/GENRE.md): the build on the games origin's own play page (apps/games/scripts/serve.mjs on
// a free port, no stack), a 720x1280 page so one page pixel is one game pixel, the title card tapped, then demo-play.mjs's
// reader each move: the board read off a picture once it stops changing (cascades end), its best line swiped (a mouse
// drag), until a card covers the board (Level clear! / Out of moves). A swipe the game bounced back (the board unchanged)
// is not counted. Each play is a fresh
// page, so a fresh random board. Prints the moves per play and leaves <outDir>/level1-<buildId>-<n>.png (the card).
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/play-level1.mjs <buildId> [plays=3] [geometry.json or -] [outDir]
// geometry.json: the game's board as demo-play.mjs's DEMO has it (view, cell, origin, cols, rows, ref, twin), plus
// `start`: where to tap the title card ([360, 900] if left out). Left out: the demo game's.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { freePorts } from "../../../scripts/test-run.mjs";
import { cellCss, DEMO, moves, readBoard, swipe, tap } from "./demo-play.mjs";

const root = join(import.meta.dirname, "../../..");
const [buildId, playsArg = "3", geoArg, outArg] = process.argv.slice(2);
if (!buildId) throw new Error("usage: play-level1.mjs <buildId> [plays] [geometry.json] [outDir]");
const geo = { ...DEMO, start: [360, 900], ...(geoArg && geoArg !== "-" ? JSON.parse(readFileSync(geoArg, "utf8")) : {}) };
const out = outArg ?? join(root, "data/tmp/play-level1");
mkdirSync(out, { recursive: true });
const MAX_MOVES = 60;

const [port] = await freePorts(1);
const games = spawn(process.execPath, [join(root, "apps/games/scripts/serve.mjs"), String(port)], { cwd: root, stdio: "ignore", windowsHide: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const viewOn = async (page) => {
  const b = await page.locator("canvas").first().boundingBox();
  const s = Math.min(b.width / geo.view[0], b.height / geo.view[1]);
  return { s, x: b.x + (b.width - geo.view[0] * s) / 2, y: b.y + (b.height - geo.view[1] * s) / 2 };
};
const key = (g) => g.map((r) => r.join(",")).join("/");
const covered = (g) => g.flat().filter((k) => k < 0).length > (geo.cols * geo.rows) / 4;

const results = [];
try {
  await new Promise((r) => setTimeout(r, 1500));
  for (let n = 1; n <= Number(playsArg); n++) {
    const ctx = await browser.newContext({ viewport: { width: geo.view[0], height: geo.view[1] }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/play.html?g=${encodeURIComponent(buildId)}`, { waitUntil: "domcontentloaded" });
    await page.locator("canvas").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(8000);
    let v = await viewOn(page);
    await tap(page, false, v.x + geo.start[0] * v.s, v.y + geo.start[1] * v.s);
    await page.waitForTimeout(2000);
    let counted = 0;
    let bounced = 0;
    let ended = null;
    // The board once it stops changing (two reads 0.6 s apart the same): a long cascade runs for seconds, and the
    // game takes no swipe meanwhile.
    const settle = async () => {
      let prev = null;
      for (let i = 0; i < 60; i++) {
        v = await viewOn(page);
        const g = await readBoard(page, v, 1, geo);
        if (prev && key(g) === key(prev)) return g;
        prev = g;
        await page.waitForTimeout(600);
      }
      return prev;
    };
    let g = await settle();
    while (counted + bounced < MAX_MOVES) {
      if (covered(g)) {
        ended = "card";
        break;
      }
      const m = moves(g)[0];
      if (!m) {
        ended = "no move read";
        break;
      }
      await swipe(page, false, cellCss(v, ...m.a, geo), cellCss(v, ...m.b, geo));
      await page.waitForTimeout(800);
      const after = await settle();
      if (key(after) === key(g)) bounced++;
      else counted++;
      g = after;
    }
    const shot = join(out, `level1-${buildId}-${n}.png`);
    await page.screenshot({ path: shot });
    results.push({ play: n, moves: counted, bounced, ended, shot });
    console.log(JSON.stringify(results.at(-1)));
    await ctx.close();
  }
  const mv = results.map((r) => r.moves).sort((a, b) => a - b);
  console.log(`${buildId}: moves to the level-1 card ${mv.join(", ")} (median ${mv[Math.floor(mv.length / 2)]})`);
} finally {
  await browser.close().catch(() => {});
  spawnSync("taskkill", ["/pid", String(games.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
}
