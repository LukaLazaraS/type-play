// Letters of other alphabets get their font (tools/alphabets.mjs): node tests/alphabets.mjs
// 1. No Godot: which fonts each text gets, that a Latin game's files stay as they are, that a change of text takes fonts out.
// 2. With Godot (GODOT_EXE or the PC's 4.7.2; skipped without it): the game's font shows every letter after the autoload, the
//    line height of Chinese, Japanese, Korean and Georgian stays Godot's own, right-to-left and joined letters are shaped by
//    the packed font, the game's own font gets the letters too, and the game closes cleanly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packFonts } from '../tools/alphabets.mjs';
import { cleanExit, lambdaProblems } from '../tools/exit-check.mjs';
import { glyphProblems } from '../tools/glyph-check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BLANK = join(HERE, '..', 'templates', 'blank');
const root = mkdtempSync(join(tmpdir(), 'tp-alphabets-'));
let n = 0;
function game(files) {
  const dir = join(root, `g${++n}`);
  cpSync(BLANK, dir, { recursive: true });
  write(dir, files);
  return dir;
}
function write(dir, files) {
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), data);
  }
}
const names = (dir) => packFonts(dir).fonts.map((f) => f.name).join(' ');
const text = (s) => ({ 'hud.gd': `var a := "${s}"\n` });
const settings = (dir) => readFileSync(join(dir, 'project.godot'), 'utf8').replaceAll('\r\n', '\n'); // a Windows checkout

try {
  // Each alphabet its own font, and no font for what Godot has.
  for (const [s, want] of [['Play again! ×2 €', ''], ['Играть Παίξε שחק Chơi lại', ''], ['ქულა', 'georgian'], ['ᲗᲐᲛᲐᲨᲘ', 'georgian'], ['النقاط', 'arabic'],
    ['स्कोर', 'devanagari'], ['คะแนน', 'thai'], ['得分：遊戲', 'sc'], ['スコア、最高記録', 'jp'], ['점수', 'kr'], ['ქულა 점수 得分', 'georgian kr sc'], ['\\u10e5', 'georgian']]) {
    assert.equal(names(game(text(s))), want, s);
  }
  // Read from scenes, translations, level files and the game's name; not from comments, the log, tests, notes or the sliders' labels.
  assert.equal(names(game({ 'ui.tscn': '[gd_scene format=3]\ntext = "ქულა"\n' })), 'georgian');
  assert.equal(names(game({ 'texts.csv': 'keys,ka\nSCORE,ქულა\n' })), 'georgian');
  assert.equal(names(game({ 'levels.json': '{"name": "점수"}' })), 'kr');
  assert.equal(names(game({ 'project.godot': 'config_version=5\n\n[application]\n\nconfig/name="კატა"\n' })), 'georgian');
  assert.equal(names(game({ 'a.gd': '# ქულა\nfunc f():\n\tprint("ქულა")\n', 'NOTES.md': 'ქულა', 'tuning.json': '{"a": {"label": "ქულა"}}', 'test/a_test.gd': 'var a := "ქულა"\n' })), '');
  // A Latin game's folder is left exactly as it was.
  const plain = game(text('Play'));
  const before = settings(plain);
  packFonts(plain);
  assert.equal(settings(plain), before);
  assert.ok(!existsSync(join(plain, 'lib/fonts')));
  // The font, its licence (also inside a cut font) and one autoload line, first; a second check writes nothing.
  const dir = game({ ...text('得分'), 'project.godot': `${before}\n[autoload]\n\nMusic="*res://music.gd"\n`, 'music.gd': 'extends Node\n' });
  packFonts(dir);
  assert.deepEqual(readdirSync(join(dir, 'lib/fonts')).sort(), ['OFL.txt', 'alphabets.gd', 'sc.ttf', 'sc.ttf.import']);
  assert.match(settings(dir), /\[autoload\]\n\nTypePlayFonts="\*res:\/\/lib\/fonts\/alphabets\.gd"\nMusic="\*res:\/\/music\.gd"\n/);
  const font = readFileSync(join(dir, 'lib/fonts/sc.ttf'));
  assert.ok(font.length < 10_000, `two characters are a small font (${font.length} bytes)`);
  assert.ok(font.includes(Buffer.from('SIL Open Font License', 'utf16le').swap16()), 'the licence stays in the cut font');
  const then = statSync(join(dir, 'lib/fonts/sc.ttf')).mtimeMs, once = settings(dir);
  packFonts(dir);
  assert.equal(statSync(join(dir, 'lib/fonts/sc.ttf')).mtimeMs, then);
  assert.equal(settings(dir), once);
  // Another text, another font; back to English, everything out (their .import notes too).
  write(dir, text('ქულა'));
  packFonts(dir);
  assert.deepEqual(readdirSync(join(dir, 'lib/fonts')).sort(), ['OFL.txt', 'alphabets.gd', 'georgian.ttf', 'georgian.ttf.import']);
  write(dir, text('Score'));
  packFonts(dir);
  assert.ok(!existsSync(join(dir, 'lib/fonts')));
  assert.ok(!settings(dir).includes('TypePlayFonts') && settings(dir).includes('Music='));
  const back = game(text('ქულა'));
  packFonts(back);
  write(back, text('Score'));
  packFonts(back);
  assert.equal(settings(back).trim(), before.trim());
  // Our fonts are not the game's own: a ★ still fails. A letter nobody has is named.
  const star = game(text('ქულა ★'));
  packFonts(star);
  assert.equal(glyphProblems(star).length, 1);
  assert.deepEqual(lambdaProblems(star), []);
  assert.deepEqual(packFonts(game(text('மதிப்பெண்'))).without.length > 0, true);
  assert.deepEqual(packFonts(game(text('ქულა النقاط स्कोर คะแนน 得分 スコア 점수 Счёт ώ ש'))).without, []);
  console.log('ok: each alphabet gets its font, a Latin game stays as it was');

  const godot = process.env.GODOT_EXE || 'C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe';
  if (!existsSync(godot)) console.log('skipped: no Godot, the fonts were not tried in a game');
  else {
    const run = (dir) => {
      packFonts(dir);
      const im = spawnSync(godot, ['--headless', '--path', dir, '--import'], { windowsHide: true, encoding: 'utf8', timeout: 180_000 });
      assert.equal(im.status, 0, `the import did not finish (${im.error?.code ?? im.signal ?? im.status}): ${im.stdout}${im.stderr}`);
      // Not imported: Godot 4.7.2 can crash when it imports several fonts at once.
      for (const f of readdirSync(join(dir, 'lib/fonts')).filter((f) => f.endsWith('.import'))) assert.match(readFileSync(join(dir, 'lib/fonts', f), 'utf8'), /^importer="keep"\r?$/m);
      const r = cleanExit(godot, dir, { frames: 5, timeoutMs: 60_000 });
      assert.deepEqual(r.problems, []);
      assert.ok(!/ERROR/.test(r.output), r.output);
      return JSON.parse(r.output.match(/RESULT (\{.*\})/)[1]);
    };
    // For each text: does every glyph come from a font of the game (no box, no system font), and how high is the line.
    const script = (texts, own = '') => `extends Node2D
const TEXTS := ${JSON.stringify(texts)}
func _ready() -> void:
	var font: Font = ${own ? `load("res://${own}")` : 'ThemeDB.fallback_font'}
	var ts := TextServerManager.get_primary_interface()
	var rids := font.get_rids()
	var out := {"height": font.get_height(100), "boxes": "", "glyphs": {}, "rtl": {}}
	for t in TEXTS:
		var line := TextLine.new()
		line.add_string(t, font, 100)
		var glyphs := ts.shaped_text_get_glyphs(line.get_rid())
		var starts := []
		for g in glyphs:
			starts.append(g.start)
			if g.index != 0 and not rids.has(g.font_rid): out.boxes += t.substr(g.start, 1)
			if g.font_rid == RID() and g.count > 0 and (g.flags & (TextServer.GRAPHEME_IS_SPACE | TextServer.GRAPHEME_IS_VIRTUAL)) == 0: out.boxes += t.substr(g.start, 1)
		out.glyphs[t] = glyphs.size()
		out.rtl[t] = starts.size() > 1 and starts[0] > starts[-1]
	print("RESULT ", JSON.stringify(out))
`;
    const flat = run(game({ 'main.gd': script(['ქულა', '得分：遊戲', 'スコア、最高記録', '점수']) }));
    assert.deepEqual([flat.height, flat.boxes], [137, ''], 'Georgian, Chinese, Japanese and Korean show, and a line is as high as before');
    const shaped = run(game({ 'main.gd': script(['العب مرة', 'שחק שוב', 'क्षत्रि', 'ที่นี่']) }));
    assert.equal(shaped.boxes, '');
    assert.deepEqual([shaped.rtl['العب مرة'], shaped.rtl['שחק שוב'], shaped.rtl['ที่นี่']], [true, true, false], 'right to left');
    assert.ok(shaped.glyphs['क्षत्रि'] < 'क्षत्रि'.length, 'Hindi letters join');
    // A game with a font of its own (here one with Latin letters only).
    const own = run(game({ 'pixel.ttf': readFileSync(join(HERE, '..', 'tools', 'fonts', 'LilitaOne-Regular.ttf')), 'main.gd': script(['Score ქულა'], 'pixel.ttf') }));
    assert.equal(own.boxes, '');
    console.log('ok: in a game every letter is there, joined and in the right order, and it closes cleanly');
  }
} finally { rmSync(root, { recursive: true, force: true }); }
