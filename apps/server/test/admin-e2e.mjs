// End-to-end test of the admin panel's API (apps/server/README.md "Admin panel") against an API of its own on a free port
// (DEV_AUTH=1, ADMIN_EMAILS = one test admin), on a database of the run's own (test/test-db.mjs):
//   npm run build -w @typeplay/server && npm run test:admin:e2e -w @typeplay/server
// Every /admin route answers 403 for no sign-in, a bad token and a normal user; the numbers match the fixture rows written
// here; the gallery's writes can't touch a game whose owner didn't put it in the gallery (only "Ask the owner"), and the
// owner's answer; the sign-up source is kept once.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pg from "pg";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
{
  const appTs = readFileSync(join(root, "apps/web/src/content/app.ts"), "utf8");
  const pick = (marker) => appTs.match(new RegExp(`"([^"]+)", // ${marker}`))?.[1] ?? "";
  process.env.SUPABASE_URL ||= pick("supabase:url");
  process.env.SUPABASE_PUBLISHABLE_KEY ||= pick("supabase:publishableKey");
}
await useTestDatabase();
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const stamp = Date.now().toString(36);
const who = (name) => `dev:adm-${stamp}-${name}@test.local`;
const A = who("admin");
const N = who("normal");
const P1 = who("lister"); // lists their game
const P2 = who("sharer"); // shares, never lists
const P3 = who("private"); // keeps it private
const devId = (t) => `dev-${t.slice(4).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) if (await test()) return true;
  return false;
};
async function api(token, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];

let child = null;
let log = "";
try {
  child = spawn(process.execPath, ["dist/main.js"], {
    cwd: here,
    env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", BILLING_JOBS: "0", BETA_INVITE_ONLY: "", HEALTH_REPORT: "0", ADMIN_EMAILS: A.slice(4), CLOUDFLARE_ANALYTICS_TOKEN: "" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", (d) => (log = (log + d).slice(-30_000)));
  child.stderr.on("data", (d) => (log = (log + d).slice(-30_000)));
  if (!(await until(async () => (await fetch(`${API}/health`).then((r) => r.json()).catch(() => null))?.agent === "fake"))) throw new Error(`the API did not start: ${log.slice(-1500)}`);

  for (const t of [A, N, P1, P2, P3]) {
    const r = await api(t, "GET", "/me");
    if (r.status !== 200) throw new Error(`sign-in ${t}: ${r.status} ${JSON.stringify(r.body)}`);
  }
  const [a, p1, p2, p3] = [A, P1, P2, P3].map(devId);

  console.log("the sign-up source");
  ok((await api(P1, "POST", "/me/source", { source: "TikTok" })).status === 200, "POST /me/source: 200");
  ok((await api(P1, "POST", "/me/source", { source: "google.com" })).status === 200, "a second one: 200 too");
  ok((await one(`SELECT "signupSource" s FROM "User" WHERE id = $1`, [p1])).s === "tiktok", "the first one is kept, lower case");
  ok((await api(P2, "POST", "/me/source", { source: "<script>" })).status === 400, "a source with odd letters: 400");
  await db.query(`UPDATE "User" SET "createdAt" = now() - interval '3 days' WHERE id = $1`, [p3]);
  await api(P3, "POST", "/me/source", { source: "late" });
  ok((await one(`SELECT "signupSource" s FROM "User" WHERE id = $1`, [p3])).s === null, "an account older than a day keeps none");
  await db.query(`UPDATE "User" SET "createdAt" = now() WHERE id = $1`, [p3]);

  // The fixtures: four built games, their messages, plays and one payment, written straight into the database.
  const [g1, g2, g3, g4] = [`ga${stamp}`.slice(0, 9) + "1", `ga${stamp}`.slice(0, 9) + "2", `ga${stamp}`.slice(0, 9) + "3", `ga${stamp}`.slice(0, 9) + "4"];
  const game = (id, owner, name, shared, listed, genre) =>
    db.query(
      `INSERT INTO "Project" (id, "ownerId", name, shared, "sharedAt", listed, "listedAt", genre, "currentVersion", "updatedAt")
       VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN now() END, $5, CASE WHEN $5 THEN now() END, $6::"Genre", 1, now())`,
      [id, owner, name, shared, listed, genre],
    );
  await game(g1, p1, "Cat Puzzle", true, true, "puzzle");
  await game(g2, p2, "Road Rush", true, false, "racer");
  await game(g3, p3, "Secret Cats", false, false, "puzzle");
  await game(g4, a, "Our Showpiece", false, false, "arcade");
  for (const id of [g1, g2, g3, g4]) await db.query(`INSERT INTO "Version" (id, "projectId", n, label, "buildId", commit) VALUES (gen_random_uuid()::text, $1, 1, 'first', $1 || '-v1', 'abc')`, [id]);
  const msg = (project, author, role, text, { status = null, v = null, usd = null, ago = 0, attempt = 1 } = {}) =>
    db.query(
      `INSERT INTO "Message" (id, "projectId", "authorId", role, text, status, "versionN", "costUsd", attempt, "createdAt", "startedAt", "finishedAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3::"Role", $4, $5::"MessageStatus", $6, $7, $8, now() - make_interval(days => $9),
         CASE WHEN $3 = 'agent' THEN now() - make_interval(days => $9) END, CASE WHEN $3 = 'agent' THEN now() - make_interval(days => $9) END)`,
      [project, author, role, text, status, v, usd, attempt, ago],
    );
  await msg(g1, p1, "user", "Make a puzzle game with cats");
  await msg(g1, p1, "agent", "Built it.", { status: "done", v: 1, usd: 0.1 });
  await msg(g2, p2, "user", "A racing game");
  await msg(g2, p2, "agent", "Built it.", { status: "done", v: 1, usd: 0.2 });
  await msg(g2, p2, "agent", "The build failed: Godot error 7", { status: "failed", usd: 0.03, attempt: 2 });
  await msg(g3, p3, "user", "make a  puzzle game with CATS", { ago: 10 });
  await msg(g3, p3, "agent", "The build failed: Godot error 12", { status: "failed", usd: 0.05, ago: 10 });
  await db.query(`INSERT INTO "PlayCount" ("projectId", day, count) VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 5), ($1, (now() AT TIME ZONE 'UTC')::date - 3, 2), ($2, (now() AT TIME ZONE 'UTC')::date, 1)`, [g1, g2]);
  await db.query(
    `INSERT INTO "Payment" (id, "userId", kind, origin, "priceId", "paidCents", "taxCents", "totalCents", currency, "paidAt", "refundableUntil", "refundedCents", status, "eventId", raw)
     VALUES ($1, $2, 'plan', 'web', 'pri_test', 2000, 0, 2000, 'USD', now(), now() + interval '14 days', 500, 'partly_refunded', 'evt_test', '{}')`,
    [`txn_${stamp}`, p1],
  );

  console.log("403 for everyone but ADMIN_EMAILS");
  const routes = [["GET", "/admin/me"], ["GET", "/admin/overview"], ["GET", "/admin/users"], ["GET", `/admin/users/${p1}`], ["GET", "/admin/games"], ["GET", `/admin/games/${g3}`], ["GET", "/admin/gallery"], ["GET", "/admin/issues"], ["GET", "/admin/marketing"], ["POST", `/admin/gallery/${g1}`]];
  for (const [method, path] of routes) {
    const body = method === "POST" ? { action: "hide" } : undefined;
    const [none, bad, normal, admin] = await Promise.all([api(null, method, path, body), api("not-a-token", method, path, body), api(N, method, path, body), method === "GET" ? api(A, method, path) : null]);
    ok(none.status === 403 && bad.status === 403 && normal.status === 403 && normal.body?.error === "admin_only", `${method} ${path}: 403 signed out, bad token, normal user (${none.status}/${bad.status}/${normal.status})`);
    if (admin) ok(admin.status === 200, `${method} ${path}: 200 for the admin (${admin.status})`);
  }
  // AdminController is @Public() (AdminGuard reads the token itself; the e2e's public-surface check lists it), so every
  // route on it must be in the list above: one added later without a 403 check fails here.
  {
    const src = readFileSync(join(here, "src/admin/admin.controller.ts"), "utf8");
    const adminPart = src.slice(src.indexOf('@Controller("admin")'), src.indexOf("@Controller(", src.indexOf('@Controller("admin")') + 1));
    const declared = [...adminPart.matchAll(/@(Get|Post|Put|Patch|Delete)\("([^"]*)"\)/g)].map(([, m, p]) => `${m.toUpperCase()} /admin/${p.replace(/:[a-z]+/gi, ":id")}`).sort();
    const tested = routes.map(([m, p]) => `${m} ${[p1, g1, g3].reduce((q, id) => q.replace(`/${id}`, "/:id"), p)}`).sort();
    ok(declared.length > 0 && declared.join() === tested.join(), `every route of the public AdminController has its 403 check (declared ${declared.join(", ")}; tested ${tested.join(", ")})`);
  }
  ok((await one(`SELECT "hiddenAt" h FROM "Project" WHERE id = $1`, [g1])).h === null, "the normal user's hide changed nothing");

  // A charged run's ledger rows: the charge (negative) and a correction back (positive), as the ledger writes them.
  await db.query(`INSERT INTO "CreditEntry" (id, "userId", amount, tenths, kind) VALUES (gen_random_uuid()::text, $1, -3.2, -32, 'charge'), (gen_random_uuid()::text, $1, 1.0, 10, 'refund')`, [p1]);
  const unverified = await api(`dev:unverified:${A.slice(4)}`, "GET", "/admin/overview");
  ok(unverified.status === 403 && unverified.body?.error === "admin_only", "the admin's email not confirmed by the provider: 403");

  console.log("the overview's numbers");
  const o = (await api(A, "GET", "/admin/overview")).body;
  ok(o.signUps.day === 5 && o.signUps.month === 5, `sign-ups: 5 today (${o.signUps.day})`);
  ok(o.active.day === 2 && o.active.month === 3, `active: 2 today, 3 in 30 days (${o.active.day}, ${o.active.month})`);
  ok(o.builds.started.day === 3 && o.builds.started.week === 3 && o.builds.started.month === 4, `builds started 3 / 3 / 4 (${JSON.stringify(o.builds.started)})`);
  ok(o.builds.built.day === 2 && o.builds.failed.day === 1 && o.builds.failed.month === 2, "built 2 today, failed 1 today and 2 in 30 days");
  ok(o.plays.all.day === 6 && o.plays.all.week === 8 && o.plays.gallery.week === 7, `plays 6 today, 8 this week, 7 of them in the gallery (${JSON.stringify(o.plays)})`);
  ok(o.income.grossCents.day === 2000 && o.income.refundedCents.day === 500 && o.income.netCents.month === 1500, "income: $20 gross, $5 refunded, $15 net");
  ok(near(o.aiSpendUsd.day, 0.33) && near(o.aiSpendUsd.month, 0.38), `AI spend $0.33 today, $0.38 in 30 days (${o.aiSpendUsd.day}, ${o.aiSpendUsd.month})`);
  ok(o.funnel.signUps === 5 && o.funnel.firstBuild === 2 && o.funnel.paid === 1 && o.funnel.visitors === null, "funnel: 5 sign-ups, 2 first builds, 1 paid, visits not connected");
  ok(o.totals.users === 5 && o.totals.games === 4 && o.totals.shared === 2 && o.totals.listed === 1 && o.totals.payers === 1, `totals ${JSON.stringify(o.totals)}`);
  ok(o.visits.connected === false && /CLOUDFLARE_ANALYTICS_TOKEN/.test(o.visits.setup), "visits: not connected, with the steps");
  ok(near(o.credits.used.day, 2.2) && near(o.credits.used.month, 2.2), `credits used: 3.2 charged less 1 given back (${o.credits.used.day})`);
  ok(o.credits.free.day === 100, `free credits granted today: 5 × 20 (${o.credits.free.day})`);

  console.log("users and games");
  const us = (await api(A, "GET", "/admin/users")).body;
  ok(us.length === 5, `5 users listed (${us.length})`);
  const u1 = (await api(A, "GET", `/admin/users?q=${encodeURIComponent("lister")}`)).body;
  ok(u1.length === 1 && u1[0].paidCents === 1500 && u1[0].builds === 1 && u1[0].games === 1 && u1[0].source === "tiktok", "search finds the lister: $15 paid, 1 build, 1 game, from tiktok");
  const ud = (await api(A, "GET", `/admin/users/${p2}`)).body;
  ok(ud.gameList.length === 1 && ud.runs.length === 2 && ud.failed === 1, "a user's page: their game, 2 runs, 1 failed");
  ok((await api(A, "GET", "/admin/users/nobody")).status === 404, "an unknown user: 404");
  const listed = (await api(A, "GET", "/admin/games?state=listed")).body;
  ok(listed.length === 1 && listed[0].id === g1 && listed[0].plays === 7, "games: the listed one, 7 plays");
  const priv = (await api(A, "GET", "/admin/games?state=private")).body.map((x) => x.id).sort();
  ok(JSON.stringify(priv) === JSON.stringify([g3, g4].sort()), "games: the two private ones, another player's included");
  const gd = (await api(A, "GET", `/admin/games/${g3}`)).body;
  ok(gd.chat.length === 2 && gd.runs[0].status === "failed" && gd.versionsList[0].buildId === `${g3}-v1`, "a private game's page: its chat, its failed run, its build");

  console.log("issues and marketing");
  const is = (await api(A, "GET", "/admin/issues")).body;
  ok(is.failedBuilds.length === 1 && is.failedBuilds[0].count === 2 && /Godot error #/.test(is.failedBuilds[0].reason), "failed builds grouped by reason: one reason, 2 runs");
  ok(is.retried.length === 1 && is.retried[0].projectId === g2, "the retried run");
  const mk = (await api(A, "GET", "/admin/marketing")).body;
  const tik = mk.sources.find((s) => s.source === "tiktok");
  ok(tik && tik.signUps === 1 && tik.firstBuild === 1 && tik.payers === 1 && tik.paidCents === 1500, "tiktok: 1 sign-up, 1 first build, 1 payer, $15");
  ok(mk.sources.find((s) => s.source === "direct")?.signUps === 4, "direct: 4");
  ok(mk.prompts[0].text === "make a puzzle game with cats" && mk.prompts[0].count === 2, "the top first prompt, said the same way twice");
  ok(mk.words.find((w) => w.word === "puzzle")?.count === 2 && mk.genres[0].genre === "puzzle" && mk.genres[0].games === 2, "puzzle: 2 prompts, 2 games");
  ok(!JSON.stringify(mk).includes("@test.local"), "marketing names no one");

  console.log("the gallery: what we may touch");
  const gal = (await api(A, "GET", "/admin/gallery")).body;
  ok(gal.listed.map((x) => x.id).join() === g1 && gal.askable.map((x) => x.id).join() === g2 && gal.ours.map((x) => x.id).join() === g4, "listed: the lister's; askable: the sharer's; ours: the admin's");
  ok(!JSON.stringify(gal).includes(g3), "a private player game is not offered at all");
  for (const action of ["hide", "unhide", "pin", "up", "list"]) {
    const r = await api(A, "POST", `/admin/gallery/${g2}`, { action });
    ok(r.status === 403 && r.body.error === "not_opted_in", `${action} on a shared game its owner didn't list: 403 not_opted_in`);
  }
  for (const action of ["list", "hide"]) ok((await api(A, "POST", `/admin/gallery/${g3}`, { action })).status === 403, `${action} on a private player game: 403`);
  ok((await api(A, "POST", `/admin/gallery/${g3}`, { action: "ask" })).status === 400, "ask about a private game: 400");
  const g2row = await one(`SELECT listed, "hiddenAt", "galleryPin", shared FROM "Project" WHERE id = $1`, [g2]);
  ok(!g2row.listed && g2row.hiddenAt === null && g2row.galleryPin === 0 && g2row.shared, "the sharer's game is unchanged");
  ok((await one(`SELECT listed, shared FROM "Project" WHERE id = $1`, [g3])).listed === false, "the private game is unchanged");

  console.log("ask the owner");
  ok((await api(A, "POST", `/admin/gallery/${g2}`, { action: "ask" })).status === 200, "ask: 200");
  ok((await api(A, "POST", `/admin/gallery/${g2}`, { action: "ask" })).status === 400, "asking again while waiting: 400");
  ok((await one(`SELECT listed FROM "Project" WHERE id = $1`, [g2])).listed === false, "asking lists nothing");
  const asks = (await api(P2, "GET", "/me/gallery-asks")).body;
  ok(asks.length === 1 && asks[0].projectId === g2, "the owner sees the question");
  ok((await api(N, "GET", "/me/gallery-asks")).body.length === 0, "nobody else does");
  ok((await api(N, "POST", `/me/gallery-asks/${g2}`, { allow: true })).status === 404, "someone else can't answer it: 404");
  ok((await one(`SELECT listed FROM "Project" WHERE id = $1`, [g2])).listed === false, "still not listed");
  ok((await api(P2, "POST", `/me/gallery-asks/${g2}`, { allow: false })).status === 200, "the owner says no: 200");
  const no = await one(`SELECT listed, "galleryAskAt", "galleryNoAt" FROM "Project" WHERE id = $1`, [g2]);
  ok(!no.listed && no.galleryAskAt === null && no.galleryNoAt !== null, "no: not listed, the question closed, the no kept");
  ok((await api(A, "POST", `/admin/gallery/${g2}`, { action: "ask" })).status === 400, "we don't ask again after a no");
  await db.query(`UPDATE "Project" SET "galleryNoAt" = NULL WHERE id = $1`, [g2]);
  await api(A, "POST", `/admin/gallery/${g2}`, { action: "ask" });
  await db.query(`UPDATE "Project" SET shared = false WHERE id = $1`, [g2]);
  ok((await api(P2, "POST", `/me/gallery-asks/${g2}`, { allow: true })).status === 400, "Allow on a game no longer shared: 400");
  ok((await one(`SELECT listed FROM "Project" WHERE id = $1`, [g2])).listed === false, "and it stays out of the gallery");
  await db.query(`UPDATE "Project" SET shared = true WHERE id = $1`, [g2]);
  ok((await api(P2, "POST", `/me/gallery-asks/${g2}`, { allow: true })).body?.listed === true, "the owner allows: listed");
  ok((await one(`SELECT listed, "listedAt" FROM "Project" WHERE id = $1`, [g2])).listed === true, "in the gallery on the owner's yes");

  console.log("the gallery: hide, pin, order");
  ok((await api(A, "POST", `/admin/gallery/${g1}`, { action: "hide" })).body.hidden.some((x) => x.id === g1), "hide a listed game: it moves to hidden");
  ok((await api(A, "POST", `/admin/gallery/${g1}`, { action: "pin" })).status === 403, "pin a hidden game: 403");
  ok((await api(A, "POST", `/admin/gallery/${g1}`, { action: "unhide" })).body.listed.some((x) => x.id === g1), "unhide: back in");
  ok((await api(A, "POST", `/admin/gallery/${g4}`, { action: "list" })).body.listed.some((x) => x.id === g4), "list one of ours: in");
  await api(A, "POST", `/admin/gallery/${g1}`, { action: "pin" });
  await api(A, "POST", `/admin/gallery/${g4}`, { action: "pin" });
  let order = (await api(null, "GET", "/public/gallery")).body.games.map((x) => x.id);
  ok(order[0] === g4 && order[1] === g1, `the public gallery shows the pins first, newest pin on top (${order.slice(0, 3)})`);
  await api(A, "POST", `/admin/gallery/${g1}`, { action: "up" });
  order = (await api(null, "GET", "/public/gallery")).body.games.map((x) => x.id);
  ok(order[0] === g1 && order[1] === g4 && order[2] === g2, `up: the lister's game first, then ours, then by plays (${order.slice(0, 3)})`);
  const page1 = (await api(null, "GET", "/public/gallery?limit=1")).body;
  const page2 = (await api(null, "GET", `/public/gallery?limit=1&cursor=${page1.next}`)).body;
  ok(page1.games[0].id === g1 && page2.games[0].id === g4, "the next page follows the pinned order");
  ok((await api(A, "POST", `/admin/gallery/${g1}`, { action: "up" })).status === 400, "up on the first: 400");
  const audits = await one(`SELECT count(*)::int n FROM "BillingAudit" WHERE action LIKE 'panel_gallery_%'`);
  ok(audits.n >= 8, `every gallery write is in the audit (${audits.n})`);
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
  console.log(log.slice(-3000));
} finally {
  await db.end().catch(() => {});
  if (child) {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
  }
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
