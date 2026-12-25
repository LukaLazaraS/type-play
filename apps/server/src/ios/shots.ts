// The App Store screenshots: the Play wizard's store job (play/job.ts, the runner's `store` kind on the live server) with
// --device iphone, so the hidden browser plays the game at 1206×2622 (or 2622×1206), App Store Connect's required iPhone
// class. The pictures land in the game's gdignored export/store/<setId>/; each is read like any game file (no links, a
// size cap), checked by its own bytes, and moved to the wizard's folder.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Genre } from "@typeplay/shared";
import { removeTree } from "../common/remove-tree.js";
import { config } from "../env.js";
import { readGameFile } from "../games/files.js";
import { startStoreJob } from "../play/job.js";
import { pictureFacts } from "../play/pictures.js";
import { projectDir } from "../runs/runs.service.js";

export interface IosShotsJob {
  projectId: string;
  setId: string;
  /** The wizard's folder for this set (data/appstore/<projectId>/<setId>). */
  out: string;
  commit: string;
  orientation: "portrait" | "landscape";
  name: string;
  genre: Genre | null;
  size: { width: number; height: number };
}

const SHOT_MAX = 12 << 20;

/** Runs the capture and keeps shot-1 … shot-N of the exact size; throws with a plain sentence otherwise. */
export async function iosShots(j: IosShotsJob): Promise<number> {
  const dir = projectDir(j.projectId);
  const logFile = join(config.dataDir, "logs", `appstore-${j.projectId}-${j.setId}.log`);
  const handle = startStoreJob({ dir, setId: j.setId, commit: j.commit, orientation: j.orientation, name: j.name, genre: j.genre, icon: null, logFile, device: "iphone" });
  const timer = setTimeout(() => handle.kill(), config.play.timeoutMin * 60_000);
  try {
    const r = await handle.done;
    if (r.code !== 0 || !r.store?.ok) throw new Error(r.store && !r.store.ok && r.store.error ? r.store.error : `the capture ended with ${r.error ?? "no result"}`);
    mkdirSync(j.out, { recursive: true });
    let n = 0;
    for (const s of r.store.shots.slice(0, 10)) {
      const data = readGameFile(dir, `export/store/${j.setId}/${s.name}`, SHOT_MAX);
      const f = await pictureFacts(data);
      if (f.format !== "png" || f.width !== j.size.width || f.height !== j.size.height) throw new Error(`${s.name} came out ${f.width}×${f.height} instead of ${j.size.width}×${j.size.height}`);
      writeFileSync(join(j.out, `shot-${++n}.png`), data);
    }
    if (!n) throw new Error("no pictures came out");
    return n;
  } finally {
    clearTimeout(timer);
    removeTree(join(dir, "export", "store", j.setId));
  }
}
