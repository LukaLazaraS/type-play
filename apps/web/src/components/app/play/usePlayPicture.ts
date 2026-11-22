"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type Fetched = { url: string; blob: Blob };

/** One fetch per picture and set while the page is open: stepping back to the pictures (or the Console step's files)
 * shows them at once instead of fetching eight screenshots of a megabyte or more again (impeccable audit, 2026-11-22).
 * A new set (another `stamp`) replaces the picture and frees the old one; a failed fetch is forgotten, so a later visit
 * tries again. */
const fetched = new Map<string, { stamp: string | null; picture: Promise<Fetched> }>();
function pictureOf(projectId: string, name: string, stamp: string | null): Promise<Fetched> {
  const key = `${projectId}/${name}`;
  const had = fetched.get(key);
  if (had && had.stamp === stamp) return had.picture;
  if (had) void had.picture.then((p) => URL.revokeObjectURL(p.url), () => {});
  const picture = api.play.file(projectId, name).then((blob) => ({ url: URL.createObjectURL(blob), blob }));
  fetched.set(key, { stamp, picture });
  picture.catch(() => fetched.get(key)?.picture === picture && fetched.delete(key));
  return picture;
}

/**
 * One store picture of the game (icon.png, feature.jpg, shot-N.png) as an object URL. The API sends them only to the
 * signed-in owner (no-store), so each is fetched with the sign-in header, as useAppIcon does (kept as above).
 * `stamp` (the set's time) fetches again when a new set replaces the old one. Null while it loads, and when it can't be
 * had: the frame keeps its room and says so.
 */
export function usePlayPicture(projectId: string, name: string | null, stamp: string | null): { picture: Fetched | null; failed: boolean } {
  const [got, setGot] = useState<{ key: string; picture: Fetched | null; failed: boolean } | null>(null);
  const key = `${name}@${stamp}`;
  useEffect(() => {
    if (!name) return;
    let live = true;
    pictureOf(projectId, name, stamp).then(
      (picture) => live && setGot({ key, picture, failed: false }),
      () => live && setGot({ key, picture: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [projectId, name, stamp, key]);
  return got && got.key === key ? { picture: got.picture, failed: got.failed } : { picture: null, failed: false };
}
