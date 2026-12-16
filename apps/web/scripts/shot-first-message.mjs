// A stranger's way to the first message (2026-12-16, docs/beta/first-message-walk-2026-12-16.md): a brand-new Free
// account, as live shows it (open sign-up, Google's button on, no dev sign-in box), at 1440x900 and 390x844 (a phone,
// touch), in both orders:
//   A  home -> type an idea -> Make my game -> /create signed out -> Google -> back on /create -> Build -> the wait -> the game
//   B  home -> the status bar's Sign in (nothing typed) -> Google -> where it lands -> /create -> type -> Build
// A stack of its own (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free, fake builds).
// Google's script is the stand-in (gis-stub.mjs) and Supabase's id_token grant is answered in the test browser, as
// shot-signin does; nothing leaves this PC. The build's prompt gets " LONG" (the fake agent's ~45 s build) so the wait can
// be photographed. Build the API first, then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-first-message.mjs [outDir]
// Shots and notes.json (per step: the address, the first screen's words, the idea box, what is asked) in
// .impeccable/review/first-message/.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pageShot, startStack, useOwnStack } from "./dev-env.mjs";
import { GIS_STUB } from "./gis-stub.mjs";

const root = join(import.meta.dirname, "../../..");
const out = process.argv[2] ?? join(root, ".impeccable/review/first-message");
mkdirSync(out, { recursive: true });

const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
const SUPABASE_HOST = new URL(pick("supabase:url")).host;

const ports = await useOwnStack("first_message", 3);
const stack = await startStack("first-message", ports, { site: { NEXT_PUBLIC_GOOGLE_BUTTON: "1", NEXT_PUBLIC_DEV_AUTH: "" } });
const { base } = stack;
const stamp = Date.now().toString(36);
const IDEA = "A fox who collects berries in a forest before night falls";
const notes = [];
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const leaked = [];

const claimsOf = (jwt) => JSON.parse(Buffer.from(String(jwt).split(".")[1] ?? "", "base64url").toString() || "{}");
const cors = (req) => ({ "access-control-allow-origin": req.headers()["origin"] ?? "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" });
async function wire(ctx) {
  await ctx.route(
    () => true,
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
      if (url.host === "accounts.google.com" && url.pathname === "/gsi/client") return route.fulfill({ status: 200, contentType: "text/javascript", body: GIS_STUB });
      if (url.host === SUPABASE_HOST && url.pathname === "/auth/v1/token") {
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
        const body = JSON.parse(req.postData() || "{}");
        const claims = claimsOf(body.id_token);
        const now = Math.floor(Date.now() / 1000);
        const id = createHash("sha256").update(claims.email ?? "x").digest("hex");
        return route.fulfill({
          status: 200,
          headers: cors(req),
          contentType: "application/json",
          body: JSON.stringify({
            access_token: `dev:${claims.email}`,
            token_type: "bearer",
            expires_in: 3600,
            expires_at: now + 3600,
            refresh_token: `stub-${stamp}`,
            user: {
              id: `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`,
              aud: "authenticated",
              role: "authenticated",
              email: claims.email,
              app_metadata: { provider: "google", providers: ["google"] },
              user_metadata: { full_name: "New Person", email: claims.email },
              identities: [],
              created_at: new Date().toISOString(),
            },
          }),
        });
      }
      if (url.host === SUPABASE_HOST && url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors(req) });
      leaked.push(`${req.method()} ${url.origin}${url.pathname}`);
      return route.abort("blockedbyclient");
    },
  );
}

/** What the first screen shows: the words of every visible element whose box starts inside the viewport, in order. */
const firstScreen = (page) =>
  page.evaluate(() => {
    const vh = window.innerHeight;
    const seen = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent.replace(/\s+/g, " ").trim();
      const el = n.parentElement;
      if (!t || !el || el.closest(".sr-only, nextjs-portal, script, style, [hidden], [aria-hidden=true]")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > vh) continue;
      if (getComputedStyle(el).visibility === "hidden" || Number(getComputedStyle(el).opacity) === 0) continue;
      seen.push(t);
    }
    return seen.join(" | ").slice(0, 1600);
  });
const ideaBox = (page) => page.evaluate(() => [...document.querySelectorAll("#idea")].find((e) => e.getClientRects().length)?.value ?? null);

async function step(page, tag, label) {
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
  await page.waitForTimeout(600);
  // Where the next step is on the screen as it is now (px from the viewport's top; past its height = out of view), read
  // before the whole-page picture, which on a phone context puts the scroll back to the top.
  const at = await page.evaluate(() => {
    const top = (sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      return el ? Math.round(el.getBoundingClientRect().top) : null;
    };
    return { signin: top(".make__signin"), build: top(".make__send button[type=submit]"), focus: document.activeElement?.textContent?.trim().slice(0, 30) ?? null };
  });
  await pageShot(page, { path: join(out, `${tag}.png`), fullPage: false });
  const firstWords = await firstScreen(page);
  await pageShot(page, { path: join(out, `${tag}-full.png`), fullPage: true });
  const note = { tag, label, url: page.url().replace(base, ""), idea: await ideaBox(page), at, firstScreen: firstWords };
  notes.push(note);
  console.log(`wrote ${tag}: ${note.url}`);
}

const hydrated = (page, sel) =>
  page.waitForFunction((s) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length);
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, sel, { timeout: 300_000 });

async function google(page, email) {
  const btn = page.locator(".stub-gis").first();
  await btn.waitFor({ timeout: 120_000 });
  await page.evaluate((e) => (window.__gis.email = e), email);
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
}

/** Build my game, through the cost question when it asks; then the wait and the game. */
async function build(page, tag) {
  const go = page.locator(".make__send button[type=submit]").filter({ visible: true }).first();
  await go.waitFor({ timeout: 120_000 });
  // The fake agent's ~45 s build, so the wait can be seen.
  const box = page.locator("#idea").filter({ visible: true }).first();
  await box.fill(`${await box.inputValue()} LONG`);
  await go.click();
  await page.waitForTimeout(800);
  const asked = await page.locator(".make .ask").filter({ visible: true }).count();
  if (asked) {
    await step(page, `${tag}-asked`, "Build pressed: the cost question");
    await page.locator(".make .ask").filter({ visible: true }).getByRole("button").first().click();
  }
  await page.waitForURL(/\/games\//, { timeout: 120_000 });
  await page.waitForTimeout(3_000);
  await step(page, `${tag}-wait`, "The wait, a few seconds in");
  await page.waitForTimeout(20_000);
  await step(page, `${tag}-wait2`, "The wait, ~25 s in");
  await page.locator("iframe").first().waitFor({ timeout: 120_000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(25_000);
  await step(page, `${tag}-game`, "The first game");
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const phone = w < 800;
    const ctxOpts = { viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone };

    // ---- Order A: idea first, then sign in
    {
      const tag = `A-${w}`;
      const ctx = await browser.newContext(ctxOpts);
      await wire(ctx);
      const page = await ctx.newPage();
      await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 300_000 });
      await hydrated(page, "#prompt");
      await step(page, `${tag}-1-home`, "Home, first screen");
      await page.fill("#prompt", IDEA);
      await step(page, `${tag}-2-typed`, "Home, the idea typed");
      await page.getByRole("button", { name: "Make my game" }).first().click();
      await page.waitForURL(/\/create/, { timeout: 120_000 });
      await page.locator(".stub-gis").first().waitFor({ timeout: 300_000 });
      await step(page, `${tag}-3-create-out`, "/create signed out, the idea carried");
      check(`${tag}: the idea reaches /create signed out`, (await ideaBox(page)) === IDEA || (await page.content()).includes(IDEA), String(await ideaBox(page)));
      await google(page, `stranger-a${w}-${stamp}@dev.test`);
      await page.locator(".stub-gis").first().waitFor({ state: "detached", timeout: 120_000 });
      await hydrated(page, "#idea");
      await page.waitForTimeout(1_500);
      await step(page, `${tag}-4-create-in`, "Back on /create, signed in");
      check(`${tag}: the idea survives the sign-in`, (await ideaBox(page)) === IDEA, String(await ideaBox(page)));
      const back = notes.at(-1).at;
      check(`${tag}: back from the sign-in, Build is on the screen`, back.build !== null && back.build > 0 && back.build < h, JSON.stringify(back));
      const out = notes.at(-2).at;
      check(`${tag}: signed out, the sign-in is on the first screen`, out.signin !== null && out.signin < h - 60, JSON.stringify(out));
      await build(page, `${tag}-5`);
      await ctx.close();
    }

    // ---- Order B: sign in first, nothing typed
    {
      const tag = `B-${w}`;
      const ctx = await browser.newContext(ctxOpts);
      await wire(ctx);
      const page = await ctx.newPage();
      await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 300_000 });
      await hydrated(page, "#prompt");
      const pill = page.getByRole("link", { name: "Sign in" }).first();
      await pill.click();
      await page.waitForURL(/\/create/, { timeout: 120_000 });
      await page.locator(".stub-gis").first().waitFor({ timeout: 300_000 });
      await step(page, `${tag}-1-signin`, "The status bar's Sign in: /create?signin=1");
      await google(page, `stranger-b${w}-${stamp}@dev.test`);
      await page.waitForTimeout(4_000);
      await step(page, `${tag}-2-landed`, "Where the sign-in lands");
      if (!/\/create/.test(page.url())) {
        await page.goto(`${base}/create`, { waitUntil: "domcontentloaded", timeout: 300_000 });
        await step(page, `${tag}-3-create`, "/create, signed in, nothing typed");
      }
      await hydrated(page, "#idea");
      await page.locator("#idea").filter({ visible: true }).first().fill(IDEA);
      await step(page, `${tag}-4-typed`, "/create, the idea typed");
      await build(page, `${tag}-5`);
      await ctx.close();
    }
  }
} catch (e) {
  console.error(e);
  check("the walk ran to the end", false, e.message);
} finally {
  writeFileSync(join(out, "notes.json"), JSON.stringify(notes, null, 2));
  await browser.close().catch(() => {});
  stack.stop();
}
check("nothing asked for outside this PC", leaked.length === 0, leaked.slice(0, 5).join(", "));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed; notes in ${join(out, "notes.json")}`);
process.exit(failed ? 1 : 0);
