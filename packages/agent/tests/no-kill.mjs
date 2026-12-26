// On a developer PC the game agent never ends processes (tools/no-kill.mjs): the decision over a table of commands,
// and the hook's own answer. No model, no process is started or ended.
//   node tests/no-kill.mjs
import assert from 'node:assert/strict';
import { endsProcesses, NO_KILL } from '../tools/no-kill.mjs';

const REFUSED = [
  'taskkill //F //IM Godot_v4.7.2-stable_win64.exe', // the one of 2026-12-26: it ended 23 Godots of other work
  'taskkill //F //IM Godot_v4.7.2-stable_win64.exe 2>&1; sleep 3; cd game && ls',
  'cd x && taskkill /F /IM godot.exe',
  'cd "C:/a b" && TASKKILL.EXE -f -im godot.exe',
  'sleep 1\ntaskkill /PID 1234',
  'C:/Windows/System32/taskkill.exe /PID 12 /T',
  'cmd //c "taskkill /F /IM godot.exe"',
  'cmd.exe /c taskkill /F /IM godot.exe',
  'powershell -Command "Stop-Process -Name godot -Force"',
  'powershell.exe -NoProfile -c "Get-Process godot | Stop-Process"',
  'pwsh -Command "Get-Process | % {spps $_}"',
  "powershell \"kill -Name godot\"",
  'powershell -c "(Get-Process godot).Kill()"',
  'bash -c "pkill -f godot"',
  'pkill godot', 'killall -9 godot', 'sudo killall godot',
  'kill 1234', 'kill -9 1234', 'kill -TERM $PID', 'kill $(pgrep godot)', 'kill $! 1234',
  'pgrep godot | xargs -n 1 kill -9',
  'if true; then pkill godot; fi',
  'X=1 timeout 5 taskkill /IM godot.exe',
  'wmic process where "name=\'godot.exe\'" delete',
  'wmic process where name="godot.exe" call terminate',
  'tskill godot', 'TSKILL.EXE 1234 /A',
  // run inside a text, which only double quotes allow
  'echo "$(taskkill /F /IM godot.exe)"', 'X="done: $(cd "a b" && pkill godot)"; echo $X', 'echo "`pkill godot`"',
  'echo "$(echo "$(kill 1234)")"', 'kill "$(pgrep godot)"', 'powershell -c "echo \\"$(Stop-Process -Name godot)\\""',
  'eval "taskkill /F /IM godot.exe"', "eval 'cd x; pkill godot'", 'eval taskkill /F /IM godot.exe',
];
const ALLOWED = [
  'ls -la', '', 'node tools/check.mjs game',
  'grep -rn "taskkill" .', 'grep -n kill player.gd', "grep -rn 'a; pkill b' .", 'echo "x && taskkill /F"', 'echo kill 5',
  "sed -i 's/kill 5/hurt 5/' enemy.gd", 'cat kill.gd; ls taskkill', './kill_test.sh 5', 'git log --grep=pkill',
  "cat > enemy.gd <<'EOF'\nextends Node2D\nfunc kill():\n\tqueue_free()\nkill 5\nEOF\nls",
  'ls # don\'t run taskkill; pkill godot',
  'python -m http.server 8123 & sleep 2; kill $!', 'kill %1 2>/dev/null', 'kill "$!" > /dev/null', 'kill -0 1234', 'kill -l',
  'command -v taskkill', 'which pkill', 'tasklist | grep -i godot', 'wmic process get name',
  'echo "$(ls "a b") and $((2 * (3 + 4)))"', "echo '$(taskkill /F)'", 'echo "\\$(taskkill /F)"', 'echo "$(grep -n kill a.gd)"',
  'echo "it costs $(5"', 'eval "ls; echo taskkill"', 'eval', 'echo eval "taskkill /F"',
  "cat > a.md <<'EOF'\nit's \"$(kill 5)\"\nEOF\nls", 'git commit -m "$(cat <<\'EOF\'\nDon\'t kill the enemy\nEOF\n)"',
  'powershell -Command "Get-Process godot"', 'powershell -c "Select-String Stop-Process x.txt"',
];
const pc = {}, server = { TYPEPLAY_SERVER: '1' };
for (const c of REFUSED) {
  assert.equal(endsProcesses(c, pc), true, `refused on a PC: ${c}`);
  assert.equal(endsProcesses(c, server), false, `allowed on the server: ${c}`);
}
for (const c of ALLOWED) assert.equal(endsProcesses(c, pc), false, `allowed: ${c}`);
assert.equal(endsProcesses('Stop-Process -Id 5', pc, 'PowerShell'), true);
assert.equal(endsProcesses(undefined, pc), false);

// The hook as the session gets it: a deny with a reason, or nothing.
delete process.env.TYPEPLAY_SERVER;
const [{ matcher, hooks: [hook] }] = NO_KILL.PreToolUse;
assert.match('Bash', new RegExp(`^(${matcher})$`));
const ask = (command) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
const no = (await ask(REFUSED[0])).hookSpecificOutput;
assert.equal(no.hookEventName, 'PreToolUse');
assert.equal(no.permissionDecision, 'deny');
assert.match(no.permissionDecisionReason, /run the check again/);
assert.deepEqual(await ask('ls'), {});
console.log('no kill: ok');
