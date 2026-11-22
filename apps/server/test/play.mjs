// Unit test of the Google Play publish wizard's pure parts (no server, no database, no Godot):
//   npm run build -w @typeplay/server && npm run test:play -w @typeplay/server
// The drafts (within Play's limits and with no word Play refuses, for every genre and for long and odd names and lines),
// the touch controls taken from NOTES.md, every way the pre-upload check fails, the content-rating answers per genre and
// tags, the step statuses, every 400 of the PATCH validator and its merge, the saved progress read back, the privacy
// policy's facts, the store icon made with sharp from fixture pictures (exact 512×512, alpha, ≤ 1024 KB; a non-square,
// a tiny and a noisy source), the capture tool's result line, the captured pictures' exact sizes, and the runner's
// `store` job flags (storeArgs, read out of runner.mjs) against the API's own (storeArgsOf).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import {
  applyPatch, CATEGORY_OF, capturedProblem, checksOf, consoleStepsFor, descriptionWords, draftFull, draftShort, draftsFor, draftTitle,
  emptyProgress, FieldError, GENRES, letters, longDate, parseStoreLine, pickedShots, privacyText, ratingFor, readProgress, setsLeft,
  shotsInOrder, stepsOf, titleWords, touchControls, CONSOLE_STEPS,
} from "../dist/play/logic.js";
import { fakePicture, makeStoreIcon, pictureFacts, pictureTone, storeIconFor } from "../dist/play/pictures.js";
import { storeArgsOf } from "../dist/play/job.js";
import { CONTROLS } from "./play-controls.mjs";

const here = resolve(import.meta.dirname, "..");
let failures = 0;
let count = 0;
function ok(cond, what) {
  count++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
}
const section = (s) => console.log(s);
const NOW = new Date("2026-11-22T12:00:00Z");

// ---- drafts -------------------------------------------------------------------------------------------------------
section("drafts: every genre, long and odd names and lines");
const KEYBOARD = /\b(space|spacebar|enter|esc|escape|shift|ctrl|wasd|arrow keys|click|mouse|keyboard)\b/i;
const ROOFTOP_NOTES = CONTROLS["fix-show-runner"].notes;
const names = ["Rooftop Ninja", "A".repeat(30), "Sky 🚀 Stack ✨", "ROOFTOP NINJA", "Ñandú Rush: Café", "  spaced   out  ", "🚀🚀🚀", "x", "Quote \"Run\" 'it'"];
const pitches = [
  null,
  "Dodge falling crates on a rooftop and chase a longer run.",
  "Hop between rooftops, grab fish, dodge chimneys and drones, and keep a ninja cat running across a city that never ends at night.",
  "The best runner ever made, #1 on every chart.",
  "Run 🏃 and jump.",
  "",
];
const notesSet = [null, ROOFTOP_NOTES, "## Controls\nArrows / WASD move. Space jumps. Esc pauses.\n", "# Game\nno controls here\n"];
let draftsChecked = 0;
for (const genre of [...GENRES, null]) {
  for (const appName of names) {
    for (const pitch of pitches) {
      for (const notes of notesSet) {
        const g = { appName, packageName: "app.typeplay.x_abc", pitch, genre, tags: [], notes, orientation: genre === "racer" ? "landscape" : "portrait" };
        const d = draftsFor(g, { appName, packageName: g.packageName, developer: null, email: null, date: NOW });
        const bad = [];
        if (!d.title || letters(d.title) > 30 || /\p{Extended_Pictographic}/u.test(d.title)) bad.push("title");
        if (!d.short || letters(d.short) > 80) bad.push("short length");
        if (!d.full || letters(d.full) > 4000) bad.push("full length");
        if (descriptionWords(d.short).length || descriptionWords(d.full).length) bad.push(`words ${descriptionWords(d.short + " " + d.full)}`);
        if (KEYBOARD.test(d.full)) bad.push("keyboard words");
        if (!/Plays offline/.test(d.full) || !/No ads/.test(d.full) || !/No sign-in/.test(d.full) || !/Nothing about you is collected/.test(d.full)) bad.push("facts");
        if (d.category !== CATEGORY_OF[genre ?? "none"]) bad.push("category");
        if (bad.length) ok(false, `draft ${genre}/${JSON.stringify(appName)}/${JSON.stringify(pitch)}: ${bad.join(", ")}`);
        draftsChecked++;
      }
    }
  }
}
ok(draftsChecked === 9 * names.length * pitches.length * notesSet.length, `${draftsChecked} drafts: titles ≤ 30 without emoji, short ≤ 80, full ≤ 4,000, no refused words, no keyboard words, the true facts, the genre's category`);
ok(draftTitle("Sky 🚀 Stack ✨") === "Sky Stack" && draftTitle("🚀🚀🚀") === "My game" && draftTitle("  spaced   out  ") === "spaced out", "title: emoji out, single spaces, 'My game' when nothing is left");
const g0 = { appName: "Rooftop Ninja", packageName: "p.q", pitch: "Dodge falling crates on a rooftop and chase a longer run.", genre: "runner", tags: [], notes: ROOFTOP_NOTES, orientation: "portrait" };
ok(draftShort(g0) === "Dodge falling crates on a rooftop and chase a longer run.", "short: the public line when it fits in 80");
ok(draftShort({ ...g0, pitch: pitches[2] }) === "Run, jump and dodge as far as you can. Plays offline, no ads.", "short: the genre's line when the public line is over 80");
ok(draftShort({ ...g0, pitch: pitches[3] }).startsWith("Run, jump"), "short: a public line with a claim Play refuses is not used");
ok(draftShort({ ...g0, genre: null, pitch: null }) === "A quick game to pick up and play. Plays offline, no ads.", "short: no genre, its own line");
const full0 = draftFull(g0);
ok(full0.startsWith("Dodge falling crates") && full0.includes("Rooftop Ninja is a runner game you play right on your phone.") && full0.includes("How to play\n• Tap to jump. Tap again in mid-air to double jump.\n"), "full: the line, the genre, how to play by touch");
ok(draftFull({ ...g0, genre: "arcade" }).includes("is an arcade game") && draftFull({ ...g0, genre: "adventure" }).includes("is an adventure game"), "full: 'an' before a vowel");
ok(draftFull({ ...g0, orientation: "landscape" }).includes("held sideways") && full0.includes("held upright"), "full: the orientation");
ok(!draftFull({ ...g0, notes: notesSet[2] }).includes("How to play"), "full: a keyboard-only Controls section gives no How to play");

section("touch controls from NOTES.md");
const tc = (s) => touchControls(`# Notes\n\n## Controls\n${s}\n\n## Scripts\n- main.gd\n`);
ok(JSON.stringify(touchControls(ROOFTOP_NOTES)) === JSON.stringify(["Tap to jump. Tap again in mid-air to double jump.", "Tap starts from the title and restarts after game over."]), "Rooftop Ninja: the tap lines as sentences, the keys gone, 'release early = lower jump' (no verb) dropped");
ok(JSON.stringify(tc("Space / Up / W / Enter, left click or screen tap = jump (hold = higher, release early = short hop).")) === JSON.stringify(["Tap the screen to jump."]), "an input list: only the touch input, as a sentence, the brackets gone");
ok(JSON.stringify(tc("- Tap / left click / Space / Up / W / Enter: start, jump, restart.")) === JSON.stringify(["Tap to start, jump, restart."]), "a bullet with a colon");
ok(JSON.stringify(tc("Jump: tap / Up / W.")) === JSON.stringify(["Tap to jump."]), "an action that is a list of inputs");
ok(JSON.stringify(tc("- Title: tap or Space to open the map.")) === JSON.stringify(["Tap to open the map."]), "a key inside running text; the screen's label dropped");
ok(JSON.stringify(tc("- Keyboard: arrows/WASD move a cursor, Space picks.\n- Touch: drag a friend one cell.")) === JSON.stringify(["Drag a friend one cell."]), "a keyboard line dropped; the 'Touch:' label too");
ok(JSON.stringify(tc("Start or restart: a tap.")) === JSON.stringify(["Tap to start or restart."]) && JSON.stringify(tc("Space / touch = jump")) === JSON.stringify(["Tap to jump."]), "a verb and a tap: 'Tap to …'");
ok(tc("Tap a tower: range circle + info panel (Upgrade / Sell 70%).").length === 0 && tc("Title: tap.").length === 0 && tc("Arrows/WASD, swipe (>=30 px), or tap.").length === 0, "a tap and a noun, a bare tap, only inputs: dropped (no sentence to make)");
ok(JSON.stringify(tc('Tap a tower to pick it. Space or "Next wave" = send next wave early.')) === JSON.stringify(["Tap a tower to pick it. Tap Next wave to send next wave early."]), "a button in quotes: 'Tap <button> to …', no quotes");
ok(JSON.stringify(tc("Touch: tap on the screen; the player steps toward the tapped side; Undo/Restart buttons bottom corners.")) === JSON.stringify(["The player steps toward the tapped side."]), "a tap with no purpose and a list of button names (no verb) dropped");

section("touch controls: real NOTES.md Controls sections, every genre's way of writing them (test/play-controls.mjs)");
const REAL = {
  "fix-show-runner": ["Tap to jump. Tap again in mid-air to double jump.", "Tap starts from the title and restarts after game over."],
  "ab-high-haiku": ["Tap the screen to jump."],
  "show-racer-polished": ["Hold the left or right half of the screen to steer. The car accelerates by itself. Tap the round Nitro button when its ring is full.", "Tap starts or restarts."],
  "car3d-assets-haiku": ["Tap the screen to start, and tap after a round ends to carry on or try again."],
  "fix-show-td": ["Tap grass then a card to build, or tap a card then grass tiles.", "Tap Next wave to send next wave."],
  "edit-show-match3": ["Swipe a flower or tap it then tap a neighbour.", "Tap the hammer button, then tap a flower."],
  "steps3-match3-haiku-medium": ["Drag a fruit one cell to swap it, or tap a fruit then a neighbour.", "Tap starts or restarts."],
  "cap-build-2d": ["Tap starts and restarts."],
};
for (const [game, { genre, notes }] of Object.entries(CONTROLS)) {
  const got = touchControls(notes);
  ok(JSON.stringify(got) === JSON.stringify(REAL[game]), `${game} (${genre}): ${JSON.stringify(got)}`);
  // Player sentences: a capital first, a full stop last, no "Phone:" label, no "=", "+", "/" or ALL-CAPS button name.
  const notation = got.filter((l) => !/^\p{Lu}/u.test(l) || !/[.!?]["”]?$/u.test(l) || /^[\p{L} ]+:/u.test(l) || /[=+/:]/.test(l) || /\b\p{Lu}{3,}\b/u.test(l));
  ok(notation.length === 0, `${game}: sentences, no NOTES.md notation (${notation.join(" | ")})`);
}
ok(Object.values(CONTROLS).map((c) => c.genre).filter((g, i, all) => all.indexOf(g) === i).length >= 5, "the real sections cover 5 or more genres");
ok(tc("Floating joystick: touch below the top 14 %, drag = direction/speed.").length === 0, "developer notes (a percentage) dropped");
ok(tc("No on-screen buttons, so no touch_controls node.").length === 0, "code words dropped");
ok(tc("Arrows/WASD move+push; Z/U undo; R restart level.").length === 0, "single key letters: nothing to keep");
ok(touchControls("no heading") .length === 0 && touchControls(null).length === 0, "no section, no lines");
ok(tc(Array.from({ length: 9 }, (_, i) => `- Tap the button ${i + 1} to go.`).join("\n")).length === 5, "at most 5 lines");
ok(tc("- Tap the best button now: play now!").length === 0, "a line with a call to action dropped");

section("words Play refuses");
ok(titleWords("Best Runner").refused.includes("Best") && titleWords("#1 Racer").refused.includes("#1") && titleWords("Tetris Drop").refused.length === 0 && titleWords("Tetris Drop").brands.join() === "Tetris", "title: Best and #1 refused; another brand only a possible one");
ok(JSON.stringify(titleWords("best BEST Runner").refused) === JSON.stringify(["best"]) && JSON.stringify(descriptionWords("Like Mario and mario, the best game ever")) === JSON.stringify(["the best", "Mario"]), "the words as written, each once");
ok(titleWords("Popular Pop").refused.includes("Popular") && titleWords("Runner Sale").refused.length && titleWords("Play now Run").refused.length, "title: popular, a promotion, a call to action refused");
ok(titleWords("New York Run").refused.length === 0 && titleWords("New York Run").doubtful.includes("New") && titleWords("Rooftop Ninja").refused.length === 0 && titleWords("Rooftop Ninja").doubtful.length === 0, "title: 'New' only a doubt; 'Rooftop' is not 'top'");
ok(descriptionWords("Beat your best time on every new level.").length === 0, "descriptions: 'best' and 'new' as plain words pass");
ok(descriptionWords("The best game ever").length && descriptionWords("#1 in arcade").length && descriptionWords("Download now!").length && descriptionWords("Like Minecraft").length, "descriptions: claims, calls to action and brands named");

// ---- the check ----------------------------------------------------------------------------------------------------
section("the pre-upload check: every way it fails");
const pic = (name, kind, width, height, extra = {}) => ({ name, kind, width, height, bytes: 300_000, format: kind === "feature" ? "jpeg" : "png", alpha: kind === "icon", ...extra });
const goodInspect = { package: "app.typeplay.rooftop_abc", versionCode: 4, versionName: "2.4", minSdk: 24, targetSdk: 36, debuggable: false, abis: ["arm64-v8a"], permissions: [], certSha256: "ab".repeat(32), pageAlign16k: true, signed: true };
const base = () => {
  const progress = emptyProgress();
  progress.account = { kind: "personal", madeAfterRule: true, ready: true };
  progress.listing.email = "luka@example.com";
  progress.listing.developer = "Luka";
  progress.listing.privacyUrl = "https://sites.google.com/view/rooftop-privacy";
  progress.ratingConfirmed = true;
  progress.consoleDone = [...CONSOLE_STEPS];
  const draft = draftsFor(g0, { appName: "Rooftop Ninja", packageName: "app.typeplay.rooftop_abc", developer: "Luka", email: "luka@example.com", date: NOW });
  return {
    app: { packageName: "app.typeplay.rooftop_abc", appName: "Rooftop Ninja", versionCode: 4, packageLocked: true, hasIcon: true, createdAt: NOW.toISOString() },
    key: { certSha256: "ab".repeat(32), createdAt: NOW.toISOString(), downloadedAt: NOW.toISOString(), downloads: 1 },
    currentVersion: 2,
    aab: { id: "p-a4", versionN: 2, format: "aab", versionCode: 4, versionName: "2.4", status: "done", bytes: 27_000_000, icon: "poster", checks: [], godotVersion: "4.7.2", queuedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 20 * 86_400_000).toISOString() },
    inspect: { ...goodInspect },
    olderAab: null,
    progress,
    draft,
    assets: {
      status: "done", versionN: 2, orientation: "portrait", madeAt: NOW.toISOString(), leftToday: 5,
      icon: pic("icon.png", "icon", 512, 512), feature: pic("feature.jpg", "feature", 1024, 500),
      shots: [1, 2, 3].map((n) => pic(`shot-${n}.png`, "shot", 1080, 1920)),
    },
    featureTone: { luma: 120, chroma: 80 },
    privacyLive: false,
    now: NOW,
  };
};
const run = (mutate) => {
  const f = base();
  mutate?.(f);
  return { f, checks: checksOf(f) };
};
const item = (checks, id) => checks.find((c) => c.id === id);
{
  const { checks } = run();
  ok(checks.length === 20 && checks.every((c) => c.status === "ok"), `a ready game: all 20 items ok (${checks.filter((c) => c.status !== "ok").map((c) => `${c.id}:${c.status}:${c.text}`).join("; ")})`);
  ok(new Set(checks.map((c) => c.id)).size === 20 && checks.filter((c) => c.group === "file").length === 9 && checks.filter((c) => c.group === "declarations").length === 1, "20 ids: 9 file, 10 listing, 1 declaration");
}
const fails = [
  ["package", "file", (f) => (f.app.packageName = "com.example.game"), "fail"],
  ["package", "file", (f) => (f.inspect.package = "app.typeplay.other"), "fail"],
  ["versionCode", "file", (f) => (f.progress.uploadedVersionCode = 4), "fail"],
  ["targetSdk", "file", (f) => (f.inspect.targetSdk = 35), "fail"],
  ["permissions", "file", (f) => (f.inspect.permissions = ["android.permission.INTERNET"]), "fail"],
  ["size", "file", (f) => (f.aab.bytes = 600_000_000), "fail"],
  ["size", "file", (f) => (f.aab.bytes = 250_000_000), "warn"],
  ["arm64", "file", (f) => (f.inspect.abis = ["armeabi-v7a"]), "fail"],
  ["pages16k", "file", (f) => (f.inspect.pageAlign16k = false), "fail"],
  ["debuggable", "file", (f) => (f.inspect.debuggable = true), "fail"],
  ["signed", "file", (f) => (f.inspect.certSha256 = "cd".repeat(32)), "fail"],
  ["signed", "file", (f) => (f.inspect.signed = false), "fail"],
  ["icon", "listing", (f) => (f.assets.icon = pic("icon.png", "icon", 500, 500)), "fail"],
  ["icon", "listing", (f) => (f.assets.icon = pic("icon.png", "icon", 512, 512, { alpha: false })), "fail"],
  ["icon", "listing", (f) => (f.assets.icon = pic("icon.png", "icon", 512, 512, { bytes: 1024 * 1024 + 1 })), "fail"],
  ["icon", "listing", (f) => (f.assets.icon = null), "todo"],
  ["icon", "listing", (f) => (f.app.hasIcon = false), "warn"],
  ["feature", "listing", (f) => (f.assets.feature = pic("feature.jpg", "feature", 1000, 500)), "fail"],
  ["feature", "listing", (f) => (f.assets.feature = pic("feature.png", "feature", 1024, 500, { format: "png", alpha: true })), "fail"],
  ["feature", "listing", (f) => (f.featureTone = { luma: 250, chroma: 3 }), "warn"],
  ["feature", "listing", (f) => (f.featureTone = { luma: 20, chroma: 30 }), "warn"],
  ["feature", "listing", (f) => (f.assets.feature = null), "todo"],
  ["feature", "listing", (f) => (f.currentVersion = 3), "warn"],
  ["shots", "listing", (f) => (f.assets.shots = [pic("shot-1.png", "shot", 1080, 1920)]), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 1080, 1920, { alpha: true })), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 1000, 2400)), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 300, 600)), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 1080, 4000)), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 1080, 1920, { bytes: 9 << 20 })), "fail"],
  ["shots", "listing", (f) => (f.assets.shots[1] = pic("shot-2.png", "shot", 1080, 1920, { format: "webp" })), "fail"],
  ["shots", "listing", (f) => (f.assets.shots = Array.from({ length: 9 }, (_, n) => pic(`shot-${n + 1}.png`, "shot", 1080, 1920))), "ok"],
  ["shots", "listing", (f) => (f.assets.shots = f.assets.shots.slice(0, 2)), "warn"],
  ["shots", "listing", (f) => (f.assets.shots = [1, 2, 3].map((n) => pic(`shot-${n}.png`, "shot", 432, 936))), "warn"],
  ["shots", "listing", (f) => (f.assets.shots = []), "todo"],
  ["title", "listing", (f) => (f.progress.listing.title = "   "), "fail"],
  ["title", "listing", (f) => (f.progress.listing.title = "R".repeat(31)), "fail"],
  ["title", "listing", (f) => (f.progress.listing.title = "Run 🚀 Run"), "fail"],
  ["title", "listing", (f) => (f.progress.listing.title = "Run :)"), "fail"],
  ["title", "listing", (f) => (f.progress.listing.title = "Run!! Ninja"), "fail"],
  ["title", "listing", (f) => (f.progress.listing.title = "ROOFTOP NINJA"), "warn"],
  ["short", "listing", (f) => (f.progress.listing.short = ""), "fail"],
  ["short", "listing", (f) => (f.progress.listing.short = "s".repeat(81)), "fail"],
  ["full", "listing", (f) => (f.progress.listing.full = " "), "fail"],
  ["full", "listing", (f) => (f.progress.listing.full = "f".repeat(4001)), "fail"],
  ["words", "listing", (f) => (f.progress.listing.title = "Best Ninja"), "fail"],
  ["words", "listing", (f) => (f.progress.listing.title = "Mario Rooftop"), "warn"],
  ["words", "listing", (f) => (f.progress.listing.title = "Best Mario Run"), "fail"],
  ["words", "listing", (f) => (f.progress.listing.full = "Like Minecraft, the best game ever."), "warn"],
  ["words", "listing", (f) => (f.progress.listing.title = "New Rooftop Ninja"), "warn"],
  ["words", "listing", (f) => (f.progress.listing.full = "The #1 runner. Download now."), "warn"],
  ["words", "listing", (f) => (f.progress.listing.title = "Ninja Ninja Run"), "warn"],
  ["words", "listing", (f) => (f.progress.listing.full = Array.from({ length: 12 }, () => "rooftop").join(" ")), "warn"],
  ["category", "listing", (f) => (f.progress.listing.category = "Racing games"), "fail"],
  ["email", "listing", (f) => (f.progress.listing.email = null), "fail"],
  ["privacy", "listing", (f) => (f.progress.listing.privacyUrl = null), "fail"],
  ["privacy", "listing", (f) => ((f.progress.listing.privacyUrl = null), (f.privacyLive = true), (f.progress.listing.hostedPrivacy = true)), "ok"],
  ["rating", "declarations", (f) => (f.progress.ratingConfirmed = false), "todo"],
];
for (const [id, group, mutate, want] of fails) {
  const { checks } = run(mutate);
  const c = item(checks, id);
  ok(c?.status === want && c.group === group && typeof c.text === "string" && c.text.length > 5 && (want === "ok" || !!c.step), `${id}: ${want} (${c?.status}: ${c?.text})`);
}
{
  // m4 (tester r1): one line for the file group while there is no usable AAB, never the same sentence eight times.
  const { checks } = run((f) => (f.aab = null));
  const file = checks.filter((c) => c.group === "file");
  ok(file.map((c) => c.id).join() === "package,aab" && item(checks, "aab").status === "todo" && item(checks, "aab").step === "aab" && /Build the Play package/.test(item(checks, "aab").text), `no AAB: the package line and one todo line for the file (${file.map((c) => c.id).join()})`);
  ok(checks.length === 13 && new Set(checks.map((c) => c.text)).size === checks.length, "no AAB: 13 lines, no sentence twice");
  const older = run((f) => ((f.aab = null), (f.olderAab = { ...base().aab, versionN: 1 })));
  ok(/version 1/.test(item(older.checks, "aab").text) && older.checks.filter((c) => c.group === "file").length === 2, "an older AAB only: one line, says which version it is of");
  const expired = run((f) => ((f.aab.status = "expired"), (f.inspect = null)));
  ok(item(expired.checks, "aab").status === "todo" && /gone/.test(item(expired.checks, "aab").text) && !item(expired.checks, "signed"), "an expired AAB: one todo line, the file is gone");
  const past = run((f) => (f.aab.expiresAt = new Date(NOW.getTime() - 1000).toISOString()));
  ok(item(past.checks, "aab").status === "todo" && /gone/.test(item(past.checks, "aab").text) && !item(past.checks, "debuggable"), "an AAB past its 30 days (not swept yet): gone, todo");
  const building = run((f) => ((f.aab.status = "running"), (f.inspect = null)));
  ok(/being built/.test(item(building.checks, "aab").text), "an AAB being built: one line that says so");
  // M2 (tester r1): the icon cut from the start screen is a warning, with the upload in the pictures step.
  const cut = item(run((f) => (f.app.hasIcon = false)).checks, "icon");
  ok(cut.status === "warn" && cut.step === "pictures" && /start screen/.test(cut.text) && /upload/.test(cut.text), `an icon cut from the start screen: worth a look (${cut.text})`);
  // m5 (tester r1): the status matches the words; one level of quotes.
  const words = (mutate) => item(run(mutate).checks, "words");
  const sure = words((f) => (f.progress.listing.title = "Best Ninja"));
  ok(sure.status === "fail" && /refuses/.test(sure.text) && sure.text.includes('"Best"'), `a sure claim in the title: fail, "refuses" (${sure.text})`);
  const brand = words((f) => (f.progress.listing.title = "Sonic Ninja"));
  ok(brand.status === "warn" && /\bmay\b/.test(brand.text) && brand.text.includes('"Sonic"'), `a possible brand: warn that says "may" (${brand.text})`);
  const desc = words((f) => (f.progress.listing.full = "The best game ever. Like Minecraft. Download now!"));
  ok(desc.status === "warn" && /\bmay\b/.test(desc.text) && (desc.text.match(/"/g) ?? []).length === 6 && desc.text.includes('"The best"') && desc.text.includes('"Minecraft"'),`claims in the description: warn that says "may", each in one level of quotes (${desc.text})`);
  const up = run((f) => (f.progress.uploadedVersionCode = 3));
  ok(item(up.checks, "versionCode").status === "ok" && /higher than 3/.test(item(up.checks, "versionCode").text), "a build number higher than the uploaded one: ok");
}

// ---- the steps ----------------------------------------------------------------------------------------------------
section("step statuses");
const steps = (mutate) => {
  const { f, checks } = run(mutate);
  return Object.fromEntries(stepsOf(f, checks).map((s) => [s.id, s.status]));
};
{
  const s = steps();
  ok(Object.keys(s).join() === "account,key,aab,pictures,text,check,console" && Object.values(s).every((x) => x === "done"), `a ready game: 7 of 7 done (${JSON.stringify(s)})`);
  ok(steps((f) => (f.progress.account.ready = false)).account === "todo", "account: todo until the owner says the account is ready");
  ok(steps((f) => (f.key.downloads = 0)).key === "todo" && steps((f) => (f.key = null)).key === "todo", "key: todo until the key is downloaded");
  ok(steps((f) => (f.aab = null)).aab === "todo", "aab: none, todo");
  ok(steps((f) => ((f.aab = null), (f.olderAab = { ...base().aab, versionN: 1 }))).aab === "attention", "aab: only an older version's, attention");
  ok(steps((f) => ((f.aab.status = "expired"), (f.inspect = null))).aab === "attention", "aab: expired, attention");
  ok(steps((f) => (f.aab.status = "running")).aab === "todo", "aab: being built, todo");
  ok(steps((f) => (f.progress.uploadedVersionCode = 9)).aab === "attention", "aab: a file check fails (build number not higher), attention");
  ok(steps((f) => (f.currentVersion = 3)).pictures === "attention" && steps((f) => ((f.assets.feature = null), (f.assets.shots = []))).pictures === "todo", "pictures: of an older version attention; none todo");
  ok(steps((f) => (f.progress.listing.title = "Best Ninja")).text === "attention" && steps((f) => (f.progress.listing.email = null)).text === "todo" && steps((f) => (f.progress.listing.privacyUrl = null)).text === "todo", "text: a refused title attention; no email or privacy yet todo");
  ok(steps((f) => (f.progress.listing.title = "New Rooftop Ninja")).text === "done" && steps((f) => (f.progress.listing.title = "Mario Rooftop")).text === "done", "text: a warning (a doubtful word, a possible brand) still done");
  ok(steps((f) => (f.app.hasIcon = false)).pictures === "done", "pictures: an icon cut from the start screen is a warning, still done");
  ok(steps((f) => (f.progress.ratingConfirmed = false)).check === "todo" && steps((f) => (f.inspect.targetSdk = 30)).check === "attention" && steps((f) => ((f.inspect.targetSdk = 30), (f.progress.ratingConfirmed = false))).check === "todo", "check: unconfirmed todo; a fail after confirming attention");
  ok(steps((f) => (f.assets.icon = null)).check === "todo", "check: a todo item keeps it todo");
  ok(steps((f) => (f.progress.consoleDone = CONSOLE_STEPS.filter((x) => x !== "testers"))).console === "todo", "console: testers missing for a new personal account, todo");
  ok(steps((f) => ((f.progress.account.kind = "organization"), (f.progress.consoleDone = CONSOLE_STEPS.filter((x) => x !== "testers")))).console === "done", "console: an organization needs no testers step");
  ok(steps((f) => ((f.progress.account.madeAfterRule = false), (f.progress.consoleDone = CONSOLE_STEPS.filter((x) => x !== "testers")))).console === "done", "console: a personal account from before 13 Nov 2023 needs none either");
  const unsure = emptyProgress();
  ok(consoleStepsFor(unsure).includes("testers") && consoleStepsFor(unsure).length === 14, "not sure: the testers step applies");
}

// ---- rating -------------------------------------------------------------------------------------------------------
section("content rating by genre and tags");
const ALWAYS_NO = ["sexuality", "language", "substances", "gambling", "interaction", "location", "purchases", "internet", "online"];
for (const genre of [...GENRES, null]) {
  const r = ratingFor(genre, []);
  const a = Object.fromEntries(r.answers.map((x) => [x.id, x]));
  const violent = ["shooter", "platformer", "towerdefence"].includes(genre);
  ok(ALWAYS_NO.every((id) => a[id]?.answer === "No") && r.answers.every((x) => x.question && x.answer && x.why), `${genre}: always No for ${ALWAYS_NO.length} questions, each with a why`);
  ok(violent ? /^Yes/.test(a.violence.answer) && /no blood/.test(a.violence.answer) && /PEGI 7/.test(r.likely) : a.violence.answer === "No" && /PEGI 3/.test(r.likely), `${genre}: violence ${a.violence.answer}; ${r.likely}`);
  ok(genre ? r.basis.startsWith("From the game's genre") : r.basis.startsWith("No genre"), `${genre}: basis "${r.basis}"`);
}
ok(/^Yes/.test(Object.fromEntries(ratingFor("puzzle", ["roguelike"]).answers.map((x) => [x.id, x])).violence.answer), "roguelike tag: violence Yes");
ok(/PEGI 12/.test(Object.fromEntries(ratingFor("shooter", ["firstperson"]).answers.map((x) => [x.id, x])).violence.why) && /12/.test(ratingFor("shooter", ["firstperson"]).likely), "first-person shooter: PEGI 12 named");
ok(/scary/.test(Object.fromEntries(ratingFor("adventure", []).answers.map((x) => [x.id, x])).fear.why), "adventure: fear's why says scary moments");
ok(/one phone/.test(Object.fromEntries(ratingFor("racer", ["2players"]).answers.map((x) => [x.id, x])).interaction.why), "2 players: they share one phone, nothing online");

// ---- the validator ----------------------------------------------------------------------------------------------
section("PATCH: the validator's every 400, and the merge");
const ctx = { shotNames: ["shot-1.png", "shot-2.png", "shot-3.png"], privacyPages: true, now: NOW };
const refused = (body, field, c = ctx) => {
  try {
    applyPatch(emptyProgress(), body, c);
    return false;
  } catch (e) {
    return e instanceof FieldError && e.field === field && e.message.startsWith(`${field}: `) && e.message.length > field.length + 6;
  }
};
const bad = [
  [[], "body"], ["x", "body"], [null, "body"], [{ nope: 1 }, "nope"], [{ updatedAt: "x" }, "updatedAt"],
  [{ account: "x" }, "account"], [{ account: { kind: "company" } }, "account.kind"], [{ account: { madeAfterRule: "yes" } }, "account.madeAfterRule"],
  [{ account: { ready: 1 } }, "account.ready"], [{ account: { extra: true } }, "account.extra"],
  [{ listing: [] }, "listing"], [{ listing: { title: "t".repeat(31) } }, "listing.title"], [{ listing: { title: 5 } }, "listing.title"],
  [{ listing: { short: "s".repeat(81) } }, "listing.short"], [{ listing: { full: "f".repeat(4001) } }, "listing.full"],
  [{ listing: { developer: "d".repeat(81) } }, "listing.developer"], [{ listing: { category: "Racing games" } }, "listing.category"],
  [{ listing: { email: "luka" } }, "listing.email"], [{ listing: { email: "luka@x" } }, "listing.email"], [{ listing: { email: `${"a".repeat(250)}@x.com` } }, "listing.email"],
  [{ listing: { email: 7 } }, "listing.email"], [{ listing: { privacyUrl: "http://example.com/p" } }, "listing.privacyUrl"],
  [{ listing: { privacyUrl: "not a url" } }, "listing.privacyUrl"], [{ listing: { privacyUrl: "https://example.com/policy.pdf" } }, "listing.privacyUrl"],
  [{ listing: { privacyUrl: "https://localhost/p" } }, "listing.privacyUrl"], [{ listing: { privacyUrl: "https://10.0.0.1/p" } }, "listing.privacyUrl"],
  [{ listing: { privacyUrl: "https://u:p@example.com/p" } }, "listing.privacyUrl"], [{ listing: { privacyUrl: `https://example.com/${"p".repeat(500)}` } }, "listing.privacyUrl"],
  [{ listing: { hostedPrivacy: "on" } }, "listing.hostedPrivacy"], [{ listing: { colour: "red" } }, "listing.colour"],
  [{ shots: "shot-1.png" }, "shots"], [{ shots: ["shot-1.png"] }, "shots"], [{ shots: Array.from({ length: 9 }, () => "shot-1.png") }, "shots"],
  [{ shots: ["shot-1.png", "shot-9.png"] }, "shots"], [{ shots: ["shot-1.png", "shot-1.png"] }, "shots"], [{ shots: [1, 2] }, "shots"],
  [{ ratingConfirmed: "yes" }, "ratingConfirmed"], [{ uploadedVersionCode: -1 }, "uploadedVersionCode"], [{ uploadedVersionCode: 1.5 }, "uploadedVersionCode"],
  [{ uploadedVersionCode: "3" }, "uploadedVersionCode"], [{ uploadedVersionCode: 2_100_000_001 }, "uploadedVersionCode"],
  [{ closedTest: 3 }, "closedTest"], [{ closedTest: { startedOn: "22/11/2026" } }, "closedTest.startedOn"], [{ closedTest: { startedOn: "2026-02-30" } }, "closedTest.startedOn"],
  [{ closedTest: { startedOn: "2026-12-31" } }, "closedTest.startedOn"], [{ closedTest: { startedOn: "2019-01-01" } }, "closedTest.startedOn"],
  [{ closedTest: { testers: -1 } }, "closedTest.testers"], [{ closedTest: { testers: "12" } }, "closedTest.testers"], [{ closedTest: { day: 1 } }, "closedTest.day"],
  [{ consoleDone: "create" }, "consoleDone"], [{ consoleDone: ["create", "launch"] }, "consoleDone"], [{ consoleDone: ["create", "create"] }, "consoleDone"],
];
for (const [body, field] of bad) ok(refused(body, field), `400 ${field}: ${JSON.stringify(body).slice(0, 70)}`);
ok(refused({ listing: { hostedPrivacy: true } }, "listing.hostedPrivacy", { ...ctx, privacyPages: false }), "400 listing.hostedPrivacy on a server without privacy pages");
ok(refused({ shots: ["shot-1.png", "shot-2.png"] }, "shots", { ...ctx, shotNames: [] }), "400 shots before any set");
{
  const one = applyPatch(emptyProgress(), { account: { kind: "personal" }, listing: { title: "Rooftop", email: "  Luka@Example.com " } }, ctx);
  const two = applyPatch(one.progress, { account: { ready: true }, listing: { short: "Run on roofs." } }, ctx);
  ok(two.progress.account.kind === "personal" && two.progress.account.ready === true && two.progress.listing.title === "Rooftop" && two.progress.listing.short === "Run on roofs.", "objects merge one level deep");
  ok(one.progress.listing.email === "Luka@Example.com" && one.privacyChanged && !two.privacyChanged, "the email trimmed; the privacy date moves only when developer or email change");
  const cleared = applyPatch(two.progress, { listing: { title: null, email: "" }, account: { kind: null } }, ctx);
  ok(cleared.progress.listing.title === null && cleared.progress.listing.email === null && cleared.progress.account.kind === null && cleared.progress.listing.short === "Run on roofs.", "null (and an empty email) clears; the rest stays");
  const order = applyPatch(emptyProgress(), { consoleDone: ["listing", "create", "privacy"], shots: ["shot-3.png", "shot-1.png"] }, ctx);
  ok(order.progress.consoleDone.join() === "create,privacy,listing" && order.progress.shots.join() === "shot-3.png,shot-1.png", "consoleDone kept in the Console's order; shots in the owner's");
  ok(applyPatch(emptyProgress(), {}, ctx).progress.updatedAt === NOW.toISOString(), "updatedAt set");
  const ml = applyPatch(emptyProgress(), { listing: { full: "Line one\r\nLine two\tend\u0007", title: "A\nB" } }, ctx);
  ok(ml.progress.listing.full === "Line one\nLine two end" && ml.progress.listing.title === "A B", "full keeps its lines (\\r\\n to \\n, controls out); one-line fields lose theirs");
  ok(applyPatch(emptyProgress(), { listing: { privacyUrl: " https://Sites.Google.com/view/x " } }, ctx).progress.listing.privacyUrl === "https://sites.google.com/view/x", "an https address normalised");
  ok(applyPatch(emptyProgress(), { listing: { title: "🚀".repeat(30) } }, ctx).progress.listing.title.length === 60, "letters counted as code points (30 emoji fit, the check refuses them)");
  const again = readProgress(JSON.parse(JSON.stringify(two.progress)));
  ok(JSON.stringify(again) === JSON.stringify(two.progress), "the saved JSON reads back the same");
  const junk = readProgress({ account: { kind: "x", ready: "yes" }, listing: { title: 7, email: "nope", privacyUrl: "http://x.y", category: "Nope" }, shots: ["a"], consoleDone: ["create", "zz"], closedTest: { startedOn: "x" } });
  ok(junk.account.kind === null && junk.account.ready === false && junk.listing.title === null && junk.listing.email === null && junk.listing.privacyUrl === null && junk.listing.category === null && junk.shots === null && junk.consoleDone.join() === "create" && junk.closedTest.startedOn === null, "junk JSON reads as the defaults (a bad row never breaks the wizard)");
  ok(JSON.stringify(readProgress(null)) === JSON.stringify(emptyProgress()), "no row: the defaults");
}

// ---- privacy ------------------------------------------------------------------------------------------------------
section("the privacy policy's facts");
{
  const t = privacyText({ appName: "Rooftop Ninja", packageName: "app.typeplay.rooftop_abc", developer: "Luka Lazara", email: "luka@example.com", date: NOW });
  const paras = t.split("\n\n");
  ok(paras[0] === "Privacy policy for Rooftop Ninja" && paras[1] === "Last updated: 22 November 2026" && paras.length === 9, "title, the day, 9 paragraphs");
  ok(t.includes("app.typeplay.rooftop_abc") && t.includes("made by Luka Lazara") && t.includes("write to Luka Lazara at luka@example.com"), "the app, the package, the developer and the email as typed");
  ok(/asks for no permissions/.test(t) && /no internet access/.test(t) && /no ads, no accounts or sign-in, no analytics and no tracking/.test(t) && /deleted when you uninstall/.test(t) && /no third-party services/.test(t), "only true facts: no permissions, no internet, no ads, accounts, analytics, tracking or third parties; local saves gone at uninstall");
  ok(!/\bwe collect\b|cookies|advertis(ing|ers) partners|sell your/i.test(t), "nothing that would be untrue for the build");
  const blank = privacyText({ appName: "X", packageName: "p.q", developer: null, email: "", date: NOW });
  ok(blank.includes("[your name]") && blank.includes("[your email]"), "not typed yet: [your name], [your email]");
  ok(longDate(new Date("2027-01-05T23:59:00Z")) === "5 January 2027", "the date in words (UTC)");
}

// ---- pictures -----------------------------------------------------------------------------------------------------
section("pictures: the store icon from fixture PNGs, the captured files' sizes");
const ihdr = (png) => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20), depth: png[24], type: png[25] });
const isStoreIcon = async (png) => {
  const m = await sharp(png).metadata();
  const h = ihdr(png);
  return m.format === "png" && m.width === 512 && m.height === 512 && m.channels === 4 && m.hasAlpha && h.depth === 8 && h.type === 6 && png.length <= 1024 * 1024;
};
{
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 40, g: 120, b: 200 } } }).png().toBuffer();
  const i1 = await makeStoreIcon(photo);
  ok(await isStoreIcon(i1), "an 800×600 RGB picture: 512×512, 32-bit PNG (colour type 6, 8 bits), ≤ 1024 KB");
  // Non-square: left quarter red, middle half green, right quarter blue: the centre square is all green.
  const bands = await sharp({ create: { width: 1024, height: 512, channels: 3, background: { r: 0, g: 200, b: 0 } } })
    .composite([
      { input: await sharp({ create: { width: 256, height: 512, channels: 3, background: { r: 220, g: 0, b: 0 } } }).png().toBuffer(), left: 0, top: 0 },
      { input: await sharp({ create: { width: 256, height: 512, channels: 3, background: { r: 0, g: 0, b: 220 } } }).png().toBuffer(), left: 768, top: 0 },
    ])
    .png()
    .toBuffer();
  const i2 = await makeStoreIcon(bands);
  const { data } = await sharp(i2).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => [...data.subarray((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)];
  ok(await isStoreIcon(i2) && [px(0, 0), px(511, 511), px(256, 256)].every(([r, g, b, a]) => g > 150 && r < 40 && b < 40 && a === 255), "a 1024×512 picture: the centre square (all green), as the launcher icon crops it");
  const tall = await sharp({ create: { width: 300, height: 900, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 250, g: 250, b: 0, alpha: 1 } } }).png().toBuffer(), left: 100, top: 400 }])
    .png()
    .toBuffer();
  const i3 = await makeStoreIcon(tall);
  const t3 = await sharp(i3).raw().toBuffer({ resolveWithObject: true });
  ok(await isStoreIcon(i3) && t3.data[3] === 255, "a tall picture with transparency: 512×512, laid on its edge colour (opaque, as the launcher icon), alpha channel kept");
  const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 250, g: 100, b: 0 } } }).png().toBuffer();
  ok(await isStoreIcon(await makeStoreIcon(tiny)), "an 8×8 picture: scaled up to exactly 512×512");
  const noise = await sharp(Buffer.from(Array.from({ length: 1024 * 1024 * 3 }, () => (Math.random() * 256) | 0)), { raw: { width: 1024, height: 1024, channels: 3 } }).png().toBuffer();
  const i5 = await makeStoreIcon(noise);
  ok(await isStoreIcon(i5), `pure noise: brought under 1024 KB and still 32-bit (${Math.round(i5.length / 1024)} KB)`);
  let threw = false;
  try {
    await makeStoreIcon(Buffer.from("not a picture"));
  } catch {
    threw = true;
  }
  ok(threw, "bytes that aren't a picture: refused");
  const c1 = await storeIconFor(photo);
  const c2 = await storeIconFor(Buffer.from(photo));
  ok(c1 === c2 && c1.equals(i1), "cached by the source's hash: the same picture is cut once");
  const facts = await pictureFacts(i1);
  ok(facts.format === "png" && facts.width === 512 && facts.alpha === true && facts.bytes === i1.length, "pictureFacts reads the bytes");
  const jpg = await sharp({ create: { width: 1024, height: 500, channels: 3, background: { r: 250, g: 80, b: 20 } } }).jpeg().toBuffer();
  const jf = await pictureFacts(jpg);
  ok(capturedProblem("feature", jf, "portrait") === null, "a 1024×500 JPEG feature graphic: taken");
  ok(/1000×500/.test(capturedProblem("feature", { ...jf, width: 1000 }, "portrait")) && capturedProblem("feature", { ...jf, format: "png", alpha: true }, "portrait"), "a feature graphic of another size or with alpha: refused");
  const shotFacts = { format: "png", width: 1080, height: 1920, alpha: false, bytes: 2e6 };
  ok(capturedProblem("shot", shotFacts, "portrait") === null && capturedProblem("shot", { ...shotFacts, width: 1920, height: 1080 }, "landscape") === null, "1080×1920 portrait and 1920×1080 landscape screenshots: taken");
  ok(capturedProblem("shot", shotFacts, "landscape") && capturedProblem("shot", { ...shotFacts, alpha: true }, "portrait") && capturedProblem("shot", { ...shotFacts, format: "jpeg" }, "portrait") && capturedProblem("shot", { ...shotFacts, bytes: 9 << 20 }, "portrait"), "the wrong orientation, alpha, JPEG or over 8 MB: refused");
  const fakeShot = await pictureFacts(await fakePicture(1080, 1920, "png", 1));
  const fakeFeature = await pictureFacts(await fakePicture(1024, 500, "jpeg", 7));
  ok(capturedProblem("shot", fakeShot, "portrait") === null && capturedProblem("feature", fakeFeature, "portrait") === null && !fakeShot.alpha, "the fake job's pictures (ANDROID_FAKE=1) pass the same rules: no alpha, the exact sizes");
  const tone = await pictureTone(jpg);
  const grey = await pictureTone(await sharp({ create: { width: 1024, height: 500, channels: 3, background: { r: 30, g: 30, b: 30 } } }).jpeg().toBuffer());
  ok(tone.chroma > 150 && grey.chroma < 5 && grey.luma < 40, `the tone: an orange graphic is colourful (${tone.chroma}), a dark grey one isn't (${grey.chroma}, ${grey.luma})`);
}

section("the capture tool's line, the picked shots, the day's limit");
{
  const line = '@@store {"ok":true,"orientation":"portrait","shots":[{"name":"shot-1.png","width":1080,"height":1920,"moment":"start"},{"name":"shot-2.png","width":1080,"height":1920,"moment":"play"}],"feature":{"name":"feature.jpg","width":1024,"height":500},"ms":41234}';
  const p = parseStoreLine(line);
  ok(p?.ok === true && p.shots.length === 2 && p.feature.name === "feature.jpg" && p.ms === 41234, "the ok line, as facts.md writes it");
  const f = parseStoreLine('@@store {"ok":false,"error":"The game showed only a blank screen."}');
  ok(f?.ok === false && f.error === "The game showed only a blank screen.", "the failure line");
  ok(parseStoreLine("hello") === null && parseStoreLine("@@store {bad") === null, "not a result line");
  ok(parseStoreLine(line.replace("shot-2.png", "../etc/passwd")) === null && parseStoreLine(line.replace("feature.jpg", "feature.exe")) === null, "a file name outside the pattern: refused");
  ok(parseStoreLine(line.replace(/,\{"name":"shot-2.png"[^}]*\}/, "")) === null, "fewer than 2 shots: refused");
  ok(parseStoreLine(line.replace("shot-2.png", "shot-1.png")) === null, "the same shot twice: refused");
  const shots = [1, 2, 3, 4].map((n) => ({ name: `shot-${n}.png` }));
  ok(pickedShots(shots, null).length === 4 && pickedShots(shots, ["shot-4.png", "shot-2.png"]).map((s) => s.name).join() === "shot-4.png,shot-2.png", "picked: the owner's order, else the set's");
  ok(pickedShots(shots, ["shot-9.png", "shot-1.png"]).length === 4, "a pick naming a shot no longer there: the set's own order");
  ok(shotsInOrder(shots, ["shot-3.png", "shot-1.png"]).map((s) => s.name).join() === "shot-3.png,shot-1.png,shot-2.png,shot-4.png", "the picked first, then the rest");
  // m11 (tester r1): the start screen (a title panel with "Tap or press Space") is not in the default pick while 2 or
  // more play shots are left; the owner can still pick it.
  const withStart = [1, 2, 3].map((n) => ({ name: `shot-${n}.png` })).concat({ name: "shot-4.png", start: true });
  ok(pickedShots(withStart, null).map((s) => s.name).join() === "shot-1.png,shot-2.png,shot-3.png", "default pick: the start screen left out");
  ok(shotsInOrder(withStart, null).map((s) => s.name).join() === "shot-1.png,shot-2.png,shot-3.png,shot-4.png", "the start screen listed after the picked ones");
  ok(pickedShots(withStart, ["shot-4.png", "shot-1.png"]).map((s) => s.name).join() === "shot-4.png,shot-1.png", "the start screen still pickable");
  const oneplay = [{ name: "shot-1.png", start: true }, { name: "shot-2.png" }];
  ok(pickedShots(oneplay, null).length === 2, "only 1 play shot: the start screen stays in (Play needs 2)");
  const nine = Array.from({ length: 9 }, (_, n) => ({ name: `shot-${n + 1}.png`, start: n === 0 }));
  ok(pickedShots(nine, null).length === 8 && !pickedShots(nine, null).some((s) => s.start), "9 shots with a start screen: 8 play ones");
  const day = (h) => new Date(NOW.getTime() - h * 3_600_000);
  ok(setsLeft([], NOW) === 6 && setsLeft([day(1), day(2), day(3)], NOW) === 3 && setsLeft([day(1), day(2), day(3), day(4), day(5), day(6)], NOW) === 0 && setsLeft([day(25), day(30)], NOW) === 6, "6 sets a day per game, a rolling 24 hours");
}

section("the runner's store job flags");
{
  const src = readFileSync(join(here, "runner/runner.mjs"), "utf8");
  const fn = src.slice(src.indexOf("function storeArgs(args)"), src.indexOf("/** The Android job's flags"));
  const genres = /const GENRES = (\[[^\]]+\]);/.exec(src)[1];
  const storeArgs = new Function(`class JobError extends Error {}; const GENRES = ${genres}; ${fn}; return storeArgs;`)();
  const commit = "a".repeat(40);
  const good = ["--commit", commit, "--orientation", "portrait", "--name", "Rooftop Ninja", "--build-id", "smabc123"];
  const r = storeArgs(good);
  ok(r.commit === commit && r.orientation === "portrait" && r.name === "Rooftop Ninja" && r.buildId === "smabc123" && r.genre === "", "the four flags taken");
  ok(storeArgs([...good, "--genre", "runner"]).genre === "runner", "--genre taken");
  const refusedArgs = (a) => {
    try {
      storeArgs(a);
      return false;
    } catch {
      return true;
    }
  };
  const swap = (k, v) => good.map((x, i) => (good[i - 1] === k ? v : x));
  ok(refusedArgs(swap("--commit", "HEAD")) && refusedArgs(swap("--commit", "a".repeat(39) + ";")), "a commit that isn't 40 hex: refused");
  ok(refusedArgs(swap("--orientation", "square")), "an unknown orientation: refused");
  ok(refusedArgs(swap("--name", "n".repeat(31))) && refusedArgs(swap("--name", "a\nb")) && refusedArgs(swap("--name", "--out")) && refusedArgs(swap("--name", " ")), "a name over 30, with a control character, like a flag or blank: refused");
  ok(refusedArgs(swap("--build-id", "../x")) && refusedArgs(swap("--build-id", "S1")), "a set id off the pattern: refused");
  ok(refusedArgs([...good, "--out", "/etc"]) && refusedArgs([...good, "--commit", commit]) && refusedArgs([...good, "--genre"]) && refusedArgs([...good, "--genre", "casino"]), "an unknown flag, a flag twice, a missing value, an unknown genre: refused");
  for (const name of ["Rooftop Ninja", "-Dash-", "🚀".repeat(40), "a\u0007b", "Ñandú: Café \"Run\""]) {
    const a = storeArgsOf({ commit, orientation: "landscape", name, setId: "s1", genre: "racer" });
    ok(!refusedArgs(a), `the API's flags for ${JSON.stringify(name)} pass the runner's check`);
  }
}

console.log(failures ? `${failures} of ${count} FAILED` : `play: all ${count} good`);
process.exit(failures ? 1 : 0);
