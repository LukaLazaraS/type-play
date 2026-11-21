// The Tune panel (2026-11-22; PLAN.md "Better than the competitors" #6; apps/server/README.md "The Tune panel"): a game's
// tunable numbers, read from its folder's tuning.json, and the player's own numbers kept as a new version with no AI,
// no credits and no message. packages/agent/tools/tuning.mjs holds the file's rules (parse, clamp and snap, the save);
// the save runs it in the game folder: here on this PC, in the runner as the job's own user on the live server (a `tune`
// job: the folder and its .git are the agent's). Then the web build is exported again and published as <id>-v<n>, the
// version written, and the Android builds and the download carry it (they build from the version's commit).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import type { TuneResult, TuningView } from "@typeplay/shared";
import {
  applyValues,
  parseTuning,
  TUNING_FILE,
  TUNING_MAX_BYTES,
  TUNING_MAX_ENTRIES,
  TUNING_NAME,
  type ApplyResult,
  type TunableEntry,
} from "../../../../packages/agent/tools/tuning.mjs";
import { AccessService } from "../access/access.service.js";
import { AssetsService } from "../assets/assets.service.js";
import { ApiException, badRequest, notFound } from "../common/api-error.js";
import { config, ROOT } from "../env.js";
import { readGameFile, readProjectGodot } from "../games/files.js";
import { exportWeb, orientationOf, type ExportHandle } from "../games/godot.js";
import { publishBuild, publishedPoster, trimExport, unpublishBuild } from "../games/publish.js";
import type { Project, User } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma.js";
import { RunRegistry } from "../runs/registry.js";
import { runnerExec } from "../runs/runner-client.js";
import { projectDir, RunsService } from "../runs/runs.service.js";
import { ProjectViews } from "./views.js";

const TUNING_CLI = join(ROOT, "packages/agent/tools/tuning.mjs");
/** The CLI writes two small files and commits them: seconds; a minute is the cap (the runner's job allows two). */
const CLI_MS = 60_000;
const COMMIT = /^[0-9a-f]{40}$/;

/** The PUT body: { values: { name: finite number } }, at most 12 names, each by tuning.json's rule. Checked before
 * anything runs; which names the game has is the file's to say (save). Other fields of the body are ignored. */
export function parseTuneBody(body: unknown): Record<string, number> {
  const values = body && typeof body === "object" && !Array.isArray(body) ? (body as { values?: unknown }).values : undefined;
  if (!values || typeof values !== "object" || Array.isArray(values)) throw badRequest("Send the numbers to keep as values: { name: number }.");
  const names = Object.keys(values);
  if (names.length > TUNING_MAX_ENTRIES) throw badRequest(`A game has at most ${TUNING_MAX_ENTRIES} numbers.`);
  const out: Record<string, number> = {};
  for (const name of names) {
    const x = (values as Record<string, unknown>)[name];
    if (!TUNING_NAME.test(name)) throw badRequest("That number isn't one of this game's. Open the panel again to see its numbers.");
    if (typeof x !== "number" || !Number.isFinite(x)) throw badRequest("Each value must be a number.");
    out[name] = x;
  }
  return out;
}

/** The panel's view of the numbers (the contract's Tunable, field by field). */
export const tuningView = (version: number | null, tunables: TunableEntry[]): TuningView => ({
  version,
  tunables: tunables.map(({ name, label, unit, min, max, step, default: d, value }) => ({ name, label, unit, min, max, step, default: d, value })),
});

/** The CLI's one `@@tune {…}` line among its output; null when it printed none. */
export function tuneLine(stdout: string): ApplyResult | null {
  const line = stdout
    .split(/\r?\n/)
    .reverse()
    .find((l) => l.startsWith("@@tune "));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(7)) as ApplyResult;
  } catch {
    return null;
  }
}

/** A version's numbers kept in memory: GET answers from it while a build or a save changes the folder. */
const VIEWS_MAX = 500;

@Injectable()
export class TuningService implements OnApplicationShutdown {
  private readonly log = new Logger("tuning");
  /** The web exports of saves going on (a shutdown stops them, as runs.service stops a run's). */
  private readonly exports = new Map<string, ExportHandle>();
  /** The last numbers read of each game, by its version: the folder is the agent's or a save's while either works on it. */
  private readonly views = new Map<string, TuningView>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: RunRegistry,
    private readonly runs: RunsService,
    private readonly projectViews: ProjectViews,
    private readonly access: AccessService,
    private readonly assets: AssetsService,
  ) {}

  onApplicationShutdown() {
    for (const e of this.exports.values()) e.kill();
  }

  private remember(id: string, view: TuningView): TuningView {
    this.views.delete(id);
    this.views.set(id, view);
    if (this.views.size > VIEWS_MAX) this.views.delete(this.views.keys().next().value as string);
    return view;
  }

  /** tuning.json's text, a plain file inside the folder (never through a symlink); null when the game has none. */
  private readText(dir: string): string | null {
    try {
      return readGameFile(dir, TUNING_FILE, TUNING_MAX_BYTES).toString("utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  /** GET /projects/:id/tuning: the current version's numbers (anyone in the game); [] when it has none (yet). */
  async view(user: User, id: string): Promise<TuningView> {
    const { project } = await this.access.game(user.id, id, "view");
    if (project.currentVersion == null) return tuningView(null, []);
    const kept = this.views.get(project.id);
    // A build, a save or a dirty folder: the files may be anything but the current version's.
    if (this.registry.status(project.id) === "running" || this.registry.tuning(project.id)) {
      if (kept?.version === project.currentVersion) return kept;
      throw new ApiException(409, "busy", "This game is being changed right now. Its numbers show when that's done.");
    }
    if (project.dirty) {
      await this.runs.settleIfDirty(project.id).catch((e) => {
        this.log.error(`tuning ${id}: folder still dirty: ${e}`);
        throw new ApiException(409, "busy", "This game's files are being put back in order. Try again in a minute.");
      });
    }
    let text: string | null;
    try {
      text = this.readText(projectDir(project.id));
    } catch (e) {
      // The live server: an Android build's job owns the folder while it runs.
      if (kept?.version === project.currentVersion) return kept;
      this.log.warn(`tuning ${id}: ${e}`);
      throw new ApiException(409, "busy", "This game's files are busy right now. Try again in a minute.");
    }
    return this.remember(project.id, tuningView(project.currentVersion, text === null ? [] : parseTuning(text).tunables));
  }

  /** The 409 a save gets when something else holds the game, in the Tune panel's words. */
  private hold(id: string): () => void {
    try {
      return this.registry.reserve(id, "tune");
    } catch (e) {
      if (!(e instanceof ApiException) || e.code !== "busy") throw e;
      if (this.registry.tuning(id)) throw e; // "This game's numbers are being saved right now. Try again in a moment."
      const status = this.registry.status(id);
      throw new ApiException(
        409,
        "busy",
        status === "exporting"
          ? "This game is being built for Android right now (a few minutes). Keep your numbers when it's done."
          : status === "queued"
            ? "This game's last change is waiting for its turn to be built. Keep your numbers when it's done."
            : status === "running"
              ? "This game is being changed right now. Keep your numbers when the build is done."
              : "This game is being changed right now. Try again in a moment.",
      );
    }
  }

  /**
   * PUT /projects/:id/tuning: the player's numbers kept (anyone who builds the game: its owner and its members). Clamped
   * and snapped by the file's rules; no number changed: no version. Otherwise a new version labelled "Tuned: …", its
   * web build exported and published, with no AI, no credits, no ledger row and no message.
   */
  async save(user: User, id: string, body: unknown): Promise<TuneResult> {
    const { project } = await this.access.game(user.id, id, "edit");
    const values = parseTuneBody(body);
    if (project.currentVersion == null) throw badRequest("There is no game to tune yet: build it first.");
    const release = this.hold(project.id);
    let tuning: TuningView;
    try {
      tuning = await this.saveHeld(project, values);
    } finally {
      release();
    }
    return { project: await this.projectViews.full(project.id, user.id), tuning };
  }

  private async saveHeld(held: Project, values: Record<string, number>): Promise<TuningView> {
    const id = held.id;
    const dir = projectDir(id);
    if (!existsSync(join(dir, ".git"))) throw notFound("This game's files are missing.");
    // A folder a failed run (or a save the server stopped) left behind: back at the current version first.
    await this.runs.settleIfDirty(id).catch((e) => {
      this.log.error(`tune ${id}: folder still dirty: ${e}`);
      throw new ApiException(409, "busy", "This game's files are being put back in order. Try again in a minute.");
    });
    // Read again now that the game is ours: a build may have ended since the access check.
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id }, include: { owner: { select: { plan: true } } } });
    const n0 = project.currentVersion;
    if (n0 == null) throw badRequest("There is no game to tune yet: build it first.");
    const current = await this.prisma.version.findUniqueOrThrow({ where: { projectId_n: { projectId: id, n: n0 } } });
    const text = this.readText(dir);
    if (text === null) throw badRequest("This game has no numbers to tune yet. Ask the AI for any change, and it adds them.");
    // The same rules as the CLI's, here first: a bad request is answered without touching the folder.
    const dry = applyValues(text, values);
    if (dry.errors.length) {
      if (dry.errors[0].startsWith("the game's tuning.json is not valid")) {
        this.log.warn(`tune ${id}: ${dry.errors.slice(1, 4).join("; ")}`);
        throw badRequest("This game's numbers file has a mistake, so they can't be kept. Ask the AI in the chat to fix the game's numbers.");
      }
      throw badRequest("This game's numbers changed since the panel opened. Open it again to see them.");
    }
    if (!dry.text) return this.remember(id, tuningView(n0, dry.tunables)); // no number changed: no version

    const t0 = Date.now();
    // From here the folder moves ahead of the database: a server that stops meanwhile leaves the game dirty, and the next
    // run, download or save puts the folder back at the current version first (as after a failed run's reset).
    await this.prisma.project.update({ where: { id }, data: { dirty: true, updatedAt: project.updatedAt } });
    let published: string | null = null;
    let made: { n: number; buildId: string; commit: string; tunables: TunableEntry[]; label: string };
    try {
      const r = await this.applyIn(id, dir, values);
      if (!r.ok) throw new Error(`tuning.mjs: ${r.errors.join("; ")}`);
      if (!r.changed) {
        await this.prisma.project.update({ where: { id }, data: { dirty: false, updatedAt: project.updatedAt } });
        return this.remember(id, tuningView(n0, r.tunables));
      }
      if (!COMMIT.test(r.commit)) throw new Error(`tuning.mjs: no commit (${r.commit})`);
      const exported = exportWeb(dir);
      this.exports.set(id, exported);
      const fresh = await exported.done.finally(() => this.exports.delete(id));
      if (!fresh) throw new Error("the web export failed");
      const last = await this.prisma.version.findFirst({ where: { projectId: id }, orderBy: { n: "desc" } });
      const n = (last?.n ?? 0) + 1;
      const buildId = `${id}-v${n}`;
      // The name and screens are the version before's (a tune changes tuning.json and NOTES.md only); the Free plan's
      // mark by the owner's plan now, as for every build; the poster the version before's own.
      const posterPng = current.poster ? await publishedPoster(current.buildId) : null;
      published = buildId;
      const { poster } = await publishBuild({
        buildId,
        dir,
        name: project.name,
        orientation: orientationOf(readProjectGodot(dir)),
        badge: project.owner.plan === "free",
        posterPng,
      });
      await this.prisma.$transaction([
        this.prisma.version.create({ data: { projectId: id, n, label: r.label, buildId, commit: r.commit, poster } }),
        this.prisma.project.update({ where: { id }, data: { currentVersion: n, dirty: false } }),
      ]);
      published = null;
      made = { n, buildId, commit: r.commit, tunables: r.tunables, label: r.label };
    } catch (e) {
      this.log.error(`tune ${id}: ${(e as Error).stack ?? e}`);
      if (published) await unpublishBuild(published).catch((e2) => this.log.error(`unpublish ${published}: ${e2}`));
      // The folder back at the version the database knows; when that fails too, the game stays dirty for the next one.
      await this.runs.settleIfDirty(id).catch((e2) => this.log.error(`tune ${id}: reset failed, left dirty: ${e2}`));
      throw new ApiException(500, "server_error", "Your numbers couldn't be kept this time, so the game is unchanged. Try again.");
    }
    // The version is in: its Assets tab list (never throws), and the engine files the export wrote beside the pack go.
    await this.assets.afterTune(id, made.buildId, made.commit, current.buildId);
    trimExport(dir);
    this.log.log(`tune ${id}: v${made.n} "${made.label}" in ${((Date.now() - t0) / 1000).toFixed(1)} s, no credits`);
    return this.remember(id, tuningView(made.n, made.tunables));
  }

  /** tools/tuning.mjs apply in the game folder: on the live server a runner `tune` job (as the job's user), here a child. */
  private async applyIn(id: string, dir: string, values: Record<string, number>): Promise<ApplyResult> {
    const json = JSON.stringify(values);
    let stdout: string;
    if (config.runnerSocket) {
      const r = await runnerExec({ kind: "tune", project: id, args: ["--values", json] });
      stdout = r.stdout;
      if (r.code === null) throw new Error(`the runner's tune job: ${r.error ?? "stopped"} ${r.stderr.trim().slice(0, 300)}`);
    } else {
      stdout = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [TUNING_CLI, "apply", "--values", json], { cwd: dir, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        let err = "";
        child.stdout.on("data", (d) => (out = (out + d).slice(-64_000)));
        child.stderr.on("data", (d) => (err = (err + d).slice(-4_000)));
        const timer = setTimeout(() => child.kill(), CLI_MS);
        child.on("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          if (code === null) reject(new Error(`tuning.mjs was stopped ${err.trim().slice(0, 300)}`));
          else resolve(out);
        });
      });
    }
    const r = tuneLine(stdout);
    if (!r) throw new Error(`tuning.mjs printed no @@tune line: ${stdout.trim().slice(-300)}`);
    return r;
  }
}
