// The Tune panel (2026-11-22), end to end with screenshots, on a stack of its own (dev-env.mjs useOwnStack + startStack:
// a database of the run's own, ports picked free, the fake agent), so the local site and other runs are never touched.
// Build the API first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-tune.mjs [outDir]
// Shots and contact sheets in .impeccable/review/tune/. Checks, on a 1366x768 computer: the panel lists the game's
// numbers (the fake agent's TUNE game: Gravity, Jump power, Lives); letting go of a slider restarts the frame with `tune`
// in its address (the build the same); a typed number is clamped and its range said; Keep makes a version labelled
// "Tuned: …", the frame plays the new build with no `tune`, the credits shown are the same and no chat message is added;
// after a reload the kept numbers show; Reset per number, Reset all, Undo changes; closing keeps the numbers playing and
// marks the Tune pill; a game with no numbers says so and its one tap puts a sentence in the chat box; a build going
// turns the sliders off with one line why; a refused keep says why. Then every shape (280-430 upright, a phone sideways,
// a tablet, 200% text at 320) with the real game and with the worst case (12 numbers, 24-letter and non-Latin labels,
// units, 0.05 steps, 0..100000; answered in the browser): the game and the panel both in view, nothing wider than the
// screen, no word broken inside. Fix round 1: numbers tried come back after a reload (kept in this browser per player,
// game and version; Undo leaves none); on a touch screen Play's full screen has Tune under Close, one tap to the panel; the
// game keeps 200+ px of height with the panel open at 280, 320 (also at 200%) and sideways; held sideways, the game
// shows with its Play free to tap. Afterwards the test account closes.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brokenWords, doubleText, startStack, useOwnStack, wideParts } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const serverDir = join(root, "apps/server");
const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : join(root, ".impeccable/review/tune");
mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const admin = (...args) =>
  spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });
const shots = [];
const shot = async (page, name) => {
  await page.waitForTimeout(350);
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
  const path = join(out, `${name}.png`);
  await page.screenshot({ path });
  shots.push({ name, path, size: page.viewportSize() });
  console.log("wrote", name);
};

const [SITE_PORT, API_PORT, GAMES_PORT] = await useOwnStack("tune", 3);
const stamp = Date.now().toString(36);
const who = `tune-${stamp}@dev.test`;
let stack = null;
let apiBase = "";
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
const api = (method, path, body) =>
  fetchAgain(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${who}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({
    status: r.status,
    body: await r.json().catch(() => null),
  }));
async function waitFor(what, test, seconds = 120) {
  for (let i = 0; i < seconds * 2; i++) {
    const v = await test().catch(() => null);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what}: not in ${seconds} s`);
}
async function built(prompt) {
  const made = await api("POST", "/projects", { prompt, model: "fast" });
  if (made.status !== 201) throw new Error(`POST /projects: ${made.status} ${JSON.stringify(made.body)}`);
  return waitFor(`"${prompt}" built`, async () => {
    const p = (await api("GET", `/projects/${made.body.id}`)).body;
    return p?.status === "idle" && p.buildId ? p : null;
  });
}

/** The worst case the panel must hold (break-ui): 12 numbers, the longest and non-Latin labels, units, 0.05 steps, huge
 * ranges, one kept away from the AI's number. */
const WORST = [
  { name: "rock_speed", label: "Speed of falling rockets", unit: "px/s", min: 0, max: 100000, step: 50, default: 42000, value: 42000 },
  { name: "gravity", label: "Gravity", unit: "", min: 1200, max: 4000, step: 100, default: 2600, value: 1800 },
  { name: "jump", label: "Jump power", unit: "×", min: 0.5, max: 2, step: 0.05, default: 1, value: 1.25 },
  { name: "lives", label: "Lives", unit: "lives", min: 1, max: 9, step: 1, default: 3, value: 3 },
  { name: "spawn", label: "Seconds between enemies", unit: "s", min: 0.05, max: 10, step: 0.05, default: 1.5, value: 1.5 },
  { name: "speed_ja", label: "プレイヤーの速さ", unit: "", min: 0, max: 500, step: 5, default: 200, value: 200 },
  { name: "speed_ka", label: "მოთამაშის სიჩქარე", unit: "%", min: 0, max: 200, step: 1, default: 100, value: 100 },
  { name: "coins", label: "Coins needed for a level", unit: "coins", min: 0, max: 99999, step: 100, default: 500, value: 500 },
  { name: "angle", label: "Cannon angle", unit: "°", min: -90, max: 90, step: 1, default: 45, value: 45 },
  { name: "zoom", label: "Camera zoom", unit: "×", min: 0.25, max: 4, step: 0.25, default: 1, value: 1 },
  { name: "enemy_hp", label: "Enemy health", unit: "HP", min: 1, max: 1000, step: 1, default: 100, value: 100 },
  { name: "w", label: "WWWWWWWWWWWWWWWWWWWWWWWW", unit: "seconds", min: 0, max: 10, step: 0.01, default: 5, value: 5 },
];

const browser = await chromium.launch({ channel: "msedge", headless: true });
let tuned = null;
let plain = null;
try {
  stack = await startStack("tune", [SITE_PORT, API_PORT, GAMES_PORT]);
  apiBase = stack.apiBase;
  const base = stack.base;
  await api("GET", "/me");
  check("the account: Medium + 60 credits", admin("plan", who, "medium").status === 0 && admin("grant", who, "60").status === 0);
  tuned = await built("Bouncy Bob: a jumping game TUNE");
  plain = await built("Plain Pete: a game from before the sliders");
  const view = await api("GET", `/projects/${tuned.id}/tuning`);
  check("the API: the TUNE game has its three numbers", view.status === 200 && view.body?.tunables?.length === 3, JSON.stringify(view.body?.tunables?.map((t) => t.name)));

  async function signIn(page) {
    await page.goto(`${base}/create`, { waitUntil: "domcontentloaded", timeout: 180_000 });
    await page.locator("#dev-email").waitFor({ timeout: 120_000 });
    await page.fill("#dev-email", who);
    await page.getByRole("button", { name: "Dev sign-in" }).click();
    await page.locator("#dev-email").waitFor({ state: "detached", timeout: 60_000 });
    await page.locator(".make__balance b").waitFor({ timeout: 60_000 });
  }
  /** The game page with the Tune panel open (on a phone, the Play tab's bar). */
  async function openTune(page, id) {
    await page.goto(`${base}/games/${id}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    const pill = page.locator(".stage__tune");
    await pill.waitFor({ timeout: 60_000 });
    await pill.click();
    await page.locator("#ws-tune").waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector("#ws-tune [role=status] .pulse") || document.querySelector("#ws-tune .tune__busy"), null, { timeout: 30_000 });
  }
  const frameSrc = (page) => page.locator(".stage__frame .gameframe__frame").getAttribute("src", { timeout: 15_000 });
  const tuneOf = (src) => {
    const raw = src ? new URL(src).searchParams.get("tune") : null;
    return raw ? JSON.parse(raw) : null;
  };
  const buildOf = (src) => (src ? new URL(src).searchParams.get("g") : null);
  const numberOf = (page, name) => page.locator(`#tune-${name}-number`).inputValue();
  const credits = (page) => page.locator(".account__credits b").innerText();
  const messages = (page) => page.locator(".log .msg").count();
  /** Drags a slider's thumb by dx pixels and lets go (the release is what restarts the game). */
  async function drag(page, name, dx) {
    const input = page.locator(`#tune-${name}`);
    const box = await input.boundingBox();
    const p = await input.evaluate((el) => (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)));
    const x = box.x + 14 + (box.width - 28) * p;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 4 });
    await page.mouse.move(x + dx, y, { steps: 4 });
    await page.mouse.up();
  }

  // ---- A computer, 1366x768: the whole flow against the real API -------------------------------------------------------
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("page error:", e.message));
    await signIn(page);
    await openTune(page, tuned.id);
    const labels = (await page.locator("#ws-tune .tune__label").allInnerTexts()).map((s) => s.trim());
    check("computer: the panel lists the game's numbers", labels.join(" | ") === "Gravity | Jump power | Lives", labels.join(" | "));
    check("computer: each number shows its unit", (await page.locator("#ws-tune .numberbox__unit").allInnerTexts()).join(" ") === "× lives");
    check("computer: the game and the panel side by side", await page.evaluate(() => {
      const f = document.querySelector(".stage__frame")?.getBoundingClientRect();
      const t = document.querySelector("#ws-tune")?.getBoundingClientRect();
      return !!f && !!t && f.right <= t.left && f.height > 200;
    }));
    await shot(page, "computer-open");
    const creditsBefore = await credits(page);
    const messagesBefore = await messages(page);

    await drag(page, "gravity", -70);
    const gravityTried = Number(await numberOf(page, "gravity"));
    check("computer: dragging moves the number", gravityTried < 2600, String(gravityTried));
    const src1 = await waitFor("the frame restarted with tune", async () => {
      const s = await frameSrc(page);
      return tuneOf(s)?.gravity === gravityTried ? s : null;
    }, 15);
    check("computer: letting go restarts the frame with `tune` in its address", tuneOf(src1)?.gravity === gravityTried, src1);
    check("computer: the same build plays (nothing built)", buildOf(src1) === tuned.buildId, buildOf(src1));
    await page.locator(".gameframe__loading", { hasText: "Restarting with your numbers" }).waitFor({ timeout: 5000 }).then(
      () => check("computer: the frame says it restarts with the numbers", true),
      () => check("computer: the frame says it restarts with the numbers", false),
    );
    check("computer: the changed number is marked", (await page.locator("#ws-tune .tune__row[data-changed]").count()) === 1);
    // Before any keep the kept numbers are the AI's: Reset all would do what Undo does, so only Undo shows.
    check("computer: before a keep only Undo goes back (no Reset all)", (await page.getByRole("button", { name: /Reset all/ }).count()) === 0 && (await page.getByRole("button", { name: /^Undo/ }).count()) === 1);
    await shot(page, "computer-tried");

    await page.locator("#tune-lives-number").fill("99");
    await page.keyboard.press("Enter");
    check("computer: a typed number is clamped to its range (99 lives: 9)", (await numberOf(page, "lives")) === "9", await numberOf(page, "lives"));
    check("computer: and its range is said under it", /From 1 lives to 9 lives/.test(await page.locator("#tune-lives-range").innerText().catch(() => "")));
    await page.locator("#tune-jump-number").fill("1.27");
    await page.keyboard.press("Enter");
    check("computer: a typed number snaps to its step (1.27: 1.3)", (await numberOf(page, "jump")) === "1.3", await numberOf(page, "jump"));
    await shot(page, "computer-typed");

    const started = Date.now();
    await page.getByRole("button", { name: "Keep these numbers" }).click();
    await page.locator("#ws-tune .tune__actions [aria-busy=true]").waitFor({ timeout: 3000 }).then(
      () => shot(page, "computer-keeping"),
      () => {},
    );
    await page.locator("#ws-tune .tune__kept, #ws-tune .tune__foot .error-line").first().waitFor({ timeout: 300_000 });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const keptLine = (await page.locator("#ws-tune .tune__kept").count()) ? await page.locator("#ws-tune .tune__kept").innerText() : `refused: ${await page.locator("#ws-tune .tune__foot .error-line").innerText()}`;
    console.log(`  the keep took ${seconds} s`);
    const kept = /Kept as version 2\. No credits used\./.test(keptLine);
    check("computer: Keep says it kept them, as a version, with no credits", kept, `${keptLine} (${seconds} s)`);
    if (kept) {
    const label = (await page.locator(".versions .version__label").first().innerText()).trim();
    check("computer: the Versions list shows the Tuned version", /^Tuned: /.test(label) && /Gravity/.test(label) && /Lives 9/.test(label), label);
    const src2 = await waitFor("the frame on the new build", async () => {
      const s = await frameSrc(page);
      return buildOf(s) && buildOf(s) !== tuned.buildId ? s : null;
    }, 30);
    check("computer: the frame plays the new build, with no `tune`", !!buildOf(src2) && !tuneOf(src2), src2);
    check("computer: the credits shown are the same", (await credits(page)) === creditsBefore, `${creditsBefore} -> ${await credits(page)}`);
    check("computer: no chat message was added", (await messages(page)) === messagesBefore, `${messagesBefore} -> ${await messages(page)}`);
    check("computer: the Tune pill has no unkept mark after Keep", (await page.locator(".stage__tunedot").count()) === 0);
    const projectNow = (await api("GET", `/projects/${tuned.id}`)).body;
    check("the API: version 2 playing, no message added, nothing charged", projectNow.currentVersion === 2 && projectNow.messages.length === tuned.messages.length, `v${projectNow.currentVersion}, ${projectNow.messages.length} messages`);
    await shot(page, "computer-kept");
    } else {
      await shot(page, "computer-keep-failed");
      await page.getByRole("button", { name: /^Undo/ }).click();
    }

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__tune").click();
    await page.locator("#tune-gravity-number").waitFor({ timeout: 30_000 });
    if (kept) {
      check("computer: after a reload the kept numbers show", Number(await numberOf(page, "gravity")) === gravityTried && (await numberOf(page, "lives")) === "9", `${await numberOf(page, "gravity")}, ${await numberOf(page, "lives")}`);
      check("computer: a kept number away from the AI's has its reset", (await page.locator("#ws-tune .tune__row:has(#tune-gravity) .tune__reset:not([data-off])").count()) === 1);
    } else {
      // Not kept: try two numbers so Reset and Reset all have something to do.
      await drag(page, "gravity", -70);
      await page.locator("#tune-lives-number").fill("9");
      await page.keyboard.press("Enter");
    }
    const gravityKept = Number(await numberOf(page, "gravity"));

    await page.locator("#ws-tune .tune__row:has(#tune-gravity) .tune__reset").click();
    check("computer: Reset puts one number back to the AI's", (await numberOf(page, "gravity")) === "2600" && (await numberOf(page, "lives")) === "9");
    check("computer: and marks it as not kept", (await page.locator("#ws-tune .tune__row[data-changed]").count()) === (kept ? 1 : 1));
    // Reset all only after a keep of numbers of the player's own (else it is Undo's twin and hidden).
    if (kept) {
      await page.getByRole("button", { name: /Reset all/ }).click();
      check("computer: Reset all puts every number back to the AI's", [await numberOf(page, "gravity"), await numberOf(page, "jump"), await numberOf(page, "lives")].join(" ") === "2600 1.0 3", [await numberOf(page, "gravity"), await numberOf(page, "jump"), await numberOf(page, "lives")].join(" "));
    }
    await shot(page, "computer-reset-all");
    await page.getByRole("button", { name: /^Undo/ }).click();
    check("computer: Undo changes goes back to the kept numbers", Number(await numberOf(page, "gravity")) === (kept ? gravityKept : 2600) && (await page.locator("#ws-tune .tune__row[data-changed]").count()) === 0);

    // Closing keeps the numbers being tried playing, and the pill says they aren't kept.
    await page.locator("#tune-jump").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    await page.locator("#ws-tune").waitFor({ state: "detached", timeout: 5000 });
    check("computer: Escape closes the panel, the keyboard back on the pill", await page.evaluate(() => document.activeElement?.classList.contains("stage__tune")));
    check("computer: closed, the numbers being tried keep playing", tuneOf(await frameSrc(page))?.jump !== undefined, await frameSrc(page));
    check("computer: and the Tune pill is marked", (await page.locator(".stage__tune .stage__tunedot").count()) === 1);
    await shot(page, "computer-closed-unkept");
    // Numbers tried and not kept wait in this browser (fix round 1): a reload brings them back, in the panel and the frame.
    const jumpTried = tuneOf(await frameSrc(page))?.jump;
    const storedTried = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("typeplay.tune.")).map((k) => localStorage.getItem(k)));
    check("computer: the numbers tried are kept in this browser, with their version", (await storedTried()).some((v) => v && JSON.parse(v).values?.jump === jumpTried && /^\d+\//.test(JSON.parse(v).stamp)), JSON.stringify(await storedTried()));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__tune").waitFor({ timeout: 60_000 });
    check("computer: after a reload the Tune pill is still marked", await page.locator(".stage__tune .stage__tunedot").waitFor({ timeout: 15_000 }).then(() => true, () => false));
    await page.locator(".stage__tune").click();
    await page.locator("#tune-jump-number").waitFor({ timeout: 30_000 });
    await page.waitForFunction(() => document.querySelector("#tune-jump") && !document.querySelector("#tune-jump").disabled, null, { timeout: 30_000 });
    check("computer: after a reload the panel shows the numbers tried, marked", Number(await numberOf(page, "jump")) === jumpTried && (await page.locator("#ws-tune .tune__row[data-changed]").count()) === 1, `${await numberOf(page, "jump")} vs ${jumpTried}`);
    await page.locator(".gameframe__play").click();
    check("computer: and the game plays them", tuneOf(await frameSrc(page))?.jump === jumpTried, await frameSrc(page));
    await page.getByRole("button", { name: /^Undo/ }).click();
    check("computer: Undo leaves nothing kept in the browser", (await storedTried()).length === 0, JSON.stringify(await storedTried()));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__tune").waitFor({ timeout: 60_000 });
    check("computer: and after a reload nothing is marked", (await page.locator(".stage__tunedot").count()) === 0);
    // Another version's numbers never come back (a keep or an AI change in between).
    await page.evaluate(([k]) => localStorage.setItem(k, JSON.stringify({ stamp: "99/other-v99", values: { jump: 1.9 } })), [`typeplay.tune.${(await api("GET", "/me")).body.id}.${tuned.id}`]);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__tune").waitFor({ timeout: 60_000 });
    check("computer: numbers kept for another version don't come back", (await page.locator(".stage__tunedot").count()) === 0);
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("typeplay.tune.")).forEach((k) => localStorage.removeItem(k)));
    await page.locator(".stage__tune").click();
    await page.locator("#tune-lives").waitFor({ timeout: 30_000 });
    await page.waitForFunction(() => !document.querySelector("#tune-lives")?.disabled, null, { timeout: 30_000 });

    // A build going: the sliders off, one line why (the fake agent's HOLD stays on its first line until stopped).
    const held = await api("POST", `/projects/${tuned.id}/messages`, { text: "Make it purple HOLD", model: "fast" });
    check("a change is sent (HOLD)", held.status === 201 || held.status === 200, String(held.status));
    await page.locator("#ws-tune .tune__busy").waitFor({ timeout: 30_000 });
    check("computer: while a build runs the sliders are off, with one line why", (await page.locator("#tune-gravity").isDisabled()) && /changing your game/.test(await page.locator("#ws-tune .tune__busy").innerText()));
    await shot(page, "computer-busy");
    await api("POST", `/projects/${tuned.id}/cancel`);
    await waitFor("the build stopped", async () => ((await api("GET", `/projects/${tuned.id}`)).body?.status === "idle" ? true : null), 60);
    await page.locator("#ws-tune .tune__busy").waitFor({ state: "detached", timeout: 30_000 });
    check("computer: once it stops the sliders are on again", !(await page.locator("#tune-gravity").isDisabled()));

    // A keep the API refuses (409, a build of the game going elsewhere), answered in the browser: said in plain words.
    await page.route("**/projects/*/tuning", (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "busy", message: "This game is being changed right now. Keep your numbers when that's done." }) })
        : route.fallback(),
    );
    await page.locator("#tune-lives").focus();
    await page.keyboard.press("ArrowLeft");
    await page.getByRole("button", { name: "Keep these numbers" }).click();
    const refused = await page.locator("#ws-tune .tune__foot .error-line").innerText({ timeout: 10_000 }).catch(() => "");
    check("computer: a refused keep says why, and the numbers stay", /being changed right now/.test(refused) && (await page.locator("#ws-tune .tune__row[data-changed]").count()) === 1, refused);
    await shot(page, "computer-refused");
    await page.unroute("**/projects/*/tuning");
    await page.getByRole("button", { name: /^Undo/ }).click();

    // A game with no numbers yet: said, with one tap that puts a ready sentence into the chat's box.
    await openTune(page, plain.id);
    check("computer: a game with no numbers says so", (await page.locator("#ws-tune .tune__line").innerText()).includes("No numbers to tune yet"));
    await shot(page, "computer-empty");
    await page.getByRole("button", { name: "Ask for sliders" }).click();
    check("computer: Ask for sliders puts the sentence into the chat box", (await page.locator("#say").inputValue()).startsWith("Add sliders for the main numbers"));
    check("computer: no message sent by it", (await api("GET", `/projects/${plain.id}`)).body.messages.length === plain.messages.length);
    await ctx.close();
  }

  // ---- Every shape, the real game, then the worst case -------------------------------------------------------------
  const shapes = [
    ["280", { width: 280, height: 653 }, true],
    ["320", { width: 320, height: 640 }, true],
    ["360", { width: 360, height: 780 }, true],
    ["390", { width: 390, height: 844 }, true],
    ["430", { width: 430, height: 932 }, true],
    ["sideways", { width: 844, height: 390 }, true],
    ["tablet", { width: 768, height: 1024 }, true],
    ["computer", { width: 1366, height: 768 }, false],
  ];
  const worstView = { version: 2, tunables: WORST };
  async function shape(label, viewport, touch, { worst = false, large = false } = {}) {
    const ctx = await browser.newContext({ viewport, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("page error:", e.message));
    if (worst) await page.route("**/projects/*/tuning", (route) => (route.request().method() === "GET" ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(worstView) }) : route.fallback()));
    await signIn(page);
    if (touch && !worst && !large) {
      // The player's path on a touch screen (fix round 1): Play puts the game full screen, where Tune sits under Close; one
      // tap on it leaves full screen and opens the panel.
      await page.goto(`${base}/games/${tuned.id}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.locator(".stage__tune").waitFor({ timeout: 60_000 });
      if (await page.locator("#ws-tab-play").isVisible()) await page.locator("#ws-tab-play").tap();
      if (label === "sideways") {
        // A phone held sideways: the game shows and its Play is free to tap (the versions once covered it, the game 0 px).
        await page.waitForTimeout(400);
        const playable = await page.evaluate(() => {
          const f = document.querySelector(".stage__frame")?.getBoundingClientRect();
          const play = document.querySelector(".gameframe__play")?.getBoundingClientRect();
          const v = document.querySelector(".versions")?.getBoundingClientRect();
          if (!f || !play) return "missing";
          const hit = document.elementFromPoint(play.left + play.width / 2, play.top + play.height / 2);
          const over = !!v && v.height > 0 && !(f.right <= v.left + 1 || v.right <= f.left + 1 || f.bottom <= v.top + 1 || v.bottom <= f.top + 1);
          if (f.height < 140) return `game ${Math.round(f.width)}x${Math.round(f.height)}`;
          if (over) return "the versions cover the game";
          return hit?.closest(".gameframe__play") ? "ok" : `Play is under ${hit?.className}`;
        });
        check("real-sideways: the game shows, its Play free to tap, the versions beside it", playable === "ok", playable);
        await shot(page, "real-sideways-closed");
      }
      await page.locator(".gameframe__play").tap();
      await page.locator(".gameframe[data-immersive]").waitFor({ timeout: 10_000 });
      const side = page.locator(".gameframe__side");
      const sideBox = await side.boundingBox({ timeout: 5000 }).catch(() => null);
      check(`real-${label}: full screen has Tune under Close, finger-sized`, !!sideBox && sideBox.width >= 44 && sideBox.height >= 44, JSON.stringify(sideBox));
      await shot(page, `real-${label}-fullscreen`);
      await side.tap();
      await page.locator("#ws-tune").waitFor({ timeout: 10_000 });
      check(`real-${label}: one tap on it leaves full screen and opens Tune`, (await page.locator(".gameframe[data-immersive]").count()) === 0);
      await page.waitForFunction(() => !document.querySelector("#ws-tune [role=status] .pulse") || document.querySelector("#ws-tune .tune__busy"), null, { timeout: 30_000 });
    } else await openTune(page, tuned.id);
    await page.locator("#ws-tune .tune__row").first().waitFor({ timeout: 30_000 });
    // One number being tried, so the mark, the reset and Keep show.
    await page.locator("#tune-jump").focus();
    await page.keyboard.press("ArrowRight");
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    if (large) await doubleText(page);
    const name = `${worst ? "worst" : "real"}-${label}${large ? "-200" : ""}`;
    const wide = await wideParts(page);
    check(`${name}: nothing wider than the screen`, wide.width <= viewport.width, wide.parts.join("; "));
    // The shared check measures a word against the nearest box 60% of the screen wide; a panel beside the game is
    // narrower, so a name longer than the panel's own line (24 W's in 15px) is measured here against that line.
    const tooLong = await page.evaluate(() =>
      [...document.querySelectorAll("#ws-tune .tune__label")].flatMap((label) => {
        const line = label.closest(".tune__row")?.clientWidth ?? 0;
        return (label.textContent ?? "").split(/\s+/).filter((word) => {
          const probe = document.createElement("span");
          probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap";
          probe.textContent = word;
          label.append(probe);
          const w = probe.getBoundingClientRect().width;
          probe.remove();
          return w > line;
        });
      }),
    );
    const broken = (await brokenWords(page)).filter((w) => !w.includes("(longer than its line)") && !tooLong.some((word) => w.startsWith(`"${word}"`)));
    check(`${name}: no word broken inside`, broken.length === 0, broken.join("; "));
    const seen = await page.evaluate(() => {
      const f = document.querySelector(".stage__frame")?.getBoundingClientRect();
      const t = document.querySelector("#ws-tune")?.getBoundingClientRect();
      if (!f || !t) return "missing";
      const overlap = !(f.right <= t.left + 1 || t.right <= f.left + 1 || f.bottom <= t.top + 1 || t.bottom <= f.top + 1);
      return overlap ? "overlap" : f.height < 60 || f.width < 60 ? `game ${Math.round(f.width)}x${Math.round(f.height)}` : t.height < 90 ? `panel ${Math.round(t.height)}px` : "ok";
    });
    check(`${name}: the game and the panel both in view, apart`, seen === "ok", seen);
    // A small phone and one held sideways (fix round 1): the game keeps real room with the panel open (it was 148, 163, 143
    // and 162 px tall at 280, 320, 320 at 200% and sideways).
    if (["280", "320", "sideways"].includes(label)) {
      const g = await page.evaluate(() => {
        const f = document.querySelector(".stage__frame")?.getBoundingClientRect();
        return f ? [Math.round(f.width), Math.round(f.height)] : [0, 0];
      });
      check(`${name}: the game at least 200 px tall with the panel open`, g[1] >= 200, `${g[0]}x${g[1]}`);
    }
    // A whole number (its words, box and slider) fits in the panel's view above its foot, scrolled to if need be.
    const whole = await page.evaluate(() => {
      const row = document.querySelector("#ws-tune .tune__row");
      const panel = document.querySelector("#ws-tune");
      if (!row || !panel) return "missing";
      // The panel's own scroller (the numbers' list beside the game, the whole panel under it), moved by hand: scrollIntoView
      // would scroll the page too, and the shot after it would show a moved page.
      const rows = document.querySelector("#ws-tune .tune__rows");
      const scroller = rows && rows.scrollHeight > rows.clientHeight + 1 ? rows : panel;
      const was = scroller.scrollTop;
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4;
      const r = row.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      const footEl = document.querySelector("#ws-tune .tune__foot");
      const foot = footEl && getComputedStyle(footEl).position === "sticky" ? footEl.getBoundingClientRect() : null;
      const top = Math.max(box.top, 0);
      const bottom = Math.min(box.bottom, innerHeight, foot && foot.height > 20 ? foot.top : Infinity);
      scroller.scrollTop = was; // the shot shows the panel as it opened
      return r.top >= top - 1 && r.height <= bottom - top + 1 ? "ok" : `row ${Math.round(r.height)}px, room ${Math.round(bottom - top)}px`;
    });
    check(`${name}: a whole number fits in the panel above Keep`, whole === "ok", whole);
    // Every control inside the panel's sides (Keep and Undo on one row on a 280px phone: Undo once ran past the edge), and
    // a foot that stays reaches the panel's bottom (a 16px gap under it once showed a slider scrolling past).
    const inside = await page.evaluate(() => {
      const panel = document.querySelector("#ws-tune");
      if (!panel) return ["missing"];
      const p = panel.getBoundingClientRect();
      const out = [...panel.querySelectorAll("button, input")]
        .filter((el) => getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().width > 1)
        .filter((el) => el.getBoundingClientRect().left < p.left - 1 || el.getBoundingClientRect().right > p.right + 1)
        .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent || el.id).trim().slice(0, 24)}"`);
      const foot = panel.querySelector(".tune__foot");
      if (foot && getComputedStyle(foot).position === "sticky" && panel.scrollHeight > panel.clientHeight + 1) {
        const gap = Math.round(p.bottom - foot.getBoundingClientRect().bottom);
        if (gap > 1) out.push(`a ${gap}px gap under the foot`);
      }
      return out;
    });
    check(`${name}: every control inside the panel, the foot at its bottom`, inside.length === 0, inside.join("; "));
    if (touch) {
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("#ws-tune button, #ws-tune input")]
          .filter((el) => getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 43.5)
          .map((el) => `${el.tagName.toLowerCase()}#${el.id || el.className} ${Math.round(el.getBoundingClientRect().height)}px`),
      );
      check(`${name}: every control 44px tall for a finger`, small.length === 0, small.join(", "));
    }
    await shot(page, name);
    if (worst && label === "390") {
      await page.locator("#ws-tune .tune__rows").evaluate((el) => (el.scrollTop = el.scrollHeight));
      await shot(page, `${name}-scrolled`);
    }
    await ctx.close();
  }
  for (const [label, viewport, touch] of shapes) await shape(label, viewport, touch);
  await shape("320", { width: 320, height: 640 }, true, { large: true });
  for (const [label, viewport, touch] of shapes.filter(([l]) => ["280", "320", "390", "sideways", "computer"].includes(l))) await shape(label, viewport, touch, { worst: true });
  await shape("320", { width: 320, height: 640 }, true, { worst: true, large: true });

  // ---- Contact sheets (each at most ~960 px wide), from the shots above ------------------------------------------------
  const sheet = async (name, picked, height) => {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const imgs = picked
      .map((s) => `<figure><img src="data:image/png;base64,${readFileSync(s.path).toString("base64")}" style="height:${height}px"><figcaption>${s.name}</figcaption></figure>`)
      .join("");
    await page.setContent(`<body style="margin:0;padding:8px;background:#111;color:#ddd;font:12px system-ui;display:flex;flex-wrap:wrap;gap:8px;width:944px">${imgs}<style>figure{margin:0}img{display:block}</style></body>`);
    await page.screenshot({ path: join(out, `sheet-${name}.png`), fullPage: true });
    await page.close();
    console.log("wrote sheet", name);
  };
  const by = (re) => shots.filter((s) => re.test(s.name));
  await sheet("phones-real", by(/^real-(280|320|360|390|430)$/), 360);
  await sheet("phones-worst", by(/^worst-(280|320|390)$|^worst-390-scrolled$|-200$/), 330);
  await sheet("wide", by(/^real-(sideways|tablet|computer)$|^worst-(sideways|computer)$/), 230);
  await sheet("computer-flow", by(/^computer-/), 200);
  await sheet("fullscreen", by(/-fullscreen$|^real-sideways-closed$/), 280);
} finally {
  await browser.close();
  const closed = await fetchAgain(`${apiBase}/me`, { method: "DELETE", headers: { Authorization: `Bearer dev:${who}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) })
    .then((r) => r.status)
    .catch(() => 0);
  check("cleanup: the test account closed", closed === 200 || closed === 401, String(closed));
  stack?.stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
