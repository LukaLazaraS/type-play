// The App Store Connect API with the owner's own key (docs/ios-export-design.md §8, §16 b; research A1-A3): an ES256 JWT
// signed in this process (no library; the same as Black Hole Galaxy's store/asc_submit.mjs), read-only checks, the bundle
// id, the app record, build numbers and TestFlight processing. Errors carry Apple's status, code and title only: never a
// header, a body we sent, or the key. src/ios/fake.ts answers the same interface in IOS_FAKE mode.
import { createPrivateKey, createPublicKey, createSign, X509Certificate, type KeyObject } from "node:crypto";
import { config } from "../env.js";

export interface AscKey {
  issuerId: string;
  keyId: string;
  /** The .p8's text. */
  p8: string;
}

export interface TeamCert {
  id: string;
  type: string;
  expiresAt: string | null;
  /** The certificate's public key (SPKI DER, base64), to match a private key without sending it anywhere. */
  spki: string;
  /** The team id from the certificate's subject (OU). */
  teamId: string | null;
}

export interface KeyCheck {
  teamId: string | null;
  canProvision: boolean;
  certs: TeamCert[];
  apps: number;
}

export type BuildState = "processing" | "ready" | "invalid";

/** What the service needs from Apple. */
export interface AscApi {
  check(): Promise<KeyCheck>;
  certificates(): Promise<TeamCert[]>;
  /** Registers it in this team, or finds it there; `taken` when another team has it. */
  registerBundleId(identifier: string, name: string): Promise<{ teamId: string | null } | { taken: true }>;
  findApp(bundleId: string): Promise<{ id: string; name: string } | null>;
  highestBuildNumber(appId: string): Promise<number>;
  buildState(appId: string, buildNumber: number): Promise<{ state: BuildState; id: string; reason?: string } | null>;
}

/** Apple answered with an error: its HTTP status and the first error's code and title (never a detail with ids in it). */
export class AppleError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
  ) {
    super(`App Store Connect ${status} ${code}: ${title}`);
  }
  /** "A required agreement is missing or has expired" and its kin (403 FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED). */
  get agreement(): boolean {
    return /AGREEMENT/i.test(this.code) || /agreement/i.test(this.title);
  }
}

/** Parses a .p8 (PKCS#8 EC P-256); throws a plain sentence otherwise. */
export function readP8(p8: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPrivateKey(p8);
  } catch {
    throw new Error("That isn't a .p8 key file: open the AuthKey_….p8 you downloaded and paste all of it, BEGIN and END lines included.");
  }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("That key isn't an App Store Connect API key (Apple's are EC P-256 .p8 files).");
  }
  return key;
}

/** The public key of an RSA private key PEM (a distribution certificate's key), as SPKI DER base64. */
export function spkiOfPrivatePem(pem: string): string {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "rsa") throw new Error("That isn't an RSA private key: a distribution certificate's key is RSA (2048 bits).");
  return createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64");
}

export function jwtFor(k: AscKey, now = Math.floor(Date.now() / 1000)): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: k.keyId, typ: "JWT" });
  const body = b64({ iss: k.issuerId, iat: now, exp: now + 1100, aud: "appstoreconnect-v1" });
  const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: readP8(k.p8), dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${head}.${body}.${sig}`;
}

interface JsonApi<T> {
  data: T;
}
interface Res<A> {
  id: string;
  attributes: A;
}

export class AppleClient implements AscApi {
  constructor(
    private readonly key: AscKey,
    private readonly base = config.ios.ascUrl,
  ) {}

  private async call<T>(method: string, path: string, data?: unknown): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`${this.base}${path}`, {
        method,
        headers: { authorization: `Bearer ${jwtFor(this.key)}`, ...(data ? { "content-type": "application/json" } : {}) },
        body: data ? JSON.stringify({ data }) : undefined,
        signal: AbortSignal.timeout(30_000),
      }).catch((e: unknown) => e as Error);
      if (r instanceof Error) {
        last = new AppleError(0, "NETWORK", "App Store Connect didn't answer");
        await new Promise((s) => setTimeout(s, 1000 * (attempt + 1)));
        continue;
      }
      const text = await r.text();
      if (r.ok) return (text ? JSON.parse(text) : {}) as T;
      let code = "UNKNOWN";
      let title = r.statusText || "error";
      try {
        const e = (JSON.parse(text) as { errors?: { code?: string; title?: string }[] }).errors?.[0];
        if (e?.code) code = e.code;
        if (e?.title) title = e.title;
      } catch {
        // not JSON
      }
      last = new AppleError(r.status, code, title);
      if (r.status !== 429 && r.status < 500) break;
      await new Promise((s) => setTimeout(s, 1000 * (attempt + 1)));
    }
    throw last;
  }

  async certificates(): Promise<TeamCert[]> {
    const j = await this.call<JsonApi<Res<{ certificateType: string; expirationDate?: string; certificateContent?: string }>[]>>(
      "GET",
      "/v1/certificates?limit=200&fields[certificates]=certificateType,expirationDate,certificateContent",
    );
    return j.data
      .filter((c) => /DISTRIBUTION/.test(c.attributes.certificateType) && !/DEVELOPER_ID/.test(c.attributes.certificateType))
      .map((c) => {
        let spki = "";
        let teamId: string | null = null;
        try {
          const x = new X509Certificate(Buffer.from(c.attributes.certificateContent ?? "", "base64"));
          spki = x.publicKey.export({ type: "spki", format: "der" }).toString("base64");
          teamId = /OU=([A-Z0-9]{10})/.exec(x.subject)?.[1] ?? null;
        } catch {
          // unreadable: no match possible
        }
        return { id: c.id, type: c.attributes.certificateType, expiresAt: c.attributes.expirationDate ?? null, spki, teamId };
      });
  }

  async check(): Promise<KeyCheck> {
    const apps = await this.call<JsonApi<unknown[]>>("GET", "/v1/apps?limit=1&fields[apps]=bundleId");
    let certs: TeamCert[] = [];
    let canProvision = true;
    try {
      certs = await this.certificates();
    } catch (e) {
      if (e instanceof AppleError && e.status === 403 && !e.agreement) canProvision = false;
      else throw e;
    }
    let teamId = certs.find((c) => c.teamId)?.teamId ?? null;
    if (!teamId && canProvision) {
      const b = await this.call<JsonApi<Res<{ seedId?: string }>[]>>("GET", "/v1/bundleIds?limit=1&fields[bundleIds]=seedId").catch(() => null);
      teamId = b?.data[0]?.attributes.seedId ?? null;
    }
    return { teamId, canProvision, certs, apps: apps.data.length };
  }

  async registerBundleId(identifier: string, name: string): Promise<{ teamId: string | null } | { taken: true }> {
    const q = `/v1/bundleIds?filter[identifier]=${encodeURIComponent(identifier)}&fields[bundleIds]=identifier,seedId`;
    const found = await this.call<JsonApi<Res<{ identifier: string; seedId?: string }>[]>>("GET", q);
    const mine = found.data.find((b) => b.attributes.identifier === identifier);
    if (mine) return { teamId: mine.attributes.seedId ?? null };
    try {
      const made = await this.call<JsonApi<Res<{ seedId?: string }>>>("POST", "/v1/bundleIds", {
        type: "bundleIds",
        attributes: { identifier, name: name.replace(/[^A-Za-z0-9 ]/g, " ").trim().slice(0, 60) || "TypePlay game", platform: "IOS" },
      });
      return { teamId: made.data.attributes.seedId ?? null };
    } catch (e) {
      // 409: "An App ID with Identifier '…' is not available" (another team has it).
      if (e instanceof AppleError && e.status === 409) return { taken: true };
      throw e;
    }
  }

  async findApp(bundleId: string): Promise<{ id: string; name: string } | null> {
    const j = await this.call<JsonApi<Res<{ bundleId: string; name: string }>[]>>(
      "GET",
      `/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&fields[apps]=bundleId,name&limit=5`,
    );
    const a = j.data.find((x) => x.attributes.bundleId === bundleId);
    return a ? { id: a.id, name: a.attributes.name } : null;
  }

  async highestBuildNumber(appId: string): Promise<number> {
    const j = await this.call<JsonApi<Res<{ version: string }>[]>>(
      "GET",
      `/v1/builds?filter[app]=${encodeURIComponent(appId)}&sort=-uploadedDate&limit=20&fields[builds]=version`,
    );
    return j.data.reduce((m, b) => Math.max(m, Number.parseInt(b.attributes.version, 10) || 0), 0);
  }

  async buildState(appId: string, buildNumber: number): Promise<{ state: BuildState; id: string; reason?: string } | null> {
    const j = await this.call<JsonApi<Res<{ version: string; processingState: string }>[]>>(
      "GET",
      `/v1/builds?filter[app]=${encodeURIComponent(appId)}&filter[version]=${buildNumber}&fields[builds]=version,processingState&limit=5`,
    );
    const b = j.data.find((x) => x.attributes.version === String(buildNumber));
    if (!b) return null;
    const s = b.attributes.processingState;
    if (s === "VALID") return { state: "ready", id: b.id };
    if (s === "INVALID" || s === "FAILED") return { state: "invalid", id: b.id, reason: `Apple marked the build ${s.toLowerCase()}: see the e-mail Apple sent, or App Store Connect → TestFlight.` };
    return { state: "processing", id: b.id };
  }
}
