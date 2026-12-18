// The demo clip's play scenes (2026-12-17), run by demo-clip.mjs with its stack up (as a command file:
// `export { default } from ".../demo-play.mjs"` in rawDir/cmd/). Plays the real version 1 match-3 for real: each move is
// read off a fresh picture of the board (the fruit under each cell by its colours, the board's geometry from the game's own
// board_view.gd: 8x8 cells of 80 at (40, 280) in a 720x1280 view), the best swap that makes a line is swiped (a mouse drag
// on the computer, CDP touch on the phone), and the board is read again after the pops settle. Nothing is staged.
import sharp from "sharp";

/** A match-3 game's board as the reader sees it: the view, the cells (size, top-left corner, columns, rows), each piece
 * kind's body colour (sRGB 0-255, index = kind) and, where two kinds share a colour, `twin`: the pair and the colour of the
 * marks only the second has. DEMO is the demo game's (rzd59w8z4g, from its board_view.gd and fruit.gd: apple, strawberry,
 * orange, grape, lemon; the strawberry's seeds tell it from the apple). Other games pass their own (play-level1.mjs). */
const DEMO = {
  view: [720, 1280],
  cell: 80,
  origin: [40, 280],
  cols: 8,
  rows: 8,
  ref: [
    [245, 66, 77],
    [250, 77, 97],
    [255, 153, 41],
    [153, 92, 235],
    [255, 230, 71],
  ],
  twin: { pair: [0, 1], mark: [255, 235, 128] },
};
const VIEW = DEMO.view;

/** Where the game's 720x1280 view sits on the page (CSS px): the canvas, letterboxed by Godot's "keep" stretch. */
async function viewBox(page) {
  const frame = page.frameLocator("iframe").first();
  const b = await frame.locator("canvas").first().boundingBox();
  const s = Math.min(b.width / VIEW[0], b.height / VIEW[1]);
  return { s, x: b.x + (b.width - VIEW[0] * s) / 2, y: b.y + (b.height - VIEW[1] * s) / 2 };
}
const cellCss = (v, c, r, geo = DEMO) => [v.x + (geo.origin[0] + (c + 0.5) * geo.cell) * v.s, v.y + (geo.origin[1] + (r + 0.5) * geo.cell) * v.s];

/** The fruit on each cell, read off a picture of the page: per cell, the patch's pixels nearest each body colour. */
async function readBoard(page, v, dpr, geo = DEMO) {
  const buf = await page.screenshot({ type: "png" });
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const grid = [];
  const { ref, twin } = geo;
  for (let r = 0; r < geo.rows; r++) {
    const row = [];
    for (let c = 0; c < geo.cols; c++) {
      const [cx, cy] = cellCss(v, c, r, geo);
      const counts = ref.map(() => 0);
      let seeds = 0;
      const half = geo.cell * 0.275 * v.s;
      for (let dy = -half; dy <= half; dy += 1 / dpr) {
        for (let dx = -half; dx <= half; dx += 1 / dpr) {
          const px = Math.round((cx + dx) * dpr);
          const py = Math.round((cy + dy) * dpr);
          if (px < 0 || py < 0 || px >= info.width || py >= info.height) continue;
          const i = (py * info.width + px) * 3;
          const p = [data[i], data[i + 1], data[i + 2]];
          const d = ref.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
          const k = d.indexOf(Math.min(...d));
          if (d[k] < 26) counts[k]++;
          if (twin && Math.hypot(p[0] - twin.mark[0], p[1] - twin.mark[1], p[2] - twin.mark[2]) < 22) seeds++;
        }
      }
      let k = counts.indexOf(Math.max(...counts));
      if (counts[k] < 8) k = -1;
      // Two kinds of one colour (the demo's apple and strawberry, close reds): the second has the marks (seeds).
      if (twin && twin.pair.includes(k)) {
        const [a, b] = twin.pair;
        k = seeds > 3 ? b : counts[a] >= counts[b] ? a : b;
      }
      row.push(k);
    }
    grid.push(row);
  }
  return grid;
}

/** Every swap that makes a line of 3+, with the number of fruit it clears (longest first, then lowest on the board). */
function moves(g) {
  const rows = g.length;
  const cols = g[0].length;
  const lineAt = (b, r, c) => {
    const k = b[r][c];
    if (k < 0) return 0;
    let h = 1;
    for (let x = c - 1; x >= 0 && b[r][x] === k; x--) h++;
    for (let x = c + 1; x < cols && b[r][x] === k; x++) h++;
    let v = 1;
    for (let y = r - 1; y >= 0 && b[y][c] === k; y--) v++;
    for (let y = r + 1; y < rows && b[y][c] === k; y++) v++;
    return (h >= 3 ? h : 0) + (v >= 3 ? v : 0);
  };
  const found = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr;
        const c2 = c + dc;
        if (r2 >= rows || c2 >= cols || g[r][c] < 0 || g[r2][c2] < 0 || g[r][c] === g[r2][c2]) continue;
        const b = g.map((row) => row.slice());
        [b[r][c], b[r2][c2]] = [b[r2][c2], b[r][c]];
        const score = lineAt(b, r, c) + lineAt(b, r2, c2);
        if (score) found.push({ a: [c, r], b: [c2, r2], score: score * 10 + Math.max(r, r2) });
      }
  return found.sort((x, y) => y.score - x.score);
}

async function swipe(page, touch, [x1, y1], [x2, y2]) {
  if (!touch) {
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    return;
  }
  // A finger: tap the fruit, then its neighbour (the game takes both a swipe and two taps; CDP touch swipes fail in headless Edge).
  await page.touchscreen.tap(x1, y1);
  await page.waitForTimeout(180);
  await page.touchscreen.tap(x2, y2);
}
async function tap(page, touch, x, y) {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** One take: the game page fresh, the poster's Play, the title card's tap, then `count` real moves, screencast. */
async function take(ctx, page, tag, size, { touch, fullscreen, count }) {
  const { base, state, cast, log } = ctx;
  await page.goto(`${base}/games/${state.projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.scrollTo(0, 0));
  const poster = page.locator(".gameframe__play").filter({ visible: true }).first();
  await poster.waitFor({ timeout: 60_000 });
  const rec = await cast(page, tag, size);
  await page.waitForTimeout(1200);
  if (touch) await poster.tap();
  else await poster.click();
  await page.frameLocator("iframe").first().locator("canvas").first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(7000);
  if (fullscreen) {
    const pill = page.getByRole("button", { name: /full ?screen/i }).filter({ visible: true }).first();
    await pill.click().catch((e) => log("fullscreen pill", e.message));
    await page.waitForTimeout(1500);
  }
  let v = await viewBox(page);
  // The title card: one tap in the middle starts the level.
  await tap(page, touch, v.x + 360 * v.s, v.y + 900 * v.s);
  await page.waitForTimeout(1800);
  const dpr = await page.evaluate(() => devicePixelRatio);
  const played = [];
  for (let i = 0; i < count; i++) {
    v = await viewBox(page);
    const g = await readBoard(page, v, dpr);
    const m = moves(g)[0];
    if (!m) {
      played.push({ i, none: true, grid: g.map((r) => r.join("")).join("/") });
      await page.waitForTimeout(800);
      continue;
    }
    await swipe(page, touch, cellCss(v, ...m.a), cellCss(v, ...m.b));
    played.push({ i, a: m.a, b: m.b, score: m.score, grid: g.map((r) => r.join("")).join("/") });
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(1500);
  await rec.stop();
  await page.screenshot({ path: `${ctx.raw}/${tag}-end.png` });
  if (fullscreen) await page.keyboard.press("Escape").catch(() => {});
  log(`${tag}: ${played.filter((p) => !p.none).length} of ${count} moves`);
  return played;
}

/** The bill: the game page's chat with "N credits used" and the reply's line, held a few seconds. */
async function bill(ctx, page, tag, size, touch) {
  await page.goto(`${ctx.base}/games/${ctx.state.projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  if (touch) {
    const chat = page.getByRole("tab", { name: "Chat" }).or(page.getByRole("button", { name: "Chat" })).or(page.getByRole("link", { name: "Chat" })).first();
    await chat.tap().catch(() => {});
    await page.waitForTimeout(1500);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  const rec = await cast(page, tag, size);
  // A screencast sends a frame only on a change: a tiny scroll and back gives the first and the last.
  await page.waitForTimeout(500);
  await page.mouse.move(10, 10);
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.scrollBy(0, 1));
  await page.evaluate(() => window.scrollBy(0, -1));
  await rec.stop();
  return ctx.cast && true;
}

export default async function play(ctx, { only, count = 14 } = {}) {
  const { desk, phone, DESK, PHONE } = ctx;
  const out = {};
  if (!only || only === "d") out.d = await take(ctx, desk, "d-play", DESK, { touch: false, fullscreen: true, count });
  if (!only || only === "p") out.p = await take(ctx, phone, "p-play", PHONE, { touch: true, fullscreen: false, count });
  if (!only || only === "bill") {
    await bill(ctx, desk, "d-bill", DESK, false);
    await bill(ctx, phone, "p-bill", PHONE, true);
  }
  return out;
}
export { readBoard, moves, viewBox, cellCss, swipe, tap, VIEW, DEMO };
