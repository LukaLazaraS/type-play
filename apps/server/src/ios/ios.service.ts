// iOS export to TestFlight and the App Store wizard (docs/ios-export-design.md; apps/server/README.md "iOS export"; the
// contract's block in packages/shared/src/index.ts). The owner's own App Store Connect key and Codemagic token, kept
// encrypted (crypto.ts) and never sent back; a build is exported here (job.ts), checked, put in R2, then built, signed
// and uploaded by the owner's Codemagic account from TypePlay's public builder repo (codemagic.ts); Apple's processing
// is read with the owner's key (apple.ts). IOS_FAKE=1 swaps Apple, Codemagic and the export for fake.ts.
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import type {
  AccountExport,
  AppStoreAssets,
  AppStorePicture,
  AppStoreState,
  Genre,
  IosAccountState,
  IosApp as IosAppView,
  IosBuild as IosBuildView,
  IosCheckItem,
  IosFailCode,
  IosLink,
  IosState,
} from "@typeplay/shared";
import { AccessService } from "../access/access.service.js";
import { AndroidService } from "../android/android.service.js";
import { ApiException, badRequest, notFound } from "../common/api-error.js";
import { config } from "../env.js";
import { EventBus } from "../events/event-bus.js";
import { fileSlug } from "../games/download.js";
import { readGameFile } from "../games/files.js";
import { r2Delete, r2PresignGet, r2Put } from "../games/r2.js";
import { zip } from "../games/zip.js";
import type { AndroidApp, IosApp, IosBuild, IosCredential, Prisma, Project, User } from "../generated/prisma/client.js";
import { fakePicture } from "../play/pictures.js";
import { PrismaService } from "../prisma.js";
import { RunRegistry } from "../runs/registry.js";
import { projectDir } from "../runs/runs.service.js";
import { AppleClient, AppleError, readP8, spkiOfPrivatePem, type AscApi, type AscKey } from "./apple.js";
import { CodemagicClient, CodemagicError, type BuilderApi, type RemoteBuild } from "./codemagic.js";
import { aadAsc, aadCert, aadCodemagic, iosMasterKeys, maskSecrets, openJson, sealJson, secretsHash } from "./crypto.js";
import { FakeApple, FakeCodemagic } from "./fake.js";
import { iosIcon, iosPlaceholderIcon } from "./icon.js";
import { iosShots } from "./shots.js";
import { IosExportError, startIosExport, type IosExportHandle } from "./job.js";
import {
  appNameProblem,
  applyPatch,
  bundleIdProblem,
  checksOf,
  compareVersions,
  CONSOLE_STEPS,
  defaultBundleId,
  draftsFor,
  emptyProgress,
  FieldError,
  ratingFor,
  readProgress,
  stepsOf,
  versionProblem,
  type WizardFacts,
} from "./logic.js";

const GROUP = "typeplay";
const WORKFLOW = "testflight";
const BUILDS_PER_GAME_A_DAY = 6;
const BUILDS_PER_USER_A_DAY = 20;
const SAVES_PER_HOUR = 20;
const SHOT = { portrait: { width: 1206, height: 2622 }, landscape: { width: 2622, height: 1206 } };
const BUSY = "This game's iOS project is being exported right now (about a minute). Try again when it's done.";
const ACTIVE = ["queued", "exporting", "uploading", "building", "signing", "publishing"] as const;

/** One plain sentence per failure (the wizard shows it as is; each names what fixes it). */
const FAIL: Record<IosFailCode, string> = {
  toolchain: "iOS builds are broken on our side right now; we've been told. Nothing to do on your end.",
  game: "Your game's code has an error that stops the iOS export. Ask for a fix in the chat, then build again.",
  check: "The build didn't come out the way we asked, so we didn't send it. Try again from a version you trust.",
  upload: "Storing the project for the cloud Mac failed. Try again in a minute.",
  credentials: "Apple or Codemagic refused your saved key or token. Check them again in the wizard's key and Codemagic steps.",
  agreement: "Apple wants your team's Account Holder to accept an updated agreement first: App Store Connect → Business.",
  app_record: "There is no app with this bundle id in App Store Connect yet: make it there (the wizard's app step), then build again.",
  cert_limit: "Your Apple team has as many distribution certificates as Apple allows, and none of them can be used here. Use one you have, or revoke one you don't use.",
  minutes: "Your Codemagic account has no build minutes left this month: add billing on its Billing page, or wait for the 1st.",
  codemagic: "The cloud Mac's build failed. The details show its last lines; try again, and if it keeps failing write to hello@typeplay.app with the build number.",
  signing: "Signing the build with your certificate failed. The details say why; check your key in the wizard and build again.",
  publish: "App Store Connect refused the upload. The details show Apple's reason.",
  timeout: "The build took too long and was stopped. Try again.",
  interrupted: "The build was interrupted on our side. Build again.",
};

type Asc = AscKey;
interface Local {
  cancelled: boolean;
  handle: IosExportHandle | null;
}

const certPem = () => generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const lastChars = (s: string) => s.slice(-4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fakeTrigger = (appName: string) => /#fail-([a-z_]+)/.exec(appName)?.[1] as IosFailCode | undefined;

@Injectable()
export class IosService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("ios");
  private readonly local = new Map<string, Local>();
  private readonly saves = new Map<string, number[]>();
  private readonly pictures = new Set<string>();
  private readonly tfPolled = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: RunRegistry,
    private readonly events: EventBus,
    private readonly access: AccessService,
    private readonly android: AndroidService,
  ) {}

  // --- switches -------------------------------------------------------------------------------------------------------

  /** The server can do iOS at all (IOS_EXPORT not off and a master key). */
  get on(): boolean {
    return config.ios.mode !== "off" && !!iosMasterKeys();
  }

  /** This account may use it (IOS_EXPORT=admins: ADMIN_EMAILS only). */
  enabledFor(user: Pick<User, "email">): boolean {
    if (!this.on) return false;
    return config.ios.mode === "all" || config.adminEmails.includes(user.email.toLowerCase());
  }

  private keys() {
    const k = iosMasterKeys();
    if (!k) throw new ApiException(503, "ios_off", "The App Store wizard isn't available yet.");
    return k;
  }

  private appleFor(key: AscKey): AscApi {
    return config.ios.fake ? new FakeApple(key) : new AppleClient(key);
  }

  private builderFor(token: string): BuilderApi {
    return config.ios.fake ? new FakeCodemagic(token) : new CodemagicClient(token);
  }

  async onModuleInit() {
    if (!this.on) return this.log.log("iOS export off (IOS_EXPORT unset)");
    // Our side's stages can't survive a restart; the cloud Mac's can (polling resumes); a queued one starts again.
    const stale = await this.prisma.iosBuild.findMany({ where: { status: { in: ["exporting", "uploading"] } } });
    for (const b of stale) await this.fail(b, "interrupted");
    const queued = await this.prisma.iosBuild.findMany({ where: { status: "queued", codemagicBuildId: null }, orderBy: { queuedAt: "asc" } });
    for (const b of queued) void this.pipeline(b.id);
    this.timer = setInterval(() => void this.tick(), (config.ios.fake ? 0.5 : config.ios.pollSeconds) * 1000);
    this.timer.unref?.();
    this.log.log(`iOS export on (${config.ios.mode}${config.ios.fake ? ", fake" : ""}); builder ${config.ios.builderRepo}@${config.ios.builderRef}`);
  }

  onApplicationShutdown() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    for (const l of this.local.values()) {
      l.cancelled = true;
      l.handle?.kill();
    }
  }

  get exportingCount(): number {
    return this.local.size;
  }

  // --- guards ---------------------------------------------------------------------------------------------------------

  /** The flag first (503 ios_off), then the plan for anything that changes something (Free reads its state, 403 on writes). */
  private gateUser(user: User, write = true) {
    if (!this.enabledFor(user)) throw new ApiException(503, "ios_off", "The App Store wizard isn't available yet.");
    if (write && user.plan === "free") throw new ApiException(403, "plan_no_export", "Exports are on paid plans. Free is for making and playing in the browser.");
  }

  private async guard(user: User, projectId: string, write = true): Promise<{ project: Project; app: IosApp | null }> {
    const { project } = await this.access.game(user.id, projectId, "owner", "Only the game's owner can put it on the App Store.");
    this.gateUser(user, write);
    const app = await this.prisma.iosApp.findUnique({ where: { projectId } });
    return { project, app };
  }

  private async guardApp(user: User, projectId: string, write = true): Promise<{ project: Project; app: IosApp }> {
    const g = await this.guard(user, projectId, write);
    if (!g.app) throw notFound("Set up iOS for this game first.");
    return { project: g.project, app: g.app };
  }

  private rateSave(userId: string) {
    const now = Date.now();
    const recent = (this.saves.get(userId) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= SAVES_PER_HOUR) throw new ApiException(429, "too_many", "That's a lot of tries in an hour. Wait a little, then try again.");
    recent.push(now);
    this.saves.set(userId, recent);
  }

  // --- credentials ----------------------------------------------------------------------------------------------------

  private async creds(userId: string): Promise<{ asc: IosCredential | null; cm: IosCredential | null }> {
    const rows = await this.prisma.iosCredential.findMany({ where: { userId } });
    return { asc: rows.find((r) => r.kind === "asc") ?? null, cm: rows.find((r) => r.kind === "codemagic") ?? null };
  }

  private openAsc(row: IosCredential): Asc {
    return openJson<Asc>(this.keys(), aadAsc(row.userId), Buffer.from(row.blob)).value;
  }

  private openToken(row: IosCredential): string {
    return openJson<{ token: string }>(this.keys(), aadCodemagic(row.userId), Buffer.from(row.blob)).value.token;
  }

  /** The certificate key the builds of this team sign with: the owner's own, else ours (made the first time). */
  private async certKeyFor(userId: string, teamId: string): Promise<{ pem: string; source: string }> {
    const row = await this.prisma.iosCertKey.findUnique({ where: { userId_teamId: { userId, teamId } } });
    if (row) return { pem: openJson<{ pem: string }>(this.keys(), aadCert(userId, teamId), Buffer.from(row.blob)).value.pem, source: row.source };
    const pem = certPem();
    await this.prisma.iosCertKey.create({ data: { userId, teamId, blob: sealJson(this.keys(), aadCert(userId, teamId), { pem }), source: "ours" } });
    return { pem, source: "ours" };
  }

  async account(user: User): Promise<IosAccountState> {
    const { asc, cm } = await this.creds(user.id);
    const cert = asc?.teamId ? await this.prisma.iosCertKey.findUnique({ where: { userId_teamId: { userId: user.id, teamId: asc.teamId } } }) : null;
    const check = (r: IosCredential) => (r.checkedAt ? { ok: !!r.checkOk, at: r.checkedAt.toISOString(), text: r.checkText ?? "" } : null);
    return {
      enabled: this.enabledFor(user),
      builder: "own",
      ascKey: asc ? { endsIn: asc.endsIn, savedAt: asc.updatedAt.toISOString(), check: check(asc), teamId: asc.teamId, canProvision: asc.canProvision } : null,
      codemagic: cm ? { endsIn: cm.endsIn, savedAt: cm.updatedAt.toISOString(), check: check(cm), appReady: !!cm.codemagicAppId } : null,
      certificate: asc
        ? { source: cert?.source === "own" ? "own" : "ours", expiresAt: cert?.expiresAt?.toISOString() ?? null, teamCount: asc.teamCertCount, teamMax: config.ios.certMax }
        : null,
    };
  }

  async accountState(user: User): Promise<IosAccountState> {
    this.gateUser(user, false);
    return this.account(user);
  }

  /** Turns Apple's error into the API's answer (one plain sentence, never Apple's detail with ids in it). */
  private appleProblem(e: unknown): ApiException {
    if (e instanceof AppleError) {
      if (e.agreement) return new ApiException(409, "ios_agreement", FAIL.agreement);
      if (e.status === 401) return badRequest("Apple refused the key: check the Issuer ID and the Key ID, and that the key wasn't revoked in App Store Connect.");
      if (e.status === 403) return badRequest("Apple says this key may not do that. Make a Team key with the Admin role (Users and Access → Integrations).");
      if (e.status === 0 || e.status >= 500) return new ApiException(503, "server_error", "App Store Connect didn't answer. Try again in a minute.");
      return badRequest(`Apple refused the request (${e.status} ${e.code}).`);
    }
    if (e instanceof ApiException) return e;
    this.log.warn(`ios: unexpected Apple error: ${(e as Error).message}`);
    return new ApiException(500, "server_error", "Something went wrong talking to Apple. Try again in a minute.");
  }

  private codemagicProblem(e: unknown): ApiException {
    if (e instanceof CodemagicError) {
      if (e.status === 401 || e.status === 403) return badRequest("Codemagic refused the token: copy it again from Codemagic → Settings → Integrations → Codemagic API.");
      if (e.noMinutes) return new ApiException(409, "ios_setup", FAIL.minutes);
      if (e.status === 0 || e.status >= 500) return new ApiException(503, "server_error", "Codemagic didn't answer. Try again in a minute.");
      return badRequest(`Codemagic refused the request (${e.status}).`);
    }
    if (e instanceof ApiException) return e;
    this.log.warn(`ios: unexpected Codemagic error: ${(e as Error).message}`);
    return new ApiException(500, "server_error", "Something went wrong talking to Codemagic. Try again in a minute.");
  }

  async saveAscKey(user: User, body: unknown): Promise<IosAccountState> {
    this.gateUser(user);
    this.rateSave(user.id);
    const b = (body ?? {}) as Record<string, unknown>;
    const issuerId = typeof b.issuerId === "string" ? b.issuerId.trim() : "";
    const keyId = typeof b.keyId === "string" ? b.keyId.trim().toUpperCase() : "";
    const p8 = typeof b.p8 === "string" ? b.p8.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(issuerId)) throw badRequest("The Issuer ID is a long code with dashes, shown above the keys in App Store Connect.");
    if (!/^[A-Z0-9]{10}$/.test(keyId)) throw badRequest("The Key ID is 10 letters and digits, in the key's row in App Store Connect.");
    if (p8.length > 4096) throw badRequest("That file is too big for a .p8 key.");
    try {
      readP8(p8);
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    const key: Asc = { issuerId, keyId, p8 };
    let check;
    try {
      check = await this.appleFor(key).check();
    } catch (e) {
      throw this.appleProblem(e);
    }
    if (!check.canProvision) throw badRequest("This key works but can't make certificates. Make a Team key with the Admin role (Users and Access → Integrations → Team Keys).");
    const text = `Apple accepted the key${check.teamId ? ` (team ${check.teamId})` : ""}. Your team has ${check.certs.length} distribution certificate${check.certs.length === 1 ? "" : "s"} of Apple's ${config.ios.certMax}.`;
    const data = {
      blob: sealJson(this.keys(), aadAsc(user.id), key),
      keyId: this.keys().current.id,
      endsIn: lastChars(keyId),
      teamId: check.teamId,
      canProvision: check.canProvision,
      teamCertCount: check.certs.length,
      checkOk: true,
      checkText: text,
      checkedAt: new Date(),
    };
    await this.prisma.iosCredential.upsert({ where: { userId_kind: { userId: user.id, kind: "asc" } }, create: { userId: user.id, kind: "asc", ...data }, update: data });
    await this.syncSecrets(user.id).catch((e: unknown) => this.log.warn(`ios ${user.id}: secrets not written yet: ${(e as Error).message}`));
    return this.account(user);
  }

  async checkAscKey(user: User): Promise<IosAccountState> {
    this.gateUser(user);
    this.rateSave(user.id);
    const { asc } = await this.creds(user.id);
    if (!asc) throw new ApiException(409, "ios_setup", "Save your App Store Connect key first.");
    await this.recheckAsc(asc);
    return this.account(user);
  }

  /** Asks Apple again and writes the answer on the row; returns whether it works. */
  private async recheckAsc(asc: IosCredential): Promise<boolean> {
    let ok = false;
    let text: string;
    let extra: Prisma.IosCredentialUpdateInput = {};
    try {
      const c = await this.appleFor(this.openAsc(asc)).check();
      ok = c.canProvision;
      text = ok ? `Apple accepted the key${c.teamId ? ` (team ${c.teamId})` : ""}. Your team has ${c.certs.length} distribution certificate${c.certs.length === 1 ? "" : "s"} of Apple's ${config.ios.certMax}.` : "This key can't make certificates: make a Team key with the Admin role.";
      extra = { teamId: c.teamId ?? asc.teamId, canProvision: c.canProvision, teamCertCount: c.certs.length };
    } catch (e) {
      text = this.appleProblem(e).message;
    }
    await this.prisma.iosCredential.update({ where: { userId_kind: { userId: asc.userId, kind: "asc" } }, data: { ...extra, checkOk: ok, checkText: text, checkedAt: new Date() } });
    return ok;
  }

  async deleteAscKey(user: User): Promise<IosAccountState> {
    this.gateUser(user);
    await this.prisma.iosCredential.deleteMany({ where: { userId: user.id, kind: "asc" } });
    await this.prisma.iosCredential.updateMany({ where: { userId: user.id, kind: "codemagic" }, data: { secretsHash: null } });
    return this.account(user);
  }

  async saveCodemagic(user: User, body: unknown): Promise<IosAccountState> {
    this.gateUser(user);
    this.rateSave(user.id);
    const token = typeof (body as { token?: unknown })?.token === "string" ? (body as { token: string }).token.trim() : "";
    if (token.length < 10 || token.length > 400 || /\s/.test(token)) throw badRequest("Paste the whole token from Codemagic → Settings → Integrations → Codemagic API → Show.");
    const builder = this.builderFor(token);
    let appId: string;
    try {
      await builder.check();
      appId = await builder.ensureApp(config.ios.builderRepo);
    } catch (e) {
      throw this.codemagicProblem(e);
    }
    const data = {
      blob: sealJson(this.keys(), aadCodemagic(user.id), { token }),
      keyId: this.keys().current.id,
      endsIn: lastChars(token),
      codemagicAppId: appId,
      groupId: null,
      secretsHash: null,
      checkOk: true,
      checkText: "Codemagic accepted the token, and TypePlay's builder is in your account.",
      checkedAt: new Date(),
    };
    await this.prisma.iosCredential.upsert({ where: { userId_kind: { userId: user.id, kind: "codemagic" } }, create: { userId: user.id, kind: "codemagic", ...data }, update: data });
    await this.syncSecrets(user.id).catch((e: unknown) => this.log.warn(`ios ${user.id}: secrets not written yet: ${(e as Error).message}`));
    return this.account(user);
  }

  async checkCodemagic(user: User): Promise<IosAccountState> {
    this.gateUser(user);
    this.rateSave(user.id);
    const { cm } = await this.creds(user.id);
    if (!cm) throw new ApiException(409, "ios_setup", "Save your Codemagic token first.");
    await this.recheckCodemagic(cm);
    return this.account(user);
  }

  private async recheckCodemagic(cm: IosCredential): Promise<boolean> {
    let ok = false;
    let text: string;
    let appId = cm.codemagicAppId;
    try {
      const b = this.builderFor(this.openToken(cm));
      await b.check();
      appId = await b.ensureApp(config.ios.builderRepo);
      ok = true;
      text = "Codemagic accepted the token, and TypePlay's builder is in your account.";
    } catch (e) {
      text = this.codemagicProblem(e).message;
    }
    await this.prisma.iosCredential.update({
      where: { userId_kind: { userId: cm.userId, kind: "codemagic" } },
      data: { checkOk: ok, checkText: text, checkedAt: new Date(), codemagicAppId: appId, ...(appId !== cm.codemagicAppId ? { secretsHash: null, groupId: null } : {}) },
    });
    return ok;
  }

  async deleteCodemagic(user: User): Promise<IosAccountState> {
    this.gateUser(user);
    await this.forgetCodemagic(user.id);
    return this.account(user);
  }

  /** Removes TypePlay's builder app (and its secret group) from the owner's Codemagic account while the token works, then the row. */
  private async forgetCodemagic(userId: string) {
    const { cm } = await this.creds(userId);
    if (!cm) return;
    if (cm.codemagicAppId) {
      try {
        await this.builderFor(this.openToken(cm)).deleteApp(cm.codemagicAppId);
      } catch (e) {
        this.log.warn(`ios ${userId}: the builder app couldn't be removed from Codemagic: ${(e as Error).message}`);
      }
    }
    await this.prisma.iosCredential.deleteMany({ where: { userId, kind: "codemagic" } });
  }

  async saveCertificate(user: User, body: unknown): Promise<IosAccountState> {
    this.gateUser(user);
    this.rateSave(user.id);
    const pem = typeof (body as { privateKeyPem?: unknown })?.privateKeyPem === "string" ? (body as { privateKeyPem: string }).privateKeyPem.trim() : "";
    if (!pem || pem.length > 8192) throw badRequest("Paste the certificate's private key: a PEM block starting with -----BEGIN.");
    const { asc } = await this.creds(user.id);
    if (!asc?.teamId) throw new ApiException(409, "ios_setup", "Save your App Store Connect key first: the certificate is checked against your team's.");
    let spki: string;
    try {
      spki = spkiOfPrivatePem(pem);
    } catch (e) {
      throw badRequest((e as Error).message.startsWith("That isn't") ? (e as Error).message : "That isn't a private key PEM (an encrypted key needs its password removed first).");
    }
    const apple = this.appleFor(this.openAsc(asc));
    let match;
    try {
      match = apple instanceof FakeApple ? apple.fakeMatch(spki) : ((await apple.certificates()).find((c) => c.spki === spki) ?? null);
    } catch (e) {
      throw this.appleProblem(e);
    }
    if (!match) throw badRequest("None of your team's distribution certificates has this key. Use the key of an Apple Distribution certificate of this team.");
    const data = { blob: sealJson(this.keys(), aadCert(user.id, asc.teamId), { pem }), keyId: this.keys().current.id, source: "own", certId: match.id, expiresAt: match.expiresAt ? new Date(match.expiresAt) : null };
    await this.prisma.iosCertKey.upsert({ where: { userId_teamId: { userId: user.id, teamId: asc.teamId } }, create: { userId: user.id, teamId: asc.teamId, ...data }, update: data });
    await this.syncSecrets(user.id).catch((e: unknown) => this.log.warn(`ios ${user.id}: secrets not written yet: ${(e as Error).message}`));
    return this.account(user);
  }

  async deleteCertificate(user: User): Promise<IosAccountState> {
    this.gateUser(user);
    await this.prisma.iosCertKey.deleteMany({ where: { userId: user.id, source: "own" } });
    await this.prisma.iosCredential.updateMany({ where: { userId: user.id, kind: "codemagic" }, data: { secretsHash: null } });
    return this.account(user);
  }

  /** Writes the owner's secrets into the secure group of TypePlay's builder app in their Codemagic account (when changed). */
  private async syncSecrets(userId: string): Promise<{ appId: string; token: string } | null> {
    const { asc, cm } = await this.creds(userId);
    if (!asc || !cm?.codemagicAppId) return null;
    const key = this.openAsc(asc);
    const teamId = asc.teamId ?? "UNKNOWN";
    const cert = await this.certKeyFor(userId, teamId);
    const values = {
      APP_STORE_CONNECT_ISSUER_ID: key.issuerId,
      APP_STORE_CONNECT_KEY_IDENTIFIER: key.keyId,
      APP_STORE_CONNECT_PRIVATE_KEY: key.p8,
      CERTIFICATE_PRIVATE_KEY: cert.pem,
    };
    const token = this.openToken(cm);
    const hash = secretsHash(cm.codemagicAppId, ...Object.values(values));
    if (cm.secretsHash === hash) return { appId: cm.codemagicAppId, token };
    const groupId = await this.builderFor(token).writeSecrets(cm.codemagicAppId, GROUP, values);
    await this.prisma.iosCredential.update({ where: { userId_kind: { userId, kind: "codemagic" } }, data: { groupId, secretsHash: hash } });
    return { appId: cm.codemagicAppId, token };
  }

  // --- the game's identity ----------------------------------------------------------------------------------------------

  private appView(a: IosApp): IosAppView {
    return {
      bundleId: a.bundleId,
      appName: a.appName,
      version: a.version,
      buildNumber: a.buildNumber,
      bundleRegistered: !!a.bundleRegisteredAt,
      appRecord: a.ascAppId ? { id: a.ascAppId, name: a.ascAppName ?? "" } : null,
      bundleLocked: !!a.bundleLockedAt,
      devices: "iphone",
      createdAt: a.createdAt.toISOString(),
    };
  }

  private async queuePosition(row: IosBuild): Promise<number> {
    return this.prisma.iosBuild.count({ where: { status: "queued", codemagicBuildId: null, queuedAt: { lt: row.queuedAt } } });
  }

  private async buildView(b: IosBuild): Promise<IosBuildView> {
    return {
      id: b.id,
      versionN: b.versionN,
      version: b.version,
      buildNumber: b.buildNumber,
      status: b.status,
      ...(b.step ? { step: b.step } : {}),
      ...(b.failCode ? { failCode: b.failCode as IosFailCode } : {}),
      ...(b.failMessage ? { failMessage: b.failMessage } : {}),
      ...(b.logTail ? { logTail: b.logTail } : {}),
      codemagicUrl: b.codemagicAppId && b.codemagicBuildId && !config.ios.fake ? `https://codemagic.io/app/${b.codemagicAppId}/build/${b.codemagicBuildId}` : null,
      hasIpa: b.hasIpa,
      testflight: (b.testflight as IosBuildView["testflight"]) ?? null,
      minutes: b.minutes,
      checks: Array.isArray(b.checks) ? (b.checks as unknown as IosCheckItem[]) : [],
      godotVersion: b.godotVersion,
      queuedAt: b.queuedAt.toISOString(),
      ...(b.startedAt ? { startedAt: b.startedAt.toISOString() } : {}),
      ...(b.finishedAt ? { finishedAt: b.finishedAt.toISOString() } : {}),
      ...(b.status === "queued" && !b.codemagicBuildId ? { queue: { position: await this.queuePosition(b) } } : {}),
    };
  }

  private async limitsOf(userId: string, projectId: string) {
    const day = new Date(Date.now() - 86_400_000);
    const game = await this.prisma.iosBuild.count({ where: { projectId, queuedAt: { gt: day } } });
    const mine = await this.prisma.iosBuild.count({ where: { queuedAt: { gt: day }, app: { project: { ownerId: userId } } } });
    return { perGameToday: Math.max(0, BUILDS_PER_GAME_A_DAY - game), perUserToday: Math.max(0, BUILDS_PER_USER_A_DAY - mine) };
  }

  async state(user: User, projectId: string): Promise<IosState> {
    const { app } = await this.guard(user, projectId, false);
    const builds = app ? await this.prisma.iosBuild.findMany({ where: { projectId }, orderBy: { queuedAt: "desc" }, take: 20 }) : [];
    return {
      enabled: this.enabledFor(user),
      app: app ? this.appView(app) : null,
      account: await this.account(user),
      builds: await Promise.all(builds.map((b) => this.buildView(b))),
      limits: await this.limitsOf(user.id, projectId),
    };
  }

  private async bundleFree(bundleId: string, projectId: string) {
    const other = await this.prisma.iosApp.findFirst({ where: { bundleId: { equals: bundleId, mode: "insensitive" }, NOT: { projectId } } });
    if (other) throw new ApiException(409, "name_taken", "Another game on TypePlay already uses this bundle id. Pick another one.");
  }

  async setup(user: User, projectId: string, body: unknown): Promise<IosState> {
    const { project, app } = await this.guard(user, projectId);
    if (app) throw new ApiException(409, "busy", "iOS is already set up for this game.");
    const b = (body ?? {}) as { bundleId?: unknown; appName?: unknown };
    const android = await this.prisma.androidApp.findUnique({ where: { projectId }, select: { packageName: true } });
    const bundleId = typeof b.bundleId === "string" && b.bundleId.trim() ? b.bundleId.trim() : defaultBundleId(project.name, projectId, android?.packageName);
    const appName = typeof b.appName === "string" && b.appName.trim() ? b.appName.trim() : [...project.name.trim()].slice(0, 30).join("").trim() || "My game";
    const problem = bundleIdProblem(bundleId, this.allowTestBundle(user)) ?? appNameProblem(appName);
    if (problem) throw badRequest(problem);
    await this.bundleFree(bundleId, projectId);
    try {
      await this.prisma.iosApp.create({ data: { projectId, bundleId, appName } });
    } catch {
      throw new ApiException(409, "name_taken", "Another game on TypePlay already uses this bundle id. Pick another one.");
    }
    return this.state(user, projectId);
  }

  /** The real proof's own app.typeplay.test.* id: allowed only for ADMIN_EMAILS (Luka's test account). */
  private allowTestBundle(user: User) {
    return config.adminEmails.includes(user.email.toLowerCase());
  }

  async update(user: User, projectId: string, body: unknown): Promise<IosState> {
    const { app } = await this.guardApp(user, projectId);
    const b = (body ?? {}) as { appName?: unknown; bundleId?: unknown; confirmBundleChange?: unknown; version?: unknown };
    const data: Prisma.IosAppUpdateInput = {};
    if (b.appName !== undefined) {
      if (typeof b.appName !== "string") throw badRequest("appName must be text.");
      const p = appNameProblem(b.appName);
      if (p) throw badRequest(p);
      data.appName = b.appName.trim();
    }
    if (b.version !== undefined) {
      if (typeof b.version !== "string") throw badRequest("version must be text.");
      const v = b.version.trim();
      const p = versionProblem(v);
      if (p) throw badRequest(p);
      if (compareVersions(v, app.version) < 0) throw badRequest(`The version only goes up: it is ${app.version} now.`);
      data.version = v;
    }
    if (b.bundleId !== undefined && b.bundleId !== app.bundleId) {
      if (typeof b.bundleId !== "string") throw badRequest("bundleId must be text.");
      const id = b.bundleId.trim();
      const p = bundleIdProblem(id, this.allowTestBundle(user));
      if (p) throw badRequest(p);
      if (app.bundleLockedAt && b.confirmBundleChange !== true) {
        throw new ApiException(409, "busy", "A build of this game is in App Store Connect already: a new bundle id makes a new app there. Send confirmBundleChange to change it anyway.");
      }
      await this.bundleFree(id, projectId);
      Object.assign(data, { bundleId: id, bundleRegisteredAt: null, ascAppId: null, ascAppName: null, bundleLockedAt: null, teamId: null });
    }
    if (Object.keys(data).length) await this.prisma.iosApp.update({ where: { projectId }, data });
    return this.state(user, projectId);
  }

  /** The owner's Apple key, or 409 ios_setup naming the step. */
  private async ascOf(userId: string): Promise<{ row: IosCredential; key: Asc; apple: AscApi }> {
    const { asc } = await this.creds(userId);
    if (!asc) throw new ApiException(409, "ios_setup", "Save your App Store Connect key first (the wizard's key step).");
    const key = this.openAsc(asc);
    return { row: asc, key, apple: this.appleFor(key) };
  }

  async register(user: User, projectId: string): Promise<IosState> {
    const { app } = await this.guardApp(user, projectId);
    const { row, apple } = await this.ascOf(user.id);
    let r;
    try {
      r = await apple.registerBundleId(app.bundleId, `TypePlay ${app.appName}`);
    } catch (e) {
      throw this.appleProblem(e);
    }
    if ("taken" in r) throw new ApiException(409, "name_taken", "Another Apple team already has this bundle id. Pick another one (change it, then register again).");
    const teamId = r.teamId ?? row.teamId;
    await this.prisma.iosApp.update({ where: { projectId }, data: { bundleRegisteredAt: new Date(), teamId } });
    if (teamId && !row.teamId) await this.prisma.iosCredential.update({ where: { userId_kind: { userId: user.id, kind: "asc" } }, data: { teamId } });
    await this.findRecord(app, apple).catch(() => null);
    return this.state(user, projectId);
  }

  private async findRecord(app: IosApp, apple: AscApi): Promise<{ id: string; name: string } | null> {
    const found = await apple.findApp(app.bundleId);
    if (found) {
      await this.prisma.iosApp.update({ where: { projectId: app.projectId }, data: { ascAppId: found.id, ascAppName: found.name } });
      if (config.ios.fake && app.bundleId.includes(".apple7")) FakeApple.apple7.add(found.id);
      if (config.ios.fake && app.bundleId.includes(".invalid")) FakeApple.invalid.add(found.id);
    }
    return found;
  }

  async appRecord(user: User, projectId: string): Promise<IosState> {
    const { app } = await this.guardApp(user, projectId);
    if (!app.bundleRegisteredAt) throw new ApiException(409, "ios_setup", "Register the bundle id at Apple first (the button above).");
    const { apple } = await this.ascOf(user.id);
    let found;
    try {
      found = await this.findRecord(app, apple);
    } catch (e) {
      throw this.appleProblem(e);
    }
    if (!found) {
      throw new ApiException(409, "ios_app_record", `There is no app with the bundle id ${app.bundleId} in App Store Connect yet. Apps → + → New App, pick this bundle id, then try again.`);
    }
    return this.state(user, projectId);
  }

  // --- builds -----------------------------------------------------------------------------------------------------------

  async startBuild(user: User, projectId: string, body: unknown): Promise<IosBuildView> {
    const { project, app } = await this.guardApp(user, projectId);
    const n = typeof (body as { version?: unknown })?.version === "number" ? (body as { version: number }).version : project.currentVersion;
    if (!n) throw notFound("This game has no version to build yet.");
    const version = await this.prisma.version.findUnique({ where: { projectId_n: { projectId, n } } });
    if (!version) throw notFound(`There is no version ${n}.`);
    if (!config.ios.fake && !existsSync(join(projectDir(projectId), ".git"))) throw notFound("This game's files are missing.");
    const run = this.registry.status(projectId);
    if (run === "running" || run === "queued") throw new ApiException(409, "busy", "This game is being changed right now. Build it for iOS when that is done.");
    if (await this.prisma.iosBuild.count({ where: { projectId, status: { in: [...ACTIVE] } } })) throw new ApiException(409, "busy", "A build of this game is already on its way. One at a time.");
    const tenMin = new Date(Date.now() - (config.ios.fake ? 0 : 600_000));
    if (!config.ios.fake && (await this.prisma.iosBuild.count({ where: { projectId, queuedAt: { gt: tenMin } } }))) throw new ApiException(429, "too_many", "One iOS build per game every 10 minutes. Try again in a little while.");
    const limits = await this.limitsOf(user.id, projectId);
    if (!limits.perGameToday) throw new ApiException(429, "too_many", `That's ${BUILDS_PER_GAME_A_DAY} iOS builds of this game today, the daily limit. Try again tomorrow.`);
    if (!limits.perUserToday) throw new ApiException(429, "too_many", `That's ${BUILDS_PER_USER_A_DAY} iOS builds today, the daily limit. Try again tomorrow.`);

    // The accounts: both saved and working (checked again when the last check is a day old).
    const { asc, cm } = await this.creds(user.id);
    if (!asc) throw new ApiException(409, "ios_setup", "Save your App Store Connect key first (the wizard's key step).");
    if (!cm) throw new ApiException(409, "ios_setup", "Connect your Codemagic account first (the wizard's Codemagic step).");
    const stale = (r: IosCredential) => !r.checkOk || !r.checkedAt || Date.now() - r.checkedAt.getTime() > 86_400_000;
    if (stale(asc) && !(await this.recheckAsc(asc))) throw new ApiException(409, "ios_setup", "Your App Store Connect key doesn't work any more: check it in the wizard's key step.");
    if (stale(cm) && !(await this.recheckCodemagic(cm))) throw new ApiException(409, "ios_setup", "Your Codemagic token doesn't work any more: check it in the wizard's Codemagic step.");
    if (!app.bundleRegisteredAt) throw new ApiException(409, "ios_setup", "Register the bundle id at Apple first (the wizard's app step).");
    const key = this.openAsc(asc);
    const apple = this.appleFor(key);
    const record = app.ascAppId ? { id: app.ascAppId } : await this.findRecord(app, apple).catch((e: unknown) => Promise.reject(this.appleProblem(e)));
    if (!record) throw new ApiException(409, "ios_app_record", `Make the app in App Store Connect first: Apps → + → New App, bundle id ${app.bundleId}.`);
    const teamId = app.teamId ?? asc.teamId;
    if (!teamId) throw new ApiException(409, "ios_setup", "Register the bundle id at Apple first: it tells us your team.");
    await this.certificateGate(user.id, teamId, apple);

    let apples = 0;
    try {
      apples = await apple.highestBuildNumber(record.id);
    } catch (e) {
      this.log.warn(`ios ${projectId}: Apple's highest build number unread (${(e as Error).message}); ours only`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const [{ buildNumber }] = await tx.$queryRaw<{ buildNumber: number }[]>`UPDATE "IosApp" SET "buildNumber" = GREATEST("buildNumber", ${apples}) + 1 WHERE "projectId" = ${projectId} RETURNING "buildNumber"`;
      return tx.iosBuild.create({
        data: {
          id: `${projectId}-i${buildNumber}`,
          projectId,
          versionN: n,
          commit: version.commit,
          version: app.version,
          buildNumber,
          builderRef: config.ios.builderRef,
          godotVersion: config.godotVersion,
          step: "Waiting for its turn",
        },
      });
    });
    this.log.log(`ios ${row.id}: queued (v${n}, ${app.version} (${row.buildNumber}))`);
    await this.emit(row);
    void this.pipeline(row.id);
    return this.buildView(row);
  }

  /** Before a build: the team's certificate can be reused, or one more fits under Apple's limit. */
  private async certificateGate(userId: string, teamId: string, apple: AscApi) {
    const cert = await this.prisma.iosCertKey.findUnique({ where: { userId_teamId: { userId, teamId } } });
    if (cert?.certId) return;
    const pem = (await this.certKeyFor(userId, teamId)).pem;
    let certs;
    try {
      certs = await apple.certificates();
    } catch (e) {
      throw this.appleProblem(e);
    }
    const spki = spkiOfPrivatePem(pem);
    const match = apple instanceof FakeApple ? (cert?.source === "own" ? apple.fakeMatch(spki) : null) : (certs.find((c) => c.spki === spki) ?? null);
    if (match) {
      await this.prisma.iosCertKey.update({ where: { userId_teamId: { userId, teamId } }, data: { certId: match.id, expiresAt: match.expiresAt ? new Date(match.expiresAt) : null } });
      return;
    }
    if (certs.length >= config.ios.certMax) throw new ApiException(409, "ios_cert_limit", FAIL.cert_limit);
  }

  async cancelBuild(user: User, projectId: string, bid: string): Promise<IosBuildView> {
    await this.guardApp(user, projectId);
    const row = await this.prisma.iosBuild.findFirst({ where: { id: String(bid ?? "").slice(0, 120), projectId } });
    if (!row) throw notFound("There is no such build.");
    if (row.status === "publishing") throw new ApiException(409, "busy", "Apple already has this upload: it can't be taken back. It shows in TestFlight when processed.");
    if (!(ACTIVE as readonly string[]).includes(row.status)) return this.buildView(row);
    const l = this.local.get(row.id);
    if (l) {
      l.cancelled = true;
      l.handle?.kill();
    }
    if (row.codemagicBuildId) {
      try {
        const token = await this.tokenOf(projectId);
        if (token) await this.builderFor(token).cancel(row.codemagicBuildId);
      } catch (e) {
        this.log.warn(`ios ${row.id}: cancel at Codemagic failed: ${(e as Error).message}`);
      }
    }
    const done = await this.prisma.iosBuild.update({ where: { id: row.id }, data: { status: "cancelled", step: null, finishedAt: new Date() } });
    await this.cleanZip(done);
    await this.emit(done);
    return this.buildView(done);
  }

  private async tokenOf(projectId: string): Promise<string | null> {
    const p = await this.prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
    if (!p) return null;
    const { cm } = await this.creds(p.ownerId);
    return cm ? this.openToken(cm) : null;
  }

  private logFile(id: string) {
    return join(config.dataDir, "logs", `ios-${id}.log`);
  }

  private appendLog(id: string, text: string) {
    try {
      mkdirSync(join(config.dataDir, "logs"), { recursive: true });
      appendFileSync(this.logFile(id), text.endsWith("\n") ? text : `${text}\n`);
    } catch {
      // logs are best effort
    }
  }

  /** The secrets of the build's owner, for masking. */
  private async secretsOf(projectId: string): Promise<string[]> {
    const p = await this.prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
    if (!p) return [];
    const { asc, cm } = await this.creds(p.ownerId);
    const out: string[] = [];
    try {
      if (asc) {
        const k = this.openAsc(asc);
        out.push(k.issuerId, k.keyId, k.p8);
      }
      if (cm) out.push(this.openToken(cm));
    } catch {
      // unreadable: the PEM rule still masks keys
    }
    return out;
  }

  async logText(user: User, projectId: string, bid: string): Promise<string> {
    await this.guardApp(user, projectId, false);
    const row = await this.prisma.iosBuild.findFirst({ where: { id: String(bid ?? "").slice(0, 120), projectId } });
    if (!row) throw notFound("There is no such build.");
    let text = "";
    try {
      text = readFileSync(this.logFile(row.id), "utf8").slice(-200_000);
    } catch {
      text = row.logTail ?? "";
    }
    return maskSecrets(text || "(nothing logged yet)", await this.secretsOf(projectId));
  }

  async ipaLink(user: User, projectId: string, bid: string): Promise<IosLink> {
    await this.guardApp(user, projectId);
    const row = await this.prisma.iosBuild.findFirst({ where: { id: String(bid ?? "").slice(0, 120), projectId } });
    if (!row || !row.hasIpa || !row.codemagicBuildId) throw notFound("This build has no .ipa.");
    const token = await this.tokenOf(projectId);
    if (!token) throw new ApiException(409, "ios_setup", "Connect your Codemagic account again to download the .ipa.");
    let link;
    try {
      link = await this.builderFor(token).ipaLink(row.codemagicBuildId, 600);
    } catch (e) {
      throw this.codemagicProblem(e);
    }
    if (!link) throw new ApiException(410, "gone", "Codemagic no longer keeps this .ipa (it keeps a build's files 30 days). Build again.");
    return link;
  }

  // --- the pipeline -----------------------------------------------------------------------------------------------------

  private async emit(row: IosBuild) {
    this.events.emit(row.projectId, { type: "ios", build: await this.buildView(row) });
  }

  private async set(id: string, data: Prisma.IosBuildUpdateInput): Promise<IosBuild> {
    const row = await this.prisma.iosBuild.update({ where: { id }, data });
    await this.emit(row);
    return row;
  }

  /** `extra`: what a failed remote build still has (its .ipa when only the upload failed, its minutes). */
  private async fail(row: IosBuild, code: IosFailCode, detail?: string, extra: Prisma.IosBuildUpdateInput = {}) {
    const masked = detail ? maskSecrets(detail, await this.secretsOf(row.projectId)) : null;
    if (masked) this.appendLog(row.id, masked);
    const tail = masked ? masked.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "").slice(-4096) : (row.logTail ?? null);
    const done = await this.set(row.id, { status: "failed", failCode: code, failMessage: FAIL[code], logTail: tail, step: null, finishedAt: new Date(), ...extra });
    this.log.warn(`ios ${row.id}: failed ${code}`);
    await this.cleanZip(done);
  }

  private async cleanZip(row: IosBuild) {
    if (!row.zipKey) return;
    try {
      if (row.zipKey.startsWith("ios/")) await r2Delete(row.zipKey, config.android.r2Bucket);
      else rmSync(row.zipKey, { force: true });
    } catch (e) {
      this.log.warn(`ios ${row.id}: zip not deleted: ${(e as Error).message}`);
    }
    await this.prisma.iosBuild.update({ where: { id: row.id }, data: { zipKey: null } });
  }

  /** Our side of one build: export, check, upload, start the cloud Mac. The rest is the tick's polling. */
  private async pipeline(id: string): Promise<void> {
    const local: Local = { cancelled: false, handle: null };
    this.local.set(id, local);
    let release: (() => void) | null = null;
    try {
      let row = await this.prisma.iosBuild.findUnique({ where: { id }, include: { app: { include: { project: true } } } });
      if (!row || row.status !== "queued") return;
      const app = row.app;
      const project = app.project;
      const trigger = config.ios.fake ? fakeTrigger(app.appName) : undefined;
      // One export at a time on this server: wait for the ones before it.
      while ([...this.local.keys()].indexOf(id) > 0 && !local.cancelled) await sleep(500);
      if (local.cancelled || this.stopping) return;
      try {
        release = this.registry.reserve(project.id, "export", BUSY);
      } catch {
        await sleep(5000);
        if (!this.stopping) return this.pipelineRetry(id);
        return;
      }
      row = { ...(await this.set(id, { status: "exporting", step: "Exporting the Xcode project", startedAt: new Date() })), app };
      this.appendLog(id, `== ${new Date().toISOString()} iOS build ${id}: game v${row.versionN} at ${row.commit.slice(0, 10)}, ${app.bundleId} ${row.version} (${row.buildNumber})`);

      let zipPath = "";
      let checks: IosCheckItem[];
      let bytes = 0;
      let sha256 = "";
      if (config.ios.fake) {
        await sleep(config.ios.fakeStepSeconds * 1000);
        if (trigger === "game" || trigger === "check" || trigger === "toolchain") return void (await this.fail(row, trigger, `fake ${trigger} failure`));
        checks = (["bundle", "version", "build", "scripts", "packages", "plist", "encryption", "privacy", "icon"] as const).map((c) => ({ id: c, ok: true, text: `fake check ${c}: ok` }));
      } else {
        const asc = await this.prisma.iosCredential.findUnique({ where: { userId_kind: { userId: project.ownerId, kind: "asc" } } });
        const icon = (await this.iconPng(project, app).catch(() => null)) ?? (await iosPlaceholderIcon());
        local.handle = startIosExport({
          projectId: project.id,
          buildId: id,
          dir: projectDir(project.id),
          commit: row.commit,
          bundleId: app.bundleId,
          version: row.version,
          buildNumber: row.buildNumber,
          appName: app.appName,
          teamId: app.teamId ?? asc?.teamId ?? "",
          orientation: project.orientation === "landscape" ? "landscape" : "portrait",
          icon,
          logFile: this.logFile(id),
        });
        try {
          const r = await local.handle.done;
          ({ zipPath, checks, bytes, sha256 } = r);
        } catch (e) {
          if (local.cancelled) return;
          const code = e instanceof IosExportError ? e.code : "toolchain";
          const failed = (e as { checks?: IosCheckItem[] }).checks;
          if (failed) row = { ...(await this.set(id, { checks: failed as unknown as Prisma.InputJsonValue })), app };
          return void (await this.fail(row, code, (e as Error).message));
        }
      }
      release();
      release = null;
      if (local.cancelled) return;

      // Upload: R2 (the cloud Mac downloads it from a presigned link).
      row = { ...(await this.set(id, { status: "uploading", step: "Sending the project to the cloud Mac", checks: checks as unknown as Prisma.InputJsonValue })), app };
      let link = "";
      if (config.ios.fake) {
        await sleep(config.ios.fakeStepSeconds * 1000);
        if (trigger === "upload") return void (await this.fail(row, "upload", "fake upload failure"));
        link = `https://example.invalid/typeplay-fake/${id}.zip`;
      } else {
        const key = `ios/${project.id}/${id}.zip`;
        let ok = false;
        for (let i = 0; i < 3 && !ok; i++) {
          try {
            await r2Put(key, readFileSync(zipPath), "application/zip", "private, no-store", config.android.r2Bucket);
            ok = true;
          } catch (e) {
            this.appendLog(id, `upload try ${i + 1}: ${(e as Error).message}`);
            await sleep(2000 * (i + 1));
          }
        }
        rmSync(dirname(zipPath), { recursive: true, force: true });
        if (!ok) return void (await this.fail(row, "upload"));
        row = { ...(await this.set(id, { zipKey: key, zipBytes: bytes, zipSha256: sha256 })), app };
        link = r2PresignGet(key, { bucket: config.android.r2Bucket, expiresSec: config.ios.zipLinkSeconds });
      }
      if (local.cancelled) return;

      // The cloud Mac.
      let started: { appId: string; token: string } | null;
      try {
        started = await this.syncSecrets(project.ownerId);
      } catch (e) {
        return void (await this.fail(row, e instanceof CodemagicError && (e.status === 401 || e.status === 403) ? "credentials" : "codemagic", (e as Error).message));
      }
      if (!started) return void (await this.fail(row, "credentials", "the Apple key or the Codemagic token is gone"));
      let remoteId: string;
      try {
        remoteId = await this.builderFor(started.token).start({
          appId: started.appId,
          workflowId: WORKFLOW,
          tag: config.ios.builderRef,
          groups: [GROUP],
          variables: {
            GAME_ZIP_URL: link,
            GAME_ZIP_SHA256: sha256 || "fake",
            BUNDLE_ID: app.bundleId,
            TYPEPLAY_BUILD_ID: id,
            ...(trigger ? { TYPEPLAY_FAKE_FAIL: trigger } : {}),
          },
        });
      } catch (e) {
        if (e instanceof CodemagicError && e.noMinutes) return void (await this.fail(row, "minutes", e.message));
        return void (await this.fail(row, e instanceof CodemagicError && (e.status === 401 || e.status === 403) ? "credentials" : "codemagic", (e as Error).message));
      }
      this.appendLog(id, `Codemagic build ${remoteId} started (app ${started.appId}, ${config.ios.builderRepo}@${config.ios.builderRef})`);
      await this.set(id, { status: "building", step: "Waiting for a Mac", codemagicAppId: started.appId, codemagicBuildId: remoteId, remoteStartedAt: new Date() });
    } catch (e) {
      this.log.error(`ios ${id}: ${(e as Error).stack ?? e}`);
      const row = await this.prisma.iosBuild.findUnique({ where: { id } });
      if (row && (ACTIVE as readonly string[]).includes(row.status) && !row.codemagicBuildId) await this.fail(row, "toolchain", (e as Error).message);
    } finally {
      release?.();
      this.local.delete(id);
    }
  }

  private async pipelineRetry(id: string): Promise<void> {
    this.local.delete(id);
    return this.pipeline(id);
  }

  /** Polls the cloud Mac's builds and Apple's processing. */
  private async tick() {
    if (this.ticking || this.stopping) return;
    this.ticking = true;
    try {
      const remote = await this.prisma.iosBuild.findMany({ where: { status: { in: ["building", "signing", "publishing"] }, codemagicBuildId: { not: null } } });
      for (const row of remote) await this.pollRemote(row).catch((e: unknown) => this.log.warn(`ios ${row.id}: poll: ${(e as Error).message}`));
      const processing = await this.prisma.iosBuild.findMany({ where: { status: "done", testflight: "processing" } });
      for (const row of processing) await this.pollApple(row).catch((e: unknown) => this.log.warn(`ios ${row.id}: TestFlight poll: ${(e as Error).message}`));
    } finally {
      this.ticking = false;
    }
  }

  private failCodeOf(remote: RemoteBuild, text: string): IosFailCode {
    if (remote.status === "timeout") return "timeout";
    if (/agreement/i.test(text)) return "agreement";
    if (/(no|cannot find|could not find) app\b.*bundle|app record/i.test(text)) return "app_record";
    if (/current Distribution certificate|pending certificate request/i.test(text)) return "cert_limit";
    if (/NOT_AUTHORIZED|401|credentials are missing or invalid/i.test(text)) return "credentials";
    if (/ITMS-|altool|App Store Connect|publish/i.test(text) || /Uploading/i.test(remote.step ?? "")) return "publish";
    if (/\bSign\b|provisioning|profile|certificate|keychain/i.test(text)) return "signing";
    return "codemagic";
  }

  private async pollRemote(row: IosBuild) {
    const token = await this.tokenOf(row.projectId);
    if (!token) return this.fail(row, "credentials", "the Codemagic token was removed");
    const builder = this.builderFor(token);
    let remote: RemoteBuild;
    try {
      remote = await builder.status(row.codemagicBuildId!);
    } catch (e) {
      const since = Date.now() - (row.remoteStartedAt?.getTime() ?? Date.now());
      if (e instanceof CodemagicError && (e.status === 401 || e.status === 403)) return this.fail(row, "credentials", e.message);
      if (since > config.ios.remoteTimeoutMin * 60_000) return this.fail(row, "codemagic", "We lost contact with Codemagic; the build may still finish there.");
      return;
    }
    if (remote.status === "finished") {
      const minutes = remote.startedAt && remote.finishedAt ? Math.max(1, Math.ceil((Date.parse(remote.finishedAt) - Date.parse(remote.startedAt)) / 60_000)) : null;
      const done = await this.set(row.id, { status: "done", step: null, finishedAt: new Date(), minutes, hasIpa: !!remote.ipa, testflight: "processing" });
      await this.prisma.iosApp.update({ where: { projectId: row.projectId }, data: { bundleLockedAt: new Date() } }).catch(() => null);
      this.appendLog(row.id, `Codemagic: finished in ${minutes ?? "?"} min; uploaded to App Store Connect`);
      await this.cleanZip(done);
      return;
    }
    if (remote.status === "canceled") {
      const c = await this.set(row.id, { status: "cancelled", step: null, finishedAt: new Date() });
      return this.cleanZip(c);
    }
    if (remote.status === "failed" || remote.status === "timeout") {
      let tail = remote.failure ?? "";
      const failedStep = remote.steps.find((s) => /fail/i.test(s.status));
      if (failedStep) {
        const log = await builder.stepLog(failedStep, 32_768).catch(() => "");
        const errs = log.split(/\r?\n/).filter((l) => /error|ERROR|failed|ITMS-|refused|denied/i.test(l)).slice(-40).join("\n");
        tail = `${tail}\n--- ${failedStep.name} ---\n${errs || log.slice(-3000)}`;
      }
      const minutes = remote.startedAt && remote.finishedAt ? Math.max(1, Math.ceil((Date.parse(remote.finishedAt) - Date.parse(remote.startedAt)) / 60_000)) : null;
      return this.fail(row, this.failCodeOf(remote, tail), tail || `Codemagic: ${remote.raw}`, { hasIpa: !!remote.ipa, minutes });
    }
    if (row.remoteStartedAt && Date.now() - row.remoteStartedAt.getTime() > config.ios.remoteTimeoutMin * 60_000) {
      await builder.cancel(row.codemagicBuildId!).catch(() => null);
      return this.fail(row, "timeout", `stopped after ${config.ios.remoteTimeoutMin} minutes`);
    }
    const status = remote.status === "queued" ? "building" : remote.status;
    const step = remote.step ?? row.step;
    if (status !== row.status || step !== row.step) await this.set(row.id, { status, step });
  }

  private async pollApple(row: IosBuild) {
    const finished = row.finishedAt?.getTime() ?? Date.now();
    const age = Date.now() - finished;
    const last = this.tfPolled.get(row.id) ?? 0;
    const every = config.ios.fake ? 0 : age < 40 * 60_000 ? 120_000 : 600_000;
    if (Date.now() - last < every) return;
    this.tfPolled.set(row.id, Date.now());
    if (!config.ios.fake && age > 4 * 3_600_000) return void this.tfPolled.delete(row.id);
    const app = await this.prisma.iosApp.findUnique({ where: { projectId: row.projectId }, include: { project: { select: { ownerId: true } } } });
    if (!app?.ascAppId) return;
    const asc = await this.prisma.iosCredential.findUnique({ where: { userId_kind: { userId: app.project.ownerId, kind: "asc" } } });
    if (!asc) return;
    const s = await this.appleFor(this.openAsc(asc)).buildState(app.ascAppId, row.buildNumber);
    if (!s || s.state === "processing") return;
    this.tfPolled.delete(row.id);
    await this.set(row.id, s.state === "ready" ? { testflight: "ready", ascBuildId: s.id } : { testflight: "invalid", ascBuildId: s.id, failMessage: s.reason ?? "Apple refused the build after processing." });
  }

  // --- the App Store wizard -----------------------------------------------------------------------------------------------

  private appStoreDir(projectId: string) {
    return join(config.dataDir, "appstore", projectId);
  }

  private async iconPng(project: Project, app: IosApp): Promise<Buffer | null> {
    void app;
    const version = project.currentVersion ? await this.prisma.version.findUnique({ where: { projectId_n: { projectId: project.id, n: project.currentVersion } }, select: { buildId: true } }) : null;
    const android = await this.prisma.androidApp.findUnique({ where: { projectId: project.id } });
    const source = this.android.iconFor((android ?? { iconPng: null }) as AndroidApp, projectDir(project.id), version?.buildId ?? "", project.ownerIconPng);
    if (!source) return null;
    return iosIcon(source.png);
  }

  private shotsOf(projectId: string, setId: string | null): { name: string; width: number; height: number; bytes: number; alpha: boolean }[] {
    if (!setId) return [];
    const dir = join(this.appStoreDir(projectId), setId);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => /^shot-(10|[1-9])\.png$/.test(f))
      .sort((a, b) => Number(a.slice(5, -4)) - Number(b.slice(5, -4)))
      .map((name) => {
        const data = readFileSync(join(dir, name));
        return { name, width: data.readUInt32BE(16), height: data.readUInt32BE(20), bytes: data.length, alpha: data[25] === 6 || data[25] === 4 };
      });
  }

  private notesControls(projectId: string): string | null {
    try {
      const notes = readGameFile(projectDir(projectId), "NOTES.md", 256 << 10).toString("utf8");
      const m = /^#+\s*Controls\s*\n([\s\S]*?)(\n#+\s|$)/im.exec(notes);
      return m ? m[1].replace(/^[-*]\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 400) || null : null;
    } catch {
      return null;
    }
  }

  async appStore(user: User, projectId: string): Promise<AppStoreState> {
    const { project, app } = await this.guardApp(user, projectId, false);
    const listing = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
    const progress = listing ? readProgress(listing.progress) : emptyProgress();
    const genre = (project.genre ?? project.pickedGenre ?? null) as Genre | null;
    const draft = draftsFor({
      name: app.appName,
      pitch: project.ownerPitch ?? project.pitch ?? null,
      genre,
      controls: this.notesControls(projectId),
      libraryFiles: existsSync(join(projectDir(projectId), "assets", "library")),
      developer: progress.listing.developer,
      email: progress.listing.email,
      year: new Date().getFullYear(),
    });
    const builds = await this.prisma.iosBuild.findMany({ where: { projectId }, orderBy: { queuedAt: "desc" }, take: 20 });
    const current = builds.find((b) => b.versionN === project.currentVersion) ?? null;
    const older = current ? null : (builds.find((b) => b.status === "done") ?? null);
    const icon = await this.iconPng(project, app).catch(() => null);
    const shots = this.shotsOf(projectId, listing?.setId ?? null);
    const account = await this.account(user);
    const appView = this.appView(app);
    const privacyPage = config.play.privacyPages ? { url: `${config.siteUrl}/privacy/${projectId}`, live: progress.listing.hostedPrivacy && !!progress.listing.developer && !!progress.listing.email } : null;
    const facts: WizardFacts = {
      app: appView,
      account,
      build: current ? await this.buildView(current) : null,
      olderBuild: older ? await this.buildView(older) : null,
      progress,
      draft,
      shots,
      icon: icon ? { width: 1024, height: 1024, alpha: false } : null,
      privacyHosted: !!privacyPage,
    };
    const checks = checksOf(facts);
    const toPicture = (s: (typeof shots)[number]): AppStorePicture => ({ name: s.name, kind: "shot", width: s.width, height: s.height, bytes: s.bytes, format: "png", alpha: s.alpha });
    const picked = progress.shots ? [...progress.shots.map((n) => shots.find((s) => s.name === n)).filter((s) => !!s), ...shots.filter((s) => !progress.shots!.includes(s.name))] : shots;
    const day = Date.now() - 86_400_000;
    const assets: AppStoreAssets = {
      status: this.pictures.has(projectId) ? "making" : (listing?.setStatus ?? "none"),
      versionN: listing?.setVersionN ?? null,
      orientation: (listing?.setOrientation as AppStoreAssets["orientation"]) ?? null,
      icon: icon ? { name: "icon.png", kind: "icon", width: 1024, height: 1024, bytes: icon.length, format: "png", alpha: false } : null,
      shots: picked.map(toPicture),
      madeAt: listing?.setMadeAt?.toISOString() ?? null,
      ...(listing?.setFailMessage ? { failMessage: listing.setFailMessage } : {}),
      leftToday: Math.max(0, 6 - (listing?.setStarts ?? []).filter((d) => d.getTime() > day).length),
    };
    return {
      app: appView,
      account,
      currentVersion: project.currentVersion ?? 0,
      build: facts.build,
      olderBuild: facts.olderBuild,
      steps: stepsOf(facts, checks),
      progress,
      draft,
      assets,
      rating: ratingFor(genre),
      checks,
      links: {
        app: app.ascAppId ? `https://appstoreconnect.apple.com/apps/${app.ascAppId}/distribution` : null,
        testflight: app.ascAppId ? `https://appstoreconnect.apple.com/apps/${app.ascAppId}/testflight/ios` : null,
      },
      genre,
      privacyPage,
    };
  }

  async updateAppStore(user: User, projectId: string, body: unknown): Promise<AppStoreState> {
    await this.guardApp(user, projectId);
    const row = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
    let next;
    try {
      next = applyPatch(row ? readProgress(row.progress) : emptyProgress(), body as never);
    } catch (e) {
      if (e instanceof FieldError) throw badRequest(e.message);
      throw e;
    }
    const json = next as unknown as Prisma.InputJsonValue;
    await this.prisma.appStoreListing.upsert({ where: { projectId }, create: { projectId, progress: json }, update: { progress: json } });
    return this.appStore(user, projectId);
  }

  /** The iPhone screenshots of the current version (fake: coloured pictures of the exact size; real: the store job). */
  async startPictures(user: User, projectId: string): Promise<AppStoreState> {
    const { project } = await this.guardApp(user, projectId);
    if (this.pictures.has(projectId) || this.registry.status(projectId) !== "idle") throw new ApiException(409, "busy", "This game is busy right now (a build or another set of pictures). Try again in a minute.");
    const listing = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
    const day = Date.now() - 86_400_000;
    const starts = (listing?.setStarts ?? []).filter((d) => d.getTime() > day);
    if (starts.length >= 6) throw new ApiException(429, "too_many", "That's 6 sets of pictures of this game today. Try again tomorrow.");
    const version = project.currentVersion ? await this.prisma.version.findUnique({ where: { projectId_n: { projectId, n: project.currentVersion } } }) : null;
    if (!version) throw notFound("This game has no version to take pictures of yet.");
    const setId = randomBytes(6).toString("hex");
    const orientation = project.orientation === "landscape" ? "landscape" : "portrait";
    const base = { setStatus: "making" as const, makingId: setId, makingAt: new Date(), setStarts: [...starts, new Date()] };
    await this.prisma.appStoreListing.upsert({ where: { projectId }, create: { projectId, progress: emptyProgress() as unknown as Prisma.InputJsonValue, ...base }, update: base });
    this.pictures.add(projectId);
    this.events.emit(projectId, { type: "appstore" });
    void this.makePictures(projectId, setId, version.n, version.commit, orientation, project);
    return this.appStore(user, projectId);
  }

  private async makePictures(projectId: string, setId: string, versionN: number, commit: string, orientation: "portrait" | "landscape", project: Project) {
    const dir = join(this.appStoreDir(projectId), setId);
    try {
      mkdirSync(dir, { recursive: true });
      const size = SHOT[orientation];
      if (config.ios.fake) {
        await sleep(config.ios.fakeStepSeconds * 1000);
        for (let i = 1; i <= 3; i++) writeFileSync(join(dir, `shot-${i}.png`), await fakePicture(size.width, size.height, "png", i));
      } else {
        await iosShots({ projectId, setId, out: dir, commit, orientation, name: [...project.name.trim()].slice(0, 30).join("").trim() || "Game", genre: (project.genre ?? project.pickedGenre ?? null) as Genre | null, size });
      }
      const old = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
      await this.prisma.appStoreListing.update({
        where: { projectId },
        data: { setStatus: "done", makingId: null, makingAt: null, setId, setVersionN: versionN, setCommit: commit, setOrientation: orientation, setMadeAt: new Date(), setFailMessage: null },
      });
      if (old?.setId && old.setId !== setId) rmSync(join(this.appStoreDir(projectId), old.setId), { recursive: true, force: true });
    } catch (e) {
      this.log.warn(`ios ${projectId}: pictures failed: ${(e as Error).message}`);
      rmSync(dir, { recursive: true, force: true });
      await this.prisma.appStoreListing.update({
        where: { projectId },
        data: { setStatus: "failed", makingId: null, makingAt: null, setFailMessage: "The pictures couldn't be made this time. Try again in a minute; if it keeps failing, write to hello@typeplay.app." },
      }).catch(() => null);
    } finally {
      this.pictures.delete(projectId);
      this.events.emit(projectId, { type: "appstore" });
    }
  }

  async file(user: User, projectId: string, name: string): Promise<{ data: Buffer; mime: string; filename: string }> {
    const { project, app } = await this.guardApp(user, projectId, false);
    if (name === "icon.png") {
      const icon = await this.iconPng(project, app).catch(() => null);
      if (!icon) throw notFound("The game has no picture for its icon yet.");
      return { data: icon, mime: "image/png", filename: "icon.png" };
    }
    if (!/^shot-(10|[1-9])\.png$/.test(name)) throw notFound();
    const listing = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
    const f = listing?.setId ? join(this.appStoreDir(projectId), listing.setId, name) : "";
    if (!f || !existsSync(f)) throw notFound();
    return { data: readFileSync(f), mime: "image/png", filename: name };
  }

  async listingZip(user: User, projectId: string): Promise<{ filename: string; data: Buffer }> {
    const s = await this.appStore(user, projectId);
    const { project, app } = await this.guardApp(user, projectId);
    const l = s.progress.listing;
    const v = <K extends keyof typeof s.draft & keyof typeof l>(k: K) => (l[k] ?? s.draft[k]) as string;
    const entries = [] as { name: string; data: Buffer }[];
    const icon = await this.iconPng(project, app).catch(() => null);
    if (icon) entries.push({ name: "icon-1024.png", data: icon });
    const listing = await this.prisma.appStoreListing.findUnique({ where: { projectId } });
    for (const p of s.assets.shots.slice(0, 10)) {
      if (s.progress.shots && !s.progress.shots.includes(p.name)) continue;
      const f = listing?.setId ? join(this.appStoreDir(projectId), listing.setId, p.name) : "";
      if (f && existsSync(f)) entries.push({ name: `screenshots/${p.name}`, data: readFileSync(f) });
    }
    const text = (n: string, t: string) => entries.push({ name: n, data: Buffer.from(`${t}\n`, "utf8") });
    text("name.txt", v("name"));
    text("subtitle.txt", v("subtitle"));
    text("promotional-text.txt", v("promo"));
    text("description.txt", v("description"));
    text("keywords.txt", v("keywords"));
    text("review-notes.txt", v("reviewNotes"));
    text("privacy-policy.txt", s.draft.privacy);
    text(
      "README.txt",
      [
        `${v("name")}: your App Store listing, made by TypePlay. App Store Connect → your app, then in this order:`,
        ...CONSOLE_STEPS.map((c, i) => `${i + 1}. ${c}`),
        "",
        `Bundle id: ${app.bundleId}. Category: ${l.category ?? s.draft.category}. Copyright: ${s.draft.copyright}.`,
        `Content rights: ${s.draft.thirdPartyContent ? "Yes, it contains third-party content (CC0 files), and I have the rights." : "No, it does not contain third-party content."}`,
        `Age rating, likely ${s.rating.likely}: ${s.rating.answers.map((a) => `${a.question}: ${a.answer}`).join("; ")}.`,
        "App Privacy: Data Not Collected (true for a game made on TypePlay with no online features).",
        "Export compliance is answered by the build (it uses no non-exempt encryption).",
      ].join("\n"),
    );
    return { filename: `${fileSlug(app.appName)}-app-store.zip`, data: zip(entries) };
  }

  // --- the account and the game going away --------------------------------------------------------------------------------

  async exportFor(projectId: string): Promise<{ bundleId: string; appRecordId: string | null; builds: IosBuildView[] } | null> {
    const app = await this.prisma.iosApp.findUnique({ where: { projectId } });
    if (!app) return null;
    const builds = await this.prisma.iosBuild.findMany({ where: { projectId }, orderBy: { queuedAt: "desc" } });
    return { bundleId: app.bundleId, appRecordId: app.ascAppId, builds: await Promise.all(builds.map((b) => this.buildView(b))) };
  }

  async accountExport(userId: string): Promise<AccountExport["ios"] | undefined> {
    const { asc, cm } = await this.creds(userId);
    if (!asc && !cm) return undefined;
    const own = await this.prisma.iosCertKey.findFirst({ where: { userId, source: "own" } });
    return { ascKeyEndsIn: asc?.endsIn ?? null, codemagicEndsIn: cm?.endsIn ?? null, certificateSource: asc ? (own ? "own" : "ours") : null };
  }

  /** A game is deleted: its builds stop (here and on Codemagic), its zips and pictures go; the rows cascade. */
  async removeProject(projectId: string) {
    const rows = await this.prisma.iosBuild.findMany({ where: { projectId, status: { in: [...ACTIVE] } } });
    for (const row of rows) {
      const l = this.local.get(row.id);
      if (l) {
        l.cancelled = true;
        l.handle?.kill();
      }
      if (row.codemagicBuildId) {
        const token = await this.tokenOf(projectId).catch(() => null);
        if (token) await this.builderFor(token).cancel(row.codemagicBuildId).catch(() => null);
      }
      await this.cleanZip(row).catch(() => null);
    }
    rmSync(this.appStoreDir(projectId), { recursive: true, force: true });
  }

  /** The account is deleted: TypePlay's builder app leaves the owner's Codemagic account while the token works; rows cascade. */
  async forgetUser(userId: string) {
    await this.forgetCodemagic(userId).catch((e: unknown) => this.log.warn(`ios ${userId}: ${(e as Error).message}`));
  }

  /** The /health numbers. */
  async health(): Promise<{ enabled: boolean; exporting: number; remote: number }> {
    if (!this.on) return { enabled: false, exporting: 0, remote: 0 };
    const remote = await this.prisma.iosBuild.count({ where: { status: { in: ["building", "signing", "publishing"] } } });
    return { enabled: true, exporting: this.local.size, remote };
  }
}

/** The SHA-256 of a file, streamed in one read (the zips are at most a few hundred MB). */
export function sha256File(path: string): { sha256: string; bytes: number } {
  const data = readFileSync(path);
  return { sha256: createHash("sha256").update(data).digest("hex"), bytes: statSync(path).size };
}
