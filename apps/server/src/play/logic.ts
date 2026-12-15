// The Google Play publish wizard's pure logic (apps/server/README.md "The Google Play publish wizard"): no Nest, no
// database, no files, no clock of its own (the caller passes the day). The drafts written by code from what the game
// already has (no AI, no credits: decision 3), the category by genre, the privacy policy's text (decision 5), the
// content-rating answers (decision 7), the step statuses (decision 2), the pre-upload check (decision 6; every rule
// names its fact in research-r1.md, R1-R39), the PATCH validator and merger, and the capture tool's output line.
// test/play.mjs covers each part.
import type {
  AndroidApp,
  AndroidBuild,
  AndroidKeyInfo,
  Genre,
  PlayAssets,
  PlayCategory,
  PlayCheckItem,
  PlayConsoleStepId,
  PlayDraft,
  PlayPicture,
  PlayProgress,
  PlayRating,
  PlayRatingAnswer,
  PlayStep,
  PlayStepId,
} from "@typeplay/shared";
import { packageNameProblem } from "../../runner/android-prepare.mjs";
import { MIN_TARGET_SDK, REQUIRED_ABIS, type Inspect } from "../android/inspect.js";

// ---- Google's numbers ------------------------------------------------------------------------------------------------

/** R13: the store listing's text limits (full-width and half-width letters count the same: code points here). */
export const TITLE_MAX = 30;
export const SHORT_MAX = 80;
export const FULL_MAX = 4000;
export const EMAIL_MAX = 254;
export const DEVELOPER_MAX = 80;
export const URL_MAX = 500;
/** R16: phone screenshots, 2 to 8. */
export const SHOTS_MIN = 2;
export const SHOTS_MAX = 8;
/** R14: the icon, 512×512 32-bit PNG, at most 1024 KB. */
export const ICON_SIZE = 512;
export const ICON_MAX_BYTES = 1024 * 1024;
/** R15: the feature graphic, 1024×500, JPEG or 24-bit PNG (no alpha). */
export const FEATURE_W = 1024;
export const FEATURE_H = 500;
/** R16: each side 320-3,840 px, the long side at most 2.3 times the short one, at most 8 MB each. */
export const SHOT_SIDE_MIN = 320;
export const SHOT_SIDE_MAX = 3840;
export const SHOT_RATIO_MAX = 2.3;
export const SHOT_MAX_BYTES = 8 * 1024 * 1024;
/** R16: games need at least three 9:16 portrait (1080×1920) or 16:9 landscape (1920×1080) shots for the big spots. */
export const SHOT_BIG = { portrait: { width: 1080, height: 1920 }, landscape: { width: 1920, height: 1080 } } as const;
/** R11: the base module, compressed, at most 500 MB (counted in decimal megabytes: the stricter reading); over 200 MB
 * people on mobile data see a warning. The AAB's own size stands in for the download (it is never smaller). */
export const BASE_MODULE_MAX = 500_000_000;
export const MOBILE_DATA_WARN = 200_000_000;
/** Pictures sets a game may make a day (decision 4). */
export const SETS_A_DAY = 6;

export const STEP_IDS: readonly PlayStepId[] = ["account", "key", "aab", "pictures", "text", "check", "console"];
/** The Play Console steps in the order the site lists them (R27: Create app, App content, store settings, the listing,
 * testing, the release, the closed test, production). */
export const CONSOLE_STEPS: readonly PlayConsoleStepId[] = [
  "create", "privacy", "access", "ads", "rating", "audience", "data-safety", "declarations",
  "category", "listing", "testing", "upload", "testers", "production",
];
/** R19: Play's game categories. */
export const CATEGORIES: readonly PlayCategory[] = [
  "Action", "Adventure", "Arcade", "Board", "Card", "Casino", "Casual", "Educational", "Music", "Puzzle",
  "Racing", "Role Playing", "Simulation", "Sports", "Strategy", "Trivia", "Word",
];
export const GENRES: readonly Genre[] = ["runner", "platformer", "puzzle", "racer", "shooter", "towerdefence", "arcade", "adventure"];

/** The category a game of each genre is listed in (decision 3's table). */
export const CATEGORY_OF: Record<Genre | "none", PlayCategory> = {
  runner: "Arcade",
  platformer: "Action",
  puzzle: "Puzzle",
  racer: "Racing",
  shooter: "Action",
  towerdefence: "Strategy",
  arcade: "Arcade",
  adventure: "Adventure",
  none: "Casual",
};

/** What you do in each genre, the same words as the site's share pages (apps/web/src/content/seo.ts genreHook); the
 * no-genre line is the Play listing's own (the site's says how it was made, which a store listing doesn't need). */
export const GENRE_HOOK: Record<Genre | "none", string> = {
  runner: "run, jump and dodge as far as you can",
  platformer: "jump your way to the end of each level",
  puzzle: "solve each level one move at a time",
  racer: "race to the line and beat your best time",
  shooter: "aim, fire and survive each wave",
  towerdefence: "build towers and hold back every wave",
  arcade: "chase a high score in quick rounds",
  adventure: "explore and find your way to the end",
  none: "a quick game to pick up and play",
};

/** The genre as "a … game" (seo.ts genreWords). */
export const GENRE_WORDS: Record<Genre, string> = {
  runner: "runner game",
  platformer: "platformer",
  puzzle: "puzzle game",
  racer: "racing game",
  shooter: "shooter",
  towerdefence: "tower defence game",
  arcade: "arcade game",
  adventure: "adventure game",
};
const GENRE_LABEL: Record<Genre, string> = {
  runner: "Runner",
  platformer: "Platformer",
  puzzle: "Puzzle",
  racer: "Racer",
  shooter: "Shooter",
  towerdefence: "Tower defence",
  arcade: "Arcade",
  adventure: "Adventure",
};

// ---- text helpers ----------------------------------------------------------------------------------------------------

/** Letters as Play counts them (code points). */
export const letters = (s: string) => [...s].length;
export const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const ended = (s: string) => (/[.!?…]["'’”)\]]?$/u.test(s) ? s : `${s}.`);
export const article = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);
/** Emoji and pictographs (R18: none in the title). */
const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{200D}|\u{20E3}/u;
const EMOJI_ALL = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{200D}|\u{20E3}/gu;
/** Emoticons like :) ;-) :D (R18). */
const EMOTICON = /(^|\s)[:;=]-?[()DPp/\\|](?=\s|$)/;
/** The same special character twice or more in a row (R18: "repeated special characters"). */
const REPEATED_SPECIAL = /([!?*#$%&~^+=_.\-|@])\1/;

/** One line of text: control and format characters become spaces (nothing is trimmed: the owner may be mid-word). */
export const oneLine = (s: string) => s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ");
/** Many lines: \r\n and \r become \n, tabs a space, other control and format characters go. */
const manyLines = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[\u2028\u2029]/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x09\x0b-\x1f\x7f\p{Cf}]/gu, "");

// ---- the words Play refuses (R17, R18) -----------------------------------------------------------------------------

/** In a title (R18): ranking and store-performance claims, price or promotion, Play program names, calls to action. A
 * sure refusal. */
const TITLE_REFUSED: RegExp[] = [
  /#\s?1\b|\bno\.?\s?1\b|\bnumber one\b/i,
  /\bbest\b/i,
  /\bpopular\b/i,
  /\beditor[’']?s'?\s+(choice|pick)\b/i,
  /\b(app|game) of the year\b|\bbest of play\b/i,
  /\bmillion downloads?\b/i,
  /\b(sale|discount|discounted)\b|\d+\s?% off\b|\blimited time\b|\bprice drop\b/i,
  /\b(download|install|play|try|get it) now\b/i,
];
/** In a title, allowed when they are part of the name, so only a warning: "New" (a Play program word), "Top", "Hot". */
const TITLE_DOUBTFUL: RegExp[] = [/\bnew\b/i, /\btop\b/i, /\bhot\b/i];
/** In the descriptions (R18's deceptive claims and testimonials, R17's words): a warning, since Google judges them in
 * context. "Best" and "new" alone are ordinary words there ("beat your best time"), so only the claims are named. */
const DESCRIPTION_DOUBTFUL: RegExp[] = [
  /#\s?1\b|\bno\.?\s?1\b|\bnumber one\b/i,
  /\bthe best\b|\bbest (game|app|ever)\b|\bbest\s+\w+\s+ever\b/i,
  /\btop[- ]rated\b|\btop (game|app|\d+)\b/i,
  /\bmost popular\b/i,
  /\beditor[’']?s'?\s+(choice|pick)\b/i,
  /\b(app|game) of the year\b/i,
  /\bmillion downloads?\b/i,
  /\b(sale|discount|discounted)\b|\d+\s?% off\b|\blimited time\b|\bprice drop\b/i,
  /\b(download|install|play|try|get it) now\b/i,
];
/** Other games' and companies' names (R18: no brands without permission). Only maybe a brand: "Apple" may be the fruit,
 * "Sonic" a sound, so a warning that says "may". */
const BRANDS = /\b(minecraft|roblox|fortnite|mario|nintendo|pok[eé]mon|zelda|sonic|sega|tetris|pac-?man|candy crush|subway surfers|angry birds|flappy bird|among us|clash of clans|temple run|geometry dash|disney|marvel|pixar|playstation|xbox|google|youtube|tiktok|apple|iphone|facebook|instagram)\b/gi;

/** Each word once (case aside). */
const once = (words: readonly string[]) => words.filter((w, i) => words.findIndex((o) => o.toLowerCase() === w.toLowerCase()) === i);
/** The words as written in the text that the patterns find. */
const found = (text: string, res: readonly RegExp[]) => once(res.map((re) => re.exec(text)?.[0]?.trim() ?? "").filter(Boolean));
const brandsIn = (text: string) => once([...text.matchAll(BRANDS)].map((m) => m[0]));

/** The words of a title, as written: claims Play refuses (sure), possible brands, and words that are fine only as part
 * of the name. */
export function titleWords(title: string): { refused: string[]; brands: string[]; doubtful: string[] } {
  return { refused: found(title, TITLE_REFUSED), brands: brandsIn(title), doubtful: found(title, TITLE_DOUBTFUL) };
}

/** The claims and possible brands in a description, as written (empty: none). */
export function descriptionWords(text: string): string[] {
  return [...found(text, DESCRIPTION_DOUBTFUL), ...brandsIn(text)];
}
/** Words as a list in one level of quotes: "Best", "#1" and "Mario". */
const quoted = (words: readonly string[]) => {
  const q = words.map((w) => `"${w.replace(/"/g, "")}"`);
  return q.length > 1 ? `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}` : (q[0] ?? "");
};

/** The most repeated longer word of a description and its count (R18: no repetitive keywords). */
function mostRepeated(text: string): { word: string; n: number } | null {
  const counts = new Map<string, number>();
  for (const w of text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best: { word: string; n: number } | null = null;
  for (const [word, n] of counts) if (!COMMON.has(word) && (!best || n > best.n)) best = { word, n };
  return best;
}
const COMMON = new Set(["that", "this", "with", "your", "from", "have", "they", "them", "then", "there", "when", "what", "will", "each", "every", "into", "game", "play", "phone", "stays", "nothing"]);

// ---- the drafts (decision 3) --------------------------------------------------------------------------------------

/** What the drafts are made from: all of it the game already has. */
export interface GameFacts {
  /** AndroidApp.appName (≤ 30): the name on the phone. */
  appName: string;
  packageName: string;
  /** The public line shown (ownerPitch ?? pitch), or null. */
  pitch: string | null;
  genre: Genre | null;
  tags: string[];
  /** The game folder's NOTES.md, or null. */
  notes: string | null;
  orientation: "portrait" | "landscape";
}

/** The privacy policy's own facts: what the owner typed (or null) and the day it says. */
export interface PrivacyFacts {
  appName: string;
  packageName: string;
  developer: string | null;
  email: string | null;
  /** The policy's "last updated" day. */
  date: Date;
}

/** The title: the app's name without emoji and with single spaces, cut to 30 ("My game" when nothing is left). */
export function draftTitle(appName: string): string {
  const clean = oneLine(appName).replace(EMOJI_ALL, " ").replace(/\s+/g, " ").trim();
  return [...clean].slice(0, TITLE_MAX).join("").trim() || "My game";
}

/** The public line as one clean sentence, or null when it is empty, too long for `max` or makes a claim Play refuses. */
export function usableLine(pitch: string | null, max: number): string | null {
  const line = pitch ? ended(oneLine(pitch).replace(/\s+/g, " ").trim()) : "";
  if (!line || line === "." || letters(line) > max || descriptionWords(line).length || EMOJI.test(line)) return null;
  return line;
}

/** The short description: the public line if it fits in 80, else the genre's line and a true fact. */
export function draftShort(g: GameFacts): string {
  const own = usableLine(g.pitch, SHORT_MAX);
  if (own) return own;
  const hook = ended(capital(GENRE_HOOK[g.genre ?? "none"]));
  for (const s of [`${hook} Plays offline, no ads.`, `${hook} No ads.`, hook]) if (letters(s) <= SHORT_MAX) return s;
  return hook.slice(0, SHORT_MAX);
}

/** Words for keys, mice and keyboards: an input alternative made of these is not a touch control. */
export const KEYISH = /\b(space|spacebar|enter|return|esc|escape|shift|ctrl|control|alt|tab|backspace|delete|wasd|arrows?|arrow keys?|keys?|keyboard|click|clicks|clicking|mouse|wheel|cursor|gamepad|controller|joypad|f\d{1,2}|numpad)\b/i;
/** A single key or a range of keys ("W", "1-4", "A-D"), or only directions ("Left/Right", "up"). */
const KEY_NAME = /^([A-Z0-9](\s*-\s*[A-Z0-9])?|(up|down|left|right)([\s/-]+(up|down|left|right))*)$/i;
/** Words only touch has. A controls line counts when it has one of these. */
const TOUCH = /\b(tap|taps|tapped|tapping|touch|touches|touching|swipe|swipes|swiping|drag|drags|dragging|finger|fingers|thumb|tilt|tilts|pinch|joystick|on-screen)\b|\b(hold|press)\b[^;.]*\b(half|side) of the screen\b/i;
/** Developer notes, not player words: numbers with units, file names, code, arrows, percentages. */
export const TECHNICAL = /\b[xy]\b|%|\bpx\b|\d\s?(ms|s|px|fps)\b|\.(gd|cs|tscn|tres|json|md)\b|[_{}<>[\]`\\]|->|=>|>=|<=|\b(node|INF|bool|var|func|signal|true|false|null)\b|\bx\d|\d+x\b/;

/** One input alternative ("left click", "screen tap", "Space") kept when it isn't a key, a mouse button or a direction. */
const touchAlternative = (alt: string) => {
  const a = alt.trim();
  return !!a && !KEYISH.test(a) && !KEY_NAME.test(a);
};

/** Key and mouse names inside running text ("tap or Space to open the map", "Space/tap starts"), with the "or" or "/"
 * that joined them, and a single key letter right after a "/" ("Space/J"). */
const KEY_WORD = "(?:space(?:bar)?|enter|return|esc(?:ape)?|shift|ctrl|alt|tab|wasd|the arrow keys|arrow keys?|arrows?|left[- ]click|right[- ]click|click|mouse)";
const KEY_RUN = new RegExp(`\\s*(?:,|/|\\bor\\b|\\+)?\\s*\\b${KEY_WORD}\\b(?:\\s*(?:/|\\+)\\s*(?:\\b${KEY_WORD}\\b|\\b[A-Z]\\b))*`, "gi");
/** A single key letter on its own ("Z/U undo", "R restart", "A/D"): any capital but the words "A" and "I", which count
 * only next to a "/", "," or "+". */
const SINGLE_KEY = /(^|[\s/,+])(?:[B-HJ-Z]|[AI](?=\s*[/,+]))(?=$|[\s/,+.;:])/;
const hasKey = (s: string) => KEYISH.test(s) || SINGLE_KEY.test(s);
/** Running text with its key names taken out, and the "or", "a" or "/" they leave at the start. */
const stripKeys = (s: string) =>
  s
    .replace(KEY_RUN, "")
    .replace(/(\s*(?:\/|,|\bor\b)\s*)\b(?:[B-HJ-Z]|Up|Down|Left|Right)\b(?=\s*(?:\/|,|\bor\b|$|[.;:]))/g, "")
    .replace(/^(?:(?:or|and|a|an)\b|[\s,/+])+/i, "")
    .trim();

/** A touch input at the start of words ("Tap", "Screen tap", "Tapping the backdrop", "Hold the left half", "Release
 * early", "Press again in mid-air"). Group 1 is the verb. */
const TOUCH_START = /^(?:(?:a|an|one|any|the|first|single|screen)\s+)*(tap|taps|tapping|touch|touching|swipe|swiping|drag|dragging|hold|holding|press|pressing|release|releasing|tilt|tilting|pinch|pinching|lift|lifting)\b/i;

/** An action that is only a list of inputs ("tap / Up / W", "Up, W or tap"): the touch ones, or null when the action
 * isn't such a list ("tap or Space starts / restarts" is inputs and a verb, not a list). */
function touchList(action: string): string | null {
  const parts = action.split(/\s*(?:\/|,|\bor\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.some((p) => p.split(/\s+/).length > 3) || !parts.some((p) => !touchAlternative(p))) return null;
  if (!parts.every((p) => !touchAlternative(p) || TOUCH_START.test(p))) return null;
  return parts.filter(touchAlternative).join(" or ");
}

/** One clause of a Controls line: running text, or "<inputs> = <action>" / "<label>: <action>" with only the touch
 * inputs left (quotes and capitals kept: they say an input is a button). */
type Clause = { text: string } | { inputs: string[]; action: string };

/** A clause with its keys taken out: running text kept when it names no key, or when taking its keys out leaves a touch
 * clause; a clause with "=" or ":" keeps its touch inputs and its action; null when nothing is left. */
function cleanClause(clause: string): Clause | null {
  const m = /^(.*?)\s*(=|:)\s*(.+)$/.exec(clause);
  if (!m) {
    if (!hasKey(clause)) return { text: clause.trim() };
    const s = stripKeys(clause);
    return s && TOUCH.test(s) && !hasKey(s) ? { text: s } : null;
  }
  const inputs = m[1].split(/\s*(?:\/|,|\+|\bor\b|\band\b)\s*/i).filter(touchAlternative);
  if (!inputs.length) return null;
  let action = m[3].trim();
  if (hasKey(action)) {
    const list = touchList(action);
    action = list !== null ? list : stripKeys(action);
  }
  if (!action || hasKey(action) || action.includes("=")) return null;
  return { inputs, action };
}

// ---- Controls lines as player sentences (m9 of the tester's round 1: no "Phone:" labels, no "+", no key-table quotes) ----

/** Verbs a game's action starts with ("jump", "start, jump, restart", "double jump"), in their base form. */
const VERBS = new Set(
  ("jump double start restart begin drop fly flap shoot fire steer move swap build place pick select open close pause resume go dash slide turn " +
    "rotate launch throw hit bounce run play continue carry try retry drive brake accelerate boost dive climb attack aim send upgrade sell undo " +
    "skip stop speed slow switch toggle change choose buy collect grab catch dodge duck crouch glide hover spin stack merge match clear pop flip " +
    "push pull land reload zoom pan scroll look see show hide cancel confirm return quit exit step fall refill smash appear fill keep end work " +
    "get make do follow chase avoid release lift hold tap swipe drag press touch tilt").split(" "),
);
/** Words that make running text a sentence even without a verb of the list. */
const AUX = new Set(["is", "are", "was", "has", "have", "does", "do", "can", "will", "must"]);
/** A lowercase verb anywhere in the words (its base, -s, -es or -ed form), or a touch verb first ("Tap the hammer"):
 * running text without one ("Undo, Restart, Map buttons below the board": capitals are buttons' names) is a list of
 * names, not a sentence. */
const hasVerb = (s: string) =>
  (s.replace(/^\s*\p{Lu}(?=\p{Ll})/u, (c) => (TOUCH_START.test(s.trim()) ? c.toLowerCase() : c)).match(/(?<![\p{L}'])\p{Ll}[\p{Ll}'-]*/gu) ?? []).some((w) => AUX.has(w) || [w, w.replace(/s$/, ""), w.replace(/es$/, ""), w.replace(/e?d$/, "")].some((b) => VERBS.has(b)));
/** The action starts with a verb ("jump", "start, jump, restart", "one double jump", "Upgrade / Sell"). */
const verbFirst = (s: string) => VERBS.has((/^(?:(?:to|a|an|one|the)\s+)?([\p{L}-]+)/u.exec(s.trim())?.[1] ?? "").toLowerCase());
/** The action without a leading "a", "an", "one", "the" or "to" before its verb. */
const verbPart = (s: string) => s.trim().replace(/^(?:to|a|an|one|the)\s+(?=\S)/i, "");
/** A tap with no more to it: "tap", "a tap", "first tap", with what follows it ("on the title screen"), or null. */
const BARE_TAP = /^(?:(?:a|an|one|any|the|first|single)\s+)*(?:tap|touch)\b(.*)$/i;
/** What says only where or how often, not what for: a bare tap with only this after it is no instruction. */
const NO_PURPOSE = /^\s*(?:anywhere|again|on the screen|the screen|on screen)?\s*$/i;
/** A label that says only "on a phone" ("Phone:", "Touch:", "Mobile / touch:"). */
const DEVICE = /^(?:on\s+(?:a\s+)?)?(?:phones?|touch|touchscreens?|touch screens?|mobile|mobiles)$/i;
/** A label that says only "while playing" ("Play:", "In game:"). */
const IN_PLAY = /^(?:play|playing|in play|gameplay|game|in game|in-game|during play|controls)$/i;
/** Capitals kept as written: short names that are always capitals. */
const KEEP_CAPS = new Set(["OK", "UFO", "TV", "HP", "XP", "AI", "UI", "UK", "USA", "EU"]);

/** NOTES.md notation as player words: "left / right" → "left or right", " + " → " and ", an ALL-CAPS button name in
 * capitals only at its start ("NITRO" → "Nitro"), single spaces. */
function tidy(s: string): string {
  return s
    .replace(/\s+\+\s+|\s+plus\s+/g, " and ")
    .replace(/(\p{L})\s*\/\s*(?=\p{L})/gu, "$1 or ")
    .replace(/(?<![\p{L}'])(\p{Lu})(\p{Lu}[\p{Lu}']*)(?![\p{L}])/gu, (w, a: string, b: string) => (KEEP_CAPS.has(w) ? w : a + b.toLowerCase()))
    .replace(/\s+/g, " ")
    .trim();
}
/** The touch verbs' -ing forms and their base. */
const GERUND: Record<string, string> = { tapping: "tap", dragging: "drag", swiping: "swipe", holding: "hold", pressing: "press", touching: "touch", releasing: "release", tilting: "tilt", pinching: "pinch", lifting: "lift" };
/** "Screen tap" → "Tap the screen", "Tapping the backdrop" → "Tap the backdrop", "a tap" → "Tap". */
function inputWords(label: string): string {
  const s = label.trim().replace(/^(?:a|an|one|any)\s+/i, "");
  if (/^screen\s+tap$/i.test(s)) return "Tap the screen";
  return capital(s.replace(/^\p{L}+/u, (w) => GERUND[w.toLowerCase()] ?? w));
}

/**
 * One clause as a player sentence, or null when it can't be one (decision 3; the owner edits the draft anyway):
 *   running text kept when it has a touch word or a verb;
 *   "Phone: hold the left half" and "Play: tap grass" lose the label;
 *   a touch input and a verb become "<input> to <verb>" ("Tap: jump" → "Tap to jump", "Screen tap: jump" → "Tap the
 *   screen to jump"); "again in mid-air: double jump" after a tap → "Tap again in mid-air to double jump";
 *   a button name and a verb become "Tap <button> to <verb>" ('"Next wave" = send next wave' → "Tap Next wave to send
 *   next wave");
 *   a verb and a tap become "Tap to <verb>" ("Start or restart: a tap" → "Tap to start or restart");
 *   a screen's name and a touch sentence keep the sentence ("Map: tap an open level" → "Tap an open level");
 *   a touch input and a noun ("Tap a tower: range circle + info panel", "release early: lower jump") is dropped.
 * `lastVerb`: the touch verb of the sentence before ("Tap"), for a clause that starts with "again".
 */
function sentenceOf(c: Clause, lastVerb: string | null, first: boolean): string | null {
  const plain = (text: string): string | null => {
    const t = text.trim().replace(/^(?:or|and|then)\s+(?=\S)/i, "");
    const bare = BARE_TAP.exec(t);
    if (bare && NO_PURPOSE.test(bare[1])) return null;
    // Only inputs ("swipe, or tap"), or a touch named and not used ("a press that starts on it"): no instruction.
    if (/^(?:(?:tap|swipe|drag|hold|press|touch|tilt|pinch)\b[\s,]*(?:\b(?:or|and)\b\s*)?)+$/i.test(t) || /^(?:a|an|one|any|the)\s+\p{L}+\s+(?:that|which|who)\b/iu.test(t)) return null;
    // A sentence has a verb ("Floating joystick in left half, BITE / UP buttons" is a list of parts); the line's first
    // one names a touch.
    if (!hasVerb(t) || (first && !TOUCH.test(t))) return null;
    return tidy(t);
  };
  if ("text" in c) return plain(c.text);
  const label = c.inputs.join(" or ");
  const action = c.action;
  // "Space / touch = jump": touching is the input.
  if (/^touch(?:screen)?$/i.test(label) && verbFirst(action) && !TOUCH_START.test(action)) return tidy(`Tap to ${verbPart(action)}`);
  if (DEVICE.test(label) || IN_PLAY.test(label)) return plain(action);
  // A button: its name in quotes or in capitals ('"Next wave"', "PLAY").
  const button = /^["“'‘](.+)["”'’]$/u.exec(label)?.[1] ?? (/^\p{Lu}[\p{Lu}\s']+$/u.test(label) && /\p{Lu}{2}/u.test(label) ? label : null);
  if (button) return verbFirst(action) ? tidy(`Tap ${tidy(button)} to ${verbPart(action)}`) : null;
  if (/^again\b/i.test(label)) return lastVerb && verbFirst(action) ? tidy(`${lastVerb} ${label} to ${verbPart(action)}`) : null;
  if (TOUCH_START.test(label)) return verbFirst(action) ? tidy(`${inputWords(label)} to ${verbPart(action)}`) : null;
  const bare = BARE_TAP.exec(action.trim());
  if (bare && verbFirst(label)) return tidy(`Tap${bare[1].replace(/\s+$/, "")} to ${label.toLowerCase()}`);
  if (TOUCH_START.test(action.trim())) return plain(action);
  return null;
}

/**
 * The touch controls from NOTES.md's "## Controls" section, in player words (decision 3): only lines that name a touch
 * input; keyboard keys, mouse buttons and directions dropped from each input list; developer details (anything in
 * brackets, numbers with units, file names) left out; each clause a player sentence (sentenceOf: no "Phone:" label, no
 * "+", "/" or ALL-CAPS button names); a line that still reads like code is dropped. At most 5 lines.
 */
export function touchControls(notes: string | null): string[] {
  if (!notes) return [];
  const lines = notes.replace(/\r\n?/g, "\n").split("\n");
  const at = lines.findIndex((l) => /^#{1,3}\s*controls\b/i.test(l.trim()));
  if (at < 0) return [];
  // Bullets with their indented continuation lines, up to the next heading.
  const items: string[] = [];
  for (const raw of lines.slice(at + 1, at + 40)) {
    if (/^#{1,3}\s/.test(raw.trim())) break;
    if (!raw.trim()) continue;
    if (/^\s+\S/.test(raw) && items.length && !/^\s*[-*•]\s/.test(raw)) items[items.length - 1] += " " + raw.trim();
    else items.push(raw.trim().replace(/^[-*•]\s+/, ""));
  }
  const out: string[] = [];
  for (const item of items) {
    const plain = item.replace(/\s*\([^)]*\)/g, "").replace(/\s*\[[^\]]*\]/g, "");
    if (!TOUCH.test(plain)) continue;
    const sentences = plain
      .split(/(?<=[.!?])\s+|\s*;\s*/)
      .map((s) => s.trim().replace(/[.!?]+$/, ""))
      .filter(Boolean);
    const kept: string[] = [];
    let lastVerb: string | null = null;
    for (const s of sentences) {
      if (/^(keyboard|keys|desktop|computer|pc|on a computer)\b/i.test(s) || (/^mouse\b/i.test(s) && !TOUCH.test(s))) continue;
      const clause = cleanClause(s);
      const c: string | null = clause ? sentenceOf(clause, lastVerb, !kept.length) : null;
      // An "=" or a ":" left is a key table the cleaning couldn't read.
      if (!c || /[=:]/.test(c) || TECHNICAL.test(c) || descriptionWords(c).length) continue;
      // From the line's first touch clause on ("Tap = jump; again in mid-air = double jump"): what comes before it is
      // about another input.
      if (!kept.length && !TOUCH.test(c)) continue;
      kept.push(c.replace(/\s+/g, " ").replace(/\s+([,.:;!?])/g, "$1").replace(/^[,.:;/+\s]+/, "").replace(/[\s,;:/+]+$/, ""));
      const verb = TOUCH_START.exec(c)?.[1]?.toLowerCase();
      if (verb) lastVerb = capital(GERUND[verb] ?? verb.replace(/s$/, ""));
    }
    if (!kept.length) continue;
    // Each clause its own sentence: "Tap to jump. Tap again in mid-air to double jump."
    const line = kept.map((k) => ended(capital(k))).join(" ");
    if (letters(line) > 200 || EMOJI.test(line)) continue;
    out.push(line);
    if (out.length >= 5) break;
  }
  return out;
}

/** The full description: what the game is (its public line, else its genre's), how to play by touch, and the facts true
 * of every TypePlay Android build (no permissions, so offline; no ads, no purchases, no sign-in, nothing collected). */
export function draftFull(g: GameFacts): string {
  const title = draftTitle(g.appName);
  const lead = usableLine(g.pitch, 600) ?? `${title}: ${GENRE_HOOK[g.genre ?? "none"]}.`;
  const kind = g.genre ? article(GENRE_WORDS[g.genre]) : "a small game";
  const parts = [lead, `${title} is ${kind} you play right on your phone.`];
  const controls = touchControls(g.notes);
  if (controls.length) parts.push(["How to play", ...controls.map((c) => `• ${c}`)].join("\n"));
  parts.push(
    [
      "Good to know",
      `• Played with your phone held ${g.orientation === "landscape" ? "sideways" : "upright"}.`,
      "• Plays offline: no internet connection needed.",
      "• No ads and no in-app purchases.",
      "• No sign-in and no account.",
      "• Nothing about you is collected or shared. Anything the game saves stays on your phone.",
    ].join("\n"),
  );
  const full = parts.join("\n\n");
  return letters(full) <= FULL_MAX ? full : [...full].slice(0, FULL_MAX).join("");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "22 November 2026" (UTC). */
export const longDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Shown in the policy where the owner hasn't typed a name or an email yet. */
export const DEVELOPER_BLANK = "[your name]";
export const EMAIL_BLANK = "[your email]";

/**
 * The privacy policy (decision 5, R20): only statements that are true of every TypePlay Android build. It asks for no
 * permissions at all, so it has no internet access; no ads, accounts, analytics or third-party services; a best score or
 * settings kept on the device only, gone with the app. Paragraphs split by a blank line.
 */
export function privacyText(p: PrivacyFacts): string {
  const developer = p.developer?.trim() || DEVELOPER_BLANK;
  const email = p.email?.trim() || EMAIL_BLANK;
  return [
    `Privacy policy for ${p.appName}`,
    `Last updated: ${longDate(p.date)}`,
    `This policy is for the Android app ${p.appName} (${p.packageName}), made by ${developer}.`,
    `${p.appName} does not collect, store on any server, or share any personal data. The app asks for no permissions on your device and has no internet access, so nothing you do in it leaves your device.`,
    "There are no ads, no accounts or sign-in, no analytics and no tracking in the app, and no third-party services are built into it.",
    "The game may keep things like your best score and your settings on your device, so they are there the next time you play. They stay on your device only, and they are deleted when you uninstall the app.",
    "Because the app collects no data from anyone, it collects none from children either.",
    "If this policy changes, the new version will be posted at the same address with a new date.",
    `Questions about this policy: write to ${developer} at ${email}.`,
  ].join("\n\n");
}

/** Every draft for one game. */
export function draftsFor(g: GameFacts, privacy: PrivacyFacts): PlayDraft {
  return {
    title: draftTitle(g.appName),
    short: draftShort(g),
    full: draftFull(g),
    category: CATEGORY_OF[g.genre ?? "none"],
    privacy: privacyText(privacy),
  };
}

// ---- content rating (decision 7; R22-R25) ---------------------------------------------------------------------------

/** The IARC questionnaire's answers for a simple offline game of this genre and these tags (R24 is an estimate, not a
 * Google rule: each answer says to check it against the game). */
export function ratingFor(genre: Genre | null, tags: readonly string[]): PlayRating {
  const t = new Set(tags);
  const label = genre ? GENRE_LABEL[genre] : null;
  const fights: Partial<Record<Genre, [string, string]>> = {
    shooter: ["Yes: fantasy or cartoon violence, no blood, against non-human characters", "Your game is a shooter: things are hit and blown up, with no blood. If the enemies look like people, or there is blood, answer that instead."],
    platformer: ["Yes: mild cartoon violence (enemies are knocked out), no blood", "Platformers usually beat their enemies by jumping on them. If yours has no enemies, answer No."],
    towerdefence: ["Yes: fantasy violence (towers shoot creatures), no blood", "Your game is tower defence: towers shoot at creatures, with no blood."],
  };
  let violence = genre ? fights[genre] : undefined;
  if (!violence && t.has("roguelike")) violence = ["Yes: fantasy violence, no blood", "Roguelikes usually have fights. If yours has none, answer No."];
  if (violence && genre === "shooter" && t.has("firstperson")) violence = [violence[0], `${violence[1]} A first-person shooter is rated higher (PEGI 12) when the enemies look human.`];
  const calm = `${label ? `${label} games` : "Games"} like yours usually have no fighting. If yours has any, answer Yes.`;
  const none = "Nothing like this is in a TypePlay game unless you asked for it: check against your game.";
  const offline = "The app has no internet permission, so nothing goes online.";
  const answers: PlayRatingAnswer[] = [
    { id: "category", question: "Category", answer: "Game", why: "Your app is a game." },
    { id: "violence", question: "Violence", answer: violence?.[0] ?? "No", why: violence?.[1] ?? calm },
    {
      id: "fear",
      question: "Fear (scary scenes, horror)",
      answer: "No",
      why: genre === "adventure" ? "Adventure games can have dark places or monsters: if yours has scary moments, answer Yes (mild)." : "Only Yes if your game has scary scenes.",
    },
    { id: "sexuality", question: "Sexuality or nudity", answer: "No", why: none },
    { id: "language", question: "Bad language", answer: "No", why: none },
    { id: "substances", question: "Drugs, alcohol or tobacco", answer: "No", why: none },
    { id: "humour", question: "Crude humour", answer: "No", why: "Only Yes if your game has rude jokes." },
    { id: "gambling", question: "Gambling (real or simulated)", answer: "No", why: "No betting, casino or slot games inside." },
    {
      id: "interaction",
      question: "Users interact or share content",
      answer: "No",
      why: t.has("2players") ? "Two players share one phone; nothing goes online." : offline,
    },
    { id: "location", question: "Shares the user's location", answer: "No", why: "The app asks for no permissions, so it can't see where the phone is." },
    { id: "purchases", question: "Digital purchases", answer: "No", why: "A TypePlay build has no in-app purchases." },
    { id: "rewards", question: "Cash or prize rewards", answer: "No", why: "Nothing to win but a score." },
    { id: "internet", question: "Unrestricted internet (a web browser)", answer: "No", why: offline },
    { id: "online", question: "Online content, including AI-generated content", answer: "No", why: "Everything the game shows is in the app: nothing is fetched or generated while it is played." },
    { id: "restricted", question: "Age-restricted products", answer: "No", why: none },
  ];
  const likely = violence
    ? genre === "shooter" && t.has("firstperson")
      ? "PEGI 7 (12 if the enemies look human), ESRB Everyone 10+"
      : "PEGI 7, ESRB Everyone or Everyone 10+"
    : genre === "adventure"
      ? "PEGI 3 (7 with scary moments), ESRB Everyone"
      : "PEGI 3, ESRB Everyone";
  const shown = tags.filter((x) => ["roguelike", "firstperson", "2players", "cute", "cozy", "fantasy", "scifi"].includes(x));
  const basis = label
    ? `From the game's genre: ${label}${shown.length ? `, and its tags: ${shown.join(", ")}` : ""}`
    : `No genre was picked: answered for a simple game with no fighting${shown.length ? `, and its tags: ${shown.join(", ")}` : ""}`;
  return { answers, likely, basis };
}

// ---- progress: defaults, reading, the PATCH validator and merger ------------------------------------------------------

export function emptyProgress(): PlayProgress {
  return {
    account: { kind: null, madeAfterRule: null, ready: false },
    listing: { title: null, short: null, full: null, category: null, email: null, developer: null, privacyUrl: null, hostedPrivacy: false },
    shots: null,
    ratingConfirmed: false,
    uploadedVersionCode: null,
    closedTest: { startedOn: null, testers: null },
    consoleDone: [],
    updatedAt: null,
  };
}

/** A PATCH field that is wrong: 400 bad_request, the message "<field>: <one sentence>". */
export class FieldError extends Error {
  constructor(
    readonly field: string,
    sentence: string,
  ) {
    super(`${field}: ${sentence}`);
  }
}
const refuse = (field: string, sentence: string): never => {
  throw new FieldError(field, sentence);
};

/** What the validator needs to know besides the body. */
export interface PatchContext {
  /** The names of the screenshots in the current set ("shot-1.png" …). */
  shotNames: readonly string[];
  /** The server hosts privacy pages (PLAY_PRIVACY_PAGES=1). */
  privacyPages: boolean;
  /** Now (a closed test can't start in the future). */
  now: Date;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function objectAt(v: unknown, field: string): Record<string, unknown> {
  if (!isObject(v)) refuse(field, "must be an object.");
  return v as Record<string, unknown>;
}
function onlyKeys(o: Record<string, unknown>, allowed: readonly string[], prefix: string) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) refuse(prefix ? `${prefix}.${k}` : k, "is not something the wizard keeps.");
}
function boolAt(v: unknown, field: string): boolean {
  if (v === null) return false;
  if (typeof v !== "boolean") refuse(field, "must be true or false.");
  return v as boolean;
}
function textAt(v: unknown, field: string, max: number, what: string, multi = false): string | null {
  if (v === null) return null;
  if (typeof v !== "string") refuse(field, "must be text or null.");
  const s = multi ? manyLines(v as string) : oneLine(v as string);
  const n = letters(s);
  if (n > max) refuse(field, `${what} is ${max.toLocaleString("en-US")} letters at most (Google Play's limit); this one has ${n.toLocaleString("en-US")}.`);
  return s;
}
const EMAIL_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\.]{2,}$/;
/** An email address as Play takes it, trimmed; "" is no address (null). */
export function emailAt(v: unknown, field = "listing.email"): string | null {
  if (v === null) return null;
  if (typeof v !== "string") refuse(field, "must be text or null.");
  const s = (v as string).trim();
  if (!s) return null;
  if (s.length > EMAIL_MAX || !EMAIL_RE.test(s) || /\.\./.test(s)) refuse(field, "That isn't an email address.");
  return s;
}
/** An https address of a public page, trimmed; "" is no address (null). R20: an active public page (no PDF, no login). */
export function httpsUrlAt(v: unknown, field = "listing.privacyUrl"): string | null {
  if (v === null) return null;
  if (typeof v !== "string") refuse(field, "must be text or null.");
  const s = (v as string).trim();
  if (!s) return null;
  if (s.length > URL_MAX) refuse(field, `The address is ${URL_MAX} letters at most.`);
  let u: URL | null = null;
  try {
    u = new URL(s);
  } catch {
    u = null;
  }
  if (!u || u.protocol !== "https:") refuse(field, "The privacy policy's address must start with https://.");
  const host = u!.hostname;
  if (u!.username || u!.password || !host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || host === "localhost") refuse(field, "That isn't the address of a public web page.");
  if (/\.pdf$/i.test(u!.pathname)) refuse(field, "Google Play needs a web page, not a PDF.");
  return u!.toString();
}
/** YYYY-MM-DD, a real day, not before 2023 and not after tomorrow. */
function dayAt(v: unknown, field: string, now: Date): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) refuse(field, "must be a day as YYYY-MM-DD, or null.");
  const d = new Date(`${v as string}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) refuse(field, "isn't a real day.");
  if (d.getTime() < Date.UTC(2023, 0, 1) || d.getTime() > now.getTime() + 86_400_000) refuse(field, "The closed test can't start before 2023 or in the future.");
  return v as string;
}
function intAt(v: unknown, field: string, min: number, max: number): number | null {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) refuse(field, `must be a whole number from ${min} to ${max.toLocaleString("en-US")}, or null.`);
  return v as number;
}

/**
 * Checks a PATCH body against the contract (UpdatePlayBody) and merges it into the saved progress: objects one level
 * deep, a field sent as null cleared, `consoleDone` and `shots` replaced. Anything else (an unknown key, a wrong type, a
 * text over Play's limit, a non-https address, a bad email or day, an unknown Console step, a screenshot not in the set,
 * fewer than 2 or more than 8) throws a FieldError naming the field. `privacyChanged`: the developer or the email changed
 * (the policy's date moves).
 */
export function applyPatch(current: PlayProgress, body: unknown, ctx: PatchContext): { progress: PlayProgress; privacyChanged: boolean } {
  const b = objectAt(body, "body");
  onlyKeys(b, ["account", "listing", "shots", "ratingConfirmed", "uploadedVersionCode", "closedTest", "consoleDone"], "");
  const next: PlayProgress = structuredClone(current);
  if (b.account !== undefined) {
    const a = objectAt(b.account, "account");
    onlyKeys(a, ["kind", "madeAfterRule", "ready"], "account");
    if (a.kind !== undefined) {
      if (a.kind !== null && a.kind !== "personal" && a.kind !== "organization") refuse("account.kind", 'must be "personal", "organization" or null.');
      next.account.kind = a.kind as PlayProgress["account"]["kind"];
    }
    if (a.madeAfterRule !== undefined) {
      if (a.madeAfterRule !== null && typeof a.madeAfterRule !== "boolean") refuse("account.madeAfterRule", "must be true, false or null.");
      next.account.madeAfterRule = a.madeAfterRule as boolean | null;
    }
    if (a.ready !== undefined) next.account.ready = boolAt(a.ready, "account.ready");
  }
  if (b.listing !== undefined) {
    const l = objectAt(b.listing, "listing");
    onlyKeys(l, ["title", "short", "full", "category", "email", "developer", "privacyUrl", "hostedPrivacy"], "listing");
    if (l.title !== undefined) next.listing.title = textAt(l.title, "listing.title", TITLE_MAX, "The title");
    if (l.short !== undefined) next.listing.short = textAt(l.short, "listing.short", SHORT_MAX, "The short description");
    if (l.full !== undefined) next.listing.full = textAt(l.full, "listing.full", FULL_MAX, "The full description", true);
    if (l.developer !== undefined) next.listing.developer = textAt(l.developer, "listing.developer", DEVELOPER_MAX, "The developer name");
    if (l.category !== undefined) {
      if (l.category !== null && !CATEGORIES.includes(l.category as PlayCategory)) refuse("listing.category", "isn't one of Google Play's game categories.");
      next.listing.category = l.category as PlayCategory | null;
    }
    if (l.email !== undefined) next.listing.email = emailAt(l.email);
    if (l.privacyUrl !== undefined) next.listing.privacyUrl = httpsUrlAt(l.privacyUrl);
    if (l.hostedPrivacy !== undefined) {
      const on = boolAt(l.hostedPrivacy, "listing.hostedPrivacy");
      if (on && !ctx.privacyPages) refuse("listing.hostedPrivacy", "TypePlay doesn't host privacy pages yet: paste the policy into a page of your own.");
      next.listing.hostedPrivacy = on;
    }
  }
  if (b.shots !== undefined) {
    if (b.shots === null) next.shots = null;
    else {
      if (!Array.isArray(b.shots) || !b.shots.every((x) => typeof x === "string")) refuse("shots", "must be a list of screenshot names, or null.");
      const list = b.shots as string[];
      if (!ctx.shotNames.length) refuse("shots", "There are no screenshots yet: make the store pictures first.");
      if (list.length < SHOTS_MIN || list.length > SHOTS_MAX) refuse("shots", `Pick ${SHOTS_MIN} to ${SHOTS_MAX} screenshots (Google Play's rule).`);
      const unknown = list.find((x) => !ctx.shotNames.includes(x));
      if (unknown !== undefined) refuse("shots", `${JSON.stringify(unknown.slice(0, 40))} isn't one of this game's screenshots.`);
      if (new Set(list).size !== list.length) refuse("shots", "names a screenshot twice.");
      next.shots = [...list];
    }
  }
  if (b.ratingConfirmed !== undefined) next.ratingConfirmed = boolAt(b.ratingConfirmed, "ratingConfirmed");
  if (b.uploadedVersionCode !== undefined) next.uploadedVersionCode = intAt(b.uploadedVersionCode, "uploadedVersionCode", 0, 2_100_000_000);
  if (b.closedTest !== undefined) {
    const c = objectAt(b.closedTest, "closedTest");
    onlyKeys(c, ["startedOn", "testers"], "closedTest");
    if (c.startedOn !== undefined) next.closedTest.startedOn = dayAt(c.startedOn, "closedTest.startedOn", ctx.now);
    if (c.testers !== undefined) next.closedTest.testers = intAt(c.testers, "closedTest.testers", 0, 100_000);
  }
  if (b.consoleDone !== undefined) {
    if (!Array.isArray(b.consoleDone)) refuse("consoleDone", "must be a list of Play Console step ids.");
    const list = b.consoleDone as unknown[];
    const unknown = list.find((x) => typeof x !== "string" || !CONSOLE_STEPS.includes(x as PlayConsoleStepId));
    if (unknown !== undefined) refuse("consoleDone", `${JSON.stringify(String(unknown).slice(0, 40))} isn't a Play Console step.`);
    if (new Set(list).size !== list.length) refuse("consoleDone", "names a step twice.");
    // Kept in the Console's order, whatever order they were ticked in.
    next.consoleDone = CONSOLE_STEPS.filter((s) => list.includes(s));
  }
  next.updatedAt = ctx.now.toISOString();
  const privacyChanged = next.listing.developer !== current.listing.developer || next.listing.email !== current.listing.email;
  return { progress: next, privacyChanged };
}

/** The saved JSON read back: every field that isn't what the contract says falls back to its default (a row written by
 * an older version of this code, or by hand, never breaks the wizard). */
export function readProgress(json: unknown): PlayProgress {
  const p = emptyProgress();
  if (!isObject(json)) return p;
  const pick = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };
  const a = isObject(json.account) ? json.account : {};
  if (a.kind === "personal" || a.kind === "organization") p.account.kind = a.kind;
  if (typeof a.madeAfterRule === "boolean") p.account.madeAfterRule = a.madeAfterRule;
  p.account.ready = a.ready === true;
  const l = isObject(json.listing) ? json.listing : {};
  p.listing.title = pick(() => textAt(l.title ?? null, "t", TITLE_MAX, "t"), null);
  p.listing.short = pick(() => textAt(l.short ?? null, "s", SHORT_MAX, "s"), null);
  p.listing.full = pick(() => textAt(l.full ?? null, "f", FULL_MAX, "f", true), null);
  p.listing.developer = pick(() => textAt(l.developer ?? null, "d", DEVELOPER_MAX, "d"), null);
  p.listing.category = CATEGORIES.includes(l.category as PlayCategory) ? (l.category as PlayCategory) : null;
  p.listing.email = pick(() => emailAt(l.email ?? null), null);
  p.listing.privacyUrl = pick(() => httpsUrlAt(l.privacyUrl ?? null), null);
  p.listing.hostedPrivacy = l.hostedPrivacy === true;
  if (Array.isArray(json.shots) && json.shots.every((x) => typeof x === "string") && json.shots.length >= SHOTS_MIN && json.shots.length <= SHOTS_MAX) p.shots = [...(json.shots as string[])];
  p.ratingConfirmed = json.ratingConfirmed === true;
  p.uploadedVersionCode = pick(() => intAt(json.uploadedVersionCode ?? null, "u", 0, 2_100_000_000), null);
  const c = isObject(json.closedTest) ? json.closedTest : {};
  p.closedTest.startedOn = typeof c.startedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.startedOn) ? c.startedOn : null;
  p.closedTest.testers = pick(() => intAt(c.testers ?? null, "t", 0, 100_000), null);
  if (Array.isArray(json.consoleDone)) p.consoleDone = CONSOLE_STEPS.filter((s) => (json.consoleDone as unknown[]).includes(s));
  p.updatedAt = typeof json.updatedAt === "string" ? json.updatedAt : null;
  return p;
}

// ---- pictures ---------------------------------------------------------------------------------------------------------

/** One stored picture, as the row keeps it (PlayPicture plus where it is and what it is). */
export interface StoredPicture extends PlayPicture {
  sha256: string;
  /** The store path ("data/play/…" or the R2 key "play/…"). */
  path: string;
  /** The feature graphic's mean lightness (0-255) and colourfulness (0-255: R15 asks for vibrant, not white, black or dark grey). */
  luma?: number;
  chroma?: number;
}

/** What a picture's own bytes say (sharp's metadata): its format, size, alpha and bytes. */
export interface PictureFacts {
  format: string;
  width: number;
  height: number;
  alpha: boolean;
  bytes: number;
}

/**
 * Why a picture the capture made is not what the set needs (null: it is). Exact sizes (decision 4): the screenshots
 * 1080×1920 or 1920×1080 by the game's orientation as PNG without alpha, at most 8 MB; the feature graphic 1024×500 as JPEG
 * (or a PNG without alpha). One plain sentence, shown as the set's failure.
 */
export function capturedProblem(kind: "feature" | "shot", f: PictureFacts, orientation: "portrait" | "landscape"): string | null {
  if (kind === "feature") {
    if (f.width !== FEATURE_W || f.height !== FEATURE_H) return `The feature graphic came out ${f.width}×${f.height} instead of ${FEATURE_W}×${FEATURE_H}, so the set wasn't kept. Try again.`;
    if (f.format !== "jpeg" && !(f.format === "png" && !f.alpha)) return "The feature graphic came out in the wrong format, so the set wasn't kept. Try again.";
    return null;
  }
  const want = SHOT_BIG[orientation];
  if (f.width !== want.width || f.height !== want.height) return `A screenshot came out ${f.width}×${f.height} instead of ${want.width}×${want.height}, so the set wasn't kept. Try again.`;
  if (f.format !== "png" || f.alpha) return "A screenshot came out in the wrong format, so the set wasn't kept. Try again.";
  if (f.bytes > SHOT_MAX_BYTES) return "A screenshot came out bigger than Google Play's 8 MB, so the set wasn't kept. Try again.";
  return null;
}

/** The capture tool's result line (`@@store {...}`, facts.md "The capture tool"), checked; null when it isn't one. */
export type StoreLine =
  | {
      ok: true;
      orientation: "portrait" | "landscape";
      shots: { name: string; width: number; height: number; moment: string }[];
      feature: { name: string; width: number; height: number };
      /** --device steam (the Steam guide, 2026-12-15): Steam's capsules, by their file names. */
      capsules?: { name: string; role: string; width: number; height: number }[];
      ms: number;
    }
  | { ok: false; error: string };
/** Steam's capsule files (packages/agent/tools/store-shots.mjs STEAM_CAPSULES). */
export const CAPSULE_NAME = /^(capsule-(header|small|main|vertical)\.jpg|library-(capsule|hero)\.jpg|library-logo\.png)$/;
export function parseStoreLine(line: string): StoreLine | null {
  const m = /^@@store (\{.*\})\s*$/.exec(line);
  if (!m) return null;
  let j: unknown;
  try {
    j = JSON.parse(m[1]);
  } catch {
    return null;
  }
  if (!isObject(j)) return null;
  if (j.ok === false) return { ok: false, error: typeof j.error === "string" ? oneLine(j.error).slice(0, 300).trim() : "" };
  if (j.ok !== true || (j.orientation !== "portrait" && j.orientation !== "landscape") || !Array.isArray(j.shots) || !isObject(j.feature)) return null;
  const shots: { name: string; width: number; height: number; moment: string }[] = [];
  for (const s of j.shots) {
    if (!isObject(s) || typeof s.name !== "string" || !/^shot-[1-8]\.png$/.test(s.name)) return null;
    shots.push({ name: s.name, width: Number(s.width) || 0, height: Number(s.height) || 0, moment: typeof s.moment === "string" ? s.moment.slice(0, 40) : "" });
  }
  if (shots.length < SHOTS_MIN || shots.length > SHOTS_MAX || new Set(shots.map((s) => s.name)).size !== shots.length) return null;
  const f = j.feature;
  if (typeof f.name !== "string" || !/^feature\.(jpg|png)$/.test(f.name)) return null;
  let capsules: { name: string; role: string; width: number; height: number }[] | undefined;
  if (j.capsules !== undefined) {
    if (!Array.isArray(j.capsules) || j.capsules.length > 8) return null;
    capsules = [];
    for (const c of j.capsules) {
      if (!isObject(c) || typeof c.name !== "string" || !CAPSULE_NAME.test(c.name) || typeof c.role !== "string" || !/^[a-z_]{1,20}$/.test(c.role)) return null;
      capsules.push({ name: c.name, role: c.role, width: Number(c.width) || 0, height: Number(c.height) || 0 });
    }
    if (new Set(capsules.map((c) => c.name)).size !== capsules.length) return null;
  }
  return { ok: true, orientation: j.orientation, shots, feature: { name: f.name, width: Number(f.width) || 0, height: Number(f.height) || 0 }, ...(capsules ? { capsules } : {}), ms: Number(j.ms) || 0 };
}

/** The pick before the owner picks: the set's own order without its start screen (a title panel with "Tap or press
 * Space" on it) when 2 or more play screenshots are left, at most 8. */
export function defaultShots(shots: readonly PlayPicture[]): PlayPicture[] {
  const play = shots.filter((s) => !s.start);
  return (play.length >= SHOTS_MIN ? play : shots).slice(0, SHOTS_MAX);
}

/** The screenshots in the listing's order: the owner's pick (when every name is still in the set), else the default. */
export function pickedShots(shots: readonly PlayPicture[], pick: readonly string[] | null): PlayPicture[] {
  const byName = new Map(shots.map((s) => [s.name, s]));
  if (pick && pick.length >= SHOTS_MIN && pick.every((n) => byName.has(n))) return pick.map((n) => byName.get(n)!);
  return defaultShots(shots);
}

/** The shots with the picked ones first (PlayAssets.shots). */
export function shotsInOrder(shots: readonly PlayPicture[], pick: readonly string[] | null): PlayPicture[] {
  const first = pickedShots(shots, pick);
  return [...first, ...shots.filter((s) => !first.includes(s))];
}

// ---- the check (decision 6) ------------------------------------------------------------------------------------------

/** Everything the check and the steps look at. */
export interface WizardFacts {
  app: AndroidApp;
  key: AndroidKeyInfo | null;
  currentVersion: number;
  /** The newest AAB of the current version (any status) and what the tools read out of it (its row's inspect.json). */
  aab: AndroidBuild | null;
  inspect: Inspect | null;
  /** The newest done AAB of an older version, when the current one has none. */
  olderAab: AndroidBuild | null;
  progress: PlayProgress;
  draft: PlayDraft;
  assets: PlayAssets;
  /** The feature graphic's tone (StoredPicture.luma / chroma), when known. */
  featureTone: { luma: number; chroma: number } | null;
  /** TypePlay's hosted privacy page for this game is on and shown. */
  privacyLive: boolean;
  now: Date;
}

/** The texts the listing holds: the owner's where typed, else the draft. */
export function effectiveListing(p: PlayProgress, d: PlayDraft): { title: string; short: string; full: string; category: PlayCategory } {
  return { title: p.listing.title ?? d.title, short: p.listing.short ?? d.short, full: p.listing.full ?? d.full, category: p.listing.category ?? d.category };
}

/** A usable AAB: done and not past its 30 days. */
const usableAab = (b: AndroidBuild | null, now: Date) => !!b && b.status === "done" && (!b.expiresAt || Date.parse(b.expiresAt) > now.getTime());
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 10e6 ? 1 : 0)} MB`;

/** The pre-upload check: the file, the listing, the declarations. `todo` where there is nothing to check yet. */
export function checksOf(f: WizardFacts): PlayCheckItem[] {
  const out: PlayCheckItem[] = [];
  const add = (id: PlayCheckItem["id"], group: PlayCheckItem["group"], status: PlayCheckItem["status"], text: string, step?: PlayStepId) =>
    out.push({ id, group, status, text, ...(step ? { step } : {}) });

  // -- the file: the current version's AAB, from its row's inspect.json and bytes.
  const aab = f.aab;
  const i = usableAab(aab, f.now) ? f.inspect : null;
  // R13 (the package name is permanent; Create app asks for it) and §4.8 (not com.example).
  const pkgProblem = packageNameProblem(f.app.packageName);
  if (pkgProblem) add("package", "file", "fail", pkgProblem, "key");
  else if (i && i.package !== f.app.packageName) add("package", "file", "fail", `The Play package says ${i.package}, not ${f.app.packageName}: build it again.`, "aab");
  else add("package", "file", "ok", `Package name ${f.app.packageName}. It can't change once it is on Google Play.`);
  if (!aab || !i) {
    // One line for the eight file checks (build number, target SDK, permissions, size, 64-bit, 16 KB pages, debuggable,
    // signing): they all wait for the same file.
    const checked = "its build number, target SDK, permissions, size and signing are checked here";
    const why = !aab
      ? f.olderAab
        ? `Version ${f.currentVersion} has no Play package (.aab) yet; the last one is of version ${f.olderAab.versionN}. Build it again: ${checked}.`
        : `Build the Play package (.aab) first: ${checked} once it is built.`
      : aab.status === "expired" || aab.status === "done"
        ? `This version's Play package is gone (files are kept 30 days). Build it again: ${checked}.`
        : aab.status === "failed" || aab.status === "cancelled"
          ? `This version's Play package didn't build. Build it again: ${checked}.`
          : `The Play package is being built: ${checked} once it is done.`;
    add("aab", "file", "todo", why, "aab");
  } else {
    // R12: the version code goes up on every upload.
    const code = i.versionCode;
    const last = f.progress.uploadedVersionCode;
    if (last === null) add("versionCode", "file", "ok", `Build number ${code}. Tell the wizard the last one you upload, and it checks the next is higher.`);
    else if (code > last) add("versionCode", "file", "ok", `Build number ${code}, higher than ${last}, the last one on Google Play.`);
    else add("versionCode", "file", "fail", `Build number ${code} isn't higher than ${last}, the last one on Google Play: build a new package.`, "aab");
    // R9: target API 36 from 2026-08-31.
    add("targetSdk", "file", i.targetSdk >= MIN_TARGET_SDK ? "ok" : "fail", i.targetSdk >= MIN_TARGET_SDK ? `Targets Android 16 (API ${i.targetSdk}), as Google Play needs.` : `Targets API ${i.targetSdk}; Google Play needs ${MIN_TARGET_SDK} or higher.`, "aab");
    // R21 (Data safety: nothing collected) and the export's own rule: no permissions at all.
    add("permissions", "file", i.permissions.length ? "fail" : "ok", i.permissions.length ? `Asks for ${i.permissions.join(", ")}.` : "Asks for no permissions, so nothing to declare.", "aab");
    // R11: the base module at most 500 MB; over 200 MB a warning on mobile data.
    const bytes = aab.bytes ?? 0;
    add(
      "size",
      "file",
      bytes > BASE_MODULE_MAX ? "fail" : bytes > MOBILE_DATA_WARN ? "warn" : "ok",
      bytes > BASE_MODULE_MAX ? `${mb(bytes)}: over Google Play's 500 MB.` : bytes > MOBILE_DATA_WARN ? `${mb(bytes)}: people on mobile data get a size warning (over 200 MB).` : `${mb(bytes)}, well under Google Play's 500 MB.`,
      "aab",
    );
    // R10 / F56: 64-bit.
    const arm = REQUIRED_ABIS.every((a) => i.abis.includes(a));
    add("arm64", "file", arm ? "ok" : "fail", arm ? "64-bit (arm64), as Google Play needs." : `Built for ${i.abis.join(", ") || "no architecture"}: Google Play needs 64-bit.`, "aab");
    // R10 / F55: 16 KB pages.
    add("pages16k", "file", i.pageAlign16k ? "ok" : "fail", i.pageAlign16k ? "Ready for 16 KB pages." : "Not aligned to 16 KB pages: Google Play refuses updates without it from February 2027.", "aab");
    // §4.8: a debuggable package is refused.
    add("debuggable", "file", i.debuggable ? "fail" : "ok", i.debuggable ? "Debuggable: Google Play refuses it." : "Not debuggable.", "aab");
    // §4.7: signed with this game's upload key.
    const signed = i.signed && !!i.certSha256 && !!f.key && i.certSha256.toLowerCase() === f.key.certSha256.toLowerCase();
    add("signed", "file", signed ? "ok" : "fail", signed ? "Signed with your upload key." : "Not signed with this game's upload key: build it again.", "aab");
  }

  // -- the listing.
  const a = f.assets;
  // R14: the icon.
  if (!a.icon) add("icon", "listing", "todo", "No icon yet: it is made from the game's start screen once it has one, or upload your own.", "pictures");
  else {
    const okIcon = a.icon.width === ICON_SIZE && a.icon.height === ICON_SIZE && a.icon.format === "png" && a.icon.alpha && a.icon.bytes <= ICON_MAX_BYTES;
    // Cut from the start screen (the owner uploaded none): its words and buttons may be cut in half, and at Play's 48 px
    // it reads as a screenshot. Allowed, so a warning.
    if (!okIcon) add("icon", "listing", "fail", "The icon isn't a 512×512 32-bit PNG under 1 MB.", "pictures");
    else if (!f.app.hasIcon) add("icon", "listing", "warn", "The icon is cut from your start screen, so words on it may be cut off: upload a square icon of your own.", "pictures");
    else add("icon", "listing", "ok", `Icon 512×512, 32-bit PNG, ${Math.ceil(a.icon.bytes / 1024)} KB, your own picture.`, "pictures");
  }
  const older = a.versionN !== null && a.versionN < f.currentVersion;
  // R15: the feature graphic.
  if (!a.feature) add("feature", "listing", "todo", a.status === "making" ? "The store pictures are being made." : "Make the store pictures: the feature graphic and the screenshots.", "pictures");
  else {
    const p = a.feature;
    const okFeature = p.width === FEATURE_W && p.height === FEATURE_H && (p.format === "jpeg" || !p.alpha);
    const tone = f.featureTone;
    const dull = tone && (tone.luma > 235 || tone.luma < 40 || tone.chroma < 12);
    add(
      "feature",
      "listing",
      !okFeature ? "fail" : older || dull ? "warn" : "ok",
      !okFeature
        ? "The feature graphic isn't 1024×500 without transparency."
        : older
          ? `Feature graphic from version ${a.versionN}; the game is at version ${f.currentVersion}: make the pictures again.`
          : dull
            ? "Feature graphic 1024×500. It looks mostly white, black or grey: Google asks for vibrant colours."
            : "Feature graphic 1024×500, no transparency.",
      "pictures",
    );
  }
  // R16: 2-8 screenshots, each JPEG or 24-bit PNG, sides 320-3,840, ratio ≤ 2.3, ≤ 8 MB; games: 3 at 1080×1920 / 1920×1080.
  const picked = pickedShots(a.shots, f.progress.shots);
  if (!a.shots.length) add("shots", "listing", "todo", a.status === "making" ? "The screenshots are being taken." : "Make the store pictures to get the screenshots.", "pictures");
  else {
    const bad = picked.find((s) => {
      const long = Math.max(s.width, s.height);
      const short = Math.min(s.width, s.height);
      return !(s.format === "png" || s.format === "jpeg") || s.alpha || short < SHOT_SIDE_MIN || long > SHOT_SIDE_MAX || long > short * SHOT_RATIO_MAX || s.bytes > SHOT_MAX_BYTES;
    });
    const big = picked.filter((s) => Math.min(s.width, s.height) >= 1080 && Math.max(s.width, s.height) >= 1920).length;
    if (picked.length < SHOTS_MIN || picked.length > SHOTS_MAX) add("shots", "listing", "fail", `Pick ${SHOTS_MIN} to ${SHOTS_MAX} screenshots.`, "pictures");
    else if (bad) add("shots", "listing", "fail", `${bad.name} doesn't meet Google Play's screenshot rules.`, "pictures");
    else if (older) add("shots", "listing", "warn", `Screenshots from version ${a.versionN}; the game is at version ${f.currentVersion}: make the pictures again.`, "pictures");
    else if (big < 3) add("shots", "listing", "warn", `${picked.length} screenshots. Games need at least 3 at full size to be shown in Google Play's big spots.`, "pictures");
    else add("shots", "listing", "ok", `${picked.length} screenshots at ${picked[0].width}×${picked[0].height}.`);
  }
  // R13, R18: the title.
  const t = effectiveListing(f.progress, f.draft);
  const title = t.title.trim();
  const letterCount = (title.match(/\p{L}/gu) ?? []).length;
  if (!title) add("title", "listing", "fail", "Type a title.", "text");
  else if (letters(title) > TITLE_MAX) add("title", "listing", "fail", `The title has ${letters(title)} letters; Google Play takes ${TITLE_MAX}.`, "text");
  else if (EMOJI.test(title) || EMOTICON.test(title)) add("title", "listing", "fail", "Take the emoji out of the title: Google Play refuses them there.", "text");
  else if (REPEATED_SPECIAL.test(title)) add("title", "listing", "fail", "Take out the repeated marks (like !! or **): Google Play refuses them in a title.", "text");
  else if (letterCount >= 4 && title === title.toUpperCase() && title !== title.toLowerCase()) add("title", "listing", "warn", "The title is all in capitals: Google allows that only when it is how the name is written.", "text");
  else add("title", "listing", "ok", `Title: ${letters(title)} of ${TITLE_MAX} letters.`);
  // R13: the short and the full description.
  const short = t.short.trim();
  add("short", "listing", !short || letters(short) > SHORT_MAX ? "fail" : "ok", !short ? "Type a short description." : letters(short) > SHORT_MAX ? `The short description has ${letters(short)} letters; Google Play takes ${SHORT_MAX}.` : `Short description: ${letters(short)} of ${SHORT_MAX} letters.`, "text");
  const full = t.full.trim();
  add(
    "full",
    "listing",
    !full || letters(full) > FULL_MAX ? "fail" : "ok",
    !full ? "Type a full description." : letters(full) > FULL_MAX ? `The full description has ${letters(full).toLocaleString("en-US")} letters; Google Play takes 4,000.` : `Full description: ${letters(full).toLocaleString("en-US")} of 4,000 letters.`,
    "text",
  );
  // R17, R18: the words Play refuses.
  const tw = titleWords(title);
  const dw = [...new Set([...descriptionWords(short), ...descriptionWords(full)])];
  const repeat = mostRepeated(full);
  const titleRepeat = (title.toLowerCase().match(/\p{L}{3,}/gu) ?? []).find((w, n, all) => all.indexOf(w) !== n);
  if (tw.refused.length) add("words", "listing", "fail", `Take ${quoted(tw.refused)} out of the title: Google Play refuses rankings, prices, promotions and calls to action in a title.`, "text");
  else if (tw.brands.length) add("words", "listing", "warn", `${quoted(tw.brands)} in the title may be another company's name: Google Play refuses other brands unless you have their permission.`, "text");
  else if (tw.doubtful.length) add("words", "listing", "warn", `${quoted(tw.doubtful.slice(0, 1))} in the title is fine only as part of the game's name, never as a claim.`, "text");
  else if (dw.length) add("words", "listing", "warn", `The description says ${quoted(dw)}. Google Play may refuse claims, prices, calls to action and other companies' names there.`, "text");
  else if (titleRepeat) add("words", "listing", "warn", `"${titleRepeat}" is twice in the title: Google Play refuses repeated keywords.`, "text");
  else if (repeat && repeat.n > 10) add("words", "listing", "warn", `"${repeat.word}" is ${repeat.n} times in the description: Google Play refuses repeated keywords.`, "text");
  else add("words", "listing", "ok", "No words Google Play refuses (rankings, prices, calls to action, other brands).");
  // R19: a game category.
  add("category", "listing", CATEGORIES.includes(t.category) ? "ok" : "fail", CATEGORIES.includes(t.category) ? `Category: ${t.category}.` : "Pick a game category.", "text");
  // R3, R13: the contact email the listing shows.
  const email = f.progress.listing.email;
  add("email", "listing", email ? "ok" : "fail", email ? `Contact email: ${email}.` : "Type the contact email Google Play shows on the listing.", "text");
  // R20: a privacy policy for every app, on a live public page about this app.
  const url = f.progress.listing.privacyUrl;
  add(
    "privacy",
    "listing",
    url || f.privacyLive ? "ok" : "fail",
    f.privacyLive && f.progress.listing.hostedPrivacy ? "Privacy policy: TypePlay's page for this game." : url ? `Privacy policy: ${url}.` : "Add the address of the game's privacy policy: Google Play needs one for every app.",
    "text",
  );

  // -- the declarations: R22-R24 (the content rating questions, answered from the genre, confirmed by the owner).
  add("rating", "declarations", f.progress.ratingConfirmed ? "ok" : "todo", f.progress.ratingConfirmed ? "Content rating answers checked against your game." : "Check the suggested content rating answers against your game.", "check");
  return out;
}

/** The Console steps that apply: "testers" only for a personal account made after 13 November 2023, or when not sure (R4, R6). */
export function consoleStepsFor(p: PlayProgress): PlayConsoleStepId[] {
  const closedTest = p.account.kind !== "organization" && p.account.madeAfterRule !== false;
  return CONSOLE_STEPS.filter((s) => s !== "testers" || closedTest);
}

/** The seven steps' statuses (decision 2). */
export function stepsOf(f: WizardFacts, checks: readonly PlayCheckItem[]): PlayStep[] {
  const by = (id: PlayCheckItem["id"]) => checks.find((c) => c.id === id)?.status;
  const status: Record<PlayStepId, PlayStep["status"]> = {
    account: f.progress.account.ready ? "done" : "todo",
    key: f.key && f.key.downloads > 0 ? "done" : "todo",
    aab: "todo",
    pictures: "todo",
    text: "todo",
    check: "todo",
    console: "todo",
  };
  // aab: done only for a done, unexpired AAB of the current version whose file checks pass.
  const fileFails = checks.some((c) => c.group === "file" && c.status === "fail");
  if (usableAab(f.aab, f.now)) status.aab = fileFails ? "attention" : "done";
  else if (f.olderAab || f.aab?.status === "expired" || (f.aab?.status === "done" && !usableAab(f.aab, f.now))) status.aab = "attention";
  // pictures: the feature graphic and 2 or more shots; made from an older version: attention.
  const a = f.assets;
  if (a.icon && a.feature && a.shots.length >= SHOTS_MIN) status.pictures = a.versionN !== null && a.versionN < f.currentVersion ? "attention" : "done";
  // text: the texts pass, a category, an email, and a privacy address or the live hosted page.
  const textIds = ["title", "short", "full", "words", "category", "email", "privacy"] as const;
  if (textIds.every((id) => by(id) === "ok" || by(id) === "warn")) status.text = "done";
  else if ((["title", "short", "full", "words"] as const).some((id) => by(id) === "fail")) status.text = "attention";
  // check: no fail and no todo, the rating confirmed; a fail after the owner went through it: attention.
  const anyFail = checks.some((c) => c.status === "fail");
  if (!anyFail && !checks.some((c) => c.status === "todo") && f.progress.ratingConfirmed) status.check = "done";
  else if (anyFail && f.progress.ratingConfirmed) status.check = "attention";
  // console: every step that applies ticked.
  if (consoleStepsFor(f.progress).every((s) => f.progress.consoleDone.includes(s))) status.console = "done";
  return STEP_IDS.map((id) => ({ id, status: status[id] }));
}

/** Pictures sets still allowed in the day before `now`, from when the day's sets started. */
export function setsLeft(starts: readonly Date[], now: Date): number {
  return Math.max(0, SETS_A_DAY - starts.filter((d) => d.getTime() > now.getTime() - 86_400_000).length);
}
