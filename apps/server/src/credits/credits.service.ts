// The credits as the API sees them: the balance, the checks before a run (model, credits, the Free
// daily limit, the kill switch, ask-first), the holds, and the history. The ledger itself (buckets,
// charges, grants, expiry, the Free month) is ledger.service.ts; this file never writes a row.
// A run's charge is written only when it finishes, so while it waits in line and runs its estimate's `high` is held
// (in memory) and the next message of the same user is checked against what is left after the holds.
import { Injectable } from "@nestjs/common";
import type { CreditBalance, Effort, Estimate, ModelChoice, PlanId, UsageEntry, UsagePage } from "@typeplay/shared";
import { PERSON, personOf } from "../access/access.service.js";
import { ApiException } from "../common/api-error.js";
import type { CreditEntry, User } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma.js";
import { PAUSED_LINE, SpendGuard } from "../runs/spend-guard.js";
import { isStopped } from "../runs/stopped.js";
import { estimate, FREE_DAILY_AI_USD, FREE_DAILY_FAILED_USD, fromTenths, planModels, toTenths } from "./credits.js";
import { LedgerService } from "./ledger.service.js";

/** Credits a run still going may cost: released when its charge (or its failure) is written. */
export interface CreditHold {
  credits: number;
  release(): void;
}

const MODEL_NAME: Record<ModelChoice, string> = { fast: "Fast", smart: "Smart", best: "Best" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A ledger row in plain words. Charges carry `<new|edit> on <model>` as their note (runs.service). `stop`: an answer
 * that built nothing: a change the size check stopped as too big for its AI, or the questions the AI asked before a
 * build (2026-11-04); each charged for its calls. "stopped": a build stopped on a paid plan (2026-12-26). */
function whatOf(e: CreditEntry, model: ModelChoice | null, stop: "toobig" | "asked" | "stopped" | null = null): string {
  if (e.kind === "charge") {
    const m = /^(new|edit) on (fast|smart|best)$/.exec(e.note ?? "");
    const name = MODEL_NAME[(m?.[2] as ModelChoice | undefined) ?? model ?? "fast"];
    if (stop === "asked") return `Questions before a ${m?.[1] === "new" ? "new game" : "change"} on ${name}`;
    const what = m?.[1] === "new" ? `New game on ${name}` : m || model ? `Change on ${name}` : "Credits used";
    return stop === "toobig" ? `${what}, stopped: too big for ${name}` : stop === "stopped" ? `${what}, stopped` : what;
  }
  if (e.kind === "refund") return e.note?.trim() || "Credits back";
  if (e.kind === "expire") return e.note?.trim() || "Credits ended";
  if (e.kind === "reversal") return e.note?.trim() || "Credits removed";
  if (e.note === "Free plan") return "Free plan credits";
  return e.note?.trim() || "Credits added";
}

@Injectable()
export class CreditsService {
  /** Per user: the holds of their runs still going (one API process; see README "Left for later"). */
  private readonly holds = new Map<string, Set<CreditHold>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly spend: SpendGuard,
  ) {}

  /** The balance (the ledger settles what is due first: expiry, the Free month). */
  balance(user: User): Promise<CreditBalance> {
    return this.ledger.balance(user);
  }

  /** The user's row after anything due is settled (a lapsed plan is Free in this row already). */
  settled(user: User): Promise<User> {
    return this.ledger.settle(user);
  }

  /** What this user's runs still going may still cost, in credits. */
  heldBy(userId: string): number {
    let tenths = 0;
    for (const h of this.holds.get(userId) ?? []) tenths += toTenths(h.credits);
    return fromTenths(tenths);
  }

  /** Holds credits for a build of this user's (a waiting build's again after a restart: queue.service.ts). */
  hold(userId: string, credits: number): CreditHold {
    const set = this.holds.get(userId) ?? new Set<CreditHold>();
    this.holds.set(userId, set);
    const h: CreditHold = {
      credits,
      release: () => {
        set.delete(h);
        if (!set.size && this.holds.get(userId) === set) this.holds.delete(userId);
      },
    };
    set.add(h);
    return h;
  }

  /**
   * Throws the contract's error when this message may not start (model, the kill switch, credits,
   * daily limit, ask first); otherwise holds the estimate's `high` for the run. The caller releases
   * the hold when the run's charge is written (runs.service), or at once if the run never starts.
   */
  async assertCanRun(user: User, kind: "new" | "edit", model: ModelChoice, confirm: boolean | undefined, effort: Effort = "medium", paidBy?: string): Promise<CreditHold> {
    const est = await this.check(user, kind, model, effort, { confirm: !!confirm, own: null, paidBy });
    return this.hold(user.id, est.high);
  }

  /**
   * A build that waited in line, at its turn (queue.service.ts): the same checks against the user's row now (a plan
   * that lapsed meanwhile, the kill switch for a Free build, the credits after the user's other holds), except asking
   * first (they confirmed when they sent it). Its own hold stays its run's. Throws the contract's error.
   */
  async assertCanStart(user: User, kind: "new" | "edit", model: ModelChoice, effort: Effort, own: CreditHold): Promise<void> {
    await this.check(user, kind, model, effort, { confirm: true, own });
  }

  /**
   * `paidBy`: a member of someone else's game sends (pair developing, 2026-11-04): `user` is the game's owner, who pays,
   * and this is the owner's name; every refusal then says it in the owner's terms (nothing about their payments).
   */
  private async check(user: User, kind: "new" | "edit", model: ModelChoice, effort: Effort, opts: { confirm: boolean; own: CreditHold | null; paidBy?: string }): Promise<Estimate> {
    const plan = user.plan as PlanId;
    const owner = opts.paidBy ? `${opts.paidBy}'s` : null;
    // TypePlay's AI account is out of money for now (spend-guard.ts): no build starts, whoever pays for it.
    if (this.spend.pausedNow()) throw new ApiException(503, "builds_paused", PAUSED_LINE);
    // A disputed payment (chargeback) holds the account until an admin clears it: no builds, no buying.
    if (user.billingFlag === "chargeback") {
      throw new ApiException(
        403,
        "billing_hold",
        owner ? `Building is paused on ${owner} account for now, so changes to this game wait.` : "A payment was disputed with your bank, so building is paused. Write to hello@typeplay.app.",
      );
    }
    if (!planModels(plan).includes(model)) {
      throw new ApiException(
        403,
        "model_not_in_plan",
        owner ? `This game is on ${owner} Free plan, which builds with Fast. Pick Fast.` : "The Free plan builds with Fast. Pick Fast, or upgrade for Smart and Best.",
      );
    }
    // The kill switch (docs/pricing.md): Free builds stop for the day once they have cost $20 of AI across everyone.
    if (plan === "free" && (await this.ledger.freeAiUsdToday()) >= FREE_DAILY_AI_USD) {
      throw new ApiException(
        402,
        "free_paused",
        owner
          ? `Free builds are paused until 00:00 UTC, and this game is on ${owner} Free plan: today's free allowance is used up across TypePlay.`
          : "Free builds are paused until 00:00 UTC: today's free allowance is used up across TypePlay. Get a plan to keep going.",
      );
    }
    // This account's own part of it: builds that ended without a charge.
    if (plan === "free" && (await this.ledger.freeFailedUsdToday(user.id)) >= FREE_DAILY_FAILED_USD) {
      throw new ApiException(
        402,
        "free_failed_limit",
        owner
          ? `Too many builds on ${owner} Free plan were stopped or didn't work today, so this game can be built again after 00:00 UTC.`
          : "Too many of your builds were stopped or didn't work today, so you can build again after 00:00 UTC. They cost you no credits.",
      );
    }
    const est = estimate(kind, model, plan, effort);
    const { available, todayLeft, todayLimit } = await this.balance(user);
    // No await from here to the hold: two messages sent at once can't both pass on the same credits. A waiting build
    // at its turn doesn't count its own hold against itself.
    const held = fromTenths(toTenths(this.heldBy(user.id)) - (opts.own ? toTenths(opts.own.credits) : 0));
    const left = fromTenths(toTenths(available) - toTenths(held));
    if (available <= 0 || left < est.low) {
      throw new ApiException(
        402,
        "no_credits",
        owner
          ? held > 0
            ? `A build going now on ${owner} credits may need what is left. Wait for it to finish.`
            : `${owner} credits can't pay for this message. Ask ${opts.paidBy} to add credits.`
          : held > 0
            ? "Your build that's going now may need the credits you have left. Wait for it to finish."
            : "You're out of credits for this message.",
      );
    }
    // The same rule as the balance (and as the site shows): enough left today for the low estimate.
    if (todayLeft !== null && fromTenths(toTenths(todayLeft) - toTenths(held)) < est.low) {
      throw new ApiException(
        402,
        "daily_limit",
        owner
          ? `This game is on ${owner} Free plan, and today's ${todayLimit} free credits are used. More tomorrow.`
          : todayLeft <= 0
            ? `You've used today's ${todayLimit} free credits. More tomorrow.`
            : `Not enough of today's ${todayLimit} free credits left for this (${todayLeft} left; it needs at least ${est.low}). More tomorrow.`,
      );
    }
    if (est.needsConfirm && !opts.confirm) {
      // From 10 up in whole credits, rounded up (56.3 -> 57), as the site says its estimates (web lib/format.ts
      // estimateWord); the hold and the checks keep est.high itself.
      const upTo = est.high >= 10 ? Math.ceil(est.high - 1e-9) : est.high;
      throw new ApiException(409, "needs_confirm", `This could cost up to ${upTo} ${owner ? `of ${owner} ` : ""}credits. Send it again to confirm.`);
    }
    return est;
  }

  /** The credit history, newest first: `limit` entries older than `cursor` (an entry id from `next`). */
  async history(user: User, cursor: string | null, limit: number): Promise<UsagePage> {
    await this.ledger.settle(user); // an expiry or the month's credits that fell due show up here
    const rows = await this.prisma.creditEntry.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor && UUID.test(cursor) ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return { entries: await this.describe(page, user.id), next: more ? page.at(-1)!.id : null };
  }

  /** Every entry (the account export), newest first. */
  async all(user: User): Promise<UsageEntry[]> {
    await this.ledger.settle(user);
    const rows = await this.prisma.creditEntry.findMany({ where: { userId: user.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    return this.describe(rows, user.id);
  }

  /** Ledger rows -> UsageEntry: the game each charge was for, the prompt that ran, and who sent it when it was a member of
   * the owner's game (pair developing: the owner pays). `userId`: whose ledger it is. */
  private async describe(rows: CreditEntry[], userId: string): Promise<UsageEntry[]> {
    const ids = [...new Set(rows.map((r) => r.messageId).filter((id): id is string => !!id && UUID.test(id)))];
    const messages = ids.length
      ? await this.prisma.message.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            projectId: true,
            model: true,
            versionN: true,
            status: true,
            text: true,
            createdAt: true,
            questions: true,
            authorId: true,
            author: { select: PERSON },
            project: { select: { id: true, name: true } },
          },
        })
      : [];
    const byId = new Map(messages.map((m) => [m.id, m]));
    // A charge is written with the version it made: that version's label is the prompt.
    const pairs = messages.filter((m) => m.versionN != null).map((m) => ({ projectId: m.projectId, n: m.versionN! }));
    const versions = pairs.length
      ? await this.prisma.version.findMany({ where: { OR: pairs }, select: { projectId: true, n: true, label: true } })
      : [];
    const label = new Map(versions.map((v) => [`${v.projectId}:${v.n}`, v.label]));
    // A charged answer with no version is a change the size check stopped (runs.service stopTooBig), or questions asked
    // before a build (stopAsked), or a build stopped on a paid plan (fail): the prompt is the player's message, the one sent just before the answer (a game runs one
    // message at a time).
    const stopped = messages.filter((m) => m.versionN == null && (m.status === "done" || (m.status === "failed" && isStopped(m.text))));
    const asked = new Map(
      await Promise.all(
        stopped.map(async (m) => {
          const q = await this.prisma.message.findFirst({
            where: { projectId: m.projectId, role: "user", createdAt: { lt: m.createdAt } },
            orderBy: { createdAt: "desc" },
            select: { text: true },
          });
          return [m.id, q?.text ?? null] as const;
        }),
      ),
    );
    return rows.map((e) => {
      const m = e.messageId ? byId.get(e.messageId) : undefined;
      const prompt = !m ? null : m.versionN != null ? (label.get(`${m.projectId}:${m.versionN}`) ?? null) : (asked.get(m.id) ?? null);
      const entry: UsageEntry = {
        id: e.id,
        at: e.createdAt.toISOString(),
        amount: fromTenths(e.tenths ?? toTenths(Number(e.amount))),
        kind: e.kind,
        what: whatOf(e, (m?.model as ModelChoice | null) ?? null, !m || !asked.has(m.id) ? null : m.status === "failed" ? "stopped" : m.questions != null ? "asked" : "toobig"),
        prompt: prompt && prompt.length > 200 ? `${prompt.slice(0, 199)}…` : prompt,
        game: m ? { id: m.project.id, name: m.project.name } : null,
      };
      if (e.messageId && !m) entry.gameDeleted = true;
      // A member's message in the owner's game: charged here, with who sent it.
      if (m && e.kind === "charge" && m.authorId !== userId) entry.by = m.author ? personOf(m.author).name : "A former member";
      return entry;
    });
  }
}

export const effortOrDefault = (e: Effort | undefined): Effort => e ?? "medium";
