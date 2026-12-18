// The demo clip's play takes without the app's stack (2026-12-17: the recorder's stack had ended after the build): the
// version 1 build on the games origin's own play page (what the app's "Open in a new tab" opens), served by
// apps/games/scripts/serve.mjs on a free port, in the clip's two viewports, played for real by demo-play.mjs's reader.
// v2: the game's own sound is taken in the same take (demo-audio-tap.mjs): <tag>/audio.wav and audio.wav.json.
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-play-alone.mjs <buildId> [d|p|both] [moves] [rawDir] [geometry.json]
// geometry.json (v3, 2026-12-18): another match-3 build's board, as play-level1.mjs takes it (demo-play.mjs DEMO's fields,
// `start`: the title card's tap, `card`: the Level clear card's button, `cardHold`: ms the card stays before its button is
// tapped, as a player reads it), so a newer build of the demo's sentence can be played.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freePorts } from "../../../scripts/test-run.mjs";
import { addAudioTap, AUDIO_ARGS, saveAudio } from "./demo-audio-tap.mjs";
import { cellCss, DEMO, moves, readBoard, swipe, tap } from "./demo-play.mjs";

const root = join(import.meta.dirname, "../../..");
const [buildId, which = "both", moveCount = "14", rawArg, geoArg] = process.argv.slice(2);
const geo = { ...DEMO, start: [360, 900], card: [360, 642], ...(geoArg ? JSON.parse(readFileSync(geoArg, "utf8")) : {}) };
const VIEW = geo.view;
const raw = rawArg ?? join(root, "docs/launch/demo/raw");
const [port] = await freePorts(1);
const games = spawn(process.execPath, [join(root, "apps/games/scripts/serve.mjs"), String(port)], { cwd: root, stdio: "ignore", windowsHide: true });
const log = (...a) => {
  const line = `[play] ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`;
  console.log(line);
  appendFileSync(join(raw, "log.txt"), line + "\n");
};
async function cast(page, tag, [w, h]) {
  const dir = join(raw, tag);
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const f = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(join(dir, f), Buffer.from(data, "base64"));
    frames.push({ f, t: metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: w, maxHeight: h });
  return {
    async stop() {
      await cdp.send("Page.stopScreencast").catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      frames.push({ end: Date.now() / 1000 });
      writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
      await cdp.detach().catch(() => {});
    },
  };
}
const viewBoxOn = async (page) => {
  const b = await page.locator("canvas").first().boundingBox();
  const s = Math.min(b.width / VIEW[0], b.height / VIEW[1]);
  return { s, x: b.x + (b.width - VIEW[0] * s) / 2, y: b.y + (b.height - VIEW[1] * s) / 2 };
};

const browser = await chromium.launch({ channel: "msedge", headless: true, args: AUDIO_ARGS });
try {
  await new Promise((r) => setTimeout(r, 1500));
  const url = `http://127.0.0.1:${port}/play.html?g=${encodeURIComponent(buildId)}`;
  const runs = [
    ["d", "d-play", [1920, 1080], { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }, false],
    ["p", "p-play", [1080, 2338], { viewport: { width: 1080, height: 2338 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, true],
  ].filter(([k]) => which === "both" || which === k);
  const out = {};
  for (const [k, tag, size, opts, touch] of runs) {
    const ctx = await browser.newContext(opts);
    await addAudioTap(ctx);
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const rec = await cast(page, tag, size);
    await page.locator("canvas").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(8000);
    let v = await viewBoxOn(page);
    await tap(page, touch, v.x + geo.start[0] * v.s, v.y + geo.start[1] * v.s); // the title card: tap to start
    await page.waitForTimeout(2000);
    const played = [];
    for (let i = 0; i < Number(moveCount); i++) {
      v = await viewBoxOn(page);
      const g = await readBoard(page, v, opts.deviceScaleFactor, geo);
      const m = moves(g)[0];
      played.push({ i, m: m ? `${m.a}>${m.b}` : null, grid: g.map((r) => r.join("")).join("/") });
      // A card over the board (Level clear!, Out of moves): its button, as a player taps it.
      const covered = g.flat().filter((k) => k < 0).length > (geo.cols * geo.rows) / 4;
      if (covered) {
        played.at(-1).m = "card";
        await page.waitForTimeout(geo.cardHold ?? 0);
        await tap(page, touch, v.x + geo.card[0] * v.s, v.y + geo.card[1] * v.s);
      } else if (m) await swipe(page, touch, cellCss(v, ...m.a, geo), cellCss(v, ...m.b, geo));
      await page.waitForTimeout(1600);
      if (i === 0) await page.screenshot({ path: join(raw, `${tag}-move1.png`) });
    }
    await page.waitForTimeout(1500);
    await rec.stop();
    log(tag, "sound", await saveAudio(page, join(raw, tag, "audio.wav")));
    await page.screenshot({ path: join(raw, `${tag}-end.png`) });
    out[k] = played;
    log(tag, played.filter((p) => p.m).length, "moves");
    await ctx.close();
  }
  writeFileSync(join(raw, `play-moves-${which}.json`), JSON.stringify(out, null, 1));
} finally {
  await browser.close().catch(() => {});
  spawnSync("taskkill", ["/pid", String(games.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
}
