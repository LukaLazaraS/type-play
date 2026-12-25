// The daily health report to HQ (Luka, 2026-12-04: "tell HQ when something is off, before players do"): one Telegram
// message at 09:00 Tbilisi through notify/hq-alert.ts (the hq-heartbeat container's alert path), sent by the API on the
// server itself, so it comes when HQ's PC is off. An API that was down at 09:00 sends it when it starts again (the last
// sent day in <DATA_DIR>/health-report-sent), and hq-heartbeat tells HQ at 09:20 when none came (heartbeat.mjs). The last 24 hours: builds done and failed (failures by reason), builds our
// server killed, their retries and the AI those cost us, the longest wait in line and the builds that waited too long, the API's starts, the
// host's numbers (kernel OOM kills, the runner's OOM count, container restarts, API 5xx, disk and memory, from
// <DATA_DIR>/host-health.json, written every 15 minutes by deploy/api/health/host-health.sh), the month's Anthropic spend
// against API_SPEND_ALERT_USD and the org's cap (API_SPEND_CAP_USD), sign-ups and new gallery reports. Short: "all OK" and the numbers, or what is off first.
// `admin health [--days N]` prints the same on demand. apps/server/README.md "The daily health report".
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { endOf } from "../beta/admin-stats.js";
import { config } from "../env.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma.js";
import { monthSpendOf } from "../runs/spend-guard.js";
import { HqAlert } from "./hq-alert.js";

/** What the host's timer writes (deploy/api/health/host-health.sh); every field may be missing. */
export interface HostHealth {
  at?: string;
  kernelOomKills24h?: number;
  runnerOomKills?: number;
  containerRestarts?: Record<string, number>;
  startedLast24h?: string[];
  api5xx24h?: number;
  diskUsedPct?: number;
  memUsedPct?: number;
  /** Docker's build cache, GB (each `deploy.mjs api` prunes it to 10 GB; 107 GB of it filled the disk to 77% on 2026-12-10). */
  buildCacheGB?: number;
}

export interface Health {
  hours: number;
  builds: { done: number; failed: Record<string, number>; stopped: number };
  /** retryUsd: the AI every attempt of the retried builds used; absorbedUsd: what of it we paid (the killed attempts, and
   * all of a build that ended "too busy"), never charged to the player. */
  killed: { retried: number; retriedBuilt: number; busy: number; retryUsd: number; absorbedUsd: number };
  queue: { longestWaitMin: number | null; waitedTooLong: number };
  /** null where the API's own files are not on this machine (`admin:live` on a PC): the starts are not known here. */
  apiStarts: number | null;
  spend: { monthUsd: number; alertUsd: number; capUsd: number };
  signups: number;
  reports: number;
  /** Paddle events that ended parked or gave up as failed: money that may need a person (billing/inbox.service.ts). */
  payments: { parked: number; failed: number };
  host: HostHealth | null;
  /** The host file is missing or older than an hour. */
  hostStale: boolean;
  /** false: the report runs away from the server (`admin:live` on a PC reads the live database, but the API's starts and the
   * host's numbers are files on the server only), so those lines say so instead of reading this PC's files. */
  serverFiles: boolean;
}

/** Where the API notes each of its starts (the report counts restarts from it). */
const startsFile = () => join(config.dataDir, "api-starts.log");
export const hostFile = () => join(config.dataDir, "host-health.json");
/** The Tbilisi day (YYYY-MM-DD) of the last report HQ took. */
export const sentFile = () => join(config.dataDir, "health-report-sent");

/** The Tbilisi day (UTC+4 all year) of `now`, YYYY-MM-DD. */
export const tbilisiDay = (now = new Date()) => new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

/** A start after today's report time with today's report not sent (the API was down or restarting at 09:00): send now. */
export function dueOnBoot(now: Date, sentDay: string | null, hour = config.healthReport.hour): boolean {
  const day = tbilisiDay(now);
  const at = Date.parse(`${day}T00:00:00Z`) + (hour - 4) * 3_600_000;
  return now.getTime() >= at && sentDay !== day;
}

/** The longest wait in line, in minutes, of builds on their first attempt only: a retry's `startedAt` is its own start,
 * so its "wait" would hold the whole killed attempt (the line alert counts a retry's wait from `queuedAt` instead). */
export function longestWaitMin(msgs: { attempt: number; createdAt: Date; startedAt: Date | null }[]): number | null {
  const waits = msgs.filter((m) => m.startedAt && m.attempt === 1).map((m) => (m.startedAt!.getTime() - m.createdAt.getTime()) / 60_000);
  return waits.length ? Math.max(...waits) : null;
}

/** The report's numbers for the `hours` before `now`. */
export async function collectHealth(prisma: PrismaClient, hours = 24, now = new Date(), { serverFiles = true } = {}): Promise<Health> {
  const since = new Date(now.getTime() - hours * 3_600_000);
  const msgs = await prisma.message.findMany({
    where: { role: "agent", model: { not: null }, OR: [{ finishedAt: { gte: since } }, { createdAt: { gte: since } }] },
    select: { status: true, versionN: true, questions: true, biggerModel: true, text: true, attempt: true, createdAt: true, startedAt: true, costUsd: true, runSpec: true },
  });
  const failed: Record<string, number> = {};
  let done = 0, stopped = 0, waitedTooLong = 0, busy = 0;
  for (const m of msgs) {
    const e = endOf(m);
    if (e === "built" || e === "asked" || e === "too_big" || e === "answer") done++;
    else if (e === "stopped") stopped++;
    else if (e === "waited") waitedTooLong++;
    else if (e !== "busy") failed[e] = (failed[e] ?? 0) + 1;
    if (e === "server_busy") busy++;
  }
  // The retries' AI (Luka, 2026-12-05: "make sure nothing loops and use all of tokens"): every attempt of a retried build,
  // and what of it we paid: the killed attempts (runSpec.absorbedUsd, runs.service `retry`) or a "too busy" end's all.
  let retryUsd = 0, absorbedUsd = 0;
  for (const m of msgs) {
    const busyEnd = endOf(m) === "server_busy";
    if (m.attempt > 1) retryUsd += Number(m.costUsd ?? 0);
    if (busyEnd) absorbedUsd += Number(m.costUsd ?? 0);
    else if (m.attempt > 1) absorbedUsd += Number((m.runSpec as { absorbedUsd?: number } | null)?.absorbedUsd ?? 0);
  }
  const needsPerson = async (status: "parked" | "failed") => prisma.paddleEvent.count({ where: { status, processedAt: { gte: since } } });
  let host: HostHealth | null = null;
  if (serverFiles) try {
    host = JSON.parse(readFileSync(hostFile(), "utf8")) as HostHealth;
  } catch {
    host = null;
  }
  let apiStarts: number | null = serverFiles ? 0 : null;
  if (serverFiles) try {
    apiStarts = readFileSync(startsFile(), "utf8").split("\n").filter((l) => l && Date.parse(l) >= since.getTime()).length;
  } catch {
    /* none noted */
  }
  return {
    hours,
    builds: { done, failed, stopped },
    killed: { retried: msgs.filter((m) => m.attempt > 1).length, retriedBuilt: msgs.filter((m) => m.attempt > 1 && endOf(m) === "built").length, busy, retryUsd, absorbedUsd },
    queue: { longestWaitMin: longestWaitMin(msgs), waitedTooLong },
    apiStarts,
    spend: { monthUsd: await monthSpendOf(prisma, now), alertUsd: config.spend.alertUsd, capUsd: config.spend.capUsd },
    signups: await prisma.user.count({ where: { createdAt: { gte: since } } }),
    reports: await prisma.gameReport.count({ where: { createdAt: { gte: since } } }),
    payments: { parked: await needsPerson("parked"), failed: await needsPerson("failed") },
    host,
    hostStale: serverFiles && (!host?.at || now.getTime() - Date.parse(host.at) > 3_600_000),
    serverFiles,
  };
}

/** The message: what is off first (or "all OK"), then one line each of numbers. Pure: test/health-report.mjs. */
export function formatHealth(h: Health, now = new Date()): string {
  const off: string[] = [];
  const failedN = Object.values(h.builds.failed).reduce((a, b) => a + b, 0);
  const restarts = Object.entries(h.host?.containerRestarts ?? {}).filter(([, n]) => n > 0);
  if (h.host?.kernelOomKills24h) off.push(`${h.host.kernelOomKills24h} kernel OOM kill(s)`);
  if (h.payments.parked + h.payments.failed) off.push(`${h.payments.parked + h.payments.failed} payment event(s) not applied (parked ${h.payments.parked}, given up ${h.payments.failed}: admin events --status parked|failed)`);
  if (h.killed.busy) off.push(`${h.killed.busy} build(s) failed "too busy" (killed 3 times, or with retries off)`);
  if (h.killed.retried) off.push(`${h.killed.retried} build(s) killed by our server and retried`);
  if (h.queue.waitedTooLong) off.push(`${h.queue.waitedTooLong} build(s) waited too long and left the line`);
  if ((h.queue.longestWaitMin ?? 0) > 10) off.push(`a build waited ${Math.round(h.queue.longestWaitMin!)} min in line`);
  if (h.host?.api5xx24h) off.push(`${h.host.api5xx24h} API 5xx answer(s)`);
  if ((h.apiStarts ?? 0) > 1) off.push(`the API started ${h.apiStarts} times`);
  if (h.host?.startedLast24h?.length) off.push(`container(s) started: ${h.host.startedLast24h.join(", ")}`);
  if ((h.host?.diskUsedPct ?? 0) >= 80) off.push(`disk ${h.host!.diskUsedPct}% full${h.host!.buildCacheGB == null ? "" : ` (Docker's build cache ${h.host!.buildCacheGB} GB)`}`);
  if ((h.host?.memUsedPct ?? 0) >= 85) off.push(`memory ${h.host!.memUsedPct}% used`);
  if (h.spend.monthUsd >= h.spend.alertUsd) off.push(`Anthropic spend $${h.spend.monthUsd.toFixed(2)} past the $${h.spend.alertUsd} line`);
  if (failedN) off.push(`${failedN} build(s) failed`);
  if (h.reports) off.push(`${h.reports} new gallery report(s) to handle`);
  if (h.hostStale) off.push("the host's numbers are missing or old (host-health timer)");
  const tbilisi = new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
  const pct = (n: number | undefined) => (n == null ? "?" : `${n}%`);
  const reasons = Object.entries(h.builds.failed).map(([k, n]) => `${k} ${n}`).join(", ");
  return [
    `TypePlay daily report, last ${h.hours} h (${tbilisi} Tbilisi): ${off.length ? `needs a look: ${off.join("; ")}.` : "all OK."}`,
    `Builds: ${h.builds.done} done, ${failedN} failed${reasons ? ` (${reasons})` : ""}, ${h.builds.stopped} stopped. Killed by our server: ${h.killed.retried} (retried and built ${h.killed.retriedBuilt}, "too busy" ${h.killed.busy}); retries' AI $${h.killed.retryUsd.toFixed(2)} (we paid $${h.killed.absorbedUsd.toFixed(2)}).`,
    `Line: longest wait ${h.queue.longestWaitMin == null ? "-" : `${Math.round(h.queue.longestWaitMin)} min`}, waited too long ${h.queue.waitedTooLong}.`,
    h.serverFiles
      ? `Server: kernel OOM kills ${h.host?.kernelOomKills24h ?? "?"}, runner OOM count ${h.host?.runnerOomKills ?? "?"}, API 5xx ${h.host?.api5xx24h ?? "?"}, API starts ${h.apiStarts}, container restarts ${restarts.length ? restarts.map(([n, c]) => `${n} ${c}`).join(", ") : 0}, disk ${pct(h.host?.diskUsedPct)}${h.host?.buildCacheGB == null ? "" : ` (build cache ${h.host.buildCacheGB} GB)`}, memory ${pct(h.host?.memUsedPct)}.`
      : "Server: not shown here: the API's starts and the host's numbers (OOM kills, restarts, 5xx, disk, memory) are files on the server only; the 09:00 report has them, or `node deploy/deploy.mjs api-ssh \"cat /opt/typeplay-api/data/host-health.json\"`.",
    `Spend this month: $${h.spend.monthUsd.toFixed(2)} of the $${h.spend.alertUsd} warning line ($${h.spend.capUsd} cap). Sign-ups ${h.signups}. New gallery reports ${h.reports}. Payment events not applied ${h.payments.parked + h.payments.failed}.`,
  ].join("\n");
}

/** The next 09:00 in Tbilisi (UTC+4 all year: Georgia keeps no summer time) after `now`, as a UTC instant. */
export function nextReportAt(now = new Date(), hour = config.healthReport.hour): Date {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour - 4, 0, 0));
  while (at.getTime() <= now.getTime()) at.setUTCDate(at.getUTCDate() + 1);
  return at;
}

@Injectable()
export class HealthReport implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger("health");
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly hq: HqAlert,
  ) {}

  onApplicationBootstrap() {
    try {
      appendFileSync(startsFile(), `${new Date().toISOString()}\n`); // the report counts restarts from these
    } catch (e) {
      this.log.warn(`could not note this start: ${(e as Error).message}`);
    }
    // Only where HQ can be told (the live server); off with HEALTH_REPORT=0.
    if (config.healthReport.on && config.spend.hqAlertUrl) {
      let sent: string | null = null;
      try {
        sent = readFileSync(sentFile(), "utf8").trim();
      } catch {
        /* never sent */
      }
      if (dueOnBoot(new Date(), sent)) {
        this.log.warn(`today's health report was not sent (last: ${sent ?? "never"}): sending it now`);
        void this.send();
      }
      this.schedule();
    }
  }

  onApplicationShutdown() {
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule() {
    const at = nextReportAt();
    this.timer = setTimeout(() => void this.send().finally(() => this.schedule()), at.getTime() - Date.now());
    this.timer.unref();
    this.log.log(`daily health report at ${at.toISOString()}`);
  }

  async send() {
    try {
      const now = new Date();
      if (await this.hq.send(formatHealth(await collectHealth(this.prisma, 24, now), now))) writeFileSync(sentFile(), `${tbilisiDay(now)}\n`);
    } catch (e) {
      this.log.error(`health report: ${(e as Error).message}`);
    }
  }
}

