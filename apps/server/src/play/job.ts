// One store pictures job (the Play wizard, decision 4): the runner's `store` kind on the live server (runner.mjs), the
// same steps as child processes on this PC (git archive → Godot import → web export → packages/agent/tools/store-shots.mjs;
// the server limits itself to the CPU limiter's cores at start, and Godot and the hidden browser it starts inherit
// that), or a stub with ANDROID_FAKE=1 that writes valid pictures of the exact sizes. Output: the pictures in the game
// folder's gdignored export/store/<setId>/, which the service reads (readGameFile) and removes.
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Genre } from "@typeplay/shared";
import { config, ROOT } from "../env.js";
import { killTree } from "../runs/agent.js";
import { readLines } from "../runs/lines.js";
import { startRunnerJob, type JobExit } from "../runs/runner-client.js";
import { parseStoreLine, SHOT_BIG, type StoreLine } from "./logic.js";
import { fakePicture } from "./pictures.js";

export interface StoreJob {
  /** The game folder. */
  dir: string;
  setId: string;
  commit: string;
  orientation: "portrait" | "landscape";
  /** The app's name (≤ 30), for the feature graphic. */
  name: string;
  genre: Genre | null;
  /** iphone: App Store sizes (1206×2622, the iOS wizard); steam: a 1920×1080 desktop page, up to 8 screenshots and Steam's
   * capsules (the Steam guide); Google Play's otherwise. */
  device?: "android" | "iphone" | "steam";
  /** The stub instead of the capture (default: ANDROID_FAKE; the Steam guide passes WINDOWS_FAKE). */
  fake?: boolean;
  /** The 512 store icon (PNG, ≤ 1 MB), for the feature graphic; null when the game has no picture yet. */
  icon: Buffer | null;
  logFile: string;
}

export interface StoreJobHandle {
  /** The exit, and the capture tool's result line when it printed one. */
  done: Promise<JobExit & { store: StoreLine | null }>;
  kill(): void;
}

/** The capture tool (maker C's, facts.md "The capture tool"). */
export const STORE_SHOTS = join(ROOT, "packages/agent/tools/store-shots.mjs");
const PICTURE = /^(shot-[1-8]\.png|feature\.(jpg|png)|capsule-(header|small|main|vertical)\.jpg|library-(capsule|hero)\.jpg|library-logo\.png)$/;

/** The flags the runner (or the local steps) take; each is checked again by the runner (`storeArgs`). */
export function storeArgsOf(j: Pick<StoreJob, "commit" | "orientation" | "name" | "setId" | "genre" | "device">): string[] {
  const device = j.device === "iphone" || j.device === "steam" ? ["--device", j.device] : [];
  const name = [...j.name.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/^[\s-]+/, "").trim()].slice(0, 30).join("").trim() || "Game";
  return ["--commit", j.commit, "--orientation", j.orientation, "--name", name, "--build-id", j.setId, ...(j.genre ? ["--genre", j.genre] : []), ...device];
}

type Step = { cmd: string; args: string[]; cwd: string; pipeTo?: { cmd: string; args: string[]; cwd: string } } | { run: () => void };

/** On this PC: git archive → import → web export → capture → deliver, as child processes in a scratch folder. */
function startLocal(j: StoreJob, onLine: (l: string) => void, onStderr: (t: string) => void): { exit: Promise<JobExit>; kill(): void } {
  const scratch = join(config.android.exportsDir, `store-${j.setId}`);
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
  const godot = (...x: string[]) => ({ cmd: config.godotExe, args: ["--headless", "--path", game, ...x], cwd: game });
  const args = storeArgsOf(j);
  const flag = (k: string) => args[args.indexOf(k) + 1];
  const steps: Step[] = [
    // tar reads from stdin in its own folder (Git's GNU tar takes a C:\ path for a remote host: android/job.ts).
    { cmd: "git", args: ["-c", "safe.directory=*", "-C", j.dir, "archive", "--format=tar", j.commit], cwd: j.dir, pipeTo: { cmd: "tar", args: ["-x", "-f", "-"], cwd: game } },
    {
      run: () => {
        mkdirSync(join(game, "export", "web"), { recursive: true });
        writeFileSync(join(game, "export", ".gdignore"), "");
      },
    },
    godot("--import"),
    godot("--export-release", "Web", join(game, "export", "web", "index.html")),
    {
      cmd: process.execPath,
      args: [STORE_SHOTS, "--web", join(game, "export", "web"), "--out", out, "--orientation", j.orientation, "--name", flag("--name"), ...(icon ? ["--icon", icon] : []), ...(j.genre ? ["--genre", j.genre] : []), ...(j.device === "iphone" || j.device === "steam" ? ["--device", j.device] : [])],
      cwd: scratch,
    },
  ];
  let current: ChildProcess | null = null;
  let killed = false;
  const runStep = (s: Step) =>
    new Promise<number | null>((resolve) => {
      if (killed) return resolve(null);
      if ("run" in s) {
        try {
          s.run();
          return resolve(0);
        } catch (e) {
          onStderr(`${(e as Error).message}\n`);
          return resolve(1);
        }
      }
      const child = spawn(s.cmd, s.args, { cwd: s.cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      current = child;
      let sink: ChildProcess | null = null;
      if (s.pipeTo) {
        sink = spawn(s.pipeTo.cmd, s.pipeTo.args, { cwd: s.pipeTo.cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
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
      for (const s of steps) {
        const code = await runStep(s);
        if (killed) return { code: null, error: "stopped" };
        if (code !== 0) return { code, error: `exit code ${code}` };
      }
      const dest = join(j.dir, "export", "store", j.setId);
      rmSync(dest, { recursive: true, force: true });
      mkdirSync(dest, { recursive: true });
      if (!existsSync(join(j.dir, "export", ".gdignore"))) writeFileSync(join(j.dir, "export", ".gdignore"), "");
      for (const f of readdirSync(out)) if (PICTURE.test(f)) copyFileSync(join(out, f), join(dest, f));
      return { code: 0 };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  })();
  return {
    exit,
    kill: () => {
      killed = true;
      // The whole tree: the capture's hidden browser and Godot go with the step that started them.
      if (current) killTree(current, scratch);
    },
  };
}

/**
 * ANDROID_FAKE=1: three screenshots and a feature graphic of the exact sizes after a moment, and the tool's line. The app
 * name decides the case: FAIL fails as the tool would ("a blank screen"), BADSIZE makes a screenshot of the wrong size
 * (the API must refuse the set), SLOW takes 8 s instead of 2.5 (the tests' "while it runs").
 */
function startFake(j: StoreJob, onLine: (l: string) => void): { exit: Promise<JobExit>; kill(): void } {
  let timer: NodeJS.Timeout;
  let stop: (r: JobExit) => void = () => {};
  const exit = new Promise<JobExit>((resolve) => {
    stop = resolve;
    timer = setTimeout(
      () => {
        void (async () => {
          if (j.name.includes("FAIL")) {
            onLine('@@store {"ok":false,"error":"The game showed only a blank screen, so no pictures were taken."}');
            return resolve({ code: 1, error: "exit code 1" });
          }
          const dest = join(j.dir, "export", "store", j.setId);
          mkdirSync(dest, { recursive: true });
          const steam = j.device === "steam";
          const { width, height } = steam ? SHOT_BIG.landscape : SHOT_BIG[j.orientation];
          const shots = [];
          for (let n = 1; n <= (steam ? 5 : 3); n++) {
            const w = j.name.includes("BADSIZE") && n === 2 ? width - 80 : width;
            writeFileSync(join(dest, `shot-${n}.png`), await fakePicture(w, height, "png", n));
            shots.push({ name: `shot-${n}.png`, width: w, height, moment: n === 1 ? "start" : `play-${n * 3}s` });
          }
          writeFileSync(join(dest, "feature.jpg"), await fakePicture(1024, 500, "jpeg", 7));
          const capsules = [];
          for (const c of steam ? FAKE_CAPSULES : []) {
            writeFileSync(join(dest, c.name), await fakePicture(c.width, c.height, c.name.endsWith(".png") ? "png" : "jpeg", capsules.length + 2));
            capsules.push(c);
          }
          onLine(`@@store ${JSON.stringify({ ok: true, orientation: j.orientation, shots, feature: { name: "feature.jpg", width: 1024, height: 500 }, ...(steam ? { capsules } : {}), ms: 2500 })}`);
          resolve({ code: 0 });
        })().catch((e) => {
          onLine(`fake capture: ${(e as Error).message}`);
          resolve({ code: 1, error: "exit code 1" });
        });
      },
      j.name.includes("SLOW") ? 8000 : 2500,
    );
  });
  return { exit, kill: () => { clearTimeout(timer); stop({ code: null, error: "stopped" }); } };
}

/** The stub's Steam capsules: store-shots.mjs STEAM_CAPSULES' names, roles and sizes. */
const FAKE_CAPSULES = [
  { name: "capsule-header.jpg", role: "header", width: 920, height: 430 },
  { name: "capsule-small.jpg", role: "small", width: 462, height: 174 },
  { name: "capsule-main.jpg", role: "main", width: 1232, height: 706 },
  { name: "capsule-vertical.jpg", role: "vertical", width: 748, height: 896 },
  { name: "library-capsule.jpg", role: "library_capsule", width: 600, height: 900 },
  { name: "library-hero.jpg", role: "library_hero", width: 3840, height: 1240 },
  { name: "library-logo.png", role: "library_logo", width: 1280, height: 720 },
];

export function startStoreJob(j: StoreJob): StoreJobHandle {
  mkdirSync(dirname(j.logFile), { recursive: true, mode: 0o700 });
  const log = createWriteStream(j.logFile, { flags: "a", mode: 0o600 });
  let store: StoreLine | null = null;
  const onLine = (line: string) => {
    log.write(line + "\n");
    const parsed = parseStoreLine(line);
    if (parsed) store = parsed;
  };
  const onStderr = (t: string) => log.write(t);
  const started = (j.fake ?? config.android.fake)
    ? startFake(j, onLine)
    : config.runnerSocket
      ? startRunnerJob({ kind: "store", project: basename(j.dir), args: storeArgsOf(j), files: j.icon ? { "icon.png": j.icon.toString("base64") } : undefined }, onLine, onStderr)
      : startLocal(j, onLine, onStderr);
  const done = started.exit.then((r) => new Promise<JobExit & { store: StoreLine | null }>((resolve) => log.end(() => resolve({ ...r, store }))));
  return { done, kill: () => started.kill() };
}
