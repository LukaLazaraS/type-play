// The cap warning next to Build / Send (2026-12-18, PLAN package 10): before a message runs, when the estimate's upper
// end (the hold, `est.high`) is more than the plan lets it use, say so in plain words with what to do. It never blocks:
// the API starts a build when enough is left for its low end (credits.service `check`), and only that rule turns Build
// off (CreateApp `short`). What happens past each limit is the API's own rule, as written in docs/pricing.md:
// - Free's 5 a day gates the start only: a build that passes it still finishes, and the extra comes off the month's
//   credits (ledger: the day counts real charges; the demo v3 build was charged 7.1 with 5 left today).
// - What the account has is the run's hard limit (credits.ts `runLimitCredits`): past it the build stops, the game stays
//   at its last version and the credits it used are charged (runs.service `fail`, "Stopped at your limit").
import type { CreditBalance, Estimate } from "@typeplay/shared";
import { credits } from "./format";

export type CapWarning = { kind: "month" | "day"; text: string; link: { href: string; label: string } | null };

/** The upper end as the warning says it: whole credits from 1 up, rounded up, so it is never below the hold. */
const upTo = (n: number) => credits(n >= 1 ? Math.ceil(n - 1e-9) : n);

/**
 * The warning for this estimate and balance, or null. `perDay`: Free's daily allowance (5); `sales`: billing is on (a
 * plan or credits can be bought now), so the warning links to /billing; with billing off it says what waiting gives.
 */
export function capWarning(est: Estimate | undefined, balance: CreditBalance | undefined, perDay: number, sales: boolean): CapWarning | null {
  if (!est || !balance) return null;
  const { available, todayLeft } = balance;
  // Below the low end the API refuses: that is the balance line's job (Build is off), not a warning.
  if (available < est.low || (todayLeft !== null && todayLeft < est.low)) return null;
  const high = upTo(est.high);
  if (est.high > available) {
    const free = todayLeft !== null;
    return {
      kind: "month",
      text: `May use up to ${high} credits, and you have ${credits(available)}. If it needs more, it stops part-way and the credits it used are spent.${free ? " More free credits come next month." : ""}`,
      link: sales ? { href: "/billing?change=1", label: "Get credits" } : null,
    };
  }
  if (todayLeft !== null && est.high > todayLeft) {
    const wait = todayLeft < perDay ? ` Or wait until tomorrow for a full ${perDay}.` : "";
    return {
      kind: "day",
      text: `May use up to ${high} credits, more than the ${credits(todayLeft)} left today. It still finishes, taking the rest from this month's free credits.${wait}`,
      link: sales ? { href: "/billing?change=1", label: "Paid plans have no daily limit." } : null,
    };
  }
  return null;
}
