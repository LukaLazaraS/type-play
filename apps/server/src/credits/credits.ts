// Credit rules from docs/pricing.md: pure numbers, shared by the API and the admin CLI.
// Credits have one decimal; the math runs in tenths (integers) so 0.1 + 0.2 stays 0.3.
import type { Effort, Estimate, ModelChoice, PlanId } from "@typeplay/shared";

export const PLANS: PlanId[] = ["free", "medium", "high", "ultra", "ultraplus"];
export const MODELS: ModelChoice[] = ["fast", "smart", "best"];

/** Which models a plan may use. Every paid plan has the same AI. */
export const planModels = (plan: PlanId): ModelChoice[] => (plan === "free" ? ["fast"] : [...MODELS]);

/** 1 credit = $0.06 of AI work at API list prices. */
export const CREDIT_USD = 0.06;
/** Free plan: 20 credits at sign-up and 20 more each month (ledger.service `settle`), at most 5 a day, 10 on the
 * account's first day (UTC; 2026-12-26: a first Fast game takes about 4.5, so its first change was refused). */
export const FREE_SIGNUP_CREDITS = 20;
export const FREE_MONTHLY_CREDITS = 20;
export const FREE_DAILY_CREDITS = 5;
export const FREE_FIRST_DAY_CREDITS = 10;
/** The kill switch (docs/pricing.md "The free plan"): once Free runs have cost this much AI today
 * (API list price, before VAT; Message.costUsd by Message.plan, failed runs included), Free builds
 * stop until 00:00 UTC. Read as the literal $20, not the "~280 credits" after-VAT figure (§14(b)). */
export const FREE_DAILY_AI_USD = 20;
/** One Free account's part of it that charged nothing (builds stopped, timed out or failed; not the ones we broke): past
 * this much AI today its next build waits for 00:00 UTC. Without it one account could close Free for everyone. */
export const FREE_DAILY_FAILED_USD = 1;

/** Credits a month per plan, and the plan's price (cents, USD, before tax): docs/pricing.md. Part 2
 * checks Paddle's catalog against these at start. */
export const PLAN_CREDITS: Record<PlanId, number> = { free: FREE_MONTHLY_CREDITS, medium: 100, high: 275, ultra: 600, ultraplus: 1300 };
export const PLAN_PRICE_CENTS: Record<PlanId, number> = { free: 0, medium: 2000, high: 5000, ultra: 10000, ultraplus: 20000 };
/** The plan's name as the site writes it (the grant notes "Medium plan", "Renewal: High", "Upgrade to Ultra+"). */
export const PLAN_NAME: Record<PlanId, string> = { free: "Free", medium: "Medium", high: "High", ultra: "Ultra", ultraplus: "Ultra+" };
/** The credit pack: $10 once, 40 credits, paid plans only, good for 12 months. */
export const PACK_CREDITS = 40;
export const PACK_PRICE_CENTS = 1000;
export const PACK_MONTHS = 12;

/**
 * Decided (docs/payments-design.md §14(a)): an upgrade mid-period grants the credits Paddle charges
 * for, pro rata (Medium -> High at half a period: 275 × 0.5 − 100 × 0.5 = 87.5 credits). "full" would
 * grant the new plan's whole month and let a Medium user buy 275 credits for about $21 by upgrading on
 * day 29 and downgrading at renewal.
 */
export const UPGRADE_CREDITS: "prorated" | "full" = "prorated";
/**
 * Decided (§14(f)): when a plan is cancelled or lapses, pack credits stay spendable under Free's
 * rules (Fast only, 5 a day) for the rest of their 12 months, rather than waiting for a new plan.
 */
export const PACK_CREDITS_AFTER_CANCEL: "spendable" | "frozen" = "spendable";
/** A message whose estimate's `high` passes this asks first (confirm: true). Free's is just above a Fast new game's high
 * (8, 2026-11-19; it was 3, under the new figures every Free new game would have asked): a typical one goes straight
 * through, one at high effort (up to 10) still asks. */
export const askFirstLimit = (plan: PlanId) => (plan === "free" ? 8 : 25);
/** Builds one user may have going at once (docs/pricing.md: High and above "two builds at once"). */
export const runsAtOnce = (plan: PlanId) => (plan === "free" || plan === "medium" ? 1 : 2);

/** Typical cost and range per message at medium effort, in credits (docs/pricing.md "Measured 2026-12-18"). Recalibrated
 * 2026-12-18 (PLAN package 10) on 101 real charges: beta 1's built answers on the live API (`admin:live stats --charges`)
 * and this PC's agent runs since the current rules (runs.jsonl), in test/estimate-charges.json. "typical" is never below
 * the measured median charge (the demo v3 build was shown 4.5 and charged 7.1); low and high are about p10 and p90.
 * test/estimate.mjs holds every group to its held-out builds (within 20% of their median) and fails when they drift.
 * 2026-11-19 (beta 1): the table first came from real charges; before, single test runs understated Smart and Best 2-4x. */
const TABLE: Record<"new" | "edit", Record<ModelChoice, [typical: number, low: number, high: number]>> = {
  edit: { fast: [0.4, 0.2, 0.7], smart: [4.5, 2.5, 9], best: [10, 3, 14] },
  new: { fast: [4.8, 3, 8], smart: [18.5, 12.5, 23], best: [46, 25, 60] },
};

export const EFFORTS: Effort[] = ["low", "medium", "high"];

/** How effort moves the cost against medium (the table above), per kind, measured: a Best new game at high effort was
 * charged a median 58 credits against 45.5 at medium (1.3×), a change at high 21.5 (Best) and 8.5 (Smart, 14 runs)
 * against 9.7 and 4.15 at medium (2.15×; 2026-12-18, it was 1.25× and 2×, under both medians); low from
 * RESULTS.md (Haiku low $0.038 vs medium $0.049 on a change, 0.8×; a new game low vs medium saved ~12%, 0.9×). */
const EFFORT_FACTOR: Record<"new" | "edit", Record<Effort, number>> = {
  new: { low: 0.9, medium: 1, high: 1.3 },
  edit: { low: 0.8, medium: 1, high: 2.15 },
};

export function estimate(kind: "new" | "edit", model: ModelChoice, plan: PlanId, effort: Effort = "medium"): Estimate {
  const f = EFFORT_FACTOR[kind][effort];
  const [typical, low, high] = TABLE[kind][model].map((c) => fromTenths(Math.max(1, Math.round(c * f * 10))));
  return { kind, model, typical, low, high, needsConfirm: high > askFirstLimit(plan), effort };
}

export const toTenths = (credits: number) => Math.round(credits * 10);
export const fromTenths = (tenths: number) => tenths / 10;

/**
 * A run's credit limit as a multiple of its hold (security review 11-30, "Left" 1). The hold is the estimate's `high`,
 * and real runs pass it often (docs/pricing.md: Fast changes measured up to 2× the range's top, Opus high-effort new
 * games up to 78 against 75): a limit of 1× would stop ordinary builds half-way and charge them for nothing built. 3×
 * stops a runaway; what the user has (below) is the money line. Set 1 for a limit of exactly the hold.
 */
export const RUN_LIMIT_HOLDS = 3;
/** ...and never less than this many credits ($0.30): a Fast change holds 0.7, and 3× that would cut a cheap run that
 * only ran a little long. */
export const RUN_LIMIT_MIN_CREDITS = 5;
const holdLimitTenths = (holdCredits: number) => Math.max(toTenths(holdCredits) * RUN_LIMIT_HOLDS, toTenths(RUN_LIMIT_MIN_CREDITS));

/**
 * What one run may spend, in credits: RUN_LIMIT_HOLDS × its hold (at least RUN_LIMIT_MIN_CREDITS), or what the user
 * has left for it (available minus
 * their other runs' holds, as credits.service `check` counts it), whichever is smaller; never below 0. The key proxy
 * refuses the run's model calls past it (key-proxy.ts `maxUsd`, runs.service `limitOf`).
 */
export function runLimitCredits(holdCredits: number, availableCredits: number, otherHoldsCredits: number): number {
  const left = toTenths(availableCredits) - toTenths(otherHoldsCredits);
  return fromTenths(Math.max(0, Math.min(holdLimitTenths(holdCredits), left)));
}

/** The same limit in dollars of API work at list prices, as the key proxy meters it. */
export const runLimitUsd = (holdCredits: number, availableCredits: number, otherHoldsCredits: number) =>
  runLimitCredits(holdCredits, availableCredits, otherHoldsCredits) * CREDIT_USD;

/**
 * What a finished run is charged, in credits: its work, but never more than the hold part of the limit above, nor more than
 * the user has when the charge is written (`availableTenths`, read under the ledger lock; never below 0), so a run
 * leaves no debt. What the key proxy let past the limit (the calls in flight when it was crossed) is TypePlay's.
 * `hold` null: TypePlay's own change, or a run with no hold: only the balance limits it.
 */
export function cappedCharge(credits: number, holdCredits: number | null, availableTenths: number): number {
  let tenths = toTenths(credits);
  if (holdCredits !== null) tenths = Math.min(tenths, holdLimitTenths(holdCredits));
  return fromTenths(Math.max(0, Math.min(tenths, availableTenths)));
}

/** What a finished run costs: its API-equivalent dollars in credits, rounded up to 0.1, at least 0.1. */
export function creditsForUsd(usd: number): number {
  const tenths = Math.ceil((usd / CREDIT_USD) * 10 - 1e-9);
  return fromTenths(Math.max(1, tenths));
}
