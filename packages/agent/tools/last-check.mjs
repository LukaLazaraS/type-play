// The agent's own last check, reused as the build's final one when nothing changed since (run.mjs). 2026-12-27: in 13 of 19
// live sessions the runner repeated, on the very same files, the check that had just passed: about 50 s of the player's
// wait each time (up to 2 min), and no new answer. The runner decides, never the agent's word: it reads the check's
// verdict in the session's own stream and takes the fingerprint of the game's files itself, when the verdict comes and
// again at the end. Anything unclear (a file changed, another tool at work during the check, a check that isn't the
// command's last part, no build in export/) means the full check runs, as before.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Not part of the game the check saw: git and Godot's caches, the session's log, and the notes.
const SKIP = new Set(['.git', '.godot', '.agent-log.jsonl', 'NOTES.md']);

/** The game's files as one hash: contents, and for the build in export/ sizes and times (the check wrote it). '' without a build. */
export function fingerprint(dir) {
  if (!existsSync(join(dir, 'export', 'web', 'index.html'))) return '';
  const hash = createHash('sha256');
  const walk = (rel) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && SKIP.has(e.name)) continue;
      if (e.isDirectory()) { walk(path); continue; }
      const s = statSync(join(dir, path));
      hash.update(`${path}\0${s.size}\0`);
      hash.update(path.startsWith('export/') ? String(s.mtimeMs) : readFileSync(join(dir, path)));
    }
  };
  walk('');
  return hash.digest('hex');
}

/** Whether a shell command ends with this check, its output at most cut by tail, head, grep, cut or sed -n. */
export function endsWithCheck(command, checkPath) {
  const at = command.lastIndexOf(checkPath);
  if (at < 0 || !/(?:^|[\s;&|(])node\s+["']?$/.test(command.slice(0, at))) return false;
  return /^["']?(?:\s+2>&1)?(?:\s*\|\s*(?:tail|head|grep|cut|sed -n)\b(?:"[^"]*"|'[^']*'|[^"';&|<>`$])*)*\s*$/.test(command.slice(at + checkPath.length));
}

/** Follows one session's messages. `see(msg)`: each SDK message; `passed()`: the last check's output if it still holds. */
export function lastCheck({ dir, checkPath, print = fingerprint }) {
  const open = new Map(); // tool calls without an answer yet: id → a check that may count
  let held = null;
  const safePrint = () => { try { return print(dir); } catch { return ''; } };
  return {
    see(msg) {
      const blocks = Array.isArray(msg.message?.content) ? msg.message.content : [];
      if (msg.type === 'assistant') {
        for (const b of blocks) {
          if (b.type !== 'tool_use') continue;
          const alone = open.size === 0;
          for (const call of open.values()) call.alone = false;
          const check = b.name === 'Bash' && !b.input?.run_in_background && endsWithCheck(String(b.input?.command ?? ''), checkPath);
          open.set(b.id, { check, alone });
          if (check) held = null; // a newer check is the one that counts
        }
      } else if (msg.type === 'user') {
        for (const b of blocks) {
          if (b.type !== 'tool_result' || !open.has(b.tool_use_id)) continue;
          const call = open.get(b.tool_use_id);
          open.delete(b.tool_use_id);
          if (!call.check || !call.alone || b.is_error) continue;
          const text = typeof b.content === 'string' ? b.content : (b.content ?? []).map((c) => c.text ?? '').join('');
          if (/^CHECK: OK\s*$/m.test(text) && !/^CHECK: FAIL/m.test(text)) held = { text, files: safePrint() };
        }
      }
    },
    passed() {
      return held?.files && open.size === 0 && safePrint() === held.files ? held.text : null;
    },
  };
}
