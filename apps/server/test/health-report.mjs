// The daily health report's text and timing (src/notify/health-report.ts, 2026-12-04), from fixture numbers: nothing is
// sent and no database is needed (the real send happens on the live server, where HQ_ALERT_URL is set).
//   npm run test:health -w @typeplay/server        (after npm run build)
const { formatHealth, nextReportAt, dueOnBoot, longestWaitMin, tbilisiDay } = await import("../dist/notify/health-report.js");

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};
const now = new Date("2026-12-05T05:00:00Z"); // 09:00 in Tbilisi
const quiet = {
  hours: 24,
  builds: { done: 14, failed: {}, stopped: 1 },
  killed: { retried: 0, retriedBuilt: 0, busy: 0, retryUsd: 0, absorbedUsd: 0 },
  queue: { longestWaitMin: 2.4, waitedTooLong: 0 },
  apiStarts: 1,
  spend: { monthUsd: 41.5, alertUsd: 300, capUsd: 500 },
  signups: 3,
  reports: 0,
  payments: { parked: 0, failed: 0 },
  host: { at: "2026-12-05T04:50:00Z", kernelOomKills24h: 0, runnerOomKills: 0, containerRestarts: { api: 0, runner: 0 }, startedLast24h: [], api5xx24h: 0, diskUsedPct: 41, memUsedPct: 58 },
  hostStale: false,
  serverFiles: true,
};

console.log("a quiet day: one 'all OK' line, then the numbers");
const a = formatHealth(quiet, now);
const lines = a.split("\n");
ok(lines[0] === "TypePlay daily report, last 24 h (2026-12-05 09:00 Tbilisi): all OK.", `first line: "${lines[0]}"`);
ok(lines.length === 5 && a.length < 700, `short: ${lines.length} lines, ${a.length} characters`);
ok(/Builds: 14 done, 0 failed, 1 stopped\. Killed by our server: 0/.test(a) && /longest wait 2 min, waited too long 0/.test(a), "builds and the line");
ok(/kernel OOM kills 0, runner OOM count 0, API 5xx 0, API starts 1, container restarts 0, disk 41%, memory 58%/.test(a), "the server's numbers");
ok(/\$41\.50 of the \$300 warning line \(\$500 cap\)\. Sign-ups 3\. New gallery reports 0\./.test(a), "spend, sign-ups, reports");

console.log("a bad day: what is off comes first, the worst first");
const bad = {
  ...quiet,
  builds: { done: 9, failed: { failed: 2, timeout: 1, server_busy: 1 }, stopped: 0 },
  killed: { retried: 3, retriedBuilt: 2, busy: 1, retryUsd: 1.234, absorbedUsd: 0.5 },
  queue: { longestWaitMin: 17.6, waitedTooLong: 2 },
  apiStarts: 3,
  reports: 1,
  payments: { parked: 2, failed: 1 },
  host: { ...quiet.host, kernelOomKills24h: 2, runnerOomKills: 5, containerRestarts: { api: 0, runner: 1 }, startedLast24h: ["runner"], api5xx24h: 7, diskUsedPct: 86 },
};
const b = formatHealth(bad, now);
const first = b.split("\n")[0];
ok(first.startsWith("TypePlay daily report, last 24 h (2026-12-05 09:00 Tbilisi): needs a look: 2 kernel OOM kill(s); 3 payment event(s) not applied (parked 2, given up 1"), `first line names the worst first: "${first.slice(0, 140)}…"`);
for (const [what, re] of [
  ["too busy", /1 build\(s\) failed "too busy"/],
  ["retries", /3 build\(s\) killed by our server and retried/],
  ["waited too long", /2 build\(s\) waited too long and left the line/],
  ["the longest wait", /a build waited 18 min in line/],
  ["5xx", /7 API 5xx answer\(s\)/],
  ["API restarts", /the API started 3 times/],
  ["container starts", /container\(s\) started: runner/],
  ["disk", /disk 86% full/],
  ["failed builds", /4 build\(s\) failed/],
  ["gallery reports", /1 new gallery report\(s\) to handle/],
]) ok(re.test(first), `…and ${what}`);
ok(/retries' AI \$1\.23 \(we paid \$0\.50\)/.test(b), "the retries' AI cost, and what of it we paid");
ok(/Builds: 9 done, 4 failed \(failed 2, timeout 1, server_busy 1\)/.test(b) && /container restarts runner 1/.test(b), "the numbers below say the same");
const stale = formatHealth({ ...quiet, host: null, hostStale: true }, now);
ok(/needs a look: the host's numbers are missing or old/.test(stale) && /kernel OOM kills \?/.test(stale), "no host file: said, and '?' for its numbers");
console.log("the build cache: in the numbers, and named when the disk passes 80%");
const cached = formatHealth({ ...quiet, host: { ...quiet.host, buildCacheGB: 8.2 } }, now);
ok(/disk 41% \(build cache 8\.2 GB\), memory 58%/.test(cached) && /all OK\./.test(cached), "a quiet day: the cache in the server's line only");
const full = formatHealth({ ...quiet, host: { ...quiet.host, diskUsedPct: 82, buildCacheGB: 107.3 } }, now);
ok(/needs a look: disk 82% full \(Docker's build cache 107\.3 GB\)/.test(full), "past 80%: the disk line names the cache");

console.log("admin:live on a PC: the server's own files are not read, and the report says so");
const pc = formatHealth({ ...quiet, apiStarts: null, host: null, hostStale: false, serverFiles: false }, now);
ok(pc.split("\n")[0].endsWith("all OK."), `no false "started N times" or "host's numbers missing": "${pc.split("\n")[0]}"`);
ok(/Server: not shown here: .*files on the server only/.test(pc) && !/API starts/.test(pc) && !/kernel OOM kills \?/.test(pc), "the server line says where they are");
ok(/past the \$300 line/.test(formatHealth({ ...quiet, spend: { monthUsd: 312, alertUsd: 300, capUsd: 500 } }, now)), "spend past the warning line is named");

console.log("when: 09:00 Tbilisi (05:00 UTC, no summer time), the next one after now");
ok(nextReportAt(new Date("2026-12-05T04:59:00Z"), 9).toISOString() === "2026-12-05T05:00:00.000Z", "before 09:00: today");
ok(nextReportAt(new Date("2026-12-05T05:00:00Z"), 9).toISOString() === "2026-12-06T05:00:00.000Z", "at or after 09:00: tomorrow");
ok(nextReportAt(new Date("2026-06-30T23:00:00Z"), 9).toISOString() === "2026-07-01T05:00:00.000Z", "across a month's end, in summer too");

console.log("the longest wait counts first attempts only (a retry's startedAt is its own start)");
const at = (iso) => new Date(iso);
const fixture = [
  { attempt: 1, createdAt: at("2026-12-05T01:00:00Z"), startedAt: at("2026-12-05T01:03:00Z") },
  { attempt: 1, createdAt: at("2026-12-05T02:00:00Z"), startedAt: null },
  // Killed twice: its first attempt started at 03:01, but startedAt is its third attempt's start, 25 min in.
  { attempt: 3, createdAt: at("2026-12-05T03:00:00Z"), startedAt: at("2026-12-05T03:25:00Z") },
];
ok(longestWaitMin(fixture) === 3, `a retried build's 25 min isn't a wait: longest ${longestWaitMin(fixture)} min`);
ok(longestWaitMin([fixture[2]]) === null, "only retried builds: no wait to show");

console.log("a start after 09:00 with today's report unsent sends it at once");
ok(tbilisiDay(new Date("2026-12-05T21:30:00Z")) === "2026-12-06", "the Tbilisi day turns at 20:00 UTC");
ok(dueOnBoot(new Date("2026-12-05T05:10:00Z"), "2026-12-04", 9) === true, "09:10, last sent yesterday: send now");
ok(dueOnBoot(new Date("2026-12-05T05:10:00Z"), null, 9) === true, "09:10, never sent: send now");
ok(dueOnBoot(new Date("2026-12-05T05:10:00Z"), "2026-12-05", 9) === false, "09:10, sent today: not again");
ok(dueOnBoot(new Date("2026-12-05T04:50:00Z"), "2026-12-04", 9) === false, "08:50: the timer sends it at 09:00");
ok(dueOnBoot(new Date("2026-12-05T21:00:00Z"), "2026-12-05", 9) === false, "01:00 the next day (Tbilisi): before that day's 09:00");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
