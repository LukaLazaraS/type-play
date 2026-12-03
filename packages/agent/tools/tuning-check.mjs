// The check's half of a game's tunable numbers (rules/BASE.md "Tunable numbers"; the file's rules: tools/tuning.mjs):
// 1. tuningProblems(dir): tuning.json is there and valid, every name in it is read by the game's scripts
//    (Tuning.value("x") / Tuning.whole("x") outside lib/ and test/), and the scripts read no name it lacks.
// 2. tuningProbe(godot, dir, tunables): the game played a few seconds with every number at its min, then at its max,
//    passed on the command line as the app's preview passes them (lib/tuning.gd): a script error there is a slider that
//    breaks the game. Only errors count, not how the game plays (~1-3 s a run).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTuning, TUNING_FILE } from './tuning.mjs';

/** Folders whose scripts are ours or the tests' (and the build's output), not the game's. */
const NOT_THE_GAME = new Set(['lib', 'test', 'export', 'addons']);
const READ = /\bTuning\s*\.\s*(?:value|whole)\s*\(\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^)]*))\)/g;

/** The game's .gd files (paths relative to dir, with /), never in lib/, test/, export/, addons/, hidden folders or
 *  folders Godot skips (a .gdignore in them: build output such as a staged iOS export, as exit-check.mjs does). */
function gameScripts(dir, rel = '') {
  const out = [];
  const entries = readdirSync(join(dir, rel), { withFileTypes: true });
  if (rel && entries.some((e) => e.name === '.gdignore')) return out;
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const path = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!(rel === '' && NOT_THE_GAME.has(e.name))) out.push(...gameScripts(dir, path));
    } else if (e.name.endsWith('.gd')) out.push(path);
  }
  return out;
}

/** tuning.json's problems as check errors ("[tuning] …"), and its valid tunables (tools/tuning.mjs). */
export function tuningProblems(dir) {
  const file = join(dir, TUNING_FILE);
  if (!existsSync(file)) {
    return {
      tunables: [],
      problems: ['[tuning] no tuning.json: every game keeps its 4-8 main numbers there (speeds, gravity, jump, spawn rate, lives, timers) and reads each with Tuning.value("name") ("Tunable numbers"); a game made before it gets the file in this change'],
    };
  }
  const text = readFileSync(file, 'utf8');
  const { tunables, errors } = parseTuning(text);
  const problems = errors.map((e) => `[tuning] ${e}`);
  let names;
  try {
    names = Object.keys(JSON.parse(text.replace(/^\uFEFF/, '')) ?? {});
  } catch {
    return { tunables, problems }; // not JSON: parseTuning said so
  }
  const reads = new Map(); // name → the first script that reads it
  const unnamed = [];
  for (const script of gameScripts(dir)) {
    for (const line of readFileSync(join(dir, script), 'utf8').split(/\r?\n/)) {
      if (/^\s*#/.test(line)) continue;
      for (const m of line.matchAll(READ)) {
        const name = m[1] ?? m[2];
        if (name === undefined) unnamed.push(`${script}: ${m[0].trim()}`);
        else if (!reads.has(name)) reads.set(name, script);
      }
    }
  }
  for (const u of unnamed.slice(0, 3)) problems.push(`[tuning] ${u} reads a number by a name that isn't written out: write each name in quotes where the number is used, Tuning.value("gravity"), so every slider can be matched to its number`);
  for (const name of names) {
    if (!reads.has(name)) problems.push(`[tuning] tuning.json has "${name}", which the game never reads: read it with Tuning.value("${name}") (or Tuning.whole) where that number is used, or take it out`);
  }
  for (const [name, script] of reads) {
    if (!names.includes(name)) problems.push(`[tuning] ${script} reads Tuning.value("${name}"), but tuning.json has no "${name}": add it to tuning.json or read one of its names (${names.join(', ') || 'none yet'})`);
  }
  return { tunables, problems };
}

/** The probe scene: the game, a tap in the middle and a Space now and then, then quit (written into test/, then removed). */
const PROBE_GD = `# The check's tuning probe (tools/tuning-check.mjs writes it, runs it and removes it).
extends Node

func _ready() -> void:
	add_child(load("res://main.tscn").instantiate())
	for i in 10:
		await _frames(30)
		var at := get_viewport().get_final_transform() * (get_viewport().get_visible_rect().size / 2)
		for down in [true, false]:
			var e := InputEventMouseButton.new()
			e.button_index = MOUSE_BUTTON_LEFT
			e.position = at
			e.global_position = at
			e.pressed = down
			Input.parse_input_event(e)
			await _frames(2)
		for down in [true, false]:
			var k := InputEventKey.new()
			k.keycode = KEY_SPACE
			k.physical_keycode = KEY_SPACE
			k.pressed = down
			Input.parse_input_event(k)
			await _frames(2)
	get_tree().quit()

func _frames(n: int) -> void:
	for i in n:
		await get_tree().physics_frame
`;
const PROBE_TSCN = '[gd_scene format=3]\n\n[ext_resource type="Script" path="res://test/tuning_probe.gd" id="1"]\n\n[node name="TuningProbe" type="Node"]\nscript = ExtResource("1")\n';
const PROBE_FRAMES = 600; // the probe needs ~340; a game that changes scene is stopped here

/** Godot's error lines in `output`, each with the "at:" line after it (as the check reports them). */
export function errorLines(output) {
  const lines = output.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/);
  const found = [];
  lines.forEach((line, i) => {
    if (/^\s*(SCRIPT ERROR|USER SCRIPT ERROR|ERROR:|Parse Error)/.test(line) || /Parse Error:/.test(line)) {
      const at = lines[i + 1] && /^\s*at:/.test(lines[i + 1]) ? ` (${lines[i + 1].trim()})` : '';
      found.push(`${line.trim()}${at}`);
    }
  });
  return found;
}

/**
 * The game played with every number at its min, then at its max. Returns check errors ("[tuning] …") for the error
 * lines those runs print that `known` (the check's errors so far) doesn't already have, at most 3 per end, and the runs'
 * seconds.
 */
export function tuningProbe(godot, dir, tunables, known = []) {
  const problems = [];
  const seen = new Set();
  const t0 = Date.now();
  const testDir = join(dir, 'test');
  const gd = join(testDir, 'tuning_probe.gd');
  const tscn = join(testDir, 'tuning_probe.tscn');
  mkdirSync(testDir, { recursive: true });
  writeFileSync(gd, PROBE_GD);
  writeFileSync(tscn, PROBE_TSCN);
  try {
    for (const end of ['min', 'max']) {
      const numbers = Object.fromEntries(tunables.map((t) => [t.name, t[end]]));
      const r = spawnSync(godot, ['--headless', '--path', dir, '--fixed-fps', '60', '--quit-after', String(PROBE_FRAMES), 'res://test/tuning_probe.tscn', '--', `--tuning=${JSON.stringify(numbers)}`], {
        encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 64 << 20,
      });
      const where = `with every number at its ${end} (${end === 'min' ? 'each slider all the way down' : 'each slider all the way up'})`;
      if (r.error) {
        problems.push(r.error.code === 'ETIMEDOUT'
          ? `[tuning] ${where} the game did not play its ${PROBE_FRAMES} frames within 60 s: look for a loop that never ends at that number (a spawn every 0 s, a while loop)`
          : `[tuning] could not run Godot: ${r.error.message}`);
        continue;
      }
      let n = 0;
      for (const line of errorLines(`${r.stdout || ''}\n${r.stderr || ''}`)) {
        const plain = line.replace(/ \(at: .*\)$/, '');
        if (seen.has(plain) || known.some((k) => k.includes(plain))) continue;
        seen.add(plain);
        if (n++ < 3) problems.push(`[tuning] ${where}: ${line}`);
      }
    }
  } finally {
    rmSync(gd, { force: true });
    rmSync(tscn, { force: true });
    rmSync(`${gd}.uid`, { force: true });
  }
  return { problems, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
}

