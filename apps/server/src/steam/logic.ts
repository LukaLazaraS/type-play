// The Steam guide's pure logic (apps/server/README.md "Windows export"): no Nest, no database, no files, no clock of its
// own (the caller passes the day). The saved progress and its PATCH validator, the step statuses, SteamPipe's build script
// for the game, the release dates from Valve's waits, the store texts, and the AI-disclosure drafts for Steam's content
// survey and itch.io's "Generative AI disclosure" field, written by code from TypePlay's own records of the game (no AI,
// no credits). Valve's and itch.io's rules, each with its page and the day it was read: apps/web/src/content/steam.ts.
// test/steam.mjs covers each part.
import type { Genre, SteamAiFacts, SteamAssets, SteamDraft, SteamProgress, SteamStep, SteamStepId, WindowsBuild } from "@typeplay/shared";
import { article, capital, draftShort, draftTitle, ended, GENRE_HOOK, GENRE_WORDS, KEYISH, letters, oneLine, TECHNICAL, usableLine } from "../play/logic.js";

// ---- The numbers ---------------------------------------------------------------------------------------------------

/** Windows builds a game may start a day (Android's 10 a game a day). */
export const BUILDS_A_DAY = 10;
/** Picture sets a game may make a day (the Play wizard's 6). */
export const SETS_A_DAY = 6;
/** A Windows build's file is kept this long (Android's 30 days), or until the next build replaces it. */
export const KEEP_DAYS = 30;
/** Valve: "You must provide at least 5 screenshots" (partner.steamgames.com/doc/store/assets/standard, read 2026-12-15). */
export const STEAM_SHOTS_MIN = 5;
/** Valve: "A 21-day waiting period between when you paid the app fee and when you can release that game"
 * (partner.steamgames.com/doc/gettingstarted/onboarding, read 2026-12-15). */
export const FEE_WAIT_DAYS = 21;
/** Valve: "you must have a Coming Soon page up for at least two weeks before releasing" (…/doc/store/coming_soon). */
export const COMING_SOON_DAYS = 14;
/** Our own caps on what the guide keeps (no store limit is claimed: Valve's aren't on the pages read). */
export const SHORT_MAX = 600;
export const TEXT_MAX = 8000;
/** Steamworks App IDs and depot IDs are numbers. */
const ID_RE = /^[1-9]\d{0,9}$/;
const DAY = 86_400_000;

/** The guide's steps in Valve's order (validation r1 item 5): the store page (pictures, texts) goes for review and public
 * as Coming Soon at least two weeks before release, so it comes before the upload, which only needs its review before
 * release. Progress is saved by field, never by a step's place, so a guide saved in the old order reads the same. */
export const STEP_IDS: readonly SteamStepId[] = ["build", "account", "pictures", "texts", "upload", "release"];

const MODEL_NAMES: Record<string, string> = { fast: "Claude Haiku", smart: "Claude Sonnet", best: "Claude Opus" };

// ---- Names and numbers of a build ----------------------------------------------------------------------------------

/** The .exe's file version: four numbers, each at most 65535 (Windows' rule): <game version>.<build number>.0.0. */
export function fileVersion(versionN: number, buildN: number): string {
  const c = (n: number) => Math.max(0, Math.min(65535, Math.floor(n)));
  return `${c(versionN)}.${c(buildN)}.0.0`;
}
export const exeNameOf = (slug: string) => `${slug}.exe`;
export const zipNameOf = (slug: string, versionN: number | null) => `${slug}-windows${versionN ? `-v${versionN}` : ""}.zip`;

/** Starts left today of `perDay`, from the start times of the last day. */
export function leftToday(starts: readonly Date[], now: Date, perDay: number): number {
  return Math.max(0, perDay - starts.filter((d) => d.getTime() > now.getTime() - DAY).length);
}

// ---- The progress and its PATCH --------------------------------------------------------------------------------------

export function emptyProgress(): SteamProgress {
  return {
    account: { ready: false, feePaidOn: null },
    appId: null,
    depotId: null,
    uploaded: false,
    picturesUp: false,
    texts: { short: null, about: null, steamAi: null, itchAi: null },
    textsDone: false,
    release: { comingSoonOn: null, pageSent: false, buildSent: false },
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
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function objectAt(v: unknown, field: string): Record<string, unknown> {
  if (!isObject(v)) refuse(field, "must be an object.");
  return v as Record<string, unknown>;
}
function onlyKeys(o: Record<string, unknown>, allowed: readonly string[], prefix: string) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) refuse(prefix ? `${prefix}.${k}` : k, "is not something the guide keeps.");
}
function boolAt(v: unknown, field: string): boolean {
  if (v === null) return false;
  if (typeof v !== "boolean") refuse(field, "must be true or false.");
  return v as boolean;
}
/** Lines kept, control characters out, at most `max` letters. "" is the draft again (null). */
function textAt(v: unknown, field: string, max: number): string | null {
  if (v === null) return null;
  if (typeof v !== "string") refuse(field, "must be text or null.");
  const s = (v as string).replace(/\r\n?/g, "\n").replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (c) => (c === "\n" || c === "\t" ? c : " "));
  if (!s.trim()) return null;
  const n = letters(s);
  if (n > max) refuse(field, `is ${max.toLocaleString("en-US")} letters at most here; this one has ${n.toLocaleString("en-US")}.`);
  return s;
}
function idAt(v: unknown, field: string, what: string): string | null {
  if (v === null) return null;
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : refuse(field, "must be digits or null.");
  if (!s) return null;
  if (!ID_RE.test(s)) refuse(field, `${what} is a number, the digits Steamworks shows (e.g. 480).`);
  return s;
}
function dayAt(v: unknown, field: string, now: Date): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) refuse(field, "must be a day as YYYY-MM-DD, or null.");
  const d = new Date(`${v as string}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) refuse(field, "isn't a real day.");
  if (d.getTime() < Date.UTC(2013, 0, 1) || d.getTime() > now.getTime() + DAY) refuse(field, "can't be in the future.");
  return v as string;
}

/** Checks a PATCH body against the contract (UpdateSteamBody) and merges it into the saved progress (objects one level
 * deep, null clears). Anything else throws a FieldError naming the field. */
export function applyPatch(current: SteamProgress, body: unknown, now: Date): SteamProgress {
  const b = objectAt(body, "body");
  onlyKeys(b, ["account", "appId", "depotId", "uploaded", "picturesUp", "texts", "textsDone", "release"], "");
  const p: SteamProgress = structuredClone(current);
  if ("account" in b) {
    if (b.account === null) p.account = emptyProgress().account;
    else {
      const a = objectAt(b.account, "account");
      onlyKeys(a, ["ready", "feePaidOn"], "account");
      if ("ready" in a) p.account.ready = boolAt(a.ready, "account.ready");
      if ("feePaidOn" in a) p.account.feePaidOn = dayAt(a.feePaidOn, "account.feePaidOn", now);
    }
  }
  if ("appId" in b) p.appId = idAt(b.appId, "appId", "An App ID");
  if ("depotId" in b) p.depotId = idAt(b.depotId, "depotId", "A depot ID");
  if (p.appId && p.depotId && p.appId === p.depotId) refuse("depotId", "is the depot's own number, not the App ID.");
  if ("uploaded" in b) p.uploaded = boolAt(b.uploaded, "uploaded");
  if ("picturesUp" in b) p.picturesUp = boolAt(b.picturesUp, "picturesUp");
  if ("texts" in b) {
    if (b.texts === null) p.texts = emptyProgress().texts;
    else {
      const t = objectAt(b.texts, "texts");
      onlyKeys(t, ["short", "about", "steamAi", "itchAi"], "texts");
      if ("short" in t) p.texts.short = textAt(t.short, "texts.short", SHORT_MAX);
      if ("about" in t) p.texts.about = textAt(t.about, "texts.about", TEXT_MAX);
      if ("steamAi" in t) p.texts.steamAi = textAt(t.steamAi, "texts.steamAi", TEXT_MAX);
      if ("itchAi" in t) p.texts.itchAi = textAt(t.itchAi, "texts.itchAi", TEXT_MAX);
    }
  }
  if ("textsDone" in b) p.textsDone = boolAt(b.textsDone, "textsDone");
  if ("release" in b) {
    if (b.release === null) p.release = emptyProgress().release;
    else {
      const r = objectAt(b.release, "release");
      onlyKeys(r, ["comingSoonOn", "pageSent", "buildSent"], "release");
      if ("comingSoonOn" in r) p.release.comingSoonOn = dayAt(r.comingSoonOn, "release.comingSoonOn", now);
      if ("pageSent" in r) p.release.pageSent = boolAt(r.pageSent, "release.pageSent");
      if ("buildSent" in r) p.release.buildSent = boolAt(r.buildSent, "release.buildSent");
    }
  }
  return p;
}

/** The saved JSON back as SteamProgress, every field checked (anything odd: its empty value). */
export function readProgress(json: unknown): SteamProgress {
  const p = emptyProgress();
  if (!isObject(json)) return p;
  const str = (v: unknown, re?: RegExp) => (typeof v === "string" && (!re || re.test(v)) ? v : null);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (isObject(json.account)) {
    p.account.ready = json.account.ready === true;
    p.account.feePaidOn = str(json.account.feePaidOn, day);
  }
  p.appId = str(json.appId, ID_RE);
  p.depotId = str(json.depotId, ID_RE);
  p.uploaded = json.uploaded === true;
  p.picturesUp = json.picturesUp === true;
  if (isObject(json.texts)) {
    for (const k of ["short", "about", "steamAi", "itchAi"] as const) p.texts[k] = str(json.texts[k]);
  }
  p.textsDone = json.textsDone === true;
  if (isObject(json.release)) {
    p.release.comingSoonOn = str(json.release.comingSoonOn, day);
    p.release.pageSent = json.release.pageSent === true;
    p.release.buildSent = json.release.buildSent === true;
  }
  return p;
}

// ---- Steps and dates -------------------------------------------------------------------------------------------------

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Valve's waits from the days the owner gave: the fee + 21 days, Coming Soon + 14 days; the earliest release the later. */
export function datesOf(p: SteamProgress): { afterFee: string | null; afterComingSoon: string | null; earliest: string | null } {
  const afterFee = p.account.feePaidOn ? addDays(p.account.feePaidOn, FEE_WAIT_DAYS) : null;
  const afterComingSoon = p.release.comingSoonOn ? addDays(p.release.comingSoonOn, COMING_SOON_DAYS) : null;
  const both = [afterFee, afterComingSoon].filter((d): d is string => !!d).sort();
  return { afterFee, afterComingSoon, earliest: afterFee && afterComingSoon ? both[1] : null };
}

/** Each step's status: build and pictures from the kept files (older than the current version: attention), the others
 * from what the owner ticked. The texts step ends with the store page sent for review, the release step with the build. */
export function stepsOf(f: { currentVersion: number; build: WindowsBuild; assets: SteamAssets; progress: SteamProgress }): SteamStep[] {
  const p = f.progress;
  const b = f.build;
  const buildDone = b.status !== "making" && !!b.id && !b.expired && b.versionN !== null;
  const build = buildDone ? (b.versionN! < f.currentVersion ? "attention" : "done") : b.id && b.expired ? "attention" : "todo";
  const a = f.assets;
  const setDone = a.status !== "making" && a.versionN !== null && a.shots.length >= 1 && a.capsules.length >= 1;
  const pictures = p.picturesUp ? (setDone && a.versionN! < f.currentVersion ? "attention" : "done") : "todo";
  const upload = p.uploaded && !!p.appId && !!p.depotId ? (build === "attention" ? "attention" : "done") : "todo";
  const status: Record<SteamStepId, SteamStep["status"]> = {
    build,
    account: p.account.ready ? "done" : "todo",
    upload,
    pictures,
    texts: p.textsDone && p.release.pageSent ? "done" : "todo",
    release: p.release.pageSent && p.release.buildSent ? "done" : "todo",
  };
  return STEP_IDS.map((id) => ({ id, status: status[id] }));
}

// ---- SteamPipe -------------------------------------------------------------------------------------------------------

/** SteamPipe's app build script for this game, as Valve's simple_app_build.vdf (partner.steamgames.com/doc/sdk/uploading,
 * read 2026-12-15): every file of the content folder into the root of the Windows depot. The owner's IDs, or a marked
 * gap until they type them. */
export function uploadScript(p: Pick<SteamProgress, "appId" | "depotId">, appName: string, versionN: number | null): { script: string; scriptName: string; command: string } {
  const app = p.appId ?? "YOUR_APP_ID";
  const depot = p.depotId ?? "YOUR_DEPOT_ID";
  const desc = `${oneLine(appName).replace(/["\\]/g, "").trim() || "Game"}${versionN ? ` v${versionN}` : ""} (Windows)`;
  const scriptName = `app_build_${p.appId ?? "YOUR_APP_ID"}.vdf`;
  const script = [
    `"AppBuild"`,
    `{`,
    `\t"AppID" "${app}"`,
    `\t"Desc" "${desc}"`,
    `\t"ContentRoot" "..\\content\\"`,
    `\t"BuildOutput" "..\\output\\"`,
    `\t"Depots"`,
    `\t{`,
    `\t\t"${depot}"`,
    `\t\t{`,
    `\t\t\t"FileMapping"`,
    `\t\t\t{`,
    `\t\t\t\t"LocalPath" "*"`,
    `\t\t\t\t"DepotPath" "."`,
    `\t\t\t\t"recursive" "1"`,
    `\t\t\t}`,
    `\t\t}`,
    `\t}`,
    `}`,
    ``,
  ].join("\r\n");
  return { script, scriptName, command: `steamcmd.exe +login <account_name> <password> +run_app_build ..\\scripts\\${scriptName} +quit` };
}

// ---- The store texts ---------------------------------------------------------------------------------------------------

export interface GameFacts {
  name: string;
  pitch: string | null;
  genre: Genre | null;
  notes: string | null;
}

/** How to play on a computer: the NOTES.md "Controls" lines that name keys or the mouse, as they are (bullets, cleaned),
 * at most 5; a line with code words in it is left out. */
export function keyControls(notes: string | null): string[] {
  if (!notes) return [];
  const lines = notes.replace(/\r\n?/g, "\n").split("\n");
  const at = lines.findIndex((l) => /^#{1,3}\s*controls\b/i.test(l.trim()));
  if (at < 0) return [];
  const out: string[] = [];
  for (const raw of lines.slice(at + 1, at + 40)) {
    const l = raw.trim();
    if (/^#{1,3}\s/.test(l)) break;
    if (!l) continue;
    const item = l.replace(/^[-*•]\s+/, "").replace(/\*\*|`/g, "").replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    if (!item || !KEYISH.test(item) || TECHNICAL.test(item) || letters(item) > 160) continue;
    out.push(ended(capital(item.replace(/^(keyboard|desktop|computer|pc)\s*[:/-]\s*/i, ""))));
    if (out.length >= 5) break;
  }
  return out;
}

/** The short description (the game's public line, else its genre's line) and "About this game": the line, the genre,
 * how to play with keys, and what is true of every TypePlay Windows build (offline, no ads, no purchases, no account,
 * F11 for full screen). */
export function draftTexts(g: GameFacts): { short: string; about: string } {
  const title = draftTitle(g.name);
  const short = draftShort({ appName: g.name, packageName: "", pitch: g.pitch, genre: g.genre, tags: [], notes: null, orientation: "landscape" });
  const lead = usableLine(g.pitch, 600) ?? `${title}: ${GENRE_HOOK[g.genre ?? "none"]}.`;
  const kind = g.genre ? article(GENRE_WORDS[g.genre]) : "a small game";
  const parts = [lead, `${title} is ${kind} for Windows.`];
  const keys = keyControls(g.notes);
  if (keys.length) parts.push(["How to play", ...keys.map((k) => `• ${k}`)].join("\n"));
  parts.push(
    [
      "Good to know",
      "• Plays offline: no internet connection needed.",
      "• No ads and no in-app purchases.",
      "• No sign-in and no account.",
      "• F11 or Alt+Enter switches full screen on and off.",
    ].join("\n"),
  );
  return { short, about: parts.join("\n\n") };
}

// ---- The AI disclosure -------------------------------------------------------------------------------------------------

/** What the asset list says about a game's files. */
export interface AssetFacts {
  /** build: the list knows what the code draws; files/none: only files, or nothing. */
  source: "build" | "files" | "none";
  assets: { kind: string; made: "code" | "file" | "library"; name: string; file?: string; credit?: string }[];
}

/** The facts the drafts say, from the game's runs (the models of the messages that made a version) and its asset list. */
export function aiFactsOf(input: { models: readonly (string | null)[]; assets: AssetFacts | null; pictures: number; network: readonly string[] | null }): SteamAiFacts & { network: string[] | null; listed: boolean } {
  const order = ["fast", "smart", "best"];
  const models = [...new Set(input.models.filter((m): m is string => !!m && m in MODEL_NAMES))].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((m) => MODEL_NAMES[m]);
  const list = input.assets?.assets ?? [];
  const listed = input.assets?.source === "build";
  const library = [...new Set(list.filter((a) => a.made === "library" && a.credit).map((a) => oneLine(a.credit!).trim()))].sort().slice(0, 12);
  const files = [...new Set(list.filter((a) => a.made === "file").map((a) => (a.file ?? a.name).split("/").pop()!))].sort().slice(0, 12);
  return {
    models,
    // TypePlay draws 2D art in code (CLAUDE.md "Assets"); the list says so for the builds it captured.
    codeArt: listed ? list.some((a) => a.made === "code" && a.kind === "picture") : false,
    codeSound: listed ? list.some((a) => a.made === "code" && a.kind === "sound") : false,
    library,
    files,
    pictures: Math.max(0, Math.floor(input.pictures)),
    network: input.network ? [...new Set(input.network)].sort() : null,
    listed,
  };
}

const and = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const modelsWords = (m: readonly string[]) => (m.length ? `Anthropic's ${and(m)} ${m.length > 1 ? "models" : "model"}` : "Anthropic's Claude AI models");

/** The parts both drafts share: what wrote what. Each line says only what TypePlay records of the game (validation r1
 * item 4): not who named it (an owner can rename a game), not that the models wrote all of it (the project starts from
 * TypePlay's template), not that every picture or sound is the code's when other files are in it, not whose pictures
 * the developer attached. */
function madeLines(name: string, f: ReturnType<typeof aiFactsOf>): string[] {
  const lines = [
    `${name} was made with TypePlay (typeplay.app), where an AI agent builds a game from the developer's descriptions in a chat. ${capital(modelsWords(f.models))} wrote the game's code there, as the developer asked for each change.`,
  ];
  // With other files in it (a picture or a sound among them, perhaps), only what the code makes is said to be the code's.
  const others = f.files.length > 0;
  if (f.codeArt && f.codeSound)
    lines.push(
      others
        ? "Its code draws pictures and animations and makes sound effects itself: those come from no image or audio generator."
        : "Its pictures and animations are drawn by that code, and its sound effects are made by it: no image, animation or sound in it comes from an image or audio generator.",
    );
  else if (f.codeArt) lines.push(others ? "Its code draws pictures and animations itself: those come from no image generator." : "Its pictures and animations are drawn by that code: no image or animation in it comes from an image generator.");
  else if (f.codeSound) lines.push(others ? "Its code makes sound effects itself: those come from no audio generator." : "Its sound effects are made by that code: no sound in it comes from an audio generator.");
  lines.push("Its on-screen text (menus, hints) was written by the same AI as part of the code, from the developer's requests.");
  if (f.library.length) lines.push(`3D models from free CC0 libraries made by people, not by AI: ${and(f.library)}.`);
  if (f.files.length) lines.push(`Other files in it whose source TypePlay doesn't record: ${and(f.files)}.${f.pictures ? " Some may be pictures the developer supplied." : ""}`);
  if (f.pictures) lines.push(`The developer attached ${f.pictures === 1 ? "1 picture" : `${f.pictures} pictures`} in the chat; if one of them is in the game or shaped it and was made with generative AI, that is AI content too.`);
  if (!f.listed) lines.push("TypePlay's list of this version's assets is incomplete, so check its pictures and sounds against these answers.");
  return lines;
}

/** For Steam's content survey, its AI section: Pre-Generated (made with AI during development) and Live-Generated (made
 * by AI while the game runs; partner.steamgames.com/doc/gettingstarted/contentsurvey, read 2026-12-15). */
export function steamAiText(name: string, f: ReturnType<typeof aiFactsOf>): string {
  const live = !f.network
    ? "Live-Generated: TypePlay couldn't read all of the game's files, so it can't say whether the game connects to the internet; check whether anything it fetches is made by AI while the game runs, and answer for it here."
    : f.network.length
      ? `Live-Generated: the game's code uses ${and(f.network)}, which can reach the internet; check whether anything it fetches is made by AI while the game runs, and answer for it here.`
      : "Live-Generated: none. The game runs no AI while it is played: its code makes no internet connection and calls no AI service.";
  return [
    "Pre-Generated: yes.",
    ...madeLines(name, f),
    "",
    live,
    "",
    "These answers are mine as the game's developer, and I am responsible for them.",
  ].join("\n");
}

/** For itch.io's "Generative AI disclosure" (yes or no, then Graphics, Sound, Text & Dialog, Code; itch.io/t/4309690,
 * read 2026-12-15). */
export function itchAiText(name: string, f: ReturnType<typeof aiFactsOf>): string {
  const kinds = [...(f.codeArt ? ["Graphics (drawn by the AI-written code)"] : []), ...(f.codeSound ? ["Sound (made by the AI-written code)"] : []), "Text & Dialog", "Code"];
  return [
    "Does the project contain the results of generative AI? Yes.",
    `Kinds: ${kinds.join(", ")}.`,
    "",
    ...madeLines(name, f),
    "",
    "These answers are mine as the game's developer, and I am responsible for them.",
  ].join("\n");
}

/** Both drafts and the store texts. */
export function draftsFor(g: GameFacts, f: ReturnType<typeof aiFactsOf>): SteamDraft {
  const name = draftTitle(g.name);
  const { short, about } = draftTexts(g);
  const { network, listed, ...facts } = f;
  void network;
  void listed;
  return { short, about, steamAi: steamAiText(name, f), itchAi: itchAiText(name, f), facts };
}

/** A failed build's output as the owner sees it behind "Details": colour codes and the job's own "@@" lines (the icon
 * report, the result line) taken out, the last `max` letters, "…" first when cut. */
export function logTailOf(text: string, max: number): string {
  const lines = text
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split(/\r?\n/)
    .filter((l) => !l.startsWith("@@"))
    .join("\n")
    .trimEnd();
  return lines.length > max ? `…${lines.slice(-(max - 1))}` : lines;
}

/** Network classes a game's scripts and scenes name (a Windows build has no permission list to read): Godot's own. A
 * scene names a node's class as type="HTTPRequest", which the word match finds too (network.ts reads .gd, .tscn, .tres). */
export const NETWORK_CLASSES = /\b(HTTPRequest|HTTPClient|WebSocketPeer|WebSocketMultiplayerPeer|StreamPeerTCP|TCPServer|PacketPeerUDP|UDPServer|ENetMultiplayerPeer|WebRTCPeerConnection|JavaScriptBridge)\b/g;
export function networkIn(source: string): string[] {
  return [...new Set([...source.matchAll(NETWORK_CLASSES)].map((m) => m[1]))];
}
