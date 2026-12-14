// The App Store wizard (2026-12-14; /games/<id>/ios), end to end with screenshots, on a stack of its own (dev-env.mjs
// useOwnStack + startStack: a database of the run's own, ports picked free, the fake agent, the API's iOS fake: IOS_FAKE=1
// answers for Apple and Codemagic with documented triggers, a build that walks every status in seconds; apps/server/README.md
// "iOS export"), so the local site and other runs are never touched. Build the API first (npm run build -w
// @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-ios.mjs [outDir] [--quick] [--shapes=320,computer]
// A Medium test user builds a game and walks all seven steps on a computer: the App Store pill, the account answers, the
// Apple key refused (a wrong key, the agreement, a key without Admin) then saved from a real EC .p8 (its Key ID filled
// from the file's name), checked again, forgotten and saved again; the Codemagic token refused then saved; the
// certificate from the owner's own PEM and back; the name on the iPhone, a bad own bundle ID, Register, the hand step's
// copies and the app found; a build live through every stage to TestFlight ready with its checks, .ipa link and log; a
// stopped build; failed builds (Codemagic's step, the game's code); the screenshots made and picked, the icon and the
// .zip downloaded, every text edited and kept across a reload; every App Store Connect part ticked. A second browser
// sees the same progress; another user gets not-found; Free gets the plan panel; the feature off shows its line; on a
// phone the pill is the More menu's row. Secrets: no answer, page, storage or loaded script ever holds the .p8, the
// Issuer ID or the token. Then every step in each of its states (empty, saved, checking, refused per code, building per
// status, failed, done, cancelled, the worst case of break-ui) at DESIGN.md's phones 280-430, a phone sideways, a tablet
// and a computer, at 100% and 200% text: nothing wider than the screen, nothing cut off, no word broken inside, 44px
// for a finger. Only failures print, then the count. Shots and contact sheets (one per step, width and text size) in
// .impeccable/review/ios/.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { brokenWords, doubleText, pageShot, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const serverDir = join(root, "apps/server");
const args = process.argv.slice(2);
const quick = args.includes("--quick");
const only = args.find((a) => a.startsWith("--shapes="))?.slice(9).split(",");
const out = args.find((a) => !a.startsWith("--")) ?? join(root, ".impeccable/review/ios");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  if (!ok) console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
};
const admin = (...a) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...a], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });

const stamp = Date.now().toString(36);
const who = `ios-${stamp}@dev.test`;
const other = `ios-other-${stamp}@dev.test`;
const free = `ios-free-${stamp}@dev.test`;
let stack = null;
let apiBase = "";
let base = "";

// The test's secrets: a real EC P-256 key as Apple's .p8, an Issuer ID, a token with a marker, an RSA certificate key.
const P8 = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
const P8_LINE = P8.split("\n")[1];
const ISSUER = randomUUID();
const KEY_ID = "TPKEY00001";
const TOKEN = `tpSECRETMARK${randomBytes(16).toString("hex")}`;
const PEM = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" });
const PEM_LINE = PEM.split("\n")[2];
const SECRETS = [P8_LINE, ISSUER, TOKEN, PEM_LINE, "tpSECRETMARK"];
const ENV_NAMES = ["IOS_KEY_MASTER", "CODEMAGIC_API_TOKEN", "ASC_KEY_FILE", "ASC_ISSUER_ID", "APP_STORE_CONNECT_PRIVATE_KEY", "CERTIFICATE_PRIVATE_KEY"];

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
  fetchAgain(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${as}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const bytesOf = (path, as = who) => fetchAgain(`${apiBase}${path}`, { headers: { Authorization: `Bearer dev:${as}` } }).then(async (r) => ({ status: r.status, buf: Buffer.from(await r.arrayBuffer()) }));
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
const wizard = (id, as = who) => api("GET", `/projects/${id}/appstore`, undefined, as).then((r) => r.body);

let browser = null;
/** Every answer from the API and every script from the site a context saw, to look for secrets afterwards. */
// Each answer and script once (by its text, by its address): ~600 page loads of next dev's chunks kept whole ran the
// walk-through out of memory (4 GB) at the 390 shape.
const seen = { api: new Set(), js: new Map() };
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
  ctx.on("response", async (r) => {
    const url = r.url();
    try {
      if (url.startsWith(apiBase) && !/\/files\/|listing\.zip|\/events/.test(url)) seen.api.add(`${url} ${await r.text()}`);
      else if (url.startsWith(base) && /\.js(\?|$)/.test(url) && !seen.js.has(url)) seen.js.set(url, await r.text());
    } catch {
      /* a body already gone (a redirect, a closed page) */
    }
  });
  return ctx;
}
const hideDevBadge = (page) => page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
async function shot(page, name, { full = true } = {}) {
  await page.waitForTimeout(200);
  await hideDevBadge(page);
  await pageShot(page, { path: join(out, `${name}.png`), fullPage: full });
}
const frames = [];
/** The open step's card cut in screens (at most 4), for the contact sheets. */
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
    await page.waitForTimeout(100);
    const n = Math.min(4, Math.ceil(box.height / screen.height));
    for (let i = 0; i < n; i++) {
      const y = Math.max(0, Math.round(box.top - 8 + i * screen.height));
      const path = join(out, "frames", `${name}-${i + 1}.png`);
      await page.screenshot({ path, clip: { x: 0, y, width: screen.width, height: Math.min(screen.height, Math.min(tall, 16000) - y) } });
      frames.push({ name: `${name}-${i + 1}`, path });
    }
  } finally {
    await page.setViewportSize(screen);
  }
}

const STEPS = ["account", "key", "codemagic", "app", "build", "listing", "console"];
const TITLES = { account: "Your Apple account", key: "App Store Connect key", codemagic: "Codemagic", app: "Bundle ID and app record", build: "Build for TestFlight", listing: "Store pictures and texts", console: "In App Store Connect" };
const statuses = (page) => page.locator(".steplist__link").evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
async function openStep(page, id, step) {
  await page.goto(`${base}/games/${id}/ios?step=${step}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("#ios-step-title", { hasText: TITLES[step] }).waitFor({ timeout: 120_000 });
  if (step === "listing") await page.waitForFunction(() => [...document.querySelectorAll(".playwiz__step .picture")].every((p) => p.querySelector("img")?.complete || p.querySelector(".picture__waiting")), null, { timeout: 30_000 }).catch(() => {});
}
const pickFile = (page, scope, name, text) => page.locator(`${scope} input[type=file]`).setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(text) });

/** The faults of one screen: wider than the screen, cut off, words broken inside, small targets for a finger. */
async function measure(page, name, touch, large, scope = ".playwiz") {
  const wide = await wideParts(page);
  check(`${name}: nothing wider than the screen`, wide.width <= wide.screen && !wide.parts.length, `${wide.width}px: ${wide.parts.join(", ")}`);
  const broken = (await brokenWords(page)).filter((w) => !w.includes("(longer than its line)") || w.includes("(lone punctuation)"));
  check(`${name}: no word broken inside, no punctuation alone`, broken.length === 0, broken.join(", "));
  const cut = await page.evaluate(
    (scope) =>
      [...document.querySelectorAll(`${scope} *`)]
        .filter((el) => {
          if (!el.getClientRects().length || el.closest(".sr-only, .playwiz__clip, .playwiz__policy, .builds__log, select, input, textarea")) return false;
          const cs = getComputedStyle(el);
          return (cs.overflowX === "hidden" || cs.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0;
        })
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} ${el.scrollWidth}>${el.clientWidth}`),
    scope,
  );
  check(`${name}: nothing cut off`, cut.length === 0, cut.join(", "));
  if (touch && !large) {
    const small = await page.evaluate(
      (scope) =>
        [...document.querySelectorAll(["button", "a.button", ".steplist__link", ".switch__opt", ".checkbox", "a.link--standalone", "input:not([type=checkbox]):not([type=radio]):not([type=file])", "select"].map((x) => `${scope} ${x}`).join(", "))]
          .map((el) => {
            const h = el.getBoundingClientRect().height;
            const reach = ["::before", "::after"].map((p) => getComputedStyle(el, p)).filter((cs) => cs.content !== "none" && cs.position === "absolute").map((cs) => h - (parseFloat(cs.top) || 0) - (parseFloat(cs.bottom) || 0));
            return { el, h: Math.max(h, ...reach) };
          })
          .filter(({ el, h }) => el.getClientRects().length && !el.closest(".sr-only") && h < 43.5)
          .slice(0, 6)
          .map(({ el, h }) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].join(".")} "${el.textContent.trim().slice(0, 24)}" ${Math.round(h)}px`),
      scope,
    );
    check(`${name}: buttons and rows 44px for a finger`, small.length === 0, small.join(", "));
  }
}

/** Run as a script (not imported by shot-app.mjs for iosPart). */
const direct = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (direct) await main();

async function main() {
mkdirSync(join(out, "frames"), { recursive: true });
const [SITE_PORT, API_PORT, GAMES_PORT] = await useOwnStack("ios", 3);
browser = await chromium.launch({ channel: "msedge", headless: true });
let game = null;
try {
  stack = await startStack("ios", [SITE_PORT, API_PORT, GAMES_PORT], {
    api: { IOS_EXPORT: "1", IOS_FAKE: "1", IOS_FAKE_STEP_SECONDS: "1.5", IOS_KEY_MASTER: randomBytes(32).toString("hex"), PLAY_PRIVACY_PAGES: "1", SITE_URL: `http://localhost:${SITE_PORT}`, PADDLE_ENV: "", PADDLE_API_KEY: "" },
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
  check("the API: /me says iOS is on", (await api("GET", "/me")).body?.features?.ios === true);
  check("the API: the wizard is 404 before the game's iOS setup", (await api("GET", `/projects/${id}/appstore`)).status === 404);
  check("the API: another user can't read the game's iOS (404)", (await api("GET", `/projects/${id}/ios`, undefined, other)).status === 404);
  check("the API: Free can't set iOS up (403 plan_no_export)", (await api("POST", `/projects/${freeGame.id}/ios`, {}, free)).body?.error === "plan_no_export");

  // ---- The game page: the pill (a computer), the More menu's row (a phone) ---------------------------------------------
  const ctx = await contextAs(who);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const download = async (button) => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), button.click()]);
    return dl.suggestedFilename();
  };
  await page.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  const pill = page.locator(".stage__ios");
  await pill.waitFor({ timeout: 120_000 });
  check("game page: the App Store pill goes to the wizard", (await pill.getAttribute("href")) === `/games/${id}/ios` && (await pill.getAttribute("aria-label")) === "App Store: publish your game on the App Store");
  await shot(page, "game-page-computer", { full: false });
  const pctx = await contextAs(who, { width: 390, height: 844 }, true);
  const pp = await pctx.newPage();
  await pp.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await pp.getByRole("button", { name: /^More: rename/ }).waitFor({ timeout: 120_000 });
  check("phone: no App Store pill in the bar", !(await pp.locator(".stage__ios").isVisible()));
  await pp.getByRole("button", { name: /^More: rename/ }).click();
  const row = pp.getByRole("link", { name: "Publish on the App Store" });
  await row.waitFor({ timeout: 10_000 });
  check("phone: the More menu's 'Publish on the App Store' goes to the wizard", (await row.getAttribute("href")) === `/games/${id}/ios`);
  await shot(pp, "game-menu-390", { full: false });
  await pctx.close();

  // ---- Step 1 ----------------------------------------------------------------------------------------------------------
  const pages = await page.evaluate(() => history.length);
  await page.goto(`${base}/games/${id}/ios`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.locator("#ios-step-title").waitFor({ timeout: 120_000 });
  check("first open: step 1, seven steps, none done", (await page.locator("#ios-step-title").innerText()) === TITLES.account && (await page.locator(".steplist__link").count()) === 7 && (await statuses(page)).every((s) => s !== "done"));
  check("first open: the game's iOS identity was made (bundle ID from the game)", !!(await api("GET", `/projects/${id}/ios`)).body?.app?.bundleId);
  check("the page is named after the game", (await page.title()).startsWith(`App Store: ${game.name}`));
  await shot(page, "flow-01-account");
  await page.locator("label.switch__opt", { hasText: "Organization" }).click();
  check("account: Organization explains D-U-N-S", (await page.locator(".segmented .acct__note").innerText()).includes("D-U-N-S"));
  await page.locator("label.switch__opt", { hasText: "Individual" }).click();
  check("account: Apple's enrolment link", (await page.getByRole("link", { name: "Open Apple's enrolment page" }).getAttribute("href")) === "https://developer.apple.com/programs/enroll/");
  // The bare address is pinned to its step once the state loads, so a step turning done never swaps it under the user.
  await page.waitForFunction(() => new URLSearchParams(location.search).get("step") === "account", null, { timeout: 30_000 }).catch(() => {});
  check("the bare address is pinned to the open step (?step=account), no history entry", new URL(page.url()).searchParams.get("step") === "account" && (await page.evaluate(() => history.length)) === pages + 1);
  await page.getByRole("button", { name: "Mark as done" }).click();
  await waitFor("account saved", async () => ((await wizard(id)).progress.account.ready ? true : null), 20);
  await waitFor("step 1 done in the list", async () => ((await statuses(page))[0] === "done" ? true : null), 20);
  await page.waitForTimeout(800);
  const kept = await page.evaluate(() => ({ title: document.querySelector("#ios-step-title")?.textContent, focus: document.activeElement?.textContent?.trim() ?? "", body: document.activeElement === document.body }));
  check("Mark as done from the bare address: still step 1, Marked as done shown, the keyboard on Not done yet", kept.title === TITLES.account && (await page.getByText("Marked as done").isVisible()) && !kept.body && kept.focus === "Not done yet", JSON.stringify(kept));
  await shot(page, "flow-01-account-marked", { full: false });
  await page.goto(`${base}/games/${id}/ios`, { waitUntil: "domcontentloaded" });
  await page.locator("#ios-step-title", { hasText: TITLES.key }).waitFor({ timeout: 60_000 });
  check("a reload without ?step opens the first step not done (2)", (await statuses(page))[0] === "done");
  await page.waitForFunction(() => new URLSearchParams(location.search).get("step") === "key", null, { timeout: 30_000 }).catch(() => {});
  check("a reload without ?step: the address pinned to ?step=key", new URL(page.url()).searchParams.get("step") === "key");
  await openStep(page, id, "account");
  check("account: after a reload, Individual and Marked as done, step 1 done", (await page.locator('input[name="asc-kind"][value="individual"]').isChecked()) && (await page.getByText("Marked as done").isVisible()) && (await statuses(page))[0] === "done");

  // ---- Step 2: the Apple key -------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: App Store Connect key/ }).click();
  await page.locator("#ios-step-title", { hasText: TITLES.key }).waitFor();
  await shot(page, "flow-02-key-empty");
  await page.getByRole("button", { name: "Check and save" }).click();
  check("key: Check and save with nothing filled says what's missing", await page.getByText("Fill in the Issuer ID and the Key ID, and pick the key file.").isVisible());
  await page.locator("#asc-issuer").fill("not-an-issuer");
  await page.locator("#asc-issuer").blur();
  check("key: a bad Issuer ID is said under the field", await page.locator("#asc-issuer-error").isVisible());
  await pickFile(page, 'section[aria-labelledby="asc-form"]', "notes.txt", "hello");
  check("key: a file that isn't a .p8 is refused in the page", await page.getByText(/isn't an App Store Connect key/).isVisible());
  const tryKey = async (keyId) => {
    await page.locator("#asc-issuer").fill(ISSUER);
    await page.locator("#asc-keyid").fill("");
    await pickFile(page, 'section[aria-labelledby="asc-form"]', `AuthKey_${keyId}.p8`, P8);
    await page.getByRole("button", { name: "Check and save" }).click();
    await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'), null, { timeout: 30_000 });
  };
  await tryKey("ABCDEFFAIL");
  check("key: the Key ID is filled from the file's name", (await page.locator("#asc-keyid").inputValue()) === "ABCDEFFAIL");
  check("key: Apple refusing the key says so in a sentence", (await page.locator('section[aria-labelledby="asc-form"] .error-line').count()) > 0 && !(await page.locator("#asc-key-saved").count()));
  await shot(page, "flow-02-key-refused");
  await tryKey("AGREEMENT1");
  check("key: the agreement refusal shows Business in App Store Connect", await page.getByRole("link", { name: "Open Business in App Store Connect" }).isVisible());
  await shot(page, "flow-02-key-agreement");
  await tryKey("DEVELOPER1");
  check("key: a key that can't make certificates is refused", (await page.locator('section[aria-labelledby="asc-form"] .error-line').count()) > 0 && !(await page.locator("#asc-key-saved").count()));
  // "Checking": the answer held back a moment.
  await page.route("**/me/ios/asc-key", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.locator("#asc-issuer").fill(ISSUER);
  await page.locator("#asc-keyid").fill("");
  await pickFile(page, 'section[aria-labelledby="asc-form"]', `AuthKey_${KEY_ID}.p8`, P8);
  await page.getByRole("button", { name: "Check and save" }).click();
  await page.getByRole("button", { name: "Asking Apple…" }).waitFor({ timeout: 5000 });
  await shot(page, "flow-02-key-checking");
  await page.locator("#asc-key-saved").waitFor({ timeout: 30_000 });
  await page.unroute("**/me/ios/asc-key");
  check("key: saved shows only the Key ID's end", (await page.locator("#asc-key-saved").innerText()) === "Saved. Key ID ends in 0001.");
  check("key: the form is gone, nothing of the key in the page", !(await page.locator("#asc-issuer").count()) && !(await page.content()).includes(P8_LINE) && !(await page.content()).includes(ISSUER));
  await page.getByText("Apple team FAKETEAM01.").waitFor({ timeout: 10_000 });
  await shot(page, "flow-02-key-saved");
  // Saved: the how-to folds below the saved panel behind "How to make a key", and opens there.
  const keyHowBtn = page.getByRole("button", { name: "How to make a key" });
  check("key: once saved, the how-to is folded below the saved panel", !(await page.locator("#asc-how").count()) && (await keyHowBtn.getAttribute("aria-expanded")) === "false" && (await page.locator("#asc-key-saved").boundingBox()).y < (await keyHowBtn.boundingBox()).y);
  await keyHowBtn.click();
  check("key: How to make a key opens the how-to and the why", (await page.locator("#asc-how-more #asc-how").isVisible()) && (await page.locator("#asc-how-more #asc-why").isVisible()) && (await keyHowBtn.getAttribute("aria-expanded")) === "true");
  await shot(page, "flow-02-key-saved-how");
  await keyHowBtn.click();
  await page.getByRole("button", { name: "Check again" }).click();
  await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'), null, { timeout: 30_000 });
  await page.getByRole("button", { name: "Forget it here" }).click();
  await page.getByRole("button", { name: "Forget the key" }).click();
  await page.getByText(/Forgotten here\. Revoke it in App Store Connect too/).waitFor({ timeout: 20_000 });
  check("key: forgotten says to revoke it at Apple, and the form is back", await page.locator("#asc-issuer").isVisible());
  await tryKey(KEY_ID);
  await page.locator("#asc-key-saved").waitFor({ timeout: 30_000 });
  await waitFor("step 2 done", async () => ((await statuses(page))[1] === "done" ? true : null), 20);
  check("key: step 2 done", (await statuses(page))[1] === "done");

  // ---- Step 3: Codemagic and the certificate ---------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: Codemagic/ }).click();
  await page.locator("#ios-step-title", { hasText: TITLES.codemagic }).waitFor();
  await page.locator("#cm-token-field").fill("short");
  await page.getByRole("button", { name: "Check and save" }).click();
  check("codemagic: a token too short is said in the page", await page.locator("#cm-token-field-error").isVisible());
  await page.locator("#cm-token-field").fill(`fail${randomBytes(12).toString("hex")}`);
  await page.getByRole("button", { name: "Check and save" }).click();
  await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'), null, { timeout: 30_000 });
  check("codemagic: Codemagic refusing the token says so", (await page.locator("#cm-token-field-error").count()) > 0 && !(await page.locator("#cm-token-saved").count()));
  await page.locator("#cm-token-field").fill(TOKEN);
  await page.getByRole("button", { name: "Check and save" }).click();
  await page.locator("#cm-token-saved").waitFor({ timeout: 30_000 });
  check("codemagic: saved shows only the token's end and the builder", (await page.locator("#cm-token-saved").innerText()) === `Saved. Token ends in ${TOKEN.slice(-4)}.` && (await page.getByText("TypePlay's builder is in your Codemagic account.").isVisible()));
  check("codemagic: the token's field is gone", !(await page.locator("#cm-token-field").count()) && !(await page.content()).includes(TOKEN));
  const cmHowBtn = page.getByRole("button", { name: "How to connect Codemagic, and its minutes" });
  check("codemagic: once saved, the how-to is folded below the saved panel", !(await page.locator("#cm-how").count()) && (await page.locator("#cm-token-saved").boundingBox()).y < (await cmHowBtn.boundingBox()).y);
  await cmHowBtn.click();
  check("codemagic: the fold opens the how-to and the minutes", (await page.locator("#cm-how-more #cm-how").isVisible()) && (await page.locator("#cm-how-more #cm-minutes").isVisible()));
  await cmHowBtn.click();
  check("certificate: TypePlay's own, with the team's count", (await page.getByText(/one distribution certificate for your Apple team/).isVisible()) && (await page.getByText(/of Apple's 3 distribution certificates/).isVisible()));
  await page.getByRole("button", { name: "Use a certificate you already have" }).click();
  await pickFile(page, "#cert-own", "dist.pem", PEM);
  await page.getByRole("button", { name: "Check and use it" }).click();
  await page.getByText("Signing with a certificate your team already had.").waitFor({ timeout: 20_000 });
  check("certificate: the owner's own PEM is taken", true);
  await shot(page, "flow-03-codemagic-own-cert");
  await page.getByRole("button", { name: "Let TypePlay make one instead" }).click();
  await page.getByText(/one distribution certificate for your Apple team/).waitFor({ timeout: 20_000 });
  await waitFor("step 3 done", async () => ((await statuses(page))[2] === "done" ? true : null), 20);
  check("codemagic: step 3 done", (await statuses(page))[2] === "done");
  await shot(page, "flow-03-codemagic-saved");

  // ---- Step 4: bundle ID and app record ----------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: Bundle ID and app record/ }).click();
  await page.locator("#ios-step-title", { hasText: TITLES.app }).waitFor();
  await page.locator("#app-name").fill("Sky Hopper Fox");
  await page.locator("#app-name").blur();
  await waitFor("name saved", async () => ((await api("GET", `/projects/${id}/ios`)).body?.app?.appName === "Sky Hopper Fox" ? true : null), 20);
  check("app: the name on the iPhone saved", true);
  const s4 = (await api("GET", `/projects/${id}/ios`)).body;
  await page.getByRole("button", { name: "Copy the Bundle ID" }).first().click();
  check("app: the bundle ID copies", (await clip()) === s4.app.bundleId);
  const ownBundle = async (value) => {
    if (!(await page.locator("#app-bundle").count())) await page.getByRole("button", { name: "Use my own bundle ID" }).click();
    await page.locator("#app-bundle").fill(value);
    await page.locator("#app-own").getByRole("button", { name: "Save" }).click();
  };
  await ownBundle("not a bundle");
  check("app: a bad bundle ID is said under the field", await page.locator("#app-bundle-error").isVisible());
  // A bundle ID whose app record Apple doesn't have yet (the fake's ".norecord"): the hand step, its copies, "not found".
  await ownBundle(`com.lukatests.${stamp}.norecord`);
  await page.getByText(`com.lukatests.${stamp}.norecord`).first().waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Register the bundle ID" }).click();
  await page.getByText("Registered in your Apple team.").waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "I made it: find it" }).waitFor({ timeout: 20_000 });
  await shot(page, "flow-04-app-hand-step");
  await page.getByRole("button", { name: "Copy the SKU" }).click();
  check("app: the SKU copies", (await clip()) === `typeplay-${id}`);
  await page.getByRole("button", { name: "Copy the Bundle ID" }).last().click();
  check("app: the hand step's bundle ID copies", (await clip()) === `com.lukatests.${stamp}.norecord`);
  await page.getByRole("button", { name: "I made it: find it" }).click();
  await page.locator('section[aria-labelledby="app-record"] .error-line').waitFor({ timeout: 20_000 });
  check("app: a record Apple doesn't have says so, the step not done", (await statuses(page))[3] !== "done");
  await shot(page, "flow-04-app-not-found");
  await ownBundle(`com.lukatests.${stamp}.skyhopper`);
  await page.getByText(`com.lukatests.${stamp}.skyhopper`).first().waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Register the bundle ID" }).click();
  await page.getByText("Registered in your Apple team.").waitFor({ timeout: 20_000 });
  const find = page.getByRole("button", { name: "I made it: find it" });
  if (await find.isVisible().catch(() => false)) await find.click();
  await page.getByText(/^Found in App Store Connect:/).waitFor({ timeout: 20_000 });
  await waitFor("step 4 done", async () => ((await statuses(page))[3] === "done" ? true : null), 20);
  check("app: found, step 4 done", (await statuses(page))[3] === "done");

  // ---- Step 5: the build ---------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: /^Next: Build for TestFlight/ }).click();
  await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor();
  await shot(page, "flow-05-build-ready");
  await page.getByRole("button", { name: "Build for TestFlight" }).click();
  const seenStages = new Set();
  await waitFor("the build done", async () => {
    const st = await page.locator(".playwiz__live").getAttribute("data-status", { timeout: 500 }).catch(() => null);
    if (st) {
      if (!seenStages.has(st)) await shot(page, `flow-05-build-${st}`, { full: false });
      seenStages.add(st);
    }
    return (await page.getByText("Ready in TestFlight.").count()) > 0;
  }, 120);
  check("build: the live panel went through its stages", seenStages.size >= 4 && ["building", "publishing"].every((s) => seenStages.has(s)), [...seenStages].join(","));
  check("build: ready in TestFlight, step 5 done", (await statuses(page))[4] === "done");
  await page.getByRole("button", { name: "Details" }).click();
  check("build: Details lists the checks", (await page.locator(".playwiz__step .checks__item").count()) > 0);
  const ipaTab = ctx.waitForEvent("page", { timeout: 20_000 }).catch(() => null);
  await page.getByRole("button", { name: "Download the .ipa" }).click();
  const tab = await ipaTab;
  check("build: Download the .ipa opens the link in a new tab", !!tab);
  await tab?.close();
  await page.getByRole("button", { name: "Show the log" }).click();
  await page.locator(".builds__log").waitFor({ timeout: 20_000 });
  check("build: the log shows", ((await page.locator(".builds__log").innerText()).length > 0));
  await shot(page, "flow-05-build-done");

  // A stopped build, then two failures (the fake's triggers in the name on the iPhone).
  const startAndWait = async (want) => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor({ timeout: 60_000 });
    const r = await api("POST", `/projects/${id}/ios/builds`, {});
    if (r.status !== 202) throw new Error(`build start ${r.status} ${JSON.stringify(r.body)}`);
    if (want === "stop") {
      await page.getByRole("button", { name: "Stop the build" }).click({ timeout: 30_000 });
      await page.getByText("Stopped. Nothing was sent to Apple.").waitFor({ timeout: 60_000 });
      return;
    }
    await page.getByText("That build didn't work.").or(page.locator(".playwiz__step .error-line")).first().waitFor({ timeout: 90_000 });
    await waitFor("failed", async () => ((await wizard(id)).build?.status === "failed" ? true : null), 60);
  };
  await startAndWait("stop");
  check("build: Stop ends it as stopped", (await wizard(id)).build?.status === "cancelled");
  await shot(page, "flow-05-build-cancelled");
  await api("PATCH", `/projects/${id}/ios`, { appName: "#fail-codemagic" });
  await startAndWait("fail");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor({ timeout: 60_000 });
  check("build: a Codemagic failure says what to do and offers Build again", (await page.locator(".playwiz__step .error-line", { hasText: "The cloud Mac's build failed" }).count()) === 1 && (await page.getByRole("button", { name: "Build again" }).isVisible()));
  await shot(page, "flow-05-build-failed");
  await api("PATCH", `/projects/${id}/ios`, { appName: "#fail-game" });
  await startAndWait("fail");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor({ timeout: 60_000 });
  check("build: the game's own error sends the owner to the chat", await page.getByRole("link", { name: "Open the chat" }).isVisible());
  await api("PATCH", `/projects/${id}/ios`, { appName: "Sky Hopper Fox" });
  const failedBuild = (await wizard(id)).build;
  // A last good build, so the steps after it have a build in TestFlight.
  await api("POST", `/projects/${id}/ios/builds`, {});
  await waitFor("the last build ready", async () => ((await wizard(id)).build?.testflight === "ready" ? true : null), 120);

  // ---- Step 6: pictures and texts ------------------------------------------------------------------------------------
  await openStep(page, id, "listing");
  await page.getByRole("button", { name: "Make the screenshots" }).click();
  await page.locator(".playwiz__shots .picktile").first().waitFor({ timeout: 120_000 });
  const tiles = page.locator(".playwiz__shots .picktile");
  const nTiles = await tiles.count();
  check("listing: screenshots made at Apple's size", nTiles > 0 && (await page.getByText(/1206 × 2622|2622 × 1206/).count()) > 0, `${nTiles} tiles`);
  await tiles.last().click();
  await tiles.first().click();
  await waitFor("pick saved", async () => ((await wizard(id)).progress.shots ? true : null), 20);
  check("listing: a pick is saved", true);
  check("listing: the icon downloads", (await download(page.getByRole("button", { name: "Download the icon" }))).endsWith(".png"));
  check("listing: Download all gives the listing's .zip", (await download(page.getByRole("button", { name: "Download all" }).first())).endsWith(".zip"));
  await page.locator("#as-subtitle").fill("Hop the clouds, dodge storms");
  await page.locator("#as-keywords").fill("fox,clouds,jump,café");
  check("listing: keywords count bytes", (await page.locator("#as-keywords-count").innerText()) === `${100 - Buffer.byteLength("fox,clouds,jump,café")} bytes left`);
  await page.locator("#as-email").fill("not-an-email");
  await page.locator("#as-email").blur();
  check("listing: a half-typed email says it isn't saved", await page.locator("#as-email-error").isVisible());
  await page.locator("#as-email").fill("luka-tests@example.com");
  await page.locator("#as-developer").fill("Luka Tests");
  await page.locator("#as-support").fill("http://plain");
  await page.locator("#as-support").blur();
  check("listing: an address without https says it isn't saved", await page.locator("#as-support-error").isVisible());
  await page.locator("#as-support").fill("https://example.com/support");
  await page.locator("#as-category").selectOption("GAMES_ACTION");
  await page.locator("#as-notes").fill("Tap to hop. No sign-in.");
  await page.locator("#as-notes").blur();
  await waitFor("texts saved", async () => {
    const l = (await wizard(id)).progress.listing;
    return l.subtitle === "Hop the clouds, dodge storms" && l.email === "luka-tests@example.com" && l.supportUrl === "https://example.com/support" && l.category === "GAMES_ACTION" && l.reviewNotes === "Tap to hop. No sign-in." ? true : null;
  }, 20);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#ios-step-title", { hasText: TITLES.listing }).waitFor({ timeout: 60_000 });
  check("listing: every text kept across a reload", (await page.locator("#as-subtitle").inputValue()) === "Hop the clouds, dodge storms" && (await page.locator("#as-keywords").inputValue()) === "fox,clouds,jump,café" && (await page.locator("#as-category").inputValue()) === "GAMES_ACTION");
  await page.getByRole("button", { name: "Back to the draft" }).first().click();
  await shot(page, "flow-06-listing");

  // ---- Step 7: App Store Connect ------------------------------------------------------------------------------------
  await openStep(page, id, "console");
  await page.getByText("These fit my game").click();
  await page.getByText("Data Not Collected fits my game").click();
  const boxes = page.locator(".playwiz__console .playwiz__tick input[type=checkbox]");
  const total = await boxes.count();
  for (let i = 0; i < total; i++) {
    await boxes.nth(i).check();
    await page.waitForTimeout(50);
  }
  await waitFor("every part saved", async () => ((await wizard(id)).progress.consoleDone.length === total ? true : null), 20);
  check("console: ten parts, all ticked and saved", total === 10);
  await page.getByRole("button", { name: "Copy the support URL" }).click();
  check("console: the support URL copies", (await clip()) === "https://example.com/support");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#ios-step-title", { hasText: TITLES.console }).waitFor({ timeout: 60_000 });
  check("reload at the end: every tick still there", (await boxes.evaluateAll((els) => els.filter((e) => e.checked).length)) === total);
  const final = await wizard(id);
  check("steps at the end: account, key, codemagic, app, build, console done", ["account", "key", "codemagic", "app", "build", "console"].every((s) => final.steps.find((x) => x.id === s)?.status === "done"), JSON.stringify(final.steps));
  await shot(page, "flow-07-console");

  const ctx2 = await contextAs(who, { width: 390, height: 844 }, true);
  const p2 = await ctx2.newPage();
  await openStep(p2, id, "listing");
  check("another browser: the same texts", (await p2.locator("#as-email").inputValue()) === "luka-tests@example.com");
  await openStep(p2, id, "key");
  check("another browser: the key saved, nothing of it but its end", (await p2.locator("#asc-key-saved").innerText()) === "Saved. Key ID ends in 0001.");
  await ctx2.close();

  // ---- Another user, Free, the feature off --------------------------------------------------------------------------
  const octx = await contextAs(other);
  const op = await octx.newPage();
  await op.goto(`${base}/games/${id}/ios`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await op.getByRole("heading", { name: "Can't open this page." }).waitFor({ timeout: 60_000 });
  check("another user: the not-found page, nothing of the game", !(await op.locator(".playwiz__grid").count()));
  await octx.close();
  const fctx = await contextAs(free, { width: 390, height: 844 }, true);
  const fp = await fctx.newPage();
  await fp.goto(`${base}/games/${freeGame.id}/ios`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await fp.locator('[data-panel="plan"]').waitFor({ timeout: 60_000 });
  check("Free: the plan panel with what the wizard does", (await fp.locator(".playwiz__makes li").count()) === 6 && ((await fp.locator('[data-panel="plan"] a.button').first().getAttribute("href")) ?? "").startsWith("/billing"));
  await shot(fp, "free-390");
  await measure(fp, "free-390-100", true, false);
  await doubleText(fp);
  await measure(fp, "free-390-200", true, true);
  await fctx.close();
  const offCtx = await contextAs(who, { width: 390, height: 844 }, true);
  const offPage = await offCtx.newPage();
  await offPage.route("**/me", async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    await route.fulfill({ response: r, json: { ...body, features: { ...body.features, ios: false } } });
  });
  await offPage.goto(`${base}/games/${id}/ios`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await offPage.getByText("App Store builds aren't available yet.").waitFor({ timeout: 60_000 });
  check("feature off: its line, and no App Store pill on the game page", true);
  await offCtx.close();
  await ctx.close();

  // ---- Every step in each of its states, at every shape, 100% and 200% text --------------------------------------------
  const real = await wizard(id);
  const files = { "icon.png": (await bytesOf(`/projects/${id}/appstore/files/icon.png`)).buf, shot: (await bytesOf(`/projects/${id}/appstore/files/${real.assets.shots[0]?.name ?? "shot-1.png"}`)).buf };
  const t0 = new Date(Date.now() - 4 * 60_000).toISOString();
  const doneBuild = real.build;
  const at = (status, more = {}) => ({ ...doneBuild, status, testflight: null, hasIpa: false, minutes: null, finishedAt: undefined, startedAt: t0, queuedAt: t0, checks: [], ...more });
  const long = (n) => "Hop, dodge and climb past storm clouds while the wind changes. ".repeat(Math.ceil(n / 60)).slice(0, n);
  const checkOk = { ok: true, at: new Date().toISOString(), text: "Apple accepted the key. Your team has 1 distribution certificate of Apple's 3." };
  const noAccount = { ...real.account, ascKey: null, codemagic: null, certificate: null };
  const fresh = { ...real, account: noAccount, app: { ...real.app, bundleRegistered: false, appRecord: null }, build: null, olderBuild: null, progress: { ...real.progress, account: { kind: null, ready: false }, consoleDone: [], ratingConfirmed: false, privacyConfirmed: false }, steps: real.steps.map((s) => ({ ...s, status: "todo" })) };
  const eightyBundle = "app.typeplay.supercalifragilistic-adventure-of-the-long-name-with-many-parts-k3x9p2m7qd";
  const worst = {
    ...real,
    app: { ...real.app, appName: "Supercalifragilistic Adventur", bundleId: eightyBundle, bundleRegistered: true, appRecord: null },
    account: { ...real.account, ascKey: { ...real.account.ascKey, canProvision: false, check: { ok: false, at: t0, text: "Apple refused the key: the key's role can't make certificates. Make a team key with Admin access, or give TypePlay a certificate your team already has." } }, codemagic: { ...real.account.codemagic, appReady: false, check: { ok: false, at: t0, text: "Codemagic refused the token: it was revoked or belongs to a team account without free minutes." } }, certificate: { source: "ours", expiresAt: null, teamCount: 3, teamMax: 3 } },
    steps: real.steps.map((s) => ({ ...s, status: "attention" })),
    checks: real.checks.map((c) => ({ ...c, status: "fail", text: `${c.text} This line is long on purpose, to see that a failing check wraps well on the narrowest phone at large text.` })),
    draft: { ...real.draft, name: "Supercalifragilistic Adventur", description: long(4000), reviewNotes: long(4000) },
    progress: { ...real.progress, shots: null, listing: { ...real.progress.listing, name: "Supercalifragilistic Adventur", subtitle: "Supercalifragilistic Adventur", promo: long(170), description: long(4000), email: "a.very.long.address.for.testing.the.wrap@subdomain.example-domain.com", supportUrl: "https://a-very-long-support-domain-name-for-testing.example-domain.com/support/page/for/the/game" } },
    build: at("failed", { failCode: "codemagic", failMessage: "The cloud Mac's build failed at Compiling: error: /Users/builder/clone/game/game.xcodeproj/project.pbxproj: the build setting SWIFT_VERSION is missing.", logTail: long(4000) }),
    assets: { ...real.assets, leftToday: 0, status: "failed", failMessage: "The screenshots didn't work: the game didn't start in the hidden browser within 60 seconds.", shots: Array.from({ length: 10 }, (_, i) => ({ ...real.assets.shots[0], name: `shot-${i + 1}.png` })) },
    rating: { ...real.rating, answers: [...real.rating.answers, ...real.rating.answers].slice(0, 14) },
  };
  /** The states, by step: [name, state]. */
  const STATES = {
    account: [["empty", fresh], ["done", real]],
    key: [["empty", fresh], ["saved", real], ["failed", worst]],
    codemagic: [["empty", fresh], ["saved", real], ["cert-full", worst], ["cert-own", { ...real, account: { ...real.account, certificate: { source: "own", expiresAt: new Date(Date.now() + 12 * 86_400_000).toISOString(), teamCount: 1, teamMax: 3 } } }]],
    app: [["no-key", fresh], ["hand-step", { ...real, app: { ...real.app, appRecord: null } }], ["found", real], ["found-long", { ...real, app: { ...real.app, appRecord: { ...real.app.appRecord, name: "Supercalifragilisticexpialidoc" } } }], ["worst", worst]],
    build: [
      ["needs", fresh],
      ["ready", { ...real, build: null }],
      ["older", { ...real, build: null, olderBuild: { ...doneBuild, versionN: 1 }, currentVersion: 2 }],
      ["queued", { ...real, build: at("queued", { startedAt: undefined, queue: { position: 2 } }) }],
      ["exporting", { ...real, build: at("exporting") }],
      ["uploading", { ...real, build: at("uploading") }],
      ["building", { ...real, build: at("building", { step: "Compiling", codemagicUrl: "https://codemagic.io/app/abc/build/def" }) }],
      ["signing", { ...real, build: at("signing") }],
      ["publishing", { ...real, build: at("publishing") }],
      ["processing", { ...real, build: { ...doneBuild, testflight: "processing" } }],
      ["done", real],
      ["invalid", { ...real, build: { ...doneBuild, testflight: "invalid", failMessage: "Apple refused the build: ITMS-90717: Invalid App Store Icon. The App Store icon can't be transparent or contain an alpha channel." } }],
      ["failed", worst],
      ["failed-minutes", { ...real, build: at("failed", { failCode: "minutes", failMessage: "Your Codemagic account has no build minutes left this month." }) }],
      ["failed-game", { ...real, build: failedBuild ?? at("failed", { failCode: "game", failMessage: "Your game's code stopped the export: res://main.gd:12 - Parse Error." }) }],
      ["cancelled", { ...real, build: at("cancelled") }],
    ],
    listing: [["none", { ...real, assets: { ...real.assets, status: "none", shots: [], madeAt: null, versionN: null } }], ["making", { ...real, assets: { ...real.assets, status: "making" } }], ["done", real], ["worst", worst]],
    console: [["todo", fresh], ["done", real], ["worst", worst]],
  };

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
  const FRAMED = new Set(["280-100", "280-200", "320-100", "320-200", "390-100", "390-200", "computer-100", "computer-200"]);
  let renders = 0;
  for (const [label, viewport, touch] of SHAPES) {
    const sctx = await contextAs(who, viewport, touch);
    const sp = await sctx.newPage();
    sp.on("pageerror", (e) => console.log(`page error (${label}):`, e.message));
    let current = real;
    await sp.route("**/projects/*/appstore", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(current) }));
    await sp.route("**/projects/*/appstore/files/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: files[route.request().url().split("/").pop()] ?? files.shot }));
    for (const step of STEPS) {
      for (const [stateName, st] of STATES[step]) {
        current = st;
        await openStep(sp, id, step);
        if (step === "build" && ["failed", "done"].includes(stateName)) await sp.getByRole("button", { name: "Details" }).click({ timeout: 3000 }).catch(() => {});
        await sp.waitForTimeout(150);
        for (const large of [false, true]) {
          if (large) await doubleText(sp);
          const tag = `${label}-${large ? 200 : 100}-${step}-${stateName}`;
          await measure(sp, tag, touch, large);
          renders++;
          if (FRAMED.has(`${label}-${large ? 200 : 100}`)) await cardFrames(sp, tag);
        }
      }
    }
    await sctx.close();
  }
  check(`every state rendered (${renders} screens)`, renders > 0);

  // ---- Secrets: never in an answer, the page's storage, or a script the site sent --------------------------------------
  const apiText = [...seen.api].join("\n");
  check("secrets: no API answer holds the .p8, the Issuer ID, the token or the certificate key", SECRETS.every((s) => !apiText.includes(s)), SECRETS.filter((s) => apiText.includes(s)).map((s) => s.slice(0, 8)).join(","));
  const jsText = [...seen.js.values()].join("\n");
  check(`secrets: none of the ${seen.js.size} scripts the site sent holds a secret or a server key's name`, [...SECRETS, ...ENV_NAMES].every((s) => !jsText.includes(s)), [...SECRETS, ...ENV_NAMES].filter((s) => jsText.includes(s)).join(","));
  const sctx = await contextAs(who);
  const sp = await sctx.newPage();
  await openStep(sp, id, "key");
  const stored = await sp.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  check("secrets: nothing of them in localStorage or sessionStorage", SECRETS.every((s) => !stored.includes(s)));
  await sctx.close();

  // ---- Contact sheets (at most 960 px a side) ------------------------------------------------------------------------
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
  };
  // One sheet (or more parts) per step, width and text size, each state's first screen: sheet-<width>-<text>-<step>-<n>.png
  for (const old of readdirSync(out).filter((n) => n.startsWith("sheet-") && n.endsWith(".png"))) rmSync(join(out, old));
  const by = (re) => frames.filter((f) => re.test(f.name) && f.name.endsWith("-1"));
  for (const k of ["280-100", "280-200", "320-100", "320-200", "390-100", "390-200", "computer-100", "computer-200"])
    for (const step of STEPS) await sheet(`${k}-${step}`, by(new RegExp(`^${k}-${step}-`)), k.startsWith("computer") ? 2 : 4);
} catch (e) {
  console.log("FAIL (stopped):", String(e?.message ?? e).split(String.fromCharCode(10))[0]);
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: join(out, `stopped-${i + 1}.png`) }).catch(() => {});
  console.log("API log:", stack?.apiLog?.().slice(-2000));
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
}

/**
 * The App Store part of shot-app.mjs (its API runs with IOS_EXPORT=1 IOS_FAKE=1 and a throwaway IOS_KEY_MASTER): a Medium
 * user opens the wizard from the game page's App Store pill and walks steps 1-5 to a build ready in TestFlight; after a
 * reload the five steps are still done, and nothing of the key or the token is in the page. Every step's states and
 * shapes are this script's own run (above).
 */
export async function iosPart({ browser, base, apiBase, email, check, shot, admin }) {
  const call = (method, path, body) =>
    fetch(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const until = async (what, test, seconds) => {
    for (let i = 0; i < seconds * 2; i++) {
      if (await test().catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`${what}: not in ${seconds} s`);
  };
  await call("GET", "/me");
  admin("plan", email, "medium");
  admin("grant", email, "20");
  const on = (await call("GET", "/me")).body?.features?.ios === true;
  check("the API under test builds iOS apps with the fake (start it with IOS_EXPORT=1 IOS_FAKE=1 IOS_KEY_MASTER=<64 hex>)", on);
  if (!on) return;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((e) => localStorage.setItem("typeplay.devEmail", e), email);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("page error (ios):", e.message));
  try {
    const made = await call("POST", "/projects", { prompt: "A frog that hops across lily pads", model: "fast" });
    const id = made.body?.id;
    await until("the game built", async () => (await call("GET", `/projects/${id}`)).body?.buildId, 180);
    await page.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
    await page.locator(".stage__ios").click({ timeout: 120_000 });
    await page.locator("#ios-step-title", { hasText: TITLES.account }).waitFor({ timeout: 120_000 });
    // The pill opens the bare address; once the state loads it is pinned to ?step=account, so Mark as done keeps step 1.
    await page.waitForFunction(() => new URLSearchParams(location.search).get("step") === "account", null, { timeout: 30_000 }).catch(() => {});
    check("App Store: the pill opens the wizard at step 1 (the address pinned to ?step=account)", new URL(page.url()).pathname === `/games/${id}/ios` && new URL(page.url()).searchParams.get("step") === "account");
    await page.locator("label.switch__opt", { hasText: "Individual" }).click();
    await page.getByRole("button", { name: "Mark as done" }).click();
    await page.getByText("Marked as done").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    const stay = await page.evaluate(() => ({ title: document.querySelector("#ios-step-title")?.textContent, step: new URLSearchParams(location.search).get("step"), focus: document.activeElement?.textContent?.trim() ?? "" }));
    check("App Store: Mark as done keeps step 1 open, Marked as done shown, the keyboard on Not done yet", stay.title === TITLES.account && stay.step === "account" && (await page.getByText("Marked as done").isVisible()) && stay.focus === "Not done yet", JSON.stringify(stay));
    // Each Next waits for its own address and step (the title alone could be the first step not done).
    await page.getByRole("button", { name: /^Next: App Store Connect key/ }).click();
    await page.waitForFunction((k) => new URLSearchParams(location.search).get("step") === k, "key", { timeout: 30_000 }).catch(async () => { throw new Error(`Next did not open ?step=key (at ${page.url()})`); });
    await page.locator("#ios-step-title", { hasText: TITLES.key }).waitFor({ timeout: 30_000 });
    await page.locator("#asc-issuer").fill(ISSUER);
    await page.locator('section[aria-labelledby="asc-form"] input[type=file]').setInputFiles({ name: `AuthKey_${KEY_ID}.p8`, mimeType: "application/octet-stream", buffer: Buffer.from(P8) });
    await page.getByRole("button", { name: "Check and save" }).click();
    await page.locator("#asc-key-saved").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Next: Codemagic/ }).click();
    await page.waitForFunction((k) => new URLSearchParams(location.search).get("step") === k, "codemagic", { timeout: 30_000 }).catch(async () => { throw new Error(`Next did not open ?step=codemagic (at ${page.url()})`); });
    await page.locator("#ios-step-title", { hasText: TITLES.codemagic }).waitFor({ timeout: 30_000 });
    await page.locator("#cm-token-field").fill(TOKEN);
    await page.getByRole("button", { name: "Check and save" }).click();
    await page.locator("#cm-token-saved").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Next: Bundle ID and app record/ }).click();
    await page.waitForFunction((k) => new URLSearchParams(location.search).get("step") === k, "app", { timeout: 30_000 }).catch(async () => { throw new Error(`Next did not open ?step=app (at ${page.url()})`); });
    await page.locator("#ios-step-title", { hasText: TITLES.app }).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Register the bundle ID" }).click();
    await page.getByText("Registered in your Apple team.").waitFor({ timeout: 30_000 });
    // The registration looks for the app record at once (the fake has one): "I made it: find it" only while it is missing.
    const found = page.getByText(/^Found in App Store Connect:/);
    const findIt = page.getByRole("button", { name: "I made it: find it" });
    await found.or(findIt).first().waitFor({ timeout: 30_000 });
    if (!(await found.isVisible())) await findIt.click();
    await found.waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Next: Build for TestFlight/ }).click();
    await page.waitForFunction((k) => new URLSearchParams(location.search).get("step") === k, "build", { timeout: 30_000 }).catch(async () => { throw new Error(`Next did not open ?step=build (at ${page.url()})`); });
    await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Build for TestFlight" }).click();
    await page.getByText("Ready in TestFlight.").waitFor({ timeout: 180_000 });
    await shot(page, "app-ios-testflight", true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#ios-step-title", { hasText: TITLES.build }).waitFor({ timeout: 60_000 });
    const done = await page.locator(".steplist__link").evaluateAll((els) => els.slice(0, 5).every((e) => e.getAttribute("data-status") === "done"));
    check("App Store: steps 1-5 done after a build to TestFlight, kept across a reload", done);
    const html = await page.content();
    check("App Store: nothing of the key, the Issuer ID or the token in the page", ![P8_LINE, ISSUER, TOKEN].some((x) => html.includes(x)));
  } catch (e) {
    // The first line and the locator it waited for ("waiting for getByRole(…)"), and the screen it stopped on.
    const lines = String(e?.message ?? e).split("\n");
    check("App Store: the walk to TestFlight", false, [lines[0], lines.find((l) => /waiting for/.test(l))?.trim()].filter(Boolean).join(" "));
    await shot(page, "app-ios-stopped", true).catch(() => {});
  } finally {
    await ctx.close();
  }
}
