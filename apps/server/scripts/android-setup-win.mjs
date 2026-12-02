// The Android toolchain for real exports on this PC (Windows), the twin of the WSL test's `android-check.sh setup|warm`
// and of the live image (deploy/api/Dockerfile: the same JDK release, bundletool and SDK packages). Everything goes into
// one deletable folder, %LOCALAPPDATA%\TypePlay\android (TP_ANDROID_WIN to move it); nothing system-wide, and the
// Android SDK that Android Studio and Black Hole Galaxy's emulators use is only read (its command-line tools and the
// licences already accepted on this PC are copied from it).
//   node packages/agent/tools/cpu.mjs node apps/server/scripts/android-setup-win.mjs setup   # JDK, SDK packages, bundletool, templates (~600 MB down)
//   node packages/agent/tools/cpu.mjs node apps/server/scripts/android-setup-win.mjs warm    # the Gradle seed: the blank template → AAB with internet, then offline
//   node apps/server/scripts/android-setup-win.mjs env                                          # the API's keys for it (what test/android-real.mjs sets)
// The API's local Android job (src/android/job.ts) then runs the runner's steps with them: JAVA_HOME, ANDROID_HOME,
// BUNDLETOOL_JAR, GRADLE_SEED and GODOT_TEMPLATES (its Godot gets an APPDATA of its own with these templates, never
// Luka's editor settings).
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, createWriteStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const REPO = resolve(import.meta.dirname, "../../..");
const TP = resolve(process.env.TP_ANDROID_WIN || join(process.env.LOCALAPPDATA || "", "TypePlay", "android"));
const GODOT_VERSION = "4.7.2";
const GODOT_EXE = process.env.GODOT_EXE || `C:/Users/lazar/Godot/${GODOT_VERSION}/Godot_v${GODOT_VERSION}-stable_win64.exe`;
const APPDATA_TEMPLATES = join(process.env.APPDATA || "", "Godot", "export_templates", `${GODOT_VERSION}.stable`);
// The Windows build of the JDK release the live image pins (deploy/api/Dockerfile JDK_*; checksum from api.adoptium.net).
const JDK_ZIP = "OpenJDK17U-jdk_x64_windows_hotspot_17.0.20.1_1.zip";
const JDK_URL = `https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.20.1%2B1/${JDK_ZIP}`;
const JDK_SHA256 = "e53a79c3c3d86865bd7e787903884331068e71321714ffd44f145785affc7cb0";
// The same jar as the image (deploy/api/Dockerfile BUNDLETOOL_*).
const BUNDLETOOL_VERSION = "1.18.3";
const BUNDLETOOL_SHA256 = "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29";
const STUDIO_SDK = join(process.env.LOCALAPPDATA || "", "Android", "Sdk");

export const paths = {
  root: TP,
  javaHome: join(TP, "jdk"),
  androidHome: join(TP, "sdk"),
  bundletoolJar: join(TP, "bundletool.jar"),
  gradleSeed: join(TP, "gradle-home"),
  templates: join(TP, "templates"),
  godotExe: GODOT_EXE,
};
/** The API's environment for real exports with this toolchain (null until `setup` and `warm` have run). */
export function toolchainEnv() {
  const p = paths;
  const ready = existsSync(join(p.javaHome, "bin", "java.exe")) && existsSync(p.bundletoolJar) && existsSync(join(p.gradleSeed, "init.d", "offline.init.gradle"))
    && existsSync(join(p.templates, `${GODOT_VERSION}.stable`, "android_source.zip"));
  if (!ready) return null;
  return {
    JAVA_HOME: p.javaHome,
    ANDROID_HOME: p.androidHome,
    BUNDLETOOL_JAR: p.bundletoolJar,
    GRADLE_SEED: p.gradleSeed,
    GODOT_TEMPLATES: p.templates,
    ANDROID_TOOLCHAIN: `godot${GODOT_VERSION}+win+jdk17.0.20.1+bt${buildToolsOf()}+bundletool${BUNDLETOOL_VERSION}`,
  };
}
function buildToolsOf() {
  const dir = join(paths.androidHome, "build-tools");
  return existsSync(dir) ? readdirSync(dir).sort().reverse()[0] ?? "" : "";
}

const say = (s) => console.log(`· ${s}`);
const die = (s) => {
  console.error(`✗ ${s}`);
  process.exit(1);
};
const mb = (bytes) => (bytes / 1048576).toFixed(1);
const sha256Of = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
// The system's bsdtar opens zips (Git's GNU tar on the PATH does not).
const TAR = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");

async function download(url, file, sha256) {
  if (existsSync(file) && sha256Of(file) === sha256) return;
  say(`downloading ${url.split("/").pop()}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) die(`${url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  const got = sha256Of(file);
  if (got !== sha256) die(`${file}: checksum ${got}, expected ${sha256}`);
  say(`  ${mb(statSync(file).size)} MB, checksum ok`);
}

/** The SDK versions the template was built for (config.gradle inside android_source.zip), as android-check.sh reads them. */
function templateSdk() {
  const zip = join(APPDATA_TEMPLATES, "android_source.zip");
  const text = execFileSync(TAR, ["-xOf", zip, "config.gradle"], { windowsHide: true, encoding: "utf8" });
  const bt = /buildTools\s*:\s*['"]([\d.]+)['"]/.exec(text)?.[1];
  const sdk = /compileSdk\s*:\s*(\d+)/.exec(text)?.[1];
  if (!bt || !sdk) die("could not read buildTools / compileSdk from the template's config.gradle");
  return { bt, sdk };
}

async function setup() {
  const dl = join(TP, "dl");
  mkdirSync(dl, { recursive: true });
  // JDK 17
  if (!existsSync(join(paths.javaHome, "bin", "java.exe"))) {
    await download(JDK_URL, join(dl, JDK_ZIP), JDK_SHA256);
    const tmp = join(TP, "jdk-unpack");
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    execFileSync(TAR, ["-xf", join(dl, JDK_ZIP), "-C", tmp], { windowsHide: true });
    const inner = readdirSync(tmp).find((d) => d.startsWith("jdk-"));
    if (!inner) die("the JDK zip had no jdk-* folder");
    rmSync(paths.javaHome, { recursive: true, force: true });
    renameSync(join(tmp, inner), paths.javaHome);
    rmSync(tmp, { recursive: true, force: true });
  }
  say(`JDK: ${spawnSync(join(paths.javaHome, "bin", "java.exe"), ["-version"], { encoding: "utf8" }).stderr.split("\n")[0]}`);
  // Android SDK: the command-line tools and the accepted licences from this PC's SDK, then the template's packages.
  const sdkmanager = join(paths.androidHome, "cmdline-tools", "latest", "bin", "sdkmanager.bat");
  if (!existsSync(sdkmanager)) {
    const from = join(STUDIO_SDK, "cmdline-tools", "latest");
    if (!existsSync(join(from, "bin", "sdkmanager.bat"))) die(`no command-line tools in ${from}: install them with Android Studio's SDK Manager (or download commandlinetools-win from developer.android.com)`);
    cpSync(from, join(paths.androidHome, "cmdline-tools", "latest"), { recursive: true });
  }
  if (!existsSync(join(paths.androidHome, "licenses"))) {
    const lic = join(STUDIO_SDK, "licenses");
    if (!existsSync(join(lic, "android-sdk-license"))) die(`no accepted SDK licence in ${lic}: run sdkmanager --licenses once`);
    cpSync(lic, join(paths.androidHome, "licenses"), { recursive: true });
  }
  const { bt, sdk } = templateSdk();
  say(`the template wants build-tools ${bt} and platform android-${sdk}`);
  if (!existsSync(join(paths.androidHome, "build-tools", bt, "apksigner.bat")) || !existsSync(join(paths.androidHome, "platforms", `android-${sdk}`))) {
    say(`sdkmanager: platform-tools, build-tools;${bt}, platforms;android-${sdk} (~140 MB)`);
    // Every argument quoted for cmd.exe, which would otherwise split "build-tools;36.1.0" at its semicolon.
    const line = [sdkmanager, `--sdk_root=${paths.androidHome}`, "platform-tools", `build-tools;${bt}`, `platforms;android-${sdk}`].map((a) => `"${a}"`).join(" ");
    const r = spawnSync("cmd.exe", ["/d", "/s", "/c", `"${line}"`], {
      env: { ...process.env, JAVA_HOME: paths.javaHome },
      encoding: "utf8",
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    if (!existsSync(join(paths.androidHome, "build-tools", bt, "apksigner.bat"))) die(`sdkmanager did not install build-tools ${bt}: ${(r.stdout + r.stderr).slice(-800)}`);
  }
  // bundletool
  await download(`https://github.com/google/bundletool/releases/download/${BUNDLETOOL_VERSION}/bundletool-all-${BUNDLETOOL_VERSION}.jar`, paths.bundletoolJar, BUNDLETOOL_SHA256);
  // The three Android template files, copied as the WSL test does (the job links them into its own APPDATA).
  const tdir = join(paths.templates, `${GODOT_VERSION}.stable`);
  mkdirSync(tdir, { recursive: true });
  for (const f of ["android_release.apk", "android_source.zip", "version.txt"]) {
    const src = join(APPDATA_TEMPLATES, f);
    if (!existsSync(src)) die(`no ${f} in ${APPDATA_TEMPLATES}: install Godot ${GODOT_VERSION}'s export templates`);
    if (!existsSync(join(tdir, f)) || statSync(join(tdir, f)).size !== statSync(src).size) cpSync(src, join(tdir, f));
  }
  mkdirSync(paths.gradleSeed, { recursive: true });
  cpSync(join(REPO, "deploy/api/android/gradle.properties"), join(paths.gradleSeed, "gradle.properties"));
  say(`setup done in ${TP}`);
}

/** The job's steps for one export, as src/android/job.ts runs them on this PC (warm only: the API runs the real ones). */
function exportBlank(gradleHome) {
  const work = join(TP, "warm");
  rmSync(work, { recursive: true, force: true });
  const game = join(work, "game");
  const out = join(work, "out");
  const appdata = join(work, "appdata");
  mkdirSync(out, { recursive: true });
  cpSync(join(REPO, "packages/agent/templates/blank"), game, { recursive: true });
  const tdir = join(appdata, "Godot", "export_templates", `${GODOT_VERSION}.stable`);
  mkdirSync(tdir, { recursive: true });
  for (const f of readdirSync(join(paths.templates, `${GODOT_VERSION}.stable`))) linkSync(join(paths.templates, `${GODOT_VERSION}.stable`, f), join(tdir, f));
  const env = { ...process.env, APPDATA: appdata, JAVA_HOME: paths.javaHome, ANDROID_HOME: paths.androidHome, GRADLE_USER_HOME: gradleHome, GRADLE_OPTS: "-Dorg.gradle.daemon=false" };
  const run = (cmd, args, what) => {
    const t0 = Date.now();
    const r = spawnSync(cmd, args, { cwd: game, env, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) die(`${what} failed (${r.status}):\n${(r.stdout + r.stderr).slice(-3000)}`);
    say(`  ${what}: ${Math.round((Date.now() - t0) / 1000)} s`);
    return r.stdout + r.stderr;
  };
  run(process.execPath, [join(REPO, "apps/server/runner/android-prepare.mjs"), "--game", game, "--format", "aab", "--package", "app.typeplay.seed_warm", "--version-code", "1",
    "--version-name", "1.1", "--app-name", "Seed", "--orientation", "portrait", "--out", out, "--icons", join(REPO, "deploy/api/android/icons"), "--godot", GODOT_EXE,
    "--gradle-seed", paths.gradleSeed, "--gradle-home", gradleHome], "prepare");
  run(GODOT_EXE, ["--headless", "--path", game, "--import"], "import");
  const log = run(GODOT_EXE, ["--headless", "--path", game, "--install-android-build-template", "--export-release", "Android", join(out, "game.aab")], "export aab (Gradle)");
  if (!existsSync(join(out, "game.aab"))) die(`no AAB written:\n${log.slice(-3000)}`);
  return { work, log };
}

function warm() {
  if (!existsSync(join(paths.javaHome, "bin", "java.exe"))) die("run setup first");
  const offline = join(paths.gradleSeed, "init.d", "offline.init.gradle");
  rmSync(offline, { force: true });
  cpSync(join(REPO, "deploy/api/android/gradle.properties"), join(paths.gradleSeed, "gradle.properties"));
  say("warming the Gradle seed: the blank template → AAB with internet (Gradle, AGP and Kotlin: several hundred MB the first time)");
  const home = join(TP, "warm-gradle-home");
  const t0 = Date.now();
  const { work } = exportBlank(home);
  say(`warm run: ${Math.round((Date.now() - t0) / 1000)} s`);
  // What the run wrote into its Gradle home becomes the seed, without the throwaway parts (android-check.sh warm).
  rmSync(paths.gradleSeed, { recursive: true, force: true });
  renameSync(home, paths.gradleSeed);
  for (const d of ["daemon", "native", ".tmp", "caches/journal-1"]) rmSync(join(paths.gradleSeed, d), { recursive: true, force: true });
  const drop = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (["fileHashes", "executionHistory", "md-rule", "md-supplier"].includes(e.name)) rmSync(p, { recursive: true, force: true });
        else drop(p);
      } else if (e.name.endsWith(".lock")) rmSync(p, { force: true });
    }
  };
  drop(paths.gradleSeed);
  mkdirSync(join(paths.gradleSeed, "init.d"), { recursive: true });
  cpSync(join(REPO, "deploy/api/android/init.d/offline.init.gradle"), offline);
  rmSync(work, { recursive: true, force: true });
  // Offline from now on: a second blank AAB must build from the seed alone.
  say("checking the seed offline: the blank template → AAB again, with the offline init script");
  const check = join(TP, "warm-check-home");
  const t1 = Date.now();
  const second = exportBlank(check);
  const downloads = (second.log.match(/Download(ing)? https?:/gi) ?? []).length;
  say(`offline run: ${Math.round((Date.now() - t1) / 1000)} s, ${downloads} downloads`);
  rmSync(check, { recursive: true, force: true });
  rmSync(second.work, { recursive: true, force: true });
  if (downloads) die("the offline run downloaded something: the seed is incomplete");
  writeFileSync(join(TP, "TOOLCHAIN"), `${toolchainEnv()?.ANDROID_TOOLCHAIN ?? ""}\n`);
  say(`seed ready in ${paths.gradleSeed}`);
}

const cmd = process.argv[2];
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("android-setup-win.mjs")) {
  if (process.platform !== "win32") die("this is the Windows toolchain; in WSL use apps/server/scripts/android-check.sh");
  if (cmd === "setup") await setup();
  else if (cmd === "warm") warm();
  else if (cmd === "env") {
    const env = toolchainEnv();
    if (!env) die(`not ready: run setup and warm (${TP})`);
    for (const [k, v] of Object.entries(env)) console.log(`${k}=${v}`);
  } else die("usage: android-setup-win.mjs setup | warm | env");
}
