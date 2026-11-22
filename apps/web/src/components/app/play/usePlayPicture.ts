"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type Fetched = { url: string; blob: Blob };

/**
 * One store picture of the game (icon.png, feature.jpg, shot-N.png) as an object URL. The API sends them only to the
 * signed-in owner (no-store), so each is fetched with the sign-in header, as useAppIcon does, and revoked on leave.
 * `stamp` (the set's time) fetches again when a new set replaces the old one. Null while it loads, and when it can't be
 * had: the frame keeps its room and says so.
 */
export function usePlayPicture(projectId: string, name: string | null, stamp: string | null): { picture: Fetched | null; failed: boolean } {
  const [got, setGot] = useState<{ key: string; picture: Fetched | null; failed: boolean } | null>(null);
  const key = `${name}@${stamp}`;
  useEffect(() => {
    if (!name) return;
    let live = true;
    let made: string | null = null;
    api.play.file(projectId, name).then(
      (blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setGot({ key, picture: { url: made, blob }, failed: false });
      },
      () => live && setGot({ key, picture: null, failed: true }),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [projectId, name, key]);
  return got && got.key === key ? { picture: got.picture, failed: got.failed } : { picture: null, failed: false };
}
