// Poster images for the home page's edit demo (content/demo.ts demoSteps): a picture of each running web build, taken
// the way the demo shows it (play.html?auto=1 presses Space a moment after the game is ready: the title gives way to
// play), so the poster before the engine runs matches the game that replaces it.
// Usage, from apps/web, through the CPU limiter: node ../../packages/agent/tools/cpu.mjs node scripts/posters.mjs
// The games origin (../games/scripts/serve.mjs) is started on a port picked free and stopped at the end.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { freePort } from "../../../scripts/test-run.mjs";

const web = join(import.meta.dirname, "..");
// The build ids, read from the content file as text (it is TypeScript): `id: "<build>"` in demoSteps.
const content = readFileSync(join(web, "src/content/demo.ts"), "utf8");
const slugs = [...content.split("export const demoSteps")[1].split("];")[0].matchAll(/\bid: "([a-z0-9-]+)"/g)].map((m) => m[1]);
mkdirSync(join(web, "public/games"), { recursive: true });

// Where a version's change shows later than the first few seconds: ms after the game is ready (Bubble Sub's sharks
// arrive ~6 s into wave 1, still inside the time the demo plays a version).
const playFor = { "bubble-sub-v2-sharks": 8500 };

const port = await freePort();
const games = spawn(process.execPath, [join(web, "../games/scripts/serve.mjs"), String(port)], { stdio: "ignore", windowsHide: true });
let browser;
try {
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://127.0.0.1:${port}/play.html`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch({ channel: "msedge", headless: true });
  for (const slug of slugs) {
    const page = await browser.newPage({ viewport: { width: 1128, height: 564 } });
    await page.goto(`http://127.0.0.1:${port}/play.html?g=${slug}&auto=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.getElementById("status")?.hidden === true, null, { timeout: 90000 });
    // auto=1's first Space comes 0.9 s after the game is ready; then a few seconds of play, where its change shows.
    await page.waitForTimeout(playFor[slug] ?? 4000);
    const jpeg = await page.screenshot({ type: "jpeg", quality: 82 });
    // Its origin in a JPEG comment, like the other game pictures here (README "public/games").
    const note = Buffer.from(`impeccable:prompt Origin: screenshot of a real TypePlay game, not generated art: the build ${slug} on the games origin (content/demo.ts), played by play.html?auto=1.`);
    const com = Buffer.concat([Buffer.from([0xff, 0xfe, (note.length + 2) >> 8, (note.length + 2) & 0xff]), note]);
    writeFileSync(join(web, `public/games/${slug}.jpg`), Buffer.concat([jpeg.subarray(0, 2), com, jpeg.subarray(2)]));
    console.log("wrote", slug);
    await page.close();
  }
} finally {
  await browser?.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(games.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else games.kill();
}
