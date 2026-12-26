// The playable core of a first build, kept aside for the server (run.mjs --early <dir>, 2026-12-26): the player plays it
// while the later steps go on. Those steps change the game folder at once, so what publishing reads (apps/server
// games/publish.ts and runs.service `publishCore`) is copied out of it first, under the same relative paths. The folder is
// outside the game's: never in its git, a reset, a download or a store build. On the live server the runner hands it on to
// the API (apps/server/runner/runner.mjs `takeEarly`, which has this list too).
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PACK = 'export/web/index.pck';
export const EARLY_FILES = [PACK, 'export/screenshot-start.png', 'export/screenshot-card.png', 'export/screenshot-play.png', 'project.godot', 'PLATFORM', 'GENRE'];

/** Copies the game's files as they are now into `to` (emptied first). False when there is no pack to play, or a copy
 * failed: the build then goes on as it always did, and the player gets the game at the end. */
export function keepCore(dir, to) {
  try {
    rmSync(to, { recursive: true, force: true });
    for (const f of EARLY_FILES) {
      if (!existsSync(join(dir, f))) continue;
      mkdirSync(dirname(join(to, f)), { recursive: true });
      copyFileSync(join(dir, f), join(to, f));
    }
    return existsSync(join(to, PACK));
  } catch (e) {
    console.log(`core not kept for playing early: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`);
    return false;
  }
}
