"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { PlayProgress, PlayState, UpdatePlayBody } from "@typeplay/shared";
import { api, ApiFailure } from "@/lib/api";

/** Two bodies as one: the later one wins, its objects merged one level deep (as the API merges them). */
export function mergeBodies(a: UpdatePlayBody, b: UpdatePlayBody): UpdatePlayBody {
  const out: UpdatePlayBody = { ...a, ...b };
  if (a.account || b.account) out.account = { ...a.account, ...b.account };
  if (a.listing || b.listing) out.listing = { ...a.listing, ...b.listing };
  if (a.closedTest || b.closedTest) out.closedTest = { ...a.closedTest, ...b.closedTest };
  return out;
}

/** The progress with a change in it, as the API will have it (so a tick shows at once). */
export function applyBody(p: PlayProgress, b: UpdatePlayBody): PlayProgress {
  return {
    ...p,
    account: b.account ? { ...p.account, ...b.account } : p.account,
    listing: b.listing ? { ...p.listing, ...b.listing } : p.listing,
    closedTest: b.closedTest ? { ...p.closedTest, ...b.closedTest } : p.closedTest,
    shots: b.shots !== undefined ? b.shots : p.shots,
    ratingConfirmed: b.ratingConfirmed ?? p.ratingConfirmed,
    uploadedVersionCode: b.uploadedVersionCode !== undefined ? b.uploadedVersionCode : p.uploadedVersionCode,
    consoleDone: b.consoleDone ?? p.consoleDone,
  };
}

export type SaveState = "idle" | "saving" | "saved" | "failed";
export type Save = (body: UpdatePlayBody, opts?: { delay?: number }) => void;

/**
 * Every tick and edit of the wizard is a PATCH (decision 2 of the job): one at a time, in order, the changes made while
 * one is on its way sent together after it, so an older answer never overwrites a newer change. The change shows at once
 * (applied to the progress here); the API's answer (the new steps and checks) is taken when nothing newer waits. Typed
 * words wait `delay` ms; whatever waits is sent when the page is hidden or left (keepalive), so a reload loses nothing.
 * A refused change (400) is dropped and the API's state read again; a lost connection keeps it for the next change.
 * `enabled` false (before Android setup): changes wait, and go when it turns true.
 */
export function usePlaySave(projectId: string, enabled: boolean, setState: Dispatch<SetStateAction<PlayState | null>>, reload: () => Promise<void>) {
  const pending = useRef<UpdatePlayBody | null>(null);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = useRef(enabled);
  const [saving, setSaving] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);

  const flush = useCallback(
    async (keepalive = false) => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (!on.current || inFlight.current || !pending.current) return;
      inFlight.current = true;
      try {
        // One at a time: what came while one was on its way goes next, together.
        while (on.current && pending.current) {
          const body = pending.current;
          pending.current = null;
          setSaving("saving");
          try {
            const next = await api.play.update(projectId, body, { keepalive });
            if (!pending.current) setState(next);
            setSaving(pending.current ? "saving" : "saved");
            setError(null);
          } catch (e) {
            setSaving("failed");
            setError(e instanceof Error ? e.message : String(e));
            if (e instanceof ApiFailure && e.status === 400) void reload();
            else {
              // Kept for the next change (or the page being hidden), not tried again in a loop.
              pending.current = mergeBodies(body, pending.current ?? {});
              break;
            }
          }
        }
      } finally {
        inFlight.current = false;
      }
    },
    [projectId, setState, reload],
  );

  const save = useCallback<Save>(
    (body, { delay = 0 } = {}) => {
      setState((s) => (s ? { ...s, progress: applyBody(s.progress, body) } : s));
      pending.current = mergeBodies(pending.current ?? {}, body);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (delay > 0) timer.current = setTimeout(() => void flush(), delay);
      else void flush();
    },
    [setState, flush],
  );

  useEffect(() => {
    on.current = enabled;
    if (enabled && pending.current) void flush();
  }, [enabled, flush]);

  // A reload, a closed tab, a phone switching apps: what waits goes now.
  useEffect(() => {
    const away = () => void flush(true);
    const hidden = () => document.visibilityState === "hidden" && away();
    window.addEventListener("pagehide", away);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", away);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush]);

  return { save, flush, saving, error, waiting: () => !!pending.current || inFlight.current };
}
