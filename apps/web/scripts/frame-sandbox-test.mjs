// The game frame's sandbox (components/GameFrame.tsx GAME_SANDBOX; security review 10-20), in a real browser (headless
// Edge) with nothing else running: a page on one origin (the site's stand-in) frames a fixture game on another (the games
// origin's), as GameFrame does, with the same `sandbox` and `allow`. The fixture game, after the player's click, tries
// every way a game's own JavaScript (Godot's JavaScriptBridge) has to send the page elsewhere: top.location, its href,
// replace(), parent.location, window.open(url, "_top") and a target="_top" link. With the sandbox the page must stay
// where it is, and what a game needs must still work: its scripts, saves (localStorage, IndexedDB), sound starting on
// the tap (Web Audio), its own full screen (allowed by `allow`), a link out opening a new tab (the Free mark's). Without
// the sandbox (the control) the same click must move the page: proof the test sees the hole it guards.
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/frame-sandbox-test.mjs
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const source = readFileSync(join(import.meta.dirname, "../src/components/GameFrame.tsx"), "utf8");
const sandbox = source.match(/export const GAME_SANDBOX =\s*"([^"]+)"/)?.[1];
const allow = source.match(/allow="([^"]+)"/)?.[1];
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
ok(!!sandbox && !/allow-top-navigation/.test(sandbox), `GameFrame's sandbox read, and it has no allow-top-navigation: "${sandbox}"`);
ok(allow === "autoplay; fullscreen", `GameFrame's allow kept: "${allow}"`);

const hits = [];
const serve = (pages) =>
  new Promise((resolve) => {
    const s = createServer((req, res) => {
      hits.push(`${s.address().port}${req.url}`);
      const page = pages(req.url);
      res.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
      res.end(page ?? "not here");
    });
    s.listen(0, () => resolve(s)); // every address, IPv4 and IPv6: localhost may be ::1
  });

// The fixture game: a full-frame canvas; the first click runs the attacks one by one, then reports what a game needs.
const game = (away) => `<!doctype html><html><body style="margin:0"><canvas id="c" style="width:100vw;height:100vh;display:block;background:#123"></canvas>
<a id="out" href="${away}/new-tab" target="_blank" rel="noopener">Made with</a>
<script>
const tries = [
  () => { top.location = "${away}/phished-1"; },
  () => { top.location.href = "${away}/phished-2"; },
  () => { top.location.replace("${away}/phished-3"); },
  () => { parent.location = "${away}/phished-4"; },
  () => { window.open("${away}/phished-5", "_top"); },
  () => { const a = document.createElement("a"); a.href = "${away}/phished-6"; a.target = "_top"; document.body.append(a); a.click(); },
];
window.result = null;
document.getElementById("c").addEventListener("click", async () => {
  const blocked = tries.map((t) => { try { t(); return false; } catch (e) { return true; } });
  let storage = false, idb = false, audio = "none";
  try { localStorage.setItem("save", "1"); storage = localStorage.getItem("save") === "1"; } catch (e) {}
  try { idb = await new Promise((r) => { const q = indexedDB.open("godot-save"); q.onsuccess = () => r(true); q.onerror = () => r(false); }); } catch (e) {}
  try { const ctx = new AudioContext(); await ctx.resume(); audio = ctx.state; } catch (e) { audio = String(e); }
  window.result = { blocked, storage, idb, audio, fullscreenEnabled: document.fullscreenEnabled, origin: location.origin };
});
</script></body></html>`;

// The share page comes from the site server itself (a page Playwright made up would count as public to the browser, which
// then refuses it a frame from this machine).
const site = await serve((url) => (url.startsWith("/share") ? sharePage(url.includes("sandbox=1")) : url.startsWith("/phished") || url.startsWith("/new-tab") ? "AWAY" : null));
const away = `http://127.0.0.1:${site.address().port}`;
const games = await serve((url) => (url === "/play.html" ? game(away) : null));
// The games origin as its own host name too (localhost, not 127.0.0.1): a different origin, as typeplay.dev is to typeplay.app.
const gamesUrl = `http://localhost:${games.address().port}/play.html`;
function sharePage(withSandbox) {
  return `<!doctype html><html><body style="margin:0">
<div id="box" style="width:800px;height:500px"><iframe id="f" src="${gamesUrl}" style="width:100%;height:100%;border:0" allow="${allow}" ${withSandbox ? `sandbox="${sandbox}"` : ""}></iframe></div>
</body></html>`;
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const withSandbox of [true, false]) {
    console.log(withSandbox ? "the share page's frame, sandboxed" : "the control: the same frame without the sandbox");
    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    const page = await context.newPage();
    const share = `${away}/share?sandbox=${withSandbox ? 1 : 0}`;
    await page.goto(share);
    const frame = page.frameLocator("#f");
    await frame.locator("#c").waitFor();
    hits.length = 0;
    await frame.locator("#c").click({ position: { x: 300, y: 200 } });
    await page.waitForTimeout(1500);
    const phished = hits.filter((h) => h.includes("/phished"));
    if (withSandbox) {
      ok(page.url() === share, `after the game's click the page is still the share page (${page.url()})`);
      ok(phished.length === 0, `no attack reached the other site (${phished.join(", ") || "none"})`);
      const child = page.frames().find((f) => f.url() === gamesUrl);
      const r = await child.evaluate(() => window.result);
      ok(r?.origin === new URL(gamesUrl).origin, `the game keeps its own origin (allow-same-origin), cross-origin to the page: ${r?.origin}`);
      ok(r?.storage && r?.idb, "the game's saves work: localStorage and IndexedDB");
      ok(r?.audio === "running", `sound starts on the tap: AudioContext ${r?.audio}`);
      ok(r?.fullscreenEnabled === true, "the game's own full screen is allowed (allow=fullscreen)");
      const tab = context.waitForEvent("page", { timeout: 5000 }).catch(() => null);
      await frame.locator("#out").click();
      const opened = await tab;
      await opened?.waitForLoadState().catch(() => {});
      ok(opened?.url() === `${away}/new-tab` && page.url() === share, `the Free mark's link opens a new tab (${opened?.url() ?? "none"}), the share page stays`);
      // The new tab leaves the sandbox (typeplay.app works as itself there): the flag, since a page can't see its own sandbox.
      ok(sandbox.split(" ").includes("allow-popups-to-escape-sandbox"), "...and leaves the sandbox (allow-popups-to-escape-sandbox)");
    } else {
      ok(page.url() !== share || phished.length > 0, `without the sandbox the game's click moves the page (${page.url()}): the test sees the hole`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  site.close();
  games.close();
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
