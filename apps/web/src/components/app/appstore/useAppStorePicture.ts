"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type Fetched = { url: string; blob: Blob };

/** One fetch per picture and set while the page is open (as usePlayPicture.ts, in a cache of its own: the App Store's
 * icon.png and shot-N.png are other pictures than Google Play's of the same names). */
const fetched = new Map<string, { stamp: string | null; picture: Promise<Fetched> }>();
function pictureOf(projectId: string, name: string, stamp: string | null): Promise<Fetched> {
  const key = `${projectId}/${name}`;
  const had = fetched.get(key);
  if (had && had.stamp === stamp) return had.picture;
  if (had) void had.picture.then((p) => URL.revokeObjectURL(p.url), () => {});
  const picture = api.appstore.file(projectId, name).then((blob) => ({ url: URL.createObjectURL(blob), blob }));
  fetched.set(key, { stamp, picture });
  picture.catch(() => fetched.get(key)?.picture === picture && fetched.delete(key));
  return picture;
}

/** One App Store picture (icon.png, shot-N.png) as an object URL, fetched with the sign-in header (owner only,
 * no-store). `stamp` fetches again when a new set replaces the old one. Null while it loads and when it can't be had. */
export function useAppStorePicture(projectId: string, name: string | null, stamp: string | null): { picture: Fetched | null; failed: boolean } {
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
