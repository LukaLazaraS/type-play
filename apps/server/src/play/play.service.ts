// The Google Play publish wizard (apps/server/README.md "The Google Play publish wizard"; the contract's block in
// packages/shared/src/index.ts). Owner only, paid plans, Android set up first, no credits and no AI call: the state is
// put together from what the game and its Android export already have (logic.ts), the progress is one row per game, the
// icon is cut at request time (pictures.ts), the feature graphic and screenshots come from the runner's `store` job
// (job.ts), and they live in the Android store (android/store.ts). Every start, end and failure of a pictures job is
// announced on the project's event stream as { type: "play" }.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import type { AndroidBuild as AndroidBuildView, Genre, PlayAssets, PlayPicture, PlayPrivacyPage, PlayState } from "@typeplay/shared";
import { AccessService } from "../access/access.service.js";
import { AndroidService } from "../android/android.service.js";
import type { Inspect } from "../android/inspect.js";
import { deletePlayFiles, putPlayFile, readPlayFile, removeProjectPlay } from "../android/store.js";
import { ApiException, badRequest, notFound } from "../common/api-error.js";
import { config } from "../env.js";
import { EventBus } from "../events/event-bus.js";
import { fileSlug } from "../games/download.js";
import { readGameFile } from "../games/files.js";
import { zip } from "../games/zip.js";
import type { AndroidApp, PlayListing, Prisma, Project, User } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma.js";
import { RunRegistry } from "../runs/registry.js";
import { projectDir } from "../runs/runs.service.js";
import { startStoreJob, type StoreJobHandle } from "./job.js";
import {
  applyPatch,
  capturedProblem,
  checksOf,
  consoleStepsFor,
  draftsFor,
  effectiveListing,
  emptyProgress,
  FieldError,
  pickedShots,
  privacyText,
  ratingFor,
  readProgress,
  setsLeft,
  shotsInOrder,
  SHOT_MAX_BYTES,
  stepsOf,
  type GameFacts,
  type StoredPicture,
  type WizardFacts,
} from "./logic.js";
import { pictureFacts, pictureTone, storeIconFor } from "./pictures.js";

/** The one plain sentence per way a pictures job ends badly. */
const FAIL = {
  game: "Your game's code has an error that stops its web build, so no pictures were taken. Ask for a fix in the chat.",
  other: "The pictures couldn't be made this time. Try again in a minute; if it keeps failing, write to hello@typeplay.app.",
  timeout: "Taking the pictures took too long and was stopped. Try again; if it keeps happening, write to hello@typeplay.app.",
  store: "The pictures were made but couldn't be saved. Try again in a minute.",
  interrupted: "Making the pictures was interrupted by a restart on our side. Make them again.",
  stopped: "Stopped.",
};
/** What chat, restore and delete answer while the pictures job holds the game (registry purpose "export"). */
const BUSY = "This game's store pictures are being made right now (about a minute). Try again when they're done.";
const NOTES_MAX = 256 << 10;
const FEATURE_MAX_BYTES = 4 << 20;
const GAME_ERROR = /SCRIPT ERROR|Parse Error|Failed to load script|res:\/\/[^ ]+\.gd:\d+|Could not export project files|no project\.godot/i;

interface Active {
  handle: StoreJobHandle | null;
  cancelled: boolean;
  timedOut: boolean;
  finished: Promise<void>;
}

const toPicture = (p: StoredPicture): PlayPicture => ({ name: p.name, kind: p.kind, width: p.width, height: p.height, bytes: p.bytes, format: p.format, alpha: p.alpha, ...(p.start ? { start: true } : {}) });
const storedOf = (json: Prisma.JsonValue | null): StoredPicture[] => (Array.isArray(json) ? (json as unknown as StoredPicture[]) : []);

@Injectable()
export class PlayService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("play");
  private readonly running = new Map<string, Active>();
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: RunRegistry,
    private readonly events: EventBus,
    private readonly access: AccessService,
    private readonly android: AndroidService,
  ) {}

  /** Sets a stopped server left half made: failed (the set before stays), their delivery folders removed. */
  async onModuleInit() {
    const stale = await this.prisma.playListing.findMany({ where: { setStatus: "making" } });
    for (const row of stale) {
      await this.prisma.playListing.update({ where: { projectId: row.projectId }, data: { setStatus: "failed", setFailMessage: FAIL.interrupted, makingId: null, makingAt: null } });
      if (row.makingId) rmSync(join(projectDir(row.projectId), "export", "store", row.makingId), { recursive: true, force: true });
    }
    if (stale.length) this.log.warn(`marked ${stale.length} interrupted pictures job(s) as failed`);
  }

  onApplicationShutdown() {
    this.stopping = true;
    for (const a of this.running.values()) {
      a.cancelled = true;
      a.handle?.kill();
    }
  }

  get runningCount(): number {
    return this.running.size;
  }

  // --- guards -------------------------------------------------------------------------------------

  /** The game, its owner's only (Android's rule): 404 for anyone not in it, 403 owner_only for a member; then a paid plan,
   * this server's Android toolchain and the game's Android setup. */
  private async guard(user: User, projectId: string): Promise<{ project: Project; app: AndroidApp & { key: { certSha256: string; downloads: number } | null } }> {
    const { project } = await this.access.game(user.id, projectId, "owner", "Only the game's owner can put it on Google Play.");
    if (user.plan === "free") throw new ApiException(403, "plan_no_export", "Exports are on paid plans. Free is for making and playing in the browser.");
    if (!this.android.enabled) throw new ApiException(503, "android_off", "Android builds aren't available on this server yet.");
    const app = await this.prisma.androidApp.findUnique({ where: { projectId }, include: { key: { select: { certSha256: true, downloads: true } } } });
    if (!app) throw notFound("Set up Android for this game first.");
    return { project, app };
  }

  // --- the state ----------------------------------------------------------------------------------

  private genreOf(p: Project): Genre | null {
    return (p.genre ?? p.pickedGenre ?? null) as Genre | null;
  }

  private notesOf(projectId: string): string | null {
    try {
      return readGameFile(projectDir(projectId), "NOTES.md", NOTES_MAX).toString("utf8");
    } catch {
      return null;
    }
  }

  /** The store icon (512×512 32-bit PNG) from the launcher icon's own picture, or null when the game has none. */
  private async iconOf(app: AndroidApp, project: Project): Promise<Buffer | null> {
    const version = project.currentVersion ? await this.prisma.version.findUnique({ where: { projectId_n: { projectId: project.id, n: project.currentVersion } }, select: { buildId: true } }) : null;
    const source = this.android.iconFor(app, projectDir(project.id), version?.buildId ?? "", project.ownerIconPng);
    if (!source) return null;
    try {
      return await storeIconFor(source.png);
    } catch (e) {
      this.log.warn(`play ${project.id}: the icon picture couldn't be read: ${(e as Error).message}`);
      return null;
    }
  }

  private privacyLive(row: PlayListing | null): boolean {
    if (!config.play.privacyPages || !row) return false;
    const p = readProgress(row.progress);
    return p.listing.hostedPrivacy && !!p.listing.developer?.trim() && !!p.listing.email;
  }

  /** Everything the wizard shows (no side effects). */
  async state(user: User, projectId: string): Promise<PlayState> {
    const { project, app } = await this.guard(user, projectId);
    return this.compose(user, project, app);
  }

  private async compose(user: User, project: Project, app: AndroidApp): Promise<PlayState> {
    const projectId = project.id;
    const now = new Date();
    const [androidState, row] = await Promise.all([this.android.state(user, projectId), this.prisma.playListing.findUnique({ where: { projectId } })]);
    const currentVersion = project.currentVersion ?? 0;
    const aabs = androidState.builds.filter((b) => b.format === "aab");
    const aab = aabs.find((b) => b.versionN === currentVersion) ?? null;
    const usable = (b: AndroidBuildView | null) => !!b && b.status === "done" && (!b.expiresAt || Date.parse(b.expiresAt) > now.getTime());
    const olderAab = usable(aab) ? null : (aabs.find((b) => b.versionN < currentVersion && usable(b)) ?? null);
    const inspect = aab && aab.status === "done" ? (((await this.prisma.androidBuild.findUnique({ where: { id: aab.id }, select: { checks: true } }))?.checks ?? null) as Inspect | null) : null;
    const progress = row ? readProgress(row.progress) : emptyProgress();
    const genre = this.genreOf(project);
    const facts: GameFacts = {
      appName: app.appName,
      packageName: app.packageName,
      pitch: project.ownerPitch ?? project.pitch ?? null,
      genre,
      tags: project.tags,
      notes: this.notesOf(projectId),
      orientation: project.orientation,
    };
    const draft = draftsFor(facts, { appName: app.appName, packageName: app.packageName, developer: progress.listing.developer, email: progress.listing.email, date: row?.privacyAt ?? row?.createdAt ?? now });
    const icon = await this.iconOf(app, project);
    const files = storedOf(row?.setFiles ?? null);
    const feature = files.find((f) => f.kind === "feature") ?? null;
    const shots = files.filter((f) => f.kind === "shot").map(toPicture);
    const assets: PlayAssets = {
      status: row?.setStatus ?? "none",
      versionN: row?.setVersionN ?? null,
      orientation: row?.setOrientation ?? null,
      icon: icon ? { name: "icon.png", kind: "icon", width: 512, height: 512, bytes: icon.length, format: "png", alpha: true } : null,
      feature: feature ? toPicture(feature) : null,
      shots: shotsInOrder(shots, progress.shots),
      madeAt: row?.setMadeAt?.toISOString() ?? null,
      ...(row?.setStatus === "failed" && row.setFailMessage ? { failMessage: row.setFailMessage } : {}),
      leftToday: setsLeft(row?.setStarts ?? [], now),
    };
    const privacyLive = this.privacyLive(row);
    const wizard: WizardFacts = {
      app: androidState.app!,
      key: androidState.key,
      currentVersion,
      aab,
      inspect,
      olderAab,
      progress,
      draft,
      assets,
      featureTone: feature && feature.luma !== undefined && feature.chroma !== undefined ? { luma: feature.luma, chroma: feature.chroma } : null,
      privacyLive,
      now,
    };
    const checks = checksOf(wizard);
    return {
      app: androidState.app!,
      key: androidState.key,
      currentVersion,
      aab,
      olderAab,
      steps: stepsOf(wizard, checks),
      progress,
      draft,
      assets,
      rating: ratingFor(genre, project.tags),
      checks,
      testersLink: `https://play.google.com/apps/testing/${app.packageName}`,
      genre,
      privacyPage: config.play.privacyPages ? { url: `${config.siteUrl}/privacy/${projectId}`, live: privacyLive } : null,
    };
  }

  // --- PATCH --------------------------------------------------------------------------------------

  async update(user: User, projectId: string, body: unknown): Promise<PlayState> {
    const { project, app } = await this.guard(user, projectId);
    const row = await this.prisma.playListing.findUnique({ where: { projectId } });
    const current = row ? readProgress(row.progress) : emptyProgress();
    const shotNames = storedOf(row?.setFiles ?? null).filter((f) => f.kind === "shot").map((f) => f.name);
    let next: ReturnType<typeof applyPatch>;
    try {
      next = applyPatch(current, body, { shotNames, privacyPages: config.play.privacyPages, now: new Date() });
    } catch (e) {
      if (e instanceof FieldError) throw badRequest(e.message);
      throw e;
    }
    const progress = next.progress as unknown as Prisma.InputJsonValue;
    const privacyAt = next.privacyChanged ? { privacyAt: new Date() } : {};
    await this.prisma.playListing.upsert({ where: { projectId }, create: { projectId, progress, ...privacyAt }, update: { progress, ...privacyAt } });
    return this.compose(user, project, app);
  }

  // --- the pictures job ---------------------------------------------------------------------------

  /** POST …/play/pictures: the feature graphic and screenshots of the current version (202; the job runs on). */
  async startPictures(user: User, projectId: string): Promise<PlayState> {
    const { project, app } = await this.guard(user, projectId);
    if (!project.currentVersion) throw notFound("There is no version to take pictures of yet.");
    const version = await this.prisma.version.findUnique({ where: { projectId_n: { projectId, n: project.currentVersion } } });
    if (!version) throw notFound("There is no version to take pictures of yet.");
    const dir = projectDir(projectId);
    if (!existsSync(join(dir, ".git"))) throw notFound("This game's files are missing.");
    const row = await this.prisma.playListing.findUnique({ where: { projectId } });
    if (this.running.has(projectId) || row?.setStatus === "making") throw new ApiException(409, "busy", "The store pictures are being made already. One set at a time.");
    const run = this.registry.status(projectId);
    if (run === "running" || run === "queued") throw new ApiException(409, "busy", "This game is being changed right now. Make the pictures when the build is done.");
    const androidGoing = await this.prisma.androidBuild.count({ where: { projectId, status: { in: ["queued", "running", "signing"] } } });
    if (androidGoing || run === "exporting") throw new ApiException(409, "busy", "An Android build of this game is going. Make the pictures when it's done.");
    if (this.registry.tuning(projectId)) throw new ApiException(409, "busy", "This game's numbers are being saved right now. Try again in a moment.");
    const now = new Date();
    if (!setsLeft(row?.setStarts ?? [], now)) throw new ApiException(429, "too_many", "That's 6 picture sets for this game today, the daily limit. Try again tomorrow.");
    const release = this.registry.reserve(projectId, "export", BUSY);
    const setId = `s${now.getTime().toString(36)}${randomBytes(3).toString("hex")}`;
    try {
      const starts = [...(row?.setStarts ?? []).filter((d) => d.getTime() > now.getTime() - 86_400_000), now];
      const making = { setStatus: "making" as const, makingId: setId, makingAt: now, setStarts: starts };
      await this.prisma.playListing.upsert({
        where: { projectId },
        create: { projectId, progress: emptyProgress() as unknown as Prisma.InputJsonValue, ...making },
        update: making,
      });
    } catch (e) {
      release();
      throw e;
    }
    this.log.log(`play ${projectId}: pictures ${setId} of v${version.n} started`);
    this.emit(projectId);
    // The feature graphic carries the icon only when it is the owner's own PNG: one cut from the start screen put a
    // shrunken title panel and Play button on the banner (live check 11-22, Berry Fox).
    const icon = app.iconPng ? await this.iconOf(app, project) : null;
    this.run(project, version.n, version.commit, setId, app.appName, icon, release);
    return this.compose(user, project, app);
  }

  private emit(projectId: string) {
    try {
      this.events.emit(projectId, { type: "play" });
    } catch (e) {
      this.log.error(`event for ${projectId}: ${e}`);
    }
  }

  private run(project: Project, versionN: number, commit: string, setId: string, name: string, icon: Buffer | null, release: () => void) {
    const active: Active = { handle: null, cancelled: false, timedOut: false, finished: Promise.resolve() };
    this.running.set(project.id, active);
    const t0 = Date.now();
    active.finished = this.execute(project, versionN, commit, setId, name, icon, active)
      .catch(async (e) => {
        this.log.error(`play ${project.id} ${setId}: ${(e as Error).stack ?? e}`);
        await this.failSet(project.id, setId, FAIL.other).catch(() => {});
      })
      .finally(() => {
        rmSync(join(projectDir(project.id), "export", "store", setId), { recursive: true, force: true });
        this.running.delete(project.id);
        release();
        this.log.log(`play ${project.id} ${setId}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      });
  }

  /** The set failed: the set before stays, the message says why; announced. Not written once the server is stopping (the
   * next start marks it interrupted) or when the row is gone (the game was deleted). */
  private async failSet(projectId: string, setId: string, message: string) {
    if (this.stopping) return;
    const done = await this.prisma.playListing.updateMany({ where: { projectId, makingId: setId }, data: { setStatus: "failed", setFailMessage: message, makingId: null, makingAt: null } });
    if (done.count) this.emit(projectId);
  }

  private async execute(project: Project, versionN: number, commit: string, setId: string, name: string, icon: Buffer | null, active: Active) {
    const projectId = project.id;
    const dir = projectDir(projectId);
    const logFile = join(config.dataDir, "logs", `play-${projectId}-${setId}.log`);
    const handle = startStoreJob({ dir, setId, commit, orientation: project.orientation, name, genre: this.genreOf(project), icon, logFile });
    active.handle = handle;
    if (active.cancelled) handle.kill();
    const timer = setTimeout(() => {
      active.timedOut = true;
      handle.kill();
    }, config.play.timeoutMin * 60_000);
    const r = await handle.done.finally(() => clearTimeout(timer));
    if (active.cancelled) return this.failSet(projectId, setId, FAIL.stopped);
    if (active.timedOut) return this.failSet(projectId, setId, FAIL.timeout);
    if (r.code !== 0 || !r.store?.ok) {
      let tail = "";
      try {
        tail = readFileSync(logFile, "utf8").slice(-8192);
      } catch {
        // no log
      }
      const message = r.store && !r.store.ok && r.store.error ? r.store.error : GAME_ERROR.test(tail) ? FAIL.game : FAIL.other;
      this.log.log(`play ${projectId} ${setId}: failed (${r.error ?? "no result line"}): ${message}`);
      return this.failSet(projectId, setId, message);
    }
    const line = r.store;
    // Every file read like any file the game folder could hold (no links, a size cap) and checked by its own bytes.
    const made: { name: string; kind: "feature" | "shot"; data: Buffer; start?: boolean }[] = [];
    for (const s of line.shots) made.push({ name: s.name, kind: "shot", data: readGameFile(dir, `export/store/${setId}/${s.name}`, SHOT_MAX_BYTES + 1), start: s.moment === "start" });
    made.push({ name: line.feature.name, kind: "feature", data: readGameFile(dir, `export/store/${setId}/${line.feature.name}`, FEATURE_MAX_BYTES) });
    const files: StoredPicture[] = [];
    for (const m of made) {
      const facts = await pictureFacts(m.data).catch(() => null);
      const problem = facts ? capturedProblem(m.kind, facts, project.orientation) : "A picture came out unreadable, so the set wasn't kept. Try again.";
      if (problem) {
        this.log.warn(`play ${projectId} ${setId}: ${m.name}: ${problem}`);
        return this.failSet(projectId, setId, problem);
      }
      files.push({
        name: m.name,
        kind: m.kind,
        width: facts!.width,
        height: facts!.height,
        bytes: m.data.length,
        format: facts!.format === "jpeg" ? "jpeg" : "png",
        alpha: facts!.alpha,
        ...(m.start ? { start: true } : {}),
        sha256: "",
        path: "",
        ...(m.kind === "feature" ? await pictureTone(m.data) : {}),
      });
    }
    const put: string[] = [];
    try {
      for (let i = 0; i < made.length; i++) {
        const stored = await putPlayFile(projectId, setId, made[i].name, made[i].data);
        put.push(stored.path);
        files[i].path = stored.path;
        files[i].sha256 = stored.sha256;
      }
    } catch (e) {
      this.log.error(`play ${projectId} ${setId}: store: ${e}`);
      await deletePlayFiles(put).catch(() => {});
      return this.failSet(projectId, setId, FAIL.store);
    }
    const before = await this.prisma.playListing.findUnique({ where: { projectId } });
    if (!before || before.makingId !== setId) {
      await deletePlayFiles(put).catch(() => {});
      return;
    }
    const progress = readProgress(before.progress);
    const names = files.filter((f) => f.kind === "shot").map((f) => f.name);
    // A pick of the set before stays only when every name is still there; else the new set's own order.
    if (progress.shots && !progress.shots.every((n) => names.includes(n))) progress.shots = null;
    const updated = await this.prisma.playListing.updateMany({
      where: { projectId, makingId: setId },
      data: {
        setStatus: "done",
        setId,
        setVersionN: versionN,
        setCommit: commit,
        setOrientation: project.orientation,
        setFiles: files as unknown as Prisma.InputJsonValue,
        setMadeAt: new Date(),
        setFailMessage: null,
        makingId: null,
        makingAt: null,
        progress: progress as unknown as Prisma.InputJsonValue,
      },
    });
    if (!updated.count) {
      await deletePlayFiles(put).catch(() => {});
      return;
    }
    await deletePlayFiles(storedOf(before.setFiles).map((f) => f.path).filter(Boolean)).catch((e) => this.log.warn(`play ${projectId}: old set: ${e}`));
    this.log.log(`play ${projectId} ${setId} done: ${names.length} screenshots + feature graphic of v${versionN} (${line.ms} ms capture)`);
    this.emit(projectId);
  }

  /** Stops this game's pictures job, if one runs (before the game is deleted). */
  async cancel(projectId: string): Promise<void> {
    const a = this.running.get(projectId);
    if (!a) return;
    a.cancelled = true;
    a.handle?.kill();
    await a.finished;
  }

  /** The store paths of a game's pictures (read before its rows cascade away). */
  async pathsOf(projectId: string): Promise<string[]> {
    const row = await this.prisma.playListing.findUnique({ where: { projectId }, select: { setFiles: true } });
    return storedOf(row?.setFiles ?? null).map((f) => f.path).filter(Boolean);
  }

  /** A deleted game's pictures, after its rows. */
  async removeFiles(projectId: string, paths: string[]): Promise<void> {
    await removeProjectPlay(projectId, paths).catch((e) => this.log.error(`remove play files ${projectId}: ${e}`));
  }

  // --- downloads ----------------------------------------------------------------------------------

  /** One picture: icon.png (made now), feature.jpg or shot-N.png of the kept set. */
  async file(user: User, projectId: string, name: string): Promise<{ data: Buffer; mime: string; filename: string }> {
    const { project, app } = await this.guard(user, projectId);
    const slug = fileSlug(project.name);
    if (name === "icon.png") {
      const icon = await this.iconOf(app, project);
      if (!icon) throw notFound("This game has no icon picture yet.");
      return { data: icon, mime: "image/png", filename: `${slug}-icon.png` };
    }
    if (!/^(feature\.(jpg|png)|shot-[1-8]\.png)$/.test(name)) throw notFound("There is no such picture.");
    const row = await this.prisma.playListing.findUnique({ where: { projectId }, select: { setFiles: true } });
    const f = storedOf(row?.setFiles ?? null).find((x) => x.name === name);
    if (!f) throw notFound("There is no such picture.");
    const data = await readPlayFile(f.path);
    if (!data) throw notFound("This picture is gone: make the pictures again.");
    return { data, mime: f.format === "jpeg" ? "image/jpeg" : "image/png", filename: `${slug}-${name}` };
  }

  /** listing.zip (decision 9): the pictures and the texts as files, with the Console steps. Never the key. */
  async listingZip(user: User, projectId: string): Promise<{ filename: string; data: Buffer }> {
    const { project, app } = await this.guard(user, projectId);
    const state = await this.compose(user, project, app);
    const slug = fileSlug(project.name);
    const t = effectiveListing(state.progress, state.draft);
    const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n") + "\r\n";
    const entries: { name: string; data: Buffer }[] = [];
    const icon = await this.iconOf(app, project);
    if (icon) entries.push({ name: "icon.png", data: icon });
    const row = await this.prisma.playListing.findUnique({ where: { projectId }, select: { setFiles: true } });
    const files = storedOf(row?.setFiles ?? null);
    const feature = files.find((f) => f.kind === "feature");
    if (feature) {
      const data = await readPlayFile(feature.path);
      if (data) entries.push({ name: feature.name, data });
    }
    const picked = pickedShots(state.assets.shots, state.progress.shots);
    let n = 0;
    for (const s of picked) {
      const f = files.find((x) => x.name === s.name);
      const data = f ? await readPlayFile(f.path) : null;
      if (data) entries.push({ name: `screenshot-${++n}.${f!.format === "jpeg" ? "jpg" : "png"}`, data });
    }
    entries.push(
      { name: "title.txt", data: Buffer.from(crlf(t.title)) },
      { name: "short-description.txt", data: Buffer.from(crlf(t.short)) },
      { name: "full-description.txt", data: Buffer.from(crlf(t.full)) },
      { name: "privacy-policy.txt", data: Buffer.from(crlf(state.draft.privacy)) },
      { name: "README.txt", data: Buffer.from(crlf(this.readme(state, t.category, n, !!feature, !!icon))) },
    );
    return { filename: `${slug}-play-listing.zip`, data: zip(entries) };
  }

  /** README.txt: what is in the zip and where each piece goes in Play Console, in order (R27's section names). */
  private readme(s: PlayState, category: string, shots: number, feature: boolean, icon: boolean): string {
    const closedTest = consoleStepsFor(s.progress).includes("testers");
    const privacy = s.progress.listing.privacyUrl ?? (s.privacyPage?.live ? s.privacyPage.url : "(the address of the page you put privacy-policy.txt on)");
    const lines = [
      `${s.app.appName}: Google Play listing`,
      "",
      "In this folder:",
      ...(icon ? ["  icon.png                 the app icon, 512 x 512"] : []),
      ...(feature ? ["  feature.jpg              the feature graphic, 1024 x 500"] : []),
      ...(shots ? [`  screenshot-1 to -${shots}       phone screenshots, in the order to upload them`] : []),
      "  title.txt, short-description.txt, full-description.txt   the store texts",
      "  privacy-policy.txt       the privacy policy, for a public web page of yours",
      "The Play package (.aab) and the upload key are separate downloads on the game's Android page.",
      "",
      "In Play Console (play.google.com/console), in this order. The section names may move slightly.",
      `1. All apps > Create app. Package name: ${s.app.packageName} (it can't change later). App name: the title.`,
      "   Default language, Game, Free, your contact email, then the declarations.",
      "2. Policy > App content (or Monitor and improve > Policy and programs > App content):",
      `   Privacy policy: ${privacy}`,
      "   Sign-in details (called App access before): all of it is available without special access. Ads: no ads.",
      `   Content rating: answer the questionnaire (likely ${s.rating.likely}).`,
      "   Target audience: 13 and over. Data safety: no data collected or shared.",
      "   Government apps, financial features, health: none.",
      `3. Store settings: category ${category} (Games), and your contact email.`,
      "4. Grow users > Store presence > Store listings: paste the title and the two descriptions, upload the icon,",
      "   the feature graphic and the screenshots.",
      `5. Test and release > Testing > ${closedTest ? "Closed testing" : "Internal or closed testing"}: create a track and a release, upload the .aab.`,
      ...(closedTest
        ? [
            `6. Personal accounts made after 13 November 2023: 12 testers opted in for 14 days in a row before production.`,
            `   Testers join at ${s.testersLink} once the release is published on the track.`,
            "   Recruit 15 to 18, ship an update in the first week, then Dashboard > Apply for production.",
          ]
        : ["6. Release to production when you are ready."]),
    ];
    return lines.join("\n");
  }

  // --- the hosted privacy page ----------------------------------------------------------------------

  /** GET /public/privacy/:projectId (no sign-in): only with PLAY_PRIVACY_PAGES=1 and the owner's page on, with a developer
   * name and an email. Only what the owner typed for it, the app name and the package name. */
  async privacyPage(projectId: string): Promise<PlayPrivacyPage> {
    const gone = () => notFound("There is no privacy page here.");
    if (!config.play.privacyPages || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(projectId)) throw gone();
    const row = await this.prisma.playListing.findUnique({ where: { projectId } });
    if (!row || !this.privacyLive(row)) throw gone();
    const app = await this.prisma.androidApp.findUnique({ where: { projectId }, select: { appName: true, packageName: true } });
    if (!app) throw gone();
    const p = readProgress(row.progress);
    const date = row.privacyAt ?? row.createdAt;
    return {
      appName: app.appName,
      packageName: app.packageName,
      developer: p.listing.developer!.trim(),
      email: p.listing.email!,
      text: privacyText({ appName: app.appName, packageName: app.packageName, developer: p.listing.developer, email: p.listing.email, date }),
      updatedAt: date.toISOString(),
    };
  }
}
