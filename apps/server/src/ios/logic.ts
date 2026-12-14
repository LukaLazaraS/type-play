// The iOS export's and the App Store wizard's pure parts (docs/ios-export-design.md §9, §16): the bundle id and version
// rules, the saved progress (checked before every write), the texts drafted by code (no AI), the age-rating answers by
// genre, the wizard's steps and the pre-submit checks. No I/O here: test/ios.mjs runs it directly.
import type {
  AppStoreCategory,
  AppStoreCheckItem,
  AppStoreConsoleStepId,
  AppStoreDraft,
  AppStoreProgress,
  AppStoreRating,
  AppStoreStep,
  AppStoreStepId,
  Genre,
  IosAccountState,
  IosApp,
  IosBuild,
  UpdateAppStoreBody,
} from "@typeplay/shared";

export class FieldError extends Error {}

// --- identity -------------------------------------------------------------------------------------------------------

/** Apple: "letters, digits, hyphens, and periods" (Godot's class reference; Apple's App ID rule), reverse-DNS. */
const BUNDLE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const REFUSED_PREFIXES = ["com.example.", "com.apple.", "app.typeplay.test."];

/** One plain sentence when the bundle id breaks a rule, else null. `allowTest`: the real proof's own app.typeplay.test.* id. */
export function bundleIdProblem(id: string, allowTest = false): string | null {
  if (id.length < 3 || id.length > 155) return "A bundle id is 3 to 155 characters.";
  if (!BUNDLE.test(id)) return "A bundle id has only letters, digits, hyphens and dots, in at least two parts (like app.typeplay.my-game).";
  const lower = id.toLowerCase();
  for (const p of REFUSED_PREFIXES) if (lower.startsWith(p) && !(allowTest && p === "app.typeplay.test.")) return `A bundle id can't start with ${p}`;
  return null;
}

/** The game's name as a bundle id part: lowercase, other characters as "-", at most 20, never empty or starting with a digit. */
export function slugOf(name: string): string {
  let s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
  if (!s || /^[0-9]/.test(s)) s = `g${s}`.slice(0, 20);
  return s;
}

/** Default: the Android package name with "_" as "-" (one identity in both stores), else app.typeplay.<slug>-<projectId>. */
export function defaultBundleId(name: string, projectId: string, androidPackage?: string | null): string {
  if (androidPackage) {
    const b = androidPackage.replace(/_/g, "-");
    if (!bundleIdProblem(b)) return b;
  }
  return `app.typeplay.${slugOf(name)}-${projectId.toLowerCase()}`;
}

export function appNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "The app needs a name.";
  if ([...n].length > 30) return "The name on the phone is 30 letters at most.";
  if (/[\p{Cc}\p{Cf}<>&"]/u.test(n)) return "The name can't hold <, >, & or quote marks.";
  return null;
}

const VERSION = /^\d{1,4}(\.\d{1,4}){0,2}$/;
export const versionProblem = (v: string): string | null => (VERSION.test(v) ? null : 'A version is up to three numbers with dots, like "1.0" or "1.2.3".');

/** Compares "1.2" and "1.10" part by part (missing parts count as 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** The next build number: above ours and above Apple's highest for the app (builds uploaded elsewhere count). */
export const nextBuildNumber = (ours: number, apples: number) => Math.max(ours, apples) + 1;

// --- the saved progress -----------------------------------------------------------------------------------------------

export const CONSOLE_STEPS: AppStoreConsoleStepId[] = ["agreements", "app-info", "age-rating", "privacy", "pricing", "trader", "testflight", "version", "review", "submit"];
export const CATEGORIES: AppStoreCategory[] = [
  "GAMES_ACTION", "GAMES_ADVENTURE", "GAMES_BOARD", "GAMES_CARD", "GAMES_CASINO", "GAMES_CASUAL", "GAMES_FAMILY", "GAMES_MUSIC",
  "GAMES_PUZZLE", "GAMES_RACING", "GAMES_ROLE_PLAYING", "GAMES_SIMULATION", "GAMES_SPORTS", "GAMES_STRATEGY", "GAMES_TRIVIA", "GAMES_WORD",
];

export const emptyProgress = (): AppStoreProgress => ({
  account: { kind: null, ready: false },
  listing: {
    name: null, subtitle: null, promo: null, description: null, keywords: null, category: null, category2: null,
    email: null, developer: null, privacyUrl: null, supportUrl: null, hostedPrivacy: false, reviewNotes: null,
  },
  shots: null,
  ratingConfirmed: false,
  privacyConfirmed: false,
  consoleDone: [],
  updatedAt: null,
});

const LIMITS: Record<"name" | "subtitle" | "promo" | "description" | "email" | "developer" | "privacyUrl" | "supportUrl" | "reviewNotes", number> = {
  name: 30, subtitle: 30, promo: 170, description: 4000, email: 254, developer: 80, privacyUrl: 500, supportUrl: 500, reviewNotes: 4000,
};
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const byteLength = (s: string) => Buffer.byteLength(s, "utf8");

function textField(key: string, v: unknown, max: number): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw new FieldError(`listing.${key} must be text or null.`);
  const t = v.replace(/\r\n/g, "\n").trim();
  if (!t) return null;
  if ([...t].length > max) throw new FieldError(`listing.${key} is ${max} characters at most.`);
  return t;
}

/** Reads a stored progress back (anything odd falls back to the empty value, field by field). */
export function readProgress(json: unknown): AppStoreProgress {
  const base = emptyProgress();
  if (!json || typeof json !== "object") return base;
  try {
    return applyPatch(base, json as UpdateAppStoreBody, true, (json as AppStoreProgress).updatedAt ?? null);
  } catch {
    return base;
  }
}

/** Merges a PATCH into the progress (objects one level deep; null clears); throws FieldError naming the field. */
export function applyPatch(p: AppStoreProgress, body: UpdateAppStoreBody, lenient = false, at: string | null = new Date().toISOString()): AppStoreProgress {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new FieldError("The body must be an object.");
  const next: AppStoreProgress = structuredClone(p);
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) {
    if (!["account", "listing", "shots", "ratingConfirmed", "privacyConfirmed", "consoleDone", "updatedAt"].includes(k) && !lenient) throw new FieldError(`Unknown field ${k}.`);
  }
  if (b.account !== undefined) {
    const a = b.account as Record<string, unknown>;
    if (!a || typeof a !== "object") throw new FieldError("account must be an object.");
    if (a.kind !== undefined) {
      if (a.kind !== null && a.kind !== "individual" && a.kind !== "organization") throw new FieldError("account.kind is individual, organization or null.");
      next.account.kind = a.kind as AppStoreProgress["account"]["kind"];
    }
    if (a.ready !== undefined) {
      if (typeof a.ready !== "boolean") throw new FieldError("account.ready is true or false.");
      next.account.ready = a.ready;
    }
  }
  if (b.listing !== undefined) {
    const l = b.listing as Record<string, unknown>;
    if (!l || typeof l !== "object") throw new FieldError("listing must be an object.");
    for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
      if (l[key] === undefined) continue;
      const v = textField(key, l[key], LIMITS[key]);
      if (v && key === "email" && !EMAIL.test(v)) throw new FieldError("listing.email isn't an email address.");
      if (v && (key === "privacyUrl" || key === "supportUrl") && !/^https:\/\/[^\s]+\.[^\s]+/.test(v)) throw new FieldError(`listing.${key} must be an https:// address.`);
      next.listing[key] = v;
    }
    if (l.keywords !== undefined) {
      const v = l.keywords === null ? null : textField("keywords", l.keywords, 100);
      if (v && byteLength(v) > 100) throw new FieldError("listing.keywords is 100 bytes at most (letters outside English take 2-3 bytes each).");
      next.listing.keywords = v;
    }
    for (const key of ["category", "category2"] as const) {
      if (l[key] === undefined) continue;
      if (l[key] !== null && !CATEGORIES.includes(l[key] as AppStoreCategory)) throw new FieldError(`listing.${key} isn't one of the App Store's game categories.`);
      next.listing[key] = l[key] as AppStoreCategory | null;
    }
    if (l.hostedPrivacy !== undefined) {
      if (typeof l.hostedPrivacy !== "boolean") throw new FieldError("listing.hostedPrivacy is true or false.");
      next.listing.hostedPrivacy = l.hostedPrivacy;
    }
  }
  if (b.shots !== undefined) {
    if (b.shots === null) next.shots = null;
    else {
      if (!Array.isArray(b.shots) || b.shots.length < 1 || b.shots.length > 10 || !b.shots.every((s) => typeof s === "string" && /^shot-(10|[1-9])\.png$/.test(s))) {
        throw new FieldError("shots is null or 1-10 screenshot names (shot-N.png).");
      }
      next.shots = [...new Set(b.shots as string[])];
    }
  }
  for (const key of ["ratingConfirmed", "privacyConfirmed"] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== "boolean") throw new FieldError(`${key} is true or false.`);
    next[key] = b[key] as boolean;
  }
  if (b.consoleDone !== undefined) {
    if (!Array.isArray(b.consoleDone) || !b.consoleDone.every((s) => CONSOLE_STEPS.includes(s as AppStoreConsoleStepId))) throw new FieldError("consoleDone lists App Store Connect step ids.");
    next.consoleDone = CONSOLE_STEPS.filter((s) => (b.consoleDone as string[]).includes(s));
  }
  next.updatedAt = at;
  return next;
}

// --- drafts (no AI) ---------------------------------------------------------------------------------------------------

const GENRE_CATEGORY: Record<Genre, AppStoreCategory> = {
  runner: "GAMES_ACTION", platformer: "GAMES_ACTION", puzzle: "GAMES_PUZZLE", racer: "GAMES_RACING", shooter: "GAMES_ACTION",
  towerdefence: "GAMES_STRATEGY", arcade: "GAMES_CASUAL", adventure: "GAMES_ADVENTURE",
};
const GENRE_WORDS: Record<Genre, string> = {
  runner: "runner", platformer: "platformer", puzzle: "puzzle", racer: "racing", shooter: "shooter", towerdefence: "tower defense", arcade: "arcade", adventure: "adventure",
};

export interface GameFacts {
  name: string;
  pitch: string | null;
  genre: Genre | null;
  controls: string | null;
  /** The game uses files from TypePlay's free (CC0) libraries. */
  libraryFiles: boolean;
  developer: string | null;
  email: string | null;
  year: number;
}

const cut = (s: string, n: number) => ([...s].length <= n ? s : [...s].slice(0, n - 1).join("").replace(/\s+\S*$/, "") + "…");

export function draftsFor(g: GameFacts): AppStoreDraft {
  const kind = g.genre ? GENRE_WORDS[g.genre] : "arcade";
  const pitch = (g.pitch ?? "").trim() || `A ${kind} game you can pick up in seconds.`;
  const name = cut(g.name.trim() || "My game", 30);
  const subtitle = cut(g.genre ? `A ${kind} game` : "Quick to play", 30);
  const description = [
    pitch,
    g.controls ? `How to play: ${g.controls.trim()}` : "Tap to play: the controls show on the screen.",
    "No account, no ads, no data collected: just the game.",
  ].join("\n\n");
  const words = [kind, "game", "casual", "offline", ...g.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)];
  let keywords = "";
  for (const w of [...new Set(words)]) {
    const next = keywords ? `${keywords},${w}` : w;
    if (byteLength(next) > 100) break;
    keywords = next;
  }
  const developer = g.developer?.trim() || "(your name)";
  const email = g.email ?? "(your email)";
  return {
    name,
    subtitle,
    promo: cut(pitch, 170),
    description: cut(description, 4000),
    keywords,
    category: g.genre ? GENRE_CATEGORY[g.genre] : "GAMES_CASUAL",
    copyright: `${g.year} ${developer}`,
    reviewNotes: [
      `${name} is a single-player ${kind} game.`,
      g.controls ? `Controls: ${g.controls.trim()}` : "Controls: tap the screen; the game shows how.",
      "No sign-in is needed, there are no purchases, and the game collects no data and makes no network requests.",
    ].join("\n"),
    privacy: privacyText(name, developer, email, g.year),
    thirdPartyContent: g.libraryFiles,
  };
}

export function privacyText(app: string, developer: string, email: string, year: number): string {
  return [
    `Privacy policy for ${app}`,
    `${app} is made by ${developer}. This policy says what the game does with your data: nothing.`,
    "The game collects no personal data. It has no accounts, no ads and no analytics, and it doesn't connect to the internet. What you do in the game stays on your device.",
    `If this changes, this page will say so before the change reaches the App Store. Questions: ${email}.`,
    `Last updated ${year}.`,
  ].join("\n\n");
}

export function ratingFor(genre: Genre | null): AppStoreRating {
  const violent = genre === "shooter" || genre === "towerdefence";
  const answers = [
    {
      id: "cartoon-violence",
      question: "Cartoon or Fantasy Violence",
      answer: violent ? "Infrequent/Mild" : "None",
      why: violent ? "Your game has enemies that are hit or destroyed, drawn as shapes, with no blood" : undefined,
    },
    { id: "realistic-violence", question: "Realistic Violence", answer: "None" },
    { id: "horror", question: "Horror/Fear Themes", answer: "None" },
    { id: "profanity", question: "Profanity or Crude Humor", answer: "None" },
    { id: "gambling", question: "Simulated Gambling", answer: "None" },
    { id: "ugc", question: "User-Generated Content, Messaging and Chat", answer: "No", why: "Players can't post or send anything in the game" },
    { id: "web", question: "Unrestricted Web Access", answer: "No" },
    { id: "ads", question: "Advertising", answer: "No" },
  ].map((a) => (a.why ? a : { id: a.id, question: a.question, answer: a.answer }));
  return { answers, likely: violent ? "9+" : "4+", basis: genre ? `From the game's genre: ${GENRE_WORDS[genre]}` : "From the game's genre (not known: answered for a calm game)" };
}

// --- steps and checks ---------------------------------------------------------------------------------------------------

export interface WizardFacts {
  app: IosApp;
  account: IosAccountState;
  build: IosBuild | null;
  olderBuild: IosBuild | null;
  progress: AppStoreProgress;
  draft: AppStoreDraft;
  shots: { name: string; width: number; height: number; alpha: boolean }[];
  icon: { width: number; height: number; alpha: boolean } | null;
  privacyHosted: boolean;
}

/** The listing's value: the owner's when set, else the draft. */
export const effective = <K extends keyof AppStoreDraft & keyof AppStoreProgress["listing"]>(f: WizardFacts, k: K) => f.progress.listing[k] ?? f.draft[k];

export function checksOf(f: WizardFacts): AppStoreCheckItem[] {
  const out: AppStoreCheckItem[] = [];
  const add = (id: AppStoreCheckItem["id"], group: AppStoreCheckItem["group"], status: AppStoreCheckItem["status"], text: string, step?: AppStoreStepId) =>
    out.push({ id, group, status, text, ...(step ? { step } : {}) });
  add("bundle", "app", f.app.bundleRegistered ? "ok" : "todo", f.app.bundleRegistered ? `${f.app.bundleId} is registered at Apple.` : "Register the bundle id at Apple.", "app");
  add("appRecord", "app", f.app.appRecord ? "ok" : "todo", f.app.appRecord ? `The app "${f.app.appRecord.name}" is in App Store Connect.` : "Make the app in App Store Connect.", "app");
  const b = f.build;
  if (!b) add("build", "build", f.olderBuild ? "warn" : "todo", f.olderBuild ? "The last build is of an older version: build this one." : "No build yet.", "build");
  else if (b.status === "failed") add("build", "build", "fail", b.failMessage ?? "The last build failed.", "build");
  else add("build", "build", b.status === "done" ? "ok" : "todo", b.status === "done" ? `Build ${b.buildNumber} (version ${b.version}) reached App Store Connect.` : "A build is on its way.", "build");
  add(
    "testflight",
    "build",
    b?.testflight === "ready" ? "ok" : b?.testflight === "invalid" ? "fail" : "todo",
    b?.testflight === "ready" ? "It is in TestFlight." : b?.testflight === "invalid" ? "Apple refused the build after processing." : "Not in TestFlight yet.",
    "build",
  );
  add("icon", "listing", f.icon && !f.icon.alpha && f.icon.width === 1024 ? "ok" : "todo", f.icon ? "The 1024 icon has no transparency." : "The game has no picture for its icon yet.", "listing");
  const shots = f.progress.shots ? f.shots.filter((s) => f.progress.shots!.includes(s.name)) : f.shots.slice(0, 5);
  add("shots", "listing", shots.length ? (shots.every((s) => !s.alpha) ? "ok" : "fail") : "todo", shots.length ? `${shots.length} iPhone ${shots.length === 1 ? "screenshot" : "screenshots"} at ${shots[0].width}×${shots[0].height}.` : "Make the screenshots.", "listing");
  const len = (s: string | null) => (s ? [...s].length : 0);
  const name = effective(f, "name");
  add("name", "listing", len(name) >= 2 && len(name) <= 30 ? "ok" : "fail", "The App Store name is 2 to 30 characters and must not be taken on the App Store.", "listing");
  add("subtitle", "listing", len(effective(f, "subtitle")) <= 30 ? "ok" : "fail", "The subtitle is 30 characters at most.", "listing");
  add("promo", "listing", len(effective(f, "promo")) <= 170 ? "ok" : "fail", "The promotional text is 170 characters at most.", "listing");
  add("description", "listing", len(effective(f, "description")) >= 10 ? "ok" : "fail", "The description says what the game is.", "listing");
  add("keywords", "listing", byteLength(effective(f, "keywords") ?? "") <= 100 ? "ok" : "fail", "Keywords are 100 bytes at most, with commas between them.", "listing");
  add("category", "listing", "ok", "A game category is picked.", "listing");
  add("email", "declarations", f.progress.listing.email ? "ok" : "todo", "Give the email App Review and players can reach you at.", "listing");
  const privacy = f.progress.listing.privacyUrl || (f.progress.listing.hostedPrivacy && f.privacyHosted);
  add("privacy", "declarations", privacy ? "ok" : "todo", privacy ? "The privacy policy has an address." : "Put the privacy policy on a page and give its address (Apple asks every app).", "listing");
  const support = f.progress.listing.supportUrl || (f.progress.listing.hostedPrivacy && f.privacyHosted);
  add("support", "declarations", support ? "ok" : "todo", support ? "Players have a support address." : "Give a support page address (it can be the same page, with your email on it).", "listing");
  add("rating", "declarations", f.progress.ratingConfirmed ? "ok" : "todo", "Check the age-rating answers.", "console");
  add("dataCollection", "declarations", f.progress.privacyConfirmed ? "ok" : "todo", 'Confirm "Data Not Collected" fits your game.', "console");
  return out;
}

export function stepsOf(f: WizardFacts, checks: AppStoreCheckItem[]): AppStoreStep[] {
  const a = f.account;
  const keyOk = !!a.ascKey?.check?.ok && a.ascKey.canProvision !== false;
  const keyBad = !!a.ascKey?.check && !a.ascKey.check.ok;
  const cmOk = !!a.codemagic?.check?.ok && a.codemagic.appReady;
  const cmBad = !!a.codemagic?.check && !a.codemagic.check.ok;
  const listingChecks = checks.filter((c) => c.step === "listing");
  const b = f.build;
  const s = (id: AppStoreStepId, status: AppStoreStep["status"]): AppStoreStep => ({ id, status });
  return [
    s("account", f.progress.account.ready && f.progress.account.kind ? "done" : "todo"),
    s("key", keyOk ? "done" : keyBad ? "attention" : "todo"),
    s("codemagic", cmOk ? "done" : cmBad ? "attention" : "todo"),
    s("app", f.app.bundleRegistered && f.app.appRecord ? "done" : "todo"),
    s("build", b?.status === "done" && b.testflight !== "invalid" ? "done" : b?.status === "failed" || b?.testflight === "invalid" || (!b && f.olderBuild) ? "attention" : "todo"),
    s("listing", listingChecks.every((c) => c.status === "ok") ? "done" : listingChecks.some((c) => c.status === "fail") ? "attention" : "todo"),
    s("console", CONSOLE_STEPS.every((c) => f.progress.consoleDone.includes(c)) ? "done" : "todo"),
  ];
}
