// The home page's "Then say what to change." demo, checked and pictured (2026-12-01): every version in content/demo.ts
// loads on the games origin's play.html as the demo plays it (?auto=1), with no console error, and is pictured ~4.5 s
// after it starts; then the home page's demo section at 1280, 390 and 320 px wide, once a version has been swapped in
// and once the thread has finished (the replay button shows), with the page's console errors listed.
// On a stack of its own (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free). Needs the
// API built (npm run build -w @typeplay/server) and the demo's builds in apps/games/builds (build-demo.mjs). From the
// repo root, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-demo.mjs [--out <folder>]
// Pictures go to --out (default .impeccable/review/demo). Exits 1 when a version or the page fails.
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { startStack, useOwnStack } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const outArg = process.argv.indexOf("--out");
const out = resolve(outArg >= 0 ? process.argv[outArg + 1] : join(root, ".impeccable/review/demo"));
mkdirSync(out, { recursive: true });
// The build ids, read from the content file as text (it is TypeScript): `id: "<build>"` in demoSteps.
const content = readFileSync(join(root, "apps/web/src/content/demo.ts"), "utf8");
const ids = [...content.split("export const demoSteps")[1].split("];")[0].matchAll(/\bid: "([a-z0-9-]+)"/g)].map((m) => m[1]);
if (!ids.length) throw new Error("no demo steps found in content/demo.ts");

let failures = 0;
const report = (ok, what) => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
};
// Console errors, page errors and failed loads (with their address). The browser's own favicon request is not the page's:
// the games origin serves only play.html, engines and builds, so its /favicon.ico is a 404 by design.
const watch = (page) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !/^Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("response", (r) => r.status() >= 400 && !r.url().endsWith("/favicon.ico") && errors.push(`${r.status()} ${r.url()}`));
  // A load the page stopped itself (the demo swapping a frame mid-load: net::ERR_ABORTED) is not a failure.
  page.on("requestfailed", (r) => !/ERR_ABORTED/.test(r.failure()?.errorText ?? "") && !r.url().endsWith("/favicon.ico") && errors.push(`failed ${r.url()}: ${r.failure()?.errorText}`));
  return errors;
};

const ports = await useOwnStack("demo", 3);
const stack = await startStack("demo", ports);
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });

  // 1. Each version, as the demo plays it.
  for (const [n, id] of ids.entries()) {
    const page = await browser.newPage({ viewport: { width: 1152, height: 648 } });
    const errors = watch(page);
    await page.goto(`${stack.gamesBase}/play.html?g=${id}&auto=1`, { waitUntil: "domcontentloaded" });
    const ready = await page
      .waitForFunction(() => document.getElementById("status")?.hidden === true, null, { timeout: 90_000 })
      .then(() => true, () => false);
    await page.waitForTimeout(4500);
    await page.screenshot({ path: join(out, `version-${n}-${id}.png`) });
    report(ready && errors.length === 0, `${id}: ${ready ? "plays" : "never started"}${errors.length ? `, console: ${errors.slice(0, 3).join(" | ")}` : ""}`);
    await page.close();
  }

  // 2. The home page's demo section at three widths: after the first swap and after the thread ends.
  for (const [width, height] of [[1280, 800], [390, 844], [320, 640]]) {
    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
    const page = await context.newPage();
    const errors = watch(page);
    await page.goto(`${stack.base}/`, { waitUntil: "load" });
    await page.evaluate(() => document.getElementById("how")?.scrollIntoView({ block: "start" }));
    const section = page.locator("#how");
    // The first version: its frame is there and its game has drawn (the poster gives way to the engine).
    const swapped = await page.waitForSelector(".demo__stage iframe", { timeout: 60_000 }).then(() => true, () => false);
    await page.waitForTimeout(6000);
    await section.screenshot({ path: join(out, `home-${width}-playing.png`) });
    const done = await page.waitForSelector(".demo__replay", { timeout: 180_000 }).then(() => true, () => false);
    await page.waitForTimeout(3000);
    await section.screenshot({ path: join(out, `home-${width}-finished.png`) });
    const own = errors.filter((e) => !/Download the React DevTools|\[HMR\]|\[Fast Refresh\]/.test(e));
    report(swapped && done && own.length === 0, `home page at ${width} px: ${swapped ? "a version swapped in" : "no version"}, ${done ? "finished" : "never finished"}${own.length ? `, console: ${own.slice(0, 3).join(" | ")}` : ""}`);
    await context.close();
  }
} finally {
  await browser?.close();
  stack.stop();
}
console.log(`pictures in ${out}`);
process.exit(failures ? 1 : 0);
