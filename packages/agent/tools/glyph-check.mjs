// Symbols and emoji a game writes as text must be in the font the game has in a browser. Godot's built-in font (Open Sans
// SemiBold) has no ★ ♥ ✓ → ▶ or emoji. On a PC Godot borrows them from the system's fonts, so the game looks right there; a
// web build has no system fonts and draws a box with the character's number (live, 2026-12-27: the three stars of a match-3
// game's "Level clear!" were boxes with 2605).
//   glyphProblems(dir)   each place a string in the game's code or a scene's text uses a symbol that font hasn't got
// lib/warmup.gd, our own helper, is skipped: games made before 2026-12-27 hold a copy that lists ★ and ♥ (never seen).
// Letters of other scripts are not judged here (only symbols and emoji have a drawn or plain-text way out). A game that
// brings a font of its own is left alone: its font may have them.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { blankStringsAndComments } from './exit-check.mjs';

/** The symbols in Godot 4.7.2's built-in font (`ThemeDB.fallback_font.get_supported_chars()`, U+2000 to U+2BFF). */
const HAS = [
  [0x2000, 0x200b], [0x2013, 0x2015], [0x2017, 0x201e], [0x2020, 0x2022], [0x2026], [0x2030], [0x2032, 0x2033],
  [0x2039, 0x203a], [0x203c], [0x2044], [0x2070], [0x2074, 0x207a], [0x207c, 0x208a], [0x208c, 0x208e], [0x2095, 0x209c],
  [0x20a3, 0x20a4], [0x20a7], [0x20aa, 0x20ac], [0x2105], [0x2113], [0x2116], [0x2120], [0x2122], [0x2126], [0x212e],
  [0x215b, 0x215e], [0x2202], [0x2206], [0x220f], [0x2211, 0x2212], [0x2215], [0x221a], [0x221e], [0x222b], [0x2248],
  [0x2260], [0x2264, 0x2265], [0x25ca],
];
/** Drawn as nothing, not as a box: joiners, direction marks, line and paragraph separators. */
const INVISIBLE = [[0x200c, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f]];
const within = (list, c) => list.some(([from, to = from]) => c >= from && c <= to);
const missing = (c) => ((c >= 0x2000 && c <= 0x2bff) || (c >= 0x1f000 && c <= 0x1faff)) && !within(HAS, c) && !within(INVISIBLE, c);

/** The game's scripts, scenes and resources, and whether it brings a font; not the tests, the build output or plugins. */
function gameFiles(dir) {
  const files = [];
  let ownFont = false;
  const walk = (d) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    if (d !== dir && entries.some((e) => e.name === '.gdignore')) return;
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      if (d === dir && ['export', 'android', 'test', 'addons'].includes(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ttf|otf|woff2?|fnt)$/i.test(e.name)) ownFont = true;
      else if (/\.(gd|tscn|tres)$/.test(e.name) && relative(dir, p) !== join('lib', 'warmup.gd')) files.push(p);
    }
  };
  walk(dir);
  return { files, ownFont };
}

export function glyphProblems(dir) {
  dir = resolve(dir);
  const { files, ownFont } = gameFiles(dir);
  if (ownFont) return [];
  const problems = [];
  for (const file of files) {
    let src;
    try { src = readFileSync(file, 'utf8'); } catch { continue; }
    // In a script only what is inside a string counts (a comment never reaches the screen).
    const code = file.endsWith('.gd') ? blankStringsAndComments(src).split('\n') : null;
    src.split('\n').forEach((line, i) => {
      if (code && /^\s*(print\w*|push_error|push_warning|assert)\s*\(/.test(line)) return; // the log, not the screen
      const found = new Set();
      for (let at = 0; at < line.length; at++) {
        const c = line.codePointAt(at);
        if (missing(c) && (!code || code[i]?.[at] === '_')) found.add(String.fromCodePoint(c));
        if (c > 0xffff) at++;
      }
      for (const m of line.matchAll(/\\u([0-9a-fA-F]{4})|\\U([0-9a-fA-F]{6})/g)) {
        const c = parseInt(m[1] ?? m[2], 16);
        if (missing(c) && (!code || code[i]?.[m.index] === '_')) found.add(String.fromCodePoint(c));
      }
      if (found.size) {
        problems.push(`[text] res://${relative(dir, file).replaceAll('\\', '/')}:${i + 1}: ${[...found].join(' ')} is not in the game's font: players in a browser see a box with a number. Draw it in code (a star, heart or arrow is a few points in draw_colored_polygon) or write a word instead`);
      }
    });
  }
  return problems;
}
