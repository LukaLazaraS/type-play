// Live run events per project, in memory (one server process). Package 5 may swap this for
// Postgres LISTEN/NOTIFY or Redis when there is more than one process.
import { Injectable } from "@nestjs/common";
import type { RunEvent, RunNotice } from "@typeplay/shared";

type Listener = (e: RunEvent) => void;
type NoticeListener = (n: RunNotice, id: number) => void;
/** A game stream's listener, with whose stream it is and how to end it (pair developing: a member taken out). */
type Watcher = { fn: Listener; userId: string | null; end: (() => void) | null };

/** Open streams one user may hold, of the account and of games together: one more ends the oldest. */
const MAX_STREAMS = 10;

/** How long an account's notices are kept for a page that reconnects (Last-Event-ID), and how many at most. */
const KEEP_MS = 30 * 60_000;
const KEEP_MAX = 20;

@Injectable()
export class EventBus {
  private readonly listeners = new Map<string, Set<Watcher>>();
  /** The account streams (GET /me/events, notifications 2026-10-29), by user. */
  private readonly accounts = new Map<string, Set<NoticeListener>>();
  /** Each account's recent notices with their event ids (server ms), oldest first. */
  private readonly recent = new Map<string, { id: number; notice: RunNotice }[]>();
  private lastId = 0;
  /** How to end each user's open streams, oldest first. */
  private readonly open = new Map<string, Set<(replaced: boolean) => void>>();

  /**
   * A stream of the user's opened. Past MAX_STREAMS their oldest ends as `replaced` (its page then waits until it is
   * looked at, so two tabs don't push each other out in turns). Returns what to call when this one closes.
   */
  opened(userId: string, end: (replaced: boolean) => void): () => void {
    let set = this.open.get(userId);
    if (!set) this.open.set(userId, (set = new Set()));
    set.add(end);
    if (set.size > MAX_STREAMS) {
      const [oldest] = set;
      set.delete(oldest);
      oldest(true);
    }
    return () => {
      set.delete(end);
      if (!set.size && this.open.get(userId) === set) this.open.delete(userId);
    };
  }

  /** The account was closed: every stream of theirs ends. */
  endAll(userId: string) {
    for (const end of [...(this.open.get(userId) ?? [])]) end(false);
  }

  /** `who`: whose stream it is and how to end it, so taking someone out of a game (pair developing) ends theirs (`kick`). */
  subscribe(projectId: string, fn: Listener, who?: { userId: string; end: () => void }): () => void {
    let set = this.listeners.get(projectId);
    if (!set) this.listeners.set(projectId, (set = new Set()));
    const w: Watcher = { fn, userId: who?.userId ?? null, end: who?.end ?? null };
    set.add(w);
    return () => {
      set.delete(w);
      if (!set.size) this.listeners.delete(projectId);
    };
  }

  emit(projectId: string, e: RunEvent) {
    for (const w of this.listeners.get(projectId) ?? []) {
      try {
        w.fn(e);
      } catch {
        // a broken stream must not stop the others
      }
    }
  }

  /** Someone is out of the game (removed, or they left): each of their streams of it hears `removed`, then ends. */
  kick(projectId: string, userId: string) {
    for (const w of [...(this.listeners.get(projectId) ?? [])]) {
      if (w.userId !== userId) continue;
      try {
        w.fn({ type: "removed" });
        w.end?.();
      } catch {
        // a broken stream must not stop the others
      }
    }
  }

  /** An event id: the server's clock in ms, never the same twice nor going back while this process runs. */
  nextId(): number {
    this.lastId = Math.max(Date.now(), this.lastId + 1);
    return this.lastId;
  }

  subscribeAccount(userId: string, fn: NoticeListener): () => void {
    let set = this.accounts.get(userId);
    if (!set) this.accounts.set(userId, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (!set.size) this.accounts.delete(userId);
    };
  }

  /** A build of the account's ended: to its open pages now, and kept a while for the ones that reconnect. */
  notify(userId: string, notice: RunNotice) {
    const id = this.nextId();
    // Accounts whose newest notice is past the time go (nothing else would drop them).
    for (const [user, list] of this.recent) if (list[list.length - 1].id <= id - KEEP_MS) this.recent.delete(user);
    const kept = (this.recent.get(userId) ?? []).filter((k) => k.id > id - KEEP_MS);
    kept.push({ id, notice });
    this.recent.set(userId, kept.slice(-KEEP_MAX));
    for (const fn of this.accounts.get(userId) ?? []) {
      try {
        fn(notice, id);
      } catch {
        // a broken stream must not stop the others
      }
    }
  }

  /** The account's kept notices after event id `after` (what a reconnecting page missed). */
  noticesAfter(userId: string, after: number): { id: number; notice: RunNotice }[] {
    const now = Date.now();
    const kept = (this.recent.get(userId) ?? []).filter((k) => k.id > now - KEEP_MS);
    if (kept.length) this.recent.set(userId, kept);
    else this.recent.delete(userId);
    return kept.filter((k) => k.id > after);
  }
}
