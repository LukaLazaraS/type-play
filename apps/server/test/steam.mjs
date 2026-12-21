// Unit tests of the Windows build and the Steam guide (no database, no network): the guide's PATCH validator and its saved
// progress, the step statuses and Valve's waits, SteamPipe's build script, the store texts from NOTES.md, the AI-disclosure
// drafts for every kind of game TypePlay records (models, code-drawn art and sound, CC0 models, other files, the owner's
// pictures, network code, an incomplete asset list), the prepare step's preset and project.godot, the desktop helper (no
// lambda), the zip the job packs (read back and inflated), the runner's `windows` flags against the API's, the store job's
// steam device, the capture line's capsules and the capsules' sizes against Valve's. Run after `npm run build -w @typeplay/server`:
//   npm run test:steam -w @typeplay/server
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { argsProblem, patchForWindows, prepare, windowsPreset, withWindowsPreset } from "../runner/windows-prepare.mjs";
import { EXE_NAME_RE, readme, zipOf } from "../runner/windows-pack.mjs";
import { lambdaProblems } from "../../../packages/agent/tools/exit-check.mjs";
import { capsuleLayout, STEAM_CAPSULES, STEAM_MAX_SHOTS, STEAM_MIN_SHOTS, STEAM_SHOT } from "../../../packages/agent/tools/store-shots.mjs";

const here = dirname(dirname(fileURLToPath(import.meta.url)));
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "tp-steam-"));
// The published icons are read from the bucket, as live; its answers are stubbed below ("the icon's source").
Object.assign(process.env, { GAMES_PUBLISH: "r2", CLOUDFLARE_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test" });
const L = await import("../dist/steam/logic.js");
const { windowsArgsOf } = await import("../dist/steam/job.js");
const { networkOfFolder } = await import("../dist/steam/network.js");
const { storeArgsOf } = await import("../dist/play/job.js");
const { parseStoreLine } = await import("../dist/play/logic.js");

let failures = 0;
let passed = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (cond) passed++;
  else failures++;
};
const fieldOf = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof L.FieldError ? e.field : `other: ${e.message}`;
  }
};
const NOW = new Date("2026-12-15T12:00:00Z");

// ---- the progress and its PATCH ------------------------------------------------------------------------------------
console.log("the PATCH");
const empty = L.emptyProgress();
ok(empty.account.ready === false && empty.appId === null && empty.texts.steamAi === null && empty.release.pageSent === false, "empty progress");
let p = L.applyPatch(empty, { account: { ready: true, feePaidOn: "2026-12-01" }, appId: "480", depotId: 481, uploaded: true }, NOW);
ok(p.account.ready && p.account.feePaidOn === "2026-12-01" && p.appId === "480" && p.depotId === "481" && p.uploaded, "fields merge; a numeric depot id is kept as digits");
ok(empty.appId === null, "the current progress is not changed in place");
p = L.applyPatch(p, { account: { feePaidOn: null } }, NOW);
ok(p.account.ready === true && p.account.feePaidOn === null, "objects merge one level deep; null clears");
p = L.applyPatch(p, { texts: { steamAi: "My own words.\nSecond line.", short: "   " } }, NOW);
ok(p.texts.steamAi === "My own words.\nSecond line." && p.texts.short === null, "text keeps its lines; blank is the draft again");
p = L.applyPatch(p, { texts: { about: "a\u0000b​c\r\nd" } }, NOW);
ok(p.texts.about === "a b c\nd", "control and format characters out, CRLF to LF");
const bad = [
  [{ nope: 1 }, "nope"],
  [{ account: { ready: "yes" } }, "account.ready"],
  [{ account: { other: true } }, "account.other"],
  [{ account: { feePaidOn: "2026-13-01" } }, "account.feePaidOn"],
  [{ account: { feePaidOn: "2027-01-01" } }, "account.feePaidOn"],
  [{ account: { feePaidOn: "01/12/2026" } }, "account.feePaidOn"],
  [{ appId: "abc" }, "appId"],
  [{ appId: "0123" }, "appId"],
  [{ appId: "12345678901" }, "appId"],
  [{ appId: "480", depotId: "480" }, "depotId"],
  [{ uploaded: 1 }, "uploaded"],
  [{ texts: { short: "x".repeat(601) } }, "texts.short"],
  [{ texts: { about: 5 } }, "texts.about"],
  [{ texts: { other: "x" } }, "texts.other"],
  [{ release: { comingSoonOn: "tomorrow" } }, "release.comingSoonOn"],
  [{ release: { sent: true } }, "release.sent"],
  [[], "body"],
  ["text", "body"],
  [{ texts: "x" }, "texts"],
];
for (const [body, field] of bad) ok(fieldOf(() => L.applyPatch(empty, body, NOW)) === field, `400 names ${field} for ${JSON.stringify(body).slice(0, 50)}`);
ok(fieldOf(() => L.applyPatch(empty, { texts: { about: "x".repeat(8000) } }, NOW)) === null, "8,000 letters is allowed");
ok(new L.FieldError("appId", "x").message === "appId: x", "the message starts with the field");
const back = L.readProgress(JSON.parse(JSON.stringify(L.applyPatch(empty, { appId: "480", release: { comingSoonOn: "2026-12-10", pageSent: true } }, NOW))));
ok(back.appId === "480" && back.release.comingSoonOn === "2026-12-10" && back.release.pageSent, "saved progress reads back");
const odd = L.readProgress({ appId: "x1", account: { ready: "true", feePaidOn: "soon" }, texts: { short: 5, about: "ok" }, uploaded: "yes" });
ok(odd.appId === null && odd.account.ready === false && odd.account.feePaidOn === null && odd.texts.short === null && odd.texts.about === "ok" && odd.uploaded === false, "odd saved values read as empty");
ok(JSON.stringify(L.readProgress(null)) === JSON.stringify(empty), "nothing saved: empty");

// ---- dates and steps ---------------------------------------------------------------------------------------------------
console.log("dates and steps");
let d = L.datesOf({ ...empty, account: { ready: true, feePaidOn: "2026-12-01" } });
ok(d.afterFee === "2026-12-22" && d.afterComingSoon === null && d.earliest === null, "the fee + 21 days; no earliest until both are known");
d = L.datesOf({ ...empty, account: { ready: true, feePaidOn: "2026-12-01" }, release: { comingSoonOn: "2026-12-20", pageSent: true, buildSent: false } });
ok(d.afterComingSoon === "2027-01-03" && d.earliest === "2027-01-03", "Coming Soon + 14 days, the later of the two (across a year end)");
d = L.datesOf({ ...empty, account: { ready: true, feePaidOn: "2026-12-10" }, release: { comingSoonOn: "2026-12-01", pageSent: false, buildSent: false } });
ok(d.earliest === "2026-12-31", "the fee's wait is the later one");
const build = (o = {}) => ({ status: "done", id: "p-w1", versionN: 3, expired: false, zipName: "a.zip", exeName: "a.exe", leftToday: 9, ...o });
const assets = (o = {}) => ({ status: "done", versionN: 3, shots: [{}], capsules: [{}], madeAt: null, leftToday: 6, ...o });
const st = (o) => Object.fromEntries(L.stepsOf({ currentVersion: 3, build: build(), assets: assets(), progress: empty, ...o }).map((s) => [s.id, s.status]));
ok(L.STEP_IDS.join() === "build,account,pictures,texts,upload,release", "six steps in Valve's order: the store page (pictures, texts, its review) before the upload");
ok(L.stepsOf({ currentVersion: 3, build: build(), assets: assets(), progress: empty }).map((s) => s.id).join() === L.STEP_IDS.join(), "the steps come in that order");
// A guide saved in the old order (build, account, upload, pictures, texts, release): progress is kept by field, so each
// tick lands on its own step by id, whatever its place now (validation r1 item 5).
{
  const old = L.readProgress({ account: { ready: true, feePaidOn: "2026-12-01" }, appId: "480", depotId: "481", uploaded: true, picturesUp: false, texts: { short: "Hi", about: null, steamAi: null, itchAi: null }, textsDone: true, release: { comingSoonOn: "2026-12-05", pageSent: true, buildSent: false } });
  const byId = Object.fromEntries(L.stepsOf({ currentVersion: 3, build: build(), assets: assets(), progress: old }).map((s) => [s.id, s.status]));
  ok(byId.build === "done" && byId.account === "done" && byId.pictures === "todo" && byId.texts === "done" && byId.upload === "done" && byId.release === "todo", `an old guide's ticks map by id (${JSON.stringify(byId)})`);
  const first = L.stepsOf({ currentVersion: 3, build: build(), assets: assets(), progress: old }).find((s) => s.status !== "done")?.id;
  ok(first === "pictures", "the page opens an old guide on its first step not done, by id");
}
ok(st({}).build === "done" && st({}).account === "todo" && st({}).pictures === "todo", "a build of the current version is done; untouched steps are todo");
ok(st({ build: build({ versionN: 2 }) }).build === "attention", "a build of an older version: attention");
ok(st({ build: build({ expired: true }) }).build === "attention", "a build past its 30 days: attention");
ok(st({ build: build({ status: "making", id: null, versionN: null }) }).build === "todo", "the first build being made: todo");
ok(st({ build: build({ status: "none", id: null, versionN: null }) }).build === "todo", "no build: todo");
ok(st({ progress: { ...empty, uploaded: true } }).upload === "todo", "uploaded without the IDs: todo");
ok(st({ progress: { ...empty, uploaded: true, appId: "480", depotId: "481" } }).upload === "done", "uploaded with both IDs: done");
ok(st({ progress: { ...empty, uploaded: true, appId: "480", depotId: "481" }, build: build({ versionN: 2 }) }).upload === "attention", "uploaded, then a newer version: attention");
ok(st({ progress: { ...empty, picturesUp: true } }).pictures === "done" && st({ progress: { ...empty, picturesUp: true }, assets: assets({ versionN: 2 }) }).pictures === "attention", "pictures up: done; of an older version: attention");
ok(st({ progress: { ...empty, release: { comingSoonOn: null, pageSent: true, buildSent: false } } }).release === "todo" && st({ progress: { ...empty, release: { comingSoonOn: null, pageSent: true, buildSent: true } } }).release === "done", "release: both reviews sent");
ok(st({ progress: { ...empty, account: { ready: true, feePaidOn: null }, textsDone: true } }).account === "done" && st({ progress: { ...empty, textsDone: true, release: { comingSoonOn: null, pageSent: true, buildSent: false } } }).texts === "done", "ticks make their steps done");
ok(st({ progress: { ...empty, textsDone: true } }).texts === "todo", "texts filled in but the store page not sent for review: the texts step isn't done (its review is the step's end)");
ok(L.leftToday([new Date(NOW - 3600e3), new Date(NOW - 90000e3)], NOW, 10) === 9 && L.leftToday(Array(12).fill(NOW), NOW, 10) === 0, "builds left today: the last 24 hours only, never below 0");

// ---- build names, versions, the upload script ----------------------------------------------------------------------
console.log("names and SteamPipe");
ok(L.fileVersion(3, 7) === "3.7.0.0" && L.fileVersion(70000, -2) === "65535.0.0.0", "file version: four numbers, each 0-65535");
ok(L.exeNameOf("rooftop-ninja") === "rooftop-ninja.exe" && EXE_NAME_RE.test(L.exeNameOf("rooftop-ninja")) && L.zipNameOf("rooftop-ninja", 4) === "rooftop-ninja-windows-v4.zip", "the .exe and zip names");
let u = L.uploadScript({ appId: null, depotId: null }, "Rooftop Ninja", 4);
ok(u.scriptName === "app_build_YOUR_APP_ID.vdf" && u.script.includes('"AppID" "YOUR_APP_ID"') && u.script.includes('"YOUR_DEPOT_ID"'), "without the IDs the gaps are marked");
u = L.uploadScript({ appId: "1000", depotId: "1001" }, 'Cat "Jump" \\ 2', 4);
ok(u.scriptName === "app_build_1000.vdf" && u.script.includes('"AppID" "1000"') && u.script.includes('\t\t"1001"') && u.script.includes('"Desc" "Cat Jump  2 v4 (Windows)"'), "the IDs filled in; quotes and backslashes out of the description");
ok(u.script.includes('"ContentRoot" "..\\content\\"') && u.script.includes('"LocalPath" "*"') && u.script.includes('"DepotPath" "."') && u.script.includes('"recursive" "1"') && u.script.includes("\r\n"), "Valve's simple_app_build.vdf shape, Windows line ends");
ok(u.command === "steamcmd.exe +login <account_name> <password> +run_app_build ..\\scripts\\app_build_1000.vdf +quit", "the steamcmd line, as Valve's");

// ---- the store texts -------------------------------------------------------------------------------------------------
console.log("the store texts");
const notes = "# Rooftop Ninja\n\n## Controls\n- Tap or press Space to jump.\n- Tap again in mid-air to double jump (Space again).\n- Phone: tap anywhere\n- `jump()` in player.gd handles Space\n- Esc pauses the game.\n\n## Notes\n- Space is used elsewhere\n";
const keys = L.keyControls(notes);
ok(keys.length === 2 && keys[0] === "Tap or press Space to jump." && keys[1] === "Esc pauses the game.", `key lines only (a key named only in brackets is not one), cleaned, up to the next heading (${JSON.stringify(keys)})`);
ok(L.keyControls(null).length === 0 && L.keyControls("no controls here").length === 0, "no Controls section: none");
const t = L.draftTexts({ name: "Rooftop Ninja", pitch: "Run across night rooftops and jump the chimneys.", genre: "runner", notes });
ok(t.short === "Run across night rooftops and jump the chimneys.", "short: the public line");
ok(t.about.startsWith("Run across night rooftops") && t.about.includes("Rooftop Ninja is a runner game for Windows.") && t.about.includes("How to play\n• Tap or press Space to jump.") && t.about.includes("F11 or Alt+Enter"), "about: the line, the genre, how to play, the facts");
const t2 = L.draftTexts({ name: "Box", pitch: null, genre: null, notes: null });
ok(t2.short.length > 0 && !t2.about.includes("How to play") && t2.about.includes("Box is a small game for Windows."), "no line, genre or notes: the genre-less drafts");

// ---- the AI disclosure -------------------------------------------------------------------------------------------------
console.log("the AI disclosure");
const list = (assetsList, source = "build") => ({ source, assets: assetsList });
const f1 = L.aiFactsOf({ models: ["smart", "fast", null, "fast"], assets: list([{ kind: "picture", made: "code", name: "Ninja" }, { kind: "sound", made: "code", name: "jump" }]), pictures: 0, network: [] });
ok(f1.models.join() === "Claude Haiku,Claude Sonnet" && f1.codeArt && f1.codeSound && !f1.library.length && !f1.files.length && f1.listed, "models in order, once each; code art and sound");
const s1 = L.steamAiText("Rooftop Ninja", f1);
ok(s1.startsWith("Pre-Generated: yes.") && s1.includes("Anthropic's Claude Haiku and Claude Sonnet models wrote the game's code there, as the developer asked") && s1.includes("drawn by that code, and its sound effects are made by it"), "Steam: pre-generated, the models, art and sound by the code");
ok(s1.includes("Live-Generated: none.") && s1.includes("calls no AI service") && s1.trim().endsWith("I am responsible for them."), "Steam: no live AI; the owner answers for it");
ok(!/Kenney|CC0|attached|incomplete/.test(s1), "Steam: nothing claimed the records don't show");
const i1 = L.itchAiText("Rooftop Ninja", f1);
ok(i1.startsWith("Does the project contain the results of generative AI? Yes.") && i1.includes("Kinds: Graphics (drawn by the AI-written code), Sound (made by the AI-written code), Text & Dialog, Code."), "itch.io: yes, with itch's four kinds");
const f2 = L.aiFactsOf({
  models: ["best"],
  assets: list([
    { kind: "model", made: "library", name: "Sedan", file: "assets/car-kit/sedan.glb", credit: "Car Kit by Kenney (www.kenney.nl), CC0 1.0" },
    { kind: "model", made: "library", name: "Truck", file: "assets/car-kit/truck.glb", credit: "Car Kit by Kenney (www.kenney.nl), CC0 1.0" },
    { kind: "model", made: "library", name: "Tree", credit: "Nature by Quaternius, CC0" },
    { kind: "picture", made: "file", name: "Background", file: "art/background.jpg" },
  ]),
  pictures: 2,
  network: ["HTTPRequest"],
});
ok(f2.models.join() === "Claude Opus" && !f2.codeArt && !f2.codeSound && f2.library.length === 2 && f2.files.join() === "background.jpg" && f2.pictures === 2, "one model, two CC0 credits once each, one other file, two pictures");
const s2 = L.steamAiText("Night Drive", f2);
ok(s2.includes("Anthropic's Claude Opus model wrote") && s2.includes("3D models from free CC0 libraries made by people, not by AI: Car Kit by Kenney (www.kenney.nl), CC0 1.0 and Nature by Quaternius, CC0."), "Steam: the CC0 models with their credits");
ok(s2.includes("Other files in it whose source TypePlay doesn't record: background.jpg. Some may be pictures the developer supplied.") && s2.includes("The developer attached 2 pictures in the chat; if one of them is in the game or shaped it and was made with generative AI"), "Steam: other files and the owner's pictures");
ok(s2.includes("Live-Generated: the game's code uses HTTPRequest") && !s2.includes("Live-Generated: none"), "Steam: network code is never called no live AI");
ok(!/drawn by that code/.test(s2), "Steam: no code-art line when the list shows none");
const i2 = L.itchAiText("Night Drive", f2);
ok(i2.includes("Kinds: Text & Dialog, Code.") && !i2.includes("Graphics"), "itch.io: no Graphics kind without code-drawn art");
const f3 = L.aiFactsOf({ models: [], assets: list([], "files"), pictures: 1, network: [] });
const s3 = L.steamAiText("Old Game", f3);
ok(s3.includes("Anthropic's Claude AI models wrote") && s3.includes("The developer attached 1 picture in the chat") && s3.includes("list of this version's assets is incomplete"), "no recorded model, one picture, an incomplete list: said so");
const f4 = L.aiFactsOf({ models: ["fast"], assets: null, pictures: 0, network: [] });
ok(!f4.listed && !f4.codeArt && L.steamAiText("X", f4).includes("incomplete"), "no list at all: incomplete");
// Only what TypePlay records (validation r1 item 4): an owner can rename a game, the project starts from TypePlay's
// template, other files may be pictures or sounds, and whose the attached pictures are isn't recorded.
for (const [label, text] of [["s1", s1], ["s2", s2], ["s3", s3], ["i1", i1], ["i2", i2]])
  ok(!/the name|all of the game's code|of their own/.test(text), `${label}: no claim of the name, of all the code, or of whose pictures`);
const f5 = L.aiFactsOf({ models: ["fast"], assets: list([{ kind: "picture", made: "code", name: "Ball" }, { kind: "sound", made: "code", name: "pop" }, { kind: "picture", made: "file", name: "Sky", file: "art/sky.png" }]), pictures: 0, network: [] });
const s5 = L.steamAiText("Mixed", f5);
ok(s5.includes("Its code draws pictures and animations and makes sound effects itself: those come from no image or audio generator.") && !/no image, animation or sound in it/.test(s5) && s5.includes("whose source TypePlay doesn't record: sky.png"), "code art beside another file: only the code's pictures and sounds are said to be no generator's");
const draft = L.draftsFor({ name: "Rooftop Ninja", pitch: null, genre: "runner", notes }, f2);
ok(draft.steamAi === L.steamAiText("Rooftop Ninja", f2) && draft.itchAi === L.itchAiText("Rooftop Ninja", f2) && !("network" in draft.facts) && !("listed" in draft.facts) && draft.facts.library.length === 2, "drafts: both texts, the facts without the internal fields");
ok(L.networkIn("var r := HTTPRequest.new()\nvar w = WebSocketPeer.new() # HTTPRequest again").join() === "HTTPRequest,WebSocketPeer" && L.networkIn("var http_request_count = 0").length === 0, "network classes found by name, once each");
// The game's folder: a scene can declare the node itself, with no script naming the class (validation r1 item 3).
{
  const g = mkdtempSync(join(tmpdir(), "tp-steam-net-"));
  const put = (rel, text) => {
    mkdirSync(dirname(join(g, rel)), { recursive: true });
    writeFileSync(join(g, rel), text);
  };
  put("project.godot", 'config/name="Net"\n');
  put("main.gd", "extends Node2D\nfunc _ready():\n\tprint(\"hi\")\n");
  put("export/web/old.gd", "var r = HTTPRequest.new()\n");
  put("test/net_test.gd", "var w = WebSocketPeer.new()\n");
  const quiet = networkOfFolder(g);
  ok(quiet.complete && quiet.classes.length === 0, "a game whose files name no network class: none, every file read (export/ and test/ aren't in the build)");
  put("scenes/main.tscn", '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="Fetch" type="HTTPRequest" parent="."]\ntimeout = 5.0\n');
  put("scenes/test/peer.tres", '[gd_resource type="GDScript" format=3]\n\n[resource]\nscript/source = "extends Node\\nvar p = StreamPeerTCP.new()\\n"\n');
  const net = networkOfFolder(g);
  ok(net.complete && net.classes.sort().join() === "HTTPRequest,StreamPeerTCP", `an HTTPRequest node in a .tscn and a script inside a .tres are found (${net.classes.join()})`);
  const fNet = L.aiFactsOf({ models: ["fast"], assets: list([{ kind: "picture", made: "code", name: "Ball" }]), pictures: 0, network: net.classes });
  const sNet = L.steamAiText("Net", fNet);
  ok(sNet.includes("Live-Generated: the game's code uses HTTPRequest and StreamPeerTCP, which can reach the internet") && !sNet.includes("makes no internet connection"), "the scene's HTTPRequest makes the draft say the game can reach the internet");
  put("scenes/big.tscn", `[gd_scene format=3]\n${"; padding\n".repeat(500_000)}`);
  rmSync(join(g, "scenes/main.tscn"));
  rmSync(join(g, "scenes/test"), { recursive: true });
  const big = networkOfFolder(g);
  ok(!big.complete && big.classes.length === 0, "a scene too big to read: the scan says it isn't complete");
  const sUnread = L.steamAiText("Net", L.aiFactsOf({ models: ["fast"], assets: null, pictures: 0, network: null }));
  ok(sUnread.includes("couldn't read all of the game's files") && !sUnread.includes("Live-Generated: none"), "files not all read: no 'none' claimed");
  rmSync(g, { recursive: true, force: true });
}

// ---- the prepare step ---------------------------------------------------------------------------------------------------
console.log("the prepare step");
const cfg = `[preset.0]\n\nname="Web"\nplatform="Web"\n\n[preset.0.options]\n\nhtml/x=1\n\n[preset.1]\n\nname="Windows Desktop"\nplatform="Windows Desktop"\n\n[preset.1.options]\n\napplication/icon="res://evil.ico"\ncodesign/enable=true\n\n[preset.2]\n\nname="Android"\nplatform="Android"\n\n[preset.2.options]\n\na=1\n`;
const out = withWindowsPreset(cfg, { appName: "Rooftop Ninja", version: "3.1.0.0", icon: true });
ok(/platform="Web"/.test(out) && /platform="Android"/.test(out) && !/evil\.ico|codesign\/enable=true/.test(out) && (out.match(/platform="Windows Desktop"/g) ?? []).length === 1, "the agent's Windows preset replaced by ours; the others kept");
ok(/\[preset\.2\]\n\nname="Windows Desktop"/.test(out) && /\[preset\.1\]\n\nname="Android"/.test(out), "renumbered");
ok(/binary_format\/embed_pck=true/.test(out) && /binary_format\/architecture="x86_64"/.test(out) && /debug\/export_console_wrapper=0/.test(out) && /codesign\/enable=false/.test(out) && /application\/modify_resources=true/.test(out), "ours: one .exe with the game inside, x86_64, no console, not signed, resources set by Godot");
ok(/application\/icon="res:\/\/export\/windows\/icon.png"/.test(out) && /application\/file_version="3.1.0.0"/.test(out) && /application\/product_name="Rooftop Ninja"/.test(out) && /exclude_filter="export\/\*,test\/\*,NOTES.md"/.test(out), "the icon, version, name; export/ and tests left out");
ok(/application\/icon=""/.test(windowsPreset(0, { appName: "X", version: "1.0.0.0", icon: false })), "no icon: Godot's own");
const pg = patchForWindows(`config_version=5\n\n[application]\n\nconfig/name="Game"\nrun/main_scene="res://main.tscn"\n\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/x/plugin.cfg")\n\n[display]\n\nwindow/size/viewport_width=720\n`, { appName: 'Cat "Jump"' });
ok(!/editor_plugins|addons\/x/.test(pg) && /config\/name="Cat \\"Jump\\""/.test(pg) && /viewport_width=720/.test(pg) && /boot_splash\/show_image=false/.test(pg), "project.godot: editor plugins out, the name escaped, the rest kept, no Godot logo");
ok(/\[autoload\]\n\nTypePlayDesktop="\*res:\/\/typeplay_desktop.gd"/.test(pg), "the desktop helper as an autoload");
ok(patchForWindows(pg, { appName: 'Cat "Jump"' }) === pg, "patching twice changes nothing");
const own = patchForWindows(`[application]\n\nboot_splash/image="res://splash.png"\n\n[autoload]\n\nGame="*res://game.gd"\nTypePlayDesktop="*res://planted.gd"\n`, { appName: "X" });
ok(/boot_splash\/image="res:\/\/splash.png"/.test(own) && !/show_image=false/.test(own) && /Game="\*res:\/\/game.gd"/.test(own) && !/planted/.test(own), "the game's own boot picture and autoloads stay; a planted helper is replaced");
const iconed = patchForWindows(`[application]\n\nconfig/name="Game"\nconfig/icon="res://icon.svg"\nconfig/icon.windows="res://a.png"\nconfig/windows_native_icon="res://b.ico"\nrun/main_scene="res://main.tscn"\n`, { appName: "X", icon: true });
ok((iconed.match(/^config\/(?:icon|windows_native_icon).*$/gm) ?? []).join() === 'config/icon="res://export/windows/icon.png"' && /run\/main_scene/.test(iconed) && (patchForWindows(iconed, { appName: "X", icon: true }).match(/^config\/icon=/gm) ?? []).length === 1, "the window's icon is the game's: ours is the only one named, once");
ok(/config\/icon="res:\/\/icon.svg"/.test(patchForWindows(`[application]\n\nconfig/icon="res://icon.svg"\n`, { appName: "X" })), "no icon of ours: the project's own stays");
ok(argsProblem({ game: "g", appName: "X", version: "1.2.0.0" }) === null, "good flags pass");
for (const [o, what] of [
  [{ game: "", appName: "X", version: "1.0.0.0" }, "no game"],
  [{ game: "g", appName: "", version: "1.0.0.0" }, "no name"],
  [{ game: "g", appName: "x".repeat(31), version: "1.0.0.0" }, "name over 30"],
  [{ game: "g", appName: 'a"b', version: "1.0.0.0" }, "a quote in the name"],
  [{ game: "g", appName: "X", version: "1.0.0" }, "three numbers"],
  [{ game: "g", appName: "X", version: "1.0.0.70000" }, "a number over 65535"],
]) ok(argsProblem(o) !== null, `refused: ${what}`);
const work = mkdtempSync(join(tmpdir(), "tp-winprep-"));
writeFileSync(join(work, "project.godot"), `[application]\n\nconfig/name="G"\n`);
writeFileSync(join(work, "icon.png"), Buffer.from("89504e470d0a1a0a", "hex"));
ok(prepare({ game: work, appName: "G", version: "1.1.0.0", icon: join(work, "icon.png") }) === "own" && readFileSync(join(work, "typeplay_desktop.gd"), "utf8").includes("KEY_F11") && readFileSync(join(work, "export", ".gdignore"), "utf8") === "", "prepare writes the helper, the icon and export/.gdignore");
ok(prepare({ game: work, appName: "G", version: "1.1.0.0", icon: "" }) === "none", "no icon: none");
ok(lambdaProblems(work).length === 0, "the desktop helper has no lambda the close check refuses");
rmSync(work, { recursive: true, force: true });
const helper = readFileSync(join(here, "runner", "windows-desktop.gd"), "utf8");
ok(!/func\s*\(/.test(helper) && /OS\.has_feature\("windows"\)/.test(helper) && /screen_get_usable_rect/.test(helper) && /KEY_ENTER/.test(helper), "the helper: no lambda, Windows only, fits the usable screen, Alt+Enter");

// ---- the zip --------------------------------------------------------------------------------------------------------------
console.log("the zip");
const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(70000, 7), Buffer.from("end")]);
const z = zipOf([{ name: "rooftop-ninja.exe", data: exe }, { name: "README.txt", data: Buffer.from(readme("Rooftop Ninja", "rooftop-ninja.exe")) }]);
const entries = [];
for (let off = z.readUInt32LE(z.length - 6), i = 0; i < z.readUInt16LE(z.length - 12); i++) {
  const nameLen = z.readUInt16LE(off + 28), local = z.readUInt32LE(off + 42), size = z.readUInt32LE(off + 20), raw = z.readUInt32LE(off + 24);
  const name = z.subarray(off + 46, off + 46 + nameLen).toString("utf8");
  const start = local + 30 + z.readUInt16LE(local + 26);
  entries.push({ name, data: inflateRawSync(z.subarray(start, start + size)), raw, method: z.readUInt16LE(off + 10) });
  off += 46 + nameLen;
}
ok(z.readUInt32LE(0) === 0x04034b50 && entries.length === 2 && entries[0].name === "rooftop-ninja.exe" && entries[0].data.equals(exe) && entries[0].method === 8, "the zip reads back: the .exe deflated and the same bytes");
const rd = entries[1].data.toString("utf8");
ok(rd.includes("Windows protected your PC") && rd.includes('"More info", then "Run anyway"') && rd.includes("F11 or Alt+Enter") && rd.includes("\r\n"), "README: SmartScreen's words and what to click, the keys, Windows line ends");
ok(!EXE_NAME_RE.test("../x.exe") && !EXE_NAME_RE.test("x.bat") && !EXE_NAME_RE.test("-x.exe"), "exe names: no paths, no other types, no flag-like names");

// ---- the runner's flags -------------------------------------------------------------------------------------------------
console.log("the runner's flags");
const src = readFileSync(join(here, "runner/runner.mjs"), "utf8");
const fn = src.slice(src.indexOf("function windowsArgs(args)"), src.indexOf("/** The Android job's flags"));
const windowsArgs = new Function(`class JobError extends Error {}; ${fn}; return windowsArgs;`)();
const job = { commit: "a".repeat(40), appName: "Rooftop Ninja", version: "3.1.0.0", buildId: "k3x9p2m7qd-w1", exeName: "rooftop-ninja.exe" };
const r = windowsArgs(windowsArgsOf(job));
ok(r.commit === job.commit && r.appName === job.appName && r.version === job.version && r.buildId === job.buildId && r.exeName === job.exeName, "the API's flags pass the runner's check unchanged");
for (const [change, what] of [
  [{ commit: "HEAD" }, "a commit that isn't a sha"],
  [{ appName: "-rf" }, "a name like a flag"],
  [{ appName: "a`b\u0000" }, "a control character"],
  [{ appName: 'x"y' }, "a quote (it goes into the preset)"],
  [{ version: "1.0" }, "a short version"],
  [{ buildId: "../x-w1" }, "a build id with a path"],
  [{ buildId: "abc" }, "a build id without -w<n>"],
  [{ exeName: "x.sh" }, "an exe name of another type"],
]) {
  let refused = false;
  try {
    windowsArgs(windowsArgsOf({ ...job, ...change }));
  } catch {
    refused = true;
  }
  ok(refused, `the runner refuses ${what}`);
}
let extra = false;
try {
  windowsArgs([...windowsArgsOf(job), "--icon", "/etc/passwd"]);
} catch {
  extra = true;
}
ok(extra, "the runner refuses an extra flag");
ok(/windows: 10 \* 60_000/.test(src) && /job\.kind === 'windows'( \|\| job\.kind === 'ios')?\) await acquireAndroid\(\)/.test(src) && /'Windows Desktop', out\), pack, deliver\]/.test(src), "the runner: a 10-minute limit, the Android jobs' turn, export → pack → deliver");
const sfn = src.slice(src.indexOf("function storeArgs(args)"), src.indexOf("/** The Windows job's flags"));
const storeArgs = new Function(`class JobError extends Error {}; const GENRES = ["runner"]; ${sfn}; return storeArgs;`)();
const sa = storeArgsOf({ commit: "b".repeat(40), orientation: "portrait", name: "Gem Crush", setId: "s1", genre: "runner", device: "steam" });
ok(sa.includes("--device") && sa[sa.indexOf("--device") + 1] === "steam" && storeArgs(sa).device === "steam", "the store job takes --device steam on both sides");
ok(/capsule-\*\.jpg/.test(src) && /library-\*\.png/.test(src), "the runner delivers the capsules of a Steam set");

// ---- the icon's source --------------------------------------------------------------------------------------------------
console.log("the icon's source");
{
  const { AndroidService } = await import("../dist/android/android.service.js");
  const { default: sharp } = await import("sharp");
  const { randomBytes } = await import("node:crypto");
  const small = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#e33" } }).png().toBuffer();
  const big = await sharp(randomBytes(1024 * 1024 * 3), { raw: { width: 1024, height: 1024, channels: 3 } }).png().toBuffer();
  const empty = mkdtempSync(join(tmpdir(), "tp-noicon-"));
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const path = new URL(typeof url === "string" ? url : (url.url ?? url)).pathname;
    asked.push(path);
    const png = path.endsWith("/robot-runner-v2/icon.png") ? small : path.endsWith("/big-v1/icon.png") ? big : null;
    return png ? new Response(png) : new Response("", { status: 404 });
  };
  try {
    const iconFor = (id) => AndroidService.prototype.iconFor.call({}, { iconPng: null }, empty, id, null);
    const show = await iconFor("robot-runner-v2");
    ok(show?.kind === "game" && show.png.equals(small), "a showcase game (nothing in its folder): the published build's icon, from the bucket");
    const cut = await iconFor("big-v1");
    const m = cut && (await sharp(cut.png).metadata());
    ok(big.length > 1 << 20 && cut?.kind === "game" && cut.png.length <= 1 << 20 && m.width === 512, "an icon over 1 MB is cut to 512, not skipped");
    ok((await iconFor("no-icon-v1")) === null, "no picture anywhere: none");
    const n = asked.length;
    ok((await iconFor("../x")) === null && asked.length === n, "a bad build id asks for nothing");
  } finally {
    globalThis.fetch = realFetch;
    rmSync(empty, { recursive: true, force: true });
  }
}

// ---- the capture's capsules ---------------------------------------------------------------------------------------------
console.log("the capture");
ok(STEAM_SHOT.width === 1920 && STEAM_SHOT.height === 1080 && STEAM_MIN_SHOTS === 5 && STEAM_MAX_SHOTS === 8, "screenshots: 1920×1080 (Valve's minimum, 16:9), at least 5, up to 8");
const sizes = Object.fromEntries(STEAM_CAPSULES.map((c) => [c.role, `${c.width}x${c.height}`]));
ok(sizes.header === "920x430" && sizes.small === "462x174" && sizes.main === "1232x706" && sizes.vertical === "748x896" && sizes.library_capsule === "600x900" && sizes.library_hero === "3840x1240" && sizes.library_logo === "1280x720", "every capsule at Valve's size");
ok(STEAM_CAPSULES.find((c) => c.role === "library_hero").text !== true && STEAM_CAPSULES.find((c) => c.role === "library_logo").logo === true && STEAM_CAPSULES.find((c) => c.role === "library_logo").name.endsWith(".png"), "the hero has no text; the logo is a PNG of the name alone");
for (const c of STEAM_CAPSULES) {
  const lay = capsuleLayout(c);
  ok(lay.maxWidth <= c.width * 0.92 && lay.maxHeight <= c.height * 0.82 && lay.maxSize > 0, `${c.role}: the name's box inside the picture`);
}
const line = `@@store ${JSON.stringify({ ok: true, orientation: "landscape", shots: [1, 2, 3, 4, 5].map((n) => ({ name: `shot-${n}.png`, width: 1920, height: 1080, moment: `play-${n}s` })), feature: { name: "feature.jpg", width: 1024, height: 500 }, capsules: STEAM_CAPSULES.map(({ name, role, width, height }) => ({ name, role, width, height })), ms: 1 })}`;
const parsed = parseStoreLine(line);
ok(parsed?.ok && parsed.capsules.length === 7 && parsed.capsules[0].name === "capsule-header.jpg", "the result line's capsules are read");
ok(parseStoreLine(line.replace("capsule-header.jpg", "../evil.jpg")) === null && parseStoreLine(line.replace('"library_hero"', '"x y"')) === null, "a capsule with a bad name or role refuses the line");
ok(parseStoreLine(line.replace(/,"capsules":\[[^\]]*\]/, ""))?.capsules === undefined, "a Play line has no capsules");

// A failed build's Details: no colour codes, none of the job's own @@ lines, the last letters with "…" when cut.
const tail = L.logTailOf("\x1b[31mSCRIPT ERROR: Parse Error\x1b[0m\n@@icon own\n   at: GDScript::reload (res://main.gd:1)\n@@windows {\"ok\":false}\n", 4096);
ok(tail === "SCRIPT ERROR: Parse Error\n   at: GDScript::reload (res://main.gd:1)", "log tail: colour codes and @@ lines out");
const cut = L.logTailOf(`${"x".repeat(5000)}\nlast line`, 100);
ok(cut.length === 100 && cut.startsWith("…") && cut.endsWith("last line"), "log tail: the last letters, … first when cut");

console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
