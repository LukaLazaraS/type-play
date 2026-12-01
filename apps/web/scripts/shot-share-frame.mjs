// The share page's game in its sandboxed frame (components/GameFrame.tsx GAME_SANDBOX, 2026-12-02), as a player meets it,
// at 390x844 (a phone: touch, upright) and 1280x800 (a laptop), on a stack of its own (dev-env.mjs useOwnStack + startStack:
// a database of the run's own, ports picked free, the fake agent, whose build is a real Godot web export). A Free maker
// builds a game and puts it in the gallery; a visitor opens its share page and plays: the engine starts (play.html "ready"),
// sound starts on the tap (the game's AudioContext running), full screen (the browser's, or the fixed layer), the phone's
// orientation lock asked for the game's way up, Back / Close out of it with the game still running, the Free mark's link
// opening typeplay.app in a new tab (stubbed: nothing leaves this PC), and a game that tries to move the page staying put.
// Build the API first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-share-frame.mjs [outDir]
// Shots in .impeccable/review/share-frame/.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pageShot, startStack, useOwnStack } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const out = process.argv[2] ?? join(root, ".impeccable/review/share-frame");
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const shot = async (page, name) => {
  await pageShot(page, { path: join(out, `${name}.png`) });
  console.log("wrote", name);
};

// In every frame: the AudioContexts a page makes (the game's sound), and the orientation locks it asks for.
const spies = () => {
  const made = (window.__audio = []);
  const Real = window.AudioContext;
  if (Real) {
    window.AudioContext = class extends Real {
      constructor(...a) {
        super(...a);
        made.push(this);
      }
    };
    window.webkitAudioContext = window.AudioContext;
  }
  window.__locks = [];
  const o = screen.orientation;
  if (o) o.lock = (to) => (window.__locks.push(to), Promise.resolve());
};

const stack = await startStack("share-frame", await useOwnStack("share-frame", 3));
const { base, apiBase } = stack;
const stamp = Date.now().toString(36);
const email = `share-frame-${stamp}@dev.test`;
const api = (method, path, body) =>
  fetch(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({
    status: r.status,
    body: await r.json().catch(() => null),
  }));
const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--autoplay-policy=user-gesture-required"] });
try {
  // ---- A Free maker's game in the gallery ------------------------------------------------------------
  const maker = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const m = await maker.newPage();
  await m.goto(`${base}/create?prompt=${encodeURIComponent("Make an endless runner where a robot jumps over crates")}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await m.locator("#dev-email").waitFor({ timeout: 60_000 });
  await m.fill("#dev-email", email);
  await m.getByRole("button", { name: "Dev sign-in" }).click();
  await m.getByRole("button", { name: "Build my game" }).waitFor({ timeout: 30_000 });
  await m.getByRole("button", { name: "Build my game" }).click();
  await m.waitForURL(/\/games\/[a-z0-9]+$/, { timeout: 60_000 });
  const id = m.url().split("/").pop();
  await m.locator(".msg__meta", { hasText: "version 1" }).waitFor({ timeout: 90_000 });
  await api("PATCH", `/projects/${id}`, { name: "Robot Crate Run" });
  await new Promise((r) => setTimeout(r, 30));
  const listed = await api("PATCH", `/projects/${id}`, { shared: true, listed: true });
  check("a Free maker's game, built and in the gallery", listed.status === 200, String(listed.status));
  await maker.close();

  for (const shape of [
    { name: "390x844", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { name: "1280x800", viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
  ]) {
    const phone = shape.isMobile;
    console.log(`\n${shape.name}`);
    const ctx = await browser.newContext(shape);
    await ctx.addInitScript(spies);
    // The Free mark's link: typeplay.app, answered here (nothing leaves this PC).
    await ctx.route("https://typeplay.app/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>TypePlay</title>typeplay.app" }));
    const p = await ctx.newPage();
    p.on("pageerror", (e) => console.log("page error:", e.message));
    const share = `${base}/play/${id}`;
    await p.goto(share, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await p.locator(".play__name").waitFor({ timeout: 60_000 });
    await p.waitForLoadState("networkidle");
    await shot(p, `${shape.name}-1-share`);

    // Play: a phone goes full screen at once and asks for the game's way up; a laptop plays in the page.
    const play = p.getByRole("button", { name: /^Play / });
    if (phone) await play.tap();
    else await play.click();
    await p.locator(".gameframe[data-ready]").waitFor({ timeout: 120_000 });
    const sandbox = await p.locator(".gameframe__frame").getAttribute("sandbox");
    check("the game's frame is sandboxed, with no top navigation", !!sandbox && !/allow-top-navigation/.test(sandbox), sandbox ?? "none");
    check("the game plays: the engine started in the sandboxed frame (play.html ready)", true);
    const game = p.frames().find((f) => f.url().includes("/play.html"));
    const canvas = p.locator(".gameframe__frame");
    if (phone) {
      const immersive = await p.locator(".gameframe").getAttribute("data-immersive");
      check("a phone's Play opens the game full screen (the browser's, or the layer where it has none)", immersive === "fullscreen" || immersive === "layer", immersive ?? "none");
      const locks = await p.evaluate(() => window.__locks);
      const way = await p.locator(".gameframe").getAttribute("data-orientation");
      check("the phone is asked to turn to the game's way up", way === "any" ? locks.length === 0 : locks.includes(way), `${way}: ${JSON.stringify(locks)}`);
    }
    // A tap in the game: its sound starts (Godot makes its AudioContext; the tap lets it run).
    const box = await canvas.boundingBox();
    if (phone) await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await p.waitForTimeout(1500);
    const audio = await game.evaluate(() => (window.__audio ?? []).map((a) => a.state));
    check("sound starts on the tap: the game's AudioContext is running", audio.includes("running"), JSON.stringify(audio));
    check("the tap kept the page where it was", p.url() === share, p.url());
    await shot(p, `${shape.name}-2-playing${phone ? "-full-screen" : ""}`);

    if (!phone) {
      await p.getByRole("button", { name: "Full screen" }).click();
      await p.waitForTimeout(800);
      const immersive = await p.locator(".gameframe").getAttribute("data-immersive");
      check("Full screen: the game fills the screen", immersive === "fullscreen" || immersive === "layer", immersive ?? "none");
      await shot(p, `${shape.name}-3-full-screen`);
    }
    // Out of full screen: Back on a phone's layer, the close control otherwise; the game keeps running in the page.
    const mode = await p.locator(".gameframe").getAttribute("data-immersive");
    if (mode === "layer" && phone) await p.goBack();
    else await p.getByRole("button", { name: "Close full screen" }).click();
    await p.waitForTimeout(800);
    check(
      `${mode === "layer" && phone ? "Back" : "Close"} leaves full screen: the share page again, the game still running`,
      (await p.locator(".gameframe").getAttribute("data-immersive")) === null && p.url() === share && (await p.locator(".gameframe[data-ready] .gameframe__frame").count()) === 1,
      p.url(),
    );
    await shot(p, `${shape.name}-4-back`);

    // The Free mark's link (play.html shows it while a game loads past 0.7 s, then a mark that isn't a link): shown here
    // as a load would show it, then tapped: typeplay.app in a new tab, the share page stays.
    const credit = p.frameLocator(".gameframe__frame").locator("#credit");
    await game.evaluate(() => {
      const c = document.getElementById("credit");
      c.hidden = false;
      c.dataset.on = "";
      document.body.append(c); // in sight: during a load it sits under the loading bar, which goes once the game runs
      c.style.top = "50%";
    });
    const shown = await credit.isVisible();
    check("the Free mark's link (as a load shows it)", shown);
    if (shown) {
      const tab = ctx.waitForEvent("page", { timeout: 10_000 }).catch(() => null);
      if (phone) await credit.tap();
      else await credit.click();
      const opened = await tab;
      await opened?.waitForLoadState().catch(() => {});
      check("the Free mark's link opens typeplay.app in a new tab; the share page stays", opened?.url().startsWith("https://typeplay.app") && p.url() === share, `${opened?.url() ?? "no tab"} / ${p.url()}`);
      await opened?.close();
    }

    // A game that tries to move the page after a tap (its own JavaScript, as Godot's JavaScriptBridge runs it).
    await game.evaluate((away) => {
      document.addEventListener("pointerdown", () => { try { top.location = away; } catch (e) {} }, { capture: true, once: true });
    }, `${base}/explore?phished=1`);
    const b2 = await canvas.boundingBox();
    if (phone) await p.touchscreen.tap(b2.x + b2.width / 2, b2.y + b2.height / 2);
    else await p.mouse.click(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await p.waitForTimeout(1500);
    check("a game that tries to send the page elsewhere: the page stays", p.url() === share, p.url());
    await ctx.close();
  }
} catch (e) {
  check(`the walk-through ran through (${e.message.split("\n")[0]})`, false);
} finally {
  await browser.close();
  const closed = await fetch(`${apiBase}/me`, { method: "DELETE", headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) })
    .then((r) => r.status)
    .catch(() => 0);
  check("cleanup: the test account closed", closed === 200 || closed === 401, String(closed));
  stack.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
