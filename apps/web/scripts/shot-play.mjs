// The Google Play wizard (2026-11-22; /games/<id>/android/play), end to end with screenshots, on a stack of its own
// (dev-env.mjs useOwnStack + startStack: a database of the run's own, ports picked free, the fake agent, the Android fake
// and its pictures stub, PLAY_PRIVACY_PAGES=1), so the local site and other runs are never touched. Build the API first
// (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-play.mjs [outDir] [--quick]
// A Medium test user builds a game and walks all seven steps on a computer: the account answers and Mark as done, the
// key step's Android setup form, the package name copied, the key downloaded, the AAB built to Ready and downloaded with
// its checks, the store pictures made, 2-8 screenshots picked in an order, each picture and the listing .zip downloaded,
// the texts edited (and one back to its draft), the category, the email, the privacy address and TypePlay's hosted page,
// the check passed with the rating confirmed and the build number on Play, every Play Console part ticked with the
// closed test's countdown. It reloads mid-way and at the end and finds everything still there; a second browser sees the
// same progress; the hosted privacy page shows without sign-in (noindex) and is gone when turned off; another user gets
// the not-found page; a Free user gets the plan panel; the Android page's entry card counts the steps. Then every shape
// (DESIGN.md's phones 280-430 upright, a phone sideways, a tablet, a computer) at 100% and 200% text, each step: nothing
// wider than the screen, nothing cut off, no word broken inside or punctuation left alone, controls 44px for a finger;
// and the worst case (break-ui: a 30-letter name, an 80-letter package, 8 screenshots, every check failing, a 4,000-letter
// description, no pictures yet, a failed pictures job). Shots, frames and contact sheets in .impeccable/review/play/.
// `--quick`: the flow and 320 / 390 / computer only; `--shapes=280,tablet`: the flow and those shapes. Afterwards the test
// accounts close.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brokenWords, doubleText, pageShot, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const serverDir = join(root, "apps/server");
const args = process.argv.slice(2);
const quick = args.includes("--quick");
const only = args.find((a) => a.startsWith("--shapes="))?.slice(9).split(",");
const out = args.find((a) => !a.startsWith("--")) ?? join(root, ".impeccable/review/play");
mkdirSync(join(out, "frames"), { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const admin = (...a) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...a], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });

const [SITE_PORT, API_PORT, GAMES_PORT] = await useOwnStack("play", 3);
const stamp = Date.now().toString(36);
const who = `play-${stamp}@dev.test`;
const other = `play-other-${stamp}@dev.test`;
const free = `play-free-${stamp}@dev.test`;
let stack = null;
let apiBase = "";
let base = "";
// Once more on a dropped keep-alive connection (the admin CLI holds this process past the API's idle time).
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
const bytesOf = (path, as = who) => fetchAgain(`${apiBase}${path}`, { headers: { Authorization: `Bearer dev:${as}` } }).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), buf: Buffer.from(await r.arrayBuffer()) }));
async function waitFor(what, test, seconds = 120) {
  for (let i = 0; i < seconds * 2; i++) {
    const v = await test().catch(() => null);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what}: not in ${seconds} s`);
}
async function built(prompt, as = who) {
  const made = await api("POST", "/projects", { prompt, model: "fast" }, as);
  if (made.status !== 201) throw new Error(`POST /projects: ${made.status} ${JSON.stringify(made.body)}`);
  return waitFor(`"${prompt}" built`, async () => {
    const p = (await api("GET", `/projects/${made.body.id}`, undefined, as)).body;
    return p?.status === "idle" && p.buildId ? p : null;
  });
}
const playState = (id, as = who) => api("GET", `/projects/${id}/play`, undefined, as).then((r) => r.body);

/** A context signed in as `email` (the dev sign-in kept in localStorage, as shot-compare does), at a shape. */
async function contextAs(email, viewport = { width: 1366, height: 900 }, touch = false) {
  const ctx = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true } : {}), locale: "en-US", acceptDownloads: true });
  if (email)
    await ctx.addInitScript((e) => {
      try {
        localStorage.setItem("typeplay.devEmail", e);
      } catch {
        /* no storage */
      }
    }, email);
  // No game starts in a frame here: the games origin isn't what this checks.
  return ctx;
}
const hideDevBadge = (page) => page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
const shots = [];
async function shot(page, name, { full = true } = {}) {
  await page.waitForTimeout(250);
  await hideDevBadge(page);
  const path = join(out, `${name}.png`);
  await pageShot(page, { path, fullPage: full });
  shots.push({ name, path });
}
/** The open step's card cut in screens (the viewport's height each, at most 6), for the contact sheets. */
const frames = [];
async function cardFrames(page, name) {
  await hideDevBadge(page);
  const screen = page.viewportSize();
  const box = await page.locator(".playwiz__step").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top + scrollY, height: r.height };
  });
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  try {
    await page.setViewportSize({ width: screen.width, height: Math.min(tall, 16000) });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(120);
    const n = Math.min(6, Math.ceil(box.height / screen.height));
    for (let i = 0; i < n; i++) {
      const y = Math.max(0, Math.round(box.top - 8 + i * screen.height));
      const path = join(out, "frames", `${name}-${i + 1}.png`);
      await page.screenshot({ path, clip: { x: 0, y, width: screen.width, height: Math.min(screen.height, Math.min(tall, 16000) - y) } });
      frames.push({ name: `${name}-${i + 1}`, path, width: screen.width });
    }
  } finally {
    await page.setViewportSize(screen);
  }
}

const DROID_SHAPES = [
  ["320", { width: 320, height: 568 }],
  ["390", { width: 390, height: 844 }],
];
const STEPS = ["account", "key", "aab", "pictures", "text", "check", "console"];
const TITLES = { account: "Your Play account", key: "Name, package and key", aab: "The app file", pictures: "Store pictures", text: "Store texts", check: "Check before you upload", console: "In Play Console" };
const statuses = (page) => page.locator(".steplist__link").evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
async function openStep(page, id, step) {
  await page.goto(`${base}/games/${id}/android/play?step=${step}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("#play-step-title", { hasText: TITLES[step] }).waitFor({ timeout: 120_000 });
  if (step === "pictures") await page.waitForFunction(() => [...document.querySelectorAll(".playwiz__step .picture")].every((p) => p.querySelector("img")?.complete || p.querySelector(".picture__waiting")), null, { timeout: 30_000 }).catch(() => {});
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
let game = null;
try {
  stack = await startStack("play", [SITE_PORT, API_PORT, GAMES_PORT], {
    api: { ANDROID_EXPORT: "1", ANDROID_FAKE: "1", ANDROID_KEY_MASTER: randomBytes(32).toString("hex"), PLAY_PRIVACY_PAGES: "1", SITE_URL: `http://localhost:${SITE_PORT}`, PADDLE_ENV: "", PADDLE_API_KEY: "" },
  });
  apiBase = stack.apiBase;
  base = stack.base;
  await api("GET", "/me");
  await api("GET", "/me", undefined, other);
  await api("GET", "/me", undefined, free);
  check("the accounts: Medium + 60 credits for the owner", admin("plan", who, "medium").status === 0 && admin("grant", who, "60").status === 0);
  game = await built("Sky Hopper: a jumping game where a fox hops between clouds");
  const freeGame = await built("A tiny puzzle with sliding boxes", free);
  const id = game.id;
  check("the API: no wizard before Android is set up (404)", (await api("GET", `/projects/${id}/play`)).status === 404);
  check("the API: another user can't read it (404)", (await api("GET", `/projects/${id}/play`, undefined, other)).status === 404);

  // ---- The whole flow on a computer --------------------------------------------------------------------------------
  const ctx = await contextAs(who);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const download = async (button) => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), button.click()]);
    return dl.suggestedFilename();
  };

  // The Android page before setup: the guide's card under the setup form (tester r1 m7), opening on the account step.
  await page.goto(`${base}/games/${id}/android`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator(".droid__first .droid__play").waitFor({ timeout: 120_000 });
  check("Android setup screen: the guide's card under the setup form, 0 of 7, opening on the account step", (await page.locator(".droid__first > *").evaluateAll((els) => els.map((e) => e.className).join(" | "))).match(/droid__setup.*\|.*droid__play/) && (await page.locator(".droid__play .playentry__count").innerText()) === "0 of 7 done" && (await page.locator(".droid__play a.button").getAttribute("href")) === `/games/${id}/android/play?step=account`);
  await shot(page, "android-setup-computer");
  for (const large of [false, true]) for (const [label, viewport] of DROID_SHAPES) await droidPass("setup", label, viewport, large);
  await page.goto(`${base}/games/${id}/android/play`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("#play-step-title").waitFor({ timeout: 120_000 });
  check("before setup: the page opens on step 1, seven steps listed, none done", (await page.locator("#play-step-title").innerText()) === TITLES.account && (await page.locator(".steplist__link").count()) === 7 && (await statuses(page)).every((s) => s === "todo"));
  check("the page is named after the game", (await page.title()).startsWith(`Google Play: ${game.name}`));
  await shot(page, "flow-01-account-before-setup");

  // Step 1: the answers, kept until Android is set up.
  await page.locator("label.switch__opt", { hasText: "Personal" }).click();
  await page.locator("label.switch__opt", { hasText: "After, or new" }).click();
  check("account: the 12 testers / 14 days box for a new personal account", await page.locator("#play-rule").isVisible());
  check("account: the sign-up link goes to Play Console", (await page.getByRole("link", { name: "Open Play Console sign-up" }).getAttribute("href")) === "https://play.google.com/console/signup");
  await page.locator("label.switch__opt", { hasText: "Before 13 Nov 2023" }).click();
  check("account: an older account hides the rule", !(await page.locator("#play-rule").isVisible()));
  await page.locator("label.switch__opt", { hasText: "After, or new" }).click();
  await page.getByRole("button", { name: "Mark as done" }).click();
  check("account: marked as done", await page.getByText("Marked as done").isVisible());
  await page.getByRole("button", { name: /^Next: Name, package and key/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.key }).waitFor();
  check("Next: the URL holds the step and the keyboard is on its heading", page.url().endsWith("?step=key") && (await page.evaluate(() => document.activeElement?.id)) === "play-step-title");

  // Step 2: Android's own setup form, then the key.
  check("key, before setup: the Android setup form", await page.getByRole("button", { name: "Set up Android" }).isVisible());
  await shot(page, "flow-02-key-setup");
  await page.getByRole("button", { name: "Set up Android" }).click();
  await page.locator(".playwiz__package").waitFor({ timeout: 60_000 });
  const s1 = await waitFor("the first state", async () => {
    const s = await playState(id);
    return s?.progress ? s : null;
  });
  check("setup: the account answers given before it are saved with it", s1.progress.account.kind === "personal" && s1.progress.account.madeAfterRule === true && s1.progress.account.ready === true);
  check("setup: step 1 done in the list", (await statuses(page))[0] === "done");
  await page.getByRole("button", { name: "Copy the package name" }).click();
  check("key: Copy puts the package name on the clipboard, and says Copied", (await clip()) === s1.app.packageName && (await page.locator(".copy [role=status]").first().innerText()).startsWith("Copied"));
  // From the bare address: pinned to the open step once the state loads, so the step turning done doesn't swap it.
  await page.goto(`${base}/games/${id}/android/play`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.locator("#play-step-title", { hasText: TITLES.key }).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => new URLSearchParams(location.search).get("step") === "key", null, { timeout: 30_000 }).catch(() => {});
  check("the bare address opens the first step not done, pinned to ?step=key", new URL(page.url()).searchParams.get("step") === "key");
  const keyFile = await download(page.getByRole("button", { name: "Download signing key" }));
  check("key: the key downloads as a .zip, only when asked", /\.zip$/.test(keyFile), keyFile);
  await waitFor("key step done", async () => (await statuses(page))[1] === "done");
  check("key: step 2 done after the download", true);
  await page.waitForTimeout(800);
  const kept = await page.evaluate(() => ({ title: document.querySelector("#play-step-title")?.textContent, step: new URLSearchParams(location.search).get("step"), body: !document.activeElement || document.activeElement === document.body }));
  check("key: the step turning done keeps the user on step 2, the keyboard not lost", kept.title === TITLES.key && kept.step === "key" && !kept.body, JSON.stringify(kept));
  await shot(page, "flow-03-key-done");

  // Step 3: the AAB, live, then Ready.
  await page.getByRole("button", { name: /^Next: The app file/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.aab }).waitFor();
  await page.getByRole("button", { name: "Build the app file" }).click();
  await page.locator(".playwiz__live [role=status]").waitFor({ timeout: 30_000 }).catch(() => {});
  await shot(page, "flow-04-aab-building", { full: false });
  await page.getByText("Ready to upload").waitFor({ timeout: 180_000 });
  check("aab: built to Ready, live over the game's events (no reload)", true);
  check("aab: its checks, all fine", (await page.locator(".checks__item").count()) >= 8 && (await page.locator(".checks__item:not([data-ok])").count()) === 0);
  const aabFile = await download(page.getByRole("button", { name: "Download the app file" }));
  check("aab: the download is the .aab", /\.aab$/.test(aabFile), aabFile);
  await waitFor("aab step done", async () => (await statuses(page))[2] === "done");
  await shot(page, "flow-05-aab-ready");

  // Reload mid-way: the step from the URL, the progress from the API.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#play-step-title", { hasText: TITLES.aab }).waitFor({ timeout: 60_000 });
  check("reload mid-way: on the same step, steps 1-3 still done", JSON.stringify((await statuses(page)).slice(0, 3)) === JSON.stringify(["done", "done", "done"]));

  // Step 4: the icon at once, then the pictures job.
  await page.getByRole("button", { name: /^Next: Store pictures/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.pictures }).waitFor();
  await page.locator(".playwiz__icon img").waitFor({ timeout: 30_000 });
  check("pictures: the icon shows at once, 512 × 512", (await page.locator(".playwiz__icon .playwiz__picmeta").innerText()).includes("512 × 512"));
  const cutLine = page.locator('[aria-labelledby="play-icon"] .callout');
  check("pictures: an icon cut from the start screen says so, with an upload right here (tester r1 M2)", (await cutLine.isVisible()) && (await cutLine.innerText()).startsWith("Cut from your start screen") && (await page.getByRole("button", { name: "Upload a square icon" }).isVisible()));
  await page.getByRole("button", { name: "Make the store pictures" }).click();
  await page.getByText("Making the pictures…").waitFor({ timeout: 30_000 }).catch(() => {});
  await shot(page, "flow-06-pictures-making", { full: false });
  const set = await waitFor("the pictures set (API)", async () => {
    const st = (await playState(id)).assets;
    return st.status === "done" || st.status === "failed" ? st : null;
  }, 120);
  check("pictures: the API made the set", set.status === "done", set.failMessage ?? "");
  await page.locator(".playwiz__shots .picktile").first().waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".playwiz__step .picture")].every((p) => p.querySelector("img")?.complete), null, { timeout: 60_000 });
  const tiles = page.locator(".playwiz__shots .picktile");
  const n = await tiles.count();
  check("pictures: the feature graphic and 2 or more screenshots, from the job's play event", (await page.locator(".playwiz__feature img").count()) === 1 && n >= 2, `${n} shots`);
  // The start screen (the fake capture's shot-1) is out of the suggested pick while 2 play shots are left (tester r1
  // m11): it says so, and a tap on it picks it, last. Without one: leave the first out, then pick it again (it goes last).
  const startOut = set.shots.find((s) => s.start)?.name === "shot-1.png" && n > 2;
  if (startOut) {
    check("pictures: the start screen left out of the suggested pick, named on its tile, and said so", (await tiles.nth(0).getAttribute("aria-pressed")) === "false" && ((await tiles.nth(0).getAttribute("aria-label")) ?? "").includes("the start screen") && (await page.getByText(/^The start screen is left out of the suggested pick/).isVisible()) && (await page.locator(".playwiz__count").innerText()).startsWith(`${n - 1} of`));
    await shot(page, "flow-07a-pictures-start-out");
  } else await tiles.nth(0).click();
  await page.waitForTimeout(300);
  if (n > 2) {
    if (!startOut) await waitFor("the new pick saved", async () => (await playState(id)).progress.shots?.length === n - 1);
    await tiles.nth(0).click();
    const want = [...Array(n).keys()].slice(1).map((i) => `shot-${i + 1}.png`).concat("shot-1.png");
    const saved = await waitFor("the order saved", async () => {
      const s = (await playState(id)).progress.shots;
      return s?.length === n ? s : null;
    });
    check("pictures: the pick saved in the order tapped", JSON.stringify(saved) === JSON.stringify(want), JSON.stringify(saved));
    check("pictures: the order shows on the tiles", (await tiles.nth(0).locator(".picktile__order").innerText()).trim() === String(n));
  } else {
    check("pictures: under 2 picked says so and isn't saved", await page.getByText("Pick at least 2.").isVisible());
    await tiles.nth(0).click();
  }
  const iconFile = await download(page.getByRole("button", { name: "Download the icon" }));
  check("pictures: the icon downloads alone", iconFile === "icon.png", iconFile);
  const zipFile = await download(page.getByRole("button", { name: "Download all" }));
  check("pictures: Download all is listing.zip", /listing.*\.zip$|\.zip$/.test(zipFile), zipFile);
  const icon = await bytesOf(`/projects/${id}/play/files/icon.png`);
  check("pictures: served to the owner only, not kept by caches", icon.status === 200 && icon.type === "image/png" && /no-store/.test(icon.cache ?? "") && (await bytesOf(`/projects/${id}/play/files/icon.png`, other)).status === 404);
  // The owner's own icon from here (a square PNG of 512): the Android page's save, so the warning goes and the check is ok.
  await shot(page, "flow-07b-pictures-cut-icon");
  await page.locator(".playwiz__iconup input[type=file]").setInputFiles({ name: "my-icon.png", mimeType: "image/png", buffer: icon.buf });
  const own = await waitFor("the own icon saved", async () => {
    const s = await playState(id);
    return s.app.hasIcon ? s : null;
  }, 30);
  await page.getByRole("button", { name: "Upload another" }).waitFor({ timeout: 15_000 });
  check("pictures: an icon uploaded here is the app's own: the warning gone, the icon check ok (tester r1 M2)", !(await cutLine.count()) && own.checks.find((c) => c.id === "icon")?.status === "ok" && (await api("GET", `/projects/${id}/android`)).body?.app?.hasIcon === true);
  await waitFor("pictures step done", async () => (await statuses(page))[3] === "done");
  await shot(page, "flow-07-pictures-done");

  // Step 5: the texts, typed and saved as typed.
  await page.getByRole("button", { name: /^Next: Store texts/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.text }).waitFor();
  const draft = (await playState(id)).draft;
  check("text: the drafts fill the fields", (await page.locator("#play-title").inputValue()) === draft.title && (await page.locator("#play-short").inputValue()) === draft.short);
  check("text: live counters", (await page.locator("#play-title-count").innerText()).includes("left"));
  await page.locator("#play-title").fill("Sky Hopper Clouds");
  await page.locator("#play-short").fill("Hop a fox from cloud to cloud and see how high you get.");
  await page.locator("#play-full").fill("A fox hops between clouds.\n\nTap to jump; hold to jump higher.");
  await page.locator("#play-category").selectOption("Arcade");
  await page.locator("#play-email").fill("luka-tests@example.com");
  await page.locator("#play-developer").fill("Luka Test");
  await page.locator("#play-privacy-url").fill("https://example.com/sky-hopper/privacy");
  await page.locator("#play-privacy-url").blur();
  await page.getByRole("checkbox", { name: /Use TypePlay's page for it/ }).check();
  const typed = await waitFor("the texts saved", async () => {
    const l = (await playState(id)).progress.listing;
    return l.title === "Sky Hopper Clouds" && l.email === "luka-tests@example.com" && l.developer === "Luka Test" && l.hostedPrivacy && l.category === "Arcade" && l.privacyUrl ? l : null;
  }, 30);
  check("text: every field saved as typed (debounced)", !!typed);
  await page.locator(".playwiz__paste a", { hasText: "Open it" }).waitFor({ timeout: 15_000 });
  const hostedUrl = await page.locator(".playwiz__paste a", { hasText: "Open it" }).getAttribute("href");
  check("text: TypePlay's page is live at /privacy/<id>", hostedUrl === `${base}/privacy/${id}`, hostedUrl ?? "");
  // A half-typed email isn't sent and says why.
  await page.locator("#play-email").fill("luka-tests@exa");
  await page.locator("#play-email").blur();
  check("text: a half-typed email says so and keeps the saved one", (await page.locator("#play-email-error").isVisible()) && (await playState(id)).progress.listing.email === "luka-tests@example.com");
  await page.locator("#play-email").fill("luka-tests@example.com");
  await page.locator("#play-email").blur();
  // Typed, then a reload at once: the last words go with the page (keepalive).
  await page.locator("#play-short").fill("Hop a fox from cloud to cloud. How high can you go?");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#play-short").waitFor({ timeout: 60_000 });
  const afterReload = await waitFor("the last words saved", async () => ((await playState(id)).progress.listing.short === "Hop a fox from cloud to cloud. How high can you go?" ? true : null), 15).catch(() => false);
  check("text: words typed just before a reload are saved", afterReload);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#play-short").waitFor({ timeout: 60_000 });
  check("text: after a reload every field shows what was typed", (await page.locator("#play-title").inputValue()) === "Sky Hopper Clouds" && (await page.locator("#play-short").inputValue()).startsWith("Hop a fox") && (await page.locator("#play-category").inputValue()) === "Arcade");
  await page.getByRole("button", { name: "Back to the draft" }).first().click();
  await waitFor("the title back to its draft", async () => ((await playState(id)).progress.listing.title === null ? true : null), 15);
  check("text: Back to the draft (the title follows the game again)", (await page.locator("#play-title").inputValue()) === draft.title);
  await shot(page, "flow-08-text");

  // The hosted page, without sign-in.
  const anon = await contextAs(null);
  const ap = await anon.newPage();
  const res = await ap.goto(`${base}/privacy/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  check("privacy page: public, its app's name, the owner's email", res?.status() === 200 && (await ap.locator("h1").innerText()).startsWith("Privacy policy for") && (await ap.locator(".sheet").innerText()).includes("luka-tests@example.com"));
  const policy = await ap.locator(".sheet").innerText();
  const times = (re) => (policy.match(re) ?? []).length;
  check("privacy page: its title, date, who it is for and the email each once (tester r1 m3)", times(/Privacy policy for/g) === 1 && times(/Last updated/g) === 1 && times(/This policy is for/g) === 1 && (await ap.locator(".sheet a[href^=\"mailto:\"]").count()) === 1, `title ${times(/Privacy policy for/g)}, date ${times(/Last updated/g)}, for ${times(/This policy is for/g)}`);
  check("privacy page: kept out of search (noindex)", ((await ap.locator('meta[name="robots"]').getAttribute("content")) ?? "").includes("noindex"));
  await shot(ap, "privacy-page");
  const sitemap = await ap.goto(`${base}/sitemap.xml`, { waitUntil: "domcontentloaded" });
  check("privacy page: not in the sitemap", !((await sitemap?.text()) ?? "").includes(`/privacy/${id}`));
  // Signed out, the wizard asks for a sign-in and shows nothing of the game.
  await ap.goto(`${base}/games/${id}/android/play`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await ap.getByText("Sign in to put your game on Google Play.").waitFor({ timeout: 60_000 });
  check("signed out: the sign-in line, nothing of the game", !(await ap.locator(".playwiz__grid").count()) && !(await ap.getByText(game.name).count()));

  // Step 6: the check.
  await page.getByRole("button", { name: /^Next: Check before you upload/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.check }).waitFor();
  await page.getByRole("checkbox", { name: /These fit my game/ }).check();
  await page.locator("#play-uploaded").fill("0");
  await page.locator("#play-uploaded").blur();
  await waitFor("the check saved", async () => {
    const s = await playState(id);
    return s.progress.ratingConfirmed && s.progress.uploadedVersionCode === 0 ? s : null;
  }, 20);
  await page.waitForTimeout(600);
  const fails = await page.locator(".playwiz__step .checks__item[data-status=fail]").allInnerTexts();
  check("check: no line fails", fails.length === 0, fails.join(" | "));
  check("check: the rating answers and the likely rating", (await page.locator(".playwiz__answers > div").count()) >= 5 && (await page.getByText(/^Likely rating:/).isVisible()));
  await waitFor("check step done", async () => (await statuses(page))[5] === "done", 20).catch(() => null);
  check("check: step 6 done", (await statuses(page))[5] === "done", JSON.stringify(await statuses(page)));
  await shot(page, "flow-09-check");

  // Step 7: every Console part ticked, the closed test counted.
  await page.getByRole("button", { name: /^Next: In Play Console/ }).click();
  await page.locator("#play-step-title", { hasText: TITLES.console }).waitFor();
  check("console: Create app's first paste is the package name", (await page.locator(".playwiz__cstep").first().locator(".playwiz__paste").first().innerText()).includes(s1.app.packageName));
  const started = new Date(Date.now() - 5 * 86_400_000);
  const day = `${started.getFullYear()}-${String(started.getMonth() + 1).padStart(2, "0")}-${String(started.getDate()).padStart(2, "0")}`;
  await page.locator("#play-test-start").fill(day);
  await page.locator("#play-test-count").fill("13");
  await page.locator("#play-test-count").blur();
  await page.getByText("Day 6 of 14").waitFor({ timeout: 10_000 });
  check("console: the countdown says day 6 of 14 and the day to apply", (await page.locator(".playwiz__countdown").innerText()).includes("Apply for production from"));
  await page.getByRole("button", { name: "Copy the invite message" }).click();
  check("console: the invite message copies with the testers' link in it", (await clip()).includes(s1.testersLink));
  const boxes = page.locator(".playwiz__console .playwiz__tick input[type=checkbox]");
  const total = await boxes.count();
  for (let i = 0; i < total; i++) {
    await boxes.nth(i).check();
    await page.waitForTimeout(60);
  }
  const ticked = await waitFor("every Console part saved", async () => {
    const s = await playState(id);
    return s.progress.consoleDone.length === total ? s : null;
  }, 20);
  check("console: every part ticked and saved (testers included for a new personal account)", ticked.progress.consoleDone.includes("testers") && total === 14, `${total} parts`);
  await waitFor("console step done", async () => (await statuses(page))[6] === "done", 20).catch(() => null);
  await shot(page, "flow-10-console");

  // The end: a reload, then a second browser.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#play-step-title", { hasText: TITLES.console }).waitFor({ timeout: 60_000 });
  check("reload at the end: seven of seven done", (await statuses(page)).every((s) => s === "done") && (await page.locator(".playwiz__done").innerText()) === "7 of 7 done", JSON.stringify(await statuses(page)));
  check("reload at the end: every tick and the countdown still there", (await boxes.evaluateAll((els) => els.filter((e) => e.checked).length)) === total && (await page.locator("#play-test-start").inputValue()) === day && (await page.locator("#play-test-count").inputValue()) === "13");
  const ctx2 = await contextAs(who, { width: 390, height: 844 }, true);
  const p2 = await ctx2.newPage();
  await openStep(p2, id, "text");
  check("another browser: the same texts", (await p2.locator("#play-short").inputValue()).startsWith("Hop a fox") && (await p2.locator("#play-email").inputValue()) === "luka-tests@example.com");
  await openStep(p2, id, "account");
  check("another browser: the same account answers and steps", (await p2.locator('input[name="play-kind"][value="personal"]').isChecked()) && (await statuses(p2)).every((s) => s === "done"));
  await ctx2.close();

  // The Android page's entry card.
  await page.goto(`${base}/games/${id}/android`, { waitUntil: "domcontentloaded" });
  await page.locator(".playentry__count").waitFor({ timeout: 60_000 });
  check("Android page: 'Publish on Google Play' with 7 of 7 done and Open", (await page.locator("#droid-play").innerText()) === "Publish on Google Play" && (await page.locator(".playentry__count").innerText()) === "7 of 7 done" && (await page.getByRole("link", { name: "Open the guide" }).isVisible()));
  await page.locator(".droid__play").screenshot({ path: join(out, "entry-card.png") });
  const hubOrder = async (p) =>
    p.evaluate(() => {
      const b = document.querySelector(".droid__build")?.getBoundingClientRect();
      const g = document.querySelector(".droid__play")?.getBoundingClientRect();
      const below = [...document.querySelectorAll(".droid__grid > *")].filter((el) => el !== document.querySelector(".droid__play") && el.getBoundingClientRect().left < (g?.right ?? 0) && el.getBoundingClientRect().right > (g?.left ?? 0) && el.getBoundingClientRect().top >= (b?.bottom ?? 0) - 1 && el.getBoundingClientRect().top < (g?.top ?? 0));
      return !!b && !!g && g.top >= b.bottom && g.top - b.bottom < 40 && below.length === 0;
    });
  check("Android page: the guide's card right under the build card (tester r1 m7)", await hubOrder(page));
  await shot(page, "android-hub-computer");
  const hctx = await contextAs(who, { width: 390, height: 844 }, true);
  const hp = await hctx.newPage();
  await hp.goto(`${base}/games/${id}/android`, { waitUntil: "domcontentloaded" });
  await hp.locator(".playentry__count").waitFor({ timeout: 60_000 });
  check("Android page at 390: the guide's card right under the build card", await hubOrder(hp));
  await shot(hp, "android-hub-390");
  await hctx.close();
  for (const large of [false, true]) for (const [label, viewport] of DROID_SHAPES) await droidPass("hub", label, viewport, large);

  // Turned off: the hosted page is gone at once.
  await api("PATCH", `/projects/${id}/play`, { listing: { hostedPrivacy: false } });
  const gone = await ap.goto(`${base}/privacy/${id}`, { waitUntil: "domcontentloaded" });
  check("privacy page: turned off, a 404", gone?.status() === 404);
  await api("PATCH", `/projects/${id}/play`, { listing: { hostedPrivacy: true } });
  await anon.close();
  await ctx.close();

  // Another user, and Free.
  const octx = await contextAs(other);
  const op = await octx.newPage();
  await op.goto(`${base}/games/${id}/android/play`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await op.getByRole("heading", { name: "Can't open this page." }).waitFor({ timeout: 60_000 });
  check("another user: the not-found page, nothing of the game", !(await op.locator(".playwiz__grid").count()));
  await shot(op, "other-user");
  await octx.close();
  const fctx = await contextAs(free, { width: 390, height: 844 }, true);
  const fp = await fctx.newPage();
  await fp.goto(`${base}/games/${freeGame.id}/android/play`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await fp.locator('[data-panel="plan"]').waitFor({ timeout: 60_000 });
  check("Free: the plan panel with what the wizard makes", (await fp.locator(".playwiz__makes li").count()) === 6 && (await fp.getByRole("link", { name: "See the plans" }).getAttribute("href")) === "/billing?change=1");
  await shot(fp, "free-390");
  await fctx.close();

  /** The Android page (the setup screen, then the hub) at a phone shape: measured like the wizard, a shot for the sheets. */
  async function droidPass(what, label, viewport, large) {
    const dctx = await contextAs(who, viewport, true);
    const dp = await dctx.newPage();
    await dp.goto(`${base}/games/${id}/android`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await dp.locator(what === "setup" ? ".droid__first .droid__play" : ".droid__grid .droid__play .playentry__count").waitFor({ timeout: 60_000 });
    if (large) await doubleText(dp);
    const name = `droid-${what}-${label}-${large ? 200 : 100}`;
    await measure(dp, name, true, large, ".droid");
    await shot(dp, name);
    frames.push({ name, path: join(out, `${name}.png`), width: viewport.width });
    await dctx.close();
  }

  // ---- Every shape, every step, 100% and 200% text ------------------------------------------------------------------
  const SHAPES = [
    ["280", { width: 280, height: 653 }, true],
    ["320", { width: 320, height: 568 }, true],
    ["360", { width: 360, height: 780 }, true],
    ["375", { width: 375, height: 667 }, true],
    ["390", { width: 390, height: 844 }, true],
    ["412", { width: 412, height: 915 }, true],
    ["430", { width: 430, height: 932 }, true],
    ["sideways", { width: 844, height: 390 }, true],
    ["tablet", { width: 768, height: 1024 }, true],
    ["computer", { width: 1440, height: 900 }, false],
  ].filter(([l]) => (only ? only.includes(l) : !quick || ["320", "390", "computer"].includes(l)));
  const FRAMED = new Set(["320-100", "320-200", "390-100", "computer-100"]);

  /** The faults of one screen: wider than the screen, cut off, words broken inside, small targets for a finger. */
  async function measure(page, name, touch, large, root = ".playwiz") {
    const wide = await wideParts(page);
    check(`${name}: nothing wider than the screen`, wide.width <= wide.screen && !wide.parts.length, `${wide.width}px: ${wide.parts.join(", ")}`);
    const broken = (await brokenWords(page)).filter((w) => !w.includes("(longer than its line)") || w.includes("(lone punctuation)"));
    check(`${name}: no word broken inside, no punctuation alone`, broken.length === 0, broken.join(", "));
    const cut = await page.evaluate((root) =>
      [...document.querySelectorAll(`${root} *`)]
        .filter((el) => {
          // A field's value longer than the field scrolls inside it, as every text field's does: not cut off.
          if (!el.getClientRects().length || el.closest(".sr-only, .playwiz__clip, .playwiz__policy, select, input, textarea")) return false;
          const cs = getComputedStyle(el);
          return (cs.overflowX === "hidden" || cs.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0;
        })
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} ${el.scrollWidth}>${el.clientWidth}`),
    root);
    check(`${name}: nothing cut off`, cut.length === 0, cut.join(", "));
    if (touch && !large) {
      // Standalone links and one-line fields too (tester r1 m6; DESIGN.md: fingers get 44px).
      const small = await page.evaluate((root) =>
        [...document.querySelectorAll(["button", "a.button", ".steplist__link", ".switch__opt", ".checkbox", "a.link--standalone", "input:not([type=checkbox]):not([type=radio]):not([type=file])", "select"].map((x) => `${root} ${x}`).join(", "))]
          .map((el) => {
            // The finger's target: the box, or the transparent layer some controls reach 44px with (app.css: the segmented
            // options' ::after, the small tick's ::before under a coarse pointer).
            const h = el.getBoundingClientRect().height;
            const reach = ["::before", "::after"].map((p) => getComputedStyle(el, p)).filter((cs) => cs.content !== "none" && cs.position === "absolute").map((cs) => h - (parseFloat(cs.top) || 0) - (parseFloat(cs.bottom) || 0));
            return { el, h: Math.max(h, ...reach) };
          })
          .filter(({ el, h }) => el.getClientRects().length && !el.closest(".sr-only") && h < 43.5)
          .slice(0, 6)
          .map(({ el, h }) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")} "${el.textContent.trim().slice(0, 24)}" ${Math.round(h)}px`),
      root);
      check(`${name}: buttons and rows 44px for a finger`, small.length === 0, small.join(", "));
    }
  }
  async function shapePass(label, viewport, touch, large, worst = null) {
    const ctx = await contextAs(who, viewport, touch);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("page error:", e.message));
    if (worst) {
      await page.route("**/projects/*/play", (route) => (route.request().method() === "GET" ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(worst.state) }) : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(worst.state) })));
      await page.route("**/projects/*/play/files/**", (route) => {
        const name = route.request().url().split("/").pop();
        const buf = worst.files[name] ?? worst.files[name.startsWith("shot-") ? "shot" : name];
        return buf ? route.fulfill({ status: 200, contentType: name.endsWith(".jpg") ? "image/jpeg" : "image/png", body: buf }) : route.fulfill({ status: 404, body: "" });
      });
    }
    const tag = `${worst ? `worst-${worst.name}-` : ""}${label}-${large ? 200 : 100}`;
    for (const step of STEPS) {
      await openStep(page, id, step);
      await page.waitForTimeout(200);
      if (large) await doubleText(page);
      await measure(page, `${tag} ${step}`, touch, large);
      if (step === "text") {
        const short = await page.locator("#play-short").evaluate((el) => ({ tag: el.tagName, len: el.value.length, hidden: el.scrollHeight - el.clientHeight }));
        check(`${tag} text: the short description shows whole (${short.len} letters; tester r1 m8)`, short.tag === "TEXTAREA" && short.hidden <= 1, `${short.hidden}px hidden`);
      }
      if (worst?.name === "full" && step === "aab") check(`${tag} aab: an AAB past its 30 days shows as expired (tester r1 m12)`, !(await page.getByText("Ready to upload").count()) && (await page.getByText(/Files are kept \d+ days/).count()) > 0);
      if (worst?.name === "full" && step === "console") check(`${tag} console: no download of an expired AAB, the files in one sentence (tester r1 m10)`, !(await page.getByRole("button", { name: "Download the app file (AAB)" }).count()) && (await page.getByRole("button", { name: "Download the files to upload" }).count()) > 0);
      await shot(page, `${tag}-${step}`);
      if (FRAMED.has(`${label}-${large ? 200 : 100}`) && (!worst || label === "320")) await cardFrames(page, `${tag}-${step}`);
    }
    await ctx.close();
  }
  for (const [label, viewport, touch] of SHAPES) {
    await shapePass(label, viewport, touch, false);
    await shapePass(label, viewport, touch, true);
  }

  // ---- The worst case (break-ui), answered in the browser ------------------------------------------------------------
  const real = await playState(id);
  const files = {
    "icon.png": (await bytesOf(`/projects/${id}/play/files/icon.png`)).buf,
    "feature.jpg": (await bytesOf(`/projects/${id}/play/files/${real.assets.feature?.name ?? "feature.jpg"}`)).buf,
    shot: (await bytesOf(`/projects/${id}/play/files/${real.assets.shots[0]?.name ?? "shot-1.png"}`)).buf,
  };
  const long = (n) => ("Hop, dodge and climb past storm clouds while the wind changes. ".repeat(Math.ceil(n / 60))).slice(0, n);
  const shot0 = real.assets.shots[0] ?? { width: 1080, height: 1920, bytes: 100000, format: "png", alpha: false };
  const eight = Array.from({ length: 8 }, (_, i) => ({ ...shot0, name: `shot-${i + 1}.png`, kind: "shot" }));
  const failing = real.checks.map((c) => ({ ...c, status: "fail", text: `${c.text} This line is long on purpose, to see that a sentence of a failing check wraps well on the narrowest phone at large text.` }));
  const worstState = {
    ...real,
    // The icon still cut from the start screen (the warning, the upload) and the AAB past its 30 days before the sweep.
    aab: real.aab ? { ...real.aab, expiresAt: new Date(Date.now() - 60_000).toISOString() } : null,
    app: { ...real.app, hasIcon: false, appName: "Supercalifragilistic Adventur", packageName: "app.typeplay.supercalifragilistic_adventure_of_the_long_name_with_many_parts_x1z" },
    steps: real.steps.map((s) => ({ ...s, status: "attention" })),
    checks: failing,
    draft: { ...real.draft, title: "Supercalifragilistic Adventur", full: long(4000) },
    // The closed test 20 days in with 1 tester (the "over" line and "1 so far"), no picture sets left today.
    progress: { ...real.progress, shots: null, ratingConfirmed: false, consoleDone: [], closedTest: { startedOn: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10), testers: 1 }, listing: { ...real.progress.listing, title: "Supercalifragilistic Adventur", short: long(80), full: long(4000), email: "a.very.long.address.for.testing.the.wrap@subdomain.example-domain.com" } },
    assets: { ...real.assets, leftToday: 0, status: "failed", failMessage: "The pictures didn't work: the game didn't start in the hidden browser within 60 seconds, so no screenshots could be taken.", shots: eight, versionN: 1 },
    rating: { ...real.rating, answers: [...real.rating.answers, ...real.rating.answers].slice(0, 14) },
  };
  const nothing = { ...worstState, assets: { ...real.assets, status: "none", icon: null, feature: null, shots: [], madeAt: null, versionN: null }, aab: null, olderAab: real.aab ? { ...real.aab, versionN: 1 } : null, currentVersion: real.currentVersion + 1 };
  const worstShapes = SHAPES.filter(([l]) => ["280", "320", "390", "computer"].includes(l));
  for (const [label, viewport, touch] of worstShapes) {
    await shapePass(label, viewport, touch, false, { name: "full", state: worstState, files });
    if (label === "320" || label === "280") await shapePass(label, viewport, touch, true, { name: "full", state: worstState, files });
  }
  for (const [label, viewport, touch] of worstShapes.filter(([l]) => ["320", "computer"].includes(l))) await shapePass(label, viewport, touch, label === "320", { name: "empty", state: nothing, files });

  // ---- Contact sheets (at most 960 px a side), from the frames ----------------------------------------------------
  const sheet = async (name, picked, perRow) => {
    if (!picked.length) return;
    const w = Math.floor((944 - (perRow - 1) * 8) / perRow);
    for (let part = 0; part * perRow * 2 < picked.length; part++) {
      const group = picked.slice(part * perRow * 2, (part + 1) * perRow * 2);
      const pg = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const imgs = group.map((s) => `<figure><img src="data:image/png;base64,${readFileSync(s.path).toString("base64")}" style="width:${w}px"><figcaption>${s.name}</figcaption></figure>`).join("");
      await pg.setContent(`<body style="margin:0;padding:8px;background:#111;color:#ddd;font:11px system-ui;display:flex;flex-wrap:wrap;gap:8px;width:944px">${imgs}<style>figure{margin:0}img{display:block;max-height:440px;object-fit:cover;object-position:top}</style></body>`);
      await pg.screenshot({ path: join(out, `sheet-${name}-${part + 1}.png`), fullPage: true });
      await pg.close();
    }
    console.log("wrote sheets", name);
  };
  const by = (re) => frames.filter((f) => re.test(f.name));
  await sheet("320-100", by(/^320-100-/), 4);
  await sheet("320-200", by(/^320-200-/), 4);
  await sheet("390-100", by(/^390-100-/), 4);
  await sheet("computer", by(/^computer-100-/), 2);
  await sheet("worst-320", by(/^worst-(full|empty)-320-/), 4);
  await sheet("android", by(/^droid-/), 4);
} catch (e) {
  console.log("FAIL (stopped):", String(e?.message ?? e).split(String.fromCharCode(10))[0]);
  if (game) {
    const st = await playState(game.id).catch(() => null);
    console.log("progress:", JSON.stringify(st?.progress), "steps:", JSON.stringify(st?.steps), "assets:", st?.assets?.status, st?.assets?.shots?.map((x) => x.name).join(","));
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
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
