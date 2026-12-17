// The admin panel's numbers and lists (apps/server/README.md "Admin panel"): read-only, straight from the database.
// Windows: today = since 00:00 UTC, week = the last 7 days, month = the last 30 days. Money in USD cents; AI spend is
// the larger of what the agent reported and what the key proxy metered (the same figure the charge uses).
import { Inject, Injectable } from "@nestjs/common";
import type {
  AdminGame,
  AdminGameRow,
  AdminIssues,
  AdminMarketing,
  AdminOverview,
  AdminRun,
  AdminTriple,
  AdminUser,
  AdminUserRow,
} from "@typeplay/shared";
import { notFound } from "../common/api-error.js";
import { config } from "../env.js";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { IN_GALLERY } from "../gallery/gallery.service.js";
import { SHOWCASE_OWNER } from "../gallery/showcase-list.js";
import { iconPath } from "../games/icon.js";
import { collectHealth, formatHealth } from "../notify/health-report.js";
import { PrismaService } from "../prisma.js";
import { visits } from "./cloudflare.js";

const DAY = 86_400_000;
export type SourceRow = { source: string; signUps: number; firstMessage: number; firstGame: number; cameBack: number; payments: number; paidCents: number };
const LIST = 300;
type Since = { day: string; week: string; month: string };
type Tri = { day: number; week: number; month: number };

export function windows(now = new Date()): Since {
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { day: midnight.toISOString(), week: new Date(now.getTime() - 7 * DAY).toISOString(), month: new Date(now.getTime() - 30 * DAY).toISOString() };
}
/** count/sum FILTER over the three windows on the time column `t` (SQL), as day, week, month. */
const tri = (agg: Prisma.Sql, t: Prisma.Sql, s: Since) => Prisma.sql`
  coalesce(${agg} FILTER (WHERE ${t} >= ${s.day}::timestamp), 0)::float8 AS day,
  coalesce(${agg} FILTER (WHERE ${t} >= ${s.week}::timestamp), 0)::float8 AS week,
  coalesce(${agg} FILTER (WHERE ${t} >= ${s.month}::timestamp), 0)::float8 AS month`;
const triOf = (r: Tri | undefined): AdminTriple => ({ day: Number(r?.day ?? 0), week: Number(r?.week ?? 0), month: Number(r?.month ?? 0) });
const sub = (a: AdminTriple, b: AdminTriple): AdminTriple => ({ day: a.day - b.day, week: a.week - b.week, month: a.month - b.month });
const NOT_SHOWCASE = Prisma.sql`u.id <> ${SHOWCASE_OWNER.id}`;
const AI_USD = Prisma.sql`greatest(coalesce(m."costUsd", 0), coalesce(m."meteredUsd", 0))`;
const FAILED = Prisma.sql`m.status IN ('failed', 'refused')`;
const BUILT = Prisma.sql`m.status = 'done' AND m."versionN" IS NOT NULL`;
const firstLine = (s: string, max = 160) => (s.split("\n").find((l) => l.trim()) ?? "").trim().slice(0, max);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** A plan's or pack's name for a Paddle price id (the five in PADDLE_PRICE_*); the payment's kind when it isn't one. */
function boughtName(kind: string, priceId: string): string {
  for (const [name, id] of Object.entries(config.paddle.prices)) if (id && id === priceId) return name === "ultraplus" ? "Ultra+" : name[0].toUpperCase() + name.slice(1);
  return kind === "pack" ? "Pack" : `${kind} (${priceId.slice(0, 14)})`;
}

type RunRow = { id: string; projectId: string; game: string; status: string | null; model: string | null; attempt: number; credits: number; costUsd: number; versionN: number | null; text: string; createdAt: Date };
const runOf = (r: RunRow): AdminRun => ({ ...r, credits: Number(r.credits), costUsd: Number(r.costUsd), text: firstLine(r.text), createdAt: r.createdAt.toISOString() });
const RUN_COLS = Prisma.sql`m.id, m."projectId", p.name AS game, m.status::text AS status, m.model::text AS model, m.attempt,
  coalesce(m.credits, 0)::float8 AS credits, ${AI_USD}::float8 AS "costUsd", m."versionN", m.text, m."createdAt"`;

type GameRow = {
  id: string; name: string; ownerId: string; owner: string; shared: boolean; listed: boolean; inGallery: boolean; hiddenAt: Date | null;
  genre: string | null; versions: number; plays: number; failed: number; lastBuilt: Date | null; ownerIcon: string | null;
  buildId: string | null; icon: boolean | null; createdAt: Date;
};
const gameOf = (r: GameRow): AdminGameRow => ({
  id: r.id,
  name: r.name,
  ownerId: r.ownerId,
  owner: r.owner,
  state: r.hiddenAt && r.listed ? "hidden" : r.inGallery ? "listed" : r.shared ? "shared" : "private",
  genre: r.genre,
  versions: r.versions,
  plays: r.plays,
  failed: r.failed,
  lastBuilt: iso(r.lastBuilt),
  icon: iconPath(r.ownerIcon, r.buildId ? { buildId: r.buildId, icon: !!r.icon } : null),
  createdAt: r.createdAt.toISOString(),
});
const GAME_COLS = Prisma.sql`p.id, p.name, p."ownerId", u.email AS owner, p.shared, p.listed, (${IN_GALLERY}) AS "inGallery", p."hiddenAt",
  p.genre::text AS genre, p."ownerIcon", v."buildId", v.icon, p."createdAt",
  (SELECT count(*) FROM "Version" x WHERE x."projectId" = p.id)::int AS versions,
  (SELECT max(x."createdAt") FROM "Version" x WHERE x."projectId" = p.id) AS "lastBuilt",
  (SELECT coalesce(sum(c.count), 0) FROM "PlayCount" c WHERE c."projectId" = p.id)::int AS plays,
  (SELECT count(*) FROM "Message" m WHERE m."projectId" = p.id AND m.role = 'agent' AND ${FAILED})::int AS failed`;
const GAME_FROM = Prisma.sql`FROM "Project" p JOIN "User" u ON u.id = p."ownerId" LEFT JOIN "Version" v ON v."projectId" = p.id AND v.n = p."currentVersion"`;

type UserRow = Omit<AdminUserRow, "createdAt" | "lastActive"> & { createdAt: Date; lastActive: Date | null };
const userOf = (r: UserRow): AdminUserRow => ({ ...r, credits: Number(r.credits), createdAt: r.createdAt.toISOString(), lastActive: iso(r.lastActive) });
const USER_COLS = Prisma.sql`u.id, u.email, u.name, u.plan::text AS plan, u."signupSource" AS source, u."createdAt",
  (SELECT coalesce(sum(e.amount), 0) FROM "CreditEntry" e WHERE e."userId" = u.id)::float8 AS credits,
  (SELECT count(*) FROM "Project" x WHERE x."ownerId" = u.id)::int AS games,
  (SELECT count(*) FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'agent' AND m."startedAt" IS NOT NULL)::int AS builds,
  (SELECT count(*) FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'agent' AND ${FAILED})::int AS failed,
  (SELECT coalesce(sum(CASE WHEN y.status = 'charged_back' THEN 0 ELSE y."paidCents" - y."refundedCents" END), 0) FROM "Payment" y WHERE y."userId" = u.id)::int AS "paidCents",
  (SELECT max(m."createdAt") FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'user') AS "lastActive"`;

/** Up to 5 words of a search, each matched anywhere (any case). */
const words = (q: unknown) => (typeof q === "string" ? q.trim().slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 5) : []);
const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const STOP = new Set(
  "that this with from have make game games where your they will when each like into more some then than there their what which while about would could should after before just also only very much many over under make made want game player players level levels".split(" "),
);

@Injectable()
export class AdminService {
  // A plain PrismaClient, so the admin CLI (`admin overview`, src/admin/admin-overview.ts) runs the same queries outside Nest.
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  /** `serverFiles: false` from a PC on the live database: the health part's server files are only on the server. */
  async overview(now = new Date(), { serverFiles = true } = {}): Promise<AdminOverview> {
    const s = windows(now);
    const q = <T>(sql: Prisma.Sql) => this.prisma.$queryRaw<T[]>(sql);
    const [visit, signUps, active, started, built, failed, plays, gallery, income, aiSpend, sold, free, used, incomeBy, funnel, totals, health] = await Promise.all([
      visits(now),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`count(*)`, Prisma.sql`u."createdAt"`, s)} FROM "User" u WHERE ${NOT_SHOWCASE}`),
      q<Tri>(Prisma.sql`
        WITH a AS (
          SELECT m."authorId" AS who, m."createdAt" AS t FROM "Message" m WHERE m.role = 'user' AND m."authorId" IS NOT NULL AND m."createdAt" >= ${s.month}::timestamp
          UNION ALL
          SELECT p."ownerId", c.day::timestamp FROM "PlayCount" c JOIN "Project" p ON p.id = c."projectId" WHERE c.day >= ${s.month}::timestamp::date AND p."ownerId" <> ${SHOWCASE_OWNER.id}
        ) SELECT ${tri(Prisma.sql`count(DISTINCT who)`, Prisma.sql`t`, s)} FROM a`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`count(*)`, Prisma.sql`m."startedAt"`, s)} FROM "Message" m WHERE m.role = 'agent' AND m."startedAt" IS NOT NULL`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`count(*)`, Prisma.sql`coalesce(m."finishedAt", m."createdAt")`, s)} FROM "Message" m WHERE m.role = 'agent' AND ${BUILT}`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`count(*)`, Prisma.sql`coalesce(m."finishedAt", m."createdAt")`, s)} FROM "Message" m WHERE m.role = 'agent' AND ${FAILED}`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(c.count)`, Prisma.sql`c.day::timestamp`, s)} FROM "PlayCount" c`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(c.count)`, Prisma.sql`c.day::timestamp`, s)} FROM "PlayCount" c JOIN "Project" p ON p.id = c."projectId" WHERE ${IN_GALLERY}`),
      q<Tri & { rday: number; rweek: number; rmonth: number }>(Prisma.sql`
        SELECT ${tri(Prisma.sql`sum(y."paidCents")`, Prisma.sql`y."paidAt"`, s)},
          coalesce(sum(CASE WHEN y.status = 'charged_back' THEN y."paidCents" ELSE y."refundedCents" END) FILTER (WHERE y."paidAt" >= ${s.day}::timestamp), 0)::float8 AS rday,
          coalesce(sum(CASE WHEN y.status = 'charged_back' THEN y."paidCents" ELSE y."refundedCents" END) FILTER (WHERE y."paidAt" >= ${s.week}::timestamp), 0)::float8 AS rweek,
          coalesce(sum(CASE WHEN y.status = 'charged_back' THEN y."paidCents" ELSE y."refundedCents" END) FILTER (WHERE y."paidAt" >= ${s.month}::timestamp), 0)::float8 AS rmonth
        FROM "Payment" y`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(${AI_USD})`, Prisma.sql`coalesce(m."finishedAt", m."createdAt")`, s)} FROM "Message" m WHERE m.role = 'agent'`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(b."grantedTenths" / 10.0)`, Prisma.sql`b."createdAt"`, s)} FROM "CreditBucket" b WHERE b.source IN ('plan', 'upgrade', 'pack')`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(b."grantedTenths" / 10.0)`, Prisma.sql`b."createdAt"`, s)} FROM "CreditBucket" b WHERE b.source = 'free'`),
      q<Tri>(Prisma.sql`SELECT ${tri(Prisma.sql`sum(-e.amount)`, Prisma.sql`e."createdAt"`, s)} FROM "CreditEntry" e WHERE e.kind IN ('charge', 'refund')`),
      q<{ kind: string; priceId: string; payments: number; cents: number }>(Prisma.sql`
        SELECT y.kind::text AS kind, y."priceId", count(*)::int AS payments, coalesce(sum(y."paidCents"), 0)::int AS cents
        FROM "Payment" y WHERE y."paidAt" >= ${s.month}::timestamp GROUP BY 1, 2 ORDER BY cents DESC`),
      q<{ signUps: number; firstBuild: number; paid: number }>(Prisma.sql`
        SELECT count(*)::int AS "signUps",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'agent' AND ${BUILT}))::int AS "firstBuild",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Payment" y WHERE y."userId" = u.id))::int AS paid
        FROM "User" u WHERE ${NOT_SHOWCASE} AND u."createdAt" >= ${s.month}::timestamp`),
      q<{ users: number; games: number; shared: number; listed: number; payers: number }>(Prisma.sql`
        SELECT (SELECT count(*) FROM "User" u WHERE ${NOT_SHOWCASE})::int AS users,
          (SELECT count(*) FROM "Project")::int AS games,
          (SELECT count(*) FROM "Project" WHERE shared)::int AS shared,
          (SELECT count(*) FROM "Project" p WHERE ${IN_GALLERY})::int AS listed,
          (SELECT count(DISTINCT "userId") FROM "Payment")::int AS payers`),
      collectHealth(this.prisma, 24, now, { serverFiles })
        .then((h) => formatHealth(h, now).split("\n"))
        .catch((e: Error) => [`the health report couldn't be made: ${e.message}`]),
    ]);
    const gross = triOf(income[0]);
    const refunded = { day: Number(income[0]?.rday ?? 0), week: Number(income[0]?.rweek ?? 0), month: Number(income[0]?.rmonth ?? 0) };
    const by = new Map<string, { payments: number; cents: number }>();
    for (const r of incomeBy) {
      const name = boughtName(r.kind, r.priceId);
      const was = by.get(name) ?? { payments: 0, cents: 0 };
      by.set(name, { payments: was.payments + r.payments, cents: was.cents + r.cents });
    }
    return {
      at: now.toISOString(),
      visits: visit,
      signUps: triOf(signUps[0]),
      active: triOf(active[0]),
      builds: { started: triOf(started[0]), built: triOf(built[0]), failed: triOf(failed[0]) },
      plays: { all: triOf(plays[0]), gallery: triOf(gallery[0]) },
      income: { grossCents: gross, refundedCents: refunded, netCents: sub(gross, refunded) },
      incomeBy: [...by].map(([what, v]) => ({ what, ...v })),
      aiSpendUsd: triOf(aiSpend[0]),
      credits: { sold: triOf(sold[0]), free: triOf(free[0]), used: triOf(used[0]) },
      funnel: { visitors: visit.connected ? (visit.visitors?.month ?? 0) : null, ...funnel[0] },
      totals: totals[0],
      health,
    };
  }

  async users(qRaw: unknown): Promise<AdminUserRow[]> {
    const ws = words(qRaw);
    const match = ws.length
      ? Prisma.sql`AND ${Prisma.join(ws.map((w) => Prisma.sql`(u.email ILIKE ${like(w)} OR coalesce(u.name, '') ILIKE ${like(w)} OR u.id = ${w} OR coalesce(u."signupSource", '') ILIKE ${like(w)})`), " AND ")}`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<UserRow[]>`
      SELECT * FROM (SELECT ${USER_COLS} FROM "User" u WHERE ${NOT_SHOWCASE} ${match}) x
      ORDER BY x."lastActive" DESC NULLS LAST, x."createdAt" DESC LIMIT ${LIST}`;
    return rows.map(userOf);
  }

  async user(id: string): Promise<AdminUser> {
    const [row] = await this.prisma.$queryRaw<UserRow[]>`SELECT ${USER_COLS} FROM "User" u WHERE u.id = ${id}`;
    if (!row) throw notFound("No such user.");
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: {
        billingFlag: true,
        subscriptionStatus: true,
        payments: { orderBy: { paidAt: "desc" }, take: 50 },
        feedback: { orderBy: { createdAt: "desc" }, take: 30 },
      },
    });
    const [games, runs] = await Promise.all([
      this.prisma.$queryRaw<GameRow[]>`SELECT ${GAME_COLS} ${GAME_FROM} WHERE p."ownerId" = ${id} ORDER BY p."updatedAt" DESC LIMIT ${LIST}`,
      this.prisma.$queryRaw<RunRow[]>`
        SELECT ${RUN_COLS} FROM "Message" m JOIN "Project" p ON p.id = m."projectId"
        WHERE m."authorId" = ${id} AND m.role = 'agent' ORDER BY m."createdAt" DESC LIMIT 50`,
    ]);
    return {
      ...userOf(row),
      billingFlag: u.billingFlag,
      subscription: u.subscriptionStatus,
      gameList: games.map(gameOf),
      payments: u.payments.map((y) => ({ id: y.id, kind: y.kind, status: y.status, paidCents: y.paidCents, refundedCents: y.refundedCents, paidAt: y.paidAt.toISOString() })),
      runs: runs.map(runOf),
      feedback: u.feedback.map((f) => ({ id: f.id, page: f.page, text: f.text.slice(0, 600), createdAt: f.createdAt.toISOString(), done: !!f.doneAt })),
    };
  }

  async games(qRaw: unknown, stateRaw: unknown, genreRaw: unknown, ownerRaw: unknown): Promise<AdminGameRow[]> {
    const ws = words(qRaw);
    const match = ws.length
      ? Prisma.sql`AND ${Prisma.join(ws.map((w) => Prisma.sql`(p.name ILIKE ${like(w)} OR u.email ILIKE ${like(w)} OR p.id = ${w})`), " AND ")}`
      : Prisma.empty;
    const state =
      stateRaw === "private"
        ? Prisma.sql`AND NOT p.shared`
        : stateRaw === "shared"
          ? Prisma.sql`AND p.shared AND NOT (${IN_GALLERY}) AND NOT (p.listed AND p."hiddenAt" IS NOT NULL)`
          : stateRaw === "listed"
            ? Prisma.sql`AND ${IN_GALLERY}`
            : stateRaw === "hidden"
              ? Prisma.sql`AND p.listed AND p."hiddenAt" IS NOT NULL`
              : Prisma.empty;
    const genre = typeof genreRaw === "string" && /^[a-z]{2,20}$/.test(genreRaw) ? Prisma.sql`AND p.genre::text = ${genreRaw}` : Prisma.empty;
    const owner = typeof ownerRaw === "string" && ownerRaw ? Prisma.sql`AND p."ownerId" = ${ownerRaw}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<GameRow[]>`
      SELECT ${GAME_COLS} ${GAME_FROM} WHERE true ${match} ${state} ${genre} ${owner} ORDER BY p."updatedAt" DESC LIMIT ${LIST}`;
    return rows.map(gameOf);
  }

  async game(id: string): Promise<AdminGame> {
    const [row] = await this.prisma.$queryRaw<GameRow[]>`SELECT ${GAME_COLS} ${GAME_FROM} WHERE p.id = ${id}`;
    if (!row) throw notFound("No such game.");
    const p = await this.prisma.project.findUniqueOrThrow({
      where: { id },
      include: {
        owner: { select: { email: true } },
        versions: { orderBy: { n: "desc" } },
        messages: { orderBy: { createdAt: "desc" }, take: 300 },
        android: { include: { builds: { orderBy: { queuedAt: "desc" }, take: 20 } } },
        reports: { orderBy: { createdAt: "desc" }, take: 50 },
      },
    });
    const usd = (m: (typeof p.messages)[number]) => Math.max(Number(m.costUsd ?? 0), Number(m.meteredUsd ?? 0));
    return {
      ...gameOf(row),
      ownerEmail: p.owner.email,
      pitch: p.ownerPitch ?? p.pitch,
      hiddenReason: p.hiddenReason,
      galleryPin: p.galleryPin,
      galleryAskAt: iso(p.galleryAskAt),
      galleryNoAt: iso(p.galleryNoAt),
      versionsList: p.versions.map((v) => ({ n: v.n, label: v.label.slice(0, 300), buildId: v.buildId, createdAt: v.createdAt.toISOString(), poster: v.poster })),
      chat: p.messages.reverse().map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text.slice(0, 4000),
        status: m.status,
        model: m.model,
        credits: Number(m.credits ?? 0),
        costUsd: usd(m),
        versionN: m.versionN,
        createdAt: m.createdAt.toISOString(),
      })),
      runs: p.messages
        .filter((m) => m.role === "agent")
        .reverse()
        .slice(0, 50)
        .map((m) => runOf({ id: m.id, projectId: id, game: p.name, status: m.status, model: m.model, attempt: m.attempt, credits: Number(m.credits ?? 0), costUsd: usd(m), versionN: m.versionN, text: m.text, createdAt: m.createdAt })),
      android: (p.android?.builds ?? []).map((b) => ({ id: b.id, status: b.status, failCode: b.failCode, failMessage: b.failMessage, queuedAt: b.queuedAt.toISOString() })),
      reports: p.reports.map((r) => ({ id: r.id, reason: r.reason, text: r.text, createdAt: r.createdAt.toISOString(), handled: !!r.handledAt })),
    };
  }

  async issues(now = new Date()): Promise<AdminIssues> {
    const month = windows(now).month;
    const [failed, retried, reports, refunds, chargebacks, android, feedback] = await Promise.all([
      this.prisma.$queryRaw<RunRow[]>`
        SELECT ${RUN_COLS} FROM "Message" m JOIN "Project" p ON p.id = m."projectId"
        WHERE m.role = 'agent' AND ${FAILED} AND m."createdAt" >= ${month}::timestamp ORDER BY m."createdAt" DESC LIMIT 500`,
      this.prisma.$queryRaw<RunRow[]>`
        SELECT ${RUN_COLS} FROM "Message" m JOIN "Project" p ON p.id = m."projectId"
        WHERE m.role = 'agent' AND m.attempt > 1 AND m."createdAt" >= ${month}::timestamp ORDER BY m."createdAt" DESC LIMIT 100`,
      this.prisma.gameReport.findMany({ orderBy: [{ handledAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }], take: 100, include: { project: { select: { name: true } } } }),
      this.prisma.refund.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { user: { select: { email: true } } } }),
      this.prisma.payment.findMany({ where: { status: "charged_back" }, orderBy: { paidAt: "desc" }, take: 100, include: { user: { select: { email: true } } } }),
      this.prisma.androidBuild.findMany({ where: { status: "failed" }, orderBy: { queuedAt: "desc" }, take: 100, include: { app: { select: { project: { select: { name: true } } } } } }),
      this.prisma.feedback.findMany({ orderBy: [{ doneAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }], take: 100, include: { user: { select: { email: true } } } }),
    ]);
    // Grouped by the answer's first line with its numbers taken out ("stopped after 40 minutes" is one reason).
    const groups = new Map<string, RunRow[]>();
    for (const r of failed) {
      const reason = `${r.status === "refused" ? "Refused: " : ""}${firstLine(r.text, 120).replace(/\d+(\.\d+)?/g, "#") || "(no answer text)"}`;
      groups.set(reason, [...(groups.get(reason) ?? []), r]);
    }
    return {
      failedBuilds: [...groups].sort((a, b) => b[1].length - a[1].length).map(([reason, runs]) => ({ reason, count: runs.length, runs: runs.slice(0, 20).map(runOf) })),
      retried: retried.map(runOf),
      reports: reports.map((r) => ({ id: r.id, projectId: r.projectId, game: r.project.name, reason: r.reason, text: r.text, createdAt: r.createdAt.toISOString(), handled: !!r.handledAt })),
      refunds: refunds.map((r) => ({ id: r.id, userId: r.userId, email: r.user.email, status: r.status, cents: r.quoteCents, reason: r.reason, createdAt: r.createdAt.toISOString() })),
      chargebacks: chargebacks.map((y) => ({ id: y.id, userId: y.userId, email: y.user?.email ?? null, cents: y.paidCents, paidAt: y.paidAt.toISOString() })),
      android: android.map((b) => ({ id: b.id, projectId: b.projectId, game: b.app.project.name, failCode: b.failCode, failMessage: b.failMessage?.slice(0, 300) ?? null, queuedAt: b.queuedAt.toISOString() })),
      feedback: feedback.map((f) => ({ id: f.id, userId: f.userId, email: f.user.email, projectId: f.projectId, page: f.page, text: f.text.slice(0, 600), createdAt: f.createdAt.toISOString(), done: !!f.doneAt })),
    };
  }

  /**
   * Sign-ups by `User.signupSource` (null: "(none)"), of those who signed up on or after `since` (null: all time), the
   * showcase account left out as everywhere here: sent a first message, built a first game (an answer that made a
   * version), came back on a later UTC day than the sign-up's (a message they sent, a payment or a feedback note on that
   * day), payments (count, and net cents: paid minus refunded, a chargeback counts 0). Counts only, no addresses.
   */
  async bySource(since: Date | null): Promise<SourceRow[]> {
    const from = since ?? new Date(0);
    const later = (t: Prisma.Sql) => Prisma.sql`(${t})::date > u."createdAt"::date`;
    const rows = await this.prisma.$queryRaw<SourceRow[]>`
      SELECT coalesce(u."signupSource", '(none)') AS source, count(*)::int AS "signUps",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'user'))::int AS "firstMessage",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'agent' AND ${BUILT}))::int AS "firstGame",
        count(*) FILTER (WHERE
          EXISTS (SELECT 1 FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'user' AND ${later(Prisma.sql`m."createdAt"`)})
          OR EXISTS (SELECT 1 FROM "Payment" y WHERE y."userId" = u.id AND ${later(Prisma.sql`y."paidAt"`)})
          OR EXISTS (SELECT 1 FROM "Feedback" f WHERE f."userId" = u.id AND ${later(Prisma.sql`f."createdAt"`)}))::int AS "cameBack",
        coalesce(sum((SELECT count(*) FROM "Payment" y WHERE y."userId" = u.id)), 0)::int AS payments,
        coalesce(sum((SELECT coalesce(sum(CASE WHEN y.status = 'charged_back' THEN 0 ELSE y."paidCents" - y."refundedCents" END), 0) FROM "Payment" y WHERE y."userId" = u.id)), 0)::int AS "paidCents"
      FROM "User" u WHERE ${NOT_SHOWCASE} AND u."createdAt" >= ${from.toISOString()}::timestamp
      GROUP BY 1 ORDER BY "signUps" DESC, source`;
    return rows;
  }

  async marketing(now = new Date()): Promise<AdminMarketing> {
    const since = new Date(now.getTime() - 90 * DAY).toISOString();
    const [sources, genres, firsts] = await Promise.all([
      this.prisma.$queryRaw<AdminMarketing["sources"]>`
        SELECT coalesce(u."signupSource", 'direct') AS source, count(*)::int AS "signUps",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."authorId" = u.id AND m.role = 'agent' AND ${BUILT}))::int AS "firstBuild",
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Payment" y WHERE y."userId" = u.id))::int AS payers,
          coalesce(sum((SELECT coalesce(sum(y."paidCents" - y."refundedCents"), 0) FROM "Payment" y WHERE y."userId" = u.id AND y.status <> 'charged_back')), 0)::int AS "paidCents"
        FROM "User" u WHERE ${NOT_SHOWCASE} AND u."createdAt" >= ${since}::timestamp
        GROUP BY 1 ORDER BY "signUps" DESC, source LIMIT 100`,
      this.prisma.$queryRaw<AdminMarketing["genres"]>`
        SELECT coalesce(p.genre, p."pickedGenre")::text AS genre, count(*)::int AS games FROM "Project" p
        WHERE p."ownerId" <> ${SHOWCASE_OWNER.id} AND coalesce(p.genre, p."pickedGenre") IS NOT NULL GROUP BY 1 ORDER BY games DESC`,
      // Each game's first prompt: the words only, never who wrote them.
      this.prisma.$queryRaw<{ text: string }[]>`
        SELECT DISTINCT ON (m."projectId") m.text FROM "Message" m
        WHERE m.role = 'user' AND m."createdAt" >= ${since}::timestamp ORDER BY m."projectId", m."createdAt" ASC`,
    ]);
    const prompts = new Map<string, number>();
    const counts = new Map<string, number>();
    for (const { text } of firsts) {
      const said = text.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 140);
      if (!said) continue;
      prompts.set(said, (prompts.get(said) ?? 0) + 1);
      for (const w of new Set(said.match(/\p{L}{4,}/gu) ?? [])) if (!STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    const top = <T>(m: Map<string, number>, n: number, as: (k: string, v: number) => T) =>
      [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([k, v]) => as(k, v));
    return {
      sources,
      genres,
      prompts: top(prompts, 30, (text, count) => ({ text, count })),
      words: top(counts, 40, (word, count) => ({ word, count })),
    };
  }
}
