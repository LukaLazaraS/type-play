// The marketing demo clip's recording (2026-12-17, docs/launch/demo/NOTES.md): the real app building a real game on a
// stack of its own (dev-env.mjs useOwnStack + startStack, realAgent: the real game agent on this PC, Luka's login, dev
// only), shown as live shows it (open sign-up, Google's button, no dev sign-in box, no Windows/iOS pill, billing off).
// A brand-new Free account signs in off camera (Google's stand-in, gis-stub.mjs, as shot-first-message.mjs does), then:
//   1. phone (390x844 at dpr 2.77, touch): the Puzzle starter's sentence typed on /create, the Puzzle genre, the price
//      line; it stops before Build (the one build is started from the computer, same account)
//   2. computer (1280x720 at dpr 1.5 = 1920x1080): the same, then Build my game: one real Fast build
//   3. the wait on both, one picture a second (sped up only in the edit), until the API says the build ended
//   4. the game arriving (screencast), then the play scenes in demo-play.mjs (real input on the real game)
// Moving parts are recorded with CDP Page.startScreencast (JPEG 90, each frame with its timestamp); demo-edit.mjs turns
// them into 30 fps clips and the cuts. Through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-clip.mjs [rawDir]
// rawDir (default docs/launch/demo/raw, git-ignored) gets the frames, state.json and log.txt. After the play scenes the
// script waits for command files (rawDir/cmd/<name>.mjs, `export default async (ctx) => result`) so a scene can be redone
// with the stack still up; rawDir/cmd/stop.mjs (any content) ends it.
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startStack, useOwnStack } from "./dev-env.mjs";
import { GIS_STUB } from "./gis-stub.mjs";
import { readFileSync } from "node:fs";

const root = join(import.meta.dirname, "../../..");
const raw = process.argv[2] ?? join(root, "docs/launch/demo/raw");
const cmdDir = join(raw, "cmd");
mkdirSync(cmdDir, { recursive: true });
const SENTENCE = "Make a match-3 puzzle game with cute fruit.";
const EMAIL = "player@example.com";
const T0 = Date.now();
const log = (...a) => {
  const line = `[${((Date.now() - T0) / 1000).toFixed(1)}s] ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`;
  console.log(line);
  appendFileSync(join(raw, "log.txt"), line + "\n");
};
const state = { sentence: SENTENCE, startedAt: new Date().toISOString() };
const save = () => writeFileSync(join(raw, "state.json"), JSON.stringify(state, null, 2));

const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
const SUPABASE_HOST = new URL(appTs.match(/"([^"]+)", \/\/ supabase:url/)[1]).host;

const ports = await useOwnStack("demo_clip", 3);
const stack = await startStack("demo-clip", ports, {
  realAgent: process.env.DEMO_FAKE !== "1", // DEMO_FAKE=1: a dry run on the fake agent (no tokens)
  // As live shows a Free account: no Windows/Steam or App Store pill (owner-only / off on live).
  api: { WINDOWS_EXPORT: "", IOS_EXPORT: "" },
  site: { NEXT_PUBLIC_GOOGLE_BUTTON: "1", NEXT_PUBLIC_DEV_AUTH: "" },
});
const { base, apiBase } = stack;
log("stack", { base, apiBase, gamesBase: stack.gamesBase });
const apiGet = async (path) => (await fetch(`${apiBase}${path}`, { headers: { authorization: `Bearer dev:${EMAIL}` } })).json();

const cors = (req) => ({ "access-control-allow-origin": req.headers()["origin"] ?? "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" });
async function wire(ctx) {
  // Next's dev badge never on a frame.
  await ctx.addInitScript(() => {
    const css = "nextjs-portal{display:none!important}";
    const put = () => document.head && !document.getElementById("demo-hide") && document.head.append(Object.assign(document.createElement("style"), { id: "demo-hide", textContent: css }));
    document.addEventListener("DOMContentLoaded", put);
    put();
  });
  await ctx.route(
    () => true,
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
      if (url.host === "accounts.google.com" && url.pathname === "/gsi/client") return route.fulfill({ status: 200, contentType: "text/javascript", body: GIS_STUB });
      if (url.host === SUPABASE_HOST && url.pathname === "/auth/v1/token") {
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
        const now = Math.floor(Date.now() / 1000);
        const id = createHash("sha256").update(EMAIL).digest("hex");
        return route.fulfill({
          status: 200,
          headers: cors(req),
          contentType: "application/json",
          body: JSON.stringify({
            access_token: `dev:${EMAIL}`,
            token_type: "bearer",
            expires_in: 86400,
            expires_at: now + 86400,
            refresh_token: `stub-${T0}`,
            user: {
              id: `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`,
              aud: "authenticated",
              role: "authenticated",
              email: EMAIL,
              app_metadata: { provider: "google", providers: ["google"] },
              user_metadata: { full_name: "Player", email: EMAIL },
              identities: [],
              created_at: new Date().toISOString(),
            },
          }),
        });
      }
      if (url.host === SUPABASE_HOST) return route.fulfill({ status: 204, headers: cors(req) });
      return route.abort("blockedbyclient");
    },
  );
}

const hydrated = (page, sel) =>
  page.waitForFunction((s) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length);
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, sel, { timeout: 300_000 });

/** CDP screencast of a page into raw/<tag>/: every frame a JPEG, frames.json with each one's timestamp (s). */
async function cast(page, tag, [w, h]) {
  const dir = join(raw, tag);
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const f = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(join(dir, f), Buffer.from(data, "base64"));
    frames.push({ f, t: metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: w, maxHeight: h, everyNthFrame: 1 });
  return {
    async stop() {
      await cdp.send("Page.stopScreencast").catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      frames.push({ end: Date.now() / 1000 });
      writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
      await cdp.detach().catch(() => {});
      log(`cast ${tag}: ${frames.length - 1} frames`);
      return frames.length - 1;
    },
  };
}

/** Pictures back to back (page.screenshot at the device pixels: a headless screencast sends CSS-size frames, 390x844
 * on the phone), in the screencast's raw/<tag>/frames.json format: for the typing takes, where 4-8 pictures a second do. */
async function shots(page, tag) {
  const dir = join(raw, tag);
  mkdirSync(dir, { recursive: true });
  const frames = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now() / 1000;
      const f = `${String(frames.length).padStart(5, "0")}.jpg`;
      await page.screenshot({ path: join(dir, f), type: "jpeg", quality: 90 }).catch(() => {});
      frames.push({ f, t });
    }
  })();
  return {
    async stop() {
      on = false;
      await loop;
      frames.push({ end: Date.now() / 1000 });
      writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
      log(`shots ${tag}: ${frames.length - 1} frames`);
    },
  };
}

const DESK = [1920, 1080];
const PHONE = [1080, 2338];
const browser = await chromium.launch({ channel: "msedge", headless: true });
const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2.77, isMobile: true, hasTouch: true });
await wire(deskCtx);
await wire(phoneCtx);
const desk = await deskCtx.newPage();
const phone = await phoneCtx.newPage();

async function signIn(page) {
  await page.goto(`${base}/create?signin=1`, { waitUntil: "domcontentloaded", timeout: 300_000 });
  const btn = page.locator(".stub-gis").first();
  await btn.waitFor({ timeout: 300_000 });
  await page.evaluate((e) => (window.__gis.email = e), EMAIL);
  await btn.click();
  await btn.waitFor({ state: "detached", timeout: 120_000 });
  await hydrated(page, "#idea");
}

/** /create as a first-time visitor fills it: the sentence typed, the Puzzle genre, then down to the price and Build. */
async function fillCreate(page, tag, size, touch) {
  await page.goto(`${base}/create`, { waitUntil: "domcontentloaded", timeout: 300_000 });
  await hydrated(page, "#idea");
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo(0, 0));
  const rec = await shots(page, tag);
  await page.waitForTimeout(1500);
  const box = page.locator("#idea").filter({ visible: true }).first();
  if (touch) await box.tap();
  else await box.click();
  await page.waitForTimeout(400);
  await page.keyboard.type(SENTENCE, { delay: 110 });
  await page.waitForTimeout(1200);
  const puzzle = page.locator("fieldset, [role=radiogroup]").filter({ hasText: "Genre" }).getByText("Puzzle", { exact: true }).first();
  await puzzle.scrollIntoViewIfNeeded().catch(() => {});
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("label, button")].find((e) => e.textContent.trim().startsWith("Puzzle") && e.getClientRects().length);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  await page.waitForTimeout(1200);
  if (touch) await puzzle.tap();
  else await puzzle.click();
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector(".make__go")?.scrollIntoView({ behavior: "smooth", block: "end" }));
  await page.waitForTimeout(2500);
  const shown = await page.evaluate(() => ({
    estimate: document.querySelector(".make__send .figures")?.textContent ?? null,
    balance: document.querySelector(".make__balance")?.textContent ?? null,
    models: [...document.querySelectorAll(".make__form fieldset")].map((f) => f.textContent.replace(/\s+/g, " ").trim().slice(0, 300)),
  }));
  return { rec, shown };
}

let runningCasts = [];
try {
  await signIn(desk);
  await signIn(phone);
  // "Ask questions before the build" off, before recording (a box on /create; its answers would need a reply).
  await desk.goto(`${base}/create`, { waitUntil: "domcontentloaded" });
  await hydrated(desk, "#idea");
  await desk.waitForTimeout(1500);
  const tick = desk.locator(".make__form input[type=checkbox]").first();
  if (await tick.isChecked().catch(() => false)) await tick.click();
  await desk.waitForTimeout(1500);
  state.meBefore = (await apiGet("/me")).credits ?? null;
  log("me before", state.meBefore);

  // 1. The phone: typed, stops before Build.
  {
    const { rec, shown } = await fillCreate(phone, "p-type", PHONE, true);
    await phone.waitForTimeout(2000);
    await rec.stop();
    state.phoneShown = shown;
    log("phone /create", shown);
  }
  // DEMO_TYPE_ONLY=1: the typing takes again, on a fresh account, without a build (2026-12-17 retake for sharper frames).
  if (process.env.DEMO_TYPE_ONLY === "1") {
    const { rec, shown } = await fillCreate(desk, "d-type", DESK, false);
    await desk.waitForTimeout(2000);
    await rec.stop();
    state.deskShownRetake = shown;
    throw new Error("type-only retake done (not a failure)");
  }
  // 2. The computer: typed, Build.
  {
    const { rec, shown } = await fillCreate(desk, "d-type", DESK, false);
    state.deskShown = shown;
    log("desk /create", shown);
    await desk.waitForTimeout(1500);
    state.buildPressedAt = Date.now();
    await desk.locator(".make__send button[type=submit]").filter({ visible: true }).first().click();
    await desk.waitForTimeout(1000);
    const ask = desk.locator(".make .ask").filter({ visible: true });
    if (await ask.count()) {
      state.asked = await ask.first().textContent();
      await desk.waitForTimeout(2000);
      await ask.getByRole("button", { name: "Build it" }).click();
    }
    await desk.waitForURL(/\/games\//, { timeout: 120_000 });
    state.projectId = desk.url().split("/games/")[1].split(/[/?#]/)[0];
    save();
    await desk.waitForTimeout(5000);
    await rec.stop();
  }
  // 3. The wait: both pages, one picture a second each.
  await phone.goto(`${base}/games/${state.projectId}`, { waitUntil: "domcontentloaded" });
  mkdirSync(join(raw, "d-wait"), { recursive: true });
  mkdirSync(join(raw, "p-wait"), { recursive: true });
  let done = false;
  let tick2 = 0;
  const waitFrames = { d: [], p: [] };
  while (!done) {
    const t = Date.now();
    await Promise.all([
      desk.screenshot({ path: join(raw, "d-wait", `${t}.jpg`), type: "jpeg", quality: 90 }).then(() => waitFrames.d.push(t)).catch(() => {}),
      phone.screenshot({ path: join(raw, "p-wait", `${t}.jpg`), type: "jpeg", quality: 90 }).then(() => waitFrames.p.push(t)).catch(() => {}),
    ]);
    if (tick2++ % 5 === 0) {
      const p = await apiGet(`/projects/${state.projectId}`).catch(() => null);
      const last = p?.messages?.filter((m) => m.role === "agent").at(-1);
      if (tick2 % 60 === 1) log("wait", { status: last?.status, min: ((Date.now() - state.buildPressedAt) / 60000).toFixed(1) });
      if (last && last.finishedAt) {
        done = true;
        state.result = { status: last.status, credits: last.credits, model: last.model, effort: last.effort, versionN: last.versionN, startedAt: last.startedAt, finishedAt: last.finishedAt, createdAt: last.createdAt, text: last.text, buildId: p.buildId };
        log("build ended", state.result);
      }
    }
    if (Date.now() - state.buildPressedAt > 50 * 60_000) throw new Error("build over 50 min");
    await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - t))));
  }
  writeFileSync(join(raw, "wait-frames.json"), JSON.stringify(waitFrames));
  save();
  // 4. The arrival: the reply and the game loading, as it happens.
  runningCasts = [await cast(desk, "d-arrive", DESK), await cast(phone, "p-arrive", PHONE)];
  await desk.waitForTimeout(30_000);
  for (const r of runningCasts) await r.stop();
  runningCasts = [];
  state.meAfter = (await apiGet("/me")).credits ?? null;
  state.chatLine = await desk.evaluate(() => document.body.innerText.match(/[^\n]*credits?[^\n]*version 1[^\n]*/i)?.[0] ?? null);
  state.header = await desk.evaluate(() => document.body.innerText.match(/[^\n]*credits? on this game[^\n]*/i)?.[0] ?? null);
  log("after", { meAfter: state.meAfter, chatLine: state.chatLine, header: state.header });
  save();
  await desk.screenshot({ path: join(raw, "d-after.png") });
  await phone.screenshot({ path: join(raw, "p-after.png") });

  // 5. Scenes on demand (play, redo), with the stack up.
  const ctx = { desk, phone, deskCtx, phoneCtx, browser, base, stack, raw, state, save, log, cast, apiGet, DESK, PHONE };
  log("waiting for commands in", cmdDir);
  const ran = new Set();
  for (;;) {
    if (existsSync(join(cmdDir, "stop.mjs"))) break;
    for (const f of readdirSync(cmdDir).filter((f) => f.endsWith(".mjs") && !ran.has(f))) {
      ran.add(f);
      try {
        const mod = await import(`${pathToFileURL(join(cmdDir, f)).href}?t=${Date.now()}`);
        const result = await mod.default(ctx);
        writeFileSync(join(cmdDir, `${f}.done`), JSON.stringify(result ?? null, null, 2));
        log(`cmd ${f} done`);
      } catch (e) {
        writeFileSync(join(cmdDir, `${f}.err`), String(e?.stack ?? e));
        log(`cmd ${f} failed: ${e?.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
} catch (e) {
  log("FAILED", String(e?.stack ?? e));
} finally {
  for (const r of runningCasts) await r.stop().catch(() => {});
  save();
  await browser.close().catch(() => {});
  stack.stop();
  log("stopped");
}
