// The Xcode project check (docs/ios-export-design.md section 5): before a game's Xcode project leaves for the cloud Mac,
// every line must hold, else the build fails with failCode "check" and the server logs a warning (a game's tool script
// may run during the import; this is the tamper detector). Also trims what the Mac doesn't need (visionOS libraries,
// simulator slices), so the upload is about half the size. Pure file reads; unit-tested on fixtures (test/ios.mjs).
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { IosCheckItem } from "@typeplay/shared";

export interface InspectWant {
  bundleId: string;
  version: string;
  buildNumber: number;
  /** The engine library's SHA-256 as Godot's template has it (ios-arm64/libgodot.a), or null to skip the comparison. */
  engineSha256: string | null;
}

/** What the template's export writes at the top of the folder (the project is named "game" by our preset). */
const TOP = new Set(["game.xcodeproj", "game", "game.pck", "game.xcframework", "MoltenVK.xcframework", "PrivacyInfo.xcprivacy"]);
/** Inside game/ (the app's sources from the template); Images.xcassets and en.lproj are checked by pattern. */
const GAME_FILES = new Set(["dummy.cpp", "dummy.h", "dummy.swift", "export_options.plist", "game-Info.plist", "game.entitlements", "Launch Screen.storyboard"]);
const PROJECT_FILES = new Set(["project.pbxproj", "project.xcworkspace/contents.xcworkspacedata", "xcshareddata/xcschemes/game.xcscheme"]);

/** Every file under a folder (relative, with /), refusing links; throws on a link. */
export function filesOf(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) throw new Error(`a link: ${relative(dir, p).split(sep).join("/")}`);
      if (st.isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

/** Drops the visionOS libraries and every xcframework's simulator slice (its folder and its Info.plist entry). */
export function trimForDevice(out: string) {
  for (const e of readdirSync(out)) if (/^libgodot_camera\..*\.xcframework$/.test(e)) rmSync(join(out, e), { recursive: true, force: true });
  for (const fw of readdirSync(out).filter((e) => e.endsWith(".xcframework"))) {
    const dir = join(out, fw);
    for (const slice of readdirSync(dir)) if (/simulator/.test(slice)) rmSync(join(dir, slice), { recursive: true, force: true });
    const plist = join(dir, "Info.plist");
    if (!existsSync(plist)) continue;
    const text = readFileSync(plist, "utf8");
    // Each library is one <dict> in AvailableLibraries; the simulator's names its variant.
    const kept = text.replace(/\s*<dict>(?:(?!<\/dict>)[\s\S])*?<string>simulator<\/string>\s*<\/dict>/g, (m) => (/LibraryIdentifier/.test(m) ? "" : m));
    if (kept !== text) writeFileSync(plist, kept);
  }
}

const values = (pbx: string, key: string) => [...pbx.matchAll(new RegExp(`\\b${key} = ("?)([^";\\n]*)\\1;`, "g"))].map((m) => m[2]);
const plistBool = (text: string, key: string) => new RegExp(`<key>${key}</key>\\s*<(true|false)\\s*/>`).exec(text)?.[1] ?? null;

/** The check's lines, in the contract's ids. `ok` overall when every line is ok. Never throws for a bad project. */
export function inspectXcodeProject(out: string, want: InspectWant): { ok: boolean; checks: IosCheckItem[] } {
  const checks: IosCheckItem[] = [];
  const add = (id: IosCheckItem["id"], ok: boolean, text: string) => checks.push({ id, ok, text });
  const read = (rel: string) => {
    try {
      return readFileSync(join(out, rel), "utf8");
    } catch {
      return "";
    }
  };
  let files: string[] = [];
  let linkProblem = "";
  try {
    files = filesOf(out);
  } catch (e) {
    linkProblem = (e as Error).message;
  }
  const pbx = read("game.xcodeproj/project.pbxproj");
  const scheme = read("game.xcodeproj/xcshareddata/xcschemes/game.xcscheme");
  const info = read("game/game-Info.plist");
  const privacy = read("PrivacyInfo.xcprivacy");

  const bundles = values(pbx, "PRODUCT_BUNDLE_IDENTIFIER");
  add("bundle", bundles.length > 0 && bundles.every((b) => b === want.bundleId), bundles.length ? `bundle id ${[...new Set(bundles)].join(", ")}` : "no bundle id in the project");
  const versions = values(pbx, "MARKETING_VERSION");
  add("version", versions.length > 0 && versions.every((v) => v === want.version), `version ${[...new Set(versions)].join(", ") || "missing"}`);
  const builds = values(pbx, "CURRENT_PROJECT_VERSION");
  add("build", builds.length > 0 && builds.every((v) => v === String(want.buildNumber)), `build number ${[...new Set(builds)].join(", ") || "missing"}`);

  const scriptCount = (pbx.match(/PBXShellScriptBuildPhase|PBXBuildRule|XCRemoteSwiftPackageReference|XCLocalSwiftPackageReference/g) ?? []).length;
  const schemeActions = /<(PreActions|PostActions)\b/.test(scheme);
  add("scripts", !!pbx && scriptCount === 0 && !schemeActions, scriptCount || schemeActions ? `${scriptCount} build scripts or packages${schemeActions ? ", scheme actions" : ""}` : "no build scripts, rules or scheme actions");

  const unexpected = files.filter((f) => {
    const [top, ...rest] = f.split("/");
    const inner = rest.join("/");
    if (!TOP.has(top)) return true;
    if (top === "game.xcodeproj") return !PROJECT_FILES.has(inner);
    if (top === "game") {
      if (GAME_FILES.has(inner)) return false;
      if (inner === "dylibs/empty") return false;
      if (/^en\.lproj\/InfoPlist\.strings$/.test(inner)) return false;
      if (/^Images\.xcassets\/(AppIcon\.appiconset\/(Contents\.json|sizes|Icon-[0-9-]+\.png)|SplashImage\.imageset\/(Contents\.json|splash@[23]x\.png))$/.test(inner)) return false;
      return true;
    }
    if (top.endsWith(".xcframework")) return !/^(Info\.plist|ios-arm64\/lib[A-Za-z_]+\.a)$/.test(inner);
    return rest.length > 0;
  });
  let engine = "";
  let engineOk = true;
  if (want.engineSha256) {
    const lib = join(out, "game.xcframework", "ios-arm64", "libgodot.a");
    const got = existsSync(lib) ? createHash("sha256").update(readFileSync(lib)).digest("hex") : "";
    engineOk = got === want.engineSha256;
    engine = engineOk ? "; the engine library is Godot's own" : "; the engine library differs from Godot's";
  }
  add(
    "packages",
    !linkProblem && unexpected.length === 0 && engineOk && files.length > 0,
    linkProblem || (unexpected.length ? `unexpected files: ${unexpected.slice(0, 5).join(", ")}${unexpected.length > 5 ? ` and ${unexpected.length - 5} more` : ""}` : `only the template's files (${files.length})${engine}`),
  );

  const family = values(pbx, "TARGETED_DEVICE_FAMILY");
  add("plist", !!info && family.length > 0 && family.every((f) => f === "1"), family.every((f) => f === "1") && family.length ? "iPhone only" : `device family ${family.join(", ") || "missing"}`);
  add("encryption", plistBool(info, "ITSAppUsesNonExemptEncryption") === "false", "uses no non-exempt encryption (export compliance answered)");
  add("privacy", plistBool(privacy, "NSPrivacyTracking") === "false", privacy ? "privacy manifest: no tracking" : "no privacy manifest");

  const icon = files.includes("game/Images.xcassets/AppIcon.appiconset/Icon-1024.png") ? readFileSync(join(out, "game/Images.xcassets/AppIcon.appiconset/Icon-1024.png")) : null;
  const iconOk = !!icon && icon.length > 33 && icon.readUInt32BE(16) === 1024 && icon.readUInt32BE(20) === 1024 && icon[25] === 2;
  add("icon", iconOk, iconOk ? "the 1024 icon has no alpha" : icon ? `the 1024 icon is ${icon.readUInt32BE(16)}×${icon.readUInt32BE(20)}, colour type ${icon[25]} (Apple needs RGB, no alpha)` : "no 1024 icon");
  return { ok: checks.every((c) => c.ok), checks };
}
