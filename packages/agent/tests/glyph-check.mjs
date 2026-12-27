// Symbols the web font hasn't got (tools/glyph-check.mjs): node tests/glyph-check.mjs
// 1. No Godot: each bad sample is reported at its line, each good one is not, the blank template passes.
// 2. With Godot (GODOT_EXE or the PC's 4.7.2; skipped without it): the check's list agrees with the built-in font itself.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glyphProblems } from '../tools/glyph-check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'tp-glyph-check-'));
let n = 0;
function game(files) {
  const dir = join(root, `g${++n}`);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
const lines = (files) => glyphProblems(game(files)).map((p) => p.match(/^\[text\] res:\/\/(\S+:\d+): (.+?) is not/).slice(1).join(' '));

try {
  // Bad: what the live match-3 game did, a heart in the middle of a text, an escape, an emoji, a scene's text.
  assert.deepEqual(lines({ 'main.gd': 'extends Node\nvar a := "★★★"\n' }), ['main.gd:2 ★']);
  assert.deepEqual(lines({ 'ui/hud.gd': 'func f():\r\n\tl.text = "%d ♥ → %d" % [a, b] # lives\r\n' }), ['ui/hud.gd:2 ♥ →']);
  assert.deepEqual(lines({ 'main.gd': 'var a := "\\u2605"\nvar b := "\\U01F34E"\n' }), ['main.gd:1 ★', 'main.gd:2 🍎']);
  assert.deepEqual(lines({ 'main.gd': "var a := '🍎 5'\n" }), ['main.gd:1 🍎']);
  assert.deepEqual(lines({ 'main.tscn': '[node name="L" type="Label"]\ntext = "▶ Play"\n' }), ['main.tscn:2 ▶']);
  // Good: comments, the log, tests, plugins, symbols the font has, other scripts' letters, a game with its own font.
  assert.deepEqual(lines({ 'main.gd': '# three ★ here → there\nvar a := "×2 • 50° … – — ∞ ≤ €" # ★\n\tprint("★")\n' }), []);
  assert.deepEqual(lines({ 'test/play_test.gd': 'var a := "★"\n', 'addons/x/x.gd': 'var a := "★"\n' }), []);
  assert.deepEqual(lines({ 'main.gd': 'var a := "Привет, შენ"\n' }), []);
  assert.deepEqual(lines({ 'main.gd': 'var a := "★"\n', 'fonts/mine.ttf': '' }), []);
  assert.deepEqual(lines({ 'main.gd': 'var a := "★ ქულა 得分！"\n', 'lib/fonts/georgian.ttf': '' }), ['main.gd:1 ★']); // the check's own fonts have letters, not symbols
  assert.deepEqual(lines({ 'lib/warmup.gd': 'const LETTERS := "AB★♥"\n' }), []);
  assert.deepEqual(glyphProblems(join(HERE, '..', 'templates', 'blank')), []);
  console.log('ok: symbols in strings and scenes are found, everything else passes');

  const godot = process.env.GODOT_EXE || 'C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe';
  if (!existsSync(godot)) console.log('skipped: no Godot, the list was not compared with the font');
  else {
    const dir = game({
      'project.godot': 'config_version=5\n',
      'q.gd': 'extends SceneTree\nfunc _init():\n\tvar s: String = ThemeDB.fallback_font.get_supported_chars()\n\tvar out := []\n\tfor i in s.length():\n\t\tout.append(s.unicode_at(i))\n\tprint("CHARS ", out)\n\tquit()\n',
    });
    const r = spawnSync(godot, ['--headless', '--path', dir, '-s', 'q.gd'], { windowsHide: true, encoding: 'utf8', timeout: 60_000 });
    const chars = new Set(JSON.parse(r.stdout.match(/CHARS (\[.*\])/)[1]));
    // Every symbol, one per line: reported exactly when the font hasn't got it (the invisible marks aside).
    const all = [];
    for (let c = 0x2000; c <= 0x2bff; c++) if (!(c >= 0x200c && c <= 0x200f) && !(c >= 0x2028 && c <= 0x202f) && !(c >= 0x205f && c <= 0x206f)) all.push(c);
    const reported = new Set(glyphProblems(game({ 'a.gd': all.map((c) => `var a = "\\u${c.toString(16)}"`).join('\n') })).map((p) => all[p.match(/:(\d+):/)[1] - 1]));
    assert.deepEqual(all.filter((c) => reported.has(c) === chars.has(c)).map((c) => c.toString(16)), []);
    console.log(`ok: the list agrees with Godot's own font (${all.length} symbols)`);
  }
} finally { rmSync(root, { recursive: true, force: true }); }
