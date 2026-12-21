// Gets a scratch copy of a game ready for a Windows export (apps/server/README.md "Windows export"). Runs inside the
// runner's `windows` job as the job's throwaway user (or on Luka's PC for tests and the local API), in the copy
// `git archive` made, never in the agent's own folder:
//   node windows-prepare.mjs --game <copy> --app-name <s> --version <x.y.z.w> [--icon <square png>]
// What it does: strips every Windows preset the agent may have written and appends the server's (x86_64, one .exe with
// the game inside it, no console window, the icon and version details set by Godot itself: no rcedit, no Wine); sets the
// window's title (application/config/name of the copy), hides Godot's boot logo when the game names no boot picture,
// and adds the desktop helper (windows-desktop.gd: the window fits the screen, F11 or Alt+Enter for full screen) as an
// autoload; copies the icon to export/windows/ and names it for the .exe file (the preset) and for the running window's
// title bar and taskbar (application/config/icon). Prints `@@icon own|none`.
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WINDOWS_PRESET_NAME = 'Windows Desktop';
/** Windows' file version: four numbers, each 0-65535 (VS_FIXEDFILEINFO). */
export const FILE_VERSION_RE = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/;
export const HELPER_NAME = 'TypePlayDesktop';
export const HELPER_FILE = 'typeplay_desktop.gd';
export const ICON_RES = 'res://export/windows/icon.png';
const HERE = dirname(fileURLToPath(import.meta.url));

const quote = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The server's Windows preset (number n): the release template, x86_64, the .pck inside the .exe, nothing signed. */
export function windowsPreset(n, o) {
  return [
    `[preset.${n}]`,
    '',
    `name=${quote(WINDOWS_PRESET_NAME)}`,
    'platform="Windows Desktop"',
    'runnable=false',
    'advanced_options=false',
    'dedicated_server=false',
    'custom_features=""',
    'export_filter="all_resources"',
    'include_filter=""',
    'exclude_filter="export/*,test/*,NOTES.md"',
    'export_path="export/windows/game.exe"',
    'patches=PackedStringArray()',
    'encryption_include_filters=""',
    'encryption_exclude_filters=""',
    'seed=0',
    'encrypt_pck=false',
    'encrypt_directory=false',
    'script_export_mode=2',
    '',
    `[preset.${n}.options]`,
    '',
    'custom_template/debug=""',
    'custom_template/release=""',
    'debug/export_console_wrapper=0',
    'binary_format/embed_pck=true',
    'texture_format/s3tc_bptc=true',
    'texture_format/etc2_astc=false',
    'binary_format/architecture="x86_64"',
    'codesign/enable=false',
    'application/modify_resources=true',
    `application/icon=${o.icon ? quote(ICON_RES) : '""'}`,
    'application/console_wrapper_icon=""',
    'application/icon_interpolation=4',
    `application/file_version=${quote(o.version)}`,
    `application/product_version=${quote(o.version)}`,
    'application/company_name=""',
    `application/product_name=${quote(o.appName)}`,
    `application/file_description=${quote(o.appName)}`,
    'application/copyright=""',
    'application/trademarks=""',
    'application/export_angle=0',
    'application/export_d3d12=0',
    'application/d3d12_agility_sdk_multiarch=true',
    'ssh_remote_deploy/enabled=false',
    '',
  ].join('\n');
}

/** export_presets.cfg without any Windows preset (whatever the agent wrote), renumbered, plus ours. */
export function withWindowsPreset(cfg, o) {
  const blocks = [];
  let current = null;
  for (const line of String(cfg ?? '').split(/\r?\n/)) {
    const m = /^\[preset\.(\d+)(\.options)?\]\s*$/.exec(line);
    if (m) {
      if (!m[2]) blocks.push((current = { head: [], options: [] }));
      else if (current) current.inOptions = true;
      continue;
    }
    if (!current) continue;
    (current.inOptions ? current.options : current.head).push(line);
  }
  const kept = blocks.filter((b) => !b.head.some((l) => /^platform\s*=\s*"Windows Desktop"\s*$/.test(l) || /^name\s*=\s*"Windows Desktop"\s*$/.test(l)));
  const trim = (lines) => lines.join('\n').replace(/^\n+|\n+$/g, '');
  const out = kept.map((b, i) => `[preset.${i}]\n\n${trim(b.head)}\n\n[preset.${i}.options]\n\n${trim(b.options)}\n`);
  out.push(windowsPreset(kept.length, o));
  return out.join('\n');
}

/** project.godot for Windows: no editor plugins, the window's title and icon, no Godot logo at start, the desktop helper. */
export function patchForWindows(text, o) {
  let t = String(text).replace(/\r\n/g, '\n');
  const hasSection = (name) => new RegExp(`^\\[${name}\\]\\s*$`, 'm').test(t);
  const addToSection = (name, line) => {
    if (!hasSection(name)) t = t.replace(/\n*$/, `\n\n[${name}]\n\n${line}\n`);
    else t = t.replace(new RegExp(`^\\[${name}\\]\\s*\\n`, 'm'), (m) => `${m}\n${line}\n`);
  };
  // [editor_plugins] lists plugins whose export plugins would run inside the export: removed with its lines.
  t = t.replace(/^\[editor_plugins\]\s*\n(?:(?!\[)[^\n]*\n?)*/m, '');
  const name = `config/name=${quote(o.appName)}`;
  if (/^config\/name\s*=.*$/m.test(t)) t = t.replace(/^config\/name\s*=.*$/m, name);
  else addToSection('application', name);
  // The running window's icon: Godot reads it from the project, not from the .exe (its own icon showed in the title bar).
  // Any the game names goes first, also windows_native_icon and per-platform ones (icon.windows), which would win over ours.
  if (o.icon) {
    t = t.replace(/^config\/(?:icon|windows_native_icon)(?:\.[\w.]+)?\s*=.*\n?/gm, '');
    addToSection('application', `config/icon=${quote(ICON_RES)}`);
  }
  // The game opens on itself, never on Godot's logo; a boot picture the game set itself stays (as android-prepare.mjs).
  if (!/^boot_splash\/image\s*=\s*"[^"]+"/m.test(t)) {
    if (/^boot_splash\/show_image\s*=/m.test(t)) t = t.replace(/^boot_splash\/show_image\s*=.*$/m, 'boot_splash/show_image=false');
    else addToSection('application', 'boot_splash/show_image=false');
  }
  const helper = `${HELPER_NAME}=${quote(`*res://${HELPER_FILE}`)}`;
  if (new RegExp(`^${HELPER_NAME}\\s*=`, 'm').test(t)) t = t.replace(new RegExp(`^${HELPER_NAME}\\s*=.*$`, 'm'), helper);
  else addToSection('autoload', helper);
  return t.replace(/\n{3,}/g, '\n\n');
}

export function prepare(o) {
  const game = resolve(o.game);
  if (!existsSync(join(game, 'project.godot'))) throw new Error(`no project.godot in ${game}`);
  const icon = !!o.icon && existsSync(o.icon) && statSync(o.icon).size < 8 << 20;
  const presets = join(game, 'export_presets.cfg');
  writeFileSync(presets, withWindowsPreset(existsSync(presets) ? readFileSync(presets, 'utf8') : '', { ...o, icon }));
  writeFileSync(join(game, 'project.godot'), patchForWindows(readFileSync(join(game, 'project.godot'), 'utf8'), { ...o, icon }));
  cpSync(join(HERE, 'windows-desktop.gd'), join(game, HELPER_FILE));
  mkdirSync(join(game, 'export', 'windows'), { recursive: true });
  writeFileSync(join(game, 'export', '.gdignore'), '');
  if (icon) {
    cpSync(o.icon, join(game, 'export', 'windows', 'icon.png'));
    return 'own';
  }
  return 'none';
}

/** The flags' problem in plain words, or null. */
export function argsProblem(o) {
  if (!o.game) return 'no --game';
  if (!o.appName || [...o.appName].length > 30 || /[\p{Cc}\p{Cf}"<>&\\]/u.test(o.appName)) return 'bad --app-name';
  const v = FILE_VERSION_RE.exec(o.version ?? '');
  if (!v || v.slice(1).some((x) => Number(x) > 65535)) return 'bad --version';
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
  };
  const o = { game: flag('--game'), appName: flag('--app-name'), version: flag('--version'), icon: flag('--icon', '') };
  const problem = argsProblem(o);
  if (problem) {
    console.error(`windows-prepare: ${problem}`);
    process.exit(2);
  }
  try {
    console.log(`@@icon ${prepare(o)}`);
  } catch (e) {
    console.error(`windows-prepare: ${e.message}`);
    process.exit(1);
  }
}
