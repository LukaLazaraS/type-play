// When the agent's own last check counts as the build's final one, with no browser and no AI call: node tests/last-check.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { endsWithCheck, fingerprint, lastCheck } from '../tools/last-check.mjs';

const CHECK = '/app/packages/agent/tools/check.mjs';
for (const c of [`node "${CHECK}"`, `node ${CHECK} 2>&1 | tail -30`, `sed -i s/a/b/ main.gd && node "${CHECK}" 2>&1 | grep -E "CHECK|tests:|\\[" | head`, `node "${CHECK}" 2>&1 | grep -v "^screenshot" | tail -20`])
  assert.ok(endsWithCheck(c, CHECK), `ends with the check: ${c}`);
for (const c of [`node "${CHECK}" && sed -i s/a/b/ main.gd`, `node "${CHECK}"; ls`, `node "${CHECK}" | tee out.gd`, `node "${CHECK}" > out.txt`, `node "${CHECK}" --icon-only`, `node "${CHECK}" --test board 2>&1 | tail -15`, `cat ${CHECK}`, `echo ${CHECK}`, `node "${CHECK}" | head -$(touch x)`, 'ls'])
  assert.ok(!endsWithCheck(c, CHECK), `doesn't: ${c}`);

const dir = mkdtempSync(join(tmpdir(), 'last-check-'));
try {
  mkdirSync(join(dir, 'export', 'web'), { recursive: true });
  mkdirSync(join(dir, '.godot'));
  const put = (f, text) => writeFileSync(join(dir, f), text);
  put('main.gd', 'a');
  assert.equal(fingerprint(dir), '', 'no build in export/: nothing to reuse');
  put('export/web/index.html', 'x');

  const use = (id, command, name = 'Bash') => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: { command } }] } });
  const answer = (id, text, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error }] } });
  const run = (...msgs) => { const c = lastCheck({ dir, checkPath: CHECK }); for (const m of msgs) typeof m === 'function' ? m() : c.see(m); return c.passed(); };
  const node = `node "${CHECK}" 2>&1 | tail -30`;
  const OK = 'CHECK: OK\ntests: core_test.tscn: 10 passed, 0 failed\n';

  assert.equal(run(use('1', node), answer('1', OK)), OK, 'a pass, then nothing: reused');
  assert.equal(run(use('1', node), answer('1', OK), () => put('NOTES.md', 'new'), () => put('.godot/cache', 'x')), OK, 'only the notes and a cache changed: reused');
  assert.equal(run(use('1', node), answer('1', OK), () => put('main.gd', 'b')), null, 'the code changed after');
  assert.equal(run(use('1', node), answer('1', OK), () => put('new.gd', 'b')), null, 'a new file after');
  assert.equal(run(use('1', node), answer('1', OK), () => put('export/web/index.html', 'another build')), null, 'another build after');
  assert.equal(run(use('1', node), answer('1', 'CHECK: FAIL (1 error)\n  [run] x')), null, 'a failed check');
  assert.equal(run(use('1', node), answer('1', OK), use('2', node), answer('2', 'CHECK: FAIL (1 error)\n  [run] x')), null, 'a pass, then a fail on the same files: the full check decides');
  assert.equal(run(use('1', node), answer('1', OK), use('2', node)), null, 'a check still running');
  assert.equal(run(use('1', node), use('2', 'x', 'Edit'), answer('2', 'done'), answer('1', OK)), null, 'an edit beside the check');
  assert.equal(run(use('2', 'x', 'Edit'), use('1', node), answer('2', 'done'), answer('1', OK)), null, 'an edit that began before the check');
  assert.equal(run(use('1', 'echo "CHECK: OK"'), answer('1', OK)), null, 'the words without the check');
  assert.equal(run(use('1', node), answer('1', 'tests: 10 passed')), null, 'no verdict in what was shown');
  assert.equal(run(), null, 'no check at all');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('last check: ok');
