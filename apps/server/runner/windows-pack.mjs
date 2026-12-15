// Packs a Windows export into the zip the owner downloads (apps/server/README.md "Windows export"): <exe-name> (the .exe
// with the game inside it) and README.txt. Runs inside the runner's `windows` job as the job's throwaway user (or on
// Luka's PC), so the API never deflates 100 MB on its own thread:
//   node windows-pack.mjs --exe <game.exe> --exe-name <slug>.exe --app-name <s> --out <file.zip>
// A plain zip (deflate, UTF-8 names, no zip64: the .exe is ~110 MB, far under 4 GB). Prints `@@zip <bytes>`.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

export const EXE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,47}\.exe$/;

/** README.txt: what is in the zip, Windows' warning on an unsigned download, the keys, and where the Steam steps are. */
export function readme(appName, exeName) {
  return [
    `${appName} for Windows, made with TypePlay`,
    '',
    `Start it: open ${exeName} (no install). It runs on 64-bit Windows.`,
    '',
    // Microsoft's pages (read 2026-12-16; apps/web/src/content/steam.ts STEAM_RULES "smartscreen", "smart-app-control"):
    // SmartScreen warns by reputation, not for a missing signature alone; Smart App Control has no per-app way through.
    'Windows may say "Windows protected your PC" the first time: SmartScreen warns about an app until it is',
    'well known, as a new game is not yet. Click "More info", then "Run anyway". On Windows 11 with Smart App',
    'Control on, an unsigned app can be blocked with no way to run it unless Smart App Control is turned off in',
    'the Windows Security app. Players who get the game through Steam install it with Steam instead.',
    '',
    'Keys: F11 or Alt+Enter switch full screen on and off. Close the window to quit.',
    'The game saves its progress in %APPDATA%\\Godot\\app_userdata\\ under its name.',
    '',
    'Putting it on Steam: the Steam guide on TypePlay (your game > Steam) walks through it, from your Steamworks',
    `account to the upload: this whole folder goes into SteamPipe's content folder, with ${exeName} as the launch option.`,
    '',
  ].join('\r\n');
}

/** MS-DOS date and time (local time, 2-second steps, from 1980). */
function dosTime(d) {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** A zip of [{ name, data }] (deflate level 6, UTF-8 names). */
export function zipOf(entries, now = new Date()) {
  const parts = [];
  const central = [];
  let offset = 0;
  const { time, date } = dosTime(now);
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const packed = deflateRawSync(e.data, { level: 6 });
    const crc = crc32(e.data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(e.data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : '';
  };
  const exe = flag('--exe'), exeName = flag('--exe-name'), appName = flag('--app-name'), out = flag('--out');
  if (!exe || !out || !EXE_NAME_RE.test(exeName) || !appName || [...appName].length > 30) {
    console.error('windows-pack: bad flags');
    process.exit(2);
  }
  if (statSync(exe).size > 1 << 30) {
    console.error('windows-pack: the .exe is over 1 GB');
    process.exit(1);
  }
  const zip = zipOf([
    { name: exeName, data: readFileSync(exe) },
    { name: 'README.txt', data: Buffer.from(readme(appName, exeName), 'utf8') },
  ]);
  writeFileSync(out, zip, { mode: 0o644 });
  console.log(`@@zip ${zip.length}`);
}
