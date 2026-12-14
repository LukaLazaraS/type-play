// The real iOS export, end to end through the API on this PC (docs/ios-export-design.md section 18): one of our real
// games (the fake agent's FROM: word, so no AI is called) as a Medium admin user, the owner's real App Store Connect key,
// Codemagic token and certificate key, the bundle id registered at Apple, the Xcode project exported by Godot here,
// checked, put in R2, then compiled, signed and uploaded by the owner's own Codemagic account from the public builder
// repo. Its own API on a free port and a database of its own (test/test-db.mjs; never the live one), an iOS master key
// made for the run. Prints each status with its time, the Codemagic build id and minutes, TestFlight's state, and that
// the team's certificate count did not change. Never prints a secret.
//   npm run build -w @typeplay/server
//   node packages/agent/tools/cpu.mjs npm run test:ios:real -w @typeplay/server -- --secrets <env file> --cert-key <pem>
//        [--bundle app.typeplay.test.ios1] [--app-name "TypePlay iOS Test"] [--game fix-show-runner] [--keep]
// The env file holds CODEMAGIC_API_TOKEN, ASC_ISSUER_ID, ASC_KEY_ID and ASC_KEY_FILE (the .p8's path), as
// games/BlackHoleGalaxy-godot/store/.env does (read only). Without an app record in App Store Connect the build still
// compiles and signs (the .ipa is kept) and fails at the upload; the summary says so. The summary goes to
// data/ios-real/<time>/summary.json (git-ignored). The game is deleted at the end (--keep leaves it); the builder app
// stays in the Codemagic account (the next run reuses it; DELETE /me/ios/codemagic removes it).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { freePort } from "../../../scripts/test-run.mjs";
import { useTestDatabase } from "./test-db.mjs";

const here = resolve(import.meta.dirname, "..");
const root = resolve(here, "../..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SECRETS = arg("--secrets");
const CERT = arg("--cert-key");
const BUNDLE = arg("--bundle", "app.typeplay.test.ios1");
const APP_NAME = arg("--app-name", "TypePlay iOS Test");
const GAME = arg("--game", "fix-show-runner");
if (!SECRETS || !CERT) {
  console.error("usage: … -- --secrets <env file> --cert-key <pem> [--bundle …] [--app-name …] [--game …] [--keep]");
  process.exit(2);
}
const env = Object.fromEntries(
  readFileSync(SECRETS, "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const p8Path = isAbsolute(env.ASC_KEY_FILE ?? "") ? env.ASC_KEY_FILE : resolve(dirname(SECRETS), "..", env.ASC_KEY_FILE ?? "");
const secrets = { token: env.CODEMAGIC_API_TOKEN, issuerId: env.ASC_ISSUER_ID, keyId: env.ASC_KEY_ID, p8: readFileSync(p8Path, "utf8"), cert: readFileSync(CERT, "utf8") };
for (const [k, v] of Object.entries(secrets)) if (!v) throw new Error(`${k} missing in the secrets`);
console.log(`secrets read: token ${secrets.token.length} chars, issuer ${secrets.issuerId.length}, key id ${secrets.keyId.length}, .p8 ${secrets.p8.length}, cert key ${secrets.cert.length}`);

await useTestDatabase();
const PORT = await freePort();
const API = `http://127.0.0.1:${PORT}`;
const USER = `dev:ios-real-${Date.now().toString(36)}@test.local`;
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s`;
const log = (s) => console.log(`${at()}  ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seen = [];
async function api(method, path, body) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${USER}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await res.text();
      seen.push(text);
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status, body: json };
    } catch (e) {
      if (i >= 2) throw e;
      await sleep(500);
    }
  }
}

const child = spawn(process.execPath, ["dist/main.js"], {
  cwd: here,
  env: { ...process.env, PORT: String(PORT), DEV_AUTH: "1", AGENT_FAKE: "1", IOS_EXPORT: "1", IOS_KEY_MASTER: randomBytes(32).toString("hex"), ADMIN_EMAILS: USER.slice(4), BILLING_JOBS: "0", IOS_POLL_SECONDS: "15" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let output = "";
child.stdout.on("data", (d) => (output += d));
child.stderr.on("data", (d) => (output += d));
const summary = { startedAt: new Date().toISOString(), bundleId: BUNDLE, steps: [] };
const step = (name, ok, detail = "") => {
  summary.steps.push({ at: Math.round((Date.now() - t0) / 1000), name, ok, detail });
  log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
let projectId = null;
let exitCode = 1;
try {
  for (let i = 0; ; i++) {
    await sleep(500);
    if (child.exitCode !== null) throw new Error(`the API exited: ${output.slice(-600)}`);
    const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
    if (h?.ios?.enabled) break;
    if (i > 90) throw new Error(`the API did not start: ${output.slice(-600)}`);
  }
  step("API up (real iOS, fake agent)", true);
  await api("GET", "/me");
  const plan = spawn(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/admin.ts", "plan", USER.slice(4), "medium"], { cwd: here, stdio: "ignore", windowsHide: true });
  await new Promise((r) => plan.on("close", r));

  const key = await api("PUT", "/me/ios/asc-key", { issuerId: secrets.issuerId, keyId: secrets.keyId, p8: secrets.p8 });
  const certsBefore = key.body?.certificate?.teamCount;
  step("App Store Connect key checked by Apple", key.status === 200, key.status === 200 ? `team ${key.body.ascKey.teamId}, can provision ${key.body.ascKey.canProvision}, ${certsBefore} distribution certificate(s)` : JSON.stringify(key.body));
  if (key.status !== 200) throw new Error("key refused");
  const cm = await api("PUT", "/me/ios/codemagic", { token: secrets.token });
  step("Codemagic token checked; the builder app in the account", cm.status === 200 && cm.body.codemagic?.appReady, cm.status === 200 ? `ends in ${cm.body.codemagic.endsIn}` : JSON.stringify(cm.body));
  if (cm.status !== 200) throw new Error("token refused");
  const cert = await api("PUT", "/me/ios/certificate", { privateKeyPem: secrets.cert });
  step("own certificate key matched one of the team's", cert.status === 200 && cert.body.certificate?.source === "own", cert.status === 200 ? `expires ${cert.body.certificate.expiresAt}` : JSON.stringify(cert.body));

  const created = await api("POST", "/projects", { prompt: `FROM:${GAME} a real game for the iOS proof`, model: "fast" });
  projectId = created.body?.id;
  for (let i = 0; i < 120; i++) {
    const p = await api("GET", `/projects/${projectId}`);
    if (p.body?.currentVersion) break;
    await sleep(1000);
  }
  step(`game ${GAME} laid in (fake agent)`, !!projectId, projectId ?? JSON.stringify(created.body));
  const setup = await api("POST", `/projects/${projectId}/ios`, { bundleId: BUNDLE, appName: APP_NAME });
  step("iOS set up", setup.status === 201, setup.status === 201 ? `${setup.body.app.bundleId} "${setup.body.app.appName}" ${setup.body.app.version}` : JSON.stringify(setup.body));
  const reg = await api("POST", `/projects/${projectId}/ios/register`);
  step("bundle id registered at Apple", reg.status === 200 && reg.body.app.bundleRegistered, reg.status === 200 ? `app record: ${reg.body.app.appRecord ? reg.body.app.appRecord.id : "none yet"}` : JSON.stringify(reg.body));
  summary.appRecord = reg.body?.app?.appRecord ?? null;
  if (!summary.appRecord) {
    // No app record yet (only the website makes one): build anyway, so compile and signing are proven; the upload fails.
    const pg = (await import("pg")).default;
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    await db.query(`update "IosApp" set "ascAppId" = 'none-yet', "ascAppName" = '(no app record yet)' where "projectId" = $1`, [projectId]);
    await db.end();
    log("no app record in App Store Connect: the build runs to the signed .ipa; the upload is expected to fail");
  }

  const start = await api("POST", `/projects/${projectId}/ios/builds`, {});
  step("build queued", start.status === 202, start.status === 202 ? `${start.body.id}, build number ${start.body.buildNumber}` : JSON.stringify(start.body));
  if (start.status !== 202) throw new Error("build refused");
  const id = start.body.id;
  let last = "";
  let b;
  const times = {};
  for (;;) {
    b = (await api("GET", `/projects/${projectId}/ios`)).body.builds.find((x) => x.id === id);
    const now = `${b.status}${b.step ? ` (${b.step})` : ""}`;
    if (now !== last) {
      times[b.status] ??= Math.round((Date.now() - t0) / 1000);
      log(`status ${now}`);
      last = now;
    }
    if (!["queued", "exporting", "uploading", "building", "signing", "publishing"].includes(b.status)) break;
    if (Date.now() - t0 > 100 * 60_000) throw new Error("over 100 minutes");
    await sleep(5000);
  }
  summary.build = { id, status: b.status, failCode: b.failCode ?? null, failMessage: b.failMessage ?? null, minutes: b.minutes, hasIpa: b.hasIpa, testflight: b.testflight, checks: b.checks, codemagicUrl: b.codemagicUrl, times };
  step("Xcode project check", b.checks.length >= 9 && b.checks.every((c) => c.ok), b.checks.map((c) => `${c.ok ? "" : "FAIL "}${c.id}`).join(", "));
  step(`build ended ${b.status}${b.failCode ? ` (${b.failCode})` : ""}`, b.status === "done", `${b.minutes ?? "?"} Codemagic minutes; ${b.codemagicUrl ?? ""}`);
  if (b.failCode) log(`fail message: ${b.failMessage}\nlog tail:\n${(b.logTail ?? "").slice(-2500)}`);
  step("signed .ipa kept by Codemagic", b.hasIpa === true);
  if (b.hasIpa) {
    const link = await api("POST", `/projects/${projectId}/ios/builds/${id}/ipa-link`);
    const head = link.status === 200 ? await fetch(link.body.url, { method: "HEAD" }).catch(() => null) : null;
    const bytes = Number(head?.headers.get("content-length") ?? 0);
    summary.ipaBytes = bytes;
    step(".ipa link opens", link.status === 200 && head?.ok, `${(bytes / 1e6).toFixed(1)} MB`);
  }
  if (b.status === "done") {
    for (let i = 0; i < 60; i++) {
      b = (await api("GET", `/projects/${projectId}/ios`)).body.builds.find((x) => x.id === id);
      if (b.testflight !== "processing") break;
      await sleep(30_000);
    }
    summary.build.testflight = b.testflight;
    step(`TestFlight: ${b.testflight}`, b.testflight === "ready");
  }
  const after = await api("POST", "/me/ios/asc-key/check");
  const certsAfter = after.body?.certificate?.teamCount;
  step("the team's distribution certificates unchanged", certsAfter === certsBefore, `${certsBefore} before, ${certsAfter} after`);
  const logText = await fetch(`${API}/projects/${projectId}/ios/builds/${id}/log`, { headers: { Authorization: `Bearer ${USER}` } }).then((r) => r.text());
  seen.push(logText);
  const p8Chunk = secrets.p8.split(/\r?\n/).find((l) => l.length > 40) ?? "";
  const certChunk = secrets.cert.split(/\r?\n/).find((l) => l.length > 40) ?? "";
  const leaks = [secrets.token, secrets.issuerId, p8Chunk, certChunk].filter((s) => seen.some((t) => t.includes(s)) || output.includes(s));
  step("no secret in any answer, the log or the API's output", leaks.length === 0, `${seen.length} answers checked`);
  exitCode = summary.steps.every((s) => s.ok) ? 0 : 1;
} catch (e) {
  step("stopped", false, e.message);
} finally {
  if (projectId && !process.argv.includes("--keep")) await api("DELETE", `/projects/${projectId}`).catch(() => null);
  child.kill();
  summary.seconds = Math.round((Date.now() - t0) / 1000);
  const dir = join(root, "data", "ios-real", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "summary.json"), JSON.stringify(summary, null, 2));
  log(`summary: ${join(dir, "summary.json")}`);
}
process.exit(exitCode);
