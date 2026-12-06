// The public gallery, end to end, with screenshots: the gallery empty (when the database has no listed games),
// the Share menu's second switch (only once shared; on; the line under it), a play counted when the share page's
// frame says the game started (once per page view) and the count where the maker sees it, /explore signed out
// (the top game in its frame; the library under it: every game as a card with its plays and genre, Popular, New and
// All in place, a genre, a search and no match, the address following), Report this game on the share
// page and from a listing (the dialog, a reason, the thanks, the row, a second report from the same visitor),
// an admin hide (out of the gallery, the share link still works, the maker's Share menu says so), the phone,
// then worst cases planted in the database: 300 games, 60-letter and unbreakable names, 9,999,999 plays,
// missing and broken pictures, a wide game on top, Show more, 320 px. The game's description (2026-11-20) in the Share
// menu: the build's line, Edit, Enter saves the owner's own, the share page shows it, Use the AI's goes back, a link is
// refused; then the longest, unbreakable line on the share page and in the menu at 390 and 280 px and at 200% text.
// The API under test: DEV_AUTH=1 AGENT_FAKE=1 (fake builds). Part of shot-app.mjs (galleryPart), or alone,
// through the CPU limiter, on a stack of its own (2026-11-20: a database of the run's own and ports picked free,
// dev-env.mjs startStack; build the API first) unless a site and an API are named:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-gallery.mjs [outDir] [siteUrl apiUrl]
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { doubleText, pageShot, startStack, useDevEnv, useOwnStack } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");

/** The part's own test user; the caller closes it at the end, whatever happened. */
export const galleryEmail = (stamp) => `gallery-${stamp}@dev.test`;

/** Runs the gallery part with the test user `email`. The rest are shot-app's helpers: check, shot, devSignIn, admin. */
export async function galleryPart({ browser, base, apiBase, email, check, shot, devSignIn, admin, stamp }) {
  await useDevEnv();
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const DATA = process.env.DATA_DIR || join(root, "data");
  const BUILDS = process.env.GAMES_BUILDS_DIR || join(root, "apps/games/builds");
  const api = (method, path, body) =>
    fetch(`${apiBase}${path}`, { method, headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({
      status: r.status,
      body: await r.json().catch(() => null),
    }));
  const listed = async () => (await fetch(`${apiBase}/public/gallery?sort=new&limit=48`).then((r) => r.json())).games ?? [];
  const plays = async (id) => (await db.query(`SELECT coalesce(sum(count), 0)::int AS n FROM "PlayCount" WHERE "projectId" = $1`, [id])).rows[0].n;
  const untilIdle = async (id) => {
    for (let i = 0; i < 120; i++) {
      if ((await api("GET", `/projects/${id}`)).body?.status === "idle") return;
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  /** Clicks until the report dialog is open: a click that lands before the page has woken up does nothing
   * (a dev server's first compile of a page is slow). */
  const openReport = async (p, button) => {
    for (let i = 0; i < 10; i++) {
      await button.click();
      if (await p.locator("dialog[open]").waitFor({ timeout: 1500 }).then(() => true, () => false)) return;
    }
    throw new Error("the report dialog didn't open");
  };
  /** What runs out of the open Share menu: a line or a control outside it, the gallery line under its switch, and with
   * `screen` (the viewport's width in CSS px) the menu off the screen. */
  const shareFits = (p, id, screen = 0) =>
    p.evaluate(([id, screen]) => {
      const pop = document.getElementById(`share-${id}`);
      if (!pop) return ["no Share menu"];
      const box = pop.getBoundingClientRect();
      const bad = [];
      if (screen && (box.left < -0.5 || box.right > screen + 0.5)) bad.push(`the menu at ${Math.round(box.left)}-${Math.round(box.right)} of ${screen}`);
      for (const el of pop.querySelectorAll(".share__head b, .share__head > div > span, .share__note, .share__pitch, .share__line .field, .share__line .field-count, .toggle, .button")) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.left < box.left - 0.5 || r.right > box.right + 0.5)) bad.push(`${el.className || el.tagName} outside`);
      }
      const line = document.getElementById(`gallery-state-${id}`)?.getBoundingClientRect();
      const toggle = pop.querySelector(".share__gallery .toggle")?.getBoundingClientRect();
      if (line && toggle && line.right > toggle.left + 0.5 && line.bottom > toggle.top && line.top < toggle.bottom) bad.push("the gallery line runs under its switch");
      return bad;
    }, [id, screen]);
  /** innerText with the figures' no-break spaces as plain ones. */
  // Plain words: no-break spaces as spaces, the genres' soft hyphens (content/gallery.ts genreBreakable) gone.
  const text = async (locator) => (await locator.innerText()).replace(/\u00a0/g, " ").replace(/\u00ad/g, "");
  // Next's dev-mode badge floats over a corner of the page: out of the pictures.
  const noBadge = (page) => page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none")));
  const worstId = `dev-gallery-worst-${stamp}`;
  const wideBuild = `wst${stamp}w-v1`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const visitor = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("page error (gallery):", e.message));
    const v = await visitor.newPage();
    v.on("pageerror", (e) => console.log("page error (gallery visitor):", e.message));

    // ---- The gallery with nothing in it ----------------------------------------------------------
    if ((await listed()).length === 0) {
      await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await v.locator(".explore__empty").waitFor({ timeout: 60_000 });
      check("an empty gallery says so, with Make a game", (await v.locator(".explore__empty-title").innerText()) === "No games here yet." && (await v.getByRole("link", { name: "Make a game" }).getAttribute("href")) === "/create");
      const robots = await v.locator('meta[name="robots"]').evaluateAll((els) => els.map((e) => e.getAttribute("content")).join(" "));
      check("/explore is in search (no noindex): it shows only games their makers put there", !robots.includes("noindex"), robots || "no robots tag");
      await noBadge(v);
      await shot(v, "explore-empty-desktop");
    } else console.log("skip: the database already has listed games, so the empty gallery isn't shown");

    // ---- A maker with three games ------------------------------------------------------------------
    await devSignIn(page, email, "Make an endless runner where a fox jumps over logs");
    admin("plan", email, "high"); // two builds at a time, no daily limit
    await page.getByRole("button", { name: "Build my game" }).click();
    await page.waitForURL(/\/games\/[a-z0-9]+$/, { timeout: 30_000 });
    const gameUrl = page.url();
    const g1 = gameUrl.split("/").pop();
    const g2 = (await api("POST", "/projects", { prompt: "Make a match-3 puzzle with cute fruit", model: "fast" })).body?.id;
    await page.locator(".msg__meta", { hasText: "version 1" }).waitFor({ timeout: 60_000 });
    const g3 = (await api("POST", "/projects", { prompt: "Make a racing game with tiny cars", model: "fast" })).body?.id;
    await untilIdle(g2);
    await untilIdle(g3);
    check("three games built (one through the page, two through the API)", !!g1 && !!g2 && !!g3);
    await api("PATCH", `/projects/${g1}`, { name: "Fox Log Jumper" });
    await api("PATCH", `/projects/${g2}`, { name: "Fruit Pop" });
    await api("PATCH", `/projects/${g3}`, { name: "Tiny Laps" });
    writeFileSync(join(DATA, "projects", g1, "GENRE"), "runner\n");
    writeFileSync(join(DATA, "projects", g2, "GENRE"), "puzzle\n");
    writeFileSync(join(DATA, "projects", g3, "GENRE"), "racer\n");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__name", { hasText: "Fox Log Jumper" }).waitFor({ timeout: 30_000 });

    // ---- The Share menu: share first, then the gallery ---------------------------------------------
    const openShare = async (p = page) => {
      await p.getByRole("button", { name: /^(Share this game|Shared: change sharing)$/ }).click();
      await p.locator(`#share-${g1}:popover-open`).waitFor({ timeout: 5_000 });
      await p.waitForTimeout(220);
    };
    await openShare();
    check("not shared: no gallery switch yet", (await page.getByRole("switch", { name: "Show it in the gallery" }).count()) === 0);
    await page.getByRole("switch", { name: "Share this game" }).click();
    const gallerySwitch = page.getByRole("switch", { name: "Show it in the gallery" });
    await gallerySwitch.waitFor({ timeout: 10_000 });
    // Search is said before the switch is on (the owner's informed choice), as the switch's description too.
    check(
      "shared: the gallery switch appears, off, saying what turning it on does (Explore and search engines)",
      (await gallerySwitch.getAttribute("aria-checked")) === "false" &&
        (await page.locator(`#gallery-state-${g1}`).innerText()) === "Off. Turn it on and anyone can find it on Explore and in search engines like Google." &&
        (await gallerySwitch.getAttribute("aria-describedby")) === `gallery-state-${g1}`,
    );
    await page.waitForTimeout(200);
    await shot(page, "game-share-gallery-off-desktop");
    const switchAt = () => gallerySwitch.evaluate((el) => Math.round(el.getBoundingClientRect().top * 10) / 10);
    const offAt = await switchAt();
    await gallerySwitch.click();
    await page.locator(`[role="switch"][aria-labelledby="gallery-title-${g1}"][aria-checked="true"]`).waitFor({ timeout: 10_000 });
    check("the gallery switch on: it says anyone can find it on Explore and in search engines", (await page.locator(`#gallery-state-${g1}`).innerText()) === "On. Anyone can find it on Explore and in search engines like Google.");
    const onAt = await switchAt();
    check("…and the switch stays where it was (desktop)", Math.abs(onAt - offAt) < 0.5, `${offAt} -> ${onAt}`);
    check("the API has it listed", (await api("GET", `/projects/${g1}`)).body?.listed === true);
    await page.waitForTimeout(200);
    await shot(page, "game-share-gallery-on-desktop");

    // ---- The game's description (2026-11-20): the build's line, the owner's own, back to the build's ----------------
    const aiLine = (await api("GET", `/projects/${g1}`)).body?.pitch ?? "";
    const desc = page.locator(`#share-${g1} .share__line`);
    const descText = async () => (await desc.innerText()).replace(/\s+/g, " ");
    check(
      "the Share menu's description: the build's line as its page shows it, said to be written from the game, and where it shows (in the gallery: its page, link previews and search)",
      aiLine.length >= 60 && (await desc.locator(".share__pitch").innerText()) === aiLine && /Written by the AI from your game/.test(await descText()) && /Its page, link previews and search show it\./.test(await descText()),
      aiLine || "no line",
    );
    await desc.getByRole("button", { name: "Edit", exact: true }).click();
    const lineBox = page.locator(`#share-line-${g1}`);
    await lineBox.waitFor({ timeout: 5_000 });
    check("Edit: a text box with the line in it, the keyboard in it", (await lineBox.inputValue()) === aiLine && (await lineBox.evaluate((el) => el === document.activeElement)));
    const ownLine = "Help a fox clear every log in the forest, one jump at a time";
    await lineBox.fill(ownLine);
    await page.waitForTimeout(150);
    await shot(page, "game-share-line-edit-desktop");
    await lineBox.press("Enter");
    await desc.locator(".share__pitch", { hasText: "Help a fox" }).waitFor({ timeout: 10_000 });
    const owned = (await api("GET", `/projects/${g1}`)).body;
    check(
      "Enter saves: the owner's line shown and said to be theirs, with Use the AI's; the API keeps the build's beside it",
      owned?.ownerPitch === ownLine && owned.pitch === aiLine && /Yours\./.test(await descText()) && (await desc.getByRole("button", { name: "Use the AI's" }).isVisible()),
      `${owned?.ownerPitch} / ${owned?.pitch}`,
    );
    await page.waitForTimeout(200);
    await shot(page, "game-share-line-own-desktop");
    await v.goto(`${base}/play/${g1}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await v.locator(".play__pitch").waitFor({ timeout: 60_000 });
    const ownDescription = await v.locator('meta[name="description"]').getAttribute("content");
    check(
      "the share page: the owner's line under the name; its description the line, a full stop, then free in your browser",
      (await v.locator(".play__pitch").innerText()) === ownLine && ownDescription === `${ownLine}. Play free in your browser, no download.`,
      ownDescription ?? "no description",
    );
    // Its measure: the column's width up to 64ch (a wide game's bar is far wider than that at 1440).
    const measure = await v.locator(".play__pitch").evaluate((el) => {
      const ch = parseFloat(getComputedStyle(el).maxWidth);
      return { width: Math.round(el.getBoundingClientRect().width), column: Math.round(el.parentElement.getBoundingClientRect().width), ch: Math.round(ch) };
    });
    check("…the line as wide as its column, at most 64ch", Math.abs(measure.width - Math.min(measure.column, measure.ch)) <= 1, JSON.stringify(measure));
    await desc.getByRole("button", { name: "Use the AI's" }).click();
    await desc.locator(".share__pitch", { hasText: aiLine.slice(0, 40) }).waitFor({ timeout: 10_000 });
    // The menu moves the keyboard to Edit on the next frame (requestAnimationFrame), after the line shows: wait for it.
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Edit", null, { timeout: 2_000 }).catch(() => {});
    check(
      "Use the AI's: the build's line again, the owner's gone in the API, no Use the AI's any more, the keyboard on Edit",
      (await api("GET", `/projects/${g1}`)).body?.ownerPitch === null &&
        (await desc.getByRole("button", { name: "Use the AI's" }).count()) === 0 &&
        /Written by the AI from your game/.test(await descText()) &&
        (await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Edit",
    );
    // Escape in the box: the edit closes, the menu stays open, the line unchanged, the keyboard back on Edit.
    await desc.getByRole("button", { name: "Edit", exact: true }).click();
    await lineBox.fill("Words never saved");
    await lineBox.press("Escape");
    await page.waitForTimeout(200);
    check(
      "Escape in the box: the edit closed and the menu still open, the line unchanged, the keyboard on Edit",
      (await lineBox.count()) === 0 &&
        (await page.locator(`#share-${g1}:popover-open`).count()) === 1 &&
        (await desc.locator(".share__pitch").innerText()) === aiLine &&
        (await api("GET", `/projects/${g1}`)).body?.ownerPitch === null &&
        (await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Edit",
    );
    // A link in it: the API says no, under the box, and the line stays as it was.
    await desc.getByRole("button", { name: "Edit", exact: true }).click();
    await lineBox.fill("Play the fox game free at foxlogs.example.com before it goes");
    await lineBox.press("Enter");
    await page.locator(`#share-line-${g1}-error`).waitFor({ timeout: 10_000 });
    check(
      "a link in the description: refused, said under the box, the line unchanged",
      /links/.test(await page.locator(`#share-line-${g1}-error`).innerText()) && (await api("GET", `/projects/${g1}`)).body?.ownerPitch === null,
      await page.locator(`#share-line-${g1}-error`).innerText(),
    );
    await page.waitForTimeout(200);
    await shot(page, "game-share-line-error-desktop");
    await desc.getByRole("button", { name: "Cancel" }).click();
    await page.keyboard.press("Escape");

    // One game in the gallery (when nothing else is listed): the top game alone, no listings.
    if ((await listed()).length === 1) {
      await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await v.locator(".feature").waitFor({ timeout: 60_000 });
      check("one game in the gallery: it is the top game, with no listings under it", (await v.locator(".feature__name").innerText()) === "Fox Log Jumper" && (await v.locator(".gamecard").count()) === 0);
      check("a lone upright game still has its invitation beside it (and none at the end on a wide screen)", await v.evaluate(() => { const f = document.querySelector(".feature")?.getBoundingClientRect(); const m = document.querySelector(".explore__top .play__made")?.getBoundingClientRect(); const end = document.querySelector("main > .explore__made"); return !!f && !!m && m.left >= f.right && !!end && getComputedStyle(end).display === "none"; }));
      await noBadge(v);
      await shot(v, "explore-one-desktop");
    }
    for (const id of [g2, g3]) {
      await new Promise((r) => setTimeout(r, 30));
      await api("PATCH", `/projects/${id}`, { shared: true, listed: true });
    }

    // ---- A play: counted when the share page's frame says ready, once per page view ----------------
    const playOnce = async () => {
      await v.goto(`${base}/play/${g1}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await v.locator(".play__name").waitFor({ timeout: 60_000 });
      // A click before the page has woken up does nothing (a dev server compiles a page's script on its first visit).
      await v.waitForLoadState("networkidle");
      const sent = v.waitForResponse((r) => r.url().endsWith(`/public/games/${g1}/play`) && r.request().method() === "POST", { timeout: 120_000 });
      sent.catch(() => {}); // a frame that never starts fails below with its own error, not as this one's
      await v.getByRole("button", { name: /^Play / }).click();
      await v.locator(".gameframe[data-ready]").waitFor({ timeout: 90_000 });
      return (await sent).status();
    };
    const before = await plays(g1);
    check("the share page's game started: one play sent (204)", (await playOnce()) === 204);
    // The game's own code can't send the share page elsewhere (GameFrame's sandbox; frame-sandbox-test.mjs tries every way).
    const shareUrl = v.url();
    await v.frames().find((f) => f.url().includes("/play.html"))?.evaluate((away) => {
      document.addEventListener("pointerdown", () => { try { top.location = away; } catch (e) {} }, { once: true, capture: true });
    }, `${base}/explore?phished=1`);
    await v.locator(".gameframe__frame").click();
    await v.waitForTimeout(1000);
    check(
      "a game that tries to move the share page after a tap: the page stays (sandbox without top navigation)",
      v.url() === shareUrl && !/allow-top-navigation/.test((await v.locator(".gameframe__frame").getAttribute("sandbox")) ?? "allow-top-navigation"),
      v.url(),
    );
    await v.waitForTimeout(500);
    check("the database counts it: one more play", (await plays(g1)) === before + 1);
    let second = 0;
    v.on("request", (r) => r.url().endsWith(`/public/games/${g1}/play`) && second++);
    await v.getByRole("button", { name: "Full screen" }).click();
    await v.waitForTimeout(1200);
    await v.keyboard.press("Escape");
    await v.waitForTimeout(600);
    check("the same page view: Full screen and back send no second play", second === 0 && (await plays(g1)) === before + 1);
    await playOnce();
    await v.waitForTimeout(500);
    check("a new page view counts again (2 plays)", (await plays(g1)) === before + 2);
    await v.reload({ waitUntil: "domcontentloaded" });
    await v.locator(".play__by").waitFor({ timeout: 60_000 });
    // Each part's dot after a no-break space (PlayStage.tsx Parts): read them as plain spaces, the genre's soft hyphens gone.
    const byLine = (await v.locator(".play__by").innerText()).replace(/\u00a0/g, " ").replace(/\u00ad/g, "");
    check("the share page says its genre and plays", byLine === "Runner · Made with TypePlay · 2 plays", byLine);
    check("the share page links to the gallery", (await v.getByRole("link", { name: "More games made with TypePlay" }).getAttribute("href")) === "/explore");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".stage__version").waitFor({ timeout: 30_000 });
    check("the maker sees the plays in the game's bar", (await page.locator(".stage__version").innerText()) === "version 1 · 2 plays", await page.locator(".stage__version").innerText());
    await openShare();
    check("and in the Share menu, as figures", (await page.locator(`#share-${g1} .share__plays`).innerText()) === "2 plays");
    await page.keyboard.press("Escape");
    await page.goto(`${base}/games`, { waitUntil: "domcontentloaded" });
    await page.locator(".mine__grid a.app").first().waitFor({ timeout: 30_000 });
    check("and under the icon on /games", (await page.locator(".mine__grid a.app", { hasText: "Fox Log Jumper" }).locator(".app__stat").innerText()) === "2 plays");
    check("/games links to Explore", (await page.getByRole("link", { name: "Explore games" }).getAttribute("href")) === "/explore");
    await page.getByRole("button", { name: "Manage" }).click();
    await page.locator(".manage__row").first().waitFor({ timeout: 10_000 });
    check("Manage says shared, in the gallery, and the plays", (await page.locator(".manage__row", { hasText: "Fox Log Jumper" }).locator(".manage__meta").innerText()).includes("shared, in the gallery · 2 plays"));
    await noBadge(page);
    await shot(page, "games-manage-plays-desktop");

    // ---- /explore, signed out ------------------------------------------------------------------------
    await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await v.locator(".feature").waitFor({ timeout: 60_000 });
    check("/explore: its title", (await v.title()) === "Explore free browser games | TypePlay", await v.title());
    check("Popular: the most played this week is on top, in its frame, with this week's plays", (await v.locator(".feature__name").innerText()) === "Fox Log Jumper" && (await text(v.locator(".feature__figures"))) === "2 plays this week · Runner", await text(v.locator(".feature__figures")));
    check("an upright top game sits beside the invitation (as on an upright share page)", await v.evaluate(() => { const f = document.querySelector(".feature")?.getBoundingClientRect(); const m = document.querySelector(".explore__top .play__made")?.getBoundingClientRect(); return !!f && !!m && m.left >= f.right && Math.abs(m.top - f.top) < 2; }));
    check("the top game's frame has its size (an upright game, beside its words)", await v.locator(".feature__frame").evaluate((f) => f.getBoundingClientRect().width > 200 && f.getBoundingClientRect().height > 350));
    const names = await v.locator(".library .gamecard__name").allInnerTexts();
    check("the library: every game as a card, the top one too", ["Fox Log Jumper", "Fruit Pop", "Tiny Laps"].every((n) => names.includes(n)));
    const card = (name) => v.locator(".library .gamecard", { hasText: name });
    check("a card with no plays this week says nothing about plays, then the genre", (await card("Fruit Pop").locator(".plays").count()) === 0 && (await text(card("Fruit Pop").locator(".glist__meta"))) === "Puzzle");
    const foxPlays = card("Fox Log Jumper").locator(".plays");
    check("a card's plays: the play mark and the number, the words for screen readers and as the tooltip", (await foxPlays.locator('[aria-hidden="true"]').last().innerText()) === "2" && (await foxPlays.getAttribute("title")) === "2 plays this week" && (await foxPlays.locator(".sr-only").innerText()) === "2 plays this week");
    check("the page ends on the invitation as well", (await v.locator("main > .explore__made").count()) === 1);
    check("a card opens the game's share page", (await v.getByRole("link", { name: "Play Tiny Laps" }).getAttribute("href")) === `/play/${g3}`);
    check("the order says Popular is the one shown", (await v.locator('.library__sort [aria-checked="true"]').innerText()) === "Popular");
    const total = Number((await v.locator(".library__count").innerText()).replace(/\D/g, ""));
    check("the count says how many games the gallery has", total === (await v.locator(".library .gamecard").count()) || (await v.getByRole("button", { name: "Show more games" }).count()) === 1, String(total));
    await noBadge(v);
    await v.waitForTimeout(400);
    await shot(v, "explore-desktop");
    await shot(v, "explore-desktop-full", true);
    // New changes the cards in place: while its page is on its way (held for 2 s) its pill is chosen and the cards dim.
    await v.route(/\/public\/gallery\?sort=new/, async (route) => {
      await new Promise((r) => setTimeout(r, 2000));
      await route.continue().catch(() => {});
    });
    await v.getByRole("radio", { name: "New" }).click();
    await v.waitForTimeout(400);
    const dimmed = await v.evaluate(() => {
      const pill = document.querySelector('.library__sort [aria-checked="true"]');
      const s = pill && getComputedStyle(pill);
      return `${pill?.textContent} ${s?.backgroundColor} ${document.querySelector(".library__grid")?.getAttribute("aria-busy")}`;
    });
    check("New on its way: its pill is chosen at once (paper) and the cards dim", dimmed === "New rgb(255, 255, 255) true", dimmed);
    await shot(v, "explore-sort-pending-desktop");
    await v.locator(".library__grid:not([aria-busy])").waitFor({ timeout: 30_000 });
    await v.unroute(/\/public\/gallery\?sort=new/);
    check("New: the address follows, the page stays", new URL(v.url()).search === "?sort=new");
    check("New: the latest to join the gallery first; the top game stays the week's most played", (await v.locator(".library .gamecard__name").first().innerText()) === "Tiny Laps" && (await v.locator(".feature__name").innerText()) === "Fox Log Jumper");
    check("New: a card's plays are all its plays", (await foxPlays.getAttribute("title")) === "2 plays" && (await text(card("Fox Log Jumper").locator(".glist__meta"))).endsWith("Runner"));
    await noBadge(v);
    await shot(v, "explore-new-desktop");
    await v.getByRole("radio", { name: "All", exact: true }).click();
    await v.locator(".library__grid:not([aria-busy])").waitFor({ timeout: 30_000 });
    const az = await v.locator(".library .gamecard__name").allInnerTexts();
    check("All: every game, A to Z", az.length > 0 && az.every((n, i) => i === 0 || az[i - 1].localeCompare(n, "en", { sensitivity: "base" }) <= 0) && new URL(v.url()).search === "?sort=all", az.slice(0, 4).join(", "));
    await v.getByRole("radio", { name: "Puzzle" }).click();
    await v.locator(".library__grid:not([aria-busy])").waitFor({ timeout: 30_000 });
    const puzzles = (await v.locator(".library .glist__meta").allInnerTexts()).map((m) => m.replace(/\u00ad/g, ""));
    check("a genre: only its games, and the count says how many of all", puzzles.length > 0 && puzzles.every((m) => m.endsWith("Puzzle")) && (await v.locator(".library .gamecard__name").allInnerTexts()).includes("Fruit Pop") && / of /.test(await v.locator(".library__count").innerText()));
    await v.getByRole("radio", { name: "Any genre" }).click();
    await v.fill("#library-search", "fox LOG");
    await v.waitForFunction(() => new URL(location.href).searchParams.get("q") === "fox LOG", null, { timeout: 10_000 });
    await v.locator(".library__grid:not([aria-busy])").waitFor({ timeout: 30_000 });
    const found = await v.locator(".library .gamecard__name").allInnerTexts();
    check("search: names with every word, any case", found.includes("Fox Log Jumper") && found.every((n) => /fox/i.test(n) && /log/i.test(n)), found.join(", "));
    await v.fill("#library-search", "no game is called this");
    await v.locator(".library__none").waitFor({ timeout: 10_000 });
    check("no match: says so, with Show every game", (await v.locator(".library__none-title").innerText()) === "No game names match “no game is called this”.");
    await noBadge(v);
    await shot(v, "explore-search-none-desktop");
    await v.getByRole("button", { name: "Show every game" }).click();
    await v.locator(".library__grid:not([aria-busy])").waitFor({ timeout: 30_000 });
    check("Show every game: the search and the genre cleared, the order kept", (await v.inputValue("#library-search")) === "" && new URL(v.url()).search === "?sort=all");
    await v.goto(`${base}/explore?sort=new&genre=puzzle&q=fruit`, { waitUntil: "domcontentloaded" });
    await v.locator(".library .gamecard").first().waitFor({ timeout: 60_000 });
    check("an address with a view opens on it", (await v.locator('.library [aria-checked="true"]').allInnerTexts()).sort().join() === "New,Puzzle" && (await v.inputValue("#library-search")) === "fruit" && (await v.locator(".library .gamecard__name").allInnerTexts()).join() === "Fruit Pop");

    // ---- Report this game: from a listing, then on the share page ----------------------------------
    await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded" });
    await v.locator(".gamecard").first().waitFor({ timeout: 60_000 });
    const flag = v.getByRole("button", { name: "Report Fruit Pop" });
    await openReport(v, flag);
    const dialog = v.locator("dialog[open]");
    await v.waitForTimeout(250);
    check("a listing's flag opens the report for that game", (await dialog.locator(".dialog__title").innerText()) === "Report Fruit Pop");
    check("Send waits for a reason", await v.getByRole("button", { name: "Send report" }).isDisabled());
    await shot(v, "report-dialog-desktop");
    await v.keyboard.press("Escape");
    await v.waitForTimeout(300);
    check("Escape closes it, and the focus is back on the flag", (await dialog.count()) === 0 && (await v.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Report Fruit Pop");
    await v.goto(`${base}/play/${g2}`, { waitUntil: "domcontentloaded" });
    await openReport(v, v.getByRole("button", { name: "Report this game" }));
    await v.locator(".choice", { hasText: "Copies someone else's characters, art or music" }).click();
    await v.locator("dialog[open] textarea").fill("The fruit look like the ones in Fruit Ninja");
    check("a reason picked: Send is ready", await v.getByRole("button", { name: "Send report" }).isEnabled());
    await v.waitForTimeout(200);
    await shot(v, "report-filled-desktop");
    await v.getByRole("button", { name: "Send report" }).click();
    await dialog.locator('[role="status"]').waitFor({ timeout: 15_000 });
    check("sent: Thanks for telling us", (await dialog.locator(".dialog__title").innerText()) === "Thanks for telling us.");
    await v.waitForTimeout(300); // the thanks' 160 ms fade
    await shot(v, "report-sent-desktop");
    const rows = (await db.query(`SELECT reason, text FROM "GameReport" WHERE "projectId" = $1`, [g2])).rows;
    check("database: the report, its reason and its words, nothing about the sender", rows.length === 1 && rows[0].reason === "copied" && rows[0].text === "The fruit look like the ones in Fruit Ninja");
    await v.getByRole("button", { name: "Close" }).click();
    await openReport(v, v.getByRole("button", { name: "Report this game" }));
    await v.locator(".choice", { hasText: "Something else" }).click();
    await v.getByRole("button", { name: "Send report" }).click();
    await dialog.locator('[role="status"]').waitFor({ timeout: 15_000 });
    check("the same visitor again: thanked, not stored twice", /already have your report/.test(await dialog.locator(".dialog__text").innerText()) && (await db.query(`SELECT count(*)::int AS n FROM "GameReport" WHERE "projectId" = $1`, [g2])).rows[0].n === 1);
    await v.keyboard.press("Escape");

    // ---- An admin takes a game out of the gallery --------------------------------------------------
    check("admin gallery hide", admin("gallery", "hide", g3, "shots").status === 0);
    await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded" });
    await v.locator(".feature").waitFor({ timeout: 60_000 });
    check("hidden: out of the gallery", !(await v.locator(".gamecard__name").allInnerTexts()).includes("Tiny Laps") && (await v.locator(".feature__name").innerText()) !== "Tiny Laps");
    const still = await v.goto(`${base}/play/${g3}`, { waitUntil: "domcontentloaded" });
    check("hidden: its share page still works (200)", still?.status() === 200);
    await page.goto(`${base}/games/${g3}`, { waitUntil: "domcontentloaded" });
    await page.locator(".stage__name").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: /^(Share this game|Shared: change sharing)$/ }).click();
    await page.locator(`#share-${g3}:popover-open`).waitFor({ timeout: 5_000 });
    await page.waitForTimeout(220);
    check("the maker's Share menu says it was taken out", (await page.locator(`#gallery-state-${g3}`).innerText()) === "We took it out of the gallery after a report.");
    const hiddenSwitch = page.getByRole("switch", { name: "Show it in the gallery" });
    check("and its switch reads off and waits", (await hiddenSwitch.getAttribute("aria-checked")) === "false" && (await hiddenSwitch.isDisabled()));
    await shot(page, "game-share-gallery-hidden-desktop");
    await page.keyboard.press("Escape");
    admin("gallery", "unhide", g3);
    // The worst description on the phones below: 150 letters (the most), a 62-letter word, Georgian and emoji.
    const WORST = [...`Supercalifragilisticexpialidociousfoxjumpingoverlogsforeverandever ნაძვის ხე და თოვლი 🦊🦊 ${"Wwww ".repeat(20)}`].slice(0, 150).join("").trim();
    const worstSet = await api("PATCH", `/projects/${g1}`, { ownerPitch: WORST });
    check(`the worst description saved (${[...WORST].length} letters)`, worstSet.status === 200 && worstSet.body?.ownerPitch === WORST, worstSet.body?.message ?? "");

    // ---- Phones ------------------------------------------------------------------------------------
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    try {
      const p = await phone.newPage();
      p.on("pageerror", (e) => console.log("page error (gallery phone):", e.message));
      await p.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await p.locator(".feature").waitFor({ timeout: 60_000 });
      await noBadge(p);
      await p.waitForTimeout(400);
      await shot(p, "explore-phone");
      await shot(p, "explore-phone-full", true);
      check("phone: nothing wider than the screen", await p.evaluate(() => document.documentElement.scrollWidth <= 390));
      await openReport(p, p.getByRole("button", { name: "Report Fruit Pop" }));
      await p.waitForTimeout(250);
      await shot(p, "report-dialog-phone");
      await p.keyboard.press("Escape");
      await p.goto(`${base}/play/${g1}`, { waitUntil: "domcontentloaded" });
      await p.locator(".play__name").waitFor({ timeout: 60_000 });
      await noBadge(p);
      await shot(p, "play-report-phone", true);
      // The worst description under the name: whole, inside the screen, and Play still on the first screen at 390 x 844.
      const pitchAt = await p.evaluate(() => {
        const el = document.querySelector(".play__pitch");
        const frame = document.querySelector(".play__frame")?.getBoundingClientRect();
        return { text: el?.textContent ?? "", right: el?.getBoundingClientRect().right ?? 0, frameBottom: frame ? frame.bottom + scrollY : 0 };
      });
      check(
        "phone 390: the worst description under the name, whole, inside the screen; the game's frame (Play) still on the first screen",
        pitchAt.text === WORST && pitchAt.right <= 390 && pitchAt.frameBottom <= 844,
        `right ${Math.round(pitchAt.right)}, the frame's bottom at ${Math.round(pitchAt.frameBottom)} of 844`,
      );
      // More games under the share page: the gallery's cards, never the game itself, inside every phone width and at
      // 200% text (rendered on the server: there before any script runs).
      const moreAt = async (w) => {
        await p.setViewportSize({ width: w, height: 800 });
        await p.waitForTimeout(300);
        return p.evaluate(() => {
          const row = document.querySelector('[aria-labelledby="play-others"]');
          return {
            title: row?.querySelector("h2")?.textContent ?? null,
            cards: row?.querySelectorAll(".gamecard").length ?? 0,
            self: [...(row?.querySelectorAll("a") ?? [])].some((a) => a.getAttribute("href") === location.pathname),
            page: document.documentElement.scrollWidth,
            pitch: document.querySelector(".play__pitch")?.getBoundingClientRect().right ?? 0,
          };
        });
      };
      const more = [];
      for (const w of [390, 360, 320, 280]) more.push([w, await moreAt(w)]);
      check(
        "phone: More games under the share page (its genre's, then the gallery's), never itself, nothing wider than the screen at 390, 360, 320 and 280",
        more.every(([w, m]) => m.cards > 0 && m.cards <= 12 && !m.self && m.page <= w && m.pitch <= w && /^More /.test(m.title ?? "")),
        more.map(([w, m]) => `${w}: ${m.cards} cards, ${m.page}px, the description to ${Math.round(m.pitch)}px, "${m.title}"`).join("; "),
      );
      await doubleText(p);
      await p.waitForTimeout(400);
      const moreBig = await p.evaluate(() => document.documentElement.scrollWidth);
      check("phone 280 at 200% text: the share page with More games no wider than the screen", moreBig <= 280, `${moreBig}px`);
      await shot(p, "play-more-280-text200", true);
      await p.setViewportSize({ width: 390, height: 844 });
      await devSignIn(p, email);
      await p.goto(gameUrl, { waitUntil: "domcontentloaded" });
      await p.locator(".ws__tabs").waitFor({ timeout: 30_000 });
      await openShare(p);
      await shot(p, "game-share-gallery-phone");
      // The gallery line says search engines too (2026-11-20): two lines now, still beside its switch and inside the
      // popover, at 390 and 280 px and at 280 px with 200% text.
      const at390 = await shareFits(p, g1, 390);
      check("phone 390: the Share menu on the screen, its words inside it, the gallery line beside its switch", at390.length === 0, at390.join("; "));
      // Off and on again: the switch doesn't move as its line changes.
      const phoneSwitch = p.getByRole("switch", { name: "Show it in the gallery" });
      const at = () => phoneSwitch.evaluate((el) => Math.round(el.getBoundingClientRect().top * 10) / 10);
      const onTop = await at();
      await phoneSwitch.click();
      // Saved, not only shown: a tap while the save is in flight is ignored (Toggle's busy), so the next one waits for it.
      await p.locator(`[role="switch"][aria-labelledby="gallery-title-${g1}"][aria-checked="false"]:not([aria-busy])`).waitFor({ timeout: 30_000 });
      const offTop = await at();
      await phoneSwitch.click();
      await p.locator(`[role="switch"][aria-labelledby="gallery-title-${g1}"][aria-checked="true"]:not([aria-busy])`).waitFor({ timeout: 30_000 });
      check("phone 390: the gallery switch stays where it was, off and on", Math.abs(onTop - offTop) < 0.5 && Math.abs((await at()) - onTop) < 0.5, `${onTop} / ${offTop}`);
      await p.keyboard.press("Escape");
      await p.setViewportSize({ width: 280, height: 653 });
      await p.waitForTimeout(300);
      await openShare(p);
      const at280 = await shareFits(p, g1, 280);
      check("phone 280: the same", at280.length === 0, at280.join("; "));
      await shot(p, "game-share-gallery-280");
      await p.keyboard.press("Escape");
      // 200% text as a phone's setting gives it: the text large before the menu opens (it places itself as it opens).
      await doubleText(p);
      await p.waitForTimeout(300);
      await openShare(p);
      await p.waitForTimeout(300);
      const big = await shareFits(p, g1);
      check("phone 280 at 200% text: the words inside the menu, the gallery line beside its switch", big.length === 0, big.join("; "));
      const bigScreen = await shareFits(p, g1, 280);
      const bigPage = await p.evaluate(() => document.documentElement.scrollWidth);
      check("phone 280 at 200% text: the page no wider than the screen (the game's bar fits), the menu on it", bigScreen.length === 0 && bigPage <= 280, `${bigScreen.join("; ") || "on the screen"}; the page ${bigPage} px wide`);
      await shot(p, "game-share-gallery-280-text200");
      // The worst description in the menu at 280 px and 200% text, then its edit box (doubled too: it is new).
      await p.locator(`#share-${g1} .share__line`).scrollIntoViewIfNeeded();
      await shot(p, "game-share-line-280-text200");
      await p.locator(`#share-${g1} .share__line`).getByRole("button", { name: "Edit", exact: true }).click();
      await p.locator(`#share-line-${g1}`).waitFor({ timeout: 5_000 });
      await p.evaluate(() =>
        document.querySelectorAll(".share__edit, .share__edit *").forEach((el) => {
          const cs = getComputedStyle(el);
          el.style.fontSize = `${parseFloat(cs.fontSize) * 2}px`;
          if (cs.lineHeight.endsWith("px")) el.style.lineHeight = `${parseFloat(cs.lineHeight) * 2}px`;
        }),
      );
      await p.waitForTimeout(300);
      await p.locator(`#share-line-${g1}`).scrollIntoViewIfNeeded();
      const editBig = await shareFits(p, g1, 280);
      check("phone 280 at 200% text: the worst description's edit box and its buttons inside the menu, on the screen", editBig.length === 0, editBig.join("; "));
      await shot(p, "game-share-line-edit-280-text200");
      await p.keyboard.press("Escape");
      await api("PATCH", `/projects/${g1}`, { ownerPitch: null });
    } finally {
      await phone.close();
    }

    // ---- Worst cases, planted: 300 games, long and unbreakable names, 9,999,999 plays, pictures missing
    // or broken, a wide game on top; then Show more, a phone and 320 px. -----------------------------
    const g1Build = (await api("GET", `/projects/${g1}`)).body?.buildId;
    mkdirSync(join(BUILDS, wideBuild), { recursive: true });
    for (const f of ["game.json", "index.pck"]) copyFileSync(join(BUILDS, "robot-runner", f), join(BUILDS, wideBuild, f));
    const widePoster = join(root, "packages/agent/output/runner-v2/export/screenshot-start.png");
    if (existsSync(widePoster)) copyFileSync(widePoster, join(BUILDS, wideBuild, "poster.png"));
    const names300 = [
      "The Extraordinarily Long Adventure of Captain Whiskerbottom!",
      "Supercalifragilisticexpialidociousmegaultrarunnerdeluxeedition",
      "A",
      "🐸 Frog Hop: the Lily Pad Leap 🐸",
      "კატის დიდი ხტუნვა",
      "ねこのジャンプ大冒険",
      "Space Rocks",
      "Untitled game 7",
    ];
    await db.query(`INSERT INTO "User" (id, email) VALUES ($1, $2)`, [worstId, `gallery-worst-${stamp}@dev.test`]);
    const n = 300;
    const ids = Array.from({ length: n }, (_, i) => `wst${stamp}${String(i).padStart(3, "0")}`);
    const rowName = (i) => (i === 0 ? names300[0] : `${names300[i % names300.length]}${i % names300.length === 2 ? "" : ` ${i}`}`.slice(0, 60));
    const orient = ids.map((_, i) => (i === 0 || i % 9 === 4 ? "landscape" : "portrait"));
    const build = ids.map((_, i) => (orient[i] === "landscape" ? wideBuild : i % 7 === 3 ? `wst${stamp}gone-v1` : g1Build));
    const poster = ids.map((_, i) => i % 5 !== 2);
    await db.query(
      `INSERT INTO "Project" (id, "ownerId", name, orientation, "currentVersion", shared, "sharedAt", listed, "listedAt", "createdAt", "updatedAt")
       SELECT id, $2, name, o::"Orientation", 1, true, now(), true, now() AT TIME ZONE 'UTC' - (k || ' minutes')::interval, now(), now()
       FROM unnest($1::text[], $3::text[], $4::text[], $5::int[]) AS t(id, name, o, k)`,
      [ids, worstId, ids.map((_, i) => rowName(i)), orient, ids.map((_, i) => i + 10)],
    );
    await db.query(
      `INSERT INTO "Version" (id, "projectId", n, label, "buildId", commit, poster)
       SELECT gen_random_uuid()::text, id, 1, 'planted', b, 'planted', p FROM unnest($1::text[], $2::text[], $3::bool[]) AS t(id, b, p)`,
      [ids, build, poster],
    );
    await db.query(
      `INSERT INTO "PlayCount" ("projectId", day, count)
       SELECT id, (now() AT TIME ZONE 'UTC')::date, c FROM unnest($1::text[], $2::int[]) AS t(id, c)`,
      [ids, ids.map((_, i) => (i === 0 ? 9_999_999 : i < 4 ? [0, 1_234, 999_999, 12_345][i] : (n - i) * 3))],
    );
    // Their genres, as a build or listing keeps them (the gallery filters by the column).
    for (const [i, g] of [[0, "towerdefence"], [1, "runner"], [2, "puzzle"], [3, "racer"]]) await db.query(`UPDATE "Project" SET genre = $2::"Genre" WHERE id = $1`, [ids[i], g]);
    await v.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await v.locator(".feature").waitFor({ timeout: 60_000 });
    check("worst case: the wide game on top with 9,999,999 plays says 10M plays", (await v.locator(".feature").getAttribute("data-orientation")) === "landscape" && (await text(v.locator(".feature__figures"))) === "10M plays this week · Tower defence", await text(v.locator(".feature__figures")));
    // A failed picture is swapped for the drawn tile a moment after it fails: wait for that, don't sample once.
    const noBroken = await v
      .waitForFunction(() => [...document.querySelectorAll(".gamecard__pic img")].every((i) => !(i.complete && i.naturalWidth === 0)), null, { timeout: 10_000 })
      .then(() => true, () => false);
    check("worst case: pictures that fail (before or after the page woke up) show the drawn tile, not a broken image", noBroken && (await v.locator(".gamecard__pic svg").count()) > 0);
    check("worst case: a 60-letter name on top stays inside the stage", await v.evaluate(() => { const n = document.querySelector(".feature__name"); const s = document.querySelector(".feature"); return !!n && !!s && n.getBoundingClientRect().right <= s.getBoundingClientRect().right + 1; }));
    const counts = await Promise.all(["1.2K", "1M", "12.3K"].map((n) => v.locator(`.library .plays[title="${n} plays this week"]`, { hasText: n }).count()));
    check("worst case: big counts read short (1.2K, 1M, 12.3K), on one line with the play mark", counts.every((c) => c > 0) && (await v.locator(".library .plays").evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height < 24))), counts.join());
    const first = await v.locator(".library .gamecard").count();
    check("worst case: the library's first page is 24 cards, and says how many there are in all", first === 24 && (await v.locator(".library__shown").innerText()).startsWith("24 of "), String(first));
    await noBadge(v);
    await v.waitForTimeout(800);
    await shot(v, "explore-worst-desktop");
    await v.getByRole("button", { name: "Show more games" }).click();
    await v.waitForFunction((k) => document.querySelectorAll(".gamecard").length > k, first, { timeout: 30_000 });
    await v.getByRole("button", { name: "Show more games" }).click();
    await v.waitForFunction((k) => document.querySelectorAll(".gamecard").length > k + 24, first, { timeout: 30_000 });
    const shown = await v.locator(".gamecard__link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    check("Show more twice: 24 more each time, no game twice", shown.length === first + 48 && new Set(shown).size === shown.length, String(shown.length));
    const clamped = await v.locator(".gamecard__name").evaluateAll((els) => els.every((e) => e.clientHeight <= Math.ceil(parseFloat(getComputedStyle(e).lineHeight) * 2) + 2));
    check("long names stop at two lines", clamped);
    await noBadge(v);
    await shot(v, "explore-worst-desktop-full", true);
    const small = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    try {
      const s = await small.newPage();
      await s.goto(`${base}/explore`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await s.locator(".feature").waitFor({ timeout: 60_000 });
      await noBadge(s);
      await s.waitForTimeout(600);
      await shot(s, "explore-worst-phone");
      await shot(s, "explore-worst-phone-full", true);
      await s.setViewportSize({ width: 320, height: 640 });
      await s.waitForTimeout(400);
      check("320 px: nothing wider than the screen", await s.evaluate(() => document.documentElement.scrollWidth <= 320));
      await shot(s, "explore-worst-320");
      await shot(s, "explore-worst-320-full", true);
      await openReport(s, s.locator(".glist__report").first());
      await s.waitForTimeout(250);
      check("320 px: the report dialog fits", await s.evaluate(() => { const d = document.querySelector("dialog[open]"); return !!d && d.getBoundingClientRect().width <= 320 && document.documentElement.scrollWidth <= 320; }));
      await shot(s, "report-dialog-320");
    } finally {
      await small.close();
    }
  } finally {
    await ctx.close();
    await visitor.close();
    // The planted rows go with their user (cascade); the wide build too.
    await db.query(`DELETE FROM "User" WHERE id = $1`, [worstId]).catch(() => {});
    rmSync(join(BUILDS, wideBuild), { recursive: true, force: true });
    await db.end();
  }
}

// Alone: a browser of its own, the same helpers as shot-app.mjs, and the test account closed at the end.
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const out = process.argv[2] ?? join(import.meta.dirname, "../../../.impeccable/review/gallery");
  // Never the local site's stack or typeplay_dev by default: a stack of its own unless both addresses are given.
  const stack = process.argv[3] && process.argv[4] ? null : await startStack("gallery", await useOwnStack("gallery", 3));
  const base = stack?.base ?? process.argv[3];
  const apiBase = stack?.apiBase ?? process.argv[4];
  mkdirSync(out, { recursive: true });
  const stamp = Date.now().toString(36);
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
  };
  const shot = async (page, name, full = false) => {
    await pageShot(page, { path: join(out, `${name}.png`), fullPage: full });
    console.log("wrote", name);
  };
  const devSignIn = async (page, email, prompt = "Make an endless runner where a cat jumps over boxes") => {
    await page.goto(`${base}/create?prompt=${encodeURIComponent(prompt)}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.locator("#dev-email").waitFor({ timeout: 60_000 });
    await page.fill("#dev-email", email);
    await page.getByRole("button", { name: "Dev sign-in" }).click();
    await page.getByRole("button", { name: "Build my game" }).waitFor({ timeout: 30_000 });
    await page.locator(".make__balance b").waitFor({ timeout: 30_000 });
  };
  const serverDir = join(import.meta.dirname, "../../server");
  const admin = (...args) =>
    spawnSync(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", ...args], { cwd: serverDir, encoding: "utf8", env: { ...process.env, ADMIN_NAME: "shots" }, windowsHide: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const email = galleryEmail(stamp);
  try {
    await galleryPart({ browser, base, apiBase, email, check, shot, devSignIn, admin, stamp });
  } catch (e) {
    check(`the gallery part ran through (${e.message})`, false);
  } finally {
    await browser.close();
    // Whatever happened, the test account goes (its games, builds, plays, reports and rows with it); 401 = never made.
    const closed = await fetch(`${apiBase}/me`, { method: "DELETE", headers: { Authorization: `Bearer dev:${email}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) })
      .then((r) => r.status)
      .catch(() => 0);
    check("cleanup: the test account closed", closed === 200 || closed === 401, String(closed));
    stack?.stop();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
  process.exit(failed.length ? 1 : 0);
}
