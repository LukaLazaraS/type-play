// `admin overview [--since YYYY-MM-DD]` (src/admin.ts, 2026-12-17): the admin panel's Overview page as plain text, for HQ
// without the /admin sign-in (apps/server/README.md "Admin panel"), and sign-ups by source. Read only: the same queries
// as GET /admin/overview (AdminService.overview, bySource), no BillingAudit row, nothing written. Counts only, no addresses.
import type { AdminTriple } from "@typeplay/shared";
import { ENV_MODE } from "../env.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { AdminService } from "./admin.service.js";

export const OVERVIEW_USAGE = "admin overview [--since YYYY-MM-DD]   (read only: the panel's Overview and sign-ups by source)";

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "-");

export async function overviewAdmin(prisma: PrismaClient, args: string[]): Promise<void> {
  const i = args.indexOf("--since");
  const sinceText = i >= 0 ? args[i + 1] : undefined;
  const since = sinceText ? new Date(`${sinceText}T00:00:00Z`) : null;
  if (since && (Number.isNaN(since.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(sinceText!))) throw new Error(`usage: ${OVERVIEW_USAGE}`);

  const admin = new AdminService(prisma);
  // From a PC on the live database the health part's server files would be this PC's own (admin.ts `health`).
  const [o, sources] = await Promise.all([admin.overview(new Date(), { serverFiles: ENV_MODE !== "live" }), admin.bySource(since)]);

  const out: string[] = [];
  const line = (label: string, t: AdminTriple, f: (n: number) => string = num) =>
    out.push(`  ${label.padEnd(26)}${f(t.day).padStart(10)}${f(t.week).padStart(10)}${f(t.month).padStart(10)}`);
  out.push(`TypePlay overview, read ${o.at.replace("T", " ").slice(0, 16)} UTC (${ENV_MODE} database)`);
  out.push(`  ${"".padEnd(26)}${"today".padStart(10)}${"7 days".padStart(10)}${"30 days".padStart(10)}`);
  if (o.visits.connected && o.visits.visitors && o.visits.pageViews) {
    line("visitors (Cloudflare)", o.visits.visitors);
    line("page views", o.visits.pageViews);
  } else out.push(`  visitors (Cloudflare)     not connected${o.visits.error ? ` (${o.visits.error})` : " (no CLOUDFLARE_ANALYTICS_TOKEN in the root .env)"}`);
  line("sign-ups", o.signUps);
  line("active users", o.active);
  line("builds started", o.builds.started);
  line("builds built", o.builds.built);
  line("builds failed", o.builds.failed);
  line("plays (all)", o.plays.all);
  line("plays (gallery)", o.plays.gallery);
  line("income before tax", o.income.grossCents, usd);
  line("refunds + chargebacks", o.income.refundedCents, usd);
  line("net", o.income.netCents, usd);
  line("AI spend", o.aiSpendUsd, (n) => `$${n.toFixed(2)}`);
  line("net minus AI", { day: o.income.netCents.day / 100 - o.aiSpendUsd.day, week: o.income.netCents.week / 100 - o.aiSpendUsd.week, month: o.income.netCents.month / 100 - o.aiSpendUsd.month }, (n) => `$${n.toFixed(2)}`);
  line("credits sold", o.credits.sold);
  line("credits given free", o.credits.free);
  line("credits used", o.credits.used);
  if (o.visits.connected && o.visits.countries?.length) out.push(`  countries (30 days, requests): ${o.visits.countries.map((c) => `${c.country} ${c.requests}`).join(", ")}`);
  out.push(`  income by plan and pack (30 days): ${o.incomeBy.length ? o.incomeBy.map((b) => `${b.what} ${b.payments}x ${usd(b.cents)}`).join(", ") : "none"}`);
  const f = o.funnel;
  out.push(`  funnel (30 days): visitors ${f.visitors ?? "not connected"} -> sign-ups ${f.signUps} -> first build ${f.firstBuild} (${pct(f.firstBuild, f.signUps)}) -> paid ${f.paid} (${pct(f.paid, f.signUps)})`);
  const t = o.totals;
  out.push(`  all time: users ${t.users}, games ${t.games} (shared ${t.shared}, in the gallery ${t.listed}), payers ${t.payers}`);

  out.push("", `Sign-ups by source, signed up ${sinceText ? `on or after ${sinceText}` : "all time"}`);
  const cols = ["sign-ups", "1st msg", "1st game", "came back", "payments", "paid"];
  const w = Math.max(10, ...sources.map((s) => s.source.length + 2));
  out.push(`  ${"source".padEnd(w)}${cols.map((c) => c.padStart(10)).join("")}`);
  const sum = { signUps: 0, firstMessage: 0, firstGame: 0, cameBack: 0, payments: 0, paidCents: 0 };
  const row = (name: string, r: typeof sum) =>
    out.push(`  ${name.padEnd(w)}${[r.signUps, r.firstMessage, r.firstGame, r.cameBack, r.payments].map((n) => String(n).padStart(10)).join("")}${usd(r.paidCents).padStart(10)}`);
  for (const s of sources) {
    row(s.source.replace(/[\p{Cc}\p{Cf}]+/gu, " ").slice(0, 40), s);
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += s[k];
  }
  if (!sources.length) out.push("  (no sign-ups)");
  else row("total", sum);
  out.push(
    "",
    "Definitions: every account except TypePlay's own showcase account (as the panel); Luka's ADMIN_EMAILS accounts are counted.",
    "  source = User.signupSource, the first utm_source / ref / referring host, kept at sign-up; (none) = not set.",
    "  1st msg = sent at least one message to the AI. 1st game = at least one answer that made a version (a built game).",
    "  came back = sent a message, paid, or left a feedback note on a later UTC day than the sign-up's day (plays are not",
    "  counted: the site keeps no per-player visit, and a play of their game may be someone else's).",
    "  payments = Payment rows (any status); paid = paid before tax minus refunds, a chargeback counts $0.",
    "Read only: nothing was written (no audit row).",
  );
  console.log(out.join("\n"));
}
