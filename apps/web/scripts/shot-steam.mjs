// The Windows and Steam guide (2026-12-15; /games/<id>/steam), end to end with screenshots, on a stack of its own
// (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free, the fake agent, WINDOWS_EXPORT=1
// and WINDOWS_FAKE=1: a small real zip instead of Godot, the store job's stub pictures), so the local site and other runs
// are never touched. Build the API first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   npm run shot:steam -w web -- [outDir] [--quick] [--shapes=280,computer]
// A Medium test user builds a game and, on a computer, finds the Steam pill on the game's bar (on a phone the More menu's
// row), then walks all six steps: the Windows app made and downloaded, the Steamworks account ticked with the fee's day,
// the pictures taken (5 screenshots, the seven capsules) and downloaded, the texts edited and back to the draft, the AI
// answers copied, the store page sent for review and its Coming Soon day giving the earliest release, the App ID and
// depot ID going into SteamPipe's script (copied), the build sent for review (Valve's order: validation r1 item 5). It reloads and finds everything there; a second browser sees the same; another user gets the not-found page;
// a Free user the plan panel; a game whose first build failed the "build it first" panel; a game named FAIL a failed
// Windows build with its Details. Then 280, 320, 390 and a computer at 100% and 200% text, every screen (each step, the
// empty build step, the failed build, Free, no game, the bar / the More menu) and the worst case (break-ui: a 30-letter
// name, a Georgian name, no icon, no builds, a failed build with a long log, every model and many asset sources): nothing
// wider than the screen, nothing cut off, no word broken inside, fingers get 44px, no console error. Shots and contact
// sheets (at most 960 px a side) in .impeccable/review/steam/ (sheets/ the sheets). Afterwards the test accounts close.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { brokenWords, clippedFields, cutParts, doubleText, pageShot, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const serverDir = join(root, "apps/server");
const args = process.argv.slice(2);
const quick = args.includes("--quick");
const only = args.find((a) => a.startsWith("--shapes="))?.slice(9).split(",");
const out = args.find((a) => !a.startsWith("--")) ?? join(root, ".impeccable/review/steam");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "frames"), { recursive: true });
mkdirSync(join(out, "sheets"), { recursive: true });
const { aiFactsOf, steamAiText, itchAiText, uploadScript } = await import(pathToFileURL(join(serverDir, "dist/steam/logic.js")).href);

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail && !ok ? `: ${detail}` : ""}`);
};
const admin = (...a) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...a], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });

const [SITE_PORT, API_PORT, GAMES_PORT] = await useOwnStack("steam", 3);
const stamp = Date.now().toString(36);
const who = `steam-${stamp}@dev.test`;
const other = `steam-other-${stamp}@dev.test`;
const free = `steam-free-${stamp}@dev.test`;
let stack = null;
let apiBase = "";
let base = "";
async function fetchAgain(url, init, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
const api = (method, path, body, as = who) =>
  fetchAgain(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${as}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({
    status: r.status,
    body: await r.json().catch(() => null),
  }));
const bytesOf = (path, as = who) => fetchAgain(`${apiBase}${path}`, { headers: { Authorization: `Bearer dev:${as}` } }).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), buf: Buffer.from(await r.arrayBuffer()) }));
async function waitFor(what, test, seconds = 120) {
  for (let i = 0; i < seconds * 2; i++) {
    const v = await test().catch(() => null);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what}: not in ${seconds} s`);
}
async function made(prompt, as = who) {
  const r = await api("POST", "/projects", { prompt, model: "fast" }, as);
  if (r.status !== 201) throw new Error(`POST /projects: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id;
}
const settled = (id, as = who) =>
  waitFor(`game ${id} settled`, async () => {
    const p = (await api("GET", `/projects/${id}`, undefined, as)).body;
    return p?.status === "idle" ? p : null;
  });
const steamState = (id, as = who) => api("GET", `/projects/${id}/steam`, undefined, as).then((r) => r.body);

/** Console errors and page errors, per page: a screen's measure fails on any since the last one. */
const errorsOf = new WeakMap();
function watch(page, allow = null) {
  const list = [];
  errorsOf.set(page, list);
  page.on("pageerror", (e) => list.push(`page error: ${e.message.split("\n")[0]}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = `${m.text().split("\n")[0]} ${m.location()?.url ?? ""}`.trim();
    if (allow && allow.test(text)) return;
    list.push(text.slice(0, 200));
  });
  return page;
}
const takeErrors = (page) => (errorsOf.get(page) ?? []).splice(0);

async function contextAs(email, viewport = { width: 1440, height: 900 }, touch = false) {
  const ctx = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true } : {}), locale: "en-US", acceptDownloads: true });
  if (email)
    await ctx.addInitScript((e) => {
      try {
        localStorage.setItem("typeplay.devEmail", e);
      } catch {
        /* no storage */
      }
    }, email);
  return ctx;
}
const hideDevBadge = (page) => page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
async function shot(page, name, { full = true } = {}) {
  await page.waitForTimeout(200);
  await hideDevBadge(page);
  await pageShot(page, { path: join(out, `${name}.png`), fullPage: full });
}
/** The screen cut in viewport-high frames from `selector`'s top (at most `max`), for the contact sheets. */
const frames = [];
async function framesOf(page, name, width, selector = null, max = 4) {
  await hideDevBadge(page);
  const screen = page.viewportSize();
  const tall = Math.min(16000, await page.evaluate(() => document.documentElement.scrollHeight));
  try {
    await page.setViewportSize({ width: screen.width, height: tall });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(120);
    // Measured at the tall size, where the frames are cut.
    const box = selector
      ? await page.locator(selector).first().evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top + scrollY, height: r.height };
        })
      : { top: 8, height: screen.height };
    const n = Math.max(1, Math.min(max, Math.ceil(box.height / screen.height)));
    for (let i = 0; i < n; i++) {
      const y = Math.max(0, Math.round(box.top - 8 + i * screen.height));
      if (y >= tall) break;
      const path = join(out, "frames", `${name}-${i + 1}.png`);
      await page.screenshot({ path, clip: { x: 0, y, width: screen.width, height: Math.min(screen.height, tall - y) } });
      frames.push({ name: `${name}-${i + 1}`, path, width, w: screen.width, h: Math.min(screen.height, tall - y) });
    }
  } finally {
    await page.setViewportSize(screen);
  }
}

const STEPS = ["build", "account", "pictures", "texts", "upload", "release"];
const TITLES = { build: "The Windows app", account: "Your Steamworks account", upload: "Upload the build", pictures: "Store pictures", texts: "Texts and AI answers", release: "Build review and release" };
const statuses = (page) => page.locator(".steplist__link").evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
async function openStep(page, id, step) {
  await page.goto(`${base}/games/${id}/steam?step=${step}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("#steam-step-title", { hasText: TITLES[step] }).waitFor({ timeout: 120_000 });
  if (step === "pictures") await page.waitForFunction(() => [...document.querySelectorAll(".playwiz__step .picture")].every((p) => p.querySelector("img")?.complete || p.querySelector(".picture__waiting")), null, { timeout: 30_000 }).catch(() => {});
}

/** The faults of one screen: wider than the screen, cut off, words broken inside, small targets, console errors. */
async function measure(page, name, touch, large, scope = ".playwiz", skip = "") {
  const wide = await wideParts(page);
  check(`${name}: nothing wider than the screen`, wide.width <= wide.screen && !wide.parts.length, `${wide.width}px: ${wide.parts.join(", ")}`);
  // Headings, buttons, labels and the SmartScreen box keep every word whole even when it is longer than its line (P4:
  // "Windo / ws" in the title and "SmartScre / en" passed as "longer than its line"): zoom or a shorter label is the fix.
  const strict = ".playwiz h1, .playwiz h2, .playwiz h3, .playwiz button, .playwiz .button, .playwiz label, .steamwiz__smart";
  const broken = (await brokenWords(page, strict)).filter((w) => !w.includes("(longer than its line)") || w.includes("(lone punctuation)") || w.includes("(strict)"));
  check(`${name}: no word broken inside, no punctuation alone`, broken.length === 0, broken.join(", "));
  const cut = await cutParts(page, scope, `.steamwiz__code, .steamwiz__log, .picture, select, input, textarea${skip ? `, ${skip}` : ""}`);
  check(`${name}: nothing cut off`, cut.length === 0, cut.join(", "));
  const fields = await clippedFields(page, scope);
  check(`${name}: every field shows its whole value`, fields.length === 0, fields.join(", "));
  // A box that scrolls (the script, a log) is reachable by keyboard and by a finger: focusable, and never wider than the screen.
  const scrollers = await page.evaluate(() => [...document.querySelectorAll(".steamwiz__code, .steamwiz__log")].filter((el) => el.getClientRects().length && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && el.tabIndex < 0).map((el) => el.className));
  check(`${name}: a box that scrolls can be reached by keyboard`, scrollers.length === 0, scrollers.join(", "));
  if (touch && !large) {
    const small = await page.evaluate((scope) =>
      [...document.querySelectorAll(["button", "a.button", ".steplist__link", ".switch__opt", ".checkbox", "a.link--standalone", "summary", ".menu__list a", "input:not([type=checkbox]):not([type=radio]):not([type=file])", "select"].map((x) => `${scope} ${x}`).join(", "))]
        .map((el) => {
          const h = el.getBoundingClientRect().height;
          const reach = ["::before", "::after"].map((p) => getComputedStyle(el, p)).filter((cs) => cs.content !== "none" && cs.position === "absolute").map((cs) => h - (parseFloat(cs.top) || 0) - (parseFloat(cs.bottom) || 0));
          return { el, h: Math.max(h, ...reach) };
        })
        .filter(({ el, h }) => el.getClientRects().length && !el.closest(".sr-only") && h < 43.5)
        .slice(0, 6)
        .map(({ el, h }) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")} "${el.textContent.trim().slice(0, 24)}" ${Math.round(h)}px`),
    scope);
    check(`${name}: buttons and rows 44px for a finger`, small.length === 0, small.join(", "));
  }
  const errs = takeErrors(page);
  check(`${name}: no console error`, errs.length === 0, errs.join(" | "));
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
let gameId = null;
try {
  stack = await startStack("steam", [SITE_PORT, API_PORT, GAMES_PORT], {
    api: { WINDOWS_EXPORT: "1", WINDOWS_FAKE: "1", ANDROID_FAKE: "1", SITE_URL: `http://localhost:${SITE_PORT}`, PADDLE_ENV: "", PADDLE_API_KEY: "" },
  });
  apiBase = stack.apiBase;
  base = stack.base;
  for (const e of [who, other, free]) await api("GET", "/me", undefined, e);
  check("the accounts: Medium for the owner", admin("plan", who, "medium").status === 0);
  check("the API: /me says Windows is on", (await api("GET", "/me")).body?.features?.windows === true);
  // One build at a time on a plan: each game made and settled before the next.
  const freeId = await made("A tiny puzzle with sliding boxes", free);
  const id = (gameId = await made("Sky Hopper: a jumping game where a fox hops between clouds"));
  const game = await settled(id);
  const freshId = await made("Lava Run: an endless runner over lava NOICON");
  await settled(freshId);
  const failedBuildId = await made("Crate Pusher: a puzzle with sliding crates");
  await settled(failedBuildId);
  const noGameId = await made("A game that FAIL to build");
  const noGame = await settled(noGameId);
  await settled(freeId, free);
  check("a game whose first build failed has no build", !noGame.buildId);
  check("the API: another user can't read the guide (404)", (await api("GET", `/projects/${id}/steam`, undefined, other)).status === 404);
  check("the API: Free reads the guide, can't build (403 plan_no_export)", (await api("GET", `/projects/${freeId}/steam`, undefined, free)).status === 200 && (await api("POST", `/projects/${freeId}/windows/build`, undefined, free)).body?.error === "plan_no_export");
  // A failed Windows build (the fake fails a game named with FAIL), on its own game.
  check("rename for a failed build", (await api("PATCH", `/projects/${failedBuildId}`, { name: "Crate FAIL Pusher" })).status === 200);
  await api("POST", `/projects/${failedBuildId}/windows/build`);
  const failed = await waitFor("the failed build", async () => {
    const s = await steamState(failedBuildId);
    return s?.build.status === "failed" ? s : null;
  }, 60);
  check("the API: the FAIL game's build failed with a log", !!failed.build.failMessage && !!failed.build.logTail);

  // ---- The game page: the pill (a computer), the More menu's row (a phone) ---------------------------------------------
  const ctx = await contextAs(who);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = watch(await ctx.newPage());
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  /** Whether the clipboard holds `want` once the copy has landed (writeText is async), within 5 s. */
  const clipIs = async (want) => {
    for (let i = 0; i < 20; i++) {
      // Windows' clipboard holds line ends as CRLF; a last line end may go.
      const v = (await clip()).replace(/\r\n/g, "\n").trimEnd();
      if (v === want.replace(/\r\n/g, "\n").trimEnd()) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };
  const download = async (button) => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), button.click()]);
    return dl.suggestedFilename();
  };
  await page.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  const pill = page.locator(`a[href="/games/${id}/steam"]`);
  await pill.first().waitFor({ timeout: 120_000 });
  check("game page: the Steam pill goes to the guide, named for it", (await pill.first().getAttribute("aria-label")) === "Windows and Steam" && (await pill.first().innerText()).trim() === "Steam");
  await shot(page, "game-bar-computer", { full: false });
  await pill.first().click();
  await page.locator("#steam-step-title").waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => new URLSearchParams(location.search).get("step") === "build", null, { timeout: 30_000 }).catch(() => {});
  check("the pill opens the guide on step 1, pinned to ?step=build", new URL(page.url()).pathname === `/games/${id}/steam` && new URL(page.url()).searchParams.get("step") === "build");
  check("before anything: six steps, none done, 0 of 6", (await page.locator(".steplist__link").count()) === 6 && (await statuses(page)).every((s) => s === "todo") && (await page.locator(".playwiz__done").innerText()) === "0 of 6 done");
  check("the page is named after the game", (await page.title()) === `Windows and Steam: ${game.name} | TypePlay`, await page.title());
  check("build: the SmartScreen box says what to click", (await page.locator('[aria-labelledby="steam-smart"]').innerText()).includes('"More info", then "Run anyway"'));
  check("build: SmartScreen and Smart App Control link Microsoft's pages, named so", (await page.locator(".steamwiz__rules a").evaluateAll((as) => as.length === 2 && as.every((a) => /^https:\/\/(learn|support)\.microsoft\.com\//.test(a.href) && a.textContent === "Microsoft's page"))) === true);
  check("build: the Next button names the next step short", (await page.getByRole("button", { name: /^Next: / }).innerText()) === "Next: Your account");
  await shot(page, "flow-01-build-empty");
  await measure(page, "flow build empty", false, false);
  const pctx = await contextAs(who, { width: 390, height: 844 }, true);
  const pp = watch(await pctx.newPage());
  await pp.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await pp.getByRole("button", { name: /^More: rename/ }).waitFor({ timeout: 120_000 });
  check("phone: no Steam pill in the bar", !(await pp.locator(`.stage a[href="/games/${id}/steam"]`).first().isVisible()));
  await pp.getByRole("button", { name: /^More: rename/ }).click();
  const row = pp.getByRole("link", { name: "Windows and Steam" });
  await row.waitFor({ timeout: 10_000 });
  check("phone: the More menu's 'Windows and Steam' goes to the guide", (await row.getAttribute("href")) === `/games/${id}/steam`);
  await shot(pp, "game-menu-390", { full: false });
  await pctx.close();

  // ---- Step 1: the Windows app -----------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Make the Windows app" }).click();
  await page.getByRole("button", { name: /^Download the zip/ }).waitFor({ timeout: 60_000 });
  const madeLine = await page.locator(".playwiz__step b").first().innerText();
  check("build: made from the current version, live over the game's events", madeLine === `Made from version ${game.currentVersion} of your game`, `${madeLine} (current ${game.currentVersion})`);
  const zipName = await download(page.getByRole("button", { name: /^Download the zip/ }));
  check("build: the zip downloads with the game's name and version", /-windows-v\d+\.zip$/.test(zipName), zipName);
  check("build: the SHA-256 shows", /SHA-256 [0-9a-f]{64}/.test(await page.locator(".steamwiz__sha").innerText()));
  await waitFor("build step done", async () => (await statuses(page))[0] === "done", 20);
  await shot(page, "flow-02-build-done");
  await measure(page, "flow build done", false, false);

  // ---- Step 2: the account ---------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.locator("#steam-step-title", { hasText: TITLES.account }).waitFor();
  check("Next: the URL holds the step and the keyboard is on its heading", page.url().endsWith("?step=account") && (await page.evaluate(() => document.activeElement?.id)) === "steam-step-title");
  check("account: Open Steamworks goes to Valve's partner site", (await page.getByRole("link", { name: "Open Steamworks" }).getAttribute("href")) === "https://partner.steamgames.com/");
  check("account: every rule links Valve's page", (await page.locator(".steamwiz__rules a").evaluateAll((as) => as.every((a) => a.href.startsWith("https://partner.steamgames.com/doc/") && a.textContent === "Valve's page"))) === true);
  await page.getByRole("checkbox", { name: /My Steamworks account is set up/ }).check();
  const feeDay = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  await page.locator("#steam-fee-day").fill(feeDay);
  const s2 = await waitFor("the account saved", async () => {
    const s = await steamState(id);
    return s.progress.account.ready && s.progress.account.feePaidOn === feeDay ? s : null;
  }, 20);
  check("account: ticked and the fee's day saved; the 21-day date worked out", !!s2.dates.afterFee);
  await waitFor("account step done", async () => (await statuses(page))[1] === "done", 20);
  await shot(page, "flow-03-account");

  // ---- Step 3: the pictures --------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.locator("#steam-step-title", { hasText: TITLES.pictures }).waitFor();
  await page.getByRole("button", { name: "Take the pictures" }).click();
  await page.getByText("Taking pictures of your game").waitFor({ timeout: 15_000 }).catch(() => {});
  await shot(page, "flow-05-pictures-making", { full: false });
  const set = await waitFor("the picture set", async () => {
    const s = await steamState(id);
    return s.assets.status === "done" || s.assets.status === "failed" ? s.assets : null;
  }, 120);
  check("pictures: the API made the set", set.status === "done", set.failMessage ?? "");
  await page.locator(".steamwiz__capsules .steamwiz__pic").first().waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".playwiz__step .picture")].every((p) => p.querySelector("img")?.complete), null, { timeout: 60_000 });
  check("pictures: 5 or more screenshots and the seven capsules", set.shots.length >= 5 && set.capsules.length === 7 && (await page.locator(".steamwiz__capsules .steamwiz__pic").count()) === 7, `${set.shots.length} shots, ${set.capsules.length} capsules`);
  check("pictures: each capsule named as on Steamworks with its size", (await page.locator(".steamwiz__capsules .playwiz__picmeta").first().innerText()).startsWith("Header capsule · 920×430"));
  const one = await download(page.locator(".steamwiz__pic").first().getByRole("button", { name: "Download" }));
  check("pictures: one picture downloads alone, the best screenshot first", one === set.shots[0].name && /^shot-\d\.png$/.test(one), one);
  const all = await download(page.getByRole("button", { name: /^Download all/ }));
  check("pictures: Download all is a .zip", /\.zip$/.test(all), all);
  await page.getByRole("checkbox", { name: /^The pictures are on my store page/ }).check();
  await waitFor("pictures step done", async () => (await statuses(page))[2] === "done", 20);
  await shot(page, "flow-06-pictures");

  // ---- Step 4: the texts, the AI answers, the store page's review ----------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.locator("#steam-step-title", { hasText: TITLES.texts }).waitFor();
  const s5 = await steamState(id);
  check("texts: the drafts fill the fields", (await page.locator("#steam-short").inputValue()) === s5.draft.short && (await page.locator("#steam-steamAi").inputValue()) === s5.draft.steamAi);
  check("texts: Steam's answer says Pre-Generated and Live-Generated, and who is responsible", /^Pre-Generated: yes\./.test(s5.draft.steamAi) && /Live-Generated:/.test(s5.draft.steamAi) && /I am responsible for them\.$/.test(s5.draft.steamAi.trim()));
  check("texts: itch.io's answer says yes and the kinds", s5.draft.itchAi.startsWith("Does the project contain the results of generative AI? Yes.") && s5.draft.itchAi.includes("Kinds:"));
  check("texts: what TypePlay knows, listed", (await page.locator('[aria-labelledby="steam-facts"] li').count()) >= 1);
  check("texts: each rule's link names whose page it is (itch.io's rules not Valve's)", (await page.locator(".steamwiz__rules a").evaluateAll((as) => as.every((a) => a.textContent === (a.hostname === "itch.io" ? "itch.io's page" : "Valve's page")) && as.some((a) => a.hostname === "itch.io"))) === true);
  await page.locator(".steamwiz__words", { has: page.locator("#steam-steamAi") }).getByRole("button", { name: /^Copy/ }).click();
  check("texts: Copy puts Steam's AI answer on the clipboard", await clipIs(s5.draft.steamAi));
  await page.locator(".steamwiz__words", { has: page.locator("#steam-itchAi") }).getByRole("button", { name: /^Copy/ }).click();
  check("texts: Copy puts itch.io's answer on the clipboard", await clipIs(s5.draft.itchAi));
  const edited = `${s5.draft.steamAi}\nThe music is my own recording.`;
  await page.locator("#steam-steamAi").fill(edited);
  await page.locator("#steam-short").fill("Hop a fox from cloud to cloud. How high can you go?");
  await waitFor("the texts saved", async () => {
    const t = (await steamState(id)).progress.texts;
    return t.steamAi === edited && t.short?.startsWith("Hop a fox") ? t : null;
  }, 20);
  await page.locator(".steamwiz__words", { has: page.locator("#steam-steamAi") }).getByRole("button", { name: /^Copy/ }).click();
  check("texts: Copy copies the edited answer", await clipIs(edited));
  // Typed, then a reload at once: the last words go with the page (keepalive).
  await page.locator("#steam-itchAi").fill(`${s5.draft.itchAi}\nEdited.`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#steam-itchAi").waitFor({ timeout: 60_000 });
  check("texts: words typed just before a reload are saved", !!(await waitFor("the last words", async () => ((await steamState(id)).progress.texts.itchAi?.endsWith("Edited.") ? true : null), 15).catch(() => false)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#steam-steamAi").waitFor({ timeout: 60_000 });
  check("texts: after a reload the edits show", (await page.locator("#steam-steamAi").inputValue()) === edited);
  await page.locator(".steamwiz__words", { has: page.locator("#steam-itchAi") }).getByRole("button", { name: "Use the draft again" }).click();
  await waitFor("back to the draft", async () => ((await steamState(id)).progress.texts.itchAi === null ? true : null), 15);
  check("texts: Use the draft again", (await page.locator("#steam-itchAi").inputValue()) === s5.draft.itchAi);
  await page.getByRole("checkbox", { name: /^The texts and the AI answers are filled in/ }).check();
  await waitFor("texts ticked", async () => ((await steamState(id)).progress.textsDone ? true : null), 20);
  check("texts: filled in, the store page not yet sent for review: the step isn't done", (await statuses(page))[3] === "todo");
  // Valve's order: the store page's review and Coming Soon end this step, before the upload (validation r1 item 5).
  check("texts: the store page's review and Coming Soon come after the AI answers, at the step's end", await page.evaluate(() => {
    const at = (sel) => document.querySelector(sel);
    const follows = (x, y) => !!(x && y && x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    return follows(at("#steam-itchAi"), at("#steam-review")) && follows(at("#steam-review"), at("#steam-coming-soon")) && follows(at("#steam-coming-soon"), at(".playwiz__pager"));
  }));
  const soon = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  await page.locator("#steam-coming-soon").fill(soon);
  const s6 = await waitFor("the Coming Soon day", async () => {
    const s = await steamState(id);
    return s.dates.earliest && s.progress.release.comingSoonOn === soon ? s : null;
  }, 20);
  check("texts: the Coming Soon day gives the earliest release, the later of the two waits", s6.dates.earliest === [s6.dates.afterFee, s6.dates.afterComingSoon].sort().pop());
  await page.getByRole("checkbox", { name: "The store page is sent for review" }).check();
  await waitFor("texts step done", async () => (await statuses(page))[3] === "done", 20);
  await shot(page, "flow-07-texts");
  await measure(page, "flow texts", false, false);

  // ---- Step 5: the upload ----------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.locator("#steam-step-title", { hasText: TITLES.upload }).waitFor();
  await page.locator("#steam-app-id").fill("12x");
  check("upload: an App ID that isn't digits says so", (await page.locator("#steam-app-id").getAttribute("aria-invalid")) === "true" || (await page.locator(".playwiz__step .field-hint, .playwiz__step [id$=-error]").count()) > 0);
  await page.locator("#steam-app-id").fill("2345670");
  await page.locator("#steam-depot-id").fill("2345670");
  check("upload: a Depot ID equal to the App ID says the depot has its own", await page.getByText("The depot has its own ID, not the App ID").isVisible());
  await page.locator("#steam-depot-id").fill("2345671");
  const s3 = await waitFor("the IDs saved", async () => {
    const s = await steamState(id);
    return s.progress.appId === "2345670" && s.progress.depotId === "2345671" ? s : null;
  }, 20);
  await page.waitForFunction(() => document.querySelector(".steamwiz__code")?.textContent?.includes("2345670"), null, { timeout: 15_000 });
  check("upload: the script has the App ID and depot ID", s3.upload.script.includes('"AppID" "2345670"') || (s3.upload.script.includes("2345670") && s3.upload.script.includes("2345671")));
  await page.getByRole("button", { name: /^Copy script/ }).click();
  check("upload: Copy script puts the script on the clipboard", await clipIs(s3.upload.script));
  const scriptFile = await download(page.getByRole("button", { name: "Download script" }));
  check("upload: Download script saves it under its .vdf name", scriptFile === s3.upload.scriptName && /\.vdf$/.test(scriptFile), scriptFile);
  await page.getByRole("button", { name: /^Copy command/ }).click();
  check("upload: Copy command puts the command on the clipboard", await clipIs(s3.upload.command));
  await page.getByRole("checkbox", { name: /^Uploaded, set live/ }).check();
  await waitFor("upload step done", async () => (await statuses(page))[4] === "done", 20);
  await shot(page, "flow-04-upload");
  await measure(page, "flow upload", false, false);

  // Reload mid-way: the step from the URL, the progress from the API.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#steam-step-title", { hasText: TITLES.upload }).waitFor({ timeout: 60_000 });
  check("reload mid-way: on the same step, steps 1-5 done, the IDs in their fields", JSON.stringify((await statuses(page)).slice(0, 5)) === JSON.stringify(["done", "done", "done", "done", "done"]) && (await page.locator("#steam-app-id").inputValue()) === "2345670");

  // ---- Step 6: the build's review and release ---------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.locator("#steam-step-title", { hasText: TITLES.release }).waitFor();
  const relText = await page.locator(".playwiz__step").innerText();
  check("release: the fee's wait and the two weeks of Coming Soon show", relText.includes("21 days after the fee:") && relText.includes("Two weeks of Coming Soon:"));
  await page.getByText(/^The earliest you can release:/).waitFor({ timeout: 10_000 });
  check("release: the store page's review and Coming Soon aren't asked again here", !(await page.locator("#steam-coming-soon").count()) && !(await page.getByRole("checkbox", { name: "The store page is sent for review" }).count()));
  await page.getByRole("checkbox", { name: "The build is sent for review" }).check();
  await waitFor("release step done", async () => (await statuses(page))[5] === "done", 20).catch(() => null);
  check("release: step 6 done, 6 of 6", (await statuses(page)).every((s) => s === "done") && (await page.locator(".playwiz__done").innerText()) === "6 of 6 done", JSON.stringify(await statuses(page)));
  check("release: the last button goes back to the game", (await page.getByRole("link", { name: "Back to the game" }).last().getAttribute("href")) === `/games/${id}`);
  await shot(page, "flow-08-release");
  await measure(page, "flow release", false, false);

  // The end: a reload, a second browser, another user, Free, no game, a failed build.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#steam-step-title", { hasText: TITLES.release }).waitFor({ timeout: 60_000 });
  check("reload at the end: six of six done, the earliest day still there", (await statuses(page)).every((s) => s === "done") && (await page.locator(".playwiz__step").innerText()).includes("The earliest you can release:"));
  const ctx2 = await contextAs(who, { width: 390, height: 844 }, true);
  const p2 = watch(await ctx2.newPage());
  await openStep(p2, id, "texts");
  check("another browser: the same texts and Coming Soon day", (await p2.locator("#steam-steamAi").inputValue()) === edited && (await p2.locator("#steam-coming-soon").inputValue()) === soon);
  await openStep(p2, id, "upload");
  check("another browser: the same IDs and steps", (await p2.locator("#steam-depot-id").inputValue()) === "2345671" && (await statuses(p2)).every((s) => s === "done"));
  await measure(p2, "another browser", true, false);
  await ctx2.close();
  check("the whole flow: no console error", takeErrors(page).length === 0);
  await ctx.close();

  const octx = await contextAs(other);
  const op = watch(await octx.newPage(), /status of 404|404 \(Not Found\)/);
  await op.goto(`${base}/games/${id}/steam`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await op.getByRole("heading", { name: "Can't open this page." }).waitFor({ timeout: 60_000 });
  check("another user: the not-found page, nothing of the game", !(await op.locator(".playwiz__grid").count()) && !(await op.getByText(game.name).count()));
  await shot(op, "other-user");
  await measure(op, "another user", false, false, "main");
  await octx.close();
  const anon = await contextAs(null);
  const ap = watch(await anon.newPage());
  await ap.goto(`${base}/games/${id}/steam`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await ap.getByText("Sign in to make a Windows app of your game.").waitFor({ timeout: 60_000 });
  check("signed out: the sign-in line, nothing of the game", !(await ap.locator(".playwiz__grid").count()));
  await anon.close();

  // ---- Every shape, every screen, 100% and 200% text -------------------------------------------------------------------
  const SHAPES = [
    ["280", { width: 280, height: 653 }, true],
    ["320", { width: 320, height: 568 }, true],
    ["390", { width: 390, height: 844 }, true],
    ["computer", { width: 1440, height: 900 }, false],
  ].filter(([l]) => (only ? only.includes(l) : !quick || ["320", "computer"].includes(l)));

  /** One screen at a shape: open it, 200% text when asked, measured, a full shot and its frames. */
  /** `skip`: pieces this screen clips on purpose (the game bar's name ends in "…", its pills drop their words for room). */
  async function screen(page, label, touch, large, name, open, { scope = ".playwiz", card = ".playwiz__step", skip = "" } = {}) {
    await open();
    await page.waitForTimeout(200);
    if (large) await doubleText(page);
    const tag = `${label}-${large ? 200 : 100}-${name}`;
    await measure(page, tag, touch, large, scope, skip);
    await shot(page, tag);
    await framesOf(page, tag, label, card && (await page.locator(card).count()) ? card : null);
    // The parts a step's first frames may not reach, one frame each from its top, for the eye check: the dates and IDs,
    // the SmartScreen box, the pager's buttons.
    for (const [part, selector] of [["whole", ".steamwiz__whole"], ["smart", ".steamwiz__smart"], ["pager", ".playwiz__pager"]])
      if (await page.locator(selector).count()) await framesOf(page, `${tag}-${part}`, label, selector, 1);
  }

  async function shapePass(label, viewport, touch, large, worst = null) {
    const ctx = await contextAs(worst?.as ?? who, viewport, touch);
    const page = watch(await ctx.newPage(), worst?.allow ?? null);
    if (worst) {
      await page.route("**/projects/*/steam", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(worst.state) }));
      await page.route("**/projects/*/steam/files/**", (route) => {
        const name = decodeURIComponent(route.request().url().split("/").pop());
        const buf = worst.files[name] ?? worst.files[name.startsWith("shot-") ? "shot" : "capsule"];
        return buf ? route.fulfill({ status: 200, contentType: name.endsWith(".jpg") ? "image/jpeg" : "image/png", body: buf }) : route.fulfill({ status: 404, body: "" });
      });
    }
    const pre = worst ? `worst-${worst.name}-` : "";
    for (const step of STEPS)
      await screen(page, label, touch, large, `${pre}${step}`, async () => {
        await openStep(page, worst?.id ?? id, step);
        // The worst build: its 40-line log open.
        if (worst?.name === "full" && step === "build") {
          await page.getByRole("button", { name: "Details" }).click();
          await page.locator(".steamwiz__log").waitFor({ timeout: 10_000 });
        }
      });
    if (!worst) {
      await screen(page, label, touch, large, "build-empty", () => openStep(page, freshId, "build"));
      await screen(page, label, touch, large, "build-failed", async () => {
        await openStep(page, failedBuildId, "build");
        await page.getByRole("button", { name: "Details" }).click();
        await page.locator(".steamwiz__log").waitFor({ timeout: 10_000 });
      });
      check(`${label}-${large ? 200 : 100}-build-failed: Details shows the log without the job's own @@ lines`, !(await page.locator(".steamwiz__log").innerText()).includes("@@"));
      // The game's own code stopped it: the chat leads (orange), building again follows (quiet).
      const chat = page.getByRole("link", { name: "Open the chat" });
      check(`${label}-${large ? 200 : 100}-build-failed: a game error leads to the chat`, (await chat.count()) === 1 && (await chat.getAttribute("href")) === `/games/${failedBuildId}` && /button--quiet|quiet/.test((await page.getByRole("button", { name: /^Make (the Windows app|it again)$/ }).getAttribute("class")) ?? ""));
      await screen(page, label, touch, large, "no-game", async () => {
        await page.goto(`${base}/games/${noGameId}/steam`, { waitUntil: "domcontentloaded", timeout: 120_000 });
        await page.getByText("Build your game first.").waitFor({ timeout: 60_000 });
      }, { scope: "main", card: null });
      // The game's bar: the pill on a computer; the More menu open on a phone.
      await screen(page, label, touch, large, "game-bar", async () => {
        await page.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
        await page.getByRole("button", { name: /^More: rename/ }).waitFor({ timeout: 120_000 });
        if (touch) {
          await page.getByRole("button", { name: /^More: rename/ }).click();
          await page.getByRole("link", { name: "Windows and Steam" }).waitFor({ timeout: 10_000 });
        } else await page.locator(`a[href="/games/${id}/steam"]`).first().waitFor({ timeout: 30_000 });
      }, { scope: touch ? ".menu__list" : ".stage", card: null, skip: ".stage__name, .inkpill__label, .gameframe__name, .version__label" }); // cut on purpose: an ellipsis, a name kept for screen readers only, a 2-line clamp
      if (!touch) check(`${label}-${large ? 200 : 100}-game-bar: the Steam pill shows`, await page.locator(`a[href="/games/${id}/steam"]`).first().isVisible());
      else check(`${label}-${large ? 200 : 100}-game-bar: the More menu's row shows`, await page.getByRole("link", { name: "Windows and Steam" }).isVisible());
    }
    await ctx.close();
    // Free: the plan panel, as the Free user.
    if (!worst) {
      const fctx = await contextAs(free, viewport, touch);
      const fp = watch(await fctx.newPage());
      await screen(fp, label, touch, large, "free", async () => {
        await fp.goto(`${base}/games/${freeId}/steam`, { waitUntil: "domcontentloaded", timeout: 120_000 });
        await fp.locator('[data-panel="plan"]').waitFor({ timeout: 60_000 });
      }, { scope: "main", card: null });
      check(`${label}-${large ? 200 : 100}-free: the plan panel and what it makes`, (await fp.locator(".playwiz__makes li").count()) === 5 && (await fp.getByRole("link", { name: "See the plans" }).getAttribute("href")) === "/billing?change=1");
      await fctx.close();
    }
  }
  for (const [label, viewport, touch] of SHAPES) {
    await shapePass(label, viewport, touch, false);
    await shapePass(label, viewport, touch, true);
  }

  // ---- The worst case (break-ui) ---------------------------------------------------------------------------------------
  // A 30-letter name and a Georgian one on real games (the page's title, the drafts, the script's name), then states the
  // browser is answered with: a failed build with a long log, an older build, no builds left, a failed picture set of 8,
  // every model and 12 library sources and 12 other files, 17 pictures; and everything empty.
  const longName = "Supercalifragilistic Adventurx";
  check("worst: a 30-letter name", longName.length === 30 && (await api("PATCH", `/projects/${id}`, { name: longName })).status === 200);
  check("worst: a Georgian name", (await api("PATCH", `/projects/${freshId}`, { name: "ცისარტყელას თავგადასავალი" })).status === 200);
  const real = await steamState(id);
  const georgian = await steamState(freshId);
  check("worst: the drafts carry the new names", real.draft.steamAi.includes(longName) && georgian.draft.steamAi.includes("ცისარტყელას"));
  const files = {
    shot: (await bytesOf(`/projects/${id}/steam/files/shot-1.png`)).buf,
    capsule: (await bytesOf(`/projects/${id}/steam/files/${real.assets.capsules[0].name}`)).buf,
  };
  for (const c of real.assets.capsules) files[c.name] = (await bytesOf(`/projects/${id}/steam/files/${c.name}`)).buf;
  const kits = ["Car Kit", "City Kit (Commercial)", "City Kit (Roads)", "Racing Kit", "Tower Defense Kit", "Platformer Kit", "Nature Kit", "Space Kit", "Pirate Kit", "Castle Kit", "Food Kit", "Furniture Kit"];
  const facts = aiFactsOf({
    models: ["fast", "smart", "best"],
    assets: {
      source: "build",
      assets: [
        { kind: "picture", made: "code", name: "sky" },
        { kind: "sound", made: "code", name: "jump" },
        ...kits.map((k, i) => ({ kind: "model", made: "library", name: `m${i}`, credit: `${k} by Kenney (www.kenney.nl), CC0 1.0` })),
        ...Array.from({ length: 12 }, (_, i) => ({ kind: "picture", made: "file", name: `f${i}`, file: `assets/uploads/my_very_long_reference_picture_name_number_${i + 1}_final_v2.png` })),
      ],
    },
    pictures: 17,
    network: [],
  });
  const logTail = Array.from({ length: 40 }, (_, i) => `ERROR: res://scenes/levels/a_very_long_scene_name_that_does_not_break_${i}.tscn:${i + 1} - Parse Error: Identifier "SomeVeryLongIdentifierName${i}" not declared in the current scope.`).join("\n");
  const older = Math.max(1, real.currentVersion);
  const worstState = {
    ...real,
    currentVersion: older + 4,
    build: { ...real.build, status: "failed", versionN: older, icon: "none", leftToday: 0, failMessage: "The game didn't close cleanly: Godot's close check found a crash at quit, so no Windows app was made. The build before stays.", logTail },
    assets: { ...real.assets, status: "failed", versionN: older, leftToday: 0, failMessage: "The game didn't start in the hidden browser within 60 seconds, so no screenshots could be taken.", shots: Array.from({ length: 8 }, (_, i) => ({ ...real.assets.shots[0], name: `shot-${i + 1}.png` })) },
    steps: real.steps.map((s) => ({ ...s, status: "attention" })),
    progress: { ...real.progress, appId: "4294967295", depotId: "4294967294", texts: { short: null, about: null, steamAi: null, itchAi: null } },
    upload: uploadScript({ appId: "4294967295", depotId: "4294967294" }, longName, older),
    draft: { ...real.draft, facts: { models: facts.models, codeArt: true, codeSound: true, library: facts.library, files: facts.files, pictures: 17 }, steamAi: steamAiText(longName, facts), itchAi: itchAiText(longName, facts) },
  };
  const empty = {
    ...georgian,
    build: { ...georgian.build, status: "none", id: null, versionN: null, bytes: undefined, sha256: undefined, icon: undefined, madeAt: undefined, expiresAt: undefined, leftToday: 10 },
    assets: { status: "none", versionN: null, shots: [], capsules: [], madeAt: null, leftToday: 6 },
    steps: georgian.steps.map((s) => ({ ...s, status: "todo" })),
    dates: { afterFee: null, afterComingSoon: null, earliest: null },
  };
  const expired = { ...real, build: { ...real.build, expired: true, status: "done" }, steps: real.steps.map((s) => ({ ...s, status: s.id === "build" ? "attention" : s.status })) };
  for (const [label, viewport, touch] of SHAPES) {
    for (const large of [false, true]) {
      await shapePass(label, viewport, touch, large, { name: "full", state: worstState, files });
      await shapePass(label, viewport, touch, large, { name: "empty", state: empty, files, id: freshId });
    }
    const ectx = await contextAs(who, viewport, touch);
    const ep = watch(await ectx.newPage());
    await ep.route("**/projects/*/steam", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(expired) }));
    await screen(ep, label, touch, false, "worst-expired-build", () => openStep(ep, id, "build"));
    check(`${label} expired build: says so, no download`, (await ep.getByText("This build was deleted after 30 days.").isVisible()) && !(await ep.getByRole("button", { name: /^Download the zip/ }).count()));
    await ectx.close();
  }

  // ---- Contact sheets (at most 960 px a side), per width ------------------------------------------------------------
  const sheet = async (name, picked) => {
    if (!picked.length) return;
    const aspect = picked[0].h / picked[0].w;
    const perRow = picked[0].w > 800 ? 2 : 6;
    const tw = Math.floor((944 - (perRow - 1) * 8) / perRow);
    const th = Math.ceil(tw * aspect);
    const rows = Math.max(1, Math.floor((944 + 8) / (th + 24)));
    const per = perRow * rows;
    for (let part = 0; part * per < picked.length; part++) {
      const group = picked.slice(part * per, (part + 1) * per);
      const pg = await browser.newPage({ viewport: { width: 960, height: 960 } });
      const imgs = group.map((s) => `<figure><img src="data:image/png;base64,${readFileSync(s.path).toString("base64")}" style="width:${tw}px;height:${th}px"><figcaption>${s.name}</figcaption></figure>`).join("");
      await pg.setContent(`<body style="margin:0;padding:8px;background:#111;color:#ddd;font:10px system-ui;display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;width:944px;height:944px;overflow:hidden">${imgs}<style>figure{margin:0;width:${tw}px}figcaption{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;height:14px}img{display:block;object-fit:cover;object-position:top;background:#222}</style></body>`);
      await pg.screenshot({ path: join(out, "sheets", `sheet-${name}-${String(part + 1).padStart(2, "0")}.png`), clip: { x: 0, y: 0, width: 960, height: 960 } });
      await pg.close();
    }
    console.log("wrote sheets", name);
  };
  for (const [label] of SHAPES) {
    await sheet(`${label}-100`, frames.filter((f) => f.width === label && f.name.startsWith(`${label}-100-`)));
    await sheet(`${label}-200`, frames.filter((f) => f.width === label && f.name.startsWith(`${label}-200-`)));
  }
} catch (e) {
  console.log("FAIL (stopped):", String(e?.message ?? e).split(String.fromCharCode(10))[0]);
  if (gameId) {
    const st = await steamState(gameId).catch(() => null);
    console.log("progress:", JSON.stringify(st?.progress), "steps:", JSON.stringify(st?.steps), "build:", st?.build?.status, "assets:", st?.assets?.status);
  }
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: join(out, `stopped-${i + 1}.png`) }).catch(() => {});
  console.log("API log:", stack?.apiLog?.().slice(-2500));
  results.push({ name: "stopped", ok: false });
} finally {
  await browser.close().catch(() => {});
  for (const email of [who, other, free]) {
    const closed = await fetchAgain(`${apiBase}/me`, { method: "DELETE", headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) })
      .then((r) => r.status)
      .catch(() => 0);
    check(`cleanup: ${email.split("@")[0]} closed`, closed === 200 || closed === 401, String(closed));
  }
  stack?.stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}${failed.length ? `\nfailed:\n${failed.slice(0, 60).map((f) => `  ${f.name}`).join("\n")}` : ""}`);
process.exit(failed.length ? 1 : 0);
