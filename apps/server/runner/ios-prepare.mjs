// Gets a scratch copy of a game ready for an iOS export (docs/ios-export-design.md section 4). Runs inside the runner's
// `ios` job as the job's throwaway user (or on Luka's PC for tests and the local API), in the copy `git archive` made,
// never in the agent's own folder:
//   node ios-prepare.mjs --game <copy> --bundle-id <id> --version <x.y.z> --build-number <n> --app-name <s>
//        --team-id <id> --orientation portrait|landscape [--icon <1024 RGB png>]
// What it does: deletes what could add code to the Xcode project or run at export (an `ios/` folder, iOS plugins'
// .gdip files, `[editor_plugins]` in project.godot); sets the app name on the phone (application/config/name of the
// copy), ETC2/ASTC import (a mobile export needs it), the orientation when none is set and no Godot logo at start
// (android-prepare.mjs patchProjectGodot); strips every iOS preset the agent may have written and appends the server's
// (export project only, iPhone only, our bundle id, version and build number); copies the icon to export/ios/. Prints
// `@@icon own|none`.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchProjectGodot } from './android-prepare.mjs';

export const IOS_PRESET_NAME = 'iOS';
/** Apple's bundle id characters: letters, digits, hyphens and dots (CFBundleIdentifier). */
export const BUNDLE_RE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const VERSION_RE = /^\d{1,4}(\.\d{1,4}){0,2}$/;

const quote = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The server's iOS preset (number n): the Xcode project only, iPhone only, nothing that adds a capability. */
export function iosPreset(n, o) {
  return [
    `[preset.${n}]`,
    '',
    `name=${quote(IOS_PRESET_NAME)}`,
    'platform="iOS"',
    'runnable=false',
    'advanced_options=false',
    'dedicated_server=false',
    'custom_features=""',
    'export_filter="all_resources"',
    'include_filter=""',
    'exclude_filter="export/*,test/*,NOTES.md"',
    'export_path="export/ios/game.ipa"',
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
    'architectures/arm64=true',
    'application/export_project_only=true',
    `application/app_store_team_id=${quote(o.teamId)}`,
    `application/bundle_identifier=${quote(o.bundleId)}`,
    `application/short_version=${quote(o.version)}`,
    `application/version=${quote(String(o.buildNumber))}`,
    'application/targeted_device_family=0',
    'application/additional_plist_content=""',
    `icons/icon_1024x1024=${o.icon ? quote('res://export/ios/icon-1024.png') : '""'}`,
    'storyboard/image_scale_mode=0',
    'storyboard/use_custom_bg_color=false',
    'entitlements/push_notifications="Disabled"',
    'entitlements/increased_memory_limit=false',
    'entitlements/game_center=false',
    'capabilities/access_wifi=false',
    'capabilities/performance_gaming_tier=false',
    'capabilities/performance_a12=false',
    'user_data/accessible_from_files_app=false',
    'user_data/accessible_from_itunes_sharing=false',
    'privacy/tracking_enabled=false',
    '',
  ].join('\n');
}

/** export_presets.cfg without any iOS preset (whatever the agent wrote), renumbered, plus ours. */
export function withIosPreset(cfg, o) {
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
  const kept = blocks.filter((b) => !b.head.some((l) => /^platform\s*=\s*"iOS"\s*$/.test(l)));
  const trim = (lines) => lines.join('\n').replace(/^\n+|\n+$/g, '');
  const out = kept.map((b, i) => `[preset.${i}]\n\n${trim(b.head)}\n\n[preset.${i}.options]\n\n${trim(b.options)}\n`);
  out.push(iosPreset(kept.length, o));
  return out.join('\n');
}

/** project.godot for iOS: no editor plugins, the app's name, then the mobile settings (patchProjectGodot). */
export function patchForIos(text, o) {
  let t = String(text).replace(/\r\n/g, '\n');
  // [editor_plugins] lists plugins whose export plugins would run inside the export: removed with its lines.
  t = t.replace(/^\[editor_plugins\]\s*\n(?:(?!\[)[^\n]*\n?)*/m, '');
  const name = `config/name=${quote(o.appName)}`;
  if (/^config\/name\s*=.*$/m.test(t)) t = t.replace(/^config\/name\s*=.*$/m, name);
  else if (/^\[application\]\s*$/m.test(t)) t = t.replace(/^\[application\]\s*\n/m, (m) => `${m}\n${name}\n`);
  else t = t.replace(/\n*$/, `\n\n[application]\n\n${name}\n`);
  return patchProjectGodot(t, o.orientation);
}

/** Every iOS plugin file (Godot reads .gdip files from res://ios/plugins) and the ios/ folder, gone from the copy. */
function removeIosPlugins(game) {
  rmSync(join(game, 'ios'), { recursive: true, force: true });
  const walk = (dir, depth) => {
    if (depth > 8) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.godot' || e.name === '.git') continue;
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) rmSync(p, { force: true });
      else if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.gdip$/i.test(e.name)) rmSync(p, { force: true });
    }
  };
  walk(game, 0);
}

export function prepare(o) {
  const game = resolve(o.game);
  if (!existsSync(join(game, 'project.godot'))) throw new Error(`no project.godot in ${game}`);
  removeIosPlugins(game);
  const presets = join(game, 'export_presets.cfg');
  writeFileSync(presets, withIosPreset(existsSync(presets) ? readFileSync(presets, 'utf8') : '', { ...o, icon: !!o.icon }));
  writeFileSync(join(game, 'project.godot'), patchForIos(readFileSync(join(game, 'project.godot'), 'utf8'), o));
  mkdirSync(join(game, 'export', 'ios'), { recursive: true });
  writeFileSync(join(game, 'export', '.gdignore'), '');
  if (o.icon && existsSync(o.icon) && statSync(o.icon).size < 8 << 20) {
    cpSync(o.icon, join(game, 'export', 'ios', 'icon-1024.png'));
    return 'own';
  }
  return 'none';
}

/** The flags' problem in plain words, or null. */
export function argsProblem(o) {
  if (!o.game) return 'no --game';
  if (!BUNDLE_RE.test(o.bundleId ?? '') || o.bundleId.length > 155) return 'bad --bundle-id';
  if (!VERSION_RE.test(o.version ?? '')) return 'bad --version';
  if (!Number.isInteger(o.buildNumber) || o.buildNumber < 1 || o.buildNumber > 99999999) return 'bad --build-number';
  if (!o.appName || [...o.appName].length > 30 || /[\p{Cc}\p{Cf}"<>&]/u.test(o.appName)) return 'bad --app-name';
  if (!/^[A-Z0-9]{0,12}$/.test(o.teamId ?? '')) return 'bad --team-id';
  if (o.orientation !== 'portrait' && o.orientation !== 'landscape') return 'bad --orientation';
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
  };
  const o = {
    game: flag('--game'),
    bundleId: flag('--bundle-id'),
    version: flag('--version'),
    buildNumber: Number(flag('--build-number')),
    appName: flag('--app-name'),
    teamId: flag('--team-id', ''),
    orientation: flag('--orientation', 'portrait'),
    icon: flag('--icon', ''),
  };
  const problem = argsProblem(o);
  if (problem) {
    console.error(`ios-prepare: ${problem}`);
    process.exit(2);
  }
  try {
    console.log(`@@icon ${prepare(o)}`);
  } catch (e) {
    console.error(`ios-prepare: ${e.message}`);
    process.exit(1);
  }
}
