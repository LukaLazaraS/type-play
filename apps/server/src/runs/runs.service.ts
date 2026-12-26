// Runs the game agent for a message and turns the result into a version, a charge and events.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import type { Effort, GameTag, Genre, ModelChoice, Platform, PlanId, RunEvent } from "@typeplay/shared";
import { AssetsService } from "../assets/assets.service.js";
import type { RunImage } from "../attachments/attachments.service.js";
import { prepareRunImages } from "../attachments/store.js";
import { cappedCharge, creditsForUsd, fromTenths, planModels, runLimitUsd, toTenths } from "../credits/credits.js";
import { CreditsService, type CreditHold } from "../credits/credits.service.js";
import { LedgerService, TX_OPTIONS, type Tx } from "../credits/ledger.service.js";
import { config } from "../env.js";
import { EventBus } from "../events/event-bus.js";
import { genreIn, genreOf } from "../gallery/gallery.service.js";
import { headOf, settleFolder } from "../games/git.js";
import { readPlatformWord, readProjectGodot } from "../games/files.js";
import { readPitch } from "../games/pitch.js";
import { exportWeb, gameNameOf, orientationOf, platformOf } from "../games/godot.js";
import { publishBuild, publishIcon, trimExport, unpublishBuild } from "../games/publish.js";
import type { Message, Plan, Prisma, Version } from "../generated/prisma/client.js";
import { HqAlert } from "../notify/hq-alert.js";
import { noticeOf, type EndWhy } from "../notify/notices.js";
import { PushService } from "../notify/push.service.js";
import { PrismaService } from "../prisma.js";
import { questionsOf } from "../projects/questions.js";
import { ProjectViews, toMessage, toVersion, WITH_AUTHOR } from "../projects/views.js";
import { MODEL_FLAG, runAgent, sweep, type AgentResult } from "./agent.js";
import { KILL_TRIP, KILL_WINDOW_MS, KillBreaker } from "./breaker.js";
import { coreBuildId, earlyDirOf, removeEarly, type Core, type PublishedCore } from "./early.js";
import { runFakeAgent } from "./fake-agent.js";
import { KeyProxy, type RunLimit } from "./key-proxy.js";
import { RunRegistry, type ActiveRun } from "./registry.js";
import { PAUSED_LINE, SpendGuard } from "./spend-guard.js";
import { STOPPED_TEXT, stoppedText, stoppedWithGame } from "./stopped.js";

export const projectDir = (projectId: string) => join(config.dataDir, "projects", projectId);

export interface StartRun {
  projectId: string;
  /** Who pays: the game's owner (access.service `payerOf`), charged and held for under their plan. */
  userId: string;
  /** Who asked for it (pair developing: the owner, or a member of the game): told when it ends. Left out: `userId`. */
  senderId?: string;
  messageId: string;
  kind: "new" | "edit";
  prompt: string;
  model: ModelChoice;
  effort: Effort;
  /** A first build: the screens the player picked (null: the agent picks one shape). A change keeps the game's own. */
  platform?: Platform | null;
  /** A first build: the genre the player picked (null: the agent picks one from the idea) and the tags. A change keeps the
   * game's own (its folder's GENRE and TAGS). */
  genre?: Genre | null;
  tags?: GameTag[];
  /** The pictures the player's message carries (attachments/), in their order: references for the AI, or art when asked. */
  images?: RunImage[];
  /** Questions before the build (2026-11-04): the AI may ask first (the player's "Ask me first"); the prompt ends with the
   * player's answers to questions asked before (it never asks again); a change answering them on the same AI skips the
   * size check (it ran with the questions). `label`: such a build's version label, in the player's words. */
  ask?: boolean;
  answered?: boolean;
  sized?: boolean;
  label?: string | null;
  /** TypePlay's own change to the game (`admin run`, 2026-11-07): free (nothing held or charged, nothing counted by the
   * Free kill switch), its messages by the TypePlay account; run.mjs --maintenance. */
  maintenance?: boolean;
  /** The credits held for this run (credits.service `assertCanRun`); released when it ends. */
  hold: CreditHold | null;
  /** When it started, as its message's `startedAt` says (after its time in line, if it waited). */
  startedAt: Date;
  /** A retry after our server killed the first attempt (2026-12-04): 2, why, and what the killed attempt cost us. */
  attempt?: number;
  retryWhy?: RetryWhy;
  priorCostUsd?: number;
}

export const FAILED_TEXT = {
  new: "I couldn't build that game this time. Nothing was charged. Try again, maybe in other words.",
  edit: "I couldn't get that change working, so your game is unchanged. Nothing was charged. Try again, maybe in other words.",
  refused: "I can't make that one. Try a different idea. Nothing was charged.",
  cancelled: STOPPED_TEXT.edit,
  timedOut: "This took too long, so I stopped it. Your game is unchanged, and nothing was charged.",
  /** The same for a first build (as `limitNew`): there is no game yet that could be unchanged. */
  timedOutNew: "This took too long, so I stopped it. Nothing was charged.",
  interrupted: "Something went wrong on our side, so this stopped. Please try again.",
  dirty: "Something went wrong on our side, so nothing was built. Please try again in a minute.",
  /** The Anthropic account is out of money (spend-guard.ts): every running build stops. */
  paused: PAUSED_LINE,
  /** Our server killed every attempt (out of memory, the runner lost; MAX_ATTEMPTS, `retry`), or killed it while the
   * retries' breaker was open (breaker.ts): nothing charged. Plain and short (Luka, 2026-12-05): nothing technical, and no
   * "nothing was charged" (the chat's line under it says "Didn't work, not charged", ChatLog.tsx). */
  busy: "Something went wrong on our side. Please try again in a few minutes.",
  /** The run reached its credit limit (key-proxy.ts `maxUsd`): stopped, the game unchanged, the work it did charged. */
  limit: "This run reached its credit limit, so I stopped it. Your game is unchanged; the work it did was charged. Try a smaller step, or add credits.",
  limitNew: "This run reached its credit limit, so I stopped it. The work it did was charged. Try a smaller game, or add credits.",
};

/** A first build that ended after its playable core was the player's (2026-12-26, `publishCore`): the game is theirs, so
 * these answers are finished ones, in the same plain words. A Stop's own is stopped.ts `stoppedWithGame`. */
export const CORE_TEXT = {
  /** A later step that failed the check, a crash, a timeout, a refusal, our server's kill or restart. */
  kept: "Your game is ready to play. The last improvements didn't make it in, so tell me what you'd like better.",
  /** The same when the agent finished and has its own words about the game: this goes after them. */
  same: "The last improvements I tried didn't work out, so this is the game you could already play.",
  limit: "This run reached its credit limit, so I stopped it here. Your game is yours to play; the work it did was charged.",
};

/**
 * A build our server killed goes back to the front of the line, at most twice (2026-12-04, Luka 2026-12-05;
 * docs/research/build-capacity-2026-11-07.md section 4; apps/server/README.md "The build queue"): the chat's line while it
 * starts again, the same plain words whatever happened and for a new game or a change (nothing technical reaches the player). Only the attempt that
 * delivers is charged. `oom`: the kernel killed the job for memory, or another SIGKILL we didn't send; `runner`: the runner
 * crashed or restarted under it; `restart`: our API restarted (a deploy) in the middle of it. For our logs only.
 */
export type RetryWhy = "oom" | "runner" | "restart";
export const RETRY_TEXT = "This is taking a little longer than usual.";
/** The longest a build goes: the first attempt and two retries (GitLab's maximum for runner failures), never more. */
export const MAX_ATTEMPTS = 3;
/** The retry's line stays in the chat this long before the new attempt's own progress lines take over. */
const RETRY_LINE_MS = 8_000;

/** What a build was started with (Message.runSpec), so a restart can put it back in the line (`recoverInterrupted`). */
interface RunSpec {
  kind: "new" | "edit";
  prompt: string;
  userId: string;
  platform: Platform | null;
  genre: Genre | null;
  tags: string[];
  images: string[];
  ask: boolean;
  answered: boolean;
  sized: boolean;
  label: string | null;
  maintenance: boolean;
  holdTenths: number;
  retryWhy?: RetryWhy;
  /** What the attempts our server killed cost us (the daily health report's "we paid"). */
  absorbedUsd?: number;
  /** The playable core the player has already (`publishCore`): what a restart ends the build with, and charges. */
  core?: PublishedCore;
}

/** A Stop that landed after the agent had finished but before the version was saved: charged as any Stop (`stopUsd`). */
class CancelledLate extends Error {
  constructor() {
    super("cancelled after the agent finished");
  }
}

/** How a build that has its core (`publishCore`) ends without a finished one (`endOnCore`). */
interface CoreEnd {
  projectId: string;
  messageId: string;
  /** Who pays, and who is told (null: nobody). */
  userId: string;
  senderId: string | null;
  core: PublishedCore;
  model: ModelChoice;
  holdCredits: number | null;
  /** What it costs the player, dollars; null: nothing (out of API money). */
  usd: number | null;
  text: (credits: number, paid: boolean) => string;
  /** Our accounting: what the message cost us in all, and what of it the Free kill switch hasn't counted yet. */
  costUsd: number;
  metered?: number | null;
  freeUsd: number;
  /** It ended with nothing charged and not by our fault: the account's own day (`addFreeFailed`). */
  ownDay: boolean;
  stopped: boolean;
  /** Null: when it ended isn't known (a server that went down). */
  finishedAt: Date | null;
}

const NO_RESULT: AgentResult = { ok: false, costUsd: 0, messageCostUsd: 0, chargeUsd: 0 };

type Costs = Pick<AgentResult, "costUsd" | "messageCostUsd" | "suggestionsCostUsd" | "pitchCostUsd" | "iconCostUsd" | "classifyCostUsd" | "sizeCheckCostUsd" | "askCostUsd">;
/**
 * The run's AI calls beside the agent's own work, each a part of the answer's charge (Luka, 10-24 and 10-29: every AI
 * call a player causes is theirs): the player-message rewrite, the next-step ideas, the game's public line (2026-11-20),
 * a new game's genre and size call, a change's size check, and the questions call before a build (2026-11-04).
 */
export const sideUsd = (r: Costs) =>
  r.messageCostUsd + (r.suggestionsCostUsd ?? 0) + (r.pitchCostUsd ?? 0) + (r.iconCostUsd ?? 0) + (r.classifyCostUsd ?? 0) + (r.sizeCheckCostUsd ?? 0) + (r.askCostUsd ?? 0);

/**
 * What a run cost us in AI, for the Free kill switch: what the agent reported, or what the key proxy metered when that is
 * more (live server). A Stop, a timeout or a crash leaves the agent without its record ($0 reported) though the model was
 * paid for, and model calls the agent's shell makes on its own are only in the meter (security review 10-20).
 */
export const aiSpentUsd = (result: Costs, metered: number | null) => Math.max(result.costUsd + sideUsd(result), metered ?? 0);

/**
 * What a stopped run used, for the player's charge on a paid plan (docs/pricing.md, 2026-12-26). One whose agent had
 * finished costs what its finished answer would have, never more; one cut off, all it is known to have used.
 */
export const stopUsd = (result: Costs & Pick<AgentResult, "ok" | "tooBig" | "asked" | "chargeUsd">, metered: number | null) =>
  result.ok || result.tooBig || result.asked ? Math.max((result.chargeUsd ?? result.costUsd) + sideUsd(result), metered ?? 0) : aiSpentUsd(result, metered);

/**
 * The AI a size-check stop offers instead (packages/agent/tools/size-check.mjs): the next one up from Fast or Smart that
 * the plan the run started on has; none on Free, and none for Best, which is never checked.
 */
export function biggerModel(model: ModelChoice, plan: Plan | null): ModelChoice | null {
  const next: ModelChoice | null = model === "fast" ? "smart" : model === "smart" ? "best" : null;
  return next && planModels((plan ?? "free") as PlanId).includes(next) ? next : null;
}
/** When the folder can't be reset: wait this long between tries, then give up and mark it dirty. */
const SETTLE_RETRY_MS = [2_000, 10_000, 30_000];

/** A finished game's first build (`-v0`, `publishCore`) stays on the games origin this long after its build ended, for the
 * player still in it; looked for this often. */
const CORE_STAYS_MS = 24 * 3_600_000;
const SWEEP_EVERY_MS = 6 * 3_600_000;

/** A build's last event on its game's stream. */
type EndEvent = Extract<RunEvent, { type: "done" | "failed" }>;

/** What `ended` needs about a build that ended: its answer as written, and how it ended. */
export interface Ended {
  /** Who is told: the one who asked for the build (pair developing: the owner, or a member); null: nobody (an account
   * closed since). */
  userId: string | null;
  projectId: string;
  /** The answer's row as the end wrote it (status, text, version, the bigger AI). */
  message: Message;
  why: EndWhy;
  /** The game had no version before this build. */
  first: boolean;
  /** The game's stream event, made here (its summary and the credits are read for it); none at a start, nobody listens. */
  event?: () => Promise<EndEvent>;
}

@Injectable()
export class RunsService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("runs");
  /** The server is stopping: a run it stops is left "running" for the next start to mark interrupted and tell the player. */
  private stopping = false;
  /** Retries off after KILL_TRIP kills in KILL_WINDOW_MS, until a run finishes cleanly (breaker.ts). */
  readonly breaker = new KillBreaker();
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: RunRegistry,
    private readonly events: EventBus,
    private readonly views: ProjectViews,
    private readonly credits: CreditsService,
    private readonly ledger: LedgerService,
    private readonly keyProxy: KeyProxy,
    private readonly push: PushService,
    private readonly assets: AssetsService,
    private readonly spend: SpendGuard,
    private readonly hq: HqAlert,
  ) {
    spend.onTrip(() => this.stopForPause());
  }

  /** The Anthropic account is out of money: every build whose agent is still working stops now; each fails with
   * FAILED_TEXT.paused and nothing charged. A build already past its agent (exporting) needs no model and finishes. */
  private stopForPause() {
    for (const run of this.registry.active.values()) {
      if (run.paused || run.cancelled) continue;
      run.paused = true;
      run.handle?.kill();
    }
  }

  onModuleInit() {
    this.log.log(config.agentFake ? "AGENT_FAKE=1: runs are simulated" : `game agent: ${config.agentRunner}`);
  }

  /**
   * Runs left "running" by a server that stopped mid-run (a deploy, a crash): the folder reset, then back to the front of
   * the line (2026-12-04: the attempt that delivers is the one charged), or, on its last attempt (MAX_ATTEMPTS) or with
   * nothing to start it again from (older rows), failed with nothing charged and the player told. One whose playable core is
   * the player's already ends with it instead, never built again (`endOnCore`). queue.service's start calls this before it reads
   * the line.
   */
  async recoverInterrupted() {
    const stale = await this.prisma.message.findMany({ where: { status: "running" }, include: { project: true } });
    let back = 0;
    for (const m of stale) {
      removeEarly(m.projectId);
      // On this PC `node --watch` (npm run dev) ends the old server without its shutdown hook, so the
      // old run's agent, Godot and browser may still be on the folder: stop them before resetting it.
      if (process.platform === "win32" && !config.agentFake) sweep(projectDir(m.projectId));
      await this.settleOrMark(m.projectId, m.project.currentVersion);
      const spec = m.runSpec as RunSpec | null;
      if (spec?.core && m.model) {
        const { core } = spec;
        await this.endOnCore({
          projectId: m.projectId,
          messageId: m.id,
          userId: spec.userId,
          senderId: m.authorId,
          core,
          model: m.model,
          holdCredits: spec.holdTenths ? fromTenths(spec.holdTenths) : null,
          usd: core.workUsd,
          text: () => CORE_TEXT.kept,
          costUsd: Number(m.costUsd ?? 0) + (core.counted ? 0 : core.usd),
          freeUsd: core.counted ? 0 : core.usd,
          ownDay: false,
          stopped: false,
          finishedAt: null,
        });
        this.log.warn(`run ${m.projectId}: interrupted by a restart after its core was out: ended with that game`);
        back++;
        continue;
      }
      if (m.attempt < MAX_ATTEMPTS && spec?.prompt && m.model) {
        const now = new Date();
        await this.prisma.$transaction([
          this.prisma.queuedRun.create({ data: this.rowOf(m.id, m.projectId, spec, m.plan, now) }),
          this.prisma.message.update({ where: { id: m.id }, data: { status: "queued", attempt: m.attempt + 1, runSpec: { ...spec, retryWhy: "restart", absorbedUsd: Number(m.costUsd ?? 0) } } }),
        ]);
        this.log.warn(`run ${m.projectId}: interrupted by a restart, back at the front of the line (attempt ${m.attempt + 1})`);
        back++;
        continue;
      }
      // No finishedAt: when it really ended (the server going down) isn't known, and the chat's answer shows no build time
      // rather than one that counts the time the server was down.
      const message = await this.prisma.message.update({ where: { id: m.id }, data: { status: "failed", text: FAILED_TEXT.interrupted, credits: 0 } });
      await this.ended({ userId: m.authorId, projectId: m.projectId, message, why: "interrupted", first: m.project.currentVersion == null });
    }
    if (stale.length > back) this.log.warn(`marked ${stale.length - back} interrupted run(s) as failed`);
    const clear = () => void this.sweepCores().catch((e) => this.log.error(`sweep cores: ${e}`));
    clear();
    this.sweepTimer = setInterval(clear, SWEEP_EVERY_MS);
    this.sweepTimer.unref();
  }

  /**
   * The builds of playable cores whose finished game took their place a day ago (or whose finished game couldn't be saved): off
   * the games origin. The player still in one had it cached or has left; one that is some version's build stays.
   */
  async sweepCores(now = new Date()) {
    const before = new Date(now.getTime() - CORE_STAYS_MS);
    const rows = await this.prisma.message.findMany({
      where: {
        status: { notIn: ["running", "queued"] },
        runSpec: { path: ["core", "swept"], equals: false },
        OR: [{ finishedAt: { lt: before } }, { finishedAt: null, createdAt: { lt: before } }],
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, projectId: true, runSpec: true },
    });
    let cleared = 0;
    for (const m of rows) {
      try {
        const used = new Set((await this.prisma.version.findMany({ where: { projectId: m.projectId }, select: { buildId: true } })).map((v) => v.buildId));
        const spec = m.runSpec as unknown as RunSpec;
        for (const id of [coreBuildId(m.projectId), `${m.projectId}-v1`]) if (!used.has(id)) await unpublishBuild(id);
        await this.prisma.message.update({ where: { id: m.id }, data: { runSpec: { ...spec, core: { ...spec.core!, swept: true } } } });
        cleared++;
      } catch (e) {
        this.log.error(`sweep cores: ${m.projectId} left for the next sweep: ${e}`); // the others still go
      }
    }
    if (cleared) this.log.log(`${cleared} playable core(s) of finished builds cleared`);
  }

  /** The QueuedRun row that puts a killed build back at the front of the line (its turn now; `front` comes from its
   * message's attempt). */
  private rowOf(messageId: string, projectId: string, spec: RunSpec, plan: Plan | null, now: Date) {
    return {
      messageId,
      projectId,
      userId: spec.userId,
      kind: spec.kind,
      prompt: spec.prompt,
      platform: spec.platform,
      genre: spec.genre,
      tags: spec.tags,
      images: spec.images,
      ask: spec.ask,
      answered: spec.answered,
      sized: spec.sized,
      label: spec.label,
      maintenance: spec.maintenance,
      lane: plan === "free" ? ("free" as const) : ("paid" as const),
      queuedAt: now,
      turnAt: now,
      holdTenths: spec.holdTenths,
    };
  }

  /** What `recoverInterrupted` and `retry` start a build again from (Message.runSpec). */
  private specOf(run: ActiveRun): RunSpec {
    return {
      kind: run.kind,
      prompt: run.prompt,
      userId: run.userId,
      platform: run.platform ?? null,
      genre: run.genre ?? null,
      tags: run.tags ?? [],
      images: (run.images ?? []).map((i) => i.id),
      ask: !!run.ask,
      answered: !!run.answered,
      sized: !!run.sized,
      label: run.label ?? null,
      maintenance: !!run.maintenance,
      holdTenths: run.hold ? toTenths(run.hold.credits) : 0,
      ...(run.priorCostUsd ? { absorbedUsd: run.priorCostUsd } : {}),
    };
  }

  /**
   * Our server killed the run (the kernel's OOM killer, the runner lost: never a failed check, a refusal, a Stop, the run
   * timeout or a request too big, which `execute` never sends here). The folder goes back to the last version, as for any
   * failure; then the build goes back to the FRONT of the line with its hold, and its message says queued again (the next
   * attempt), waiting there for a free run slot like any build (and, at its check, for a browser slot: web.mjs). Nothing is
   * charged for it: the attempt that delivers is charged for its own work only (its own agent record and its own key-proxy
   * token). The third kill (MAX_ATTEMPTS), or any kill while the breaker is open (KILL_TRIP kills in KILL_WINDOW_MS,
   * breaker.ts; HQ told once), ends it: FAILED_TEXT.busy, nothing charged.
   */
  private async retry(run: ActiveRun, result: AgentResult, metered: number | null, why: RetryWhy) {
    const spent = aiSpentUsd(result, metered);
    const m = await this.prisma.message.findUniqueOrThrow({ where: { id: run.messageId }, select: { attempt: true, plan: true } });
    if (this.breaker.kill()) {
      void this.hq.send(
        `TypePlay builds: ${KILL_TRIP} runs killed by our server within ${KILL_WINDOW_MS / 60_000} min (out of memory or the runner lost): automatic retries are off until a build finishes cleanly; the killed builds end with "try again in a few minutes", nothing charged.`,
      );
      this.log.warn(`retries off: ${this.breaker.recent()} runs killed by our server within ${KILL_WINDOW_MS / 60_000} min`);
    }
    // The player has the game's playable core already (`publishCore`): it ends with that one, never built again.
    if (run.core) return this.fail(run, result, metered);
    if (m.attempt >= MAX_ATTEMPTS || this.breaker.open) {
      this.log.warn(`run ${run.projectId}: killed by our server (${why}): given up after ${m.attempt} attempt(s)${this.breaker.open ? " (retries off)" : ""}`);
      return this.fail(run, result, metered, "busy");
    }
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: run.projectId } });
    await this.settleOrMark(run.projectId, project.currentVersion);
    if (this.stopping || run.cancelled) return this.fail(run, result, metered);
    // The AI the killed attempt used was paid for: it counts for the Free kill switch, as a failed run's does.
    if (m.plan === "free" && !run.maintenance) await this.ledger.addFreeSpend(this.prisma, spent).catch((e) => this.log.error(`free spend ${run.projectId}: ${e}`));
    const now = new Date();
    const spec = { ...this.specOf(run), retryWhy: why };
    const row = this.rowOf(run.messageId, run.projectId, spec, m.plan, now);
    await this.prisma.$transaction([
      this.prisma.queuedRun.create({ data: row }),
      this.prisma.message.update({
        where: { id: run.messageId },
        data: { status: "queued", attempt: m.attempt + 1, runSpec: { ...spec, absorbedUsd: (run.priorCostUsd ?? 0) + spent }, costUsd: (run.priorCostUsd ?? 0) + spent, meteredUsd: metered },
      }),
    ]);
    const hold = run.hold;
    run.hold = null; // the queue keeps it now: start()'s finally must not release it
    this.registry.requeue(
      { projectId: run.projectId, messageId: run.messageId, userId: run.userId, senderId: run.senderId, kind: run.kind, model: run.model, effort: run.effort, lane: row.lane, queuedAt: now.getTime(), turnAt: now.getTime() },
      hold,
    );
    this.log.warn(`run ${run.projectId}: killed by our server (${why}), back at the front of the line (attempt ${m.attempt + 1}); $${spent.toFixed(3)} of AI not charged`);
  }

  /** On shutdown, stop every run (its process tree, and a re-export going on). */
  onApplicationShutdown() {
    this.stopping = true;
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    for (const run of this.registry.active.values()) {
      run.cancelled = true;
      run.handle?.kill();
      run.export?.kill();
    }
  }

  /** Starts the run; the project is in `active` when this returns. */
  start(s: StartRun) {
    const { startedAt, senderId, ...rest } = s;
    const run: ActiveRun = {
      ...rest,
      senderId: senderId ?? s.userId,
      startedAt: startedAt.getTime(),
      handle: null,
      export: null,
      cancelled: false,
      timedOut: false,
      lastProgress: null,
      finished: Promise.resolve(),
    };
    this.registry.active.set(s.projectId, run);
    this.events.emit(s.projectId, { type: "started", messageId: s.messageId, model: s.model, effort: s.effort, startedAt: startedAt.toISOString() });
    if ((s.attempt ?? 1) > 1) {
      // A retry: the chat says it starts again, in plain words (RETRY_TEXT), and a page that opens now hears it too.
      const e = { type: "progress" as const, messageId: s.messageId, text: RETRY_TEXT, at: startedAt.toISOString() };
      run.lastProgress = e;
      this.events.emit(s.projectId, e);
    }
    run.finished = this.execute(run)
      .catch(async (e) => {
        this.log.error(`run ${s.projectId}: ${(e as Error).stack ?? e}`);
        await this.fail(run, NO_RESULT).catch((e2) => this.log.error(`fail ${s.projectId}: ${e2}`));
      })
      .finally(() => {
        run.hold?.release();
        if (run.kind === "new") removeEarly(s.projectId);
        if (this.registry.active.get(s.projectId) === run) this.registry.active.delete(s.projectId);
        this.registry.free(); // a builder is free: the next build in line starts
      });
  }


  /** Stops the project's run, if any, and waits until the game is back at its last version. */
  async cancel(projectId: string) {
    const run = this.registry.active.get(projectId);
    if (!run) return;
    run.cancelled = true;
    run.handle?.kill();
    run.export?.kill();
    await run.finished;
  }

  /**
   * The one place a build's end goes out (notifications, 2026-10-29): its game's stream (the game page, BuildPill), then,
   * unless the player stopped it, the account's notice: on the account's stream (every other page of the site, the tab's
   * title and icon) and to its devices with notifications on (Web Push). Every end comes here: a run's (succeed,
   * stopTooBig, stopAsked, fail), a build that left the queue without starting (queue.service.ts), and those a restart
   * interrupted.
   * Never throws: the rows are written by now, and what can't be said is logged (a reload shows it).
   */
  async ended(e: Ended): Promise<void> {
    void this.spend.checkMonth(); // the month's API spend against the $300 warning (at most every 5 minutes)
    let name: string | null = null;
    if (e.event) {
      try {
        const event = await e.event();
        name = event.project.name;
        this.events.emit(e.projectId, event);
      } catch (err) {
        this.log.error(`end event ${e.projectId}: ${err}`);
      }
    }
    if (e.why !== "stopped") await this.tell({ ...e, why: e.why }, name);
  }

  /** The notice half of `ended` (the site's stream and the account's devices); alone, at a first build's playable core. Never throws. */
  private async tell(e: Pick<Ended, "userId" | "projectId" | "message" | "first"> & { why: Exclude<EndWhy, "stopped"> }, known: string | null = null): Promise<void> {
    if (!e.userId) return;
    const told = e.userId;
    try {
      const name = known ?? (await this.prisma.project.findUnique({ where: { id: e.projectId }, select: { name: true } }))?.name ?? null;
      if (name === null) return; // deleted meanwhile
      const notice = noticeOf({
        why: e.why,
        projectId: e.projectId,
        messageId: e.message.id,
        name,
        first: e.first,
        model: e.message.model,
        bigger: e.message.biggerModel,
        version: e.message.versionN,
        asked: questionsOf(e.message.questions)?.items.length ?? 0,
        text: e.message.text,
        timeoutMin: config.runTimeoutMin,
        at: e.message.finishedAt ?? new Date(),
      });
      this.events.notify(told, notice);
      void this.push.send(told, notice);
    } catch (err) {
      this.log.error(`notice ${e.projectId}: ${err}`);
    }
  }

  /** A dirty project (a failed run's reset failed, `Project.dirty`): the folder back in order now, or throws. */
  async settleIfDirty(projectId: string) {
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    if (!project.dirty) return;
    await this.settle(projectId, project.currentVersion);
    await this.prisma.project.update({ where: { id: projectId }, data: { dirty: false } });
    this.log.log(`project ${projectId}: folder back in order`);
  }

  private async execute(run: ActiveRun) {
    const dir = projectDir(run.projectId);
    // Nothing builds on a folder a failed run could not reset: put it right first, or stop here.
    try {
      await this.settleIfDirty(run.projectId);
    } catch (e) {
      this.log.error(`run ${run.projectId}: folder still dirty: ${e}`);
      return this.fail(run, NO_RESULT, null, "dirty");
    }
    // The last stop before a folder is deleted, here and in the runner (which can't tell a published game from a failed first
    // build's leftovers: both have commits): a game with a version only ever gets a change.
    if (run.kind === "new" && (await this.prisma.project.findUniqueOrThrow({ where: { id: run.projectId }, select: { currentVersion: true } })).currentVersion !== null) {
      this.log.error(`run ${run.projectId}: a first build in a game that has a version; built as a change`);
      run.kind = "edit";
    }
    // What it was started with: a restart that interrupts it puts it back in the line from this (recoverInterrupted).
    await this.prisma.message.update({ where: { id: run.messageId }, data: { runSpec: { ...this.specOf(run), ...(run.retryWhy ? { retryWhy: run.retryWhy } : {}) } } });
    // A first build always starts clean (on the live server the runner clears the folder itself).
    if (run.kind === "new" && !config.runnerSocket) rmSync(dir, { recursive: true, force: true });
    // A change on Fast or Smart is sized before it is built (run.mjs): a stop offers the next AI up the run's plan has.
    const plan = run.kind === "edit" ? ((await this.prisma.message.findUnique({ where: { id: run.messageId }, select: { plan: true } }))?.plan ?? null) : null;
    const bigger = run.kind === "edit" ? biggerModel(run.model, plan) : null;
    // The pictures: on this PC copied into a private folder of the run's own (run.mjs --images reads it), removed when the
    // run ends; on the live server the runner copies them into the job's home itself (runner.mjs).
    const images = run.images ?? [];
    const imagesDir = images.length && !config.runnerSocket ? prepareRunImages(run.messageId, images, (m) => this.log.warn(`run ${run.projectId}: ${m}`)) : null;
    // AGENT_AUTH=api: a token for this run only; the key proxy adds our key (key-proxy.ts).
    // TypePlay's own change (`admin run`) reworks a whole game: twice the time (the runner gives its job the same).
    const timeoutMin = config.runTimeoutMin * (run.maintenance ? 2 : 1);
    const token = this.keyProxy.enabled ? this.keyProxy.issue(`run ${run.projectId}`, MODEL_FLAG[run.model], timeoutMin + 5, await this.limitOf(run)) : null;
    const meteredNow = () => (token ? (this.keyProxy.usageOf(token)?.costUsd ?? null) : null);
    // A first build in steps: its playable core goes out while the rest is built (`publishCore`).
    const early = run.kind === "new" && !run.maintenance;
    const job = {
      dir,
      attempt: run.attempt ?? 1,
      prompt: run.prompt,
      kind: run.kind,
      model: run.model,
      effort: run.effort,
      platform: run.kind === "new" ? (run.platform ?? null) : null,
      genre: run.kind === "new" ? (run.genre ?? null) : null,
      tags: run.kind === "new" ? (run.tags ?? []) : [],
      images,
      imagesDir,
      bigger,
      ask: !!run.ask,
      answered: !!run.answered,
      sized: !!run.sized,
      maintenance: !!run.maintenance,
      deadline: Date.now() + timeoutMin * 60_000, // the timer below
      ...(early ? { earlyDir: earlyDirOf(run.projectId), onCore: (core: Core) => void (run.corePending ??= this.publishCore(run, core, meteredNow())) } : {}),
      logFile: join(config.dataDir, "logs", `${run.projectId}-${run.messageId}.log`),
      onProgress: (text: string) => {
        const e = { type: "progress" as const, messageId: run.messageId, text, at: new Date().toISOString() };
        // A retry's line (RETRY_TEXT) stays a few seconds before the new attempt's own lines take over.
        const wait = (run.attempt ?? 1) > 1 ? run.startedAt + RETRY_LINE_MS - Date.now() : 0;
        const say = () => {
          if (run.lastProgress && run.lastProgress.at > e.at) return; // a later line is out already
          run.lastProgress = e;
          this.events.emit(run.projectId, e);
        };
        if (wait > 0) setTimeout(say, wait).unref();
        else say();
      },
      auth: token ? { baseUrl: config.keyProxy.url, token } : undefined,
    };
    run.handle = (config.agentFake ? runFakeAgent : runAgent)(job);
    if (run.cancelled) run.handle.kill(); // cancelled while starting
    const timer = setTimeout(() => {
      if (run.cancelled) return; // a Stop came first
      run.timedOut = true;
      run.handle?.kill();
    }, timeoutMin * 60_000);
    // What the key proxy metered for this run (live server); null on Luka's PC (the Max login, no proxy).
    let metered: number | null = null;
    // Whether a Stop ended the agent's work. One that comes after it ended by itself changes nothing about a failure.
    let stopped = false;
    const result = await run.handle.done.finally(async () => {
      clearTimeout(timer);
      stopped = run.cancelled;
      if (imagesDir) rmSync(imagesDir, { recursive: true, force: true });
      if (token) {
        if (stopped && !this.stopping) await this.keyProxy.drain(token);
        metered = meteredNow();
        this.keyProxy.revoke(token);
      }
    });
    // A core still being published: every end below has to know whether the player has it.
    await run.corePending;
    if (result.error) this.log.warn(`run ${run.projectId}: ${result.error}`);
    // Our server killed it (agent.ts `infra`): never one we stopped (Stop, the run timeout, the credit limit, out of API
    // money, a server going down), and never the game's or the AI's own failure, which carry no `infra`.
    if (result.infra && !run.cancelled && !run.timedOut && !run.paused && !run.limited && !this.stopping) return this.retry(run, result, metered, result.infra === "runner" ? "runner" : "oom");
    // The agent finished its work unkilled: the server copes again, so retries are back on (breaker.ts).
    if (result.ok && this.breaker.clean()) this.log.log("a run finished cleanly: retries are on again");
    const good = result.ok || !!result.tooBig || !!result.asked;
    if (good && run.cancelled) stopped = true;
    if (good && !run.cancelled && !run.timedOut && !run.paused) {
      try {
        return await (result.tooBig ? this.stopTooBig(run, result, metered, bigger) : result.asked ? this.stopAsked(run, result, metered) : this.succeed(run, result, metered));
      } catch (e) {
        stopped = e instanceof CancelledLate; // the build was good: the Stop is what ended it
        if (!stopped) this.log.error(`${result.tooBig || result.asked ? "saving the stop of" : "publishing"} ${run.projectId}: ${(e as Error).stack ?? e}`);
      }
    }
    await this.fail(run, result, metered, null, stopped);
  }

  /**
   * The run's dollar limit at the key proxy (security review 11-30, "Left" 1): credits.ts `runLimitUsd` from its hold and
   * the payer's credits now, read again by the proxy before it refuses a call (credits bought, or another run of theirs
   * ended, meanwhile). The hold itself never changes while a run goes (a change too big for Fast stops and offers the
   * bigger AI as a new message; nothing switches AI mid-run), so the balance is the only thing to follow. At the limit
   * the run is stopped like a Stop, and `fail` charges it (FAILED_TEXT.limit). TypePlay's own change: no limit.
   */
  private async limitOf(run: ActiveRun): Promise<RunLimit | undefined> {
    const hold = run.hold;
    if (run.maintenance || !hold) return undefined;
    const read = async () => {
      const user = await this.prisma.user.findUniqueOrThrow({ where: { id: run.userId } });
      const { available } = await this.credits.balance(user);
      const others = fromTenths(toTenths(this.credits.heldBy(run.userId)) - toTenths(hold.credits));
      return runLimitUsd(hold.credits, available, others);
    };
    return {
      maxUsd: await read(),
      refresh: read,
      onLimit: () => {
        if (run.limited || run.cancelled || run.paused || run.timedOut) return;
        run.limited = true;
        run.handle?.kill();
      },
    };
  }

  /** A run's charge as written (credits.ts `cappedCharge`): never past its limit's share of the hold, nor past what the
   * payer has now (inside the transaction, after the ledger lock). */
  private async chargeOf(tx: Tx, run: ActiveRun, credits: number): Promise<number> {
    return cappedCharge(credits, run.hold?.credits ?? null, await this.ledger.availableTenthsIn(tx, run.userId));
  }

  /** The charge's ledger row (none for 0 credits: a run capped at an empty balance). */
  private async chargeIn(tx: Tx, run: ActiveRun, credits: number) {
    if (credits > 0) await this.ledger.chargeIn(tx, run.userId, toTenths(credits), { messageId: run.messageId, note: `${run.kind} on ${run.model}` });
  }

  /**
   * A first build in steps (Fast) passed its first check: a whole small game, which the player can play while the later steps
   * go on (2026-12-26, docs/beta/first-message-walk-2026-12-16.md proposal 6). It is published from its own folder (the
   * game's is the agent's until the run ends) as `<project>-v0`, and becomes the game's version 1 with the message still
   * running: nothing is charged here, and the hold stays. Its cost and commit go into the message (runSpec.core), so every
   * end of the build finds them, a restart's too: `succeed` puts the finished game in its place, still version 1; any other
   * end keeps it (`endOnCore`). Never throws, and never fails the build: without it the player gets the game at the end.
   */
  private async publishCore(run: ActiveRun, { commit, costUsd, iconUsd, minutes }: Core, metered: number | null): Promise<void> {
    const dir = earlyDirOf(run.projectId);
    const buildId = coreBuildId(run.projectId);
    // Stopped, or the server going down: no core, and the build ends as it does without one.
    const stop = () => {
      if (run.cancelled || this.stopping) throw new CancelledLate();
    };
    let out = false;
    let core: PublishedCore | null = null;
    let rows: readonly [Message, Version];
    try {
      stop();
      const project = await this.prisma.project.findUniqueOrThrow({ where: { id: run.projectId }, include: { owner: { select: { plan: true } } } });
      if (project.currentVersion !== null) throw new Error("the game has a version already");
      const projectGodot = readProjectGodot(dir);
      const name = project.renamed ? project.name : (gameNameOf(projectGodot) ?? project.name);
      const orientation = orientationOf(projectGodot);
      const platform = platformOf(readPlatformWord(dir), orientation);
      const genre = genreIn(dir);
      out = true;
      const { poster, icon, shot } = await publishBuild({ buildId, dir, name, orientation, badge: project.owner.plan === "free" });
      const made: PublishedCore = {
        buildId,
        commit,
        usd: Math.max(costUsd, metered ?? 0),
        workUsd: Math.max(costUsd, (metered ?? 0) - iconUsd),
        poster,
        shot,
        at: new Date().toISOString(),
        swept: false,
      };
      core = made;
      // Fake runs only: "SLOWCORE" publishes slowly, so a test can land a Stop here (as "SLOW" in `succeed`).
      if (config.agentFake && run.prompt.includes("SLOWCORE")) await sleep(3000);
      rows = await this.prisma.$transaction(async (tx) => {
        await this.ledger.lock(tx, run.userId);
        stop(); // one that landed while it was being published
        const { runSpec } = await tx.message.findUniqueOrThrow({ where: { id: run.messageId, status: "running" }, select: { runSpec: true } });
        const version = await tx.version.create({ data: { projectId: run.projectId, n: 1, label: run.label || run.prompt, buildId, commit, poster, icon, shot } });
        const message = await tx.message.update({
          where: { id: run.messageId },
          data: { versionN: 1, runSpec: { ...(runSpec as Prisma.JsonObject), core: made } },
          include: WITH_AUTHOR,
        });
        const now = await tx.project.findUniqueOrThrow({ where: { id: run.projectId }, select: { renamed: true } });
        await tx.project.update({ where: { id: run.projectId }, data: { currentVersion: 1, orientation, platform, genre, ...(now.renamed ? {} : { name }) } });
        return [message, version] as const;
      }, TX_OPTIONS);
      if (config.agentFake && run.prompt.includes("LOSTANSWER")) throw new Error("fake: saved, but the answer was lost");
    } catch (e) {
      const late = e instanceof CancelledLate;
      if (!late) this.log.error(`core of ${run.projectId}: ${(e as Error).stack ?? e}`);
      // Its files go only when the database surely hasn't saved it: a lost connection can hide that it did.
      const saved = out && !late ? await this.savedCore(run, buildId) : null;
      if (out && saved === null) await unpublishBuild(buildId).catch((e2) => this.log.error(`unpublish ${buildId}: ${e2}`));
      if (!saved || !core) {
        if (!late) this.log.error(`core of ${run.projectId} not published, the build goes on`);
        return;
      }
      rows = saved;
    }
    run.core = core;
    this.log.log(`run ${run.projectId}: its core is out after ${minutes} min ($${core.usd.toFixed(3)} so far, nothing charged); the build goes on`);
    const [message, version] = rows;
    try {
      this.events.emit(run.projectId, { type: "playable", message: toMessage(message), version: toVersion(version), project: await this.views.summary(run.projectId) });
    } catch (e) {
      this.log.error(`playable event ${run.projectId}: ${e}`);
    }
    await this.tell({ userId: run.senderId, projectId: run.projectId, message, why: "early", first: true });
  }

  /**
   * A core whose transaction threw, read again: its rows when the database saved it all the same (only the answer was lost),
   * null when it didn't, undefined when it can't say. Under the user's row as that transaction was, so after its end.
   */
  private async savedCore(run: ActiveRun, buildId: string): Promise<readonly [Message, Version] | null | undefined> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.ledger.lock(tx, run.userId);
        const version = await tx.version.findUnique({ where: { projectId_n: { projectId: run.projectId, n: 1 } } });
        if (version?.buildId !== buildId) return null;
        return [await tx.message.findUniqueOrThrow({ where: { id: run.messageId }, include: WITH_AUTHOR }), version] as const;
      }, TX_OPTIONS);
    } catch (e) {
      this.log.error(`core of ${run.projectId}: can't tell whether it was saved, its files stay: ${e}`);
      return undefined;
    }
  }

  private async succeed(run: ActiveRun, result: AgentResult, metered: number | null) {
    const dir = projectDir(run.projectId);
    // The player has the core already (`publishCore`): the finished game takes its place as version 1. When no later step made
    // it into the game (`same`), the core is the finished game: its build stays, and only the icon and the line join it.
    const { core } = run;
    const same = !!core && !!result.coreOnly;
    if (result.staleExport && !same) {
      // Tracked on the run, so a Stop or a server shutdown kills Godot too (godot.ts caps its time).
      run.export = exportWeb(dir);
      const fresh = await run.export.done.finally(() => (run.export = null));
      if (run.cancelled) throw new CancelledLate();
      if (!fresh) throw new Error("re-export failed");
    }
    const pck = join(dir, "export/web/index.pck");
    if (!existsSync(pck)) throw new Error("no web export after a successful run");
    const commit = await headOf(dir);
    const projectGodot = readProjectGodot(dir);
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: run.projectId }, include: { owner: { select: { plan: true } } } });
    const last = await this.prisma.version.findFirst({ where: { projectId: run.projectId }, orderBy: { n: "desc" } });
    const n = core ? 1 : (last?.n ?? 0) + 1;
    const buildId = same ? core.buildId : `${run.projectId}-v${n}`;
    const name = project.renamed ? project.name : (gameNameOf(projectGodot) ?? project.name);
    const orientation = orientationOf(projectGodot);
    const platform = platformOf(readPlatformWord(dir), orientation);
    // The genre skill it was built with (the GENRE file run.mjs keeps): the gallery's genre filter.
    const genre = genreOf(run.projectId);
    // The game's public line as this build left it (the PITCH file run.mjs keeps; none: null). The owner's own stays.
    const pitch = readPitch(dir);
    if (run.cancelled) throw new CancelledLate();
    // After a rolled-back step the check's pictures are of that step, not of this build: the core's, or no poster.
    // The Free plan's mark goes by the owner's plan now, as the build is published (game.json `badge`).
    const badge = project.owner.plan === "free";
    const pictures = result.staleExport && core ? earlyDirOf(run.projectId) : undefined;
    const { poster, icon, shot } = same
      ? { poster: core.poster, shot: core.shot, icon: await publishIcon(buildId, dir) }
      : await publishBuild({ buildId, dir, name, orientation, badge, poster: !result.staleExport || !!core, pictures });

    // The player pays for the attempts in the game they get (chargeUsd; older records: everything) and the run's
    // other AI calls (sideUsd: the player-message rewrite, the 9 next-step ideas, the public line, the genre call, the size check;
    // Luka, 10-24: every AI cost they cause is theirs), or what the key proxy metered when that is more (model calls
    // the agent's shell made itself).
    // When the core is the finished game, what was metered after it went into steps that failed, which cost the player nothing;
    // its icon is counted once, whether its calls ended before the core was handed over (metered with it) or after.
    const agentUsd = (result.chargeUsd ?? result.costUsd) + sideUsd(result);
    const after = result.messageCostUsd + (result.suggestionsCostUsd ?? 0) + (result.pitchCostUsd ?? 0) + (result.iconCostUsd ?? 0);
    const chargeUsd = Math.max(agentUsd, same ? core.workUsd + after : (metered ?? 0));
    if (same && (metered ?? 0) >= 2 * chargeUsd)
      this.log.warn(`run ${run.projectId}: only its core is charged, $${chargeUsd.toFixed(3)}, of $${metered!.toFixed(3)} metered (no later step made it into the game)`);
    const costUsd = result.costUsd + sideUsd(result) + (run.priorCostUsd ?? 0); // every attempt (a killed one's too): our accounting
    // TypePlay's own change (`admin run`) is free: the cost is ours (costUsd, meteredUsd), nobody is charged.
    const credits = run.maintenance ? 0 : creditsForUsd(chargeUsd);
    const said = result.playerMessage?.trim() || "Your game is ready. Press play!";
    const text = same ? `${said} ${CORE_TEXT.same}` : said;
    // Fake runs only: a prompt with "SLOW" publishes slowly, so the e2e test can land a Stop here.
    if (config.agentFake && /SLOW(?!CORE)/.test(run.prompt)) await sleep(3000);
    let rows: readonly [Message, Version];
    try {
      rows = await this.prisma.$transaction(async (tx) => {
        // A Stop that landed while the build was being published: no version, and `fail` writes the Stop's charge.
        if (run.cancelled) throw new CancelledLate();
        // The user's row first (the ledger's one lock order), so the version, the message, the
        // project and the charge commit together and nothing else moves the credits meanwhile.
        await this.ledger.lock(tx, run.userId);
        const charged = run.maintenance ? 0 : await this.chargeOf(tx, run, credits);
        // An answered build's label is the player's own words (the request and their answers), not the prompt the agent got.
        const built = { buildId, commit, poster, icon, shot };
        const version = core
          ? await tx.version.update({ where: { projectId_n: { projectId: run.projectId, n } }, data: { ...built, ...(same ? {} : { createdAt: new Date() }) } })
          : await tx.version.create({ data: { projectId: run.projectId, n, label: run.label || run.prompt, ...built } });
        const message = await tx.message.update({
          where: { id: run.messageId },
          data: { status: "done", text, credits: charged, costUsd, meteredUsd: metered, versionN: n, suggestions: result.suggestions ?? [], finishedAt: new Date() },
          include: WITH_AUTHOR,
        });
        // The kill switch's number (kept apart from the message: a deleted game's runs still count). Not TypePlay's own.
        if (message.plan === "free" && !run.maintenance) await this.ledger.addFreeSpend(tx, aiSpentUsd(result, metered));
        // A rename while this run was going wins over the game agent's name.
        const now = await tx.project.findUniqueOrThrow({ where: { id: run.projectId }, select: { renamed: true } });
        await tx.project.update({ where: { id: run.projectId }, data: { currentVersion: n, orientation, platform, genre, pitch, ...(now.renamed ? {} : { name }) } });
        if (!run.maintenance) await this.chargeIn(tx, run, charged);
        return [message, version] as const;
      }, TX_OPTIONS);
      if (config.agentFake && core && run.prompt.includes("LOSTANSWER")) throw new Error("fake: saved, but the answer was lost");
    } catch (e) {
      // Only a late Stop surely left it out of the database: after any other error it may be the game all the same (the
      // connection lost once it was saved). With a core, `sweepCores` clears it a day later when it is nobody's.
      if (!same && e instanceof CancelledLate) await unpublishBuild(buildId).catch((e2) => this.log.error(`unpublish ${buildId}: ${e2}`));
      throw e;
    }
    const [message, version] = rows;
    // The version's list of assets (the Assets tab), made before the player hears it is done; it never fails the build.
    await this.assets.afterBuild(run.projectId, buildId, commit);
    trimExport(dir); // the engine files (~36 MB) are not needed once the pack is published
    this.registry.active.delete(run.projectId);
    run.hold?.release();
    this.registry.free();
    this.log.log(
      `run ${run.projectId} done: v${n}${same ? " (the core it had)" : core ? " (in the core's place)" : ""}, $${chargeUsd.toFixed(3)} charged (agent $${agentUsd.toFixed(3)}, metered ${metered === null ? "n/a" : "$" + metered.toFixed(3)}), ${Number(message.credits)} credits`,
    );
    await this.ended({
      userId: run.senderId,
      projectId: run.projectId,
      message,
      why: same ? "kept" : core ? "finished" : "built",
      first: n === 1,
      event: async () => ({
        type: "done",
        message: toMessage(message),
        version: toVersion(version),
        project: await this.views.summary(run.projectId),
        credits: await this.creditsOf(run.userId),
      }),
    });
  }

  /**
   * The size check stopped a change too big for the AI it was sent on (run.mjs, before anything in the game folder
   * changed): no version and no reset, and the answer is its message, charged like any finished answer for the work it
   * did (the check: at least 0.1 credit, or the metered calls when more), in the ledger with the message and counted by
   * the Free kill switch. `bigger`: the AI the message offers, for the chat's one tap.
   */
  private async stopTooBig(run: ActiveRun, result: AgentResult, metered: number | null, bigger: ModelChoice | null) {
    const agentUsd = result.costUsd + sideUsd(result); // nothing was built: the check is the work
    const chargeUsd = Math.max(agentUsd, metered ?? 0);
    const credits = creditsForUsd(chargeUsd);
    const message = await this.prisma.$transaction(async (tx) => {
      // A Stop that landed meanwhile wins, as it does over a finished build: `fail` ends it, and writes the Stop's charge.
      if (run.cancelled) throw new CancelledLate();
      // The user's row first (the ledger's one lock order), so the answer and its charge commit together.
      await this.ledger.lock(tx, run.userId);
      const charged = await this.chargeOf(tx, run, credits);
      const m = await tx.message.update({
        where: { id: run.messageId },
        data: { status: "done", text: result.playerMessage!.trim(), credits: charged, costUsd: agentUsd + (run.priorCostUsd ?? 0), meteredUsd: metered, biggerModel: bigger, finishedAt: new Date() },
        include: WITH_AUTHOR,
      });
      if (m.plan === "free") await this.ledger.addFreeSpend(tx, aiSpentUsd(result, metered));
      await this.chargeIn(tx, run, charged);
      return m;
    }, TX_OPTIONS);
    this.registry.active.delete(run.projectId);
    run.hold?.release();
    this.registry.free();
    this.log.log(
      `run ${run.projectId} too big for ${run.model}: stopped before the build, $${chargeUsd.toFixed(4)} charged (metered ${metered === null ? "n/a" : "$" + metered.toFixed(4)}), ${Number(message.credits)} credits`,
    );
    await this.ended({
      userId: run.senderId,
      projectId: run.projectId,
      message,
      why: "toobig",
      first: false,
      event: async () => ({
        type: "done",
        message: toMessage(message),
        version: null,
        project: await this.views.summary(run.projectId),
        credits: await this.creditsOf(run.userId),
      }),
    });
  }

  /**
   * The AI asked before building (2026-11-04, the player's "Ask me first"; run.mjs --ask): nothing was built. The answer
   * is its line and the questions, charged at once like the size check's stop for the calls the run made (the questions
   * call, and the genre call or the size check beside it: at least 0.1 credit, or the metered calls when more), in the
   * ledger with the message and counted by the Free kill switch; an answer never given costs nothing more. A new game's
   * folder held only the template run.mjs made before it asked: cleared (it has no version). The player's next message
   * is their answer (projects.service), and that build never asks again.
   */
  private async stopAsked(run: ActiveRun, result: AgentResult, metered: number | null) {
    const asked = result.asked!;
    const agentUsd = result.costUsd + sideUsd(result); // nothing was built: the calls are the work
    const chargeUsd = Math.max(agentUsd, metered ?? 0);
    const credits = creditsForUsd(chargeUsd);
    const { decide, own, lang } = asked.questions;
    const questions = {
      decide,
      ...(own ? { own } : {}),
      ...(lang ? { lang } : {}),
      items: asked.questions.items.map(({ label, text, options }) => ({ label, text, options })),
    };
    const message = await this.prisma.$transaction(async (tx) => {
      // A Stop that landed meanwhile wins, as it does over a finished build: `fail` ends it, and writes the Stop's charge.
      if (run.cancelled) throw new CancelledLate();
      // The user's row first (the ledger's one lock order), so the answer and its charge commit together.
      await this.ledger.lock(tx, run.userId);
      const charged = await this.chargeOf(tx, run, credits);
      const m = await tx.message.update({
        where: { id: run.messageId },
        data: { status: "done", text: asked.intro, questions, credits: charged, costUsd: agentUsd + (run.priorCostUsd ?? 0), meteredUsd: metered, finishedAt: new Date() },
        include: WITH_AUTHOR,
      });
      if (m.plan === "free") await this.ledger.addFreeSpend(tx, aiSpentUsd(result, metered));
      await this.chargeIn(tx, run, charged);
      return m;
    }, TX_OPTIONS);
    if (run.kind === "new") {
      const project = await this.prisma.project.findUnique({ where: { id: run.projectId }, select: { currentVersion: true } });
      if (project) await this.settleOrMark(run.projectId, project.currentVersion);
    }
    this.registry.active.delete(run.projectId);
    run.hold?.release();
    this.registry.free();
    this.log.log(
      `run ${run.projectId} asked ${asked.questions.items.length} question(s) before the build: $${chargeUsd.toFixed(4)} charged (metered ${metered === null ? "n/a" : "$" + metered.toFixed(4)}), ${Number(message.credits)} credits`,
    );
    await this.ended({
      userId: run.senderId,
      projectId: run.projectId,
      message,
      why: "asked",
      first: run.kind === "new",
      event: async () => ({
        type: "done",
        message: toMessage(message),
        version: null,
        project: await this.views.summary(run.projectId),
        credits: await this.creditsOf(run.userId),
      }),
    });
  }

  /**
   * Failed, refused, cancelled or timed out: nothing charged, the game back at its last version; two ends are charged.
   * 1. A Stop on a paid plan (`stopped`: it is what ended the build; 2026-12-26): the AI the build used until then
   * (`stopUsd`), whoever stopped it (the owner, the member who asked, the game deleted, the member gone), to the payer of a
   * finished change. Never when our server had killed it, the model had refused it, or it had failed by itself before the
   * Stop. On Free a Stop stays free, and counts for the account's day (`addFreeFailed`).
   * 2. Its credit limit (`run.limited`, and no Stop, pause or timeout first): the game is back at its last version
   * too (the agent was cut mid-step, so nothing it half-built is kept), but the run is charged for the work it did, as an
   * answer that built nothing is (stopTooBig; docs/pricing.md: a message pays for the work it did), capped by
   * `chargeOf` at what the payer has. Free would otherwise let anyone spend up to the limit again and again for nothing.
   * A first build whose playable core the player has already (`publishCore`) doesn't fail: the core is the game, and its part
   * is charged on every plan (`endOnCore`).
   */
  private async fail(run: ActiveRun, result: AgentResult, metered: number | null = null, why: keyof typeof FAILED_TEXT | null = null, stopped = false) {
    // Stopped by the server going down (a deploy): not the player's Stop. Left "running", so the next start marks it
    // interrupted, resets the folder and tells the player (onModuleInit); the database may be gone by now anyway, so what
    // this attempt cost us is written best effort: the retry adds it up (priorCostUsd) and the Free kill switch counts it.
    await run.corePending; // settled already, but for a run that threw on its way here
    const { core } = run;
    const spent = Math.max(aiSpentUsd(result, metered), core?.usd ?? 0); // an agent cut off reports nothing
    if (this.stopping) {
      const costUsd = Math.max(result.costUsd + sideUsd(result), core?.usd ?? 0) + (run.priorCostUsd ?? 0);
      const runSpec = core ? { runSpec: { ...this.specOf(run), ...(run.retryWhy ? { retryWhy: run.retryWhy } : {}), core: { ...core, counted: true } } } : {};
      await this.prisma.message
        .update({ where: { id: run.messageId }, data: { costUsd, meteredUsd: metered, ...runSpec } })
        .catch((e) => this.log.warn(`cost of the interrupted run ${run.projectId}: ${(e as Error).message}`));
      const m = await this.prisma.message.findUnique({ where: { id: run.messageId }, select: { plan: true } }).catch(() => null);
      if (m?.plan === "free" && !run.maintenance) await this.ledger.addFreeSpend(this.prisma, spent).catch((e) => this.log.warn(`free spend ${run.projectId}: ${e}`));
      return;
    }
    if (core) return this.failOnCore(run, core, result, metered, stopped);
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: run.projectId } });
    if (why !== "dirty") await this.settleOrMark(run.projectId, project.currentVersion);
    const limited = !why && !!run.limited && !run.cancelled && !run.timedOut && !run.paused;
    const refused = !!result.refused && !run.cancelled && !run.timedOut && !run.paused && !limited;
    // A run at its credit limit is charged with or without a Stop on top (paid plans).
    let stopPays = !why && run.cancelled && (stopped || !!run.limited) && !run.timedOut && !run.paused && !run.maintenance && !result.infra && !result.refused;
    if (stopPays) {
      const plan = (await this.prisma.message.findUnique({ where: { id: run.messageId }, select: { plan: true } }))?.plan;
      stopPays = !!plan && plan !== "free" && stopUsd(result, metered) > 0;
    }
    const text = why
      ? FAILED_TEXT[why]
      : run.paused
        ? FAILED_TEXT.paused
        : run.cancelled
        ? STOPPED_TEXT[project.currentVersion == null ? "new" : "edit"]
        : run.timedOut
          ? FAILED_TEXT[project.currentVersion == null ? "timedOutNew" : "timedOut"]
          : limited
            ? FAILED_TEXT[project.currentVersion == null ? "limitNew" : "limit"]
          : refused
            ? FAILED_TEXT.refused
            : project.currentVersion == null
              ? FAILED_TEXT.new
              : FAILED_TEXT.edit;
    const write = async (tx: Tx) => {
      const usd = stopPays ? stopUsd(result, metered) : limited && !run.maintenance ? aiSpentUsd(result, metered) : null;
      const credits = usd === null ? 0 : await this.chargeOf(tx, run, creditsForUsd(usd));
      const m = await tx.message.update({
        where: { id: run.messageId },
        data: {
          status: refused ? "refused" : "failed",
          text: stopPays ? stoppedText(project.currentVersion == null ? "new" : "edit", credits) : text,
          credits,
          costUsd: result.costUsd + sideUsd(result) + (run.priorCostUsd ?? 0),
          meteredUsd: metered,
          finishedAt: new Date(),
        },
        include: WITH_AUTHOR,
      });
      await this.chargeIn(tx, run, credits);
      return m;
    };
    // A charge commits with its answer, the user's row locked first (the ledger's one lock order).
    const message = limited || stopPays
      ? await this.prisma.$transaction(async (tx) => {
          await this.ledger.lock(tx, run.userId);
          return write(tx);
        }, TX_OPTIONS)
      : await write(this.prisma);
    // Failed runs count towards the Free kill switch too (the AI was paid for): a Stop's or a timeout's metered calls included.
    if (message.plan === "free" && !run.maintenance) await this.ledger.addFreeSpend(this.prisma, aiSpentUsd(result, metered)).catch((e) => this.log.error(`free spend ${run.projectId}: ${e}`));
    // Nothing charged, and not by our fault (paused, killed by our server, its folder left dirty): the account's own day.
    if (message.plan === "free" && !run.maintenance && !Number(message.credits) && !why && !run.paused && !result.infra)
      await this.ledger.addFreeFailed(run.userId, aiSpentUsd(result, metered)).catch((e) => this.log.error(`free failed spend ${run.projectId}: ${e}`));
    this.registry.active.delete(run.projectId);
    run.hold?.release();
    this.registry.free();
    this.log.log(
      `run ${run.projectId} ${why ?? (run.paused ? "paused (out of API money)" : run.cancelled ? `cancelled, ${Number(message.credits)} credits charged` : limited ? `stopped at its credit limit, ${Number(message.credits)} credits charged` : refused ? "refused" : "failed")}`,
    );
    await this.ended({
      userId: run.senderId,
      projectId: run.projectId,
      message,
      // A Stop (or the game or the account deleted meanwhile) wins over how far the run got, as the text above says.
      why: why === "busy" ? "interrupted" : why ? "failed" : run.cancelled ? "stopped" : run.timedOut ? "timeout" : refused ? "refused" : "failed",
      first: project.currentVersion == null,
      event: async () => ({
        type: "failed",
        message: toMessage(message),
        project: await this.views.summary(run.projectId),
        credits: await this.creditsOf(run.userId),
      }),
    });
  }

  /**
   * A first build that ended with its playable core out (`publishCore`) and no finished game: what `fail` charges and says
   * then. The core was delivered, so its part is charged whoever's fault the end was; a step that failed after it costs the
   * player nothing (docs/pricing.md). Three ends differ: a Stop on a paid plan costs what any Stop does (`stopUsd`); the credit
   * limit, the work the run did; and nothing at all when we ran out of API money.
   */
  private async failOnCore(run: ActiveRun, core: PublishedCore, result: AgentResult, metered: number | null, stopped: boolean) {
    const plan = (await this.prisma.message.findUnique({ where: { id: run.messageId }, select: { plan: true } }))?.plan ?? "free";
    const stop = run.cancelled && !run.paused;
    // The Stop is what ended the agent's work (or its limit did): not one after it had failed by itself or we had killed it.
    const pays = stop && (stopped || !!run.limited) && plan !== "free" && !run.timedOut && !result.infra && !result.refused;
    const limited = !!run.limited && !run.cancelled && !run.timedOut && !run.paused;
    const spent = Math.max(aiSpentUsd(result, metered), core.usd);
    await this.endOnCore({
      projectId: run.projectId,
      messageId: run.messageId,
      userId: run.userId,
      senderId: run.senderId,
      core,
      model: run.model,
      holdCredits: run.hold?.credits ?? null,
      usd: run.paused ? null : pays ? Math.max(stopUsd(result, metered), core.usd) : limited ? spent : core.workUsd,
      text: (credits, paid) => (stop ? stoppedWithGame(paid, credits) : limited ? CORE_TEXT.limit : CORE_TEXT.kept),
      costUsd: Math.max(result.costUsd + sideUsd(result), core.usd) + (run.priorCostUsd ?? 0),
      metered,
      freeUsd: spent,
      ownDay: !run.paused && !result.infra,
      stopped: stop,
      finishedAt: new Date(),
    });
    this.log.log(
      `run ${run.projectId} ended with its core: ${run.paused ? "paused (out of API money)" : stop ? "stopped" : run.timedOut ? "timed out" : limited ? "at its credit limit" : result.refused ? "refused" : result.infra ? `killed by our server (${result.infra})` : "a later step or the publishing failed"}`,
    );
  }

  /**
   * The one end of a build whose playable core stays the game (`failOnCore`, and a restart's `recoverInterrupted`): the folder
   * back at the core, then in one transaction the answer (done, with version 1) and its charge. A message that isn't running
   * any more has ended: nothing is written or charged again.
   */
  private async endOnCore(e: CoreEnd): Promise<void> {
    await this.settleOrMark(e.projectId, 1);
    const message = await this.prisma.$transaction(async (tx) => {
      // The user's row first (the ledger's one lock order), so the answer and its charge commit together, and only once.
      await this.ledger.lock(tx, e.userId);
      const row = await tx.message.findUniqueOrThrow({ where: { id: e.messageId }, select: { status: true, plan: true } });
      if (row.status !== "running") return null;
      const paid = !!row.plan && row.plan !== "free";
      const credits = e.usd === null ? 0 : cappedCharge(creditsForUsd(e.usd), e.holdCredits, await this.ledger.availableTenthsIn(tx, e.userId));
      const m = await tx.message.update({
        where: { id: e.messageId },
        data: { status: "done", text: e.text(credits, paid), credits, costUsd: e.costUsd, ...(e.metered === undefined ? {} : { meteredUsd: e.metered }), versionN: 1, finishedAt: e.finishedAt },
        include: WITH_AUTHOR,
      });
      if (row.plan === "free") await this.ledger.addFreeSpend(tx, e.freeUsd);
      if (credits > 0) await this.ledger.chargeIn(tx, e.userId, toTenths(credits), { messageId: e.messageId, note: `new on ${e.model}` });
      return m;
    }, TX_OPTIONS);
    const run = this.registry.active.get(e.projectId);
    if (message?.plan === "free" && e.ownDay && !Number(message.credits)) await this.ledger.addFreeFailed(e.userId, e.freeUsd).catch((err) => this.log.error(`free failed spend ${e.projectId}: ${err}`));
    // Its list of assets (the Assets tab), made now that the folder is at its commit; it never fails the end.
    await this.assets.afterBuild(e.projectId, e.core.buildId, e.core.commit);
    trimExport(projectDir(e.projectId));
    if (run?.messageId === e.messageId) {
      this.registry.active.delete(e.projectId);
      run.hold?.release();
      this.registry.free();
    }
    if (!message) return;
    this.log.log(`run ${e.projectId}: ${Number(message.credits)} credits charged for its core`);
    await this.ended({
      userId: e.senderId,
      projectId: e.projectId,
      message,
      why: e.stopped ? "stopped" : "kept",
      first: true,
      event: async () => ({
        type: "done",
        message: toMessage(message),
        version: toVersion(await this.prisma.version.findUniqueOrThrow({ where: { projectId_n: { projectId: e.projectId, n: 1 } } })),
        project: await this.views.summary(e.projectId),
        credits: await this.creditsOf(e.userId),
      }),
    });
  }

  /** The game folder back at the project's current version (deleted when there is none yet). */
  private async settle(projectId: string, currentVersion: number | null) {
    const v = currentVersion == null ? null : await this.prisma.version.findUnique({ where: { projectId_n: { projectId, n: currentVersion } } });
    await settleFolder(projectDir(projectId), v?.commit ?? null);
  }

  /**
   * settle(), tried again a few times (the runner restarting, a file still held); when it still
   * fails the project is marked dirty, so the next run or download settles it first and nothing is
   * built on half-written files. Never throws.
   */
  private async settleOrMark(projectId: string, currentVersion: number | null): Promise<void> {
    for (let i = 0; ; i++) {
      try {
        await this.settle(projectId, currentVersion);
        return;
      } catch (e) {
        if (i < SETTLE_RETRY_MS.length) {
          this.log.warn(`reset ${projectId}: ${e}; trying again in ${SETTLE_RETRY_MS[i] / 1000} s`);
          await sleep(SETTLE_RETRY_MS[i]);
          continue;
        }
        this.log.error(`reset ${projectId} failed for good, marked dirty: ${e}`);
        await this.prisma.project.update({ where: { id: projectId }, data: { dirty: true } }).catch((e2) => this.log.error(`mark dirty ${projectId}: ${e2}`));
        return;
      }
    }
  }

  private async creditsOf(userId: string) {
    return this.credits.balance(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }
}
