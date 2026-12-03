// The check's tunable-numbers half (tools/tuning-check.mjs): node tests/tuning-check.mjs
// 1. No Godot: a missing, invalid, unread or unknown number is an error in words the agent can act on; a good game has none.
// 2. With Godot (GODOT_EXE or the PC's 4.7.2; skipped without it): a game that breaks only with a slider all the way up
//    fails the probe at its max and not at its min, and the probe leaves no file behind.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuningProbe, tuningProblems } from '../tools/tuning-check.mjs';
import { parseTuning } from '../tools/tuning.mjs';
import { limitThisProcess } from '../tools/cpu.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HELPER = join(HERE, '..', 'templates', 'blank', 'lib', 'tuning.gd');
const root = mkdtempSync(join(tmpdir(), 'tp-tuning-check-'));
let n = 0;
const TUNING = {
  gravity: { label: 'Gravity', default: 1, min: 0.5, max: 1.5, step: 0.05, unit: '×' },
  lives: { label: 'Lives', default: 3, min: 1, max: 9, step: 1, unit: 'lives' },
};
/** A game folder with these files (objects are written as JSON). */
function game(files) {
  const dir = join(root, `g${++n}`);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), typeof body === 'string' ? body.replace(/^\n/, '') : JSON.stringify(body, null, 2));
  }
  return dir;
}
const PLAYER = `
const Tuning = preload("res://lib/tuning.gd")
var lives := Tuning.whole("lives")
func _physics_process(delta: float) -> void:
	velocity.y += 2600.0 * Tuning.value('gravity') * delta
`;

// A good game: every name read, nothing else; lib/ and test/ and comments don't count.
{
  const dir = game({ 'tuning.json': TUNING, 'player.gd': PLAYER, 'lib/tuning.gd': '# Tuning.value("nope")\n', 'test/core_test.gd': 'var x = Tuning.value("nope2")\n', 'main.gd': '# old: Tuning.value("gone")\n' });
  const r = tuningProblems(dir);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.tunables.map((t) => t.name), ['gravity', 'lives']);
}
// A folder Godot skips (.gdignore: a staged iOS export, a copy of the game) doesn't count.
{
  const dir = game({ 'tuning.json': TUNING, 'player.gd': PLAYER, 'store/out/.gdignore': '', 'store/out/ios-work/game/test/tuning_test.gd': 'func any(n): return Tuning.value(n)\n' });
  assert.deepEqual(tuningProblems(dir).problems, []);
}
// Missing: one error that says what to do, for old games too.
{
  const [e] = tuningProblems(game({ 'player.gd': PLAYER })).problems;
  assert.match(e, /^\[tuning\] no tuning\.json: every game keeps its 4-8 main numbers there .*Tuning\.value\("name"\).*gets the file in this change$/);
}
// Invalid: tools/tuning.mjs's own words, prefixed.
{
  const p = tuningProblems(game({ 'tuning.json': '{ "gravity": ', 'player.gd': PLAYER })).problems;
  assert.equal(p.length, 1);
  assert.match(p[0], /^\[tuning\] tuning\.json is not valid JSON/);
  const bad = { ...TUNING, speed: { label: 'Speed', default: 5, min: 1, max: 3, step: 1 } };
  const q = tuningProblems(game({ 'tuning.json': bad, 'player.gd': PLAYER + 'var s = Tuning.value("speed")\n' })).problems;
  assert.deepEqual(q, ['[tuning] tuning.json "speed": "default" must be between "min" and "max"']);
}
// Unread, unknown and unnamed reads, each named with what to do.
{
  const p = tuningProblems(game({
    'tuning.json': { ...TUNING, spawn: { label: 'Spawn rate', default: 1, min: 0.5, max: 2, step: 0.1 } },
    'player.gd': PLAYER,
    'levels/enemy.gd': 'func speed(): return Tuning.value("enemy_speed")\nfunc any(n): return Tuning.value(n)\n',
  })).problems;
  assert.deepEqual(p, [
    '[tuning] levels/enemy.gd: Tuning.value(n) reads a number by a name that isn\'t written out: write each name in quotes where the number is used, Tuning.value("gravity"), so every slider can be matched to its number',
    '[tuning] tuning.json has "spawn", which the game never reads: read it with Tuning.value("spawn") (or Tuning.whole) where that number is used, or take it out',
    '[tuning] levels/enemy.gd reads Tuning.value("enemy_speed"), but tuning.json has no "enemy_speed": add it to tuning.json or read one of its names (gravity, lives, spawn)',
  ]);
}

// 2. The probe, with Godot: an array of 4 read at index Tuning.whole("slot") breaks only at the max (9).
const GODOT = process.env.GODOT_EXE || 'C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe';
if (!existsSync(GODOT)) console.log('tuning-check: Godot not found, the probe half skipped');
else {
  limitThisProcess();
  const tuning = { slot: { label: 'Slot', default: 1, min: 0, max: 9, step: 1 } };
  const dir = game({
    'project.godot': 'config_version=5\n\n[application]\n\nconfig/name="tuning-check"\nrun/main_scene="res://main.tscn"\nconfig/features=PackedStringArray("4.7")\n',
    'main.tscn': '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://main.gd" id="1"]\n\n[node name="Main" type="Node2D"]\nscript = ExtResource("1")\n',
    'main.gd': `
extends Node2D
const Tuning = preload("res://lib/tuning.gd")
var started := false
func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and not started:
		started = true
		var slots := [10, 20, 30, 40]
		print("slot ", slots[Tuning.whole("slot")])
`,
    'tuning.json': tuning,
  });
  mkdirSync(join(dir, 'lib'), { recursive: true });
  writeFileSync(join(dir, 'lib', 'tuning.gd'), (await import('node:fs')).readFileSync(HELPER, 'utf8'));
  assert.deepEqual(tuningProblems(dir).problems, []);
  const { tunables } = parseTuning(JSON.stringify(tuning));
  const r = tuningProbe(GODOT, dir, tunables);
  assert.equal(r.problems.length, 1, r.problems.join('\n'));
  assert.match(r.problems[0], /^\[tuning\] with every number at its max \(each slider all the way up\): SCRIPT ERROR: .*index/i);
  assert.deepEqual(readdirSync(join(dir, 'test')), [], 'the probe leaves no file behind');
  // An error the check already reported isn't reported again.
  const again = tuningProbe(GODOT, dir, tunables, [`[run] ${r.problems[0].split(': ').slice(1).join(': ').replace(/ \(at: .*\)$/, '')}`]);
  assert.deepEqual(again.problems, []);
  console.log(`tuning-check: the probe found the max-only error, ${r.seconds} s for both runs`);
}

rmSync(root, { recursive: true, force: true });
console.log('tuning-check: all passed');
