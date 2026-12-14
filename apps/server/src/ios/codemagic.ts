// The cloud Mac, behind one interface (docs/ios-export-design.md §1, §6; research M1-M7). CodemagicClient talks to a
// Codemagic account with its API token: the owner's own now (builder "own"), TypePlay's later ("typeplay"). Apps and
// builds use the routes Black Hole Galaxy's store/ios-build.mjs proved (POST /apps, POST /builds, GET /builds/:id,
// buildActions[].subactions[].logUrl) on api.codemagic.io; the secure variable group uses v3 (/api/v3/apps/:id/variable-groups,
// M3), which lives on codemagic.io (the OpenAPI schema's `servers`; api.codemagic.io/api/v3/… answers 404 NOT_FOUND).
// Errors carry the HTTP status and a short reason, never the token or a request body. src/ios/fake.ts answers the same
// interface in IOS_FAKE mode.
import { config } from "../env.js";

export type RemoteStatus = "queued" | "building" | "signing" | "publishing" | "finished" | "failed" | "canceled" | "timeout";

export interface RemoteStep {
  id: string;
  name: string;
  status: string;
  logUrl: string | null;
}

export interface RemoteBuild {
  status: RemoteStatus;
  /** Codemagic's own status word, for the log. */
  raw: string;
  /** The step running now, in plain words for the site. */
  step: string | null;
  steps: RemoteStep[];
  startedAt: string | null;
  finishedAt: string | null;
  failure: string | null;
  ipa: { url: string } | null;
}

export interface StartRequest {
  appId: string;
  workflowId: string;
  tag: string;
  variables: Record<string, string>;
  groups: string[];
}

/** What the service needs from a cloud Mac service. */
export interface BuilderApi {
  /** The token works (lists the account's apps). */
  check(): Promise<{ apps: number }>;
  /** TypePlay's builder app in that account: found by its repository URL, else added. */
  ensureApp(repoUrl: string): Promise<string>;
  /** The secure group of that app holding the owner's secrets (created when missing); values are written secure. */
  writeSecrets(appId: string, group: string, values: Record<string, string>): Promise<string>;
  start(req: StartRequest): Promise<string>;
  status(buildId: string): Promise<RemoteBuild>;
  stepLog(step: RemoteStep, maxBytes?: number): Promise<string>;
  cancel(buildId: string): Promise<void>;
  /** A short-lived link to the build's .ipa, or null when there is none (any more). */
  ipaLink(buildId: string, seconds: number): Promise<{ url: string; expiresAt: string } | null>;
  deleteApp(appId: string): Promise<void>;
}

export class CodemagicError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`Codemagic ${status}: ${reason}`);
  }
  /** No subscription permitting builds and no free build time left (M2: 402). */
  get noMinutes(): boolean {
    return this.status === 402;
  }
}

/** Our yaml's script names → the build's status and its plain step line. */
const STEP_WORDS: [RegExp, RemoteStatus, string][] = [
  [/prepar|machine|initializ/i, "building", "Starting a Mac"],
  [/fetch|clon|source/i, "building", "Getting TypePlay's builder"],
  [/download the game/i, "building", "Downloading your game"],
  [/compile/i, "building", "Compiling"],
  [/^sign/i, "signing", "Signing with your certificate"],
  [/publish|app store|testflight/i, "publishing", "Uploading to App Store Connect"],
];

export function mapRemote(raw: string, steps: { name: string; status: string }[]): { status: RemoteStatus; step: string | null } {
  const s = raw.toLowerCase();
  if (s === "finished") return { status: "finished", step: null };
  if (s === "failed" || s === "skipped") return { status: "failed", step: null };
  if (s === "canceled" || s === "cancelled") return { status: "canceled", step: null };
  if (s === "timeout") return { status: "timeout", step: null };
  if (s === "queued" || s === "waiting" || s === "initializing") return { status: "queued", step: "Waiting for a Mac" };
  if (s === "publishing") return { status: "publishing", step: "Uploading to App Store Connect" };
  const running = steps.find((x) => /in_progress|building|running/i.test(x.status));
  for (const [re, status, step] of STEP_WORDS) if (running && re.test(running.name)) return { status, step };
  return { status: "building", step: running ? null : "Starting a Mac" };
}

interface LegacyAction {
  _id?: string;
  name?: string;
  status?: string;
  logUrl?: string | null;
  subactions?: { logUrl?: string | null }[];
}
interface LegacyBuild {
  status?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  message?: string | null;
  buildActions?: LegacyAction[];
  /** Codemagic spells it "artefacts" (read on build 6b202f23, 2026-12-14). */
  artefacts?: { name?: string; type?: string; url?: string }[];
}

export class CodemagicClient implements BuilderApi {
  constructor(
    private readonly token: string,
    private readonly base = config.ios.codemagicUrl,
    private readonly v3 = config.ios.codemagicV3Url,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown, okStatuses: number[] = []): Promise<T> {
    let last: CodemagicError | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(path.startsWith("http") ? path : `${this.base}${path}`, {
        method,
        headers: { "x-auth-token": this.token, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      }).catch((e: unknown) => e as Error);
      if (r instanceof Error) {
        last = new CodemagicError(0, "Codemagic didn't answer");
      } else {
        const text = await r.text();
        if (r.ok || okStatuses.includes(r.status)) {
          try {
            return (text ? JSON.parse(text) : {}) as T;
          } catch {
            return text as unknown as T;
          }
        }
        let reason = r.statusText || "error";
        try {
          const j = JSON.parse(text) as { error?: string; message?: string; detail?: string };
          reason = String(j.error ?? j.message ?? j.detail ?? reason).slice(0, 200);
        } catch {
          reason = text.slice(0, 120) || reason;
        }
        last = new CodemagicError(r.status, reason);
        if (r.status !== 429 && r.status < 500) break;
      }
      await new Promise((s) => setTimeout(s, 1500 * (attempt + 1)));
    }
    throw last ?? new CodemagicError(0, "unknown");
  }

  async check(): Promise<{ apps: number }> {
    const j = await this.call<{ applications?: unknown[] }>("GET", "/apps");
    return { apps: (j.applications ?? []).length };
  }

  async ensureApp(repoUrl: string): Promise<string> {
    const norm = (u: string) => u.toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "");
    const j = await this.call<{ applications?: { _id: string; repository?: { htmlUrl?: string; url?: string } }[] }>("GET", "/apps");
    const have = (j.applications ?? []).find((a) => [a.repository?.htmlUrl, a.repository?.url].some((u) => u && norm(u) === norm(repoUrl)));
    if (have) return have._id;
    const made = await this.call<{ _id?: string; id?: string }>("POST", "/apps", { repositoryUrl: repoUrl.endsWith(".git") ? repoUrl : `${repoUrl}.git` });
    const id = made._id ?? made.id;
    if (!id) throw new CodemagicError(500, "Codemagic added the app but sent no id");
    return id;
  }

  async writeSecrets(appId: string, group: string, values: Record<string, string>): Promise<string> {
    type Group = { id: string; name: string };
    const listed = await this.call<{ data?: Group[] } | Group[]>("GET", `${this.v3}/api/v3/apps/${appId}/variable-groups`);
    const groups = Array.isArray(listed) ? listed : (listed.data ?? []);
    let g = groups.find((x) => x.name === group);
    if (!g) {
      const made = await this.call<{ data?: Group } | Group>("POST", `${this.v3}/api/v3/apps/${appId}/variable-groups`, { name: group });
      g = "data" in made && made.data ? made.data : (made as Group);
    }
    // Replace: delete what is there, then write all values secure in one call.
    type Variable = { id: string; name: string };
    const vars = await this.call<{ data?: Variable[] } | Variable[]>("GET", `${this.v3}/api/v3/variable-groups/${g.id}/variables`).catch(() => [] as Variable[]);
    for (const v of Array.isArray(vars) ? vars : (vars.data ?? [])) {
      if (v.name in values) await this.call("DELETE", `${this.v3}/api/v3/variable-groups/${g.id}/variables/${v.id}`, undefined, [404]);
    }
    await this.call("POST", `${this.v3}/api/v3/variable-groups/${g.id}/variables`, { secure: true, variables: Object.entries(values).map(([name, value]) => ({ name, value })) });
    return g.id;
  }

  async start(req: StartRequest): Promise<string> {
    const j = await this.call<{ buildId?: string }>("POST", "/builds", {
      appId: req.appId,
      workflowId: req.workflowId,
      tag: req.tag,
      environment: { variables: req.variables, groups: req.groups },
    });
    if (!j.buildId) throw new CodemagicError(500, "Codemagic started no build");
    return j.buildId;
  }

  async status(buildId: string): Promise<RemoteBuild> {
    const j = await this.call<{ build?: LegacyBuild }>("GET", `/builds/${buildId}`);
    const b = j.build ?? {};
    const steps: RemoteStep[] = (b.buildActions ?? []).map((a, i) => ({
      id: a._id ?? String(i),
      name: a.name ?? "",
      status: a.status ?? "",
      logUrl: a.logUrl || (a.subactions ?? []).find((s) => s.logUrl)?.logUrl || null,
    }));
    const { status, step } = mapRemote(b.status ?? "", steps);
    const ipa = (b.artefacts ?? []).find((a) => a.type === "ipa" || /\.ipa$/i.test(a.name ?? ""));
    const failed = steps.find((s) => /fail/i.test(s.status));
    return {
      status,
      raw: b.status ?? "",
      step,
      steps,
      startedAt: b.startedAt ?? null,
      finishedAt: b.finishedAt ?? null,
      failure: status === "failed" ? (failed ? `The step "${failed.name}" failed.` : (b.message ?? null)) : null,
      ipa: ipa?.url ? { url: ipa.url } : null,
    };
  }

  async stepLog(step: RemoteStep, maxBytes = 65_536): Promise<string> {
    if (!step.logUrl) return "";
    const r = await fetch(step.logUrl, { headers: { "x-auth-token": this.token }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!r?.ok) return "";
    const t = await r.text();
    return t.length > maxBytes ? t.slice(-maxBytes) : t;
  }

  async cancel(buildId: string): Promise<void> {
    await this.call("POST", `/builds/${buildId}/cancel`, undefined, [208, 409]);
  }

  async ipaLink(buildId: string, seconds: number): Promise<{ url: string; expiresAt: string } | null> {
    const b = await this.status(buildId);
    if (!b.ipa) return null;
    const expiresAt = Math.floor(Date.now() / 1000) + seconds;
    const j = await this.call<{ url?: string; expiresAt?: string | number }>("POST", `${b.ipa.url}/public-url`, { expiresAt }, []).catch((e: unknown) => {
      if (e instanceof CodemagicError && (e.status === 404 || e.status === 410)) return null;
      throw e;
    });
    if (!j?.url) return null;
    return { url: j.url, expiresAt: new Date(expiresAt * 1000).toISOString() };
  }

  async deleteApp(appId: string): Promise<void> {
    await this.call("DELETE", `/apps/${appId}`, undefined, [404]);
  }
}
