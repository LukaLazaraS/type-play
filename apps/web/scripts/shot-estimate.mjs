// The cost line and the cap warning next to Build on /create (PLAN package 10, 2026-12-18): a test and its pictures.
// On a stack of its own (dev-env.mjs startStack: a database of the run's own, ports picked free), a new Free test user
// signs in with "Dev sign-in"; the API's real GET /estimate gives the numbers, and GET /me's credits are set per case in
// the browser (the ledger counts only real charges toward the day, and a real build costs real money):
//   fresh   Free, 20 this month, 5 left today         a Fast new game can pass today's 5: the warning shows, Build stays on
//   used1   Free, 1 of 5 used today (4 left)          the same, with "tomorrow" as the way to start with the full 5
//   used3   Free, 3 of 5 used today (2 left)          below the build's low end: Build is off (the plan's start rule) and
//                                                     the line says how many are left and what it needs
//   month   Free, 4 left this month, 4 left today     the month's credits are the limit: the warning names them
// Pictures of the Build area at 390 and 1440 px, 100% and 200% text, into <outDir>/<label>-<case>-<size>.png.
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-estimate.mjs <outDir> <label> [--check]
// --check fails the run when the warning is missing where it must show, or shows where it must not.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { doubleText, startStack, useOwnStack } from "./dev-env.mjs";

const out = process.argv[2] ?? join(import.meta.dirname, "../../../.impeccable/review/estimate");
const label = process.argv[3] ?? "shot";
const check = process.argv.includes("--check");
mkdirSync(out, { recursive: true });

const CASES = {
  fresh: { available: 20, todayLeft: 5, warn: "day", buildOn: true },
  used1: { available: 19, todayLeft: 4, warn: "day", buildOn: true },
  used3: { available: 17, todayLeft: 2, warn: null, buildOn: false },
  month: { available: 4, todayLeft: 4, warn: "month", buildOn: true },
};
const SIZES = [
  { name: "390", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: "1440", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
];

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

const stack = await startStack("estimate", await useOwnStack("estimate", 3), {
  // Billing on in the site (Paddle sandbox mode, a test_ token: nothing real is called), as on typeplay.app: the warning's link.
  api: { PADDLE_ENV: "", PADDLE_API_KEY: "" },
  site: { NEXT_PUBLIC_PADDLE_ENV: "sandbox", NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "test_shots" },
});
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const stamp = Date.now().toString(36);
  for (const size of SIZES) {
    const { name, ...opts } = size;
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    let credits = CASES.fresh;
    // GET /me with this case's credits; everything else is the API's own answer.
    await page.route(
      (u) => u.href.startsWith(stack.apiBase) && new URL(u).pathname === "/me",
      async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const res = await route.fetch();
        const body = await res.json();
        body.credits = { ...body.credits, available: credits.available, todayLeft: credits.todayLeft };
        await route.fulfill({ response: res, json: body });
      },
    );
    await page.goto(`${stack.base}/create?prompt=${encodeURIComponent("Make a match-3 puzzle game with cute fruit.")}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.locator("#dev-email").waitFor({ timeout: 60_000 });
    await page.fill("#dev-email", `estimate-${name}-${stamp}@dev.test`);
    await page.getByRole("button", { name: "Dev sign-in" }).click();
    const build = page.getByRole("button", { name: "Build my game" });
    await build.waitFor({ timeout: 30_000 });
    for (const [id, c] of Object.entries(CASES)) {
      credits = c;
      await page.reload({ waitUntil: "domcontentloaded" });
      await build.waitFor({ timeout: 30_000 });
      await page.locator(".make__send .figures").waitFor({ timeout: 30_000 });
      // The dev server's Next.js badge sits over the Build area on a phone: not part of the page.
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.waitForTimeout(400);
      const kind = await page.locator("[data-cap-warning]").getAttribute("data-cap-warning").catch(() => null);
      const warning = page.locator("[data-cap-warning]");
      const shown = await warning.isVisible();
      const words = shown ? (await warning.innerText()).replace(/\s+/g, " ").trim() : "";
      const cost = (await page.locator(".make__send .figures").innerText()).trim();
      const balance = (await page.locator(".make__balance").innerText()).replace(/\s+/g, " ").trim();
      const enabled = await build.isEnabled();
      console.log(`  ${name} ${id}: cost "${cost}"; balance "${balance}"; Build ${enabled ? "on" : "off"}${shown ? `; warning "${words}"` : ""}`);
      if (check) {
        ok(shown === !!c.warn && (!c.warn || kind === c.warn), `${name} ${id}: ${c.warn ? `the ${c.warn === "month" ? "warning (hot dot)" : "quiet note"} shows` : "nothing shows"} before Build`);
        ok(enabled === c.buildOn, `${name} ${id}: Build is ${c.buildOn ? "on (never blocked by the warning)" : "off (below the build's low end)"}`);
        if (c.warn && shown) {
          // Above Build in the reading order, so it is read before Build is pressed.
          const before = await page.evaluate(() => {
            const w = document.querySelector("[data-cap-warning]");
            const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Build my game"));
            return !!w && !!b && !!(w.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          });
          ok(before, `${name} ${id}: the warning comes before Build`);
        }
        if (id === "used3") ok(/only 2 today/.test(balance), `${name} used3: the line names the 2 left today`);
      }
      for (const text of ["100", "200"]) {
        if (text === "200") await doubleText(page);
        await page.locator(".make__go").scrollIntoViewIfNeeded();
        await page.evaluate(() => {
          // Build at the frame's foot, so the note and Build are in one picture (at 200% on a phone the note's top may be cut).
          const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.includes("Build my game"));
          if (b) window.scrollBy(0, b.getBoundingClientRect().bottom - window.innerHeight + 24);
        });
        await page.waitForTimeout(250);
        await page.screenshot({ path: join(out, `${label}-${id}-${name}-text${text}.png`) });
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  stack.stop();
}
if (check && failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log(`\nPictures in ${out}`);
