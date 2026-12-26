// A stranger's way to the first message (2026-12-16, docs/beta/first-message-walk-2026-12-16.md): a brand-new Free
// account, as live shows it (open sign-up, Google's button on, no dev sign-in box), at 1440x900 and 390x844 (a phone,
// touch), in both orders:
//   A  home -> type an idea -> Make my game -> /create signed out -> Google -> back on /create -> Build -> the wait -> the game
//      while the rest of it is built (2026-12-26): reloaded, played, then the finished one offered beside it
//   B  home -> the status bar's Sign in (nothing typed) -> Google -> where it lands -> /create -> type -> Build
// A stack of its own (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free, fake builds).
// Google's script is the stand-in (gis-stub.mjs) and Supabase's id_token grant is answered in the test browser, as
// shot-signin does; nothing leaves this PC. The build's prompt gets " LONG" (the fake agent's ~45 s build) so the wait can
// be photographed; order A's is a build in steps instead ("CORE LONG:<n>"), as a real one on Fast is, and then a second game
// that nobody plays (C from the gallery, D with another game in the stage): what the pages, the chat and Stop say while it
// can be tried. Build the API first, then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-first-message.mjs [outDir]
// Shots and notes.json (per step: the address, the first screen's words, the idea box, what is asked) in
// .impeccable/review/first-message/.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brokenWords, pageShot, startStack, useOwnStack, wideParts } from "./dev-env.mjs";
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
      // The footer's launch badge (since 12-21) is a picture from its site on purpose: answered here, never asked for.
      if (url.host === "fazier.com" && url.pathname.endsWith(".svg")) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="26"/>' });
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

/** Presses Build my game, through the cost question when it asks. `keys`: the fake agent's keywords. Resolves on the game's page. */
async function send(page, tag, keys) {
  const go = page.locator(".make__send button[type=submit]").filter({ visible: true }).first();
  await go.waitFor({ timeout: 120_000 });
  const box = page.locator("#idea").filter({ visible: true }).first();
  await box.fill(`${await box.inputValue()} ${keys}`);
  await go.click();
  await page.waitForTimeout(800);
  const asked = await page.locator(".make .ask").filter({ visible: true }).count();
  if (asked) {
    await step(page, `${tag}-asked`, "Build pressed: the cost question");
    await page.locator(".make .ask").filter({ visible: true }).getByRole("button").first().click();
  }
  await page.waitForURL(/\/games\/./, { timeout: 120_000 });
}

/** The wait and the game of a build that is there only at its end. */
async function build(page, tag) {
  await send(page, tag, "LONG");
  await page.waitForTimeout(3_000);
  await step(page, `${tag}-wait`, "The wait, a few seconds in");
  await page.waitForTimeout(20_000);
  await step(page, `${tag}-wait2`, "The wait, ~25 s in");
  await page.locator("iframe").first().waitFor({ timeout: 120_000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(25_000);
  await step(page, `${tag}-game`, "The first game");
}

const words = (page, sel) => page.locator(sel).filter({ visible: true }).first().innerText({ timeout: 2_000 }).then((t) => t.replace(/\s+/g, " ").trim(), () => "");
/** The build the stage's frame runs (play.html?g=<build>), "v0" or "v1"; null while none was started. */
const inFrame = async (page) => {
  const src = await page.locator(".stage .gameframe__frame").getAttribute("src", { timeout: 1_000 }).catch(() => null);
  return src ? new URL(src).searchParams.get("g").split("-").at(-1) : null;
};
/** Nothing wider than the screen, no word broken inside. */
async function fits(page, name) {
  const wide = await wideParts(page);
  const broken = await brokenWords(page);
  check(`${name}: fits the screen`, wide.width <= wide.screen + 1 && !wide.parts.length && !broken.length, [...wide.parts, ...broken].slice(0, 4).join(" | "));
}
const press = (page, target) => (page.viewportSize().width < 800 ? target.tap({ timeout: 30_000 }) : target.click({ timeout: 30_000 }));
/** Plays: a press on the game itself, and a key. */
async function play(page) {
  await press(page, page.frameLocator(".stage .gameframe__frame").locator("canvas"));
  if (page.viewportSize().width >= 800) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(500); // the loader's message crosses to the page
}
const EARLY = "Ready to try. Still getting better.";
const earlyLine = (page) => page.locator(".stage__busy-text", { hasText: EARLY });

/** A build in steps: the wait, the game that can be tried while the rest is built (reloaded, played), the finished one offered. */
async function buildInSteps(page, tag) {
  await send(page, tag, "CORE LONG:14"); // to try after ~28 s, finished after ~74
  await page.waitForTimeout(3_000);
  await step(page, `${tag}-wait`, "The wait, a few seconds in");
  await page.locator(".stage", { hasText: "ready to try in" }).waitFor({ timeout: 60_000 }).catch(() => {});
  await step(page, `${tag}-wait2`, "The wait, when it says how long");
  check(`${tag}: the wait says when it can first be played`, /usually ready to try in [\d to]+ minutes, then gets better while you play/.test(notes.at(-1).firstScreen), notes.at(-1).firstScreen.match(/A new game on Fast[^|]*/)?.[0] ?? "");

  await earlyLine(page).waitFor({ timeout: 120_000 });
  await step(page, `${tag}-early`, "It can be tried, the rest still being built");
  const playButton = page.locator(".stage .gameframe__play");
  check(`${tag}: the game to try has its Play`, (await playButton.isVisible()) && (await inFrame(page)) === null);
  const said = notes.at(-1).firstScreen.replace(/CORE LONG:\d+/g, ""); // the fake agent's keywords, in the player's own message
  check(`${tag}: nothing technical on the screen`, !/\b(version|core|step|polish|v\d)\b/i.test(said), said.match(/.{0,30}\b(version|core|step|polish|v\d)\b.{0,30}/i)?.[0] ?? "");
  await fits(page, `${tag}-early`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await earlyLine(page).waitFor({ timeout: 60_000 });
  check(`${tag}: a reload shows the same`, await playButton.isVisible());

  await press(page, playButton);
  await page.locator(".stage .gameframe[data-ready]").waitFor({ timeout: 120_000 });
  await play(page);
  await step(page, `${tag}-playing`, "Played while the rest is built");
  check(`${tag}: played before it is finished`, (await inFrame(page)) === "v0" && (await page.locator(".updatebar").count()) === 0);
  const src = await page.locator(".stage .gameframe__frame").getAttribute("src");
  const size = async () => page.locator(".stage .gameframe__frame").boundingBox().then((b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}` : "none"));
  const before = await size();

  const offer = page.locator(".updatebar").filter({ visible: true }).first();
  await offer.waitFor({ timeout: 120_000 });
  await step(page, `${tag}-finished`, "The finished game, offered over the one in play");
  const names = (await offer.locator("button").allInnerTexts()).map((t) => t.trim()).join("|");
  check(`${tag}: "The finished game is ready." with Play it and Later`, (await words(page, ".updatebar__text")) === "The finished game is ready." && names === "Play it|Later", `${await words(page, ".updatebar__text")} ${names}`);
  check(`${tag}: the game in play is untouched, its place and size too`, (await page.locator(".stage .gameframe__frame").getAttribute("src")) === src && (await size()) === before, `${before} -> ${await size()}`);
  await fits(page, `${tag}-finished`);
  await press(page, offer.getByRole("button", { name: /later/i }));
  await page.waitForTimeout(600);
  await step(page, `${tag}-later`, "Later: the chip stays");
  check(`${tag}: Later leaves a chip, the game goes on`, (await inFrame(page)) === "v0" && (await words(page, ".updatebar, .updatebar__chip, .stage__update")) === "Finished game", await words(page, ".updatebar, .updatebar__chip, .stage__update"));
  await press(page, page.getByRole("button", { name: /finished game/i }).filter({ visible: true }).first());
  await page.waitForFunction(() => document.querySelector(".stage .gameframe__frame")?.src.includes("-v1"), null, { timeout: 30_000 }).catch(() => {});
  await page.locator(".stage .gameframe[data-ready]").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1_500);
  check(`${tag}: the chip plays the finished game`, (await inFrame(page)) === "v1" && (await page.locator(".updatebar").count()) === 0, String(await inFrame(page)));
  await step(page, `${tag}-game`, "The finished game");
}

/** A second game that nobody plays while it can be tried, waited for in the gallery or with another game in the stage
 * (`way`): what says so there, their games list, the chat, Stop's question, and the finished one in its place by itself. */
async function buildUnplayed(page, tag, way) {
  const phone = page.viewportSize().width < 800;
  await page.goto(`${base}/create`, { waitUntil: "domcontentloaded", timeout: 300_000 });
  await hydrated(page, "#idea");
  await page.locator("#idea").filter({ visible: true }).first().fill("A penguin who slides down a mountain and picks up fish");
  await send(page, tag, "CORE LONG:20"); // to try after ~40 s, finished after ~104
  const address = page.url();
  if (way === "gallery") {
    await press(page, page.locator(".wait__more").first());
    const pill = page.locator(".buildpill");
    await pill.locator(".readyline").waitFor({ timeout: 180_000 });
    await step(page, `${tag}-pill`, "In the gallery when their game can be tried");
    check(`${tag}: in the gallery: the pill says it "is ready to try."`, /is ready to try\.$/.test(await words(page, ".buildpill .readyline")), await words(page, ".buildpill .readyline"));
    await fits(page, `${tag}-pill`);
    await press(page, pill.getByRole("link", { name: /play it/i }));
    await page.waitForURL(address.split("?")[0], { timeout: 120_000 });
  } else {
    // The gallery is empty on this stack unless its games are there: then this part is only noted.
    const other = page.locator(".wait__games button").filter({ visible: true }).first();
    if (await other.waitFor({ timeout: 15_000 }).then(() => true, () => false)) {
      await press(page, other);
      await page.locator(".stage .readyline").last().waitFor({ timeout: 120_000 }); // a phone's full screen has its own over the stage's
      await step(page, `${tag}-other`, "Another game in the stage when theirs can be tried");
      check(`${tag}: another game in the stage: theirs "is ready to try."`, /is ready to try\.$/.test(await words(page, ".stage .readyline")), await words(page, ".stage .readyline"));
      await fits(page, `${tag}-other`);
    } else console.log(`note ${tag}: the wait offered no other games`);
    await page.goto(address, { waitUntil: "domcontentloaded" });
  }
  await earlyLine(page).waitFor({ timeout: 120_000 });
  const list = await page.context().newPage(); // their games, in another tab
  await list.goto(`${base}/games`, { waitUntil: "domcontentloaded" });
  const mine = list.locator("li", { has: list.locator(`a[href="${new URL(address).pathname}"]`) }).first();
  await mine.waitFor({ timeout: 120_000 });
  await step(list, `${tag}-list`, "Their games while it can be tried");
  check(`${tag}: their games say it can be tried`, /ready to try$/.test((await mine.innerText()).trim()), (await mine.innerText()).replace(/\s+/g, " "));
  await press(list, list.getByRole("button", { name: "Manage" }));
  check(`${tag}: …the list to manage them too`, /ready to try/.test(await words(list, ".manage li")), await words(list, ".manage li"));
  await fits(list, `${tag}-list`);
  await list.close();
  if (phone) await press(page, page.locator("#ws-tab-chat"));
  await page.waitForTimeout(800);
  await step(page, `${tag}-chat`, "The chat while it can be tried");
  if (phone) check(`${tag}: the chat has a Play while it is built`, await page.locator(".ws__chat .msg--agent button", { hasText: "Play" }).last().isVisible());
  await press(page, page.locator(".composer button", { hasText: "Stop" }));
  const ask = page.locator(".composer .ask, .ask").filter({ visible: true }).first();
  await ask.waitFor({ timeout: 10_000 });
  await step(page, `${tag}-stop`, "Stop's question while it can be tried");
  check(`${tag}: Stop says the game stays`, /The game stays as it is now/.test(await ask.innerText()), (await ask.innerText()).replace(/\s+/g, " "));
  await fits(page, `${tag}-stop`);
  await press(page, ask.getByRole("button").last()); // keep building
  if (phone) await press(page, page.locator("#ws-tab-play"));
  await earlyLine(page).waitFor({ state: "detached", timeout: 120_000 });
  await page.waitForTimeout(1_000);
  check(`${tag}: not played: the finished game is simply there`, (await page.locator(".updatebar").count()) === 0 && (await inFrame(page)) === null);
  await press(page, page.locator(".stage .gameframe__play"));
  await page.locator(".stage .gameframe[data-ready]").waitFor({ timeout: 120_000 });
  check(`${tag}: Play starts the finished one`, (await inFrame(page)) === "v1", String(await inFrame(page)));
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
      await buildInSteps(page, `${tag}-5`);
      await buildUnplayed(page, `C-${w}`, "gallery");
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
      await buildUnplayed(page, `D-${w}`, "other");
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
