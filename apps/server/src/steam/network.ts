// The network classes a game names, for the AI disclosure's Live-Generated line (logic.ts steamAiText): a Windows build
// has no permission list to read, so the game's folder is read instead. Scripts (.gd) and the text scenes and resources
// (.tscn, .tres): a scene can hold an HTTPRequest node, or a script inside it, without any .gd naming the class
// (validation r1 item 3). Binary .scn/.res aren't read: the agent writes text files only.
import { readdirSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { readGameFile } from "../games/files.js";
import { networkIn } from "./logic.js";

/** The files read: Godot's text formats that can name a class. */
export const NETWORK_FILE_RE = /\.(gd|tscn|tres)$/;
/** At most this many files read, each up to 4 MB (a scene can carry a mesh), 8 folders deep; the top level's export and test
 * folders (not in the build) and dot folders left out. */
const MAX_FILES = 600;
const MAX_BYTES = 4 << 20;
const MAX_DEPTH = 8;

/** The classes found, and whether every file that could name one was read (a file too big or past the caps: not, and
 * then "none found" is no proof of none). */
export function networkOfFolder(dir: string): { classes: string[]; complete: boolean } {
  const found = new Set<string>();
  let read = 0;
  let complete = true;
  const walk = (rel: string, depth: number) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(join(dir, rel), { withFileTypes: true });
    } catch {
      if (rel) complete = false;
      return;
    }
    for (const e of entries) {
      // The export filter's folders (export/*, test/*: runner/windows-prepare.mjs) are the top level's only.
      if (e.name.startsWith(".") || (!rel && (e.name === "export" || e.name === "test"))) continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth >= MAX_DEPTH) complete = false;
        else walk(p, depth + 1);
      } else if (e.isFile() && NETWORK_FILE_RE.test(e.name)) {
        if (read >= MAX_FILES) {
          complete = false;
          continue;
        }
        read++;
        try {
          for (const n of networkIn(readGameFile(dir, p, MAX_BYTES).toString("utf8"))) found.add(n);
        } catch {
          complete = false;
        }
      }
    }
  };
  walk("", 0);
  return { classes: [...found], complete };
}
