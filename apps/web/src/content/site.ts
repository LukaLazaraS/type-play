// Facts shared by the public pages. Change them here, not in the pages.

export const site = {
  name: "TypePlay",
  tagline: "Type it. Play it.",
  domain: "typeplay.app",
  gamesDomain: "typeplay.dev",
  // Where playable games are served from: a separate origin, so a game's code can't touch the site.
  // Dev: `node scripts/games-server.mjs` on 3001. Live: https://typeplay.dev.
  gamesOrigin: process.env.NEXT_PUBLIC_GAMES_ORIGIN ?? "http://127.0.0.1:3001",
  email: "hello@typeplay.app",
  // Support phone: Luka's number, the earlier 398 198 was wrong (Luka 2026-12-04). Paddle's seller handbook requires
  // "buyer support details (email and phone number)"; shown in the footer, terms, privacy and
  // refund policy wherever the email is. Written as it should appear, e.g. "+995 5XX XX XX XX".
  phone: "+995 598 480 585" as string | null,
  // Who runs TypePlay. Named once, at the end of the terms and the privacy policy (Paddle wants
  // the sole proprietor's legal name in the terms; privacy law wants the data controller named);
  // everywhere else the site says "TypePlay", and no city or address (Luka, 2026-10-14). Must
  // match the Paddle account and the Individual Entrepreneur registration exactly; set `form`
  // once that registration exists. `country` is only the governing law of the terms.
  seller: {
    name: "Luka Lazarashvili",
    form: "Individual Entrepreneur" as string | null, // registered 2026-11, Small Business Status 2026-12-06
    country: "Georgia",
  },
  minAge: 13,
  paidAge: 18,
  refundDays: 14,
  updated: "8 December 2026",
} as const;

// Web and Android exist today (Android since 2026-10-25, on paid plans; page-copy-proposals.md C1), and Windows with the
// Steam guide (2026-12-15, on paid plans: the owner uploads to Steam from their own account; TypePlay never does). iOS says
// "coming" until it does (Luka, 2026-10-14): no dates we can't be sure of.
export type Platform = { name: string; status: "now" | "coming" };

export const platforms: Platform[] = [
  { name: "Web", status: "now" },
  { name: "Android", status: "now" },
  { name: "iOS", status: "coming" },
  { name: "Windows", status: "now" },
];

/** One message's cost in credits: what it usually costs, then the low and the high end of the range. */
export type Cost = readonly [usually: number, low: number, high: number];

/**
 * What one message costs, in credits, at the usual (medium) effort, per AI: a change to a game, and a new game. The low
 * end is a small change or a simple game, the high end a big one (a new mechanic; levels, menus, upgrades). This is the
 * app's own estimate, the price shown next to Send (apps/server/src/credits/credits.ts `TABLE`, from beta 1's charges:
 * docs/pricing.md "Measured 2026-12-18"), so the pricing page and the app never disagree: `npm run check`
 * fails when the two differ (apps/web/scripts/numbers-check.mjs, which also checks the plans against the API).
 */
export const estimates: Record<"edit" | "new", Record<"fast" | "smart" | "best", Cost>> = {
  edit: { fast: [0.4, 0.2, 0.7], smart: [4.5, 2.5, 9], best: [10, 3, 14] },
  new: { fast: [4.8, 3, 8], smart: [18.5, 12.5, 23], best: [46, 25, 60] },
};

export type AI = keyof (typeof estimates)["new"];
export const AIS: { id: AI; name: string }[] = [
  { id: "fast", name: "Fast" },
  { id: "smart", name: "Smart" },
  { id: "best", name: "Best" },
];

/**
 * The pricing page's "What credits buy" (components/CreditsTable.tsx): one message a row, the AIs across, every number
 * from `estimates` above, so it moves with the app's own estimate. A change and a simple new game at the estimate's
 * "usually" (the same figure the plan cards count games by: 100 credits / 18.5 = "about 5 Smart new games"); a big new game
 * at the range's top, "about" (nothing caps a charge: a message pays for the work it did). Each example is a real message we measured: "Make it night time." cost 0.3-0.4 on Fast on
 * three of the showcase games (agent/runs.jsonl, edit-show-*), the frog game 4.6 on Fast (beta1-fast-frog, 2026-11-19),
 * and a tower defence with a start menu, 3 levels and 4 towers to upgrade 8.2 on Fast and 18 on Smart (RESULTS.md 10-18;
 * its prompt is too long to quote, so the row describes it).
 */
export const creditRows: { id: string; name: string; example: string; quoted: boolean; about: boolean; cost: (ai: AI) => number }[] = [
  { id: "change", name: "A change", example: "Make it night time.", quoted: true, about: false, cost: (ai) => estimates.edit[ai][0] },
  {
    id: "simple",
    name: "A simple new game",
    example: "A game where a frog jumps between lily pads to cross a pond, avoiding fish.",
    quoted: true,
    about: false,
    cost: (ai) => estimates.new[ai][0],
  },
  {
    id: "big",
    name: "A big new game",
    example: "Levels, menus and upgrades, like a tower defence with a start menu, 3 levels and 4 towers you can upgrade.",
    quoted: false,
    about: true,
    cost: (ai) => estimates.new[ai][2],
  },
];

// Credits, decided 2026-10-16 (docs/pricing.md). One credit stands for $0.06 of AI work and sells
// for $0.20 on Medium, so every paid plan keeps 47-56% of its price even when every credit is used
// (after Paddle's fee, the 1% tax and 18% VAT on the AI bill). A message is charged for the work it
// actually did; `typical` is what a message usually costs (the estimate's "usually", above).
export const credits = {
  aiCostPerCredit: 0.06,
  freePerMonth: 20,
  freePerDay: 5,
  freeFirstDay: 10,
  pack: { price: 10, credits: 40, months: 12 },
  typical: {
    fastEdit: estimates.edit.fast[0],
    fastGame: estimates.new.fast[0],
    smartGame: estimates.new.smart[0],
    bestGame: estimates.new.best[0],
  },
} as const;

/**
 * About how many messages `budget` credits buy at `each` credits apiece, said so it never promises more than they buy:
 * rounded down, and from 50 up down to a multiple of 5 (1,300 credits at 18.5 a Smart game: "about 70", not 70.3).
 * In tenths, so 100 credits at 0.4 is exactly 250.
 */
export function about(budget: number, each: number): number {
  const n = Math.floor(Math.round(budget * 10) / Math.round(each * 10));
  return n >= 50 ? n - (n % 5) : n;
}
/** 1300 → "1,300". */
const num = (n: number) => n.toLocaleString("en-US");

export type Plan = {
  id: "free" | "medium" | "high" | "ultra" | "ultra-plus";
  name: string;
  price: number;
  period: "month";
  credits: number;
  /** Pricing page row: 1 = the three main cards, 2 = the big plans under them. */
  row: 1 | 2;
  summary: string;
  features: string[];
  cta: string;
};

// Names are game graphics settings (Luka, 2026-10-16). Every paid plan has the same AI (Fast, Smart
// and Best on every message); a bigger plan only buys more credits per dollar: High +10%, Ultra
// +20%, Ultra+ +30% against Medium. The game counts come from the estimate's "usually" (above), so they move with it:
// a Smart new game 18.5 credits, a Best one 46, a Fast one 4.8, a Fast change 0.4 (2026-12-18; docs/pricing.md "What a plan buys").
const t = credits.typical;
/** Free's daily limit in the pages' words (2026-12-26: 10 on the account's first day, in UTC as every day here). */
export const freeDays = `up to ${credits.freePerDay} a day (${credits.freeFirstDay} on your first day)`;
/** "about 14 Smart new games or 5 Best": what a month of a paid plan's credits buys. */
const buys = (n: number) => `about ${about(n, t.smartGame)} Smart new games or ${about(n, t.bestGame)} Best`;

export const plans: Plan[] = [
  {
    id: "free",
    name: "Free",
    price: 0,
    period: "month",
    credits: 20,
    row: 1,
    summary: "No card needed. Make games on Fast and play them in the browser.",
    features: [
      `${credits.freePerMonth} credits a month: about ${about(credits.freePerMonth, t.fastGame)} Fast new games. A build starts while the day's ${credits.freePerDay} last (${credits.freeFirstDay} on your first day) and may finish on the month's`,
      "Fast for new games and changes",
      // page-copy-proposals.md B1: the share page needs no account. No project download (Luka, 2026-11-27, D1 declined:
      // players take the Android files, never the whole project).
      "A share link anyone can open, no account needed",
      // On every plan: the app gives Restore to every plan, at no credits (page-copy-proposals.md A3, option A).
      "Every change is a version you can go back to",
      "A small TypePlay badge in your game",
    ],
    cta: "Start free",
  },
  {
    id: "medium",
    name: "Medium",
    price: 20,
    period: "month",
    credits: 100,
    row: 1,
    summary: "For making and finishing games. Smart by default, Best when you want it.",
    features: [
      `100 credits a month: about ${about(100, t.smartGame)} Smart new games, ${about(100, t.bestGame)} Best, or ${about(100, t.fastEdit)} Fast changes`,
      "Fast, Smart and Best on every message",
      // page-copy-proposals.md C3: Android builds cost no credits on paid plans (content/android.ts plan.text).
      "Android and Windows apps, with no credits to build them, and guides to Google Play and Steam. iOS when it arrives",
      "No badge in your game",
      "Unused credits carry over one month",
      "Credit packs when you run out",
    ],
    cta: "Get Medium",
  },
  {
    id: "high",
    name: "High",
    price: 50,
    period: "month",
    credits: 275,
    row: 1,
    summary: "For people who make a lot of games. 10% more credits per dollar.",
    features: [`275 credits a month: ${buys(275)}`, "Everything in Medium", "Two builds at once"],
    cta: "Get High",
  },
  {
    id: "ultra",
    name: "Ultra",
    price: 100,
    period: "month",
    credits: 600,
    row: 2,
    summary: "20% more credits per dollar than Medium.",
    features: [`600 credits a month: ${buys(600)}`, "Everything in High", "New genres first"],
    cta: "Get Ultra",
  },
  {
    id: "ultra-plus",
    name: "Ultra+",
    price: 200,
    period: "month",
    credits: 1300,
    row: 2,
    summary: "30% more credits per dollar than Medium.",
    features: [`${num(1300)} credits a month: ${buys(1300)}`, "Everything in Ultra", "Priority help by email"],
    cta: "Get Ultra+",
  },
];

// "Your game is yours", on the home and pricing pages (PLAN.md, "Better than the competitors" #1).
// Say only what the terms promise (legal.ts, "Your games are yours"). Not "download the whole
// project any time": the terms don't promise that yet.
export const ownership = {
  title: "Your game is yours.",
  points: [
    // The terms (legal.ts): you own the code and art the agent produces for you, and the exported builds; the bundled
    // free parts (templates, CC0 models) stay ours, yours to use in your games.
    "You own the code and art made for your game, and the exported builds.",
    "We take no share of what your game earns.",
    "Publish it anywhere, under your own name.",
  ],
  note: "On every plan.",
} as const;
