// The time a build has left (run.mjs --deadline, the moment the server stops it: RUN_TIMEOUT_MIN after its start). On
// 2026-12-26 two games whose core was finished and saved were thrown away because the time ran out in the polish step.
// So a step after the core starts only when it can still get somewhere, and ends while there is time to close the build:
// the core is the game then, as when the step fails its check. The core itself, a change and a one-step build run on to
// the server's stop. No --deadline: nothing here limits anything.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

/** Kept for closing: the rollback, then the asset capture beside the icon and the closing calls. The capture is the long
 * one: 14-63 s in nine of ten builds, 200 s at most (runs.jsonl `captureSeconds`, 44 builds; run.mjs captureAssets). */
export const CLOSING_MS = 4 * 60_000;
/** A step needs about this long: the median is 4.4 min for polish and 5.1 for content, their checks included (runs.jsonl
 * `attempts`, 45 steps). */
export const STEP_MS = 5 * 60_000;

/** `deadline`: ms since 1970, or nothing. */
export const canStart = (deadline, now = Date.now()) => !deadline || deadline - now >= CLOSING_MS + STEP_MS;
export const mustEnd = (deadline, now = Date.now()) => !!deadline && deadline - now <= CLOSING_MS;
/** Whether what took `ms` can run once more (the check after a browser crash, final-check.mjs). */
export const fitsAgain = (deadline, ms, now = Date.now()) => !deadline || deadline - now - CLOSING_MS >= ms;

/** Ends a process and everything it started, by their ids. (On Windows a command Git Bash runs can lose its parent and end by
 * itself later, runs/agent.ts `sweep`; the server is Linux.) */
function killTree(pid) {
  if (process.platform === 'win32') { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 15_000 }); return; }
  const parents = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).flatMap((p) => {
    try { return [[Number(p), Number(readFileSync(`/proc/${p}/stat`, 'utf8').split(') ').at(-1).split(' ')[1])]]; } catch { return []; } // gone meanwhile
  });
  const tree = [pid];
  for (const id of tree) tree.push(...parents.filter(([, parent]) => parent === id).map(([p]) => p));
  for (const id of tree) try { process.kill(id, 'SIGKILL'); } catch { /* gone already */ }
}

/** Ends the processes given to `watch` when only the closing time is left; `over` says that it did. The clock is read
 * every second, so a PC that slept is noticed too. */
export function endInTime(deadline) {
  const running = new Set();
  const step = {
    over: false,
    watch(child) { running.add(child); child.once('exit', () => running.delete(child)); return child; },
    done: () => clearInterval(timer),
  };
  const timer = deadline ? setInterval(() => {
    if (!mustEnd(deadline)) return;
    step.over = true;
    step.done();
    for (const child of running) if (child.pid) killTree(child.pid);
  }, 1000) : undefined;
  return step;
}
