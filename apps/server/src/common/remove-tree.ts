// Deletes a folder a runner job may have made (an export's delivery folder in a game). A game's own script can nest folders
// deeper than a path may be long (4,096 bytes on Linux), where rmSync, which works with whole paths, throws; `rm` walks by
// relative steps. Never throws: what couldn't go is logged and left, so the clean-up it is part of goes on.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { Logger } from "@nestjs/common";

export function removeTree(path: string): void {
  try {
    if (process.platform !== "linux") return rmSync(path, { recursive: true, force: true });
    const r = spawnSync("/bin/rm", ["-rf", "--", path], { stdio: ["ignore", "ignore", "pipe"], env: {} });
    if (r.error || r.status !== 0) throw r.error ?? new Error(String(r.stderr).slice(0, 200));
  } catch (e) {
    new Logger("remove-tree").error(`could not delete ${path}: ${(e as Error).message.slice(0, 300)}`);
  }
}
