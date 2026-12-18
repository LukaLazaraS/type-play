// Numbers and times as the app's screens say them.

const one = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** 20, 12.4, 0.3, 1,300. Credits have one decimal at most. */
export const credits = (n: number) => one.format(Math.round(n * 10) / 10);

/** "1 credit", "0.4 credits", "20 credits". */
export const creditsWord = (n: number) => `${credits(n)} ${Math.round(n * 10) === 10 ? "credit" : "credits"}`;

/**
 * An estimate before a message runs (2026-11-19): from 10 up in whole credits, "about 56 credits", and an upper bound
 * rounded up, "up to 57 credits" for 56.3, so it never says less than the API holds; below 10 with one decimal, "about
 * 4.5 credits". Balances and charges keep their decimal (creditsWord). The API's ask-first message rounds its "up to"
 * the same way (apps/server/src/credits/credits.service.ts).
 */
export const estimateWord = (n: number, upper = false) =>
  n >= 10 ? `${one.format(upper ? Math.ceil(n - 1e-9) : Math.round(n))} credits` : creditsWord(n);

/**
 * The cost shown before a message runs (2026-12-18, PLAN package 10): one number hid how wide builds spread (a Fast new
 * game "about 4.5 credits" was charged 2.7 to 7.6; the demo build 7.1), so where the upper end is 25% or more above the
 * usual cost it is a range from the usual to the upper end, both rounded up: "about 5-8 credits", "about 0.4-0.7
 * credits"; otherwise "about 4.5 credits" (estimateText; estimateCredits without the "about"). Never a number below the usual (the API keeps that at or above the median
 * charge, apps/server/test/estimate.mjs), never an upper end below the hold.
 */
export function estimateCredits({ typical, high }: { typical: number; high: number }): string {
  if (high < typical * 1.25) return estimateWord(typical);
  const up = (n: number) => (n >= 1 ? Math.ceil(n - 1e-9) : Math.ceil(n * 10 - 1e-9) / 10);
  const [from, to] = [up(typical), up(high)];
  return from >= to ? estimateWord(typical) : `${one.format(from)}–${one.format(to)} credits`; // an en dash, read "to"
}
/** "about 5-8 credits", "about 18 credits": estimateCredits with its "about". */
export const estimateText = (est: { typical: number; high: number }) => `about ${estimateCredits(est)}`;

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** "1 play", "940 plays", "1.2K plays", "10M plays": a play count as the gallery and the Share menu say it. */
export const playsWord = (n: number) => `${n < 1000 ? n : compact.format(n)} ${n === 1 ? "play" : "plays"}`;

/** "12", "940", "1.2K", "10M": the number alone, beside the play mark on a card (ui/PlayCount). */
export const playsShort = (n: number) => (n < 1000 ? String(n) : compact.format(n));

/** "just now", "5 min ago", "2 h ago", "yesterday", "3 days ago", then the date. */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d > 300 ? "numeric" : undefined });
}

/** "in about 6 hours", "in about an hour", "in less than an hour": until the free credits' day
 * turns over (midnight UTC), said as a wait rather than a clock time in a zone the player may not know. */
export function untilUtcMidnight(now = Date.now()): string {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  const h = Math.round((next.getTime() - now) / 3_600_000);
  return h < 1 ? "in less than an hour" : h === 1 ? "in about an hour" : `in about ${h} hours`;
}

/** Words that stay on one line ("37 builds ahead", "about 1 h 35 min"): a line breaks only between them. */
const unbroken = (s: string) => s.replace(/ /g, "\u00a0");

/** "1st in the queue", "1 build ahead", "12 builds ahead": a build's place while it waits for its turn (QueuePlace.ahead);
 * "in the queue" when the number is missing. */
export const aheadWord = (n: number) =>
  !Number.isFinite(n) ? "in the queue" : unbroken(n <= 0 ? "1st in the queue" : n === 1 ? "1 build ahead" : `${n.toLocaleString("en-US")} builds ahead`);

/**
 * "any minute now", "about 6 min", "about 1 h", "about 1 h 20 min": the rough wait until a build in line starts
 * (QueuePlace.waitMin). A minute or less is "any minute now": the API's floor while the build ahead runs past its usual length.
 */
export function waitWord(min: number): string {
  if (!Number.isFinite(min)) return "";
  // Past an hour, to the nearest 5 minutes: a rough guess shouldn't look exact ("about 1 h 1 min").
  const m = Math.max(1, Math.round(min) < 60 ? Math.round(min) : Math.round(min / 5) * 5);
  const h = Math.floor(m / 60);
  return unbroken(m <= 1 ? "any minute now" : m < 60 ? `about ${m} min` : m % 60 ? `about ${h} h ${m % 60} min` : `about ${h} h`);
}

/** A rough wait that runs past the moment the build would leave the line (QueuePlace.leavesAt): the line is too long for it. */
export const tooLong = (q: { waitMin: number; leavesAt: string }, now = Date.now()) => now + q.waitMin * 60_000 > Date.parse(q.leavesAt);

/** "2 builds ahead · about 6 min": a waiting build's place and wait, as one figures line (the dot keeps to the part
 * before it, so a narrow line never starts with it). */
export const placeWords = (q: { ahead: number; waitMin: number }) => [aheadWord(q.ahead), waitWord(q.waitMin)].filter(Boolean).join("\u00a0· ");

/** 0:42, 3:05, 12:00: how long a build has been running. */
export function clock(fromIso: string, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Best, high effort · 20 min · 61.4 credits · version 1": parts as one figures line that a narrow screen breaks only
 * between them, after a dot (an answer's line under its bubble). Empty parts are left out. */
export const figuresLine = (parts: (string | null | undefined)[]) =>
  parts
    .filter((p): p is string => !!p)
    .map(unbroken)
    .join("\u00a0· ");

/** "40 s", "1 min" to "59 min", "1 h", "1 h 5 min": how long a build ran, on one line (non-breaking spaces). */
export function ranWord(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return unbroken(`${s} s`);
  const m = Math.round(s / 60);
  if (m < 60) return unbroken(`${m} min`);
  return unbroken(m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
}

/** "$20", "$14.50", "$1,300": US dollars, with cents only when there are some. */
export const usd = (n: number) => {
  const cents = Math.round(n * 100);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100);
};

/** "$14.00": always with cents (what a card is charged). */
export const usdCents = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(n * 100) / 100);

/** "17 Nov" (with the year when it isn't this year). */
export const dayOf = (iso: string) => whenParts(iso).day;

/** "17 Oct" and "14:05" ("3 Mar 2025" before this year): a line in the credit history. */
export function whenParts(iso: string, now = Date.now()): { day: string; time: string } {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return { day: "", time: "" };
  const year = d.getFullYear() !== new Date(now).getFullYear();
  return {
    day: d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined }),
    time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
  };
}

/** A file's size in plain figures: "512 bytes", "84 KB", "2.1 MB" (the Assets tab, 2026-11-04). */
export function sizeWord(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
