// The build's own check at the end of a session (run.mjs). One browser engine crash is not the game's failure: on
// 2026-12-25 a finished game, its tests, tuning and speed all fine, was thrown away after 26 minutes for one
// "RuntimeError: memory access out of bounds" from the hidden browser. So when engine crashes are the check's only
// errors, it runs once more on the same files and the second result counts: a crash that comes again still fails. Any
// other error, alone or beside a crash, fails at once, and so does a crash with no time left for a second check. No AI call.

/** A wasm trap: the engine died in the browser (a script's own error is "SCRIPT ERROR"). */
const CRASH = /^\[browser\] (?:Uncaught )?RuntimeError: (?:memory access out of bounds|null function|unreachable|table index is out of bounds)/;

/** Whether everything this check found wrong is a browser engine crash. `stdout`: check.mjs's own. */
export function engineCrashOnly(stdout) {
  const lines = stdout.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith('CHECK: '));
  const count = Number(/^CHECK: FAIL \((\d+) error/.exec(lines[at])?.[1] ?? 0);
  const errors = lines.slice(at + 1, at + 1 + count);
  return count > 0 && errors.length === count && errors.every((l) => CRASH.test(l.trim()));
}

/** `run`: one check, { status, stdout }. `again`: whether a pass would still help (the session itself ended well).
 * `fits`: whether there is time for another check that takes as long, in ms (time-left.mjs). */
export async function finalCheck(run, { again = true, fits = () => true, log = console.log } = {}) {
  const from = Date.now();
  const first = await run();
  if (first.status === 0 || !again || !engineCrashOnly(first.stdout) || !fits(Date.now() - from)) return first;
  log(`\n[check] the browser engine crashed (${/RuntimeError: [^\r\n]*/.exec(first.stdout)[0]}) and nothing else was wrong: running the check once more`);
  return run();
}
