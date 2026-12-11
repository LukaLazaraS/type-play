"use client";

import { useEffect, useState } from "react";
import type { GalleryAsk } from "@typeplay/shared";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { SOURCE_KEY, SOURCE_SENT } from "@/lib/source";

/** Signed in: the source this browser kept (lib/source.ts) to the account, once per browser; tried again next page load. */
async function sendSource() {
  try {
    const from = localStorage.getItem(SOURCE_KEY);
    if (!from || localStorage.getItem(SOURCE_SENT)) return;
    await api.source(from);
    localStorage.setItem(SOURCE_SENT, "1");
  } catch {
    // storage off or offline: the next page load tries again
  }
}

/**
 * TypePlay asked to show one of the player's shared games in the gallery (the admin panel's "Ask the owner", 2026-12-11):
 * a toast on every page until they answer. Allow lists it (as the Share menu's gallery switch does); No thanks keeps it
 * out, and we don't ask again. Also sends where the account came from, once (lib/source.ts).
 */
export function GalleryAsks({ userId }: { userId: string }) {
  const [asks, setAsks] = useState<GalleryAsk[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void sendSource();
    api.galleryAsks().then((a) => live && setAsks(a), () => {});
    return () => {
      live = false;
    };
  }, [userId]);

  const answer = async (ask: GalleryAsk, allow: boolean) => {
    setBusy(ask.projectId);
    setError(null);
    try {
      await api.answerGalleryAsk(ask.projectId, allow);
      setAsks((a) => a.filter((x) => x.projectId !== ask.projectId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const ask = asks[0];
  if (!ask) return null;
  return (
    <Toast className="runnotice" role="status">
      <span className="runnotice__text">
        <strong>{ask.name}</strong>: may we show it in the gallery, on the Games page? {error}
      </span>
      <Button size="small" look="quiet" disabled={busy !== null} onClick={() => void answer(ask, false)}>
        No thanks
      </Button>
      <Button size="small" busy={busy === ask.projectId} busyLabel="Allowing…" onClick={() => void answer(ask, true)}>
        Allow
      </Button>
    </Toast>
  );
}
