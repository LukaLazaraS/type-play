// Menus act when the finger lifts (rules/BASE.md "Menus act on release"): a card, a shop item or a level that acts on
// finger DOWN is bought by the scroll that starts on it (Almost a Wheel 1.0, 2026-12-27). Reads the code, runs nothing:
//  1. a drawn control's `_gui_input`, or any handler that finds what was hit with has_point(), that acts on a press and
//     never looks at the release;
//  2. a ScrollContainer whose buttons keep Godot's default mouse filter: they swallow the drag, so the list doesn't
//     scroll and the button under the finger acts (measured on a touch page, Godot 4.7.2).
// Not reported, on purpose: "tap anywhere to start" (a full-screen backdrop's handler without has_point), play input
// (cells, steering, aiming; or a handler with the comment "# play input"), and handlers that see the release or hand
// `pressed` on to another function. On the 401 games on Luka's PC (2026-12-27) it found 3 level pickers, all real, no false alarm.
// A fault the last good version of the game had already (git HEAD) is a note: it is not this change's.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['.git', '.godot', 'export', 'test', 'lib', 'addons', 'icon', 'meta', 'assets', 'build', 'android', 'ios']);

function scripts(dir, root = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return SKIP.has(e.name) || e.name.startsWith('.') ? [] : scripts(join(dir, e.name), root);
    return e.name.endsWith('.gd') ? [{ file: relative(root, join(dir, e.name)).replaceAll('\\', '/'), text: readFileSync(join(dir, e.name), 'utf8') }] : [];
  });
}

/** Lines without texts and comments, a condition broken over several lines joined on its first one. */
function clean(text) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '').trimEnd());
  for (let i = 0; i < lines.length; i++) {
    const depth = (l) => (l.match(/[([{]/g) || []).length - (l.match(/[)\]}]/g) || []).length;
    for (let j = i + 1; j < lines.length && (/\\$/.test(lines[i]) || (depth(lines[i]) > 0 && /^\s*(if|elif|return|var)\b/.test(lines[i]))); j++) {
      lines[i] = `${lines[i].replace(/\\$/, '')} ${lines[j].trim()}`;
      lines[j] = '';
    }
  }
  return lines;
}

const indent = (l) => l.length - l.trimStart().length;

/** The script's functions, those of its inner classes too: [{ name, line (1-based), body (its lines) }]. */
function functions(lines) {
  const found = [];
  let now = null, at = 0;
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const m = /^\s*(?:static\s+)?func\s+(\w+)/.exec(l);
    if (m) {
      found.push((now = { name: m[1], line: i + 1, body: [] }));
      at = indent(l);
    } else if (now && indent(l) <= at) now = null;
    else if (now) now.body.push(l);
  });
  return found;
}

const PRESSED = /\b\w+(?:\.\w+)*\.(?:pressed\b|is_pressed\(\))/;

/** 'down' when the handler acts on a press alone; null when it sees the release too, or it can't be told. */
export function actsOn(body) {
  let down = false;
  for (const [i, l] of body.entries()) {
    if (!PRESSED.test(l) || /InputEventKey|\becho\b/.test(l)) continue;
    const cond = /^\s*(?:if|elif)\s+(.*?):\s*(\S.*)?$/.exec(l);
    if (!cond) return null; // kept in a variable or handed on
    const rest = body.slice(i + 1).filter((x) => x.trim());
    const guard = /^return\b/.test(cond[2] ?? rest[0]?.trim() ?? '');
    const negative = /(?:\bnot\s+|!\s*)(?:\w+\.)+(?:pressed\b|is_pressed\(\))/.test(cond[1]) || /(?:\bnot\s*|!\s*)\(.*pressed/.test(cond[1]) || /pressed(?:\(\))?\s*==\s*false/.test(cond[1]);
    if (negative !== guard) return null; // acts on the release
    // `if e.pressed:` … `else:`, or an `if e.pressed:` that returns with more after it, handles the release.
    if (!guard) {
      const n = rest.findIndex((x) => indent(x) <= indent(l));
      const after = rest[n];
      if (after && indent(after) === indent(l) && (/^\s*(else|elif)\b/.test(after) || (n > 0 && /^\s*return\b/.test(rest[n - 1])))) return null;
    }
    down = true;
  }
  return down ? 'down' : null;
}

/** Whether a hit test picks what acts (`if spot.has_point(p): act`), not only what is left out (`…: return`). */
const picks = (body) => body.some((l, i) => {
  if (!/\.has_point\(/.test(l)) return false;
  const then = /^\s*(?:if|elif)\s+.*?:\s*(\S.*)?$/.exec(l);
  return !then || !/^return\s*$/.test((then[1] ?? body.slice(i + 1).find((x) => x.trim()) ?? '').trim());
});

const WHY = 'a finger that only wants to scroll or slides off picks or buys it. Remember what went down and act on the release, when it is on the same thing and moved less than 20 px, or use a Button ("Menus act on release"); only a control of play itself (jump, fire) may act on down: say so with the comment "# play input" on its handler';

/** One script's handlers that act on a press: [{ name, line }]. */
function handlers(text) {
  const lines = clean(text);
  const raw = text.split(/\r?\n/);
  const fns = functions(lines);
  const connected = new Set(lines.flatMap((l) => [...l.matchAll(/gui_input\.connect\(\s*(?:self\.)?(\w+)/g)].map((m) => m[1])));
  return fns.filter(({ name, line, body }) => {
    const own = name === '_gui_input';
    if (!own && !connected.has(name) && !['_input', '_unhandled_input'].includes(name)) return false;
    const code = body.join('\n');
    if (!/InputEventMouseButton|InputEventScreenTouch/.test(code) || actsOn(body) !== 'down') return false;
    if (/#\s*play input/i.test(raw.slice(Math.max(0, line - 2), line + 2).join('\n'))) return false;
    // What it calls in the same script, one step: a hit test there counts as its own.
    const called = [...code.matchAll(/(?<![.\w])(\w+)\(/g)].map((m) => fns.find((f) => f.name === m[1])).filter(Boolean);
    return own || picks(body) || called.some((f) => picks(f.body));
  });
}

/** The first list with buttons whose controls all keep the default mouse filter: { file, line }, or nothing. */
function deafList(all) {
  if (all.some((s) => /MOUSE_FILTER_PASS/.test(s.text))) return undefined;
  for (const { file, text } of all) {
    const lines = clean(text);
    const at = lines.findIndex((l) => /\bScrollContainer\.new\(/.test(l));
    if (at >= 0 && lines.some((l) => /button\w*(?:\.new)?\(|func _gui_input/i.test(l))) return { file, line: at + 1 };
  }
  return undefined;
}

/** { problems, notes }, as check lines ("[taps] …"): notes are the faults the last good version had already. */
export function tapProblems(dir) {
  const problems = [], notes = [];
  const all = scripts(dir);
  const before = (file) => {
    const r = spawnSync('git', ['show', `HEAD:./${file}`], { cwd: dir, encoding: 'utf8', windowsHide: true });
    return existsSync(join(dir, '.git')) && r.status === 0 ? r.stdout : '';
  };
  const add = (old, text) => (old ? notes.push(text.replace('[taps]', '[taps, not failed: the game had this before]')) : problems.push(text));
  for (const { file, text } of all) {
    const found = handlers(text);
    if (!found.length) continue;
    // As many of that name as before are the old ones (a drawn button's class can be one of several in a script).
    const old = handlers(before(file)).map((f) => f.name);
    for (const { name, line } of found) {
      const k = old.indexOf(name);
      if (k >= 0) old.splice(k, 1);
      add(k >= 0, `[taps] res://${file}:${line}: ${name}() acts when the finger goes down: ${WHY}`);
    }
  }
  const list = deafList(all);
  if (list) add(!!deafList([{ file: list.file, text: before(list.file) }]), `[taps] res://${list.file}:${list.line}: this list doesn't scroll when the finger starts on a button in it, and that button acts: give every control in the list mouse_filter = Control.MOUSE_FILTER_PASS and the ScrollContainer scroll_deadzone = 16 ("Menus act on release")`);
  return { problems, notes };
}
