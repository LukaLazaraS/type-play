// The retries' circuit breaker (Luka, 2026-12-05: "make sure nothing loops and use all of tokens"; apps/server/README.md
// "The build queue"). A build our server killed (the kernel's OOM killer, the runner lost) goes back to the front of the
// line at most twice (runs.service MAX_ATTEMPTS 3). On top of that cap: when KILL_TRIP or more runs are killed within
// KILL_WINDOW_MS, the server is in trouble and a retry would only start into the same squeeze, so the breaker opens: no
// more retries (each killed build ends with the plain "try again in a few minutes" line, nothing charged) and HQ is told
// once. A run that finishes cleanly closes it again. In memory: a restart starts it closed. Pure: test/breaker.mjs.

export const KILL_TRIP = 3;
export const KILL_WINDOW_MS = 15 * 60_000;

export class KillBreaker {
  private kills: number[] = [];
  private isOpen = false;

  constructor(
    private readonly trip = KILL_TRIP,
    private readonly windowMs = KILL_WINDOW_MS,
  ) {}

  /** Retries are off. */
  get open(): boolean {
    return this.isOpen;
  }

  /** The kills counted in the window before `now`. */
  recent(now = Date.now()): number {
    return this.kills.filter((t) => t > now - this.windowMs).length;
  }

  /** A run our server killed. True only for the kill that opens the breaker (HQ is told once, then). */
  kill(now = Date.now()): boolean {
    this.kills = [...this.kills.filter((t) => t > now - this.windowMs), now];
    if (this.isOpen || this.kills.length < this.trip) return false;
    this.isOpen = true;
    return true;
  }

  /** A run finished cleanly. True when that closed the breaker (retries on again, the kills forgotten). */
  clean(): boolean {
    if (!this.isOpen) return false;
    this.isOpen = false;
    this.kills = [];
    return true;
  }
}
