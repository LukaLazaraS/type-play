// IOS_FAKE=1 (dev, the e2e and the site's walk-through; refused in production): Apple and Codemagic answered from here,
// no Godot export, no R2. A build walks queued → exporting → uploading → building → signing → publishing → done →
// TestFlight ready, IOS_FAKE_STEP_SECONDS (default 2) per status. Every error code has a trigger:
//
//   App Store Connect key (PUT /me/ios/asc-key; the .p8 must still be a real EC P-256 key):
//     Key ID ending in FAIL     → 400 bad_request "Apple refused the key …" (wrong ids or revoked)
//     Key ID AGREEMENT1         → 409 ios_agreement (the Account Holder must accept an agreement)
//     Key ID DEVELOPER1         → 400 bad_request: the key's role can't make certificates (canProvision false)
//     Key ID CERTLIMIT1         → saved; the team has 3 certificates, none ours: a build answers 409 ios_cert_limit
//                                 until PUT /me/ios/certificate
//     Key ID NOMATCH001         → PUT /me/ios/certificate answers 400 (no certificate of the team has that key)
//   Codemagic token (PUT /me/ios/codemagic):
//     a token starting with "fail"       → 400 bad_request "Codemagic refused the token"
//     a token starting with "nominutes"  → saved; every build fails with failCode "minutes" (Codemagic's 402)
//   Bundle id (POST …/ios/register and …/ios/app-record):
//     containing ".taken"     → 409 name_taken (another Apple team has it)
//     containing ".norecord"  → 409 ios_app_record forever (the app was never made in App Store Connect)
//     containing ".apple7"    → Apple's highest build number is 7, so the next build is 8
//     containing ".invalid"   → the build ends done, then TestFlight says invalid
//   App name (≤ 30, on POST/PATCH …/ios): "#fail-<code>" makes the next build fail with that failCode at its stage:
//     toolchain, game, check (exporting), upload (uploading), credentials, codemagic, timeout, agreement (building),
//     signing, cert_limit (signing), publish, app_record (publishing).
//   interrupted: a build in exporting or uploading when the API stops is failed with it at the next start.
//   A build start answers 409 ios_cert_limit (Key ID CERTLIMIT1), 409 ios_app_record (".norecord"), 409 ios_setup (a
//   step not done); a token "nominutes…" fails the build with failCode minutes.
import { createHash } from "node:crypto";
import { config } from "../env.js";
import { AppleError, type AscApi, type AscKey, type BuildState, type KeyCheck, type TeamCert } from "./apple.js";
import { CodemagicError, type BuilderApi, type RemoteBuild, type RemoteStep, type StartRequest } from "./codemagic.js";

const h = (s: string) => createHash("sha256").update(s).digest("hex");
export const FAKE_TEAM = "FAKETEAM01";

export class FakeApple implements AscApi {
  private static polls = new Map<string, number>();
  constructor(private readonly key: AscKey) {}

  private gate() {
    if (/FAIL$/.test(this.key.keyId)) throw new AppleError(401, "NOT_AUTHORIZED", "Authentication credentials are missing or invalid.");
    if (this.key.keyId === "AGREEMENT1") throw new AppleError(403, "FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED", "A required agreement is missing or has expired.");
  }

  async certificates(): Promise<TeamCert[]> {
    this.gate();
    if (this.key.keyId === "DEVELOPER1") throw new AppleError(403, "FORBIDDEN_ERROR", "The API key in use does not allow this request");
    if (this.key.keyId === "CERTLIMIT1") {
      return [1, 2, 3].map((n) => ({ id: `FAKECERT${n}`, type: "DISTRIBUTION", expiresAt: "2027-12-31T00:00:00.000Z", spki: h(`other${n}`), teamId: FAKE_TEAM }));
    }
    return [];
  }

  async check(): Promise<KeyCheck> {
    this.gate();
    let certs: TeamCert[] = [];
    let canProvision = true;
    try {
      certs = await this.certificates();
    } catch {
      canProvision = false;
    }
    return { teamId: FAKE_TEAM, canProvision, certs, apps: 1 };
  }

  /** The fake answers a match for any RSA key unless the key id is NOMATCH001 or CERTLIMIT1. */
  fakeMatch(spki: string): TeamCert | null {
    if (this.key.keyId === "NOMATCH001" || this.key.keyId === "CERTLIMIT1") return null;
    return { id: `FAKEOWN${h(spki).slice(0, 6)}`, type: "DISTRIBUTION", expiresAt: "2027-12-31T00:00:00.000Z", spki, teamId: FAKE_TEAM };
  }

  async registerBundleId(identifier: string): Promise<{ teamId: string | null } | { taken: true }> {
    this.gate();
    return identifier.includes(".taken") ? { taken: true } : { teamId: FAKE_TEAM };
  }

  async findApp(bundleId: string): Promise<{ id: string; name: string } | null> {
    this.gate();
    if (bundleId.includes(".norecord")) return null;
    return { id: String(6_700_000_000 + (Number.parseInt(h(bundleId).slice(0, 7), 16) % 99_999_999)), name: `Fake ${bundleId.split(".").pop()}` };
  }

  async highestBuildNumber(appId: string): Promise<number> {
    this.gate();
    return FakeApple.apple7.has(appId) ? 7 : 0;
  }
  /** App ids whose bundle id holds ".apple7" (set by the service in fake mode when it finds the app). */
  static apple7 = new Set<string>();

  async buildState(appId: string, buildNumber: number): Promise<{ state: BuildState; id: string; reason?: string } | null> {
    const k = `${appId}:${buildNumber}`;
    const n = (FakeApple.polls.get(k) ?? 0) + 1;
    FakeApple.polls.set(k, n);
    if (FakeApple.invalid.has(appId)) return { state: "invalid", id: `fake-${k}`, reason: "Apple marked the build invalid (fake): see the e-mail Apple sent." };
    return { state: n < 2 ? "processing" : "ready", id: `fake-${k}` };
  }
  static invalid = new Set<string>();
}

interface FakeBuild {
  startedMs: number;
  fail: string | null;
  canceled: boolean;
}

export class FakeCodemagic implements BuilderApi {
  private static builds = new Map<string, FakeBuild>();
  constructor(private readonly token: string) {}

  private gate() {
    if (this.token.startsWith("fail")) throw new CodemagicError(401, "Invalid authentication token");
  }

  async check() {
    this.gate();
    return { apps: 1 };
  }
  async ensureApp() {
    this.gate();
    return `fakeapp-${h(this.token).slice(0, 12)}`;
  }
  async writeSecrets() {
    this.gate();
    return "fakegroup";
  }
  async start(req: StartRequest): Promise<string> {
    this.gate();
    if (this.token.startsWith("nominutes")) throw new CodemagicError(402, "No subscription permitting builds and no free build time left");
    const id = `fakebuild-${h(`${req.variables.TYPEPLAY_BUILD_ID}${Date.now()}`).slice(0, 16)}`;
    FakeCodemagic.builds.set(id, { startedMs: Date.now(), fail: req.variables.TYPEPLAY_FAKE_FAIL || null, canceled: false });
    return id;
  }
  async status(buildId: string): Promise<RemoteBuild> {
    const b = FakeCodemagic.builds.get(buildId);
    const steps: RemoteStep[] = [];
    if (!b) throw new CodemagicError(404, "Build not found");
    const t = (Date.now() - b.startedMs) / 1000 / config.ios.fakeStepSeconds;
    const at = (status: RemoteBuild["status"], step: string | null, extra: Partial<RemoteBuild> = {}): RemoteBuild => ({
      status, raw: status, step, steps, startedAt: new Date(b.startedMs).toISOString(), finishedAt: null, failure: null, ipa: null, ...extra,
    });
    if (b.canceled) return at("canceled", null, { finishedAt: new Date().toISOString() });
    const stage = t < 1 ? "queued" : t < 2 ? "building" : t < 3 ? "signing" : t < 4 ? "publishing" : "finished";
    const failStage: Record<string, string> = { credentials: "building", codemagic: "building", timeout: "building", agreement: "building", signing: "signing", cert_limit: "signing", publish: "publishing", app_record: "publishing" };
    if (b.fail && failStage[b.fail] && ["building", "signing", "publishing", "finished"].indexOf(stage) >= ["building", "signing", "publishing"].indexOf(failStage[b.fail])) {
      const reason: Record<string, string> = {
        credentials: "The step \"Sign\" failed: 401 NOT_AUTHORIZED (fake).",
        codemagic: "The step \"Compile\" failed (fake): error: fake compile error",
        timeout: "timeout",
        agreement: "The step \"Sign\" failed: A required agreement is missing or has expired (fake).",
        signing: "The step \"Sign\" failed: no matching profiles found (fake).",
        publish: "ERROR ITMS-90717: Invalid large app icon (fake).",
        cert_limit: "The step \"Sign\" failed: You already have a current Distribution certificate or a pending certificate request (fake).",
        app_record: "The step \"Publish\" failed: No app record found for bundle identifier (fake).",
      };
      return at(b.fail === "timeout" ? "timeout" : "failed", null, { finishedAt: new Date().toISOString(), failure: reason[b.fail] });
    }
    const words: Record<string, string | null> = { queued: "Waiting for a Mac", building: "Compiling", signing: "Signing with your certificate", publishing: "Uploading to App Store Connect", finished: null };
    if (stage === "finished") return at("finished", null, { finishedAt: new Date(b.startedMs + 4 * config.ios.fakeStepSeconds * 1000).toISOString(), ipa: { url: `fake://${buildId}` } });
    return at(stage as RemoteBuild["status"], words[stage]);
  }
  async stepLog(): Promise<string> {
    return "fake step log: xcodebuild archive … ** ARCHIVE SUCCEEDED **\n";
  }
  async cancel(buildId: string) {
    const b = FakeCodemagic.builds.get(buildId);
    if (b) b.canceled = true;
  }
  async ipaLink(buildId: string, seconds: number) {
    if (!FakeCodemagic.builds.has(buildId)) return null;
    return { url: `https://example.invalid/typeplay-fake/${buildId}.ipa`, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }
  async deleteApp() {
    // nothing to delete
  }
}
