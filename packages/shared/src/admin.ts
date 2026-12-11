// The admin panel's API (2026-12-11; apps/server/README.md "Admin panel"): GET/POST /admin/*, for ADMIN_EMAILS only
// (403 admin_only for anyone else, signed out included). Money in USD cents, AI spend in dollars, credits in credits.

/** Today (since 00:00 UTC), the last 7 days and the last 30 days. */
export type AdminWindow = "day" | "week" | "month";
export type AdminTriple = Record<AdminWindow, number>;

export interface AdminVisits {
  /** false: the API has no Cloudflare analytics token (or it can't read analytics); `setup` says what to click. */
  connected: boolean;
  setup?: string;
  visitors?: AdminTriple;
  pageViews?: AdminTriple;
  /** The last 30 days, most visitors first (at most 8). */
  countries?: { country: string; requests: number }[];
  error?: string;
}

export interface AdminOverview {
  at: string;
  visits: AdminVisits;
  signUps: AdminTriple;
  /** Built (sent a message to the AI) or their game was played, on the day / in 7 / in 30 days. */
  active: AdminTriple;
  builds: { started: AdminTriple; built: AdminTriple; failed: AdminTriple };
  plays: { all: AdminTriple; gallery: AdminTriple };
  income: { grossCents: AdminTriple; refundedCents: AdminTriple; netCents: AdminTriple };
  /** The last 30 days by what was bought (a plan by its name, "pack"). */
  incomeBy: { what: string; payments: number; cents: number }[];
  aiSpendUsd: AdminTriple;
  credits: { sold: AdminTriple; free: AdminTriple; used: AdminTriple };
  /** The last 30 days: visitors (null without Cloudflare) → sign-ups → of them, a first build → a first payment. */
  funnel: { visitors: number | null; signUps: number; firstBuild: number; paid: number };
  totals: { users: number; games: number; shared: number; listed: number; payers: number };
  /** The daily health report's text as it would go to HQ now (the last 24 hours). */
  health: string[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  name: string | null;
  plan: string;
  credits: number;
  games: number;
  builds: number;
  failed: number;
  paidCents: number;
  source: string | null;
  createdAt: string;
  lastActive: string | null;
}

export interface AdminRun {
  id: string;
  projectId: string;
  game: string;
  status: string | null;
  model: string | null;
  attempt: number;
  credits: number;
  costUsd: number;
  versionN: number | null;
  /** The answer's first line (a failure says why there). */
  text: string;
  createdAt: string;
}

export interface AdminGameRow {
  id: string;
  name: string;
  ownerId: string;
  owner: string;
  state: "private" | "shared" | "listed" | "hidden";
  genre: string | null;
  versions: number;
  plays: number;
  failed: number;
  lastBuilt: string | null;
  icon: string | null;
  createdAt: string;
}

export interface AdminUser extends AdminUserRow {
  billingFlag: string | null;
  subscription: string | null;
  gameList: AdminGameRow[];
  payments: { id: string; kind: string; status: string; paidCents: number; refundedCents: number; paidAt: string }[];
  runs: AdminRun[];
  feedback: { id: string; page: string; text: string; createdAt: string; done: boolean }[];
}

export interface AdminGame extends AdminGameRow {
  ownerEmail: string;
  pitch: string | null;
  hiddenReason: string | null;
  galleryPin: number;
  galleryAskAt: string | null;
  galleryNoAt: string | null;
  versionsList: { n: number; label: string; buildId: string; createdAt: string; poster: boolean }[];
  chat: { id: string; role: string; text: string; status: string | null; model: string | null; credits: number; costUsd: number; versionN: number | null; createdAt: string }[];
  runs: AdminRun[];
  android: { id: string; status: string; failCode: string | null; failMessage: string | null; queuedAt: string }[];
  reports: { id: string; reason: string; text: string | null; createdAt: string; handled: boolean }[];
}

export interface AdminGalleryGame {
  id: string;
  name: string;
  owner: string;
  ours: boolean;
  genre: string | null;
  plays7: number;
  pin: number;
  hidden: boolean;
  icon: string | null;
  /** shared but not listed: when the owner was asked, and when they said no. */
  askAt: string | null;
  noAt: string | null;
}

export interface AdminGallery {
  /** In the gallery now: pinned first (their order), then by plays this week, as /explore's default shows them. */
  listed: AdminGalleryGame[];
  /** Listed by their owner, taken out by us (or 3 reports). */
  hidden: AdminGalleryGame[];
  /** Ours (TypePlay's and the admins'), built and not in the gallery: we may list them. */
  ours: AdminGalleryGame[];
  /** Players' games that are shared and built but not listed: only "Ask the owner". */
  askable: AdminGalleryGame[];
}

export type AdminGalleryAction = "hide" | "unhide" | "pin" | "unpin" | "up" | "down" | "list" | "unlist" | "ask";

export interface AdminIssues {
  failedBuilds: { reason: string; count: number; runs: AdminRun[] }[];
  retried: AdminRun[];
  reports: { id: string; projectId: string; game: string; reason: string; text: string | null; createdAt: string; handled: boolean }[];
  refunds: { id: string; userId: string; email: string; status: string; cents: number; reason: string | null; createdAt: string }[];
  chargebacks: { id: string; userId: string | null; email: string | null; cents: number; paidAt: string }[];
  android: { id: string; projectId: string; game: string; failCode: string | null; failMessage: string | null; queuedAt: string }[];
  feedback: { id: string; userId: string; email: string; projectId: string | null; page: string; text: string; createdAt: string; done: boolean }[];
}

export interface AdminMarketing {
  /** The last 90 days' sign-ups by where they came from ("direct": no source). */
  sources: { source: string; signUps: number; firstBuild: number; payers: number; paidCents: number }[];
  genres: { genre: string; games: number }[];
  /** First prompts said the same way (lower case, trimmed), most often first; no names. */
  prompts: { text: string; count: number }[];
  /** The words most used in first prompts (4 letters or more, common words left out). */
  words: { word: string; count: number }[];
}

/** GET /me/gallery-asks: the account's shared games TypePlay asked to put in the gallery (the Allow notice). */
export interface GalleryAsk {
  projectId: string;
  name: string;
}
