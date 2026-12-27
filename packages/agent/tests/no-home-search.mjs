// On a developer PC the game agent never searches the whole user folder, where Luka's phone is (tools/no-home-search.mjs):
// the decision over a few commands, and the hook's own answer. No search is run. The full table (150 calls) is HQ's
// _HQ/v2/runtime/tests/home-search-cases.json, over the same matcher.
//   node tests/no-home-search.mjs
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { NO_HOME_SEARCH, searchesHome } from '../tools/no-home-search.mjs';

const home = homedir().replaceAll('\\', '/');
const cwd = `${home}/Desktop/master-project/startups/type-play/packages/agent/output/game`;
const REFUSED = [
  ['Bash', 'find ~ -maxdepth 6 -iname "godot*.exe"'], // the one of 2026-12-27: 5.8 GB of the phone
  ['Bash', `find ${home} -maxdepth 6 -iname "godot*.exe" 2>/dev/null | head -5`],
  ['Bash', 'ls -la; find $HOME -name "Godot*"'], ['Bash', 'find / -iname "godot*" 2>/dev/null'], ['Bash', 'grep -rl godot ~'],
  ['Bash', 'cmd //c "dir /s /b C:\\Users\\godot*.exe"'], ['Bash', 'powershell -c "Get-ChildItem $HOME -Recurse -Filter godot*"'],
  ['Glob', { pattern: '**/godot*.exe', path: home }], ['Glob', { pattern: `${home}/**/godot*.exe` }], ['Grep', { pattern: 'x', path: home }],
];
const ALLOWED = [
  ['Bash', 'find . -name "*.gd"'], ['Bash', `find ${home}/Godot -name "Godot*.exe"`], ['Bash', 'ls -la ~'], ['Bash', 'grep -rn "func _ready" .'],
  ['Bash', 'find ~ -maxdepth 1'], ['Bash', 'find ~ -name CrossDevice -prune -o -name "godot*" -print'], ['Bash', 'node ../../tools/check.mjs game'],
  ['Bash', "cat > a.md <<'E'\nfind ~ -name x\nE"], ['Bash', undefined], ['Glob', { pattern: '**/*.gd' }], ['Grep', { pattern: 'speed' }], ['Read', { file_path: 'main.gd' }],
];
const input = (i) => (typeof i === 'object' ? i : { command: i });
const pc = {}, server = { TYPEPLAY_SERVER: '1' };
for (const [tool, i] of REFUSED) {
  assert.ok(searchesHome(tool, input(i), cwd, pc), `refused on a PC: ${JSON.stringify(i)}`);
  assert.equal(searchesHome(tool, input(i), cwd, server), null, `allowed on the server: ${JSON.stringify(i)}`);
}
for (const [tool, i] of ALLOWED) assert.equal(searchesHome(tool, input(i), cwd, pc), null, `allowed: ${JSON.stringify(i)}`);

// The hook as the session gets it: a deny that says where Godot is, or nothing.
delete process.env.TYPEPLAY_SERVER;
const [{ matcher, hooks: [hook] }] = NO_HOME_SEARCH.PreToolUse;
for (const tool of ['Bash', 'Grep', 'Glob']) assert.match(tool, new RegExp(`^(${matcher})$`));
const ask = ([tool_name, i]) => hook({ hook_event_name: 'PreToolUse', tool_name, tool_input: input(i), cwd });
const no = (await ask(REFUSED[0])).hookSpecificOutput;
assert.equal(no.hookEventName, 'PreToolUse');
assert.equal(no.permissionDecision, 'deny');
assert.match(no.permissionDecisionReason, /Godot_v4/);
assert.deepEqual(await ask(ALLOWED[0]), {});
assert.deepEqual(await hook({ tool_name: 'Bash' }), {});
process.env.TYPEPLAY_SERVER = '1';
assert.deepEqual(await ask(REFUSED[0]), {});
console.log('no home search: ok');
