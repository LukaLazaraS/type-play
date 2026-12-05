// hq-heartbeat's daily report check (deploy/api/hq-heartbeat/heartbeat.mjs, 2026-12-05): past the check time with no
// "TypePlay daily report" through its api-alert path since 30 minutes before it, one Telegram line says it is missing;
// a report that came stops it. The real script on free ports, a mock Telegram, a state file of its own; nothing is sent.
// The check time is set to 00:00 Tbilisi so it has always passed (the live one is 09:20).
//   npm run test:heartbeat -w @typeplay/server
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { freePort } from "../../../scripts/test-run.mjs";

const script = resolve(import.meta.dirname, "../../../deploy/api/hq-heartbeat/heartbeat.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

// Telegram, mocked: every text sent.
const sent = [];
const tg = createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => {
    sent.push(JSON.parse(b).text);
    res.setHeader("content-type", "application/json");
    res.end('{"ok":true}');
  });
});
await new Promise((r) => tg.listen(0, "127.0.0.1", r));
const dir = mkdtempSync(join(tmpdir(), "hq-heartbeat-"));
const children = [];

async function start(name, checkS) {
  const port = await freePort();
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env, PORT: String(port), STATE_FILE: join(dir, `${name}.json`), CHECK_INTERVAL_S: String(checkS), REPORT_CHECK_AT: "00:00",
      HQ_HEARTBEAT_SECRET: "x".repeat(40), TELEGRAM_BOT_TOKEN: "test", TELEGRAM_CHAT_ID: "1", TELEGRAM_API: `http://127.0.0.1:${tg.address().port}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push(child);
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) break;
  }
  return (text) => fetch(`http://127.0.0.1:${port}/internal/api-alert`, { method: "POST", body: text }).then((r) => r.status);
}
const missing = () => sent.filter((t) => t.includes("TypePlay daily report missing: the API did not send it (down or restarting?)")).length;

try {
  console.log("no report came (only another alert): one 'missing' line, once a day");
  const alert1 = await start("none", 0.3);
  ok((await alert1("TypePlay: API spend this month is $312")) === 200, "another API alert is forwarded");
  await sleep(2_000);
  ok(missing() === 1, `one 'missing' line after several checks (${missing()})`);

  console.log("the report came before the check: no 'missing' line");
  const alert2 = await start("sent", 1.5);
  ok((await alert2("TypePlay daily report, last 24 h (2026-12-05 09:00 Tbilisi): all OK.")) === 200, "the report is forwarded");
  await sleep(4_000);
  ok(missing() === 1, `still only the first case's line (${missing()})`);
  ok(sent.some((t) => t.includes("TypePlay daily report, last 24 h")), "Telegram got the report itself");
} catch (e) {
  failures++;
  console.log(`  FAIL ${e.stack ?? e}`);
} finally {
  for (const c of children) c.kill();
  tg.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
