// The retries' circuit breaker (src/runs/breaker.ts, 2026-12-05): 3 runs killed by our server within 15 min turn the
// retries off and tell HQ once (the kill that opens it says so); kills spread wider than the window don't; a run that
// finishes cleanly turns them on again and forgets the kills. Pure: no database. The cap itself (3 attempts, then
// "try again in a few minutes") and the breaker in a real API: test/retry-e2e.mjs.
//   npm run test:breaker -w @typeplay/server        (after npm run build)
const { KillBreaker, KILL_TRIP, KILL_WINDOW_MS } = await import("../dist/runs/breaker.js");

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const MIN = 60_000;
ok(KILL_TRIP === 3 && KILL_WINDOW_MS === 15 * MIN, "3 kills within 15 minutes");

console.log("trips at the third kill within 15 min, and says so once");
const b = new KillBreaker();
const t0 = Date.parse("2026-12-05T10:00:00Z");
ok(b.kill(t0) === false && !b.open, "1 kill: retries on");
ok(b.kill(t0 + 5 * MIN) === false && !b.open, "2 kills: retries on");
ok(b.kill(t0 + 14 * MIN) === true && b.open, "the 3rd kill within 15 min opens it (the one alert)");
ok(b.kill(t0 + 15 * MIN) === false && b.kill(t0 + 16 * MIN) === false && b.open, "more kills: still open, no second alert");
ok(b.open, "no retry while open, however long (only a clean finish closes it)");
ok(b.kill(t0 + 120 * MIN) === false && b.open, "a kill two hours later: still open, still no new alert");

console.log("a clean finish closes it and forgets the kills");
ok(b.clean() === true && !b.open, "a clean finish: retries on again");
ok(b.clean() === false, "another clean finish changes nothing (no 'closed' twice)");
ok(b.kill(t0 + 121 * MIN) === false && b.kill(t0 + 122 * MIN) === false && !b.open, "two new kills after it: still on (the old ones forgotten)");
ok(b.kill(t0 + 123 * MIN) === true && b.open, "the third new one opens it again, with its one alert");

console.log("kills spread wider than the window never trip it");
const w = new KillBreaker();
ok([0, 8, 16, 24, 32].every((m) => w.kill(t0 + m * MIN) === false) && !w.open, "a kill every 8 min: at most 2 within any 15 min");
ok(w.recent(t0 + 32 * MIN) === 2, `the window holds the last 2 (${w.recent(t0 + 32 * MIN)})`);
ok(w.clean() === false && !w.open, "a clean finish while closed: nothing to close");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
