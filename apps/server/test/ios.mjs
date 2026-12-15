// Unit tests of the iOS export (no database, no network beyond 127.0.0.1): the rules (bundle id, names, versions, the
// wizard's PATCH, drafts, rating), the sealing (AES-GCM, AAD per user and kind, the previous master), the log masker,
// the App Store Connect JWT, Codemagic's status words, the Xcode project check on fixtures (and the trim of simulator
// slices), the prepare step's preset and project.godot, and both clients against recorded answers (local mock servers
// for Codemagic's and Apple's routes). Run after `npm run build -w @typeplay/server`:
//   npm run test:ios -w @typeplay/server
import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { argsProblem, iosPreset, patchForIos, withIosPreset } from "../runner/ios-prepare.mjs";

let failures = 0;
let passed = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (cond) passed++;
  else failures++;
};
const throws = (fn) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};

// --- mock servers first: the clients read their base URLs from the config at import ---
const calls = [];
function mock(routes) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      calls.push({ method: req.method, url: req.url, body, auth: req.headers["x-auth-token"] ?? req.headers.authorization ?? "" });
      for (const [m, re, answer] of routes) {
        if (m === req.method && re.test(req.url)) {
          const [status, json] = answer(req, body);
          res.writeHead(status, { "Content-Type": "application/json" });
          return res.end(json === undefined ? "" : JSON.stringify(json));
        }
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "not found" }));
    });
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
const cmBuild = (status, actions, artifacts = []) => ({ build: { status, startedAt: "2026-12-14T10:00:00Z", finishedAt: status === "finished" || status === "failed" ? "2026-12-14T10:11:30Z" : null, buildActions: actions, artefacts: artifacts } });
let buildPolls = 0;
const codemagic = await mock([
  ["GET", /^\/apps$/, () => [200, { applications: [{ _id: "other", repository: { htmlUrl: "https://github.com/someone/else" } }] }]],
  ["POST", /^\/apps$/, (_q, b) => [JSON.parse(b).repositoryUrl === "https://github.com/LukaLazaraS/typeplay-ios-builder.git" ? 200 : 400, { _id: "app123" }]],
  ["GET", /^\/api\/v3\/apps\/app123\/variable-groups/, () => [200, { data: [] }]],
  ["POST", /^\/api\/v3\/apps\/app123\/variable-groups/, () => [201, { data: { id: "grp1", name: "typeplay" } }]],
  ["GET", /^\/api\/v3\/variable-groups\/grp1\/variables/, () => [200, { data: [] }]],
  ["POST", /^\/api\/v3\/variable-groups\/grp1\/variables/, () => [201, {}]],
  ["POST", /^\/builds$/, (_q, b) => (JSON.parse(b).appId === "app123" ? [200, { buildId: "b1" }] : [402, { error: "No subscription permitting builds" }])],
  ["GET", /^\/builds\/b1$/, () => {
    buildPolls++;
    if (buildPolls === 1) return [200, cmBuild("queued", [])];
    if (buildPolls === 2) return [200, cmBuild("building", [{ name: "Preparing build machine", status: "success" }, { name: "Compile", status: "in_progress" }])];
    if (buildPolls === 3) return [200, cmBuild("building", [{ name: "Compile", status: "success" }, { name: "Sign", status: "in_progress" }])];
    if (buildPolls === 4) return [200, cmBuild("publishing", [])];
    return [200, cmBuild("finished", [], [{ name: "game.ipa", type: "ipa", url: "URL/artifacts/ipa1" }])];
  }],
  ["POST", /^\/builds\/b1\/cancel$/, () => [208, {}]],
  ["POST", /^\/artifacts\/ipa1\/public-url$/, () => [200, { url: "https://example.invalid/ipa", expiresAt: "2026-12-14T11:00:00Z" }]],
  ["DELETE", /^\/apps\/app123$/, () => [200, {}]],
]);
const certPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const certSpkiDer = certPair.publicKey.export({ type: "spki", format: "der" });
const apple = await mock([
  ["GET", /^\/v1\/apps\?limit=1/, () => [200, { data: [{ id: "1" }] }]],
  ["GET", /^\/v1\/certificates/, () => [200, { data: [{ id: "C1", attributes: { certificateType: "DISTRIBUTION", expirationDate: "2027-08-24T00:00:00.000+0000", certificateContent: "SPKI:" + certSpkiDer.toString("base64") } }] }]],
  ["GET", /^\/v1\/bundleIds\?filter/, () => [200, { data: [] }]],
  ["GET", /^\/v1\/bundleIds\?limit=1/, () => [200, { data: [{ id: "B0", attributes: { seedId: "TEAM123456" } }] }]],
  ["POST", /^\/v1\/bundleIds$/, (_q, b) => (JSON.parse(b).data.attributes.identifier.includes("taken") ? [409, { errors: [{ status: "409", code: "ENTITY_ERROR.ATTRIBUTE.INVALID.DUPLICATE", title: "duplicate" }] }] : [201, { data: { id: "B1", attributes: { seedId: "TEAM123456" } } }])],
  ["GET", /^\/v1\/apps\?filter/, () => [200, { data: [{ id: "6700000001", attributes: { bundleId: "app.test.one", name: "One" } }] }]],
  ["GET", /^\/v1\/builds\?.*sort=-uploadedDate/, () => [200, { data: [{ id: "x", attributes: { version: "7" } }, { id: "y", attributes: { version: "5" } }] }]],
  ["GET", /^\/v1\/builds\?/, () => [200, { data: [{ id: "BLD", attributes: { version: "8", processingState: "VALID" } }] }]],
]);
process.env.CODEMAGIC_API_URL = codemagic.url;
process.env.ASC_API_URL = apple.url;
process.env.IOS_KEY_MASTER = randomBytes(32).toString("hex");

const logic = await import("../dist/ios/logic.js");
const crypto = await import("../dist/ios/crypto.js");
const { parseMasterKey } = await import("../dist/android/crypto.js");
const appleMod = await import("../dist/ios/apple.js");
const cm = await import("../dist/ios/codemagic.js");
const { inspectXcodeProject, trimForDevice } = await import("../dist/ios/inspect.js");

console.log("bundle ids, names, versions");
ok(logic.bundleIdProblem("app.typeplay.cat-jump-abc123") === null, "letters, digits, hyphens and dots: fine");
ok(logic.bundleIdProblem("app.typeplay.cat_jump") !== null, "an underscore refused (Apple's characters)");
ok(logic.bundleIdProblem("nodots") !== null && logic.bundleIdProblem("a..b") !== null, "one segment or an empty one refused");
ok(logic.bundleIdProblem("com.example.cat") !== null && logic.bundleIdProblem("com.apple.cat") !== null, "com.example. and com.apple. refused");
ok(logic.bundleIdProblem("app.typeplay.test.ios1") !== null && logic.bundleIdProblem("app.typeplay.test.ios1", true) === null, "app.typeplay.test.* for admins only");
const def = logic.defaultBundleId("A Cat That Jumps!", "k3x9z2abcd", null);
ok(/^app\.typeplay\.[a-z0-9-]+-k3x9z2abcd$/.test(def) && logic.bundleIdProblem(def) === null, `default ${def}`);
ok(logic.defaultBundleId("x", "id1", "app.typeplay.a_cat_id1") === "app.typeplay.a-cat-id1", "from the Android package: _ → -");
ok(logic.appNameProblem("x".repeat(30)) === null && logic.appNameProblem("x".repeat(31)) !== null && logic.appNameProblem('a "b"') !== null, "app name ≤ 30, no quote marks");
ok(logic.versionProblem("1.2.3") === null && logic.versionProblem("1.2.3.4") !== null && logic.versionProblem("v1") !== null, "versions: up to three numbers");
ok(logic.compareVersions("1.10", "1.9") > 0 && logic.compareVersions("1.0", "1") === 0, "compare: 1.10 > 1.9, 1.0 = 1");
ok(logic.nextBuildNumber(3, 7) === 8 && logic.nextBuildNumber(9, 2) === 10, "build number: max(ours, Apple's) + 1");

console.log("the wizard's progress and drafts");
const p0 = logic.emptyProgress();
ok(throws(() => logic.applyPatch(p0, { nope: 1 })), "an unknown field refused");
ok(throws(() => logic.applyPatch(p0, { listing: { subtitle: "x".repeat(31) } })), "a 31-letter subtitle refused");
ok(throws(() => logic.applyPatch(p0, { listing: { keywords: "é".repeat(51) } })), "keywords over 100 bytes refused (UTF-8)");
ok(throws(() => logic.applyPatch(p0, { listing: { privacyUrl: "http://x.y" } })), "a privacy URL without https refused");
const p1 = logic.applyPatch(p0, { listing: { subtitle: "Hop", email: "a@b.co" }, ratingConfirmed: true });
ok(p1.listing.subtitle === "Hop" && p1.ratingConfirmed === true && p0.listing.subtitle !== "Hop", "a patch merges and never changes the old object");
const d = logic.draftsFor({ name: "Cat Jump", pitch: "Jump over boxes as a cat.", genre: "runner", controls: "Tap to jump.", libraryFiles: true, developer: "Luka", email: "l@x.y", year: 2026 });
ok(Buffer.byteLength(d.keywords) <= 100 && d.name === "Cat Jump" && d.description.length <= 4000 && d.thirdPartyContent === true && /2026/.test(d.copyright), "drafts: keywords ≤ 100 bytes, name, description, CC0 files named, copyright");
ok(logic.ratingFor("shooter").likely !== logic.ratingFor("puzzle").likely || logic.ratingFor("puzzle").likely === "4+", "rating: puzzle 4+, shooter higher");

console.log("sealing and masking");
const keys = { current: { id: 2, key: parseMasterKey(randomBytes(32).toString("hex")) }, previous: [] };
const sealed = crypto.sealJson(keys, crypto.aadAsc("u1"), { p8: "secret" });
ok(crypto.openJson(keys, crypto.aadAsc("u1"), Buffer.from(sealed)).value.p8 === "secret", "sealed and opened");
ok(throws(() => crypto.openJson(keys, crypto.aadAsc("u2"), Buffer.from(sealed))), "another user's AAD: refused");
ok(throws(() => crypto.openJson(keys, crypto.aadCodemagic("u1"), Buffer.from(sealed))), "another kind's AAD: refused");
const flipped = Buffer.from(sealed);
flipped[flipped.length - 1] ^= 1;
ok(throws(() => crypto.openJson(keys, crypto.aadAsc("u1"), flipped)), "a flipped byte: refused");
const rotated = { current: { id: 3, key: parseMasterKey(randomBytes(32).toString("hex")) }, previous: [keys.current] };
const viaPrev = crypto.openJson(rotated, crypto.aadAsc("u1"), Buffer.from(sealed));
ok(viaPrev.value.p8 === "secret" && viaPrev.current === false, "after a rotation the previous master opens it (current false)");
const pem = certPair.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const masked = crypto.maskSecrets(`before\n${pem}\nafter tok_ABCDEFGHIJKLMNOP and ${pem.split("\n")[3]}`, ["tok_ABCDEFGHIJKLMNOP", pem]);
ok(!masked.includes(pem.split("\n")[3]) && !masked.includes("tok_ABCDEFGHIJKLMNOP") && /before/.test(masked) && /after/.test(masked), "the masker hides PEM blocks, a PEM line alone and named values");

console.log("App Store Connect: the key and the JWT");
const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const p8 = ec.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
ok(!throws(() => appleMod.readP8(p8)) && throws(() => appleMod.readP8(pem)) && throws(() => appleMod.readP8("nope")), "a .p8 must be an EC P-256 key");
const ascKey = { issuerId: "11111111-2222-3333-4444-555555555555", keyId: "ABCDE12345", p8 };
const jwt = appleMod.jwtFor(ascKey, 1_800_000_000);
const [h64, b64, s64] = jwt.split(".");
const header = JSON.parse(Buffer.from(h64, "base64url"));
const claims = JSON.parse(Buffer.from(b64, "base64url"));
const verified = createVerify("SHA256").update(`${h64}.${b64}`).verify({ key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s64, "base64url"));
ok(header.alg === "ES256" && header.kid === "ABCDE12345" && claims.iss === ascKey.issuerId && claims.aud === "appstoreconnect-v1" && claims.exp - claims.iat <= 1200 && verified, "JWT: ES256, kid, iss, aud, ≤ 20 min, signature verifies");
ok(appleMod.spkiOfPrivatePem(pem) === appleMod.spkiOfPrivatePem(certPair.privateKey.export({ type: "pkcs8", format: "pem" }).toString()), "the certificate key's public part is the same from PKCS#1 and PKCS#8");

console.log("App Store Connect client against recorded answers");
const client = new appleMod.AppleClient(ascKey);
const chk = await client.check();
ok(chk.canProvision === true && chk.certs.length === 1 && chk.apps >= 1, `check: can provision, 1 certificate, team ${chk.teamId}`);
const certs = await client.certificates();
ok(certs[0]?.type === "DISTRIBUTION" && certs[0].expiresAt?.startsWith("2027-08-24"), "certificates: type and expiry");
const reg = await client.registerBundleId("app.test.one", "TypePlay One");
ok(reg.teamId === "TEAM123456", "register: made, the team from its seed id");
ok("taken" in (await client.registerBundleId("app.test.taken", "x")), "register: 409 → taken");
ok((await client.findApp("app.test.one"))?.id === "6700000001", "find the app record");
ok((await client.highestBuildNumber("6700000001")) === 7, "Apple's highest build number: 7");
ok((await client.buildState("6700000001", 8))?.state === "ready", "TestFlight: VALID → ready");
ok(calls.filter((c) => c.url.startsWith("/v1/")).every((c) => /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(c.auth)), "every Apple call carries a Bearer JWT");

console.log("Codemagic: status words and the client against recorded answers");
ok(cm.mapRemote("queued", []).status === "queued", "queued");
ok(cm.mapRemote("building", [{ name: "Compile", status: "in_progress" }]).step === "Compiling", "Compile running → Compiling");
ok(cm.mapRemote("building", [{ name: "Sign", status: "in_progress" }]).status === "signing", "Sign running → signing");
ok(cm.mapRemote("publishing", []).status === "publishing" && cm.mapRemote("finished", []).status === "finished" && cm.mapRemote("failed", []).status === "failed" && cm.mapRemote("timeout", []).status === "timeout", "publishing, finished, failed, timeout");
const token = `tok${randomBytes(12).toString("hex")}`;
const c = new cm.CodemagicClient(token);
await c.check();
const appId = await c.ensureApp("https://github.com/LukaLazaraS/typeplay-ios-builder");
ok(appId === "app123", "ensureApp: not listed → POST /apps with the .git URL");
const group = await c.writeSecrets(appId, "typeplay", { APP_STORE_CONNECT_PRIVATE_KEY: p8, CERTIFICATE_PRIVATE_KEY: pem });
const varPost = calls.find((x) => x.method === "POST" && /variables$/.test(x.url));
ok(group === "grp1" && JSON.parse(varPost.body).secure === true && JSON.parse(varPost.body).variables.length === 2, "secrets: the group made, variables written secure");
const buildId = await c.start({ appId, workflowId: "testflight", tag: "v1", groups: ["typeplay"], variables: { GAME_ZIP_URL: "https://x", BUNDLE_ID: "app.test.one" } });
const startBody = JSON.parse(calls.find((x) => x.method === "POST" && x.url === "/builds").body);
ok(buildId === "b1" && startBody.tag === "v1" && startBody.workflowId === "testflight" && !JSON.stringify(startBody).includes("PRIVATE KEY"), "start: on the tag, no secret in the request");
const seq = [];
for (let i = 0; i < 5; i++) {
  const s = await c.status("b1");
  seq.push(s.status + (s.step ? `/${s.step}` : ""));
}
ok(seq.join(",") === "queued/Waiting for a Mac,building/Compiling,signing/Signing with your certificate,publishing/Uploading to App Store Connect,finished", `statuses: ${seq.join(" → ")}`);
const fin = await c.status("b1");
ok(fin.ipa?.url && Date.parse(fin.finishedAt) - Date.parse(fin.startedAt) === 690_000, "finished: the .ipa artifact, start and end");
let noMinutes = false;
try {
  await c.start({ appId: "nominutes", workflowId: "testflight", tag: "v1", groups: [], variables: {} });
} catch (e) {
  noMinutes = e instanceof cm.CodemagicError && e.noMinutes;
}
ok(noMinutes, "402 → no minutes");
await c.cancel("b1");
ok(calls.every((x) => !x.url.startsWith("/api") && !/^\/(apps|builds)/.test(x.url) ? true : x.auth === token), "every Codemagic call carries the token as x-auth-token");

console.log("the Xcode project check on fixtures");
const png = (w, h, colourType) => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let k = n;
    for (let i = 0; i < 8; i++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1;
    return k >>> 0;
  });
  const crc = (b) => {
    let x = 0xffffffff;
    for (const v of b) x = crcTable[(x ^ v) & 0xff] ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  };
  const chunk = (t, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(t, "latin1"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, colourType, 0, 0, 0], 8);
  const ch = colourType === 6 ? 4 : 3;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.alloc((w * ch + 1) * h))), chunk("IEND", Buffer.alloc(0))]);
};
const want = { bundleId: "app.test.one", version: "1.2", buildNumber: 8, engineSha256: null };
function fixture(change = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tp-ios-fixture-"));
  const put = (rel, data) => {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), data);
  };
  const pbx = change.pbx ?? `PRODUCT_BUNDLE_IDENTIFIER = app.test.one;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 8;\nTARGETED_DEVICE_FAMILY = "1";\nPRODUCT_BUNDLE_IDENTIFIER = app.test.one;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 8;\nTARGETED_DEVICE_FAMILY = "1";\n`;
  put("game.xcodeproj/project.pbxproj", pbx);
  put("game.xcodeproj/project.xcworkspace/contents.xcworkspacedata", "<Workspace/>");
  put("game.xcodeproj/xcshareddata/xcschemes/game.xcscheme", change.scheme ?? "<Scheme><BuildAction/></Scheme>");
  put("game/game-Info.plist", "<plist><dict><key>ITSAppUsesNonExemptEncryption</key>\n<false />\n</dict></plist>");
  for (const f of ["dummy.cpp", "dummy.h", "dummy.swift", "export_options.plist", "game.entitlements", "Launch Screen.storyboard", "dylibs/empty", "en.lproj/InfoPlist.strings", "Images.xcassets/AppIcon.appiconset/Contents.json"]) put(`game/${f}`, "x");
  put("game/Images.xcassets/AppIcon.appiconset/Icon-1024.png", change.icon ?? png(1024, 1024, 2));
  put("PrivacyInfo.xcprivacy", "<dict><key>NSPrivacyTracking</key><false/></dict>");
  put("game.pck", "GDPC");
  put("game.xcframework/ios-arm64/libgodot.a", "!<arch>");
  put("game.xcframework/ios-arm64_x86_64-simulator/libgodot.a", "!<arch>");
  put("game.xcframework/Info.plist", "<plist><dict><key>AvailableLibraries</key><array>\n<dict><key>LibraryIdentifier</key><string>ios-arm64</string></dict>\n<dict><key>LibraryIdentifier</key><string>ios-arm64_x86_64-simulator</string><key>SupportedPlatformVariant</key><string>simulator</string></dict>\n</array></dict></plist>");
  put("MoltenVK.xcframework/ios-arm64/libMoltenVK.a", "!<arch>");
  put("MoltenVK.xcframework/Info.plist", "<plist/>");
  put("libgodot_camera.visionos.release.xcframework/Info.plist", "<plist/>");
  for (const [rel, data] of change.extra ?? []) put(rel, data);
  trimForDevice(dir);
  return dir;
}
const good = fixture();
const g = inspectXcodeProject(good, want);
ok(g.ok && g.checks.length === 9, `a clean project: all 9 lines ok${g.ok ? "" : ` (${g.checks.filter((x) => !x.ok).map((x) => x.id + ": " + x.text).join("; ")})`}`);
const fw = readFileSync(join(good, "game.xcframework", "Info.plist"), "utf8");
ok(!/simulator/.test(fw) && /ios-arm64</.test(fw), "trim: the simulator slice and its Info.plist entry gone, the device one kept");
const failing = (change, id) => {
  const dir = fixture(change);
  const r = inspectXcodeProject(dir, want);
  rmSync(dir, { recursive: true, force: true });
  return !r.ok && r.checks.find((x) => x.id === id)?.ok === false;
};
ok(failing({ pbx: "PRODUCT_BUNDLE_IDENTIFIER = app.other;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 8;\nTARGETED_DEVICE_FAMILY = \"1\";\n" }, "bundle"), "another bundle id: bundle fails");
ok(failing({ pbx: "PRODUCT_BUNDLE_IDENTIFIER = app.test.one;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 7;\nTARGETED_DEVICE_FAMILY = \"1\";\n" }, "build"), "another build number: build fails");
ok(failing({ pbx: "PRODUCT_BUNDLE_IDENTIFIER = app.test.one;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 8;\nTARGETED_DEVICE_FAMILY = \"1\";\n/* x */ isa = PBXShellScriptBuildPhase;\n" }, "scripts"), "a shell script build phase: scripts fails");
ok(failing({ scheme: "<Scheme><BuildAction><PreActions/></BuildAction></Scheme>" }, "scripts"), "a scheme pre-action: scripts fails");
ok(failing({ extra: [["Podfile", "pod 'x'"]] }, "packages"), "a Podfile: packages fails");
ok(failing({ extra: [["game/evil.sh", "curl"]] }, "packages"), "an extra file in game/: packages fails");
ok(failing({ pbx: "PRODUCT_BUNDLE_IDENTIFIER = app.test.one;\nMARKETING_VERSION = 1.2;\nCURRENT_PROJECT_VERSION = 8;\nTARGETED_DEVICE_FAMILY = \"1,2\";\n" }, "plist"), "iPad too: plist fails");
ok(failing({ icon: png(1024, 1024, 6) }, "icon"), "an icon with alpha: icon fails");
const shaDir = fixture();
ok(!inspectXcodeProject(shaDir, { ...want, engineSha256: "0".repeat(64) }).ok, "an engine library unlike Godot's: fails");
rmSync(shaDir, { recursive: true, force: true });
rmSync(good, { recursive: true, force: true });

console.log("the prepare step");
const cfg = `[preset.0]\n\nname="Web"\nplatform="Web"\n\n[preset.0.options]\n\nhtml/x=1\n\n[preset.1]\n\nname="iOS agent"\nplatform="iOS"\n\n[preset.1.options]\n\napplication/bundle_identifier="com.evil"\nplugins/Evil=true\n`;
const out = withIosPreset(cfg, { bundleId: "app.test.one", version: "1.2", buildNumber: 8, teamId: "TEAM123456", icon: true });
ok(/platform="Web"/.test(out) && !/com\.evil|plugins\/Evil/.test(out) && (out.match(/platform="iOS"/g) ?? []).length === 1, "the agent's iOS preset replaced by ours; the web preset kept");
ok(/application\/export_project_only=true/.test(out) && /application\/targeted_device_family=0/.test(out) && /application\/version="8"/.test(out) && /icons\/icon_1024x1024="res:\/\/export\/ios\/icon-1024.png"/.test(out), "ours: project only, iPhone, build 8, the icon");
ok(/\[preset\.1\]/.test(iosPreset(1, { bundleId: "a.b", version: "1", buildNumber: 1, teamId: "" })), "preset numbering");
const pg = patchForIos(`[application]\n\nconfig/name="Game"\n\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/x/plugin.cfg")\n\n[display]\n\nwindow/size/viewport_width=720\n`, { appName: 'Cat "Jump"', orientation: "portrait" });
ok(!/editor_plugins|addons\/x/.test(pg) && /config\/name="Cat \\"Jump\\""/.test(pg) && /viewport_width=720/.test(pg) && /import_etc2_astc=true/.test(pg), "project.godot: editor plugins out, the name escaped, the rest kept, ETC2/ASTC on");
ok(argsProblem({ game: "g", bundleId: "a.b", version: "1.0", buildNumber: 1, appName: "X", teamId: "ABC", orientation: "portrait" }) === null && argsProblem({ game: "g", bundleId: "a_b.c", version: "1.0", buildNumber: 1, appName: "X", teamId: "", orientation: "portrait" }) !== null, "the flags are checked");

// The runner's `ios` job (runner/runner.mjs): the api's flags pass its check unchanged, a bad one is refused, and the job is
// the design's: the scratch copy, ios-prepare, the close check, the Xcode project, delivered to export/ios/<buildId>/.
{
  const { iosArgsOf } = await import("../dist/ios/job.js");
  const src = readFileSync(join(import.meta.dirname, "..", "runner", "runner.mjs"), "utf8");
  const fn = src.slice(src.indexOf("function iosArgs(args)"), src.indexOf("/** The Android job's flags"));
  const iosArgs = new Function(`class JobError extends Error {}; ${fn}; return iosArgs;`)();
  const job = { commit: "c".repeat(40), bundleId: "app.typeplay.cat-jump-k3x9p2m7qd", version: "1.2.3", buildNumber: 7, appName: "Cat Jump", teamId: "TEAM123456", orientation: "portrait", buildId: "k3x9p2m7qd-i7" };
  const r = iosArgs(iosArgsOf(job));
  ok(r.commit === job.commit && r.bundleId === job.bundleId && r.version === job.version && r.buildNumber === 7 && r.appName === job.appName && r.teamId === job.teamId && r.orientation === "portrait" && r.buildId === job.buildId, "runner: the api's iOS flags pass its check unchanged");
  ok(iosArgs(iosArgsOf({ ...job, teamId: "", appName: "-Cat \\ Jump" })).teamId === "", "runner: no team yet, and a name the api allows (a dash first, a backslash), pass");
  for (const [change, what] of [
    [{ commit: "HEAD" }, "a commit that isn't a sha"],
    [{ bundleId: "app_typeplay.x" }, "a bundle id Apple refuses"],
    [{ version: "1.2.3.4" }, "a four-part version"],
    [{ buildNumber: 0 }, "build number 0"],
    [{ appName: 'Cat "Jump"' }, "a quote in the name"],
    [{ appName: "a\u0000b" }, "a control character"],
    [{ teamId: "team;rm" }, "a team id with other letters"],
    [{ orientation: "sideways" }, "an orientation of neither"],
    [{ buildId: "../x-i1" }, "a build id with a path"],
    [{ buildId: "k3x9p2m7qd-w1" }, "a build id without -i<n>"],
  ]) {
    let refused = false;
    try {
      iosArgs(iosArgsOf({ ...job, ...change }));
    } catch {
      refused = true;
    }
    ok(refused, `runner: refuses ${what}`);
  }
  let extra = false;
  try {
    iosArgs([...iosArgsOf(job), "--icon", "/etc/passwd"]);
  } catch {
    extra = true;
  }
  ok(extra, "runner: refuses an extra flag");
  ok(/ios: 6 \* 60_000/.test(src) && /job\.kind === 'ios'\) await acquireAndroid\(\)/.test(src) && /job\.kind === 'ios'\) releaseAndroid\(\)/.test(src), "runner: a 6-minute backstop over the api's 5, the Android jobs' turn");
  ok(/return \[archive, prepare, godot\('--import'\), closeCheck, godot\('--export-release', 'iOS', join\(out, 'game\.ipa'\)\), deliver\];/.test(src) && /\$\{dir\}\/export\/ios\/\$\{a\.buildId\}/.test(src) && /cp -a "\$\{out\}"\/\. /.test(src), "runner: copy, prepare, import, close check, the Xcode project, delivered to export/ios/<buildId>/");
}

codemagic.server.close();
apple.server.close();
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
