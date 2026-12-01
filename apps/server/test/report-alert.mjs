// A player's report of a gallery game tells HQ (Luka's Telegram) through the spend stop's alert path (src/notify/hq-alert.ts):
// one line per stored report, and the third open report's line says the game left the gallery by itself. Each line has the
// game's name and its share link. No database: a fake Prisma that keeps the reports in memory; no network: a recording
// HqAlert in place of the real one.
//   npm run test:reports -w @typeplay/server        (after npm run build)
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

process.env.SITE_URL = "https://typeplay.app";
const { GalleryService, AUTO_HIDE_REPORTS, MAX_OPEN_REPORTS } = await import("../dist/gallery/gallery.service.js");

const games = new Map([
  ["shownracer", { id: "shownracer", ownerId: "u1", name: "Neon Drift", shared: true, hiddenAt: null }],
  ["hiddengame", { id: "hiddengame", ownerId: "u2", name: "Already Out", shared: true, hiddenAt: new Date() }],
  ["privategame", { id: "privategame", ownerId: "u3", name: "Mine Only", shared: false, hiddenAt: null }],
]);
const reports = [];
const audits = [];
const prisma = {
  project: { findFirst: async ({ where }) => {
    const g = games.get(where.id);
    return g && g.shared === where.shared ? { id: g.id, ownerId: g.ownerId, hiddenAt: g.hiddenAt, name: g.name } : null;
  } },
  gameReport: {
    count: async ({ where }) => reports.filter((r) => r.projectId === where.projectId && !r.handledAt).length,
    create: async ({ data }) => reports.push({ ...data, handledAt: null }),
  },
  // The hide: `UPDATE "Project" SET "hiddenAt" ... WHERE id = $id AND "hiddenAt" IS NULL`.
  $executeRaw: async (_strings, ...values) => {
    const g = games.get(values.find((v) => games.has(v)));
    if (!g || g.hiddenAt) return 0;
    g.hiddenAt = new Date();
    return 1;
  },
  billingAudit: { create: async ({ data }) => audits.push(data) },
};
const sent = [];
const alert = { send: async (text) => (sent.push(text), false) };
const gallery = new GalleryService(prisma, alert);

console.log("a report tells HQ");
await gallery.report("shownracer", "192.0.2.1", { reason: "scam", text: "asks for a password" });
ok(sent.length === 1, "the first report: one line to HQ");
ok(/Neon Drift/.test(sent[0]) && sent[0].includes("https://typeplay.app/play/shownracer"), `... with the name and the share link: ${sent[0]}`);
ok(/scam/.test(sent[0]) && /1 open/.test(sent[0]), "... the reason and the open count");
ok(!sent[0].includes("asks for a password"), "... and not the stranger's own words (they stay in admin gallery reports)");

for (let i = 2; i < AUTO_HIDE_REPORTS; i++) await gallery.report("shownracer", `192.0.2.${i}`, { reason: "other" });
ok(sent.length === AUTO_HIDE_REPORTS - 1 && !games.get("shownracer").hiddenAt, `reports 1-${AUTO_HIDE_REPORTS - 1}: a line each, the game still in the gallery`);

await gallery.report("shownracer", "192.0.2.50", { reason: "hate" });
const hideLine = sent.at(-1);
ok(games.get("shownracer").hiddenAt && audits.length === 1, `report ${AUTO_HIDE_REPORTS}: the game leaves the gallery`);
ok(sent.length === AUTO_HIDE_REPORTS, "... told in one line, not two");
ok(/left the gallery by itself/.test(hideLine) && /Neon Drift/.test(hideLine) && hideLine.includes("https://typeplay.app/play/shownracer"), `... the hide's line with the name and link: ${hideLine}`);
ok(/admin gallery unhide shownracer/.test(hideLine), "... and the command that puts it back");

await gallery.report("shownracer", "192.0.2.51", { reason: "other" });
ok(sent.length === AUTO_HIDE_REPORTS + 1 && !/left the gallery/.test(sent.at(-1)), "a report on a game already out: a plain line, no second hide");

console.log("what tells HQ, and what does not");
const before = sent.length;
await gallery.report("hiddengame", "192.0.2.60", { reason: "sexual" });
ok(sent.length === before + 1 && !/left the gallery/.test(sent.at(-1)), "a game an admin hid: the report is told, no hide line");
const n = sent.length;
await gallery.report("privategame", "192.0.2.61", { reason: "other" }).catch(() => {});
ok(sent.length === n, "a game that isn't shared: 404, nothing told");
await gallery.report("shownracer", "192.0.2.1", { reason: "scam" }).catch(() => {});
ok(sent.length === n, "the same address again the same day: refused, nothing told");
await gallery.report("shownracer", "192.0.2.62", { reason: "rude" }).catch(() => {});
ok(sent.length === n, "a reason not on the list: refused, nothing told");
// Past MAX_OPEN_REPORTS a report is thanked and not stored: nor told (a flood of made-up addresses stays one game's 20 lines).
while (reports.filter((r) => r.projectId === "shownracer").length < MAX_OPEN_REPORTS) reports.push({ projectId: "shownracer", reason: "other", handledAt: null });
await gallery.report("shownracer", "192.0.2.63", { reason: "other" });
ok(sent.length === n, `past ${MAX_OPEN_REPORTS} open reports: not stored, nothing told`);

console.log("a slow or failing HQ never holds the player's answer");
const slow = new GalleryService(prisma, { send: () => new Promise(() => {}) });
games.set("slowgame", { id: "slowgame", ownerId: "u4", name: "Slow", shared: true, hiddenAt: null });
const t = Date.now();
await slow.report("slowgame", "192.0.2.70", { reason: "other" });
ok(Date.now() - t < 1000, "an alert that never answers: the report still answers at once");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
