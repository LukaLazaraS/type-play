// The admin panel's walk-through (apps/server/README.md "Admin panel"), on a stack of its own (dev-env.mjs useOwnStack:
// ports picked free, a database of its own, never typeplay_dev): the API with ADMIN_EMAILS = a test admin, seeded with a
// handful of users, games (a 60-letter name, an unbreakable address), runs, plays and a payment; then every admin page
// at 1440x900 and 390x844, signed in as the admin, and once as a normal user (the site's "No such screen"). Build the API
// first (npm run build -w @typeplay/server), then, through the CPU limiter:
//   node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-admin.mjs [outDir] [--hold]
// Shots in .impeccable/review/admin/. --hold keeps the stack up afterwards (Ctrl+C ends it) and prints the address and
// the admin's dev sign-in, for a walk-through by hand.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { pageShot, startStack, useOwnStack } from "./dev-env.mjs";

const root = join(import.meta.dirname, "../../..");
const hold = process.argv.includes("--hold");
const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? join(root, ".impeccable/review/admin");
mkdirSync(out, { recursive: true });
const ports = await useOwnStack("admin", 3);
const ADMIN = "luka.admin@dev.test";
const stack = await startStack("admin", ports, { api: { ADMIN_EMAILS: ADMIN, HEALTH_REPORT: "0", CLOUDFLARE_ANALYTICS_TOKEN: "" } });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const devId = (email) => `dev-${email.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
const signIn = (email) => fetch(`${stack.apiBase}/me`, { headers: { Authorization: `Bearer dev:${email}` } });

let browser = null;
try {
  // ---- seed: people, games, runs, plays, money ----
  const people = [ADMIN, "nino@dev.test", "giorgi@dev.test", `${"unbreakable".repeat(6)}@a-very-long-company-name.example`, "normal@dev.test"];
  for (const p of people) await signIn(p);
  const [a, nino, giorgi, longOne] = people.map(devId);
  await db.query(`UPDATE "User" SET "signupSource" = 'tiktok' WHERE id = $1`, [nino]);
  await db.query(`UPDATE "User" SET "signupSource" = 'google.com' WHERE id = $1`, [giorgi]);
  const games = [
    ["adminshot1", nino, "Cat Puzzle Party", true, true, "puzzle", "make a puzzle game with cats"],
    ["adminshot2", giorgi, "Road Rush", true, false, "racer", "a racing game on a mountain road"],
    ["adminshot3", longOne, "ჩემი ძალიან გრძელი თამაშის სახელი რომელიც არასოდეს მთავრდება და ისევ გრძელდება", false, false, "runner", "make a puzzle game with cats"],
    ["adminshot4", a, "Our Showpiece", false, false, "arcade", "an arcade shooter with neon colours"],
    ["adminshot5", nino, "Tower Tiles", true, true, "towerdefence", "tower defence with tiny robots"],
  ];
  for (const [id, owner, name, shared, listed, genre, prompt] of games) {
    await db.query(
      `INSERT INTO "Project" (id, "ownerId", name, shared, "sharedAt", listed, "listedAt", genre, "currentVersion", "updatedAt")
       VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN now() END, $5, CASE WHEN $5 THEN now() END, $6::"Genre", 1, now())`,
      [id, owner, name, shared, listed, genre],
    );
    await db.query(`INSERT INTO "Version" (id, "projectId", n, label, "buildId", commit, poster) VALUES (gen_random_uuid()::text, $1, 1, $2, 'robot-runner', 'abc', true)`, [id, prompt]);
    await db.query(`INSERT INTO "Message" (id, "projectId", "authorId", role, text, "createdAt") VALUES (gen_random_uuid()::text, $1, $2, 'user', $3, now() - interval '2 hours')`, [id, owner, prompt]);
    await db.query(
      `INSERT INTO "Message" (id, "projectId", "authorId", role, text, status, model, "versionN", "costUsd", credits, "createdAt", "startedAt", "finishedAt")
       VALUES (gen_random_uuid()::text, $1, $2, 'agent', 'Built it: tap to jump, collect the stars.', 'done', 'smart', 1, 0.16, 3.2, now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour')`,
      [id, owner],
    );
    await db.query(`INSERT INTO "PlayCount" ("projectId", day, count) VALUES ($1, (now() AT TIME ZONE 'UTC')::date, $2)`, [id, 3 + id.length]);
  }
  for (const [i, text] of ["The build failed: the game didn't start (Godot error 12).", "The build failed: the game didn't start (Godot error 7).", "It took too long: stopped after 40 minutes."].entries())
    await db.query(
      `INSERT INTO "Message" (id, "projectId", "authorId", role, text, status, model, "costUsd", attempt, "createdAt", "startedAt", "finishedAt")
       VALUES (gen_random_uuid()::text, 'adminshot2', $1, 'agent', $2, 'failed', 'fast', 0.02, $3, now() - make_interval(hours => $4), now(), now())`,
      [giorgi, text, i === 0 ? 2 : 1, i + 3],
    );
  await db.query(
    `INSERT INTO "Payment" (id, "userId", kind, origin, "priceId", "paidCents", "taxCents", "totalCents", currency, "paidAt", "refundableUntil", "eventId", raw)
     VALUES ('txn_adminshot', $1, 'plan', 'web', 'pri_test', 2000, 0, 2000, 'USD', now(), now() + interval '14 days', 'evt_shot', '{}')`,
    [nino],
  );
  await db.query(`INSERT INTO "GameReport" (id, "projectId", reason, text) VALUES (gen_random_uuid()::text, 'adminshot1', 'copied', 'Looks like another game')`);
  await db.query(`INSERT INTO "Feedback" (id, "userId", page, text, "projectId") VALUES ('adminshotfb', $1, '/games/adminshot2', 'The car falls through the road after the second jump.', 'adminshot2')`, [giorgi]);

  browser = await chromium.launch({ channel: "msedge", headless: true });
  const pages = [
    ["overview", "/admin", "Today"],
    ["users", "/admin/users", "Users"],
    ["user", `/admin/users/${giorgi}`, "Recent runs"],
    ["games", "/admin/games", "Games"],
    ["game", "/admin/games/adminshot2", "Chat"],
    ["gallery", "/admin/gallery", "In the gallery"],
    ["issues", "/admin/issues", "Failed builds"],
    ["marketing", "/admin/marketing", "Sign-ups by source"],
  ];
  const fits = (page) => page.evaluate((vw) => document.documentElement.scrollWidth <= vw + 1, page.viewportSize().width);
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await ctx.addInitScript((email) => localStorage.setItem("typeplay.devEmail", email), ADMIN);
    const page = await ctx.newPage();
    for (const [name, path, heading] of pages) {
      await page.goto(stack.base + path);
      const seen = await page.getByRole("heading", { name: heading }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
      check(`${name} at ${w}: shows "${heading}"`, seen);
      check(`${name} at ${w}: nothing wider than the screen`, await fits(page));
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => (e.style.display = "none"))).catch(() => {});
      await pageShot(page, { path: join(out, `${name}-${w}.png`), fullPage: true });
    }
    if (w === 1440) {
      await page.goto(`${stack.base}/admin/gallery`);
      await page.getByRole("button", { name: "Pin to top: Cat Puzzle Party" }).click();
      const pinned = await page.getByRole("button", { name: "Unpin: Cat Puzzle Party" }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
      check("gallery: Pin to top works from the page", pinned);
      await page.goto(`${stack.base}/admin/users`);
      await page.getByRole("searchbox").fill("giorgi");
      const one = await page.waitForFunction(() => document.querySelectorAll(".datarows__row").length === 1, null, { timeout: 15_000 }).then(() => true, () => false);
      check("users: the search narrows the list to one", one);
      await page.locator(".datarows__link").first().click();
      check("users: a row opens the user", await page.waitForURL(/\/admin\/users\/dev-giorgi/, { timeout: 15_000 }).then(() => true, () => false));
    }
    await ctx.close();
  }
  // A normal user and a signed-out visitor: the site's "No such screen", no numbers.
  for (const who of ["normal@dev.test", null]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (who) await ctx.addInitScript((email) => localStorage.setItem("typeplay.devEmail", email), who);
    const page = await ctx.newPage();
    await page.goto(`${stack.base}/admin`);
    const nope = await page.getByRole("heading", { name: "No such screen." }).waitFor({ timeout: 60_000 }).then(() => true, () => false);
    check(`${who ? "a normal user" : "signed out"}: "No such screen", no admin tabs`, nope && !(await page.getByRole("navigation", { name: "Admin" }).count()));
    await pageShot(page, { path: join(out, `refused-${who ? "normal" : "out"}.png`) });
    await ctx.close();
  }
  check("the dev log has no instant-navigation warning for /admin", !/instant navigation/i.test(stack.siteLog()), stack.siteLog().match(/.*instant navigation.*/i)?.[0]);
  const h1s = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((email) => localStorage.setItem("typeplay.devEmail", email), ADMIN);
    const page = await ctx.newPage();
    const bad = [];
    for (const [name, path] of pages) {
      await page.goto(stack.base + path);
      await page.locator("h1").first().waitFor({ timeout: 60_000 }).catch(() => {});
      if ((await page.locator("main h1").count()) !== 1) bad.push(name);
    }
    await ctx.close();
    return bad;
  })();
  check("every admin page has one h1", !h1s.length, h1s.join(", "));
  if (hold) {
    console.log(`\nholding: ${stack.base}/admin  (dev sign-in on /create or /account as ${ADMIN}; Ctrl+C ends it)`);
    await new Promise(() => {});
  }
} catch (e) {
  check("the walk-through ran", false, e instanceof Error ? e.stack : String(e));
} finally {
  await browser?.close().catch(() => {});
  await db.end().catch(() => {});
  stack.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `; failed: ${failed.map((f) => f.name).join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
