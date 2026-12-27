// On a developer PC the game agent doesn't search the whole user folder. On 2026-12-27 a build looked for Godot with
// `find /c/Users/lazar -maxdepth 6 -iname "godot*.exe"`: CrossDevice in that folder is Luka's phone, so Windows downloaded
// 342 of its files, 5.8 GB. A hook refuses such a search and says where Godot is. Refused: a recursive search (find,
// grep -r, rg, ls -R, dir /s, Get-ChildItem -Recurse, the Grep and Glob tools ...) whose root is the user folder, C:\Users,
// C:\ or CrossDevice. A search in a folder below it passes. The live server sets TYPEPLAY_SERVER=1: nothing is refused there.
//
// A guard against a mistake, not a wall: a script file that walks the folder from inside passes. The text between the two
// `matcher` marks is a copy of HQ's _HQ/v2/runtime/home-search-guard.js (this repo ships without HQ): change it there
// first; HQ's tests/home-search-guard-test.js fails while the two differ.
import { homedir } from 'node:os';

// >>> matcher
const HEREDOC = /^(.*?)<<-?[ \t]*(["']?)(\w+)\2(.*)\n([\s\S]*?\n)??[ \t]*\3(?=\s|$|\))/gm;
const SHELL = /^(?:ba|z|da|k)?sh$/, POWERSHELL = /^(?:powershell|pwsh)$/, CODE = /^(?:python[\d.]*|py|node|deno|bun)$/;
// Words that stand before the real command: `timeout 60 find`, `then find`, `xargs grep`
const BEFORE = new Set(['sudo', 'env', 'nohup', 'exec', 'command', 'builtin', 'time', 'timeout', 'nice', 'xargs', 'start',
  'winpty', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '&', 'return', 'export']);
const PHONE_WORD = /crossdevice/i;

function homeSearch(home) {
  const HOME = home.replace(/\\/g, '/').replace(/\/$/, '');
  const PHONE = `${HOME}/CrossDevice`.toLowerCase().split('/');
  const HOMES = /^(?:~|\$home|\$\{home\}|\$(?:env:)?userprofile|\$\{(?:env:)?userprofile\}|%userprofile%|%homedrive%%homepath%|\$env:homedrive\$env:homepath)(?=\/|$)/i;

  // The folder a word names, as its parts (['c:', 'users', 'lazar']), or null: not on a drive, or the text doesn't show it
  function parts(word, cwd, sh) {
    let s = String(word).replace(/\\/g, '/').replace(/^(?:[\w.]+\/)?filesystem::/i, '').replace(/^\/\/[?.]\//, '');
    s = s.replace(HOMES, () => HOME).replace(/^(?:%(?:systemdrive|homedrive)%|\$env:(?:systemdrive|homedrive))/i, 'C:')
      .replace(/^\/(?:(?:mnt|cygdrive)\/)?([a-z])(?=\/|$)/i, '$1:');
    if (/^\/+$/.test(s)) s = 'C:';
    else if (/^\//.test(s)) { if (sh === 'bash' || s.startsWith('//')) return null; s = `C:${s}`; }
    else if (/^[$%`]/.test(s)) return null;
    else if (!/^[a-z]:/i.test(s)) { if (!cwd) return null; s = `${cwd.join('/')}/${s}`; }
    const out = [];
    for (const p of s.toLowerCase().split('/')) {
      if (p === '..') { if (out.length > 1) out.pop(); } else if (p && p !== '.') out.push(p);
    }
    return out;
  }
  const like = (glob, name) => glob === '**' || new RegExp(`^${glob.replace(/\[[^\]]*\]|[\s\S]/g,
    (t) => (t.length > 1 || t === '?' ? '.' : t === '*' ? '.*' : t.replace(/\W/, '\\$&')))}$`).test(name);
  // Does a walk of this folder, `depth` levels down, go into the phone?
  const walks = (p, depth = Infinity) => !!p && p.length > 0 && p.every((x, i) => i >= PHONE.length || like(x, PHONE[i]))
    && depth > Math.max(0, PHONE.length - p.length);

  // ---- the text as commands: [{ words, piped }], with { open } and { close } around what a subshell runs
  function commands(text, sh) {
    const all = [];
    let cur = { words: [], piped: false }, word = null, quote = '';
    const escape = sh === 'ps' ? '`' : sh === 'cmd' ? '^' : '\\';
    const endWord = () => { if (word !== null) cur.words.push(word); word = null; };
    const endCommand = (piped = false) => { endWord(); if (cur.words.length) all.push(cur); cur = { words: [], piped }; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i], next = text[i + 1];
      if (quote) {
        if (c === quote) quote = '';
        else if (quote === '"' && c === escape && (sh !== 'bash' || /["\\$`\n]/.test(next || ''))) { word += next || ''; i++; }
        else if (quote === '"' && sh !== 'cmd' && c === '$' && next === '(') { // what a double-quoted text runs
          let n = i + 2;
          for (let deep = 1; n < text.length; n++) if (text[n] === '(') deep++; else if (text[n] === ')' && --deep === 0) break;
          all.push({ open: true }, ...commands(text.slice(i + 2, n), sh), { close: true });
          word += '$()';
          i = n;
        } else word += c;
      } else if (c === '"' || (c === "'" && sh !== 'cmd')) { quote = c; word ??= ''; }
      else if (c === escape) { i++; if (next === '\r') i++; else if (next !== '\n') word = (word ?? '') + (next ?? ''); }
      else if (c === '#' && word === null && sh !== 'cmd') { while (i + 1 < text.length && text[i + 1] !== '\n') i++; }
      else if (c === '&' && (next === '>' || /[<>]$/.test(word ?? ''))) word = (word ?? '') + c; // 2>&1, &> file
      else if (c === '|') { const or = next === '|'; endCommand(!or); if (or) i++; }
      else if (';&()\n'.includes(c) || (sh === 'ps' && '{}'.includes(c)) || (sh === 'bash' && c === '`')) {
        endCommand();
        if (sh === 'bash' && '()'.includes(c)) all.push(c === '(' ? { open: true } : { close: true });
      }
      else if (/\s/.test(c)) endWord();
      else word = (word ?? '') + c;
    }
    endCommand();
    return all;
  }

  // `$D` with every value the text gave it; `{a,b}` in bash as a and b
  function expand(word, sh, vars) {
    let out = [word];
    for (const [name, values] of vars) {
      const re = new RegExp(`\\$(?:\\{${name}\\}|${name}(?!\\w))`, 'i');
      out = out.flatMap((w) => (re.test(w) ? values.map((v) => w.replace(re, () => v)) : [w])).slice(0, 50);
    }
    if (sh === 'bash') {
      for (let n = 0; n < 3; n++) {
        out = out.flatMap((w) => { const m = w.match(/^([^{]*)\{([^{}]*,[^{}]*)\}(.*)$/); return m ? m[2].split(',').map((x) => m[1] + x + m[3]) : [w]; }).slice(0, 50);
      }
    }
    return out;
  }

  // The words that are no option, no option's value and no redirect. takes: the options whose value is the next word
  function plain(args, takes = null, option = /^-/) {
    const out = [];
    for (let i = 0; i < args.length; i++) {
      if (/^(?:\d|&)?[<>]/.test(args[i])) { if (/[<>]$/.test(args[i])) i++; } else if (option.test(args[i])) { if (takes && takes.test(args[i])) i++; }
      else out.push(args[i]);
    }
    return out;
  }
  const after = (args, re) => { const i = args.findIndex((a) => re.test(a)); return i < 0 ? undefined : args[i + 1]; };
  const depthOf = (args, long, short) => {
    const joined = args.map((a) => a.match(new RegExp(`^(?:${long})=(\\d+)$`))).find(Boolean);
    const n = joined ? joined[1] : after(args, new RegExp(`^(?:${long}${short ? `|${short}` : ''})$`));
    return /^\d+$/.test(n ?? '') ? Number(n) : Infinity;
  };
  const SLASH = /^\/{1,2}[a-z-]/i;
  // `dir /s C:\Users\lazar\godot.exe` looks for that name in all of C:\Users\lazar
  const holder = (w) => (/(?:^|[\\/])[^\\/]*(?:[*?][^\\/]*|[^\\/]\.\w{1,5})$/.test(w) ? [w, w.replace(/[^\\/]*$/, '') || '.'] : [w]);

  // One command -> { roots, depth } of the walk it makes, or null. Roots [] = where it runs.
  function walkOf(name, args, sh, piped) {
    const dos = sh !== 'bash';
    if (name === 'find') {
      if (dos && args.some((a) => /^\/[a-z]+$/i.test(a))) return null; // Windows' find looks in text
      const at = args.findIndex((a, i) => /^[-(!]/.test(a) && !/^-(?:[HLP]|O\d?|D)$/.test(a) && args[i - 1] !== '-D');
      const roots = plain(at < 0 ? args : args.slice(0, at), /^-D$/);
      // -prune is the only word that keeps find out of a folder (-not -path still walks it), and its -path must fit the root
      const real = (w) => w.replace(HOMES, () => HOME.replace(/^([a-z]):/i, (_, d) => `/${d.toLowerCase()}`));
      if (args.includes('-prune') && args.some((a, i) => PHONE_WORD.test(a) && (/^-i?name$/.test(args[i - 1])
        || (/^-(?:i?path|i?wholename)$/.test(args[i - 1]) && (a.startsWith('*') || roots.every((r) => real(a).startsWith(real(r)))))))) return null;
      return { roots, depth: depthOf(args, '-maxdepth') };
    }
    if (/^(?:[efz]?grep|rgrep)$/.test(name)) {
      if (name !== 'rgrep' && !args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) && !/^-[a-zA-Z]*?[efmABCdD]/.test(a.split(/[rR]/)[0]) || /^--(?:dereference-)?recursive$|^--directories=recurse$/.test(a))
        && after(args, /^-[a-zA-Z]*d$/) !== 'recurse') return null;
      if (args.some((a, i) => PHONE_WORD.test(a) && (/^--exclude-dir=/.test(a) || args[i - 1] === '--exclude-dir'))) return null;
      const own = args.some((a) => /^-[a-zA-Z]*[ef]$|^--(?:regexp|file)\b/.test(a));
      return { roots: plain(args, /^-[a-zA-Z]*[ABCmefdD]$|^--(?:regexp|file|include|exclude|exclude-dir|max-count|context)$/).slice(own ? 0 : 1) };
    }
    if (name === 'rg') {
      if (args.some((a) => /(?:^|=|^-g)!.*crossdevice/i.test(a)) || args.some((a) => /^--(?:version|type-list|help)$/.test(a))) return null;
      const own = args.some((a) => /^-[a-zA-Z]*[ef]$|^--(?:regexp|file|files)\b/.test(a));
      const roots = plain(args, /^-[a-zA-Z]*[gtTABCmefdjMrE]$|^--(?:i?glob|type|type-not|max-depth|regexp|file|replace|sort|sortr|max-count|context|encoding)$/).slice(own ? 0 : 1);
      return !roots.length && piped ? null : { roots, depth: depthOf(args, '--max-depth', '-d') };
    }
    if (name === 'fd' || name === 'fdfind') {
      if (args.some((a, i) => PHONE_WORD.test(a) && (/^(?:-E|--exclude=)/.test(a) || /^(?:-E|--exclude)$/.test(args[i - 1])))) return null;
      return { roots: plain(args, /^-[a-zA-Z]*[eEtdcjS]$|^--(?:extension|exclude|type|max-depth)$/).slice(1), depth: depthOf(args, '--max-depth', '-d') };
    }
    if (sh === 'ps' && /^(?:gci|get-childitem|ls|dir)$/.test(name)) {
      const deep = args.some((a) => /^-depth$/i.test(a)) ? Number(after(args, /^-depth$/i)) : NaN;
      if (Number.isNaN(deep) && !args.some((a) => /^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?(?::\$true)?$/i.test(a))) return null;
      const roots = plain(args, /^-(?:filter|include|exclude|erroraction|ea|depth|attributes)$/i).flatMap((w) => w.split(',')).filter(Boolean);
      return !roots.length && piped ? null : { roots: roots.flatMap(holder), depth: Number.isNaN(deep) ? Infinity : deep + 1 };
    }
    if (name === 'dir' && args.some((a) => /^\/{1,2}(?:[\w:-]+\/)*s(?:\/[\w:/-]+)?$/i.test(a))) return { roots: plain(args, null, SLASH).flatMap(holder) };
    if (name === 'ls' || name === 'dir') return args.some((a) => /^-[a-zA-Z1]*R|^--recursive$/.test(a)) ? { roots: plain(args) } : null;
    if (name === 'tree') {
      if (args.some((a, i) => PHONE_WORD.test(a) && args[i - 1] === '-I')) return null;
      return { roots: plain(args, /^-[LIPo]$/, /^-|^\/{1,2}[af]$/i), depth: depthOf(args, '-L') };
    }
    if (name === 'du') return args.some((a) => /^--exclude=.*crossdevice/i.test(a)) ? null : { roots: plain(args, /^-[dtB]$|^--(?:max-depth|exclude)$/) };
    if (name === 'where') { const r = after(args, /^\/{1,2}r$/i); return r === undefined ? null : { roots: [r] }; }
    if (name === 'robocopy' || name === 'xcopy') {
      if (!args.some((a) => /^\/{1,2}(?:s|e|mir)$/i.test(a))) return null;
      const xd = args.findIndex((a) => /^\/{1,2}xd$/i.test(a));
      if (xd >= 0 && args.slice(xd).some((a) => PHONE_WORD.test(a))) return null;
      return { roots: plain(args, null, SLASH).slice(0, 1).flatMap(name === 'xcopy' ? holder : (w) => [w]) };
    }
    return null;
  }

  // Inline code that walks the folder: os.walk(...), Path.home().rglob(...), glob('C:/Users/lazar/**'), readdir recursive
  const TEXT = String.raw`(?:[rRfFbBuU]{0,2}(["'])((?:(?!\1).)*)\1|((?:str\(\s*)?(?:pathlib\.)?Path\.home\(\)|os\.path\.expanduser\(\s*["']~[\\/]*["']\s*\)|os\.homedir\(\)|os\.environ(?:\.get\(|\[)\s*["'](?:USERPROFILE|HOME)["']\s*[\])]|process\.env\.(?:USERPROFILE|HOME)\b|\$home\b|\$env:userprofile\b))`;
  const CODE_WALKS = [
    String.raw`\bos\.f?walk\(\s*${TEXT}`,
    String.raw`\bPath\(\s*${TEXT}\s*\)\.(?:rglob\(|walk\(|glob\(\s*[rR]?["']\*\*)`,
    String.raw`()()(\bPath\.home\(\))\.(?:rglob\(|walk\(|glob\(\s*[rR]?["']\*\*)`,
    String.raw`\bi?glob\(\s*${TEXT}(?=[^)]*recursive\s*=\s*True)`,
    String.raw`\breaddir(?:Sync)?\(\s*${TEXT}[^)]*recursive\s*:\s*true`,
    String.raw`::(?:Get|Enumerate)\w+\(\s*${TEXT}[^)]*AllDirectories`,
  ].map((s) => new RegExp(s, 'gi'));
  function inCode(code, cwd) {
    for (const re of CODE_WALKS) {
      for (const m of code.matchAll(re)) {
        const p = m[3] ? parts('~') : parts(m[2].replace(/\\\\/g, '/').replace(/\/\*\*.*$/s, ''), cwd, 'ps');
        if (walks(p) && (p.length >= PHONE.length || !PHONE_WORD.test(code))) return p.join('/');
      }
    }
    return null;
  }

  // The root of the first walk of a command line that goes into the phone, or null
  function search(text, sh, cwd, vars = new Map()) {
    let code = '';
    text = String(text).replace(/\r\n/g, '\n');
    if (sh === 'ps') text = text.replace(/@(['"])[ \t]*\n[\s\S]*?\n\1@/g, "''");
    else if (text.includes('<<')) {
      text = text.replace(HEREDOC, (_, head, q, tag, rest, body = '') => {
        const feeds = `${head.split(/[;&|(]/).at(-1)} ${rest}`.toLowerCase().split(/[\s;&|()]+/).map((w) => w.split('/').at(-1).replace(/\.exe$/, ''));
        const away = feeds.some((w) => /^(?:ssh|docker|adb|wsl)$/.test(w));
        if (!away && feeds.some((w) => CODE.test(w))) code += body;
        return !away && feeds.some((w) => SHELL.test(w)) ? `${head}${rest}\n${body}` : `${head}${rest}`;
      });
    }
    let hit = inCode(sh === 'ps' ? `${code}\n${text}` : code, cwd);
    const outer = []; // a subshell's cd ends with it
    let last = null; // where `cd -` goes back to
    for (const { words: all, piped, open, close } of hit ? [] : commands(text, sh)) {
      if (open) outer.push(cwd);
      if (close && outer.length) cwd = outer.pop();
      if (!all) continue;
      let words = all, m;
      // values: X=/c/Users/lazar, $r = $HOME, for d in ~ /c
      const loop = words.findIndex((w) => w.toLowerCase() === 'in');
      if (loop > 0 && loop < 3 && (words[0] === 'for' || words[0].startsWith('$'))) {
        vars.set(words[loop - 1].replace(/^\$/, ''), words.slice(loop + 1).flatMap((w) => w.split(',')).filter(Boolean).flatMap((w) => expand(w, sh, vars)));
        continue;
      }
      if (sh === 'ps' && (m = words[0].match(/^\$(\w+)(?:=(.*))?$/)) && (m[2] !== undefined || words[1] === '=')) {
        words = m[2] !== undefined ? [m[2], ...words.slice(1)] : words.slice(2);
        if (!words.length) continue;
        if (words.length === 1) vars.set(m[1], words[0].split(',').flatMap((w) => expand(w, sh, vars)));
      }
      for (let before = false; words.length; words = words.slice(1)) {
        if (sh === 'bash' && (m = words[0].match(/^(\w+)=(.*)$/))) vars.set(m[1], expand(m[2], sh, vars));
        else if (BEFORE.has(words[0].toLowerCase())) before = true;
        else if (!(before && /^(?:-|\d+[smh]?$|\{\}$)/.test(words[0]))) break;
      }
      if (!words.length) continue;
      const name = words[0].toLowerCase().split(/[\\/]/).at(-1).replace(/\.(?:exe|cmd|com)$/, '');
      const args = words.slice(1).flatMap((w) => expand(w, sh, vars));
      if (/^(?:cd|chdir|pushd|sl|set-location|push-location)$/.test(name)) {
        const to = plain(args, null, /^-.|^\/{1,2}d$/i)[0], now = cwd;
        cwd = to === '-' ? last : to !== undefined ? parts(to, cwd, sh) : sh === 'bash' && name === 'cd' ? parts('~') : cwd;
        last = now;
        continue;
      }
      if (name === 'eval') hit = search(args.join(' '), 'bash', cwd, vars);
      else if (SHELL.test(name)) { const line = after(args, /^-\w*c$/); hit = line ? search(line, 'bash', cwd, vars) : null; }
      else if (POWERSHELL.test(name) || name === 'cmd') {
        let c = args.findIndex((w) => (name === 'cmd' ? /^\/{1,2}[ck]$/i : /^-c(?:ommand)?$/i).test(w));
        if (c < 0 && name !== 'cmd') c = args.findIndex((w) => /\s/.test(w)) - 1; // powershell "gci ..."
        if (c >= -1 && args.length > c + 1 && (c >= 0 || /\s/.test(args[0]))) hit = search(args.slice(c + 1).join(' '), name === 'cmd' ? 'cmd' : 'ps', cwd);
      } else if (CODE.test(name)) { const line = after(args, /^-(?:c|e|p|-eval|-print)$/); hit = line ? inCode(line, cwd) : null; }
      else {
        const w = walkOf(name, args, sh, piped);
        const root = w && (w.roots.length ? w.roots : ['.']).map((r) => parts(r, cwd, sh)).find((p) => walks(p, w.depth));
        hit = root ? root.join('/') : null;
      }
      if (hit) break;
    }
    return hit || null;
  }

  // A tool call -> the root of its walk into the phone, or null
  return function find(tool, input, folder) {
    const i = input || {}, cwd = folder ? parts(folder, null, 'ps') : null;
    if (tool === 'Bash' || tool === 'PowerShell') return search(i.command ?? '', tool === 'Bash' ? 'bash' : 'ps', cwd);
    if (tool !== 'Grep' && tool !== 'Glob') return null;
    if (/!.*crossdevice/i.test(i.glob ?? '')) return null;
    let at = String(i.path || '.');
    if (tool === 'Glob') { // it walks from the last folder its pattern names in full
      const names = String(i.pattern ?? '').replace(/\\/g, '/').split('/'), wild = names.findIndex((n) => /[*?[{]/.test(n));
      const base = names.slice(0, wild < 0 ? -1 : Math.min(wild, names.length - 1)).join('/');
      at = /^(?:[a-z]:|~|\/)/i.test(String(i.pattern ?? '').replace(/\\/g, '/')) ? base || '/' : `${at}/${base}`;
    }
    const p = parts(at, cwd, 'ps');
    return walks(p) ? p.join('/') : null;
  };
}

const homeSearchReason = (root) => `Not run: this searches all of ${root}, and CrossDevice in Luka's user folder is his phone: a search that goes in `
  + 'there makes Windows download his files (5.8 GB on 2026-12-27). Search the likely folder instead (the project, Desktop/master-project, '
  + 'AppData/Local, .claude), or leave the phone out: find ~ -name CrossDevice -prune -o -name "X" -print; grep -r --exclude-dir=CrossDevice; '
  + "rg -g '!CrossDevice'. Godot: C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe. "
  + 'adb: C:/Users/lazar/AppData/Local/Android/Sdk/platform-tools/adb.exe.';
// <<< matcher

const find = homeSearch(homedir());

/** The root of a search that would go into the phone, or null. */
export const searchesHome = (tool, input, cwd, env = process.env) => (env.TYPEPLAY_SERVER === '1' ? null : find(tool, input, cwd));

/** The sessions' `hooks` option (run.mjs, icon.mjs). A fault in the matcher never stops a build. */
export const NO_HOME_SEARCH = {
  PreToolUse: [{
    matcher: 'Bash|PowerShell|Grep|Glob',
    hooks: [async ({ tool_name, tool_input, cwd }) => {
      let root = null;
      try { root = searchesHome(tool_name, tool_input, cwd); } catch { /* let it through */ }
      return root ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: homeSearchReason(root) } } : {};
    }],
  }],
};
