// The API (apps/server), per the contract in packages/shared. Every call sends the sign-in token;
// errors arrive as ApiError and are shown by their plain `message`.
import type {
  AccountEvent,
  AndroidBuild,
  AndroidLink,
  AndroidState,
  ApiError,
  AppStoreState,
  Attachment,
  ApiErrorCode,
  BetaCodeResult,
  BillingInfo,
  CheckoutBody,
  CheckoutStatus,
  CreateProjectBody,
  Effort,
  Estimate,
  FeedbackBody,
  GameAssets,
  GamePeople,
  Invitation,
  IosAccountState,
  IosBuild,
  IosLink,
  IosState,
  InviteBody,
  InviteLink,
  Me,
  ModelChoice,
  PlanChangeBody,
  PlanChangePreview,
  PlayState,
  PortalLinks,
  Project,
  ProjectSummary,
  PushSubscriptionBody,
  RunEvent,
  SaveAscKeyBody,
  SaveCodemagicBody,
  SaveIosCertificateBody,
  SendMessageBody,
  SetupAndroidBody,
  SetupIosBody,
  SharedGame,
  StartAndroidBuildBody,
  StartIosBuildBody,
  SteamState,
  TuneRequest,
  TuneResult,
  TuningView,
  UpdateAndroidBody,
  UpdateAppStoreBody,
  UpdateIosBody,
  UpdateMeBody,
  UpdatePlayBody,
  UpdateProjectBody,
  UpdateSteamBody,
  UsagePage,
  WaitlistState,
} from "@typeplay/shared";
import type {
  AdminGallery,
  AdminGalleryAction,
  AdminGame,
  AdminGameRow,
  AdminIssues,
  AdminMarketing,
  AdminOverview,
  AdminUser,
  AdminUserRow,
  GalleryAsk,
} from "@typeplay/shared";
import { app } from "@/content/app";
import { accessToken, markUninvited } from "./session";

export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode | "offline",
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const OFFLINE = "We can't reach TypePlay right now. Check your connection and try again.";
const SIGNED_OUT = "Please sign in again.";
/** No sign-in token on this device right now (the session's refresh failed, or signed out): status 0,
 * a local condition, unlike a 401 the API answered. Only the latter signs the user out (session.ts). */
const noToken = () => new ApiFailure("unauthorized", SIGNED_OUT, 0);

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Sends the request with the sign-in token; a non-2xx answer becomes an ApiFailure. `file`: a file sent as it is (a
 * picture's upload), instead of a JSON body. */
async function send(path: string, init: { method?: Method; body?: unknown; file?: Blob; keepalive?: boolean } = {}): Promise<Response> {
  const token = await accessToken();
  if (!token) throw noToken();
  let res: Response;
  try {
    res = await fetch(app.apiOrigin + path, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.file ? { "Content-Type": init.file.type || "application/octet-stream" } : init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.file ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      cache: "no-store",
      // A save sent as the page goes away (the Play wizard's last typed words) outlives the page.
      keepalive: init.keepalive,
    });
  } catch {
    throw new ApiFailure("offline", OFFLINE, 0);
  }
  if (!res.ok) {
    let body: Partial<ApiError> = {};
    try {
      body = (await res.json()) as ApiError;
    } catch {
      /* not JSON: a proxy or a crash */
    }
    // The closed beta: this account isn't invited. Whatever asked, the app's pages show the closed-beta screen now.
    if (body.error === "invite_only") void markUninvited();
    throw new ApiFailure(
      body.error ?? (res.status === 401 ? "unauthorized" : "server_error"),
      body.message ?? "Something went wrong on our side. Please try again.",
      res.status,
    );
  }
  return res;
}

async function call<T>(path: string, init: { method?: Method; body?: unknown; file?: Blob; keepalive?: boolean } = {}): Promise<T> {
  return (await (await send(path, init)).json()) as T;
}

/** A file the API sends as a download (Content-Disposition names it). */
async function file(path: string, fallbackName: string): Promise<{ blob: Blob; name: string }> {
  const res = await send(path);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  try {
    return { blob: await res.blob(), name };
  } catch {
    throw new ApiFailure("offline", OFFLINE, 0); // the connection dropped mid-download
  }
}

/** A picture the API sends (the sign-in header is why it isn't an <img src>). */
async function picture(path: string): Promise<Blob> {
  const res = await send(path);
  try {
    return await res.blob();
  } catch {
    throw new ApiFailure("offline", OFFLINE, 0); // the connection dropped mid-download
  }
}

/** A text the API sends (an iOS build's log). */
async function text(path: string): Promise<string> {
  const res = await send(path);
  try {
    return await res.text();
  } catch {
    throw new ApiFailure("offline", OFFLINE, 0); // the connection dropped mid-download
  }
}

const id = (projectId: string) => encodeURIComponent(projectId);

export const api = {
  me: () => call<Me>("/me"),
  /** The gallery questions TypePlay asked this account's owner (components/app/GalleryAsks.tsx), and the answer. */
  galleryAsks: () => call<GalleryAsk[]>("/me/gallery-asks"),
  answerGalleryAsk: (projectId: string, allow: boolean) => call<{ ok: true; listed: boolean }>(`/me/gallery-asks/${id(projectId)}`, { method: "POST", body: { allow } }),
  /** Where the account came from (lib/source.ts): kept once, within a day of sign-up. */
  source: (source: string) => call<{ ok: true }>("/me/source", { method: "POST", body: { source } }),
  /** The admin panel (/admin; ADMIN_EMAILS only: anyone else gets 403 admin_only). */
  admin: {
    me: () => call<{ email: string }>("/admin/me"),
    overview: () => call<AdminOverview>("/admin/overview"),
    users: (q: string) => call<AdminUserRow[]>(`/admin/users?q=${encodeURIComponent(q)}`),
    user: (userId: string) => call<AdminUser>(`/admin/users/${encodeURIComponent(userId)}`),
    games: (f: { q: string; state: string; genre: string; owner: string }) => call<AdminGameRow[]>(`/admin/games?${new URLSearchParams(f)}`),
    game: (projectId: string) => call<AdminGame>(`/admin/games/${id(projectId)}`),
    gallery: () => call<AdminGallery>("/admin/gallery"),
    galleryAct: (projectId: string, action: AdminGalleryAction) => call<AdminGallery>(`/admin/gallery/${id(projectId)}`, { method: "POST", body: { action } }),
    issues: () => call<AdminIssues>("/admin/issues"),
    marketing: () => call<AdminMarketing>("/admin/marketing"),
  },
  updateMe: (body: UpdateMeBody) => call<Me>("/me", { method: "PATCH", body }),
  projects: () => call<ProjectSummary[]>("/projects"),
  project: (projectId: string) => call<Project>(`/projects/${id(projectId)}`),
  create: (body: CreateProjectBody) => call<Project>("/projects", { method: "POST", body }),
  send: (projectId: string, body: SendMessageBody) =>
    call<Project>(`/projects/${id(projectId)}/messages`, { method: "POST", body }),
  restore: (projectId: string, n: number) => call<Project>(`/projects/${id(projectId)}/restore`, { method: "POST", body: { n } }),
  cancel: (projectId: string) => call<Project>(`/projects/${id(projectId)}/cancel`, { method: "POST" }),
  /** `game`: a message to someone else's game (pair developing): the numbers by its owner's plan, who pays. */
  estimate: (kind: "new" | "edit", model: ModelChoice, effort: Effort = "medium", game?: string) =>
    call<Estimate>(`/estimate?kind=${kind}&model=${model}${effort === "medium" ? "" : `&effort=${effort}`}${game ? `&game=${id(game)}` : ""}`),
  /** Rename, share or unshare. */
  update: (projectId: string, body: UpdateProjectBody) => call<Project>(`/projects/${id(projectId)}`, { method: "PATCH", body }),
  remove: (projectId: string) => call<{ ok: true }>(`/projects/${id(projectId)}`, { method: "DELETE" }),
  usage: (cursor?: string | null, limit = 25) =>
    call<UsagePage>(`/me/usage?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
  /** "Download my data": the account, its games and messages, the credit history (a .json file). */
  exportData: () => file("/me/export", "typeplay-data.json"),
  closeAccount: () => call<{ ok: true }>("/me", { method: "DELETE", body: { confirm: "DELETE" } }),
  /** "Send feedback" (beta 1): 429 too_many after 10 a day. */
  feedback: (body: FeedbackBody) => call<{ id: string }>("/feedback", { method: "POST", body }),
  /** A beta code from the closed-beta page (the one call an uninvited account may make): 403 code_wrong, 429 too_many. */
  betaCode: (code: string) => call<BetaCodeResult>("/beta/code", { method: "POST", body: { code } }),
  /** The closed beta's waitlist (2026-11-19): "Tell me when it opens", an uninvited account's too. 400 when it gets in
   * already, 429 too_many past 10 changes an hour. */
  waitlist: {
    state: () => call<WaitlistState>("/beta/waitlist"),
    join: () => call<WaitlistState>("/beta/waitlist", { method: "POST" }),
    leave: () => call<WaitlistState>("/beta/waitlist", { method: "DELETE" }),
  },
  /** Pictures for a message (2026-11-04): each uploaded as it is attached (400 with the sentence that says why one isn't
   * taken), taken back before sending, and fetched for the chat (their owner only). */
  pictures: {
    upload: (file: Blob) => call<Attachment>("/attachments", { method: "POST", file }),
    remove: (id: string) => call<{ ok: true }>(`/attachments/${encodeURIComponent(id)}`, { method: "DELETE" }),
    thumb: (id: string) => picture(`/attachments/${encodeURIComponent(id)}/thumb`),
    full: (id: string) => picture(`/attachments/${encodeURIComponent(id)}`),
  },
  /** The game's icon (2026-12-04; owner only, a member gets 403 owner_only): the owner's own picture (PNG, JPEG or WebP up
   * to 8 MB, sent as it is; the API cuts it square, 1024 PNG, metadata dropped), and back to the build's. */
  icon: {
    set: (projectId: string, file: Blob) => call<ProjectSummary>(`/projects/${id(projectId)}/icon`, { method: "PUT", file }),
    remove: (projectId: string) => call<ProjectSummary>(`/projects/${id(projectId)}/icon`, { method: "DELETE" }),
  },
  /** The Assets tab (2026-11-04): a version's list, and each asset's file (Download), picture and thumbnail (owner only). */
  assets: {
    list: (projectId: string, buildId: string) => call<GameAssets>(`/projects/${id(projectId)}/assets/${encodeURIComponent(buildId)}`),
    file: (projectId: string, buildId: string, assetId: string, fallbackName: string) =>
      file(`/projects/${id(projectId)}/assets/${encodeURIComponent(buildId)}/${encodeURIComponent(assetId)}`, fallbackName),
    picture: (projectId: string, buildId: string, assetId: string) =>
      picture(`/projects/${id(projectId)}/assets/${encodeURIComponent(buildId)}/${encodeURIComponent(assetId)}/picture`),
    thumb: (projectId: string, buildId: string, assetId: string) =>
      picture(`/projects/${id(projectId)}/assets/${encodeURIComponent(buildId)}/${encodeURIComponent(assetId)}/thumb`),
  },
  /** The Tune panel (2026-11-22): the current version's numbers, and keeping some (a new version made with no AI and no
   * credits; 409 busy while a build, restore, Android build or another save of the game goes on). */
  tuning: {
    get: (projectId: string) => call<TuningView>(`/projects/${id(projectId)}/tuning`),
    keep: (projectId: string, values: Record<string, number>) =>
      call<TuneResult>(`/projects/${id(projectId)}/tuning`, { method: "PUT", body: { values } satisfies TuneRequest }),
  },
  /** Pair developing (2026-11-04): a game's people and invitations (the owner), leaving one (a member), the games shared
   * with you, and your invitations. */
  people: {
    of: (projectId: string) => call<GamePeople>(`/projects/${id(projectId)}/people`),
    invite: (projectId: string, email: string) => call<InviteLink>(`/projects/${id(projectId)}/invites`, { method: "POST", body: { email } satisfies InviteBody }),
    newLink: (projectId: string, inviteId: string) => call<InviteLink>(`/projects/${id(projectId)}/invites/${encodeURIComponent(inviteId)}/link`, { method: "POST" }),
    takeBack: (projectId: string, inviteId: string) => call<{ ok: true }>(`/projects/${id(projectId)}/invites/${encodeURIComponent(inviteId)}`, { method: "DELETE" }),
    remove: (projectId: string, userId: string) => call<{ ok: true }>(`/projects/${id(projectId)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
    leave: (projectId: string) => call<{ ok: true }>(`/projects/${id(projectId)}/leave`, { method: "POST" }),
    shared: () => call<SharedGame[]>("/shared"),
    invitations: () => call<Invitation[]>("/invites"),
    byLink: (token: string) => call<Invitation>(`/invites/link/${encodeURIComponent(token)}`),
    accept: (inviteId: string) => call<{ projectId: string }>(`/invites/${encodeURIComponent(inviteId)}/accept`, { method: "POST" }),
    decline: (inviteId: string) => call<{ ok: true }>(`/invites/${encodeURIComponent(inviteId)}/decline`, { method: "POST" }),
  },
  /** Notifications (2026-10-29): this device on (its browser's subscription) or off (its address). */
  push: {
    on: (body: PushSubscriptionBody) => call<{ ok: true }>("/me/push", { method: "POST", body }),
    off: (endpoint: string) => call<{ ok: true }>("/me/push", { method: "DELETE", body: { endpoint } }),
  },

  // Plan and billing (payments part 3). 503 billing_off when payments are off for this user.
  billing: () => call<BillingInfo>("/billing"),
  /** A Paddle transaction for the overlay (components/app/Paddle.tsx opens it). */
  checkout: (body: CheckoutBody) => call<{ transactionId: string }>("/billing/checkout", { method: "POST", body }),
  checkoutStatus: (transactionId: string) => call<CheckoutStatus>(`/billing/checkout/${encodeURIComponent(transactionId)}`),
  /** No webhook yet: the API asks Paddle itself and adds the credits. */
  verifyCheckout: (transactionId: string) => call<CheckoutStatus>(`/billing/checkout/${encodeURIComponent(transactionId)}/verify`, { method: "POST" }),
  planChangePreview: (plan: PlanChangeBody["plan"]) => call<PlanChangePreview>(`/billing/plan-change?plan=${plan}`),
  planChange: (body: PlanChangeBody) => call<PlanChangePreview>("/billing/plan-change", { method: "POST", body }),
  undoPlanChange: () => call<{ ok: true }>("/billing/plan-change", { method: "DELETE" }),
  cancelPlan: () => call<{ cancelsAt: string | null }>("/billing/cancel", { method: "POST" }),
  keepPlan: () => call<{ ok: true }>("/billing/cancel", { method: "DELETE" }),
  /** Fresh links into Paddle's customer portal (they expire, so one call per click). */
  portal: () => call<PortalLinks>("/billing/portal", { method: "POST" }),

  // Android export (package 7; the contract's "Android export" block). Paid plans only: 403 plan_no_export.
  android: {
    state: (projectId: string) => call<AndroidState>(`/projects/${id(projectId)}/android`),
    /** Makes the game's identity and its upload key. */
    setup: (projectId: string, body: SetupAndroidBody) => call<AndroidState>(`/projects/${id(projectId)}/android`, { method: "POST", body }),
    update: (projectId: string, body: UpdateAndroidBody) => call<AndroidState>(`/projects/${id(projectId)}/android`, { method: "PATCH", body }),
    /** Queues a build (202); its progress arrives on the project's event stream as { type: "android" }. */
    build: (projectId: string, body: StartAndroidBuildBody) => call<AndroidBuild>(`/projects/${id(projectId)}/android/builds`, { method: "POST", body }),
    cancel: (projectId: string, buildId: string) =>
      call<AndroidBuild>(`/projects/${id(projectId)}/android/builds/${encodeURIComponent(buildId)}/cancel`, { method: "POST" }),
    /** The signed file (Content-Disposition names it <slug>-v<build>.apk|aab). */
    download: (projectId: string, buildId: string, fallbackName: string) =>
      file(`/projects/${id(projectId)}/android/builds/${encodeURIComponent(buildId)}/download`, fallbackName),
    /** The app's icon picture: the PNG the user uploaded, else the game's start screen (404 without Android setup). */
    icon: (projectId: string) => picture(`/projects/${id(projectId)}/android/icon`),
    /** A no-sign-in link for the phone, good for 10 minutes (always the short /android/dl/<token>, so it fits a QR code). */
    link: (projectId: string, buildId: string) => call<AndroidLink>(`/projects/${id(projectId)}/android/builds/${encodeURIComponent(buildId)}/link`, { method: "POST" }),
    /** The upload key as a .zip (the key file and a README with its password); 5 a day. */
    keyZip: (projectId: string) => file(`/projects/${id(projectId)}/android/key`, "upload-key.zip"),
  },

  // The Google Play publish wizard (2026-11-22; the contract's "The Google Play publish wizard" block). Owner only, paid
  // plans (403 plan_no_export), after Android setup (404 before); no credits.
  play: {
    state: (projectId: string) => call<PlayState>(`/projects/${id(projectId)}/play`),
    /** Any part of the progress; objects merge one level deep. `keepalive`: sent as the page goes away. */
    update: (projectId: string, body: UpdatePlayBody, opts: { keepalive?: boolean } = {}) =>
      call<PlayState>(`/projects/${id(projectId)}/play`, { method: "PATCH", body, keepalive: opts.keepalive }),
    /** Starts the feature graphic and screenshots of the current version (202, about a minute); the end comes as { type: "play" }. */
    pictures: (projectId: string) => call<PlayState>(`/projects/${id(projectId)}/play/pictures`, { method: "POST" }),
    /** One store picture (icon.png, feature.jpg, shot-N.png), fetched with the sign-in header. */
    file: (projectId: string, name: string) => picture(`/projects/${id(projectId)}/play/files/${encodeURIComponent(name)}`),
    /** The icon, the feature graphic, the picked screenshots and the texts in one .zip (never the key). */
    zip: (projectId: string) => file(`/projects/${id(projectId)}/play/listing.zip`, "listing.zip"),
  },

  // iOS export to TestFlight (2026-12-14; the contract's "iOS export to TestFlight and the App Store wizard" block). Owner
  // only, paid plans (403 plan_no_export), 503 ios_off while the server's IOS_EXPORT is off; no credits. A key or token
  // goes one way: sent once in a PUT body, never stored in the browser, never sent back (only its last 4 characters).
  ios: {
    /** The owner's Apple key, Codemagic token and certificate, as the site may see them (shared by all their games). */
    account: () => call<IosAccountState>("/me/ios"),
    /** Apple is asked first (read-only calls); saved only when it works (400 in one sentence, 409 ios_agreement). */
    saveKey: (body: SaveAscKeyBody) => call<IosAccountState>("/me/ios/asc-key", { method: "PUT", body }),
    checkKey: () => call<IosAccountState>("/me/ios/asc-key/check", { method: "POST" }),
    forgetKey: () => call<IosAccountState>("/me/ios/asc-key", { method: "DELETE" }),
    /** Codemagic is asked first, then TypePlay's builder app is added to that account (once). */
    saveCodemagic: (body: SaveCodemagicBody) => call<IosAccountState>("/me/ios/codemagic", { method: "PUT", body }),
    checkCodemagic: () => call<IosAccountState>("/me/ios/codemagic/check", { method: "POST" }),
    forgetCodemagic: () => call<IosAccountState>("/me/ios/codemagic", { method: "DELETE" }),
    /** Sign with a distribution certificate the team already has (its private key, PEM). */
    saveCertificate: (body: SaveIosCertificateBody) => call<IosAccountState>("/me/ios/certificate", { method: "PUT", body }),
    forgetCertificate: () => call<IosAccountState>("/me/ios/certificate", { method: "DELETE" }),
    state: (projectId: string) => call<IosState>(`/projects/${id(projectId)}/ios`),
    /** The game's iOS identity (the bundle id and the name on the phone; the API's defaults when not given). */
    setup: (projectId: string, body: SetupIosBody = {}) => call<IosState>(`/projects/${id(projectId)}/ios`, { method: "POST", body }),
    update: (projectId: string, body: UpdateIosBody) => call<IosState>(`/projects/${id(projectId)}/ios`, { method: "PATCH", body }),
    /** Registers the bundle id at Apple with the owner's key, then looks for the app record. */
    register: (projectId: string) => call<IosState>(`/projects/${id(projectId)}/ios/register`, { method: "POST" }),
    /** Looks for the App Store Connect app with this bundle id (409 ios_app_record while there is none). */
    appRecord: (projectId: string) => call<IosState>(`/projects/${id(projectId)}/ios/app-record`, { method: "POST" }),
    /** Queues a build to TestFlight (202); its progress arrives on the project's event stream as { type: "ios" }. */
    build: (projectId: string, body: StartIosBuildBody = {}) => call<IosBuild>(`/projects/${id(projectId)}/ios/builds`, { method: "POST", body }),
    cancel: (projectId: string, buildId: string) => call<IosBuild>(`/projects/${id(projectId)}/ios/builds/${encodeURIComponent(buildId)}/cancel`, { method: "POST" }),
    /** The export's output, then the cloud Mac's steps (secrets masked). */
    log: (projectId: string, buildId: string) => text(`/projects/${id(projectId)}/ios/builds/${encodeURIComponent(buildId)}/log`),
    /** A 10-minute link to the signed .ipa on Codemagic. */
    ipaLink: (projectId: string, buildId: string) => call<IosLink>(`/projects/${id(projectId)}/ios/builds/${encodeURIComponent(buildId)}/ipa-link`, { method: "POST" }),
  },

  // The App Store wizard (2026-12-14): /games/<id>/ios. 404 before the game's iOS setup (POST …/ios).
  appstore: {
    state: (projectId: string) => call<AppStoreState>(`/projects/${id(projectId)}/appstore`),
    /** Any part of the progress; objects merge one level deep. `keepalive`: sent as the page goes away. */
    update: (projectId: string, body: UpdateAppStoreBody, opts: { keepalive?: boolean } = {}) =>
      call<AppStoreState>(`/projects/${id(projectId)}/appstore`, { method: "PATCH", body, keepalive: opts.keepalive }),
    /** Starts the iPhone screenshots of the current version (202, about a minute); the end comes as { type: "appstore" }. */
    pictures: (projectId: string) => call<AppStoreState>(`/projects/${id(projectId)}/appstore/pictures`, { method: "POST" }),
    /** One picture (icon.png, shot-N.png), fetched with the sign-in header. */
    file: (projectId: string, name: string) => picture(`/projects/${id(projectId)}/appstore/files/${encodeURIComponent(name)}`),
    /** The icon, the picked screenshots and the texts in one .zip (never a key). */
    zip: (projectId: string) => file(`/projects/${id(projectId)}/appstore/listing.zip`, "listing.zip"),
  },

  // The Windows build and the Steam guide (2026-12-15; the contract's "Windows export and the Steam guide" block). Owner
  // only, paid plans for every write (403 plan_no_export), 503 windows_off while the server's WINDOWS_EXPORT is off; no
  // credits.
  steam: {
    state: (projectId: string) => call<SteamState>(`/projects/${id(projectId)}/steam`),
    /** Any part of the progress; objects merge one level deep. `keepalive`: sent as the page goes away. */
    update: (projectId: string, body: UpdateSteamBody, opts: { keepalive?: boolean } = {}) =>
      call<SteamState>(`/projects/${id(projectId)}/steam`, { method: "PATCH", body, keepalive: opts.keepalive }),
    /** Starts the Windows build of the current version (202, about a minute); the end comes as { type: "steam" }. */
    build: (projectId: string) => call<SteamState>(`/projects/${id(projectId)}/windows/build`, { method: "POST" }),
    download: (projectId: string) => file(`/projects/${id(projectId)}/windows/download`, "windows.zip"),
    /** Starts the screenshots and capsules of the current version (202); the end comes as { type: "steam" }. */
    pictures: (projectId: string) => call<SteamState>(`/projects/${id(projectId)}/steam/pictures`, { method: "POST" }),
    file: (projectId: string, name: string) => picture(`/projects/${id(projectId)}/steam/files/${encodeURIComponent(name)}`),
    /** The pictures, the texts, the AI answers and the build script in one .zip. */
    zip: (projectId: string) => file(`/projects/${id(projectId)}/steam/pictures.zip`, "steam-store.zip"),
  },
};

/** Hands a downloaded file to the browser to save. */
export function saveFile({ blob, name }: { blob: Blob; name: string }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  // Some browsers read the file after the click returns: let go of it a little later.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** "stopped": the stream ended for good (onFatal says why: signed out, the game is gone, …). */
export type StreamState = "connecting" | "live" | "retrying" | "stopped";

/**
 * An event stream of the API (Server-Sent Events) read with fetch() rather than EventSource, so it can send the
 * Authorization header. Reconnects on a drop (1, 2, 4, 8, 15 s) and when nothing, not even the 20 s heartbeat, has
 * arrived for 45 s. A 401, 403 (the closed beta) or 404, or no sign-in token, ends it for good: onState("stopped"), then
 * onFatal (`notFound`: the sentence for a 404). `lastId`: the last event id it saw (SSE's `id:` field), sent back as
 * Last-Event-ID on every connect when there is one. The API keeps 10 streams per user: the oldest is ended with
 * `event: replaced`, and connects again only once its tab is looked at. Returns a function that stops it.
 */
function streamEvents<E>(
  path: string,
  opts: {
    onEvent: (e: E) => void;
    onState: (s: StreamState) => void;
    onFatal: (e: ApiFailure) => void;
    notFound: string;
    lastId?: { get: () => string | null; set: (id: string) => void };
  },
): () => void {
  const { onEvent, onState, onFatal } = opts;
  let stopped = false;
  let ctrl: AbortController | null = null;
  let attempt = 0;
  let watchdog: ReturnType<typeof setInterval> | null = null;

  const run = async () => {
    while (!stopped) {
      ctrl = new AbortController();
      const current = ctrl;
      let replaced = false;
      let lastSeen = Date.now();
      watchdog = setInterval(() => {
        if (Date.now() - lastSeen > 45_000) current.abort();
      }, 5_000);
      try {
        const token = await accessToken();
        if (!token) {
          onState("stopped");
          return onFatal(noToken());
        }
        const last = opts.lastId?.get();
        const res = await fetch(app.apiOrigin + path, {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream", ...(last ? { "Last-Event-ID": last } : {}) },
          signal: current.signal,
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          let body: Partial<ApiError> = {};
          try {
            body = (await res.json()) as ApiError;
          } catch {
            /* empty */
          }
          if (body.error === "invite_only") void markUninvited();
          onState("stopped");
          return onFatal(new ApiFailure(body.error ?? (res.status === 401 ? "unauthorized" : "not_found"), body.message ?? opts.notFound, res.status));
        }
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
        attempt = 0;
        onState("live");
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          lastSeen = Date.now();
          buffer += value.replace(/\r\n?/g, "\n");
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) >= 0) {
            const lines = buffer.slice(0, cut).split("\n");
            buffer = buffer.slice(cut + 2);
            if (lines.includes("event: replaced")) replaced = true;
            const eventId = lines.findLast((l) => l.startsWith("id:"))?.slice(3).trim();
            const data = lines
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).replace(/^ /, ""))
              .join("\n");
            if (data) {
              try {
                onEvent(JSON.parse(data) as E);
              } catch {
                /* a broken line: the next snapshot puts things right */
              }
            }
            // After the event is handled: a page that stops in between gets it again on its next connect.
            if (eventId) opts.lastId?.set(eventId);
          }
        }
      } catch {
        /* dropped, aborted by the watchdog, or offline: try again below */
      } finally {
        if (watchdog) clearInterval(watchdog);
      }
      if (stopped) return;
      onState("retrying");
      if (replaced) {
        await lookedAt(current.signal);
        continue;
      }
      attempt += 1;
      await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** (attempt - 1), 15_000)));
    }
  };
  onState("connecting");
  void run();
  return () => {
    stopped = true;
    ctrl?.abort();
    if (watchdog) clearInterval(watchdog);
  };
}

/** Resolves when this tab has the user: now, or when it is next brought to the front (or `signal` aborts). */
function lookedAt(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const seen = () => {
      if (document.visibilityState !== "visible" && !signal.aborted) return;
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
      signal.removeEventListener("abort", seen);
      resolve();
    };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);
    signal.addEventListener("abort", seen);
    if (signal.aborted || document.hasFocus()) seen();
  });
}

/** GET /projects/:id/events as a stream of RunEvents (streamEvents); every connect starts with a snapshot. */
export function watchProject(
  projectId: string,
  onEvent: (e: RunEvent) => void,
  onState: (s: StreamState) => void,
  onFatal: (e: ApiFailure) => void,
): () => void {
  return streamEvents<RunEvent>(`/projects/${id(projectId)}/events`, { onEvent, onState, onFatal, notFound: "We couldn't find that game." });
}

/**
 * GET /me/events (notifications, 2026-10-29): the account's build ends, from any of its games (streamEvents). No snapshot;
 * `lastId` keeps the last event id, so a reconnect brings what was missed meanwhile (the API keeps 30 minutes of them).
 */
export function watchAccount(
  onEvent: (e: AccountEvent) => void,
  onState: (s: StreamState) => void,
  onFatal: (e: ApiFailure) => void,
  lastId: { get: () => string | null; set: (id: string) => void },
): () => void {
  return streamEvents<AccountEvent>("/me/events", { onEvent, onState, onFatal, notFound: "We couldn't find your account.", lastId });
}
