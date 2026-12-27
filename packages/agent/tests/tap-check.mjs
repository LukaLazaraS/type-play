// Menus that act on finger down (tools/tap-check.mjs): node tests/tap-check.mjs   (no Godot, ~1 s)
// Each bad sample is reported at its line, each good one is not; a fault the game's last version had is a note.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tapProblems } from '../tools/tap-check.mjs';

const root = mkdtempSync(join(tmpdir(), 'tp-tap-check-'));
let n = 0;
const put = (dir, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
};
const game = (files) => put(join(root, `g${++n}`), files);
const at = (list) => list.map((p) => p.match(/res:\/\/(\S+:\d+)/)[1]);
const lines = (text) => at(tapProblems(game({ 'main.gd': text })).problems);
const DOWN = 'e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT and e.pressed';

try {
  // Bad: Almost a Wheel 1.0's card, its door (an inner class) and its sheet (a guard, then has_point).
  assert.deepEqual(lines(`extends Control\nfunc _gui_input(e: InputEvent) -> void:\n\tif ${DOWN}:\n\t\taccept_event()\n\t\twanted.emit(kind)\n`), ['main.gd:2']);
  assert.deepEqual(lines(`class Door extends Control:\n\tfunc _gui_input(e: InputEvent) -> void:\n\t\tif ${DOWN}:\n\t\t\ttapped.emit(what)\n\tfunc _draw() -> void:\n\t\tpass\n`), ['main.gd:2']);
  assert.deepEqual(lines(`func _gui_input(e: InputEvent) -> void:\n\tif not (${DOWN}):\n\t\treturn\n\tfor k in spots:\n\t\tif spots[k].has_point(e.position):\n\t\t\tpicked.emit(k)\n`), ['main.gd:1']);
  // Bad: a big match-3's level map; a menu's hit test in _unhandled_input, and one call further; a condition over two lines.
  assert.deepEqual(lines('func _gui_input(event):\r\n\tvar mb := event as InputEventMouseButton\r\n\tif mb == null or not mb.pressed or mb.button_index != MOUSE_BUTTON_LEFT:\r\n\t\treturn\r\n\tlevel_chosen.emit(_level_at(mb.position))\r\n'), ['main.gd:1']);
  assert.deepEqual(lines(`func _unhandled_input(e):\n\tif ${DOWN}:\n\t\t_hit(e.position)\nfunc _hit(p):\n\tfor c in cards:\n\t\tif c.rect.has_point(p):\n\t\t\tbuy(c)\n`), ['main.gd:1']);
  assert.deepEqual(lines('func _gui_input(e):\n\tif e is InputEventMouseButton \\\n\t\t\tand e.pressed:\n\t\tbuy()\n'), ['main.gd:1']);
  // Bad: a list whose buttons swallow the drag.
  assert.deepEqual(lines('func _ready():\n\tvar list := ScrollContainer.new()\n\tvar b := Button.new()\n'), ['main.gd:2']);

  // Good: acts on the release, four ways.
  assert.deepEqual(lines(`func _gui_input(e):\n\tif e is InputEventMouseButton:\n\t\tif e.pressed:\n\t\t\tdown_at = e.position\n\t\telse:\n\t\t\tpick()\n`), []);
  assert.deepEqual(lines('func _gui_input(e):\n\tvar m := e as InputEventMouseButton\n\tif m == null:\n\t\treturn\n\tif m.pressed:\n\t\tpress_at = m.position\n\t\treturn\n\tpick(m.position)\n'), []);
  assert.deepEqual(lines('func _unhandled_input(e):\n\tvar mb := e as InputEventMouseButton\n\tif mb == null or mb.button_index != MOUSE_BUTTON_LEFT or mb.pressed:\n\t\treturn\n\tif r.has_point(mb.position):\n\t\tpick()\n'), []);
  assert.deepEqual(lines('func _gui_input(e):\n\tif e is InputEventMouseButton and not e.pressed:\n\t\tpick()\n'), []);
  // Good: Godot's Button; tap anywhere to start; play on cells; a has_point that only leaves the buttons out; pressed handed on.
  assert.deepEqual(lines('func _ready():\n\tb.pressed.connect(func() -> void: buy(i))\n'), []);
  assert.deepEqual(lines(`func _ready():\n\troot.gui_input.connect(_on_bg)\nfunc _on_bg(e):\n\tif ${DOWN}:\n\t\tplay_pressed.emit()\n`), []);
  assert.deepEqual(lines(`func _unhandled_input(e):\n\tif ${DOWN}:\n\t\ttap_cell(cell_at(e.position))\n`), []);
  assert.deepEqual(lines(`func _input(e):\n\tif ${DOWN}:\n\t\tfor b in buttons:\n\t\t\tif b.has_point(e.position): return\n\t\tmove()\n`), []);
  assert.deepEqual(lines('func _input(e):\n\tif e is InputEventScreenTouch:\n\t\t_pointer(e.index, e.position, e.pressed)\nfunc _pointer(i, p, down):\n\tif jump.has_point(p):\n\t\tpress(down)\n'), []);
  // Good: a control of play, said so; a list whose buttons let the drag through; a list with no buttons.
  assert.deepEqual(lines(`# play input: jump\nfunc _gui_input(e):\n\tif ${DOWN}:\n\t\tjump()\n`), []);
  assert.deepEqual(lines('func _ready():\n\tvar list := ScrollContainer.new()\n\tvar b := Button.new()\n\tb.mouse_filter = Control.MOUSE_FILTER_PASS\n'), []);
  assert.deepEqual(lines('func _ready():\n\tvar credits := ScrollContainer.new()\n\tvar l := Label.new()\n'), []);

  // What the last good version had is a note; a second one in the same script is this change's.
  const card = `\tfunc _gui_input(e: InputEvent) -> void:\n\t\tif ${DOWN}:\n\t\t\tbuy()\n`;
  const dir = game({ 'shop.gd': `class Card extends Control:\n${card}` });
  const git = (...a) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, windowsHide: true }).status, 0);
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'before');
  let r = tapProblems(dir);
  assert.deepEqual([at(r.problems), at(r.notes)], [[], ['shop.gd:2']]);
  put(dir, { 'shop.gd': `class Card extends Control:\n${card}class Skin extends Control:\n${card}` });
  r = tapProblems(dir);
  assert.deepEqual([at(r.problems), at(r.notes)], [['shop.gd:6'], ['shop.gd:2']]);

  // The blank template passes.
  assert.deepEqual(tapProblems(join(dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'blank')), { problems: [], notes: [] });
  console.log('tap-check: OK');
} finally {
  rmSync(root, { recursive: true, force: true });
}
