// A first build's playable core (2026-12-26; packages/agent/tools/early.mjs, run.mjs --early): the game as its first step
// left it, checked and good, published so the player can play while the later steps go on (runs.service `publishCore`).
// Its files come in a folder of their own, DATA_DIR/early/<project>, never the game's: that one is the agent's until the
// run ends. On this PC run.mjs writes there itself; on the live server the runner does (runner.mjs `takeEarly`).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { config } from "../env.js";

/** What the agent says about its core (its `core` event). */
export interface Core {
  /** The core's commit in the game folder. */
  commit: string;
  /** The AI it took: its own work and the calls before it, dollars. */
  costUsd: number;
  minutes: number;
}

/** A core that was published: the game's version 1 until its build ends. Kept in Message.runSpec (JSON, so a type and not an
 * interface), and its cost with it survives a restart of the API. */
export type PublishedCore = {
  buildId: string;
  commit: string;
  /** What the player pays when nothing better comes after it, dollars. */
  usd: number;
  poster: boolean;
  shot: boolean;
  /** When it was published (ISO). */
  at: string;
  /** Its AI is in the message's cost and the Free kill switch's day already (a server that went down counted it). */
  counted?: boolean;
  /** Its files are gone from the games origin, or are the game's own for good (runs.service `sweepCores`). */
  swept: boolean;
};

/** The core's build id: `-v0`, so the game's saves are the finished one's too (play.html keeps them by the id without -v<n>). */
export const coreBuildId = (projectId: string) => `${projectId}-v0`;

export const earlyDirOf = (projectId: string) => join(config.dataDir, "early", projectId);

/** The run is over: its core's folder goes. Never throws. */
export function removeEarly(projectId: string): void {
  try {
    rmSync(earlyDirOf(projectId), { recursive: true, force: true });
  } catch {
    // held by a scanner for a moment: it goes with the game
  }
}
