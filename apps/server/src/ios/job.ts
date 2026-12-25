// The Xcode project export of one iOS build (docs/ios-export-design.md sections 4-5): Godot headless with the server's
// preset (runner/ios-prepare.mjs), in the runner's `ios` job on the live server or as child processes in a scratch
// folder on this PC (Godot's Windows build writes the same Xcode project), after the close check every store build
// passes (packages/agent/tools/exit-check.mjs). Then, here in the api: trimmed to the device slices, checked
// (inspect.ts), zipped with its SHA-256. The live runner leaves the project in the game folder's gdignored
// export/ios/<buildId>/; locally it is the scratch folder's out/. Both are removed once the zip is made.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { IosCheckItem } from "@typeplay/shared";
import { zipEntries, zipRead } from "../android/zipdir.js";
import { removeTree } from "../common/remove-tree.js";
import { config, ROOT } from "../env.js";
import { zip } from "../games/zip.js";
import { killTree } from "../runs/agent.js";
import { readLines } from "../runs/lines.js";
import { startRunnerJob, type JobExit } from "../runs/runner-client.js";
import { filesOf, inspectXcodeProject, trimForDevice } from "./inspect.js";

export interface IosExportJob {
  projectId: string;
  buildId: string;
  /** The game folder. */
  dir: string;
  commit: string;
  bundleId: string;
  version: string;
  buildNumber: number;
  appName: string;
  teamId: string;
  orientation: "portrait" | "landscape";
  /** The 1024 icon (RGB PNG, no alpha). */
  icon: Buffer | null;
  logFile: string;
}

export interface IosExportResult {
  /** The zip on this machine's disk (the api uploads it, then deletes it). */
  zipPath: string;
  bytes: number;
  sha256: string;
  checks: IosCheckItem[];
}

export class IosExportError extends Error {
  constructor(
    readonly code: "toolchain" | "game" | "check" | "timeout",
    message: string,
  ) {
    super(message);
  }
}

export interface IosExportHandle {
  done: Promise<IosExportResult>;
  kill(): void;
}

const PREPARE = join(ROOT, "apps/server/runner/ios-prepare.mjs");
const EXIT_CHECK = join(ROOT, "packages/agent/tools/exit-check.mjs");
/** A game's own error (its scripts, its close check) rather than ours. */
export const GAME_RE = /SCRIPT ERROR|Parse Error|Failed to load script|res:\/\/[^ ]+\.gd:\d+|Could not export project files|no project\.godot|\[close\]/i;

/** The runner's flags (checked again there, runner.mjs iosArgs). */
export function iosArgsOf(j: IosExportJob): string[] {
  return [
    "--commit", j.commit, "--bundle-id", j.bundleId, "--version", j.version, "--build-number", String(j.buildNumber),
    "--app-name", j.appName, "--team-id", j.teamId, "--orientation", j.orientation, "--build-id", j.buildId,
  ];
}

let engineCache: { path: string; sha: string | null } | null = null;
/** The SHA-256 of Godot's own device engine library, read once from the iOS export template (null when not here). */
export function engineSha256(): string | null {
  const path = config.ios.templateZip;
  if (engineCache?.path === path) return engineCache.sha;
  let sha: string | null = null;
  try {
    const buf = readFileSync(path);
    const e = zipEntries(buf).find((x) => x.name === "libgodot.ios.release.xcframework/ios-arm64/libgodot.a");
    if (e) sha = createHash("sha256").update(zipRead(buf, e)).digest("hex");
  } catch {
    sha = null;
  }
  engineCache = { path, sha };
  return sha;
}

type Step = { cmd: string; args: string[]; cwd: string; pipeTo?: { cmd: string; args: string[]; cwd: string } };

/** On this PC: git archive → prepare → import → close check → export, as child processes in a scratch folder. */
function startLocal(j: IosExportJob, scratch: string, out: string, onLine: (l: string) => void, onStderr: (t: string) => void): { exit: Promise<JobExit>; kill(): void } {
  const game = join(scratch, "game");
  mkdirSync(game, { recursive: true });
  mkdirSync(out, { recursive: true });
  const icon = join(scratch, "icon-1024.png");
  if (j.icon) writeFileSync(icon, j.icon);
  const godot = (...x: string[]): Step => ({ cmd: config.godotExe, args: ["--headless", "--path", game, ...x], cwd: game });
  const steps: Step[] = [
    { cmd: "git", args: ["-c", "safe.directory=*", "-C", j.dir, "archive", "--format=tar", j.commit], cwd: j.dir, pipeTo: { cmd: "tar", args: ["-x", "-f", "-"], cwd: game } },
    {
      cmd: process.execPath,
      args: [PREPARE, "--game", game, "--bundle-id", j.bundleId, "--version", j.version, "--build-number", String(j.buildNumber), "--app-name", j.appName,
        "--team-id", j.teamId, "--orientation", j.orientation, ...(j.icon ? ["--icon", icon] : [])],
      cwd: scratch,
    },
    godot("--import"),
    { cmd: process.execPath, args: [EXIT_CHECK, "--godot", config.godotExe, game], cwd: scratch },
    godot("--export-release", "iOS", join(out, "game.ipa")),
  ];
  // The child processes must not see the server's secrets (a game's tool script runs during the import).
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/KEY|TOKEN|SECRET|PASSWORD|DATABASE|_URL$|IOS_|ANTHROPIC|PADDLE|R2_|VAPID/i.test(k)) env[k] = v;
  let current: ChildProcess | null = null;
  let killed = false;
  const runStep = (s: Step) =>
    new Promise<number | null>((resolve) => {
      if (killed) return resolve(null);
      const child = spawn(s.cmd, s.args, { cwd: s.cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      current = child;
      let sink: ChildProcess | null = null;
      if (s.pipeTo) {
        sink = spawn(s.pipeTo.cmd, s.pipeTo.args, { cwd: s.pipeTo.cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
        child.stdout!.pipe(sink.stdin!);
        sink.stderr!.on("data", (d: Buffer) => onStderr(String(d)));
      } else readLines(child.stdout!, onLine);
      child.stderr!.on("data", (d: Buffer) => onStderr(String(d)));
      child.on("error", (e) => {
        onStderr(`could not start ${s.cmd}: ${e.message}\n`);
        resolve(127);
      });
      child.on("close", (code) => {
        if (!sink) return resolve(code);
        sink.on("close", (c2) => resolve(code === 0 ? c2 : code));
      });
    });
  const exit = (async (): Promise<JobExit> => {
    for (const s of steps) {
      const code = await runStep(s);
      if (killed) return { code: null, error: "stopped" };
      if (code !== 0) return { code, error: `exit code ${code}` };
    }
    return { code: 0 };
  })();
  return {
    exit,
    kill: () => {
      killed = true;
      if (current) killTree(current, scratch);
    },
  };
}

/** Trims, checks and zips the project folder; removes it. */
function pack(j: IosExportJob, out: string, scratch: string): IosExportResult {
  if (!existsSync(join(out, "game.xcodeproj", "project.pbxproj"))) throw new IosExportError("game", "Godot wrote no Xcode project");
  trimForDevice(out);
  const { ok, checks } = inspectXcodeProject(out, { bundleId: j.bundleId, version: j.version, buildNumber: j.buildNumber, engineSha256: engineSha256() });
  if (!ok) throw Object.assign(new IosExportError("check", `the Xcode project check failed: ${checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.text}`).join("; ")}`), { checks });
  const entries = filesOf(out).map((name) => ({ name, data: readFileSync(join(out, name)) }));
  const data = zip(entries);
  const zipPath = join(scratch, `${j.buildId}.zip`);
  writeFileSync(zipPath, data);
  return { zipPath, bytes: statSync(zipPath).size, sha256: createHash("sha256").update(data).digest("hex"), checks };
}

export function startIosExport(j: IosExportJob): IosExportHandle {
  mkdirSync(dirname(j.logFile), { recursive: true, mode: 0o700 });
  const log = createWriteStream(j.logFile, { flags: "a", mode: 0o600 });
  let tail = "";
  const keep = (t: string) => {
    tail = (tail + t).slice(-16_384);
  };
  const onLine = (line: string) => {
    log.write(line + "\n");
    keep(line + "\n");
  };
  const onStderr = (t: string) => {
    log.write(t);
    keep(t);
  };
  const scratch = join(config.android.exportsDir, `ios-${j.buildId}`);
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  const remote = !!config.runnerSocket;
  const out = remote ? join(j.dir, "export", "ios", j.buildId) : join(scratch, "out");
  const started = remote
    ? startRunnerJob({ kind: "ios", project: basename(j.dir), args: iosArgsOf(j), files: j.icon ? { "icon.png": j.icon.toString("base64") } : undefined }, onLine, onStderr)
    : startLocal(j, scratch, out, onLine, onStderr);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    started.kill();
  }, config.ios.exportTimeoutMin * 60_000);
  const done = (async (): Promise<IosExportResult> => {
    try {
      const r = await started.exit;
      await new Promise<void>((res) => log.write("", () => res()));
      if (timedOut) throw new IosExportError("timeout", `the export took over ${config.ios.exportTimeoutMin} minutes`);
      if (r.code !== 0) throw new IosExportError(GAME_RE.test(tail) ? "game" : "toolchain", `${r.error ?? `exit code ${r.code}`}\n${tail.slice(-3000)}`);
      const packed = pack(j, out, scratch);
      log.write(`the Xcode project: ${packed.bytes} bytes zipped, sha256 ${packed.sha256}\n${packed.checks.map((c) => `  ${c.ok ? "ok" : "FAIL"} ${c.id}: ${c.text}`).join("\n")}\n`);
      return packed;
    } catch (e) {
      if (!(e instanceof IosExportError)) throw new IosExportError("toolchain", (e as Error).message);
      throw e;
    } finally {
      clearTimeout(timer);
      removeTree(out);
      rmSync(join(scratch, "game"), { recursive: true, force: true });
      log.end();
    }
  })();
  // The zip stays in the scratch folder until the service has uploaded it (it removes it); the rest goes now.
  done.catch(() => rmSync(scratch, { recursive: true, force: true }));
  return { done, kill: () => started.kill() };
}
