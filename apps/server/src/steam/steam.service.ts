// The Windows build and the Steam guide (apps/server/README.md "Windows export"; the contract's block in
// packages/shared/src/index.ts). Owner only, paid plans for every write (Android's rule: Free gets 403 plan_no_export),
// no credits and no AI call. One row per game (SteamGuide): the owner's progress, the latest Windows build (the runner's
// `windows` job, job.ts) and the Steam pictures (the Play wizard's store job with --device steam). Files live in the
// folder store beside Android's: data/windows/<projectId>/<buildId>.zip (kept 30 days or until the next build) and
// data/steam/<projectId>/<setId>/<name>. Every start, end and failure is announced on the game's stream as { type: "steam" }.
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import type { Genre, SteamAssets, SteamCapsuleRole, SteamPicture, SteamState, WindowsBuild } from "@typeplay/shared";
import { AccessService } from "../access/access.service.js";
import { AndroidService } from "../android/android.service.js";
import { AssetsService } from "../assets/assets.service.js";
import { ApiException, badRequest, notFound } from "../common/api-error.js";
import { config } from "../env.js";
import { EventBus } from "../events/event-bus.js";
import { fileSlug } from "../games/download.js";
import { readGameFile } from "../games/files.js";
import { zip } from "../games/zip.js";
import type { AndroidApp, Prisma, Project, SteamGuide, User } from "../generated/prisma/client.js";
import { CAPSULE_NAME } from "../play/logic.js";
import { startStoreJob, type StoreJobHandle } from "../play/job.js";
import { pictureFacts, storeIconFor } from "../play/pictures.js";
import { PrismaService } from "../prisma.js";
import { RunRegistry } from "../runs/registry.js";
import { projectDir } from "../runs/runs.service.js";
import { GAME_RE, startWindowsJob, TOOLCHAIN_RE, type WindowsJobHandle } from "./job.js";
import {
  aiFactsOf,
  applyPatch,
  BUILDS_A_DAY,
  datesOf,
  draftsFor,
  emptyProgress,
  exeNameOf,
  FieldError,
  fileVersion,
  KEEP_DAYS,
  leftToday,
  logTailOf,
  networkIn,
  readProgress,
  SETS_A_DAY,
  stepsOf,
  uploadScript,
  zipNameOf,
  type AssetFacts,
} from "./logic.js";

/** One plain sentence per way a Windows build ends badly. */
const BUILD_FAIL = {
  game: "Your game's code has an error that stops the Windows build. Ask for a fix in the chat, then build again.",
  close: "Your game crashes when it closes, so no Windows build was made (a store build must quit cleanly). Ask in the chat to fix the crash when the game closes.",
  toolchain: "The Windows build couldn't be made on our side. We've been told; try again later or write to hello@typeplay.app.",
  other: "The Windows build failed this time. Try again in a minute; if it keeps failing, write to hello@typeplay.app.",
  timeout: "The Windows build took too long and was stopped. Try again; if it keeps happening, write to hello@typeplay.app.",
  store: "The Windows build was made but couldn't be saved. Try again in a minute.",
  interrupted: "The Windows build was interrupted on our side. Build it again.",
  stopped: "Stopped.",
};
const SET_FAIL = {
  game: "Your game's code has an error that stops its web build, so no pictures were taken. Ask for a fix in the chat.",
  other: "The pictures couldn't be made this time. Try again in a minute; if it keeps failing, write to hello@typeplay.app.",
  timeout: "Taking the pictures took too long and was stopped. Try again; if it keeps happening, write to hello@typeplay.app.",
  interrupted: "Making the pictures was interrupted on our side. Make them again.",
  stopped: "Stopped.",
};
const BUSY_BUILD = "This game's Windows build is being made right now (about a minute). Try again when it's done.";
const BUSY_SET = "This game's Steam pictures are being made right now (a minute or two). Try again when they're done.";
const ZIP_MAX = 400 << 20;
const PICTURE_MAX = 16 << 20;
const LOG_TAIL = 4096;
const DAY_MS = 86_400_000;
const SHOT_NAME = /^shot-[1-8]\.png$/;
const ROLE_OF: Record<string, SteamCapsuleRole> = {
  "capsule-header.jpg": "header",
  "capsule-small.jpg": "small",
  "capsule-main.jpg": "main",
  "capsule-vertical.jpg": "vertical",
  "library-capsule.jpg": "library_capsule",
  "library-hero.jpg": "library_hero",
  "library-logo.png": "library_logo",
};
/** Steam's sizes for each capsule (store-shots.mjs STEAM_CAPSULES; Valve's pages in apps/web/src/content/steam.ts). */
const CAPSULE_SIZE: Record<SteamCapsuleRole, { width: number; height: number }> = {
  header: { width: 920, height: 430 },
  small: { width: 462, height: 174 },
  main: { width: 1232, height: 706 },
  vertical: { width: 748, height: 896 },
  library_capsule: { width: 600, height: 900 },
  library_hero: { width: 3840, height: 1240 },
  library_logo: { width: 1280, height: 720 },
};

interface StoredPicture extends SteamPicture {
  sha256: string;
}
interface Active<H> {
  handle: H | null;
  cancelled: boolean;
  timedOut: boolean;
  finished: Promise<void>;
}

const storedOf = (json: Prisma.JsonValue | null): StoredPicture[] => (Array.isArray(json) ? (json as unknown as StoredPicture[]) : []);
const toPicture = ({ sha256, ...p }: StoredPicture): SteamPicture => {
  void sha256;
  return p;
};

@Injectable()
export class SteamService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("steam");
  private readonly builds = new Map<string, Active<WindowsJobHandle>>();
  private readonly sets = new Map<string, Active<StoreJobHandle>>();
  private sweeper: NodeJS.Timeout | null = null;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: RunRegistry,
    private readonly events: EventBus,
    private readonly access: AccessService,
    private readonly android: AndroidService,
    private readonly assets: AssetsService,
  ) {}

  /** Builds and sets a stopped server left half made: failed (the ones before stay), their delivery files removed; then
   * the hourly sweep of builds past their 30 days. */
  async onModuleInit() {
    const stale = await this.prisma.steamGuide.findMany({ where: { OR: [{ buildStatus: "making" }, { setStatus: "making" }] } });
    for (const row of stale) {
      const data: Prisma.SteamGuideUpdateInput = {};
      if (row.buildStatus === "making") Object.assign(data, { buildStatus: "failed", buildFailMessage: BUILD_FAIL.interrupted, makingBuildId: null, makingBuildAt: null });
      if (row.setStatus === "making") Object.assign(data, { setStatus: "failed", setFailMessage: SET_FAIL.interrupted, makingId: null, makingAt: null });
      await this.prisma.steamGuide.update({ where: { projectId: row.projectId }, data });
      if (row.makingBuildId) rmSync(join(projectDir(row.projectId), "export", "windows", `${row.makingBuildId}.zip`), { force: true });
      if (row.makingId) rmSync(join(projectDir(row.projectId), "export", "store", row.makingId), { recursive: true, force: true });
    }
    if (stale.length) this.log.warn(`marked ${stale.length} interrupted Windows build(s) or Steam picture set(s) as failed`);
    if (this.on) {
      this.sweeper = setInterval(() => void this.sweep().catch((e) => this.log.error(`sweep: ${e}`)), 3_600_000);
      this.sweeper.unref();
      void this.sweep().catch((e) => this.log.error(`sweep: ${e}`));
    }
  }

  onApplicationShutdown() {
    this.stopping = true;
    if (this.sweeper) clearInterval(this.sweeper);
    for (const a of [...this.builds.values(), ...this.sets.values()]) {
      a.cancelled = true;
      a.handle?.kill();
    }
  }

  get on(): boolean {
    return config.windows.mode !== "off";
  }

  /** This account may use it (WINDOWS_EXPORT=admins: ADMIN_EMAILS only). Me.features.windows. */
  enabledFor(user: Pick<User, "email">): boolean {
    if (!this.on) return false;
    return config.windows.mode === "all" || config.adminEmails.includes(user.email.toLowerCase());
  }

  /** The /health numbers. */
  health(): { enabled: boolean; building: number; pictures: number } {
    return { enabled: this.on, building: this.builds.size, pictures: this.sets.size };
  }

  // --- guards ---------------------------------------------------------------------------------------------------------

  /** The game, its owner's only (404 for anyone not in it, 403 owner_only for a member); then the switch; then, for a
   * write, a paid plan. */
  private async guard(user: User, projectId: string, write: boolean): Promise<Project> {
    const { project } = await this.access.game(user.id, projectId, "owner", "Only the game's owner can put it on Steam.");
    if (!this.enabledFor(user)) throw new ApiException(503, "windows_off", "Windows builds aren't available yet.");
    if (write && user.plan === "free") throw new ApiException(403, "plan_no_export", "Exports are on paid plans. Free is for making and playing in the browser.");
    return project;
  }

  private dirOf(kind: "windows" | "steam", projectId: string) {
    return join(config.dataDir, kind, projectId);
  }

  private emit(projectId: string) {
    try {
      this.events.emit(projectId, { type: "steam" });
    } catch (e) {
      this.log.error(`event for ${projectId}: ${e}`);
    }
  }

  // --- the state ------------------------------------------------------------------------------------------------------

  private buildOf(row: SteamGuide | null, slug: string, now: Date): WindowsBuild {
    const versionN = row?.buildVersionN ?? null;
    const expired = !!row?.buildExpiresAt && row.buildExpiresAt.getTime() <= now.getTime();
    const status = row?.buildStatus ?? "none";
    return {
      status,
      id: row?.buildId ?? null,
      versionN,
      ...(row?.buildId && row.buildBytes != null ? { bytes: row.buildBytes, sha256: row.buildSha256 ?? "" } : {}),
      ...(row?.buildIcon ? { icon: row.buildIcon as WindowsBuild["icon"] } : {}),
      ...(row?.buildMadeAt ? { madeAt: row.buildMadeAt.toISOString() } : {}),
      ...(row?.buildExpiresAt ? { expiresAt: row.buildExpiresAt.toISOString(), expired } : {}),
      ...(status === "making" && row?.makingBuildAt ? { startedAt: row.makingBuildAt.toISOString() } : {}),
      ...(status === "failed" && row?.buildFailMessage ? { failMessage: row.buildFailMessage, ...(row.buildFailMessage === BUILD_FAIL.game || row.buildFailMessage === BUILD_FAIL.close ? { failCode: "game" as const } : {}), ...(row.buildLogTail ? { logTail: row.buildLogTail } : {}) } : {}),
      zipName: zipNameOf(slug, versionN),
      exeName: exeNameOf(slug),
      leftToday: leftToday(row?.buildStarts ?? [], now, BUILDS_A_DAY),
    };
  }

  private assetsOf(row: SteamGuide | null, now: Date): SteamAssets {
    const files = storedOf(row?.setFiles ?? null);
    return {
      status: row?.setStatus ?? "none",
      versionN: row?.setVersionN ?? null,
      shots: files.filter((f) => f.kind === "shot").map(toPicture),
      capsules: files.filter((f) => f.kind === "capsule").map(toPicture),
      madeAt: row?.setMadeAt?.toISOString() ?? null,
      ...(row?.setStatus === "failed" && row.setFailMessage ? { failMessage: row.setFailMessage } : {}),
      leftToday: leftToday(row?.setStarts ?? [], now, SETS_A_DAY),
    };
  }

  private notesOf(projectId: string): string | null {
    try {
      return readGameFile(projectDir(projectId), "NOTES.md", 256 << 10).toString("utf8");
    } catch {
      return null;
    }
  }

  /** The network classes the game's scripts name (its folder at the current version; at most 400 scripts read). */
  private networkOf(projectId: string): string[] {
    const dir = projectDir(projectId);
    const found = new Set<string>();
    let read = 0;
    const walk = (rel: string, depth: number) => {
      if (depth > 6 || read > 400) return;
      let entries: import("node:fs").Dirent[];
      try {
        entries = readdirSync(join(dir, rel), { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.name.startsWith(".") || e.name === "export" || e.name === "test") continue;
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(p, depth + 1);
        else if (e.isFile() && e.name.endsWith(".gd") && read++ <= 400) {
          try {
            for (const n of networkIn(readGameFile(dir, p, 512 << 10).toString("utf8"))) found.add(n);
          } catch {
            // unreadable: skipped
          }
        }
      }
    };
    walk("", 0);
    return [...found];
  }

  private async aiFacts(user: User, project: Project) {
    const [messages, pictures, version] = await Promise.all([
      this.prisma.message.findMany({ where: { projectId: project.id, role: "agent", versionN: { not: null } }, select: { model: true }, distinct: ["model"] }),
      this.prisma.attachment.count({ where: { message: { projectId: project.id } } }),
      project.currentVersion ? this.prisma.version.findUnique({ where: { projectId_n: { projectId: project.id, n: project.currentVersion } }, select: { buildId: true } }) : null,
    ]);
    let assets: AssetFacts | null = null;
    if (version?.buildId) assets = await this.assets.list(user, project.id, version.buildId).catch(() => null);
    return aiFactsOf({ models: messages.map((m) => m.model), assets, pictures, network: this.networkOf(project.id) });
  }

  async state(user: User, projectId: string): Promise<SteamState> {
    const project = await this.guard(user, projectId, false);
    return this.compose(user, project);
  }

  private async compose(user: User, project: Project, rowIn?: SteamGuide | null): Promise<SteamState> {
    const now = new Date();
    const row = rowIn !== undefined ? rowIn : await this.prisma.steamGuide.findUnique({ where: { projectId: project.id } });
    const slug = fileSlug(project.name);
    const progress = row ? readProgress(row.progress) : emptyProgress();
    const build = this.buildOf(row, slug, now);
    const assets = this.assetsOf(row, now);
    const currentVersion = project.currentVersion ?? 0;
    const facts = await this.aiFacts(user, project);
    const draft = draftsFor({ name: project.name, pitch: project.ownerPitch ?? project.pitch ?? null, genre: (project.genre ?? project.pickedGenre ?? null) as Genre | null, notes: this.notesOf(project.id) }, facts);
    return {
      currentVersion,
      build,
      assets,
      steps: stepsOf({ currentVersion, build, assets, progress }),
      progress,
      draft,
      upload: uploadScript(progress, project.name, build.versionN),
      dates: datesOf(progress),
    };
  }

  async update(user: User, projectId: string, body: unknown): Promise<SteamState> {
    const project = await this.guard(user, projectId, true);
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    let next;
    try {
      next = applyPatch(row ? readProgress(row.progress) : emptyProgress(), body, new Date());
    } catch (e) {
      if (e instanceof FieldError) throw badRequest(e.message);
      throw e;
    }
    const progress = next as unknown as Prisma.InputJsonValue;
    const saved = await this.prisma.steamGuide.upsert({ where: { projectId }, create: { projectId, progress }, update: { progress } });
    return this.compose(user, project, saved);
  }

  /** What's busy for this game besides our own jobs: a build or change, an Android build queued or going, a Play or App
   * Store pictures job (they hold the game in the registry), a save of its numbers. */
  private async assertFree(projectId: string) {
    const run = this.registry.status(projectId);
    if (run === "running" || run === "queued") throw new ApiException(409, "busy", "This game is being changed right now. Try again when the build is done.");
    const androidGoing = await this.prisma.androidBuild.count({ where: { projectId, status: { in: ["queued", "running", "signing"] } } });
    if (androidGoing || run === "exporting") throw new ApiException(409, "busy", "Another export of this game is going (an Android build or store pictures). Try again when it's done.");
    if (this.registry.tuning(projectId)) throw new ApiException(409, "busy", "This game's numbers are being saved right now. Try again in a moment.");
  }

  private async currentOf(project: Project) {
    if (!project.currentVersion) throw notFound("There is no version of this game to build yet.");
    const version = await this.prisma.version.findUnique({ where: { projectId_n: { projectId: project.id, n: project.currentVersion } } });
    if (!version) throw notFound("There is no version of this game to build yet.");
    if (!existsSync(join(projectDir(project.id), ".git"))) throw notFound("This game's files are missing.");
    return version;
  }

  // --- the Windows build ------------------------------------------------------------------------------------------------

  /** POST …/windows/build: a Windows build of the current version (202; the job runs on). */
  async startBuild(user: User, projectId: string): Promise<SteamState> {
    const project = await this.guard(user, projectId, true);
    const version = await this.currentOf(project);
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    if (this.builds.has(projectId) || row?.buildStatus === "making" || this.sets.has(projectId) || row?.setStatus === "making") {
      throw new ApiException(409, "busy", this.builds.has(projectId) || row?.buildStatus === "making" ? "The Windows build is being made already. One at a time." : BUSY_SET);
    }
    await this.assertFree(projectId);
    const now = new Date();
    if (!leftToday(row?.buildStarts ?? [], now, BUILDS_A_DAY)) throw new ApiException(429, "too_many", `That's ${BUILDS_A_DAY} Windows builds of this game today, the daily limit. Try again tomorrow.`);
    const release = this.registry.reserve(projectId, "export", BUSY_BUILD);
    let saved: SteamGuide;
    try {
      const starts = [...(row?.buildStarts ?? []).filter((d) => d.getTime() > now.getTime() - DAY_MS), now];
      const making = { buildStatus: "making" as const, makingBuildAt: now, buildStarts: starts, buildCount: { increment: 1 } };
      saved = await this.prisma.steamGuide.upsert({
        where: { projectId },
        create: { projectId, progress: emptyProgress() as unknown as Prisma.InputJsonValue, buildStatus: "making", makingBuildAt: now, buildStarts: starts, buildCount: 1 },
        update: making,
      });
      saved = await this.prisma.steamGuide.update({ where: { projectId }, data: { makingBuildId: `${projectId}-w${saved.buildCount}` } });
    } catch (e) {
      release();
      throw e;
    }
    const buildId = saved.makingBuildId!;
    this.log.log(`windows ${projectId}: build ${buildId} of v${version.n} started`);
    this.emit(projectId);
    const icon = await this.exeIcon(project);
    this.runBuild(project, version.n, version.commit, buildId, saved.buildCount, icon, release);
    return this.compose(user, project, saved);
  }

  /** The .exe's icon: the launcher icon's own source (the owner's PNG for Android, the game's icon, the start screen),
   * cut to a 512 square; null when the game has no picture (Godot's own icon then). */
  private async exeIcon(project: Project): Promise<{ png: Buffer; kind: "own" | "game" | "poster" } | null> {
    const [version, app] = await Promise.all([
      project.currentVersion ? this.prisma.version.findUnique({ where: { projectId_n: { projectId: project.id, n: project.currentVersion } }, select: { buildId: true } }) : null,
      this.prisma.androidApp.findUnique({ where: { projectId: project.id } }),
    ]);
    const source = this.android.iconFor((app ?? { iconPng: null }) as AndroidApp, projectDir(project.id), version?.buildId ?? "", project.ownerIconPng);
    if (!source) return null;
    try {
      return { png: await storeIconFor(source.png), kind: source.kind };
    } catch (e) {
      this.log.warn(`windows ${project.id}: the icon picture couldn't be read: ${(e as Error).message}`);
      return null;
    }
  }

  private runBuild(project: Project, versionN: number, commit: string, buildId: string, buildN: number, icon: { png: Buffer; kind: "own" | "game" | "poster" } | null, release: () => void) {
    const active: Active<WindowsJobHandle> = { handle: null, cancelled: false, timedOut: false, finished: Promise.resolve() };
    this.builds.set(project.id, active);
    const t0 = Date.now();
    active.finished = this.executeBuild(project, versionN, commit, buildId, buildN, icon, active)
      .catch(async (e) => {
        this.log.error(`windows ${project.id} ${buildId}: ${(e as Error).stack ?? e}`);
        await this.failBuild(project.id, buildId, BUILD_FAIL.other).catch(() => {});
      })
      .finally(() => {
        rmSync(join(projectDir(project.id), "export", "windows", `${buildId}.zip`), { force: true });
        this.builds.delete(project.id);
        release();
        this.log.log(`windows ${project.id} ${buildId}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      });
  }

  private async failBuild(projectId: string, buildId: string, message: string, logTail = "") {
    if (this.stopping) return;
    const done = await this.prisma.steamGuide.updateMany({
      where: { projectId, makingBuildId: buildId },
      data: { buildStatus: "failed", buildFailMessage: message, buildLogTail: logTail || null, makingBuildId: null, makingBuildAt: null },
    });
    if (done.count) this.emit(projectId);
  }

  private async executeBuild(project: Project, versionN: number, commit: string, buildId: string, buildN: number, icon: { png: Buffer; kind: "own" | "game" | "poster" } | null, active: Active<WindowsJobHandle>) {
    const projectId = project.id;
    const dir = projectDir(projectId);
    const slug = fileSlug(project.name);
    const appName = [...project.name.replace(/[\p{Cc}\p{Cf}"<>&\\]+/gu, " ").replace(/^[\s-]+/, "").trim()].slice(0, 30).join("").trim() || "Game";
    const logFile = join(config.dataDir, "logs", `windows-${buildId}.log`);
    const handle = startWindowsJob({ dir, buildId, commit, appName, version: fileVersion(versionN, buildN), exeName: exeNameOf(slug), icon: icon?.png ?? null, logFile });
    active.handle = handle;
    if (active.cancelled) handle.kill();
    const timer = setTimeout(() => {
      active.timedOut = true;
      handle.kill();
    }, config.windows.timeoutMin * 60_000);
    const r = await handle.done.finally(() => clearTimeout(timer));
    let tail = "";
    try {
      tail = logTailOf(readFileSync(logFile, "utf8"), LOG_TAIL);
    } catch {
      // no log
    }
    if (active.cancelled) return this.failBuild(projectId, buildId, BUILD_FAIL.stopped);
    if (active.timedOut) return this.failBuild(projectId, buildId, BUILD_FAIL.timeout, tail);
    if (r.code !== 0) {
      const message = /\[close\]/.test(tail) ? BUILD_FAIL.close : TOOLCHAIN_RE.test(tail) ? BUILD_FAIL.toolchain : GAME_RE.test(tail) ? BUILD_FAIL.game : BUILD_FAIL.other;
      (message === BUILD_FAIL.toolchain ? this.log.error.bind(this.log) : this.log.log.bind(this.log))(`windows ${projectId} ${buildId}: failed (${r.error ?? "?"}): ${message}`);
      return this.failBuild(projectId, buildId, message, tail);
    }
    let data: Buffer;
    try {
      data = readGameFile(dir, `export/windows/${buildId}.zip`, ZIP_MAX);
      if (data.length < 22 || data.readUInt32LE(0) !== 0x04034b50) throw new Error("not a zip");
    } catch (e) {
      this.log.error(`windows ${projectId} ${buildId}: the zip: ${(e as Error).message}`);
      return this.failBuild(projectId, buildId, BUILD_FAIL.other, tail);
    }
    const path = join(this.dirOf("windows", projectId), `${buildId}.zip`);
    try {
      mkdirSync(this.dirOf("windows", projectId), { recursive: true, mode: 0o700 });
      writeFileSync(path, data, { mode: 0o600 });
    } catch (e) {
      this.log.error(`windows ${projectId} ${buildId}: store: ${e}`);
      return this.failBuild(projectId, buildId, BUILD_FAIL.store);
    }
    const before = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    const madeAt = new Date();
    const updated = await this.prisma.steamGuide.updateMany({
      where: { projectId, makingBuildId: buildId },
      data: {
        buildStatus: "done",
        buildId,
        buildVersionN: versionN,
        buildCommit: commit,
        buildPath: `data/windows/${projectId}/${buildId}.zip`,
        buildBytes: data.length,
        buildSha256: createHash("sha256").update(data).digest("hex"),
        buildIcon: r.icon === "own" && icon ? icon.kind : "none",
        buildMadeAt: madeAt,
        buildExpiresAt: new Date(madeAt.getTime() + KEEP_DAYS * DAY_MS),
        buildFailMessage: null,
        buildLogTail: null,
        makingBuildId: null,
        makingBuildAt: null,
      },
    });
    if (!updated.count) {
      rmSync(path, { force: true });
      return;
    }
    if (before?.buildId && before.buildId !== buildId) rmSync(join(this.dirOf("windows", projectId), `${before.buildId}.zip`), { force: true });
    this.log.log(`windows ${projectId} ${buildId} done: v${versionN}, ${(data.length / 1048576).toFixed(1)} MB`);
    this.emit(projectId);
  }

  /** GET …/windows/download: the kept build's zip (404 before one, 410 past its 30 days). */
  async download(user: User, projectId: string): Promise<{ stream: Readable; bytes: number; filename: string }> {
    const project = await this.guard(user, projectId, true);
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    if (!row?.buildId) throw notFound("This game has no Windows build yet.");
    if (row.buildExpiresAt && row.buildExpiresAt.getTime() <= Date.now()) throw new ApiException(410, "not_found", "This Windows build is past its 30 days and was deleted. Build it again.");
    const file = join(this.dirOf("windows", projectId), `${row.buildId}.zip`);
    if (!existsSync(file)) throw new ApiException(410, "not_found", "This Windows build's file is gone. Build it again.");
    return { stream: createReadStream(file), bytes: statSync(file).size, filename: zipNameOf(fileSlug(project.name), row.buildVersionN) };
  }

  /** The hourly sweep: builds past their 30 days lose their file. */
  async sweep() {
    const old = await this.prisma.steamGuide.findMany({ where: { buildExpiresAt: { lte: new Date() }, buildPath: { not: null } }, select: { projectId: true, buildId: true } });
    for (const r of old) {
      if (r.buildId) rmSync(join(this.dirOf("windows", r.projectId), `${r.buildId}.zip`), { force: true });
      await this.prisma.steamGuide.update({ where: { projectId: r.projectId }, data: { buildPath: null } });
    }
    if (old.length) this.log.log(`swept ${old.length} Windows build(s) past their ${KEEP_DAYS} days`);
  }

  // --- the Steam pictures -----------------------------------------------------------------------------------------------

  /** POST …/steam/pictures: screenshots at 1920×1080 and Steam's capsules of the current version (202). */
  async startPictures(user: User, projectId: string): Promise<SteamState> {
    const project = await this.guard(user, projectId, true);
    const version = await this.currentOf(project);
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    if (this.sets.has(projectId) || row?.setStatus === "making" || this.builds.has(projectId) || row?.buildStatus === "making") {
      throw new ApiException(409, "busy", this.sets.has(projectId) || row?.setStatus === "making" ? "The Steam pictures are being made already. One set at a time." : BUSY_BUILD);
    }
    await this.assertFree(projectId);
    const now = new Date();
    if (!leftToday(row?.setStarts ?? [], now, SETS_A_DAY)) throw new ApiException(429, "too_many", `That's ${SETS_A_DAY} picture sets for this game today, the daily limit. Try again tomorrow.`);
    const release = this.registry.reserve(projectId, "export", BUSY_SET);
    const setId = `s${now.getTime().toString(36)}${randomBytes(3).toString("hex")}`;
    let saved: SteamGuide;
    try {
      const starts = [...(row?.setStarts ?? []).filter((d) => d.getTime() > now.getTime() - DAY_MS), now];
      const making = { setStatus: "making" as const, makingId: setId, makingAt: now, setStarts: starts };
      saved = await this.prisma.steamGuide.upsert({ where: { projectId }, create: { projectId, progress: emptyProgress() as unknown as Prisma.InputJsonValue, ...making }, update: making });
    } catch (e) {
      release();
      throw e;
    }
    this.log.log(`steam ${projectId}: pictures ${setId} of v${version.n} started`);
    this.emit(projectId);
    // The capsules carry the icon only when it is the owner's own PNG (the Play wizard's rule: a start-screen crop put a
    // shrunken title panel on the banner).
    const own = await this.prisma.androidApp.findUnique({ where: { projectId }, select: { iconPng: true } });
    const icon = own?.iconPng ? (await this.exeIcon(project))?.png ?? null : null;
    this.runSet(project, version.n, version.commit, setId, icon, release);
    return this.compose(user, project, saved);
  }

  private runSet(project: Project, versionN: number, commit: string, setId: string, icon: Buffer | null, release: () => void) {
    const active: Active<StoreJobHandle> = { handle: null, cancelled: false, timedOut: false, finished: Promise.resolve() };
    this.sets.set(project.id, active);
    const t0 = Date.now();
    active.finished = this.executeSet(project, versionN, commit, setId, icon, active)
      .catch(async (e) => {
        this.log.error(`steam ${project.id} ${setId}: ${(e as Error).stack ?? e}`);
        await this.failSet(project.id, setId, SET_FAIL.other).catch(() => {});
      })
      .finally(() => {
        rmSync(join(projectDir(project.id), "export", "store", setId), { recursive: true, force: true });
        this.sets.delete(project.id);
        release();
        this.log.log(`steam ${project.id} ${setId}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      });
  }

  private async failSet(projectId: string, setId: string, message: string) {
    if (this.stopping) return;
    const done = await this.prisma.steamGuide.updateMany({ where: { projectId, makingId: setId }, data: { setStatus: "failed", setFailMessage: message, makingId: null, makingAt: null } });
    if (done.count) this.emit(projectId);
  }

  private async executeSet(project: Project, versionN: number, commit: string, setId: string, icon: Buffer | null, active: Active<StoreJobHandle>) {
    const projectId = project.id;
    const dir = projectDir(projectId);
    const logFile = join(config.dataDir, "logs", `steam-${projectId}-${setId}.log`);
    const name = [...project.name.trim()].slice(0, 30).join("").trim() || "Game";
    const handle = startStoreJob({ dir, setId, commit, orientation: project.orientation, name, genre: (project.genre ?? project.pickedGenre ?? null) as Genre | null, icon, logFile, device: "steam", fake: config.windows.fake });
    active.handle = handle;
    if (active.cancelled) handle.kill();
    const timer = setTimeout(() => {
      active.timedOut = true;
      handle.kill();
    }, config.play.timeoutMin * 60_000);
    const r = await handle.done.finally(() => clearTimeout(timer));
    if (active.cancelled) return this.failSet(projectId, setId, SET_FAIL.stopped);
    if (active.timedOut) return this.failSet(projectId, setId, SET_FAIL.timeout);
    if (r.code !== 0 || !r.store?.ok) {
      let tail = "";
      try {
        tail = readFileSync(logFile, "utf8").slice(-8192);
      } catch {
        // no log
      }
      const message = r.store && !r.store.ok && r.store.error ? r.store.error : GAME_RE.test(tail) ? SET_FAIL.game : SET_FAIL.other;
      return this.failSet(projectId, setId, message);
    }
    const line = r.store;
    const out = join(this.dirOf("steam", projectId), setId);
    const files: StoredPicture[] = [];
    try {
      mkdirSync(out, { recursive: true, mode: 0o700 });
      const wanted: { name: string; kind: "shot" | "capsule"; start?: boolean }[] = [
        ...line.shots.map((s) => ({ name: s.name, kind: "shot" as const, start: s.moment === "start" })),
        ...(line.capsules ?? []).filter((c) => CAPSULE_NAME.test(c.name)).map((c) => ({ name: c.name, kind: "capsule" as const })),
      ];
      for (const w of wanted) {
        const data = readGameFile(dir, `export/store/${setId}/${w.name}`, PICTURE_MAX);
        const f = await pictureFacts(data);
        const role = w.kind === "capsule" ? ROLE_OF[w.name] : undefined;
        const want = role ? CAPSULE_SIZE[role] : { width: 1920, height: 1080 };
        if (f.width !== want.width || f.height !== want.height) throw new Error(`${w.name} came out ${f.width}×${f.height} instead of ${want.width}×${want.height}`);
        if (w.kind === "shot" && !SHOT_NAME.test(w.name)) throw new Error(`unexpected ${w.name}`);
        writeFileSync(join(out, w.name), data, { mode: 0o600 });
        files.push({
          name: w.name,
          kind: w.kind,
          ...(role ? { role } : {}),
          width: f.width,
          height: f.height,
          bytes: data.length,
          format: f.format === "jpeg" ? "jpeg" : "png",
          alpha: f.alpha,
          ...(w.start ? { start: true as const } : {}),
          sha256: createHash("sha256").update(data).digest("hex"),
        });
      }
      if (!files.some((f) => f.kind === "capsule")) throw new Error("no capsules came out");
    } catch (e) {
      this.log.warn(`steam ${projectId} ${setId}: ${(e as Error).message}`);
      rmSync(out, { recursive: true, force: true });
      return this.failSet(projectId, setId, "A picture came out wrong, so the set wasn't kept. Make the pictures again.");
    }
    // The start screen (a title panel) last: Steam wants pictures of play.
    files.sort((a, b) => Number(!!a.start) - Number(!!b.start));
    const before = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    const updated = await this.prisma.steamGuide.updateMany({
      where: { projectId, makingId: setId },
      data: { setStatus: "done", setId, setVersionN: versionN, setOrientation: project.orientation, setFiles: files as unknown as Prisma.InputJsonValue, setMadeAt: new Date(), setFailMessage: null, makingId: null, makingAt: null },
    });
    if (!updated.count) {
      rmSync(out, { recursive: true, force: true });
      return;
    }
    if (before?.setId && before.setId !== setId) rmSync(join(this.dirOf("steam", projectId), before.setId), { recursive: true, force: true });
    this.log.log(`steam ${projectId} ${setId} done: ${files.filter((f) => f.kind === "shot").length} screenshots + ${files.filter((f) => f.kind === "capsule").length} capsules of v${versionN} (${line.ms} ms capture)`);
    this.emit(projectId);
  }

  /** One picture of the kept set. */
  async file(user: User, projectId: string, name: string): Promise<{ data: Buffer; mime: string; filename: string }> {
    const project = await this.guard(user, projectId, false);
    if (!SHOT_NAME.test(name) && !CAPSULE_NAME.test(name)) throw notFound("There is no such picture.");
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId }, select: { setId: true, setFiles: true } });
    const f = storedOf(row?.setFiles ?? null).find((x) => x.name === name);
    const path = row?.setId && f ? join(this.dirOf("steam", projectId), row.setId, name) : "";
    if (!path || !existsSync(path)) throw notFound("This picture is gone: make the pictures again.");
    return { data: readFileSync(path), mime: f!.format === "jpeg" ? "image/jpeg" : "image/png", filename: `${fileSlug(project.name)}-steam-${name}` };
  }

  /** pictures.zip: the pictures by Steam's names, the texts, the AI answers and the steps, for the store page. */
  async picturesZip(user: User, projectId: string): Promise<{ filename: string; data: Buffer }> {
    const project = await this.guard(user, projectId, false);
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId } });
    const s = await this.compose(user, project, row);
    const slug = fileSlug(project.name);
    const entries: { name: string; data: Buffer }[] = [];
    const files = storedOf(row?.setFiles ?? null);
    for (const f of files) {
      const path = row?.setId ? join(this.dirOf("steam", projectId), row.setId, f.name) : "";
      if (path && existsSync(path)) entries.push({ name: f.kind === "shot" ? `screenshots/${f.name}` : `capsules/${f.name}`, data: readFileSync(path) });
    }
    const crlf = (t: string) => Buffer.from(t.replace(/\r?\n/g, "\r\n") + "\r\n", "utf8");
    const t = s.progress.texts;
    entries.push(
      { name: "short-description.txt", data: crlf(t.short ?? s.draft.short) },
      { name: "about-this-game.txt", data: crlf(t.about ?? s.draft.about) },
      { name: "steam-ai-disclosure.txt", data: crlf(t.steamAi ?? s.draft.steamAi) },
      { name: "itch-ai-disclosure.txt", data: crlf(t.itchAi ?? s.draft.itchAi) },
      { name: s.upload.scriptName, data: Buffer.from(s.upload.script, "utf8") },
      { name: "README.txt", data: crlf(this.readme(project.name, s, files)) },
    );
    return { filename: `${slug}-steam-store.zip`, data: zip(entries) };
  }

  private readme(name: string, s: SteamState, files: StoredPicture[]): string {
    const caps = files.filter((f) => f.kind === "capsule");
    const label: Record<SteamCapsuleRole, string> = {
      header: "Header Capsule",
      small: "Small Capsule",
      main: "Main Capsule",
      vertical: "Vertical Capsule",
      library_capsule: "Library Capsule",
      library_hero: "Library Hero",
      library_logo: "Library Logo",
    };
    return [
      `${name}: Steam store pictures and texts, made by TypePlay`,
      "",
      "In this folder:",
      `  screenshots/   ${files.filter((f) => f.kind === "shot").length} screenshots, 1920 x 1080 (Steam asks for at least 5)`,
      ...caps.map((c) => `  capsules/${c.name.padEnd(22)} ${label[c.role!]}, ${c.width} x ${c.height}`),
      "  short-description.txt, about-this-game.txt   the store texts",
      "  steam-ai-disclosure.txt   the AI part of Steam's content survey",
      "  itch-ai-disclosure.txt    itch.io's Generative AI disclosure, if you put it there too",
      `  ${s.upload.scriptName.padEnd(24)} SteamPipe's build script (put it in the SDK's tools\\ContentBuilder\\scripts)`,
      "",
      "Check every picture before you upload it: Steam allows only the game's name on capsules and no text at all on the",
      "Library Hero. The AI answers say what TypePlay's records show; you answer for what you submit.",
      "The Windows build is a separate download on the game's Steam page on TypePlay.",
    ].join("\n");
  }

  // --- the game going away -----------------------------------------------------------------------------------------------

  /** A game is deleted: its jobs stop, its build and pictures go (the row cascades with the game). */
  async removeProject(projectId: string) {
    for (const map of [this.builds, this.sets] as Map<string, Active<unknown & { kill(): void }>>[]) {
      const a = map.get(projectId);
      if (!a) continue;
      a.cancelled = true;
      a.handle?.kill();
      await a.finished;
    }
    if (/^[a-z0-9][a-z0-9_-]{0,63}$/.test(projectId)) {
      rmSync(this.dirOf("windows", projectId), { recursive: true, force: true });
      rmSync(this.dirOf("steam", projectId), { recursive: true, force: true });
    }
  }

  /** GET /me/export: what the owner told the guide and the build kept now. */
  async exportFor(projectId: string): Promise<{ progress: SteamState["progress"]; build: WindowsBuild } | null> {
    const row = await this.prisma.steamGuide.findUnique({ where: { projectId }, include: { project: { select: { name: true } } } });
    if (!row) return null;
    return { progress: readProgress(row.progress), build: this.buildOf(row, fileSlug(row.project.name), new Date()) };
  }
}
