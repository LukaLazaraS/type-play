// On a developer PC the game agent doesn't end processes. On 2026-12-26 its own check timed out and it ran
// `taskkill //F //IM Godot_…exe`, which ended 23 Godots of other projects. A hook refuses such a command and says what
// to do instead (a hook's deny holds in bypassPermissions too). The live server sets TYPEPLAY_SERVER=1 and gives each
// job a user of its own, which can't reach another job's processes: nothing is refused there.
//
// It is a guard against a mistake, not a wall: it reads the command's words where a command stands, so a script that
// ends processes from inside (node, python, a .sh file) passes, and so does a file or a grep that only holds the word.

const SHELLS = new Set(['bash', 'sh', 'zsh']);
const POWERSHELLS = new Set(['powershell', 'pwsh']);
// Words that stand before the real command: `sudo pkill`, `then pkill`, `xargs kill`.
const BEFORE = new Set(['sudo', 'env', 'nohup', 'exec', 'command', 'builtin', 'time', 'timeout', 'xargs', 'start', 'winpty', 'wsl',
  'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '&']);
const ENDS = new Set(['taskkill', 'tskill', 'stop-process', 'spps', 'pkill', 'killall']);

// What stands in `$(...)` or in backticks, which starts at `i`; null when it doesn't end.
function inside(text, i, escape) {
  const tick = text[i] === '`';
  let depth = 0, quote = '';
  for (let n = tick ? i + 1 : i + 2; n < text.length; n++) {
    const c = text[n];
    if (c === escape && quote !== "'") n++;
    else if (tick) { if (c === '`') return text.slice(i + 1, n); }
    else if (quote) {
      if (c === quote) quote = '';
      else if (quote === '"' && text.startsWith('$(', n)) n += (inside(text, n, escape)?.length ?? 0) + 2;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && depth-- === 0) return text.slice(i + 2, n);
  }
  return null;
}

// The commands of a line, each as its words: quotes keep a word whole (and what a double-quoted text runs in `$(...)` or
// backticks is a command too), comments and heredoc bodies are left out.
function commands(text, powershell) {
  const all = [[]], ran = [];
  let word = null, quote = '', heredocs = [];
  const endWord = () => { if (word !== null) all.at(-1).push(word); word = null; };
  const endCommand = () => { endWord(); all.push([]); };
  const escape = powershell ? '`' : '\\';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === escape && quote === '"' && i + 1 < text.length) word += text[++i];
      else {
        const run = quote === '"' && (text.startsWith('$(', i) || c === '`') ? inside(text, i, escape) : null;
        if (run === null) { word += c; continue; }
        ran.push(...commands(run, powershell));
        const whole = run.length + (c === '`' ? 2 : 3);
        word += text.slice(i, i + whole);
        i += whole - 1;
      }
    } else if (c === '"' || c === "'") { quote = c; word ??= ''; }
    else if (c === escape) { if (text[++i] !== '\n') word = (word ?? '') + (text[i] ?? ''); }
    else if (c === '#' && word === null) { while (i + 1 < text.length && text[i + 1] !== '\n') i++; }
    else if (c === '\n') {
      endCommand();
      for (const end of heredocs) {
        const rest = text.slice(i + 1);
        const body = rest.match(new RegExp(`^[\\s\\S]*?^\\t*${end}\\r?$`, 'm'));
        if (body) i += body[0].length;
      }
      heredocs = [];
    } else if (/\s/.test(c)) endWord();
    else if (!powershell && text.startsWith('<<', i) && text[i + 2] !== '<') {
      const mark = text.slice(i).match(/^<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1/);
      if (mark) heredocs.push(mark[2]);
      endWord();
      i += (mark ? mark[0].length : 2) - 1;
    } else if (';|&()'.includes(c) || (powershell ? '{}'.includes(c) : c === '`')) endCommand();
    else word = (word ?? '') + c;
  }
  endWord();
  return [...all, ...ran].filter((words) => words.length);
}

const nameOf = (word) => word.toLowerCase().split(/[\\/]/).at(-1).replace(/\.exe$/, '');
const isSwitch = (word) => /^-|^\/\/?\w+$/.test(word);

function ends(words, powershell) {
  let i = 0;
  // `X=1 timeout 5 taskkill`: past the settings and the words before a command, with their switches and numbers
  for (let before = false; i < words.length; i++) {
    if (BEFORE.has(nameOf(words[i]))) {
      if (nameOf(words[i]) === 'command' && /^-[vV]$/.test(words[i + 1] ?? '')) return false; // only asks where it is
      before = true;
    } else if (!/^\w+=/.test(words[i]) && !(before && (words[i] === '' || words[i] === '{}' || /^(-|\d+[smh]?$|\/\/?\w$)/.test(words[i])))) break;
  }
  if (i >= words.length) return false;
  const name = nameOf(words[i]), rest = words.slice(i + 1);
  if (ENDS.has(name) || (powershell && /\.kill$/i.test(words[i]))) return true;
  if (name === 'wmic') return rest.some((w) => /^process$/i.test(w)) && rest.some((w) => /^(delete|terminate)$/i.test(w));
  if (name === 'kill') {
    if (powershell) return true;
    if (/^-(0|l|L)$/.test(rest[0] ?? '')) return false; // asks, ends nothing
    const targets = rest.filter((w, n) => !w.startsWith('-') && !/^\d*[<>]/.test(w) && !/^\d*[<>]+$/.test(rest[n - 1] ?? ''));
    return !targets.length || targets.some((w) => !/^(\$!|%\d+)$/.test(w)); // `$!` and `%1` are this command's own jobs
  }
  if (name === 'eval') return lineEnds(rest.join(' '), false);
  if (SHELLS.has(name)) {
    const c = rest.findIndex((w) => /^-\w*c$/.test(w));
    return c >= 0 && lineEnds(rest[c + 1] ?? '', false);
  }
  if (POWERSHELLS.has(name) || name === 'cmd') {
    // past the switches and their values (`-ExecutionPolicy Bypass`) to what is run
    const c = rest.findIndex((w) => /^(-c|-command|\/\/?[ck])$/i.test(w));
    const line = (c >= 0 ? rest.slice(c + 1) : rest.filter((w) => !isSwitch(w) || w.includes(' '))).join(' ');
    return lineEnds(line, name !== 'cmd');
  }
  return false;
}
const lineEnds = (line, powershell) => commands(line, powershell).some((words) => ends(words, powershell));

/** Would this shell command end processes, on a PC where they may belong to other work? */
export const endsProcesses = (command, env = process.env, tool = 'Bash') =>
  env.TYPEPLAY_SERVER !== '1' && lineEnds(String(command ?? ''), tool === 'PowerShell');

const REASON = 'Not run: this command ends processes, and the others on this PC belong to other work. The check cleans up its own '
  + 'processes, also when it times out. Leave the processes alone and run the check again.';

/** The build session's `hooks` option (run.mjs). */
export const NO_KILL = {
  PreToolUse: [{
    matcher: 'Bash|PowerShell',
    hooks: [async ({ tool_name, tool_input }) => (endsProcesses(tool_input?.command, process.env, tool_name)
      ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } }
      : {})],
  }],
};
