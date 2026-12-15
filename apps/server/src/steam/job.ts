// One Windows build (the Steam guide, apps/server/README.md "Windows export"): the runner's `windows` kind on the live
// server (runner.mjs), the same steps as child processes on Luka's PC (Godot's Windows release template in the editor's
// export_templates), or a stub with WINDOWS_FAKE=1. Output: the zip (the .exe and README.txt) in the game folder's
// gdignored export/windows/<buildId>.zip, which the service reads (readGameFile) and removes.
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { config, ROOT } from "../env.js";
import { killTree } from "../runs/agent.js";
import { readLines } from "../runs/lines.js";
import { startRunnerJob, type JobExit } from "../runs/runner-client.js";
import { zipOf, readme } from "../../runner/windows-pack.mjs";

export interface WindowsJob {
  /** The game folder. */
  dir: string;
  buildId: string;
  commit: string;
  /** The window's title and the .exe's product name (≤ 30). */
  appName: string;
  /** Four numbers: the .exe's file version. */
  version: string;
  /** "<slug>.exe", its name in the zip. */
  exeName: string;
  /** The .exe's icon, a square PNG (≤ 1 MB), when the game has a picture for it. */
  icon: Buffer | null;
  logFile: string;
}

export interface WindowsJobHandle {
  /** The exit, and the icon kind the prepare step printed (own | none). */
  done: Promise<JobExit & { icon: "own" | "none" }>;
  kill(): void;
}

const PREPARE = join(ROOT, "apps/server/runner/windows-prepare.mjs");
const PACK = join(ROOT, "apps/server/runner/windows-pack.mjs");
/** The close check every store build passes first (packages/agent/tools/exit-check.mjs). */
const EXIT_CHECK = join(ROOT, "packages/agent/tools/exit-check.mjs");
/** A game's own error (its scripts, its close check) rather than ours. */
export const GAME_RE = /SCRIPT ERROR|Parse Error|Failed to load script|res:\/\/[^ ]+\.gd:\d+|Could not export project files|no project\.godot|\[close\]/i;
/** Ours: the template or Godot itself missing. */
export const TOOLCHAIN_RE = /No export template found|template file not found|Template file not found|could not start |Cannot export project with preset|export template.*missing/i;

/** The flags the runner (or the local steps) take; each is checked again by the runner (windowsArgs). */
export function windowsArgsOf(j: Pick<WindowsJob, "commit" | "appName" | "version" | "buildId" | "exeName">): string[] {
  return ["--commit", j.commit, "--app-name", j.appName, "--version", j.version, "--build-id", j.buildId, "--exe-name", j.exeName];
}

type Step = { cmd: string; args: string[]; cwd: string; pipeTo?: { cmd: string; args: string[]; cwd: string } };

/** On this PC: git archive → prepare → import → close check → export → pack, as child processes in a scratch folder. */
function startLocal(j: WindowsJob, onLine: (l: string) => void, onStderr: (t: string) => void): { exit: Promise<JobExit>; kill(): void } {
  const scratch = join(config.dataDir, "windows", "work", `job-${j.buildId}`);
  rmSync(scratch, { recursive: true, force: true });
  const game = join(scratch, "game");
  const out = join(scratch, "out");
  mkdirSync(game, { recursive: true });
  mkdirSync(out, { recursive: true });
  let icon = "";
  if (j.icon) {
    icon = join(scratch, "icon.png");
    writeFileSync(icon, j.icon);
  }
  // The child processes must not see the server's secrets (a game's tool script runs during the import).
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/KEY|TOKEN|SECRET|PASSWORD|DATABASE|_URL$|IOS_|ANDROID_KEY|ANTHROPIC|PADDLE|R2_|VAPID/i.test(k)) env[k] = v;
  const godot = (...x: string[]): Step => ({ cmd: config.godotExe, args: ["--headless", "--path", game, ...x], cwd: game });
  const exe = join(out, "game.exe");
  const zip = join(out, "game.zip");
  const steps: Step[] = [
    // tar reads from stdin in its own folder (Git's GNU tar takes a C:\ path for a remote host: android/job.ts).
    { cmd: "git", args: ["-c", "safe.directory=*", "-C", j.dir, "archive", "--format=tar", j.commit], cwd: j.dir, pipeTo: { cmd: "tar", args: ["-x", "-f", "-"], cwd: game } },
    { cmd: process.execPath, args: [PREPARE, "--game", game, "--app-name", j.appName, "--version", j.version, ...(icon ? ["--icon", icon] : [])], cwd: scratch },
    godot("--import"),
    { cmd: process.execPath, args: [EXIT_CHECK, "--godot", config.godotExe, game], cwd: scratch },
    godot("--export-release", "Windows Desktop", exe),
    { cmd: process.execPath, args: [PACK, "--exe", exe, "--exe-name", j.exeName, "--app-name", j.appName, "--out", zip], cwd: scratch },
  ];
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
    try {
      if (!existsSync(config.windows.template)) {
        onStderr(`No export template found at the expected path: ${config.windows.template}\n`);
        return { code: 1, error: "exit code 1" };
      }
      for (const s of steps) {
        const code = await runStep(s);
        if (killed) return { code: null, error: "stopped" };
        if (code !== 0) return { code, error: `exit code ${code}` };
      }
      if (!existsSync(zip)) return { code: 1, error: "no file written" };
      const dest = join(j.dir, "export", "windows");
      mkdirSync(dest, { recursive: true });
      if (!existsSync(join(j.dir, "export", ".gdignore"))) writeFileSync(join(j.dir, "export", ".gdignore"), "");
      copyFileSync(zip, join(dest, `${j.buildId}.zip`));
      return { code: 0 };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  })();
  return {
    exit,
    kill: () => {
      killed = true;
      // The whole tree: Godot and anything a game's tool script started go with the step.
      if (current) killTree(current, scratch);
    },
  };
}

/** WINDOWS_FAKE=1: a small real zip (a stand-in .exe and the README) after a moment. The app name decides the case: FAIL
 * fails as a game error would, SLOW takes 8 s instead of 1.5 (the tests' "while it runs"). */
function startFake(j: WindowsJob, onLine: (l: string) => void): { exit: Promise<JobExit>; kill(): void } {
  let timer: NodeJS.Timeout;
  let stop: (r: JobExit) => void = () => {};
  const exit = new Promise<JobExit>((resolve) => {
    stop = resolve;
    timer = setTimeout(
      () => {
        onLine(`@@icon ${j.icon ? "own" : "none"}`);
        if (j.appName.includes("FAIL")) {
          onLine("SCRIPT ERROR: Parse Error: fake failure");
          onLine("   at: GDScript::reload (res://main.gd:1)");
          return resolve({ code: 1, error: "exit code 1" });
        }
        const dest = join(j.dir, "export", "windows");
        mkdirSync(dest, { recursive: true });
        const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(4094, 0x20), Buffer.from(`TYPEPLAY-FAKE ${j.buildId} ${j.version}`)]);
        writeFileSync(join(dest, `${j.buildId}.zip`), zipOf([{ name: j.exeName, data: exe }, { name: "README.txt", data: Buffer.from(readme(j.appName, j.exeName)) }]));
        resolve({ code: 0 });
      },
      j.appName.includes("SLOW") ? 8000 : 1500,
    );
  });
  return { exit, kill: () => { clearTimeout(timer); stop({ code: null, error: "stopped" }); } };
}

export function startWindowsJob(j: WindowsJob): WindowsJobHandle {
  mkdirSync(dirname(j.logFile), { recursive: true, mode: 0o700 });
  const log = createWriteStream(j.logFile, { flags: "a", mode: 0o600 });
  let icon: "own" | "none" = "none";
  const onLine = (line: string) => {
    log.write(line + "\n");
    const m = /^@@icon (own|none)$/.exec(line);
    if (m) icon = m[1] as typeof icon;
  };
  const onStderr = (t: string) => log.write(t);
  const started = config.windows.fake
    ? startFake(j, onLine)
    : config.runnerSocket
      ? startRunnerJob({ kind: "windows", project: basename(j.dir), args: windowsArgsOf(j), files: j.icon ? { "icon.png": j.icon.toString("base64") } : undefined }, onLine, onStderr)
      : startLocal(j, onLine, onStderr);
  // The tail of this log goes on the row: flushed before the exit is reported.
  const done = started.exit.then((r) => new Promise<JobExit & { icon: typeof icon }>((resolve) => log.end(() => resolve({ ...r, icon }))));
  return { done, kill: () => started.kill() };
}
