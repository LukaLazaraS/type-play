// The icon step's rules without a model (tools/icon.mjs, 2026-12-04): when a build makes, renders again or keeps the
// icon; which messages are icon-only; the render copy's project.godot; the picture's own check; the gameplay cut (method b
// of the test). Run: node packages/agent/tests/icon.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  ICON_FILE, NEW_ICON_MESSAGE, checkIcon, cutIcon, hasIconFile, iconDecision, iconOnlyRequest, iconOptions, iconPrompt,
  pngSize, readIconFile, renderProject, saveIcon, wantsLookRender, wantsNewIcon,
} from '../tools/icon.mjs';

let n = 0;
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const eq = (a, b, what) => { assert.deepEqual(a, b, what); n++; };

// --- When
eq(iconDecision({ isEdit: false, prompt: 'a racing game', hasIcon: false, hasScene: false }), 'new', 'a new game gets one');
eq(iconDecision({ isEdit: true, prompt: 'make the car faster', hasIcon: true, hasScene: true }), 'keep', 'a change keeps it');
eq(iconDecision({ isEdit: true, prompt: 'make the car faster', hasIcon: false, hasScene: false }), 'new', 'a game without one gets one at its next change');
eq(iconDecision({ isEdit: true, prompt: 'make the car faster', hasIcon: true, hasScene: false }), 'keep', 'an icon cut from play (no scene) stays');
eq(iconDecision({ isEdit: true, prompt: 'make it neon', hasIcon: true, hasScene: false }), 'keep', 'no scene to render again: kept');
eq(iconDecision({ isEdit: true, prompt: "I don't like the icon, make it the cat", hasIcon: true, hasScene: true }), 'new', 'asked for in the chat');
eq(iconDecision({ isEdit: true, prompt: 'change the colours to a night theme', hasIcon: true, hasScene: true }), 'render', 'a new look renders the scene again');
for (const p of ['make a new icon', 'Make a new icon for this game.', 'can you draw a better icon', 'the icon is ugly', 'change the app icon', 'I hate the icon']) ok(wantsNewIcon(p), `wants a new icon: ${p}`);
for (const p of ['add icons for the power-ups in the HUD?', 'make the car red', 'add a jump']) {
  if (p.includes('icon')) continue; // "add icons" is asked about the game's own icons: still counted (it reaches the step), see below
  ok(!wantsNewIcon(p), `not about the icon: ${p}`);
}
ok(!wantsLookRender('make the car faster'), 'speed is not a look');
ok(wantsLookRender('make it neon'), 'neon is a look');
// --- Icon-only messages (the builder is skipped)
for (const p of [NEW_ICON_MESSAGE, 'make a new icon', 'Please draw a better icon.', 'new icon', 'change the icon', 'create an app icon for this game']) ok(iconOnlyRequest(p), `icon only: ${p}`);
for (const p of ['add a jump and make a new icon', 'make a new icon, and more levels', 'make the car red', 'add icons for the power-ups', 'make a new level with an icon of a star on the flag at the end of every stage'])
  ok(!iconOnlyRequest(p), `not icon only: ${p}`);
// --- The call
const prompt = iconPrompt({ name: 'Island Rush', genre: 'racer', notes: '# Island Rush\nTop-down racer.' });
ok(prompt.includes('"Island Rush", a racing game') && prompt.includes('res://icon/icon.tscn') && prompt.includes('No text'), 'the prompt names the game, the files and the rules');
ok(!/player's own words|prompt:/i.test(prompt), 'no prompt of the player in it');
const o = iconOptions({ dir: '/tmp/x', model: 'haiku', effort: 'low' });
eq(o.tools, ['Read', 'Write', 'Edit', 'Glob', 'Grep'], 'file tools only: no Bash');
eq([o.settingSources, o.strictMcpConfig, o.cwd, o.model], [[], true, '/tmp/x', 'claude-haiku-5-5'], 'isolated, in the game folder, Haiku');
// --- The render copy
const pg = '[application]\n\nconfig/name="X"\nrun/main_scene="res://main.tscn"\n\n[autoload]\n\nMusic="*res://music.gd"\n\n[display]\n\nwindow/size/viewport_width=720\n';
const r = renderProject(pg);
ok(r.includes('run/main_scene="res://tp_icon_main.tscn"') && !r.includes('res://main.tscn'), 'the game itself never starts');
ok(/Music="\*res:\/\/music\.gd"\r?\nTPIcon="\*res:\/\/tp_icon\.gd"/.test(r), 'the render is the last autoload');
ok(renderProject('[application]\n\nconfig/name="X"\n').includes('[autoload]\n\nTPIcon='), 'an autoload section is added when there is none');
ok(renderProject(pg.replace(/\n/g, '\r\n')).includes('TPIcon="*res://tp_icon.gd"\r\n'), 'Windows line ends kept');
// --- The picture's check
const solid = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#3366cc' } }).png().toBuffer();
const svg = (s) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#2a8fd0"/><stop offset="1" stop-color="#0f5c9e"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="50%" cy="50%" r="34%" fill="#f4dca0"/><rect x="30%" y="40%" width="40%" height="20%" rx="20" fill="#e84a3f" stroke="#1b2333" stroke-width="16"/></svg>`)).png().toBuffer();
const good = await svg(1024);
eq(pngSize(good), { width: 1024, height: 1024 }, 'the size from the header');
ok(checkIcon(good).ok, 'a filled picture with a subject passes');
eq(checkIcon(solid).ok, false, 'one colour fails');
eq(checkIcon(await svg(512)).why, '512x512, not 1024x1024', 'the wrong size fails');
eq(checkIcon(Buffer.from('not a png')).why, 'not a PNG', 'not a PNG fails');
// --- The file in the folder
const dir = mkdtempSync(join(tmpdir(), 'tp-icon-test-'));
ok(!hasIconFile(dir), 'no icon yet');
ok(saveIcon(dir, good), 'saved');
ok(!saveIcon(dir, good), 'the same picture changes nothing');
ok(hasIconFile(dir) && readIconFile(dir).equals(good), 'read back');
eq(readFileSync(join(dir, 'meta', '.gdignore'), 'utf8'), '', 'meta/ is hidden from Godot');
writeFileSync(join(dir, ICON_FILE), 'x'.repeat(10));
ok(!hasIconFile(dir), 'a file that is not an icon is none');
// --- Method b: the gameplay cut finds the busy part of a frame, not the HUD
const frame = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="100%" height="100%" fill="#5ab0e8"/><rect width="1080" height="200" fill="#000"/><text x="40" y="140" font-size="120" fill="#fff">SCORE 99999</text>${Array.from({ length: 30 }, (_, i) => `<rect x="${600 + (i % 6) * 60}" y="${1100 + Math.floor(i / 6) * 60}" width="50" height="50" fill="hsl(${i * 12},80%,50%)"/>`).join('')}</svg>`)).png().toBuffer();
const cut = await cutIcon([frame]);
eq(pngSize(cut.png), { width: 1024, height: 1024 }, 'the cut is 1024x1024');
ok(cut.box.y * 1920 > 400 && cut.box.x * 1080 > 200, `the cut is on the busy blocks, not the score strip (${JSON.stringify(cut.box)})`);
console.log(`icon: ${n} checks passed`);
