// Letters of other alphabets need a font in a browser. Godot's built-in font (Open Sans SemiBold) has Latin, Cyrillic, Greek
// and Hebrew; Georgian, Arabic, Hindi, Thai, Chinese, Japanese and Korean are boxes in a web build (a PC borrows them from
// the system). So the check packs a free font (Noto Sans, tools/fonts/alphabets/) for each alphabet the game's text uses:
//   packFonts(dir)   writes lib/fonts/ and one autoload line in project.godot, or takes both out when no text needs them;
//                    { fonts: [{ name, bytes }], without: [characters no font of ours has] }
//   node alphabets.mjs <game folder>   the same from the command line, for a game nobody is changing
// A game in Latin letters gets no file and no line, so its build is byte for byte what it was. Small alphabets go in whole
// (a name the player types shows too); Chinese, Japanese and Korean are cut to the characters in the game's own files.
// The autoload hangs them behind the built-in font and behind each font the game brings: a letter comes from them only when
// the first font hasn't got it, so everything else looks the same.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameText } from './glyph-check.mjs';

const STORE = join(dirname(fileURLToPath(import.meta.url)), 'fonts', 'alphabets');
const NAME = 'TypePlayFonts';
const LINE = `${NAME}="*res://lib/fonts/alphabets.gd"`;

const inside = (...ranges) => (c) => ranges.some(([from, to]) => c >= from && c <= to);
const WHOLE = {
  georgian: inside([0x10a0, 0x10ff], [0x1c90, 0x1cbf], [0x2d00, 0x2d2f]),
  arabic: inside([0x600, 0x6ff], [0x750, 0x77f], [0x870, 0x8ff], [0xfb50, 0xfdff], [0xfe70, 0xfefe]),
  devanagari: inside([0x900, 0x97f], [0x1cd0, 0x1cff], [0xa8e0, 0xa8ff]),
  thai: inside([0xe00, 0xe7f]),
};
const hangul = inside([0x1100, 0x11ff], [0x3130, 0x318f], [0xa960, 0xa97f], [0xac00, 0xd7ff]);
const kana = inside([0x3040, 0x30ff], [0x31f0, 0x31ff], [0xff66, 0xff9f]);
/** Chinese characters, and the full-width punctuation Chinese and Japanese share. */
const wide = inside([0x2e80, 0x2fdf], [0x3000, 0x303f], [0x3100, 0x312f], [0x31a0, 0x31bf], [0x3200, 0x9fff], [0xf900, 0xfaff], [0xff00, 0xffef], [0x20000, 0x3ffff]);
const ALL_KANA = Array.from({ length: 0x30ff - 0x3041 + 1 }, (_, i) => 0x3041 + i);
/** Letters the built-in font has, and marks that belong to no alphabet. */
const BUILT_IN = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Hebrew}\p{Script=Common}\p{Script=Inherited}]/u;

/** The characters a TrueType font has: its cmap table (formats 4 and 12, all our fonts use). */
function charsOf(ttf) {
  const chars = new Set();
  let cmap = 0;
  for (let i = 0; i < ttf.readUInt16BE(4); i++) if (ttf.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') cmap = ttf.readUInt32BE(20 + i * 16);
  for (let i = 0; i < ttf.readUInt16BE(cmap + 2); i++) {
    const t = cmap + ttf.readUInt32BE(cmap + 8 + i * 8);
    const format = ttf.readUInt16BE(t);
    if (format === 12) {
      for (let g = 0; g < ttf.readUInt32BE(t + 12); g++) {
        const at = t + 16 + g * 12;
        for (let c = ttf.readUInt32BE(at); c <= ttf.readUInt32BE(at + 4); c++) chars.add(c);
      }
    } else if (format === 4) {
      const x2 = ttf.readUInt16BE(t + 6);
      for (let s = 0; s < x2; s += 2) {
        for (let c = ttf.readUInt16BE(t + 16 + x2 + s); c <= ttf.readUInt16BE(t + 14 + s) && c < 0xffff; c++) chars.add(c);
      }
    }
  }
  return chars;
}

let hb = null;
/** `ttf` cut to the given characters (HarfBuzz's subsetter). The copyright and licence lines (names 0, 13, 14) stay in. */
function cut(ttf, chars) {
  if (!hb) {
    const wasm = readFileSync(fileURLToPath(import.meta.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')));
    hb = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
    hb._initialize();
  }
  const at = hb.malloc(ttf.length);
  new Uint8Array(hb.memory.buffer).set(ttf, at);
  const blob = hb.hb_blob_create(at, ttf.length, 2, 0, 0);
  const face = hb.hb_face_create(blob, 0);
  hb.hb_blob_destroy(blob);
  const input = hb.hb_subset_input_create_or_fail();
  for (const id of [0, 1, 2, 3, 4, 5, 6, 13, 14]) hb.hb_set_add(hb.hb_subset_input_set(input, 4), id);
  const unicodes = hb.hb_subset_input_unicode_set(input);
  for (const c of chars) hb.hb_set_add(unicodes, c);
  const small = hb.hb_subset_or_fail(face, input);
  hb.hb_subset_input_destroy(input);
  hb.hb_face_destroy(face);
  let out = null;
  if (small) {
    const result = hb.hb_face_reference_blob(small);
    const from = hb.hb_blob_get_data(result, 0);
    out = Buffer.from(new Uint8Array(hb.memory.buffer).slice(from, from + hb.hb_blob_get_length(result)));
    hb.hb_blob_destroy(result);
    hb.hb_face_destroy(small);
  }
  hb.free(at);
  if (!out?.length) throw new Error('the font could not be cut to the game\'s characters');
  return out;
}

/** The fonts for these characters, in the order the game looks a letter up, and the characters none of them has. */
function fontsFor(chars) {
  const fonts = [];
  for (const [name, has] of Object.entries(WHOLE)) if (chars.some(has)) fonts.push({ name, data: readFileSync(join(STORE, `${name}.ttf`)) });
  let left = chars.filter((c) => wide(c) || kana(c) || hangul(c));
  const take = (name, of, always = []) => {
    if (!left.some(of)) return;
    const ttf = brotliDecompressSync(readFileSync(join(STORE, `${name}.ttf.br`)));
    const has = charsOf(ttf);
    const got = left.filter((c) => of(c) && has.has(c));
    if (!got.length) return;
    fonts.push({ name, data: cut(ttf, [...got, ...always.filter((c) => has.has(c))].sort((a, b) => a - b)) });
    left = left.filter((c) => !got.includes(c));
  };
  // Many characters are drawn a little differently in Japan: a game with kana takes them from the Japanese font first.
  if (left.some(kana)) take('jp', (c) => kana(c) || wide(c), ALL_KANA);
  take('kr', hangul);
  take('sc', wide);
  const packed = new Set(fonts.filter((f) => WHOLE[f.name]).flatMap((f) => [...charsOf(f.data)]));
  const other = chars.filter((c) => !wide(c) && !kana(c) && !hangul(c) && !packed.has(c) && /[\p{L}\p{M}]/u.test(String.fromCodePoint(c)) && !BUILT_IN.test(String.fromCodePoint(c)));
  return { fonts, without: [...left, ...other].map((c) => String.fromCodePoint(c)) };
}

/** Godot exports the font file as it is and never imports it: 4.7.2 crashes about once in seven imports when it imports
 *  several fonts at once (measured 2026-12-27, also with untouched fonts), and the check would call that an error of the game. */
const KEEP = '[remap]\n\nimporter="keep"\n';

const helper = (fonts, own) => `# TypePlay's helper, written by the check (never change it): the letters Godot's built-in font hasn't got, from free fonts
# (Noto Sans, SIL Open Font License, OFL.txt), so a browser shows them instead of boxes. Write any text as usual.
extends Node

const LETTERS: Array[String] = ${JSON.stringify(fonts.map((f) => `res://lib/fonts/${f.name}.ttf`))}
const OWN: Array[String] = ${JSON.stringify(own.map((f) => `res://${f}`))} # the game's own fonts: these letters stand behind them too
var _before: Array = []

func _init() -> void:
	var letters: Array[Font] = []
	for path in LETTERS:
		var font := FontFile.new()
		font.data = FileAccess.get_file_as_bytes(path)
		letters.append(font)
	_add(ThemeDB.fallback_font, letters)
	for path in OWN:
		_add(load(path) as Font, letters)

func _add(font: Font, letters: Array[Font]) -> void:
	if font == null:
		return
	_before.append([font, font.fallbacks])
	var all: Array[Font] = font.fallbacks.duplicate()
	all.append_array(letters)
	font.fallbacks = all

func _exit_tree() -> void:
	for b in _before:
		b[0].fallbacks = b[1]
	_before.clear()
`;

/** project.godot with our autoload line (first in its section: the letters are there before anything else is built) or without it. */
function withLine(text, wanted) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const bare = text.replace(new RegExp(`^${NAME}\\s*=.*(?:\\r?\\n|$)`, 'gm'), '');
  if (!wanted) return bare === text ? text : bare.replace(/^\[autoload\][ \t]*(?:\r?\n)+(?=\[|$(?![\s\S]))/m, '');
  if (text.match(new RegExp(`^${NAME}\\s*=.*$`, 'gm'))?.join() === LINE) return text;
  if (/^\[autoload\][ \t]*$/m.test(bare)) return bare.replace(/^\[autoload\][ \t]*(?:\r?\n)*/m, `[autoload]${eol}${eol}${LINE}${eol}`);
  return `${bare.replace(/\s*$/, '')}${eol}${eol}[autoload]${eol}${eol}${LINE}${eol}`;
}

export function packFonts(dir) {
  dir = resolve(dir);
  const { places, ownFonts } = gameText(dir, /\.(gd|tscn|tres|json|csv|po)$/i);
  const chars = new Set(places.flatMap((p) => p.chars));
  const pg = join(dir, 'project.godot');
  const project = readFileSync(pg, 'utf8');
  for (const c of project.match(/^config\/name\s*=.*$/m)?.[0] ?? '') chars.add(c.codePointAt(0)); // a title read from the settings
  const { fonts, without } = fontsFor([...chars].filter((c) => c > 0x24f).sort((a, b) => a - b));

  const home = join(dir, 'lib', 'fonts');
  const files = new Map(fonts.flatMap((f) => [[`${f.name}.ttf`, f.data], [`${f.name}.ttf.import`, Buffer.from(KEEP)]]));
  if (fonts.length) {
    files.set('OFL.txt', readFileSync(join(STORE, 'OFL.txt')));
    files.set('alphabets.gd', Buffer.from(helper(fonts, ownFonts)));
  }
  // Only what changed is written, so Godot imports nothing again; what an earlier text needed goes, with Godot's notes on it.
  if (existsSync(home)) {
    for (const f of readdirSync(home)) if (!files.has(f.replace(/\.(import|uid)$/, ''))) rmSync(join(home, f), { recursive: true, force: true });
    if (!files.size) rmSync(home, { recursive: true, force: true });
  }
  if (files.size) mkdirSync(home, { recursive: true });
  for (const [name, data] of files) {
    const p = join(home, name);
    if (!existsSync(p) || !readFileSync(p).equals(data)) writeFileSync(p, data);
  }
  const next = withLine(project, fonts.length > 0);
  if (next !== project) writeFileSync(pg, next);
  return { fonts: fonts.map((f) => ({ name: f.name, bytes: f.data.length })), without };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || !existsSync(join(process.argv[2], 'project.godot'))) {
    console.error('node alphabets.mjs <game folder>');
    process.exit(2);
  }
  console.log(JSON.stringify(packFonts(process.argv[2])));
}
