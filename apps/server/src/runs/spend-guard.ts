// The Anthropic spend stop (2026-11-30; docs/parked.md row 24). TypePlay's org is on Anthropic's Start tier: at its
// monthly spend cap ($500) every model call answers HTTP 429 `enforced_spend_limit_reached` until 00:00 UTC on the 1st,
// and with no money left on the account it answers 400 "Your credit balance is too low". Either way no build can work,
// so the key proxy (key-proxy.ts) trips this guard on the first such answer:
//   - every running build stops at once and nothing is charged (runs.service `stopForPause`, FAILED_TEXT.paused);
//   - new builds, and queued ones at their turn, are refused with one plain line (credits.service, queue.service);
//   - HQ is told at once (notify/hq-alert.ts), once per episode, and again when builds work again.
// How it clears by itself: the spend cap's pause ends at 00:00 UTC on the 1st (Anthropic's own reset); a low balance's
// after 15 minutes, when the next build tries again (credits bought, or auto-reload: it works and the episode ends; still
// empty: it trips again, refunded, no second alert). `admin builds resume` ends a pause early (the cap raised mid-month).
// Also the early warning: once per UTC month, when the month's API spend (the larger of what each build reported and what
// the key proxy metered, as admin stats counts it) passes API_SPEND_ALERT_USD ($300), HQ is told, so Luka can ask
// Anthropic for a higher tier before builds stop.
// State: one small JSON file (SPEND_STATE_FILE, default data/api-spend.json), so a pause and the month's alert survive a
// restart and the admin CLI (another process) can end a pause; re-read when its mtime changes.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Injectable, Logger } from "@nestjs/common";
import { config } from "../env.js";
import { HqAlert } from "../notify/hq-alert.js";
import { PrismaService } from "../prisma.js";

export type OutOfMoney = "spend_limit" | "low_balance";

/** What the player reads: on a build that was stopped, and on a build that can't start. */
export const PAUSED_LINE = "Builds are paused for now. Your credits are safe: nothing was charged. Try again later.";
/** What the game agent gets back instead of Anthropic's answer: a 400, which Claude Code does not retry. */
export const PAUSED_FOR_AGENT = "TypePlay has paused builds for now. Stop working on this game.";

/** A low balance's pause: the next build tries again after this long. */
export const LOW_BALANCE_PAUSE_MS = 15 * 60_000;
/** How often the month's spend is summed at most (after each build's end). */
const MONTH_CHECK_MS = 5 * 60_000;
/** An episode already told is told again only after this long (a low balance that stays for days). */
const RETELL_MS = 6 * 3600_000;

export interface SpendState {
  /** Builds are refused until `until` (ISO). */
  paused: { kind: OutOfMoney; since: string; until: string } | null;
  /** The last trip HQ was told about; cleared (and HQ told "working again") by the next model call that works. */
  episode: { kind: OutOfMoney; toldAt: string } | null;
  /** The UTC month ("2026-12") whose spend alert went out. */
  monthAlerted: string | null;
}
const EMPTY: SpendState = { paused: null, episode: null, monthAlerted: null };

/** Anthropic's answer says the account is out of money, and which way; null for any other error. */
export function outOfMoney(status: number, body: string): OutOfMoney | null {
  if (status === 429 && /enforced_spend_limit|spend limit/i.test(body)) return "spend_limit";
  if (status >= 400 && status < 500 && /credit balance is too low/i.test(body)) return "low_balance";
  return null;
}

/** 00:00 UTC on the 1st of the next month. */
export const nextMonthUtc = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const when = (iso: string) => `${iso.replace("T", " ").slice(0, 16)} UTC`;

export function readSpendState(file = config.spend.stateFile): SpendState {
  try {
    return { ...EMPTY, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<SpendState>) };
  } catch {
    return { ...EMPTY };
  }
}

export function writeSpendState(state: SpendState, file = config.spend.stateFile) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${file}.tmp`, file);
}

/** The month's API spend so far (UTC), in dollars: each build's larger of reported and metered (admin stats' sum; the daily
 * health report's too, notify/health-report.ts). */
export async function monthSpendOf(prisma: Pick<PrismaService, "$queryRaw">, now = new Date()): Promise<number> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await prisma.$queryRaw<{ usd: number | null }[]>`
    SELECT sum(greatest(coalesce("costUsd", 0), coalesce("meteredUsd", 0)))::float AS usd
    FROM "Message" WHERE role = 'agent' AND coalesce("finishedAt", "createdAt") >= ${from}`;
  return Number(rows[0]?.usd ?? 0);
}

@Injectable()
export class SpendGuard {
  private readonly log = new Logger("spend");
  private state: SpendState = { ...EMPTY };
  private mtime = -1;
  private readonly listeners: (() => void)[] = [];
  private monthCheckedAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly alert: HqAlert,
  ) {}

  /** The state as the file has it now (the admin CLI may have changed it). */
  private current(): SpendState {
    let m = -1;
    try {
      m = statSync(config.spend.stateFile).mtimeMs;
    } catch {
      /* no file yet */
    }
    if (m !== this.mtime) {
      this.mtime = m;
      this.state = m < 0 ? { ...EMPTY } : readSpendState();
    }
    return this.state;
  }

  private save(state: SpendState) {
    this.state = state;
    try {
      writeSpendState(state);
      this.mtime = statSync(config.spend.stateFile).mtimeMs;
    } catch (e) {
      this.log.error(`spend state not saved: ${e}`); // kept in memory: the pause still holds until a restart
    }
  }

  /** Runs once per trip, synchronously, before the agent hears the error (runs.service stops every build). */
  onTrip(listener: () => void) {
    this.listeners.push(listener);
  }

  /** The pause in force now, or null. */
  pausedNow(now = new Date()): SpendState["paused"] {
    const p = this.current().paused;
    return p && Date.parse(p.until) > now.getTime() ? p : null;
  }

  /** The key proxy saw Anthropic say the account is out of money. */
  trip(kind: OutOfMoney, now = new Date()) {
    const s = this.current();
    const already = this.pausedNow(now);
    const until = kind === "spend_limit" ? nextMonthUtc(now) : new Date(now.getTime() + LOW_BALANCE_PAUSE_MS);
    const tell = !s.episode || s.episode.kind !== kind || now.getTime() - Date.parse(s.episode.toldAt) > RETELL_MS;
    this.save({
      ...s,
      paused: { kind, since: already?.since ?? now.toISOString(), until: until.toISOString() },
      episode: tell ? { kind, toldAt: now.toISOString() } : s.episode,
    });
    if (!already) this.log.error(`builds paused: ${kind} (until ${when(until.toISOString())})`);
    for (const l of this.listeners) {
      try {
        l();
      } catch (e) {
        this.log.error(`pause listener: ${e}`);
      }
    }
    if (tell) {
      void this.alert.send(
        kind === "spend_limit"
          ? `TypePlay: builds are PAUSED. Anthropic says the org's monthly spend limit is reached (HTTP 429 enforced_spend_limit_reached). Running builds were stopped, nothing charged; new builds are refused until ${when(until.toISOString())}, when Anthropic resets it. To restart sooner: raise the limit or tier at platform.claude.com (Request tier increase), then on the server: npm run admin -w @typeplay/server -- builds resume`
          : `TypePlay: builds are PAUSED. Anthropic says the API credit balance is too low (HTTP 400). Running builds were stopped, nothing charged. Add credits at platform.claude.com > Billing (auto-reload on); builds try again every 15 minutes by themselves.`,
      );
    }
  }

  /** A model call worked: an episode HQ was told about is over. Cheap: memory only unless there is one. */
  ok() {
    const s = this.state.episode ? this.current() : this.state;
    if (!s.episode) return;
    const kind = s.episode.kind;
    this.save({ ...s, paused: null, episode: null });
    this.log.log(`builds work again (after ${kind})`);
    void this.alert.send(`TypePlay: builds work again (the ${kind === "spend_limit" ? "monthly spend limit" : "low balance"} pause is over).`);
  }

  /** The month's API spend so far (UTC), in dollars: each build's larger of reported and metered (admin stats' sum). */
  async monthSpendUsd(now = new Date()): Promise<number> {
    return monthSpendOf(this.prisma, now);
  }

  /** After a build's end: tells HQ once per UTC month when the month's spend passes API_SPEND_ALERT_USD. Never throws. */
  async checkMonth(now = new Date(), force = false): Promise<void> {
    if (!force && now.getTime() - this.monthCheckedAt < MONTH_CHECK_MS) return;
    this.monthCheckedAt = now.getTime();
    try {
      const month = monthOf(now);
      if (this.current().monthAlerted === month) return;
      const usd = await this.monthSpendUsd(now);
      if (usd < config.spend.alertUsd) return;
      this.save({ ...this.current(), monthAlerted: month });
      await this.alert.send(
        `TypePlay: API spend this month (${month}, UTC) is $${usd.toFixed(2)}, past the $${config.spend.alertUsd} warning line of the org's monthly cap (Start tier: $500; at the cap every build stops until the 1st). Ask Anthropic for a higher tier now: platform.claude.com > Limits > Request tier increase.`,
      );
    } catch (e) {
      this.log.error(`month spend check: ${e}`);
    }
  }
}

// `admin builds status|resume` (src/admin.ts): read the pause, or end it early (the spend cap raised mid-month).
export const BUILDS_USAGE = "admin builds status | builds resume";
export function buildsAdmin(args: string[]): void {
  const [what] = args;
  const s = readSpendState();
  const paused = s.paused && Date.parse(s.paused.until) > Date.now() ? s.paused : null;
  if (what === "status") {
    console.log(paused ? `builds PAUSED: ${paused.kind} since ${when(paused.since)}, until ${when(paused.until)}` : "builds run (no pause)");
    console.log(`month alert sent for: ${s.monthAlerted ?? "-"}; state ${config.spend.stateFile}`);
    return;
  }
  if (what !== "resume") throw new Error(`usage: ${BUILDS_USAGE}`);
  writeSpendState({ ...s, paused: null });
  console.log(paused ? `pause ended (was ${paused.kind}); the next build tries the API again` : "no pause to end");
}
