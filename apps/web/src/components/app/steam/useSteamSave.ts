"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { SteamProgress, SteamState, UpdateSteamBody } from "@typeplay/shared";
import { api, ApiFailure } from "@/lib/api";
import type { SaveState } from "@/components/app/play/usePlaySave";

/** Two bodies as one: the later one wins, its objects merged one level deep (as the API merges them). */
export function mergeSteam(a: UpdateSteamBody, b: UpdateSteamBody): UpdateSteamBody {
  const out: UpdateSteamBody = { ...a, ...b };
  if (a.account || b.account) out.account = { ...a.account, ...b.account };
  if (a.texts || b.texts) out.texts = { ...a.texts, ...b.texts };
  if (a.release || b.release) out.release = { ...a.release, ...b.release };
  return out;
}

/** The progress with a change in it, as the API will have it (so a tick shows at once). */
export function applySteam(p: SteamProgress, b: UpdateSteamBody): SteamProgress {
  return {
    ...p,
    ...("appId" in b ? { appId: b.appId ?? null } : {}),
    ...("depotId" in b ? { depotId: b.depotId ?? null } : {}),
    uploaded: b.uploaded ?? p.uploaded,
    picturesUp: b.picturesUp ?? p.picturesUp,
    textsDone: b.textsDone ?? p.textsDone,
    account: b.account ? { ...p.account, ...b.account } : p.account,
    texts: b.texts ? { ...p.texts, ...b.texts } : p.texts,
    release: b.release ? { ...p.release, ...b.release } : p.release,
  };
}

export type SteamSave = (body: UpdateSteamBody, opts?: { delay?: number }) => void;

/** The Play wizard's saver (usePlaySave) for the Steam guide: one PATCH at a time, in order, changes made meanwhile sent
 * together after it; typed words wait `delay` ms; what waits goes when the page is hidden or left (keepalive). A refused
 * change (400) is dropped and the state read again; a lost connection keeps it for the next change. */
export function useSteamSave(projectId: string, enabled: boolean, setState: Dispatch<SetStateAction<SteamState | null>>, reload: () => Promise<void>) {
  const pending = useRef<UpdateSteamBody | null>(null);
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
            const next = await api.steam.update(projectId, body, { keepalive });
            if (!pending.current) setState(next);
            setSaving(pending.current ? "saving" : "saved");
            setError(null);
          } catch (e) {
            setSaving("failed");
            setError(e instanceof Error ? e.message : String(e));
            if (e instanceof ApiFailure && e.status === 400) void reload();
            else {
              pending.current = mergeSteam(body, pending.current ?? {});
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

  const save = useCallback<SteamSave>(
    (body, { delay = 0 } = {}) => {
      setState((s) => (s ? { ...s, progress: applySteam(s.progress, body) } : s));
      pending.current = mergeSteam(pending.current ?? {}, body);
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
