"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { AppStoreProgress, AppStoreState, UpdateAppStoreBody } from "@typeplay/shared";
import { api, ApiFailure } from "@/lib/api";

/** Two bodies as one: the later one wins, its objects merged one level deep (as the API merges them). */
export function mergeBodies(a: UpdateAppStoreBody, b: UpdateAppStoreBody): UpdateAppStoreBody {
  const out: UpdateAppStoreBody = { ...a, ...b };
  if (a.account || b.account) out.account = { ...a.account, ...b.account };
  if (a.listing || b.listing) out.listing = { ...a.listing, ...b.listing };
  return out;
}

/** The progress with a change in it, as the API will have it (so a tick shows at once). */
export function applyBody(p: AppStoreProgress, b: UpdateAppStoreBody): AppStoreProgress {
  return {
    ...p,
    account: b.account ? { ...p.account, ...b.account } : p.account,
    listing: b.listing ? { ...p.listing, ...b.listing } : p.listing,
    shots: b.shots !== undefined ? b.shots : p.shots,
    ratingConfirmed: b.ratingConfirmed ?? p.ratingConfirmed,
    privacyConfirmed: b.privacyConfirmed ?? p.privacyConfirmed,
    consoleDone: b.consoleDone ?? p.consoleDone,
  };
}

export type SaveState = "idle" | "saving" | "saved" | "failed";
export type Save = (body: UpdateAppStoreBody, opts?: { delay?: number }) => void;

/**
 * The App Store wizard's saving, as the Play wizard's (usePlaySave.ts): every tick and edit is a PATCH, one at a time and
 * in order, the changes made while one is on its way sent together after it; the change shows at once; typed words wait
 * `delay` ms; whatever waits is sent when the page is hidden or left (keepalive), so a reload loses nothing. A refused
 * change (400) is dropped and the API's state read again; a lost connection keeps it for the next change.
 */
export function useAppStoreSave(projectId: string, enabled: boolean, setState: Dispatch<SetStateAction<AppStoreState | null>>, reload: () => Promise<void>) {
  const pending = useRef<UpdateAppStoreBody | null>(null);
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
        while (on.current && pending.current) {
          const body = pending.current;
          pending.current = null;
          setSaving("saving");
          try {
            const next = await api.appstore.update(projectId, body, { keepalive });
            if (!pending.current) setState(next);
            setSaving(pending.current ? "saving" : "saved");
            setError(null);
          } catch (e) {
            setSaving("failed");
            setError(e instanceof Error ? e.message : String(e));
            if (e instanceof ApiFailure && e.status === 400) void reload();
            else {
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
