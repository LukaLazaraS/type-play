// The contract between the site (apps/web) and the API (apps/server): request bodies, responses
// and the live run events. Types only, so both sides import it with `import type` and nothing
// from here ships at runtime. Change it here first, then both sides.
//
// Auth: every call sends `Authorization: Bearer <Supabase access token>` (Google sign-in through
// Supabase; the server verifies the token against Supabase's JWKS and creates the user on first use).
// The one exception: /public/* (share pages and the gallery) needs no sign-in.
// Errors: non-2xx with ApiError as the body.

/** What the user picks per message (docs/pricing.md): Fast = Haiku, Smart = Sonnet, Best = Opus. */
export type ModelChoice = "fast" | "smart" | "best";
export type Effort = "low" | "medium" | "high";
export type PlanId = "free" | "medium" | "high" | "ultra" | "ultraplus";
export type Orientation = "portrait" | "landscape";
/** The screens a game is made for (the new-game screen's choice, 2026-10-25): phone (upright) or computer (wide), one
 * shape scaled to fit any screen with bars; fill: the layout adapts to every shape. null: made before the choice. */
export type Platform = "phone" | "computer" | "fill";
/** What the player can add to a new game beside its genre (/create's Tags, 2026-10-27), several at once: 2d or 3d (not
 * both), retro (big pixels, few colours, chip sounds), cute, cozy (no rush, no losing) or hard (not both). Added later on
 * 10-27: firstperson (always 3d, so never with 2d), scifi, fantasy, roguelike, turnbased, 2players (two on one screen, never
 * online). Added 10-29: 25d (2.5D: a 3D-drawn world played on a flat plane) and thirdperson (always 3d, a camera behind the
 * hero; never with 2d, 25d or firstperson); of 2d, 25d and 3d one at most. Each is a rule the game agent gets
 * (packages/agent/tags/). */
export type GameTag = "2d" | "25d" | "3d" | "firstperson" | "thirdperson" | "retro" | "cute" | "scifi" | "fantasy" | "cozy" | "hard" | "roguelike" | "turnbased" | "2players";

/** Credits are numbers with one decimal (a message costs at least 0.1). */
export interface CreditBalance {
  /** Everything the user can spend right now. */
  available: number;
  /** Free plan only: credits still allowed today (of `todayLimit`); null on paid plans. */
  todayLeft: number | null;
  /** Free plan only: the most today, 5, or 10 on the account's first day (UTC); null on paid plans. Added 2026-12-26. */
  todayLimit?: number | null;
  /** The credits that end soonest ("12 credits end on 3 Nov"); null when nothing is dated. Added 2026-10-20 (payments part 1). */
  expiring?: { amount: number; at: string } | null;
}

/** Where credits came from: the Free month, a plan period, an upgrade, a pack, or given by hand. */
export type CreditSource = "free" | "plan" | "upgrade" | "pack" | "admin";

/** One part of what the user can spend, as the billing page lists them (GET /billing `credits.parts`, payments part 3). */
export interface CreditPart {
  source: CreditSource;
  left: number;
  /** When these end; null for credits given by hand. */
  expiresAt: string | null;
}

export interface Me {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  plan: PlanId;
  /** Models this plan may use (Free: only "fast"). */
  models: ModelChoice[];
  credits: CreditBalance;
  /** One plain sentence about the credits, when there is something to say (e.g. no signup credits
   * because this email closed an account less than 90 days ago). Added 2026-10-18. */
  notice?: string;
  /** The subscription in one glance (payments part 2, 2026-10-20). GET /billing (part 3) has the rest. */
  billing?: MeBilling;
  /** What this server can do (Android export, 2026-10-18): the site hides the Android pill when the toolchain is off.
   * `ios` (2026-12-14): the App Store wizard is on for this account (IOS_EXPORT); absent or false: hide "Publish on the App Store".
   * `windows` (2026-12-15): the Windows build and the Steam guide are on for this account (WINDOWS_EXPORT); absent or false: hide them. */
  features?: { android: boolean; ios?: boolean; windows?: boolean };
  /** "Ask me first" as the player last left it (2026-11-04): on /create (`new`, on until unticked) and in a game's chat
   * (`edit`, off until ticked). The tick's starting state only; PATCH /me changes it. */
  askFirst?: { new: boolean; edit: boolean };
}

/** Me.billing: enough for the strips on the game and account pages. */
export interface MeBilling {
  /** off: no payment keys, or sandbox billing is not for this user: the billing page says "opens here soon". */
  mode: "off" | "sandbox" | "live";
  /** free: no subscription; canceling: a cancel is scheduled for `cancelsAt`. */
  status: "free" | "active" | "past_due" | "canceling";
  /** A downgrade waiting for the renewal. */
  pendingPlan: PlanId | null;
  /** When the paid period ends (the renewal date; after a cancel, the last day). */
  periodEndsAt: string | null;
  cancelsAt: string | null;
  /** "chargeback": buying and building are paused until an admin clears it (403 billing_hold). */
  hold: string | null;
  /** Free plan: when the next 20 free credits arrive ("20 more on 1 Nov"); null on paid plans. Added with part 3. */
  freeRefillAt?: string | null;
}

/** GET /billing (payments part 3): the plan and billing page in one answer. 503 billing_off when payments are off for this user. */
export interface BillingInfo {
  mode: "sandbox" | "live";
  plan: PlanId;
  /** Null until a plan was bought; stays after a cancel or a lapse (then `status` says so and `plan` is free). */
  subscription: BillingSubscription | null;
  /** The credits to spend, by where they came from, in spend order (free → plan and upgrade → packs → by hand). */
  credits: { parts: CreditPart[] };
  /** Paid plans only, and not while a payment is disputed. */
  canBuyPack: boolean;
  /** Newest first. */
  payments: BillingPayment[];
  /** The tick box at the last purchase: "On 17 Oct you asked us to start right away (wording v1)". */
  consent: { version: string; at: string } | null;
  /** As Me.billing.hold. */
  hold: string | null;
}

export interface BillingSubscription {
  /** canceled and paused: the plan is Free again; past_due with plan free: the plan lapsed. */
  status: "active" | "past_due" | "canceled" | "paused";
  /** The next payment (null once a cancel is scheduled, or after past due). */
  renewsAt: string | null;
  /** When the paid period ends. */
  endsAt: string | null;
  cancelsAt: string | null;
  /** A smaller plan waiting for the renewal. */
  pendingPlan: PlanId | null;
  /** The last payment that didn't go through (Paddle retries; the plan lapses a day after `endsAt`). */
  paymentFailedAt: string | null;
  /** "Visa ending 4242". */
  paymentMethod: string | null;
  /** The plan this subscription last paid for ("Your High plan ended…" after a lapse). */
  lastPlan: PlanId | null;
}

/** One payment at Paddle (the receipt is in Paddle's portal). */
export interface BillingPayment {
  /** Paddle's transaction id (txn_…): quote it when asking for a refund. */
  id: string;
  at: string;
  /** "Medium plan", "Renewal: Medium", "Upgrade to High", "Credit pack". */
  what: string;
  /** Before tax, USD. */
  amountUsd: number;
  taxUsd: number;
  invoiceNumber: string | null;
  /** 14 days after the payment (docs/pricing.md "Refunds"). */
  refundableUntil: string;
  refundedUsd: number;
  status: "paid" | "partly_refunded" | "refunded" | "disputed";
  /** A refund of this payment is with Paddle for approval; its credits are on hold meanwhile. */
  refundPendingUsd: number | null;
}

/** GET /billing/plan-change?plan= and POST /billing/plan-change: up = the card is charged now, pro rata; down = at the renewal. */
export interface PlanChangePreview {
  direction: "up" | "down";
  /** What the card is charged now, tax included (0 for a downgrade). */
  chargeNowUsd: number;
  /**
   * The tax part of `chargeNowUsd` (added 2026-10-22, optional while part 3's controller passes it on): "$15.00
   * plus $1.50 tax" is `chargeNowUsd − taxNowUsd` and `taxNowUsd`; without it, say "tax included".
   */
  taxNowUsd?: number;
  /** The credits that arrive with that charge (0 for a downgrade). */
  creditsNow: number;
  /** The new plan's monthly price. */
  nextRenewalUsd: number;
  /** Now for an upgrade; the renewal date for a downgrade. */
  effectiveAt: string;
}

export interface CheckoutStatus {
  /** review: Paddle took the payment and we couldn't apply it; a person looks (2026-12-25). */
  status: "open" | "completed" | "abandoned" | "review";
  /** review: what to tell the buyer. */
  message?: string;
}

/** POST /billing/portal: Paddle's customer portal, fresh links per click (they expire; never stored). */
export interface PortalLinks {
  overview: string;
  cancel: string | null;
  updatePaymentMethod: string | null;
}

/** exporting: an Android build is running on this game, or Godot is writing its iOS Xcode project (about a minute; the
 * cloud Mac's part after it builds a frozen copy and holds nothing) (chat, restore and delete answer 409 busy meanwhile). queued: its
 * build waits for a free builder (`queue` says where it is; added 2026-10-26); chat and restore answer 409 busy then too. */
export type RunStatus = "idle" | "queued" | "running" | "exporting";

/**
 * A build waiting for its turn (added 2026-10-26): when every builder is busy (the server builds MAX_RUNS games at once),
 * a new build waits in line instead of being refused. Paid plans' builds start first, first come first served; a free
 * build lines up as if it had come 10 minutes later, so it always gets its turn. Nothing is charged while it waits, and
 * Stop (POST /projects/:id/cancel) takes it out of the line.
 */
export interface QueuePlace {
  /** Builds ahead of this one in the line (0: it is next). */
  ahead: number;
  /** A rough wait until it starts, in whole minutes (at least 1): from the builds going and how long builds like them take. */
  waitMin: number;
  /** Which line it is in: free builds let paid ones that arrive within 10 minutes go first. */
  lane: "paid" | "free";
  /** When it leaves the line if it hasn't started (the wait limit: 30 minutes after its turn). A rough wait that runs past
   * it means the line is too long for it today: the site says so. */
  leavesAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  orientation: Orientation;
  /** Added 2026-10-25. The player's pick, then what the game says after each build (a change can make it fill). */
  platform: Platform | null;
  /** Added 2026-10-27. The genre the player picked on /create; null: none, so the AI picked one from the idea (or none). */
  pickedGenre: Genre | null;
  /** Added 2026-10-27. The tags the player picked on /create, which every build of the game follows; none: []. */
  tags: GameTag[];
  /** Games origin build id of the current version, e.g. "k3x9p2m7qd-v4"; null until the first build passes. */
  buildId: string | null;
  status: RunStatus;
  /** While status is "queued": its place in the line and the rough wait. */
  queue?: QueuePlace;
  /** The AI's questions before a build wait for their answers (the newest message). Added 2026-12-26. */
  asking?: boolean;
  /** A new game that can be played while the rest of it is built: status "running", with a `buildId`. Added 2026-12-26. */
  early?: boolean;
  createdAt: string; // ISO
  updatedAt: string;
  /** Anyone with the link can play it at typeplay.app/play/<id> (PATCH /projects/:id { shared }). Private by default. */
  shared: boolean;
  /** The current build has a picture of its start screen at <games origin>/builds/<buildId>/poster.png. */
  poster: boolean;
  /** The game's icon (2026-12-04): a 1024x1024 PNG at <games origin>/<icon> (the owner's own, else the playing build's
   * builds/<buildId>/icon.png); null: none yet, show the picture as before. */
  icon: string | null;
  /** Also in the public gallery, typeplay.app/explore (PATCH /projects/:id { listed }): a second step after sharing, off by
   * default, only while shared (unsharing takes it out too). Added 2026-10-18 (the gallery). */
  listed: boolean;
  /** An admin took it out of the gallery after a report; its share link still works. */
  galleryHidden: boolean;
  /** Times its share page started the game, all time. Counted per game and day only: nothing about who played. */
  plays: number;
  /**
   * The game's public line (2026-11-20), written by the AI after each build from the game's notes (never the prompt):
   * one sentence on its share page and in its search and link previews. null: none yet. Everyone in the game sees it.
   */
  pitch: string | null;
  /** The icon is the owner's own upload (PUT /projects/:id/icon); DELETE goes back to the build's. */
  ownIcon?: boolean;
  /** The owner's own line (the Share menu, PATCH { ownerPitch }), shown instead of `pitch`; null: the AI's shows. */
  ownerPitch: string | null;
}

/** queued: the build waits for a free builder (added 2026-10-26); running from its start. */
export type MessageStatus = "queued" | "running" | "done" | "failed" | "refused";

export interface Message {
  id: string;
  role: "user" | "agent";
  /** User: what they typed. Agent: the player-facing reply (plain words, no tech talk). */
  text: string;
  /** Agent messages: what ran it and what it cost. */
  model?: ModelChoice;
  effort?: Effort;
  status?: MessageStatus;
  /** Credits charged for this message (0 when it failed or was refused: failures are free; one stopped on a paid plan, or
   * at its credit limit, is failed and charged the AI it used). */
  credits?: number;
  /** The player stopped it (status failed; `credits`: the AI it used on a paid plan, 0 on Free): the site never says that it didn't work. Added 2026-12-26. */
  stopped?: boolean;
  /** A build going or waiting whose Stop is charged once it runs (a paid plan's; on Free, a new game's once it can be played
   * already, `versionN`): the site asks before it. Added 2026-12-26. */
  stopPays?: boolean;
  /** The version this message produced, when it produced one. On a message still running (2026-12-26): a new game's first
   * version, to play already while the rest is built (RunEvent `playable`). */
  versionN?: number;
  /** Agent messages: when the build started (later than createdAt when it waited in line). Added 2026-10-26. */
  startedAt?: string;
  /** Agent messages that ran: when the run ended (done, failed, refused or stopped), so with startedAt how long it ran,
   * without its time in line. Missing while it runs, on one that never started, and on answers from before 2026-10-26.
   * Added 2026-11-04. */
  finishedAt?: string;
  /** Up to 9 next changes the player might ask for (short lines in the player's language), best first, made with the
   * answer as part of its charge; the chat shows three under its newest answer and "More ideas" adds the other six.
   * Missing when there are none. */
  suggestions?: string[];
  /** Added 2026-10-29 (the size check). A change too big for the AI it was sent on stopped before the build: the answer
   * says why (status done, charged like any answer, no version), and this is the bigger AI it offers; the chat's one tap
   * puts the same message back in the box with it picked, never sends. Missing on other answers, and on a stop for a
   * plan without a bigger AI (Free: one part at a time is the only way). */
  biggerModel?: ModelChoice;
  /** User messages: the pictures the player attached to it, in their order (added 2026-11-04). Missing when there are none.
   * GET /attachments/:id/thumb and /attachments/:id fetch them, with the sign-in header (owner only). */
  images?: MessageImage[];
  /** Added 2026-11-04 (questions before a build). The AI asked before building (status done, charged for the call, no
   * version): `text` is its line before them. While this is the game's newest message they are open: the chat shows tap
   * answers and Build it, and the next message sent (POST /projects/:id/messages, with `answers` or typed) is their
   * answer. Missing on other answers. */
  questions?: Questions;
  /** Added 2026-11-04 (pair developing). A user message: who sent it. An agent message: whose message it answers (they
   * hear when it ends, they may stop it, only they answer its questions). Missing: someone who has closed their account
   * since ("a former member"), or an API from before. */
  by?: Person;
  createdAt: string;
}

/** What the AI asks before a build (2026-11-04): 1-3 questions in the player's language. */
export interface Questions {
  items: Question[];
  /** "You decide" in the player's language: the answer that leaves a point to the AI. */
  decide: string;
  /** "Type my own" in the player's language: the answer they write themselves. Missing: the site's English words. */
  own?: string;
  /** The player's language as a BCP 47 code ("ka", "ru", "en"), for the page's `lang` (a screen reader's voice). Missing
   * when the AI didn't say. */
  lang?: string;
}

/** One question: a short label (the player's answer line starts with it), the question, 2-4 answers to tap. */
export interface Question {
  label: string;
  text: string;
  options: string[];
}

/** A picture attached to a message (2026-11-04): its id and the clean picture's size (for the thumbnail's shape). */
export interface MessageImage {
  id: string;
  width: number;
  height: number;
}

/**
 * POST /attachments answers with this: a picture uploaded and checked, waiting to be sent with a message (its id goes
 * into the message's `images`). Not sent within a day, it is deleted. `width` and `height` are the clean picture's (at
 * most 2048 px on its long edge); `bytes` its size; `format` what its content is (never its name).
 */
export interface Attachment {
  id: string;
  format: "png" | "jpeg" | "webp";
  width: number;
  height: number;
  bytes: number;
}

/** What an asset is (2026-11-04, the game page's Assets tab; docs/design/assets.md). */
export type AssetKind = "picture" | "model" | "sound" | "font";

/**
 * One asset a version of a game uses (GET /projects/:id/assets/:buildId): a picture (a picture file, or a look the AI
 * drew in code), a 3D model, a sound (a file, or one the AI made in code) or a font.
 */
export interface GameAsset {
  /** The same for the same file or look in every version of the game; unique in its list. */
  id: string;
  kind: AssetKind;
  /** Its plain name: the name the AI gave a look, else made from its name in the code or its file's name ("Saw tower"). */
  name: string;
  /** code: drawn (a sound: made) in code by the AI; file: a file in the game; library: a file from TypePlay's free 3D
   * library (`credit` says whose). */
  made: "code" | "file" | "library";
  /** The parts of the game that use it, in plain words from their file names ("Enemy", "Main"); [] when none was found. */
  where: string[];
  /** A file: its path in the game ("assets/car-kit/sedan.glb"). */
  file?: string;
  /** Made in code: its name in the code (a look's key, "tb_saw_2"; a sound's, "jump"). */
  key?: string;
  /** Who made it and its licence, from the game's assets/CREDITS.md ("Car Kit by Kenney (www.kenney.nl), CC0 1.0"). */
  credit?: string;
  /** Pictures drawn mostly in light colours on a see-through ground (stars, glows): shown on ink, where they can be seen. */
  light?: boolean;
  /** Pictures: the size in pixels (an animated look: one frame's) and, for an animated look, how many frames. */
  width?: number;
  height?: number;
  frames?: number;
  /** Sounds: how long, in seconds. */
  seconds?: number;
  /** A WAV sound's shape: 40 bars from 0 to 1 (its loudest), for its tile and its player. Missing for other formats. */
  peaks?: number[];
  /** What GET …/:assetId sends (Download): its size in bytes and its format: "png", "jpg", "webp", "glb", "gltf", "fbx",
   * "obj", "wav", "ogg", "mp3", "ttf", "otf", "woff", "woff2"… */
  bytes: number;
  format: string;
  /** GET …/picture and …/thumb answer: always for pictures, for a model when it has a still. */
  picture: boolean;
  /** A model GET …/:assetId sends as one self-contained .glb that the site can turn; false: only its still and file. */
  turnable?: boolean;
}

/** GET /projects/:id/assets/:buildId (2026-11-04). */
export interface GameAssets {
  buildId: string;
  /**
   * build: listed when the version was built (the art drawn in code and the sounds made in code included);
   * files: only the game's files could be listed (a version made before the Assets tab, or one whose capture failed);
   * none: nothing can be listed (an older version made before the Assets tab).
   */
  source: "build" | "files" | "none";
  assets: GameAsset[];
}

export interface Version {
  /** 1, 2, 3 … in order; restoring an old version creates a new, higher one. */
  n: number;
  /** What made it: the prompt, or "Restored version 2". */
  label: string;
  buildId: string;
  createdAt: string;
}

export interface Project extends ProjectSummary {
  messages: Message[];
  versions: Version[];
  /** n of the version playing now (the newest), null before the first build. */
  currentVersion: number | null;
  /** Added 2026-11-04 (pair developing): who you are in this game and who else is in it. Missing from an API before:
   * you are its owner. */
  access?: GameAccess;
}

// ---- Pair developing (2026-11-04; docs/design/pair-developing.md) -----------------------------------
// The owner of a game invites someone by email to build it with them. Every change a member sends is paid from the
// owner's credits, under the owner's plan (Lovable and Replit do the same; docs/research/pair-developing-2026-11-04.md).
// Members are editors: they chat with the AI, answer the questions it asks them, restore, rename, download and stop their
// own builds; only the owner invites and removes, shares, puts it in the gallery or on Android, and deletes it. Someone
// not in the game gets 404 on every route of it, as for a game that isn't there; a member asking for the owner's part
// gets 403 owner_only.

/** What you are in a game: its owner, or an editor who builds it with them. */
export type GameRole = "owner" | "editor";

/** Someone in a game, as the others see them: the name from their Google sign-in (else the start of their email) and
 * their picture. */
export interface Person {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Project.access: you and this game. */
export interface GameAccess {
  role: GameRole;
  /** Who owns it: every change sent here is paid from their credits. */
  owner: Person;
  /** The others in it (editors), in the order they joined. */
  members: Person[];
  /** The plan every message here goes by (the owner's): the AIs it may use and the estimates' ask-first limit. */
  plan: PlanId;
  models: ModelChoice[];
}

/** GET /shared: a game someone else owns that you build with them. */
export interface SharedGame extends ProjectSummary {
  owner: Person;
  role: GameRole;
  /** When you joined it. */
  since: string;
}

/** An invitation to build a game, as the invited person sees it (GET /invites, GET /invites/link/:token). */
export interface Invitation {
  id: string;
  game: { id: string; name: string; buildId: string | null; poster: boolean; orientation: Orientation };
  /** Who invites you: the game's owner, who pays for every change you send there. */
  owner: Person;
  role: GameRole;
  /** It works until then (7 days after its link was made). */
  expiresAt: string;
  /** GET /invites/link/:token only: you accepted it already and are in the game: its link takes you back there. */
  accepted?: boolean;
}

/** GET /projects/:id/people: everyone in the game. */
export interface GamePeople {
  owner: Person;
  members: GameMember[];
  /** The owner only: the invitations waiting for an answer, newest first. */
  invites?: PendingInvite[];
  /** How many people the game can have besides its owner, invitations waiting included. */
  max: number;
}

export interface GameMember extends Person {
  role: GameRole;
  /** When they joined. */
  since: string;
  /** The owner only: their email, and what the changes they sent here cost this month (UTC), in credits. */
  email?: string;
  spentMonth?: number;
}

/** An invitation waiting for its answer, as the owner sees it. */
export interface PendingInvite {
  id: string;
  /** The address it is for, as the owner typed it: only the account signed in with it can accept. */
  email: string;
  role: GameRole;
  /** When its newest link was made, and when that link stops working. */
  sentAt: string;
  expiresAt: string;
}

/** POST /projects/:id/invites: invite one address (an invitation already waiting for it gets a new link). */
export interface InviteBody {
  email: string;
}

/** POST /projects/:id/invites and POST /projects/:id/invites/:inviteId/link: the invitation and its link's secret, given
 * this once (only its hash is kept). The site makes the link: <site>/invite/<token>. A new link makes the old one stop
 * working. */
export interface InviteLink {
  invite: PendingInvite;
  token: string;
}

/** What a message will probably cost, shown next to the send button before it runs. */
export interface Estimate {
  kind: "new" | "edit";
  model: ModelChoice;
  typical: number;
  low: number;
  high: number;
  /** True when `high` passes the ask-first limit (25 credits on paid plans, 8 on Free): send with confirm: true. */
  needsConfirm: boolean;
  /** The effort the numbers are for (GET /estimate takes it; medium when not given). */
  effort?: Effort;
}

/** One line of the credit history (GET /me/usage): every grant, charge and refund. */
export interface UsageEntry {
  id: string;
  at: string; // ISO
  /** Credits added (+) or spent (-), one decimal. */
  amount: number;
  /** expire: credits that ended ("Free credits ended"); reversal: removed after a refund or chargeback. Both added 2026-10-20. */
  kind: "grant" | "charge" | "refund" | "expire" | "reversal";
  /** Plain words: "New game on Smart", "Change on Fast", "Change on Fast, stopped: too big for Fast" (the size check stopped
   * it before the build, 2026-10-29), "Free plan credits", "Free credits ended", or the note of a grant. */
  what: string;
  /** For a charge: what the player asked for (cut to 200 letters), a stopped change's too; null otherwise. */
  prompt: string | null;
  /** The game it was spent on; null for grants, and for games deleted since (then `gameDeleted` is true). */
  game: { id: string; name: string } | null;
  gameDeleted?: boolean;
  /** Added 2026-11-04 (pair developing): a charge for a message someone else in your game sent (its owner pays): their
   * name, or "A former member". Missing for your own. */
  by?: string;
}

export interface UsagePage {
  entries: UsageEntry[];
  /** Pass as ?cursor= for the next (older) page; null on the last page. */
  next: string | null;
}

/**
 * A shared game, as anyone can see it (no sign-in): the share page typeplay.app/play/<id>. Nothing about its maker. The
 * page is in search only while `listed` is true; a link-only game's page says noindex (a link is for friends).
 */
export interface PublicGame {
  id: string;
  name: string;
  orientation: Orientation;
  /** A game that fills every screen never asks to turn the phone. Added 2026-10-25. */
  platform: Platform | null;
  buildId: string;
  /** <games origin>/builds/<buildId>/poster.png exists. */
  poster: boolean;
  /** The game's icon (2026-12-04): a 1024x1024 PNG at <games origin>/<icon> (the owner's own, else the playing build's
   * builds/<buildId>/icon.png); null: none yet, show the picture as before. */
  icon: string | null;
  /** The build has a picture of play at <games origin>/builds/<buildId>/play.png (2026-12-04): the gallery card's picture in
   * the icons look; false: the start screen (poster) as before. */
  shot: boolean;
  updatedAt: string;
  /** All-time plays, as ProjectSummary.plays. Added 2026-10-18 (the gallery). */
  plays: number;
  /**
   * In the public gallery (/explore) right now, by the gallery's own rule (the API's gallery.service.ts `IN_GALLERY`:
   * listed by its maker, shared, not taken out by an admin, built): the one thing that puts the share page in search.
   * False for a game shared by link only, or one an admin took out after reports. Added 2026-11-20; an older API leaves
   * it out, which the site reads as false.
   */
  listed: boolean;
  /** The genre skill it was built with, as GalleryGame.genre (null: none, or not known). Added 2026-11-20. */
  genre: Genre | null;
  /** While it is in the gallery: when it first went in, as GalleryGame.listedAt; null otherwise. Added 2026-11-20. */
  listedAt: string | null;
  /** When the version that plays now was made (a build, or a restore). Added 2026-11-20. */
  builtAt: string;
  /**
   * Its public line: the owner's own, else the AI's (ProjectSummary.ownerPitch ?? pitch), one sentence of at most 150
   * letters. Shown on the share page and used as its description in search and link previews; null: none yet (the page
   * says its genre's line instead). Added 2026-11-20 (the game pitch); an older API leaves it out, read as null.
   */
  pitch?: string | null;
}

/** GET /public/sitemap (2026-11-20): every game in the gallery, for typeplay.app/sitemap.xml. */
export interface GallerySitemap {
  /** Newest change first, at most 50,000 (one sitemap file's limit). */
  games: {
    id: string;
    /** When its page last changed for a search engine: the later of the version that plays now (a new build or a
     * restore) and its going into the gallery. The sitemap's lastmod; the share page's dateModified is the same. */
    updatedAt: string;
  }[];
}

/** GET /me/export: everything we keep about the account, as a JSON file (the privacy policy's "export"). */
export interface AccountExport {
  exportedAt: string;
  account: { id: string; email: string; name: string | null; avatarUrl: string | null; plan: PlanId; createdAt: string };
  credits: { available: number; entries: UsageEntry[] };
  games: (ProjectSummary & {
    currentVersion: number | null;
    messages: Message[];
    versions: Version[];
    /** Android export (2026-10-18): the package name, the upload key's fingerprint and the builds; never the key itself. */
    android?: { packageName: string; certSha256: string; builds: AndroidBuild[] };
    /** iOS export (2026-12-14): the bundle id, the App Store Connect app's id and the builds; never a key or token. */
    ios?: { bundleId: string; appRecordId: string | null; builds: IosBuild[] };
    /** The Steam guide (2026-12-15): what the owner told it and the Windows build kept now. */
    steam?: { progress: SteamProgress; build: WindowsBuild };
  })[];
  /** iOS accounts (2026-12-14): which ones are saved and their last 4 characters; the keys and tokens themselves never. */
  ios?: { ascKeyEndsIn: string | null; codemagicEndsIn: string | null; certificateSource: IosCertificateInfo["source"] | null };
  /**
   * Our record of each payment, newest first (added 2026-10-22): what the billing page lists, plus the
   * tick box ticked at that checkout (its wording version and time). Invoices and receipts are at Paddle.
   */
  payments: (BillingPayment & { consentVersion: string | null; consentAt: string | null })[];
  /** The subscription as our rows have it; null when there has never been one. */
  billing: { subscriptionStatus: BillingSubscription["status"] | null; periodEndsAt: string | null; cancelsAt: string | null; paymentMethod: string | null } | null;
  /** What the account sent with "Send feedback", newest first (added 2026-10-23, beta 1). */
  feedback?: { id: string; at: string; page: string; text: string; expected: string | null; gameId: string | null; messageId: string | null; browser: string | null; done: boolean }[];
  /** The devices that have notifications on (added 2026-10-29): when each was turned on and its browser's push service
   * (e.g. fcm.googleapis.com). The push address itself is left out: it works like a password for that device. */
  notifications?: { addedAt: string; service: string }[];
  /** The games others own that you build with them (added 2026-11-04, pair developing): each with its owner's name, when
   * you joined, and the messages you sent there. */
  shared?: { gameId: string; name: string; owner: string; role: GameRole; since: string; messages: { at: string; text: string }[] }[];
  /** What builds on the Free plan that charged nothing (stopped, timed out, failed) cost us, per UTC day, newest first
   * (added 2026-12-26): what the Free plan's daily limit for them counts. */
  unfinishedBuilds?: { day: string; usd: number }[];
  /** Plain words on what is not in this file and where it is. */
  notes: string[];
}

// ---- Android export (2026-10-18; docs/android-export-design.md) -----------------------------------
// Paid plans only (Free: 403 plan_no_export); exports cost no credits. The whole feature answers
// 503 android_off when the server has no toolchain (Me.features.android is false then).

export type AndroidFormat = "apk" | "aab";
/** queued → running (Godot exports) → signing (the upload key) → done | failed | cancelled; done → expired after 30 days. */
export type AndroidBuildStatus = "queued" | "running" | "signing" | "done" | "failed" | "expired" | "cancelled";
/** Why a build failed; `failMessage` says it in one plain sentence. */
export type AndroidFailCode = "toolchain" | "game" | "gradle" | "timeout" | "mismatch" | "sign" | "store" | "interrupted" | "queue_full";

/** The game's Android identity (set up once per game). */
export interface AndroidApp {
  /** Reverse-DNS, e.g. app.typeplay.cat_jump_k3x9p2m7qd; permanent on Google Play after the first upload. */
  packageName: string;
  /** The name on the phone and in the store, 30 letters max. */
  appName: string;
  /** The last build number given out (each build gets the next one). */
  versionCode: number;
  /** True after the first AAB: changing the package name then needs confirmPackageChange (it makes a new app on Play). */
  packageLocked: boolean;
  /** The user uploaded an icon (else the game's poster is used, or a placeholder). GET …/android/icon returns it. */
  hasIcon: boolean;
  createdAt: string;
}

/** The game's upload key, as far as the site shows it (the file itself comes from GET …/android/key). */
export interface AndroidKeyInfo {
  /** The certificate's SHA-256 fingerprint, lowercase hex without colons. */
  certSha256: string;
  createdAt: string;
  downloadedAt: string | null;
  downloads: number;
}

/** One line of the checks list on a finished build: green, or one sentence on what is wrong. */
export interface AndroidCheck {
  id: "format" | "signed" | "target" | "arm64" | "pages16k" | "version" | "debuggable" | "permissions";
  ok: boolean;
  text: string;
}

export interface AndroidBuild {
  /** "<projectId>-a<versionCode>". */
  id: string;
  /** The game version it was built from. */
  versionN: number;
  format: AndroidFormat;
  versionCode: number;
  /** "<versionN>.<versionCode>", what the phone shows. */
  versionName: string;
  status: AndroidBuildStatus;
  failCode?: AndroidFailCode;
  /** One plain sentence (shown as is). */
  failMessage?: string;
  /** The last 4 KB of the build's output, behind "Details". */
  logTail?: string;
  /** The signed file's size, once done. */
  bytes?: number;
  sha256?: string;
  /** Where the launcher icon came from: the start screen, the user's PNG for the app, the game's icon (Share menu or build), none. */
  icon: "poster" | "own" | "game" | "placeholder";
  /** Empty until the build is done. */
  checks: AndroidCheck[];
  godotVersion: string;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** When the file is deleted (30 days after done); "Build again" afterwards. */
  expiresAt?: string;
  /** While queued: how many builds are ahead of it. */
  queue?: { position: number };
}

/** GET /projects/:id/android: everything the Android page shows. */
export interface AndroidState {
  /** False when this server cannot build (no toolchain): the page says so and offers nothing else. */
  enabled: boolean;
  /** Null until setup. */
  app: AndroidApp | null;
  key: AndroidKeyInfo | null;
  /** Newest first, at most 20. */
  builds: AndroidBuild[];
  /** Builds still allowed today (abuse guards: 10 per game, 30 per user a day). */
  limits: { perGameToday: number; perUserToday: number };
}

/** POST /projects/:id/android: set up the game's identity and make its upload key. */
export interface SetupAndroidBody {
  /** Default: app.typeplay.<slug>_<projectId>. */
  packageName?: string;
  /** Default: the game's name, cut to 30. */
  appName?: string;
}

/** PATCH /projects/:id/android. */
export interface UpdateAndroidBody {
  appName?: string;
  /** Free until the first AAB; then only with confirmPackageChange: true (a new name is a new app on Play). */
  packageName?: string;
  confirmPackageChange?: boolean;
  /** A square PNG, 512×512 or more, under 1 MB, as base64; null removes it (back to the poster). */
  iconPng?: string | null;
}

/** POST /projects/:id/android/builds: queue a build. */
export interface StartAndroidBuildBody {
  format: AndroidFormat;
  /** The game version to build; the current one when not given. */
  version?: number;
}

/** POST /projects/:id/android/builds/:bid/link: a no-sign-in download link for the phone, good for 10 minutes. */
export interface AndroidLink {
  /** Always the short `<API>/android/dl/<token>` (~80 characters, fits a QR code), whatever the server stores builds in. */
  url: string;
  expiresAt: string;
}

// ---- The Google Play publish wizard (2026-11-22; PLAN.md "Better than the competitors" #5) --------------------
// /games/<id>/android/play: step by step from a game to a ready Play listing, which the owner finishes in their own
// Play Console. Owner only; paid plans (Free: 403 plan_no_export); Android set up first (404 before POST
// /projects/:id/android); 503 android_off without the toolchain. No credits and no AI call: the icon is cut by the API
// from the launcher icon's own picture, the feature graphic and screenshots come from a headless capture of the game
// (runner job `store`, about a minute), the texts are drafted by code from the game's name, public line (PITCH), genre
// and NOTES.md "Controls". Nothing is uploaded to Google by us; no Google sign-in.

/** The wizard's steps, in order. */
export type PlayStepId = "account" | "key" | "aab" | "pictures" | "text" | "check" | "console";
/** todo: not done yet; done; attention: was done, now needs a look (a failed check, an expired or older AAB, pictures of an older version). */
export type PlayStepStatus = "todo" | "done" | "attention";

export interface PlayStep {
  id: PlayStepId;
  status: PlayStepStatus;
}

/** The Play Console steps the wizard lists, in order (the site writes each one; the server counts them for "done").
 * create: Create app (package name, name, language, Game, Free, email, declarations); privacy … declarations: Policy >
 * App content; category: store settings (category, contact details); listing: the main store listing (texts, icon,
 * feature graphic, screenshots); testing: a closed (or internal) testing track; upload: the release with the AAB;
 * testers: the opt-in link and the 14 days (personal accounts made after 13 Nov 2023 only); production: apply for
 * production, or the production release. */
export type PlayConsoleStepId =
  | "create" | "privacy" | "access" | "ads" | "rating" | "audience" | "data-safety" | "declarations"
  | "category" | "listing" | "testing" | "upload" | "testers" | "production";

/** Google Play's game categories (Play Console > Store settings > App category). */
export type PlayCategory =
  | "Action" | "Adventure" | "Arcade" | "Board" | "Card" | "Casino" | "Casual" | "Educational" | "Music" | "Puzzle"
  | "Racing" | "Role Playing" | "Simulation" | "Sports" | "Strategy" | "Trivia" | "Word";

/** What the owner told the wizard or ticked, saved per game (PATCH merges; every field may be null / empty). */
export interface PlayProgress {
  account: {
    kind: "personal" | "organization" | null;
    /** A personal account made after 13 November 2023 needs the closed test (12 testers, 14 days). null = not sure. */
    madeAfterRule: boolean | null;
    /** "I have a Play developer account and it is verified." */
    ready: boolean;
  };
  /** The listing as the owner edited it; a null text is still the draft (which follows the game as it changes). */
  listing: {
    /** ≤ 30. */
    title: string | null;
    /** ≤ 80. */
    short: string | null;
    /** ≤ 4,000. */
    full: string | null;
    category: PlayCategory | null;
    /** The contact email Play shows on the listing (the owner's, ≤ 254). */
    email: string | null;
    /** The developer name on the privacy policy (≤ 80). */
    developer: string | null;
    /** The privacy policy's address: https only, ≤ 500. */
    privacyUrl: string | null;
    /** Use the privacy page TypePlay hosts for this game (only when PlayState.privacyPage is not null). */
    hostedPrivacy: boolean;
  };
  /** The screenshots picked for the listing, in order (PlayPicture.name of kind "shot"), 2-8; null = the default pick. */
  shots: string[] | null;
  /** The owner confirmed the suggested content-rating answers fit the game. */
  ratingConfirmed: boolean;
  /** The highest build number (versionCode) the owner says is on Play: the next AAB must be higher. */
  uploadedVersionCode: number | null;
  /** The closed test (accounts under the 12 / 14 rule): its first day (YYYY-MM-DD) and the testers opted in. */
  closedTest: { startedOn: string | null; testers: number | null };
  /** Play Console steps ticked. The step is done when every one that applies is ticked ("testers" applies only to a
   * personal account made after 13 Nov 2023, or not sure). */
  consoleDone: PlayConsoleStepId[];
  updatedAt: string | null;
}

/** PATCH /projects/:id/play: any part of PlayProgress (objects merge one level deep; a field sent as null clears it). */
export type UpdatePlayBody = {
  account?: Partial<PlayProgress["account"]>;
  listing?: Partial<PlayProgress["listing"]>;
  shots?: string[] | null;
  ratingConfirmed?: boolean;
  uploadedVersionCode?: number | null;
  closedTest?: Partial<PlayProgress["closedTest"]>;
  /** The whole list of ticked Console steps (replaces the saved one). */
  consoleDone?: PlayConsoleStepId[];
};

/** One store picture. GET /projects/:id/play/files/:name returns it (owner only). */
export interface PlayPicture {
  /** "icon.png", "feature.jpg", "shot-1.png" … */
  name: string;
  kind: "icon" | "feature" | "shot";
  width: number;
  height: number;
  bytes: number;
  format: "png" | "jpeg";
  alpha: boolean;
  /** A screenshot of the game's start screen (its title panel, often with "Tap or press Space"): left out of the
   * default pick while the set has 2 or more play screenshots; the owner can still pick it. */
  start?: boolean;
}

/** The store pictures. The icon is there as soon as the game has a picture; the rest after a pictures job. */
export interface PlayAssets {
  /** none: never made; making: the capture runs; done; failed (failMessage says why, in one sentence). */
  status: "none" | "making" | "done" | "failed";
  /** The game version the feature graphic and screenshots were taken from. */
  versionN: number | null;
  orientation: "portrait" | "landscape" | null;
  /** 512×512, 32-bit PNG, the same picture and crop as the app's launcher icon. */
  icon: PlayPicture | null;
  /** 1024×500, no alpha. */
  feature: PlayPicture | null;
  /** 1080×1920 (portrait) or 1920×1080 (landscape) captures of the game, the picked ones first. */
  shots: PlayPicture[];
  madeAt: string | null;
  failMessage?: string;
  /** Picture sets still allowed today for this game. */
  leftToday: number;
}

/** The texts drafted by code (no AI): what the listing holds while the owner hasn't edited a field. */
export interface PlayDraft {
  title: string;
  short: string;
  full: string;
  category: PlayCategory;
  /** The privacy policy, filled in (app name, developer, email, date): to paste into any page, or TypePlay's page. */
  privacy: string;
}

/** One suggested answer for Play's content-rating questionnaire (IARC), from the game's genre and tags. */
export interface PlayRatingAnswer {
  id: string;
  question: string;
  answer: string;
  /** Why this answer, in a few words ("Your game is a shooter: the enemies are hit, with no blood"). */
  why?: string;
}

export interface PlayRating {
  answers: PlayRatingAnswer[];
  /** What the rating will likely be, e.g. "PEGI 3, ESRB Everyone". */
  likely: string;
  /** "From the game's genre: Shooter". */
  basis: string;
}

/** One line of the pre-upload check. Without a usable AAB of the current version the file group is "package" and one
 * "aab" line (todo) in place of the eight file checks. */
export interface PlayCheckItem {
  id:
    | "package" | "aab" | "versionCode" | "targetSdk" | "permissions" | "size" | "arm64" | "pages16k" | "debuggable" | "signed"
    | "icon" | "feature" | "shots" | "title" | "short" | "full" | "words" | "category" | "email" | "privacy" | "rating";
  group: "file" | "listing" | "declarations";
  /** ok; fail: Play would refuse it; warn: allowed, worth a look; todo: nothing to check yet (no AAB, no pictures). */
  status: "ok" | "fail" | "warn" | "todo";
  /** One plain sentence. */
  text: string;
  /** The step that fixes it. */
  step?: PlayStepId;
}

/** GET /projects/:id/play: everything the wizard shows. */
export interface PlayState {
  app: AndroidApp;
  key: AndroidKeyInfo | null;
  /** The game's current version. */
  currentVersion: number;
  /** The newest AAB of the current version (any status), else null. */
  aab: AndroidBuild | null;
  /** The newest done AAB of an older version, when the current one has none (the wizard says "build it again"). */
  olderAab: AndroidBuild | null;
  steps: PlayStep[];
  progress: PlayProgress;
  draft: PlayDraft;
  assets: PlayAssets;
  rating: PlayRating;
  checks: PlayCheckItem[];
  /** https://play.google.com/apps/testing/<package>: the link testers open. */
  testersLink: string;
  /** The game's genre, for the wording. */
  genre: Genre | null;
  /** TypePlay's hosted privacy page for this game: null when this server offers none. `live`: on and shown at `url`. */
  privacyPage: { url: string; live: boolean } | null;
}

/** GET /public/privacy/:projectId: what TypePlay's hosted privacy page for one Android game shows (no sign-in). */
export interface PlayPrivacyPage {
  appName: string;
  packageName: string;
  developer: string;
  email: string;
  /** The policy text, paragraphs split by a blank line (the same text as PlayDraft.privacy). */
  text: string;
  updatedAt: string;
}

// ---- iOS export to TestFlight and the App Store wizard (2026-12-14; docs/ios-export-design.md) ----------------------
// The game's page → "Publish on the App Store" → /games/<id>/ios. The owner's own Apple Developer account ($99 a year),
// their own App Store Connect API key and their own Codemagic account: TypePlay's server exports the game's Xcode
// project (Godot, headless, no Mac); Codemagic's cloud Mac compiles it, signs it and uploads it to TestFlight with the
// owner's key. Paid plans only (Free: 403 plan_no_export); the owner only (a member: 403 owner_only); no credits, no AI.
// The whole feature answers 503 ios_off while the server's IOS_EXPORT is off (Me.features.ios false or absent).
// Secrets travel one way: the browser sends a key or token once; the API keeps it encrypted and never sends it back,
// only `endsIn` (its last 4 characters) and what the last check found.

/** Who runs the cloud Mac: the owner's own Codemagic account; "typeplay" is a later paid option (TypePlay's account,
 * charged in credits for the minutes, docs/pricing.md). */
export type IosBuilder = "own" | "typeplay";

/** The last check of a saved key or token: when, whether it worked, and in one plain sentence what was found. */
export interface IosCheck {
  ok: boolean;
  at: string;
  /** "Apple accepted the key. Your team has 1 distribution certificate of Apple's 3." or "Apple refused the key: …". */
  text: string;
}

/** The owner's App Store Connect API key, as far as the site sees it (the Issuer ID and the .p8 are never sent back). */
export interface IosAscKeyInfo {
  /** The Key ID's last 4 characters. */
  endsIn: string;
  savedAt: string;
  check: IosCheck | null;
  /** The Apple team (10 characters), learned through the API (a certificate's or a registered bundle id's team); null until known. */
  teamId: string | null;
  /** The key may register bundle ids and make certificates and profiles: a Team key with the Admin role (Apple: "Only the
   * Account Holder or Admin role can create distribution certificates"; App Manager suffices only with a certificate the
   * owner already has, PUT /me/ios/certificate); false: the check says which key to make instead; null: not known yet. */
  canProvision: boolean | null;
}

/** The owner's Codemagic API token, as far as the site sees it. */
export interface IosCodemagicInfo {
  /** The token's last 4 characters. */
  endsIn: string;
  savedAt: string;
  check: IosCheck | null;
  /** TypePlay's builder app is in that Codemagic account (added with the token when it was saved). */
  appReady: boolean;
}

/** The distribution certificate the builds sign with: one per Apple team, reused by every game and build (Apple caps
 * them per team, so a build never makes a new one when one can be reused). */
export interface IosCertificateInfo {
  /** ours: the private key TypePlay made for this team (the first build makes its certificate); own: the private key
   * of a certificate the owner already had (PUT /me/ios/certificate). */
  source: "ours" | "own";
  /** The certificate's end date (Apple: one year); null until the first build made or found it. */
  expiresAt: string | null;
  /** The team's distribution certificates at the last key check, and Apple's limit. */
  teamCount: number | null;
  teamMax: number;
}

/** GET /me/ios: the owner's iOS accounts, shared by all their games. */
export interface IosAccountState {
  /** False while the server's IOS_EXPORT is off for this account. */
  enabled: boolean;
  builder: IosBuilder;
  ascKey: IosAscKeyInfo | null;
  codemagic: IosCodemagicInfo | null;
  certificate: IosCertificateInfo | null;
}

/** PUT /me/ios/asc-key: Apple is asked first (read-only calls); saved only when it works. */
export interface SaveAscKeyBody {
  /** A UUID (App Store Connect > Users and Access > Integrations > App Store Connect API, above the keys). */
  issuerId: string;
  /** 10 capital letters and digits. */
  keyId: string;
  /** The text of the AuthKey_<keyId>.p8 file ("-----BEGIN PRIVATE KEY-----" …), at most 4 KB. */
  p8: string;
}

/** PUT /me/ios/codemagic: Codemagic is asked first; then TypePlay's builder app is added to that account (once). */
export interface SaveCodemagicBody {
  /** Codemagic, the personal account (free minutes are not given to teams) > Settings > Integrations > Codemagic API > Show. */
  token: string;
}

/** PUT /me/ios/certificate: sign with a distribution certificate the team already has (at Apple's limit, or to keep
 * one certificate for everything). 400 unless it is the private key of one of the team's distribution certificates. */
export interface SaveIosCertificateBody {
  /** PEM, RSA, unencrypted (PKCS#1 "BEGIN RSA PRIVATE KEY" or PKCS#8 "BEGIN PRIVATE KEY"), at most 8 KB. */
  privateKeyPem: string;
}

/**
 * queued (waits for the exporter) → exporting (Godot writes the Xcode project, about a minute) → uploading (the
 * project goes to storage the cloud Mac downloads it from) → building (Codemagic: a Mac starts, downloads, compiles) →
 * signing (with the team's distribution certificate and an App Store profile) → publishing (the upload to App Store
 * Connect) → done (Apple has it; IosBuild.testflight follows its processing) | failed | cancelled.
 */
export type IosBuildStatus = "queued" | "exporting" | "uploading" | "building" | "signing" | "publishing" | "done" | "failed" | "cancelled";

/** Why a build failed; `failMessage` says it in one plain sentence, and names the wizard step that fixes it. */
export type IosFailCode =
  | "toolchain" // our side: the exporter is broken (we are told; nothing for the owner to do)
  | "game" // the game's code stops the export: fix it in the chat (the first error line is quoted)
  | "check" // the Xcode project isn't what the server asked for (a game script changed it): not sent to the cloud Mac
  | "upload" // storing the project for the cloud Mac failed (try again)
  | "credentials" // Apple refused the key, or Codemagic the token (step "key" or "codemagic")
  | "agreement" // Apple wants the Account Holder to accept an updated agreement in App Store Connect first
  | "app_record" // no App Store Connect app with this bundle id (step "app")
  | "cert_limit" // the team is at Apple's certificate limit and none of them can be reused here
  | "minutes" // the Codemagic account has no build minutes left (its billing page)
  | "codemagic" // the cloud Mac's build failed (the failing step's last lines are in logTail)
  | "signing" // making or using the certificate or the profile failed
  | "publish" // App Store Connect refused the upload (Apple's reason, e.g. an icon with alpha, a used build number)
  | "timeout"
  | "interrupted"; // our server restarted while the build was on our side (exporting, uploading)

/** The game's iOS identity (set up once per game). */
export interface IosApp {
  /** Reverse-DNS, letters, digits, hyphens and dots, e.g. app.typeplay.cat-jump-k3x9p2m7qd; permanent once a build is in App Store Connect. */
  bundleId: string;
  /** The name under the icon on the phone, 30 letters max (the App Store's name is the listing's, AppStoreProgress.listing.name). */
  appName: string;
  /** What players see as the version, e.g. "1.0" (numbers and dots); only goes up. */
  version: string;
  /** The last build number given out; every build takes the next one above this and above Apple's highest. */
  buildNumber: number;
  /** Registered at Apple under the owner's team (POST …/ios/register does it with the owner's key). */
  bundleRegistered: boolean;
  /** The App Store Connect app with this bundle id (the owner makes it there once: Apple's API can't), once found. */
  appRecord: { id: string; name: string } | null;
  /** True once a build reached App Store Connect: a new bundle id then needs confirmBundleChange (it is a new app). */
  bundleLocked: boolean;
  /** iPhone only for now: the App Store then asks for iPhone screenshots only; iPads run it in iPhone mode. */
  devices: "iphone";
  createdAt: string;
}

/** One line of a build's checks (the Xcode project before it goes to the cloud Mac; the upload after). */
export interface IosCheckItem {
  id: "bundle" | "version" | "build" | "scripts" | "packages" | "plist" | "encryption" | "privacy" | "icon" | "certificate" | "upload";
  ok: boolean;
  text: string;
}

export interface IosBuild {
  /** "<projectId>-i<buildNumber>". */
  id: string;
  /** The game version it was built from. */
  versionN: number;
  /** IosApp.version at the time, e.g. "1.0". */
  version: string;
  buildNumber: number;
  status: IosBuildStatus;
  /** What happens now, in a few plain words ("Waiting for a Mac", "Compiling", "Signing with your certificate"). */
  step?: string;
  failCode?: IosFailCode;
  failMessage?: string;
  /** The last 4 KB of the output (ours, then the cloud Mac's failing step), secrets masked; the whole: GET …/log. */
  logTail?: string;
  /** The build's page on codemagic.io (the owner's own account); null on TypePlay's builder or before it started there. */
  codemagicUrl: string | null;
  /** A signed .ipa is kept on Codemagic (POST …/ipa-link gives a download link). */
  hasIpa: boolean;
  /** After done, Apple's processing (read with the owner's key): processing (usually 5-30 minutes); ready: in
   * TestFlight for internal testers; invalid: Apple refused it (failMessage says why). Null before done. */
  testflight: "processing" | "ready" | "invalid" | null;
  /** The cloud Mac minutes the build used (the owner's Codemagic minutes), once it ended there. */
  minutes: number | null;
  /** Empty until the export was checked. */
  checks: IosCheckItem[];
  godotVersion: string;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** While queued: how many exports are ahead of it. */
  queue?: { position: number };
}

/** GET /projects/:id/ios: everything the iOS page shows. */
export interface IosState {
  enabled: boolean;
  /** Null until setup. */
  app: IosApp | null;
  account: IosAccountState;
  /** Newest first, at most 20. */
  builds: IosBuild[];
  /** Builds still allowed today (abuse guards that also spare the owner's Codemagic minutes). */
  limits: { perGameToday: number; perUserToday: number };
}

/** POST /projects/:id/ios: the game's iOS identity. */
export interface SetupIosBody {
  /** Default: the Android package name with "_" as "-" when set up, else app.typeplay.<slug>-<projectId>. */
  bundleId?: string;
  /** Default: the game's name, cut to 30. */
  appName?: string;
}

/** PATCH /projects/:id/ios. */
export interface UpdateIosBody {
  appName?: string;
  /** Free until the first upload; then only with confirmBundleChange: true (a new bundle id is a new app). */
  bundleId?: string;
  confirmBundleChange?: boolean;
  /** Only upwards ("1.0" → "1.1"); the build number starts again above Apple's highest either way. */
  version?: string;
}

/** POST /projects/:id/ios/builds: queue a build to TestFlight. */
export interface StartIosBuildBody {
  /** The game version to build; the current one when not given. */
  version?: number;
}

/** POST /projects/:id/ios/builds/:bid/ipa-link: a link to the signed .ipa (made with the owner's Codemagic token). */
export interface IosLink {
  url: string;
  expiresAt: string;
}

/** The App Store wizard's steps, in order: (a) the Apple account, (b) the App Store Connect key, (c) Codemagic, (d) the
 * bundle id, name and the app in App Store Connect, (e) the build to TestFlight, (f) the store pictures and texts,
 * (g) the App Store Connect steps. Statuses as in the Play wizard. */
export type AppStoreStepId = "account" | "key" | "codemagic" | "app" | "build" | "listing" | "console";

export interface AppStoreStep {
  id: AppStoreStepId;
  status: PlayStepStatus;
}

/** The App Store Connect steps the wizard lists, in order (the site writes each one; the server counts them for "done").
 * agreements: the Account Holder accepted the latest agreements (Business); app-info: subtitle, category, content
 * rights; age-rating: the questionnaire; privacy: the privacy policy URL and App Privacy ("Data Not Collected");
 * pricing: Free and the countries; trader: the EU trader status; testflight: an internal group with the owner in it;
 * version: screenshots, texts, support URL, copyright, the build; review: App Review information and notes; submit:
 * Add for Review (the owner sends it; TypePlay never does in this version). */
export type AppStoreConsoleStepId =
  | "agreements" | "app-info" | "age-rating" | "privacy" | "pricing" | "trader" | "testflight" | "version" | "review" | "submit";

/** The App Store's game categories (App Store Connect API appCategories, GAMES subcategories; read 2026-12-14). */
export type AppStoreCategory =
  | "GAMES_ACTION" | "GAMES_ADVENTURE" | "GAMES_BOARD" | "GAMES_CARD" | "GAMES_CASINO" | "GAMES_CASUAL" | "GAMES_FAMILY"
  | "GAMES_MUSIC" | "GAMES_PUZZLE" | "GAMES_RACING" | "GAMES_ROLE_PLAYING" | "GAMES_SIMULATION" | "GAMES_SPORTS"
  | "GAMES_STRATEGY" | "GAMES_TRIVIA" | "GAMES_WORD";

/** What the owner told the wizard or ticked, saved per game on the server (PATCH merges; every field may be null / empty). */
export interface AppStoreProgress {
  account: {
    /** individual: the owner's own name is the seller; organization: a company, needs a D-U-N-S number. */
    kind: "individual" | "organization" | null;
    /** "I have an Apple Developer account and it is active ($99 a year)." */
    ready: boolean;
  };
  /** The listing as the owner edited it; a null text is still the draft (which follows the game as it changes). */
  listing: {
    /** The App Store name, ≤ 30 (unique on the App Store). */
    name: string | null;
    /** ≤ 30. */
    subtitle: string | null;
    /** Promotional text, ≤ 170. */
    promo: string | null;
    /** ≤ 4,000. */
    description: string | null;
    /** Comma-separated, ≤ 100 bytes. */
    keywords: string | null;
    category: AppStoreCategory | null;
    /** A second game category, or none. */
    category2: AppStoreCategory | null;
    /** The contact email for App Review and the privacy policy (the owner's, ≤ 254). */
    email: string | null;
    /** The seller or developer name on the privacy policy and the copyright line (≤ 80). */
    developer: string | null;
    /** https only, ≤ 500; null with hostedPrivacy: TypePlay's page for this game. */
    privacyUrl: string | null;
    /** https only, ≤ 500 (Apple asks every app for one). */
    supportUrl: string | null;
    /** Use the privacy page TypePlay hosts for this game (only when AppStoreState.privacyPage is not null). */
    hostedPrivacy: boolean;
    /** Notes for App Review, ≤ 4,000. */
    reviewNotes: string | null;
  };
  /** The screenshots picked for the listing, in order (AppStorePicture.name of kind "shot"), 1-10; null = the default pick. */
  shots: string[] | null;
  /** The owner confirmed the suggested age-rating answers fit the game. */
  ratingConfirmed: boolean;
  /** The owner confirmed "Data Not Collected" fits the game (true for a game made here today: no network, no accounts, no ads). */
  privacyConfirmed: boolean;
  /** App Store Connect steps ticked. */
  consoleDone: AppStoreConsoleStepId[];
  updatedAt: string | null;
}

/** PATCH /projects/:id/appstore: any part of AppStoreProgress (objects merge one level deep; a field sent as null clears it). */
export type UpdateAppStoreBody = {
  account?: Partial<AppStoreProgress["account"]>;
  listing?: Partial<AppStoreProgress["listing"]>;
  shots?: string[] | null;
  ratingConfirmed?: boolean;
  privacyConfirmed?: boolean;
  /** The whole list of ticked steps (replaces the saved one). */
  consoleDone?: AppStoreConsoleStepId[];
};

/** One App Store picture. GET /projects/:id/appstore/files/:name returns it (owner only). */
export interface AppStorePicture extends Omit<PlayPicture, "kind"> {
  /** icon: 1024×1024 PNG with no alpha (the same picture the build puts in the app); shot: an iPhone screenshot at the size Apple requires (Dynamic Island, medium display). */
  kind: "icon" | "shot";
}

/** The App Store pictures. The icon is there as soon as the game has a picture; the screenshots after a pictures job. */
export interface AppStoreAssets {
  /** none: never made; making: the capture runs; done; failed (failMessage says why, in one sentence). */
  status: "none" | "making" | "done" | "failed";
  /** The game version the screenshots were taken from. */
  versionN: number | null;
  orientation: "portrait" | "landscape" | null;
  icon: AppStorePicture | null;
  /** 1206×2622 (portrait) or 2622×1206 (landscape) PNG, no alpha (the size class Apple requires, 2026-12); the picked ones first. */
  shots: AppStorePicture[];
  madeAt: string | null;
  failMessage?: string;
  /** Picture sets still allowed today for this game. */
  leftToday: number;
}

/** The texts drafted by code (no AI): what the listing holds while the owner hasn't edited a field. */
export interface AppStoreDraft {
  name: string;
  subtitle: string;
  promo: string;
  description: string;
  keywords: string;
  category: AppStoreCategory;
  /** "2026 <developer>". */
  copyright: string;
  /** For App Review: what the game is, its controls, "no sign-in, no purchases, no data collected". */
  reviewNotes: string;
  /** The privacy policy, filled in (app name, developer, email, date). */
  privacy: string;
  /** Content rights: true when the game uses files from TypePlay's free (CC0) libraries: "Yes, it contains third-party
   * content, and I have the rights" (CC0); false: drawn in code, "No". */
  thirdPartyContent: boolean;
}

/** One suggested answer for Apple's age-rating questionnaire, from the game's genre and tags (the shape of the Play one). */
export type AppStoreRatingAnswer = PlayRatingAnswer;

export interface AppStoreRating {
  answers: AppStoreRatingAnswer[];
  /** What the rating will likely be, e.g. "4+" or "9+". */
  likely: string;
  /** "From the game's genre: Shooter". */
  basis: string;
}

/** One line of the check before the owner submits. */
export interface AppStoreCheckItem {
  id:
    | "bundle" | "appRecord" | "build" | "testflight" | "icon" | "shots" | "name" | "subtitle" | "promo" | "description"
    | "keywords" | "category" | "email" | "privacy" | "support" | "rating" | "dataCollection";
  group: "app" | "build" | "listing" | "declarations";
  /** ok; fail: Apple would refuse it; warn: allowed, worth a look; todo: nothing to check yet. */
  status: "ok" | "fail" | "warn" | "todo";
  /** One plain sentence. */
  text: string;
  /** The step that fixes it. */
  step?: AppStoreStepId;
}

/** GET /projects/:id/appstore: everything the wizard shows. */
export interface AppStoreState {
  app: IosApp;
  account: IosAccountState;
  /** The game's current version. */
  currentVersion: number;
  /** The newest build of the current version (any status), else null. */
  build: IosBuild | null;
  /** The newest done build of an older version, when the current one has none (the wizard says "build it again"). */
  olderBuild: IosBuild | null;
  steps: AppStoreStep[];
  progress: AppStoreProgress;
  draft: AppStoreDraft;
  assets: AppStoreAssets;
  rating: AppStoreRating;
  checks: AppStoreCheckItem[];
  /** Deep links into App Store Connect for this app (null until the app record is found). */
  links: { app: string | null; testflight: string | null };
  genre: Genre | null;
  /** TypePlay's hosted privacy page for this game: null when this server offers none. `live`: on and shown at `url`. */
  privacyPage: { url: string; live: boolean } | null;
}

// ---- The Windows build and the Steam guide (2026-12-15; apps/server/README.md "Windows export") -----------------------
// /games/<id>/steam: a Windows build of the game's current version (a zip with one .exe: Godot's Windows export of the
// committed files, the game inside it, its icon and name set) and the steps from it to a ready Steam store page, which the
// owner finishes in their own Steamworks account. TypePlay never uploads to Steam and has no Steam sign-in. Owner only
// (another account: 404; a member: 403 owner_only); paid plans, no credits (Free reads the state, every write is 403
// plan_no_export: Android's rule); 503 windows_off while the server's WINDOWS_EXPORT is off (Me.features.windows false or
// absent). No AI call: the store pictures come from a headless capture (the Play wizard's store job, --device steam), the
// texts and the AI-disclosure answers are drafted by code from what the game's records say.

/** The guide's steps (their order: apps/server/src/steam/logic.ts STEP_IDS, saved by id, never by place). */
export type SteamStepId = "build" | "account" | "pictures" | "texts" | "upload" | "release";
/** As the Play wizard's: todo, done, or attention (was done, now needs a look: a build or pictures of an older version). */
export type SteamStepStatus = "todo" | "done" | "attention";
export interface SteamStep {
  id: SteamStepId;
  status: SteamStepStatus;
}

/** A Windows build or a pictures set: none yet, being made, kept, or the last one failed (the one before stays, if any). */
export type SteamJobStatus = "none" | "making" | "done" | "failed";

/** The game's Windows build (the latest; a new one replaces it). */
export interface WindowsBuild {
  status: SteamJobStatus;
  /** "<projectId>-w<n>" of the kept build; null before the first. */
  id: string | null;
  /** The game version it was built from. */
  versionN: number | null;
  /** The zip's size and SHA-256, once done. */
  bytes?: number;
  sha256?: string;
  /** Where the .exe's icon came from: the owner's PNG, the game's icon, its start screen, or Godot's own (none). */
  icon?: "own" | "game" | "poster" | "none";
  madeAt?: string;
  /** The file is deleted 30 days after it was made ("Build again" afterwards); past it, `expired` is true. */
  expiresAt?: string;
  expired?: boolean;
  /** While making: when it started. */
  startedAt?: string;
  /** The last build's failure, one plain sentence (the kept build, if any, stays downloadable). */
  failMessage?: string;
  /** "game": the game's own code stopped the build (an error, or a crash when it closes): the fix is in the chat, so the
   * page leads there first (the Play wizard's Android build does the same). */
  failCode?: "game";
  /** The last 4 KB of a failed build's output, behind "Details". */
  logTail?: string;
  /** The zip's name ("<slug>-windows-v<n>.zip") and the .exe's name inside it ("<slug>.exe"). */
  zipName: string;
  exeName: string;
  /** Builds still allowed today (10 a game a day). */
  leftToday: number;
}

/** Steam's capsules and library pictures, by Steam's own names (apps/web/src/content/steam.ts has their sizes and sources). */
export type SteamCapsuleRole = "header" | "small" | "main" | "vertical" | "library_capsule" | "library_hero" | "library_logo";

export interface SteamPicture {
  /** shot-N.png, capsule-header.jpg, capsule-small.jpg, capsule-main.jpg, capsule-vertical.jpg, library-capsule.jpg,
   * library-hero.jpg, library-logo.png. */
  name: string;
  kind: "shot" | "capsule";
  role?: SteamCapsuleRole;
  width: number;
  height: number;
  bytes: number;
  format: "png" | "jpeg";
  alpha: boolean;
  /** The start screen (a title panel): Steam wants pictures of play, so it is listed last. */
  start?: true;
}

export interface SteamAssets {
  status: SteamJobStatus;
  versionN: number | null;
  /** Screenshots (1920×1080, best first) and the seven capsules of the kept set. */
  shots: SteamPicture[];
  capsules: SteamPicture[];
  madeAt: string | null;
  failMessage?: string;
  /** Sets still allowed today (6 a game a day, as the Play wizard's). */
  leftToday: number;
}

/** What the owner has told the guide (saved per game; PATCH merges one level deep, null clears). */
export interface SteamProgress {
  /** Their own Steamworks account: made and the Steam Direct fee paid; the day they paid it (YYYY-MM-DD), for the wait. */
  account: { ready: boolean; feePaidOn: string | null };
  /** The App ID and the Windows depot's ID from Steamworks (digits), which the upload script needs. */
  appId: string | null;
  depotId: string | null;
  /** The build is uploaded, set live on the default branch, and played through Steam (Valve's pre-review check). */
  uploaded: boolean;
  /** The pictures are on the store page. */
  picturesUp: boolean;
  /** The texts as the owner edited them (null: the draft). */
  texts: { short: string | null; about: string | null; steamAi: string | null; itchAi: string | null };
  /** The texts and the content survey's AI answers are filled in on Steam. */
  textsDone: boolean;
  /** The day the store page went public as Coming Soon (YYYY-MM-DD); the store page and the build sent for review. */
  release: { comingSoonOn: string | null; pageSent: boolean; buildSent: boolean };
}

/** UpdateSteamBody: any of SteamProgress's fields; objects merge one level deep. */
export type UpdateSteamBody = {
  account?: Partial<SteamProgress["account"]>;
  appId?: string | null;
  depotId?: string | null;
  uploaded?: boolean;
  picturesUp?: boolean;
  texts?: Partial<SteamProgress["texts"]>;
  textsDone?: boolean;
  release?: Partial<SteamProgress["release"]>;
};

/** What the AI-disclosure drafts are made from: TypePlay's own records of this game (the runs, the asset list). */
export interface SteamAiFacts {
  /** The AI models that wrote the game's code in its builds and changes ("Claude Haiku", "Claude Sonnet", "Claude Opus"). */
  models: string[];
  /** Pictures and animations drawn by that code, and sounds made by it (the Assets list's "made in code"). */
  codeArt: boolean;
  codeSound: boolean;
  /** Files from TypePlay's free 3D library, by their credit line ("Car Kit by Kenney (www.kenney.nl), CC0 1.0"). */
  library: string[];
  /** Other files in the game with no recorded source (a picture the owner asked to use, a file the AI added). */
  files: string[];
  /** Pictures the owner attached to the game's chat messages (references, or files they asked to put in). */
  pictures: number;
}

/** The drafts by code, shown until the owner edits them (texts null in SteamProgress). */
export interface SteamDraft {
  /** The store page's short description and "About this game". */
  short: string;
  about: string;
  /** For Steam's content survey, its AI section (Pre-Generated and Live-Generated), and for itch.io's "Generative AI
   * disclosure" field. Each says only what TypePlay's records show and that the owner answers for what they submit. */
  steamAi: string;
  itchAi: string;
  facts: SteamAiFacts;
}

/** GET /projects/:id/steam: everything the guide shows. */
export interface SteamState {
  currentVersion: number;
  build: WindowsBuild;
  assets: SteamAssets;
  steps: SteamStep[];
  progress: SteamProgress;
  draft: SteamDraft;
  /** SteamPipe's app build script for this game (the owner's App ID and depot ID filled in when given), its file name
   * and the steamcmd line that runs it. */
  upload: { script: string; scriptName: string; command: string };
  /** Release dates worked out from Valve's waits (null until the day it starts from is given): the fee + 21 days, the
   * Coming Soon page + 14 days; `earliest` the later of the two. YYYY-MM-DD. */
  dates: { afterFee: string | null; afterComingSoon: string | null; earliest: string | null };
}

// ---- The public gallery (2026-10-18; PLAN.md "Better than the competitors" #9) -------------------
// typeplay.app/explore: the games their makers chose to show (shared, then "Show it in the gallery"),
// not hidden by an admin, with a build. Nothing here needs a sign-in.

/** The genre skill the game was built with (its folder's GENRE file); null when none fitted. */
export type Genre = "runner" | "platformer" | "puzzle" | "racer" | "shooter" | "towerdefence" | "arcade" | "adventure";
/** popular: most played in the last 7 days first; new: the latest to join the gallery first; all: every game A to Z (2026-10-27). */
export type GallerySort = "popular" | "new" | "all";

/** One game in the gallery. */
export interface GalleryGame {
  id: string;
  name: string;
  orientation: Orientation;
  /** As PublicGame.platform. Added 2026-10-25. */
  platform: Platform | null;
  buildId: string;
  /** <games origin>/builds/<buildId>/poster.png exists. */
  poster: boolean;
  /** The game's icon (2026-12-04): a 1024x1024 PNG at <games origin>/<icon> (the owner's own, else the playing build's
   * builds/<buildId>/icon.png); null: none yet, show the picture as before. */
  icon: string | null;
  /** The build has a picture of play at <games origin>/builds/<buildId>/play.png (2026-12-04): the gallery card's picture in
   * the icons look; false: the start screen (poster) as before. */
  shot: boolean;
  /** All-time plays (the card says "1.2K plays"). */
  plays: number;
  /** Plays in the last 7 days, today included (UTC days): what Popular sorts by. */
  playsWeek: number;
  genre: Genre | null;
  /** When it first went into the gallery: what New sorts by (taking it out and back keeps this date). */
  listedAt: string;
}

/** GET /public/gallery?sort=popular|new|all&genre=&q=&cursor=&limit=: most played this week, newest, or A to Z first. */
export interface GalleryPage {
  games: GalleryGame[];
  /** Pass as ?cursor= with the same sort, genre and q for the next page; null on the last page. */
  next: string | null;
  /** First pages only (no cursor; 2026-10-27): how many games match the genre and the search, all pages together. */
  total?: number;
  /** First pages only (2026-10-27): the games in the whole gallery per genre (no search, no genre filter), a genre with
   * none left out. What the genre filter offers. */
  genres?: Partial<Record<Genre, number>>;
}

/** Why someone reports a game: the terms' "What you may not do", in player words. */
export type ReportReason = "sexual" | "hate" | "copied" | "scam" | "other";

/** POST /public/games/:id/report. */
export interface ReportBody {
  reason: ReportReason;
  /** Anything else to say, up to 500 letters. */
  text?: string;
}

// ---- Notifications (2026-10-29) -------------------------------------------------------------
// A build that ended is told to the player wherever they are: its game's page (the chat, as before), every other page
// of the site through the account's stream, GET /me/events (a small notice, and the tab's title and icon while the tab
// is in the background), and the devices that turned notifications on, by Web Push (POST /me/push turns one on). All of
// it comes from the API's one end-of-run place (apps/server/src/runs/runs.service.ts `ended`). The player's own Stop is
// never told: they know.

/** ready: a new version to play. toobig: the size check stopped a change as too big for its AI (no version; the chat
 * offers the bigger AI). asked: the AI asks a few questions before it builds (2026-11-04; nothing built until they are
 * answered). failed: it didn't build, or didn't start (failed, refused, timed out, interrupted, or it left the queue
 * without starting): nothing was charged. */
export type NoticeKind = "ready" | "toobig" | "asked" | "failed";

/** One build's end, as the notifications say it: the same words in the site's notice and the device's notification. */
export interface RunNotice {
  kind: NoticeKind;
  projectId: string;
  /** The answer that ended; also the device notification's tag ("run-<messageId>"), so each end shows once per device. */
  messageId: string;
  /** Not the end yet (2026-12-26): a new game can be played while the rest of it is built (its device tag is
   * "run-<messageId>-early"). The build's end comes as a second notice with the same `messageId` and takes its place. */
  early?: boolean;
  /** The game's name as it is now (a first build that worked has the name the AI gave it). */
  name: string;
  /** The game's name and what happened, a few plain words: "Spike Cat is ready". Always starts with `name`. */
  title: string;
  /** One or two plain sentences under it: "Version 3 is in. Play it now." */
  body: string;
  /** The game's page on the site: "/games/<id>". */
  url: string;
  /** When the build ended (ISO). */
  at: string;
}

// ---- The Tune panel (2026-11-22; PLAN.md "Better than the competitors" #6) --------------------------
// The game agent keeps a game's tunable numbers in its folder's tuning.json (packages/agent/tools/tuning.mjs holds the
// rules; the game reads them through lib/tuning.gd). The site shows each as a slider beside the game: numbers being
// tried reload the game frame with them (play.html `tune`), with no AI and no save; keeping them is a new version made
// with no AI and no credits (the web build exported again, the Android builds and the download carry them).

/** One of a game's tunable numbers. */
export interface Tunable {
  /** The name the game reads ("gravity"); the key in values. */
  name: string;
  /** The player's words ("Jump power"), at most 24 letters. */
  label: string;
  /** A short word after the number ("×", "s", "lives"); "" when none. */
  unit: string;
  min: number;
  max: number;
  step: number;
  /** The AI's number; Reset goes back to it. */
  default: number;
  /** The number the game plays with now: the player's kept one, else the default. */
  value: number;
}

export interface TuningView {
  /** The version these numbers are from (the current one); null before the first build. */
  version: number | null;
  /** In the file's order; [] when the game has none yet (older games get them with their next AI change). */
  tunables: Tunable[];
}

/** PUT /projects/:id/tuning: the numbers to keep, by name (any of the game's; the rest keep theirs). The server clamps
 * each to its min..max and step. A number equal to its default is a reset. */
export interface TuneRequest {
  values: Record<string, number>;
}

export interface TuneResult {
  /** The game with its new version playing (unchanged when no number changed). */
  project: Project;
  tuning: TuningView;
}

// ---- Requests ------------------------------------------------------------------------------

/** POST /projects: make a new game from a sentence and start building it at once. */
export interface CreateProjectBody {
  prompt: string;
  model: ModelChoice;
  effort?: Effort;
  confirm?: boolean;
  /** The screens to make it for. Left out: the agent picks one shape (portrait first). Added 2026-10-25. */
  platform?: Platform;
  /** The genre to build it as (one at most). Left out: the AI picks one from the idea, or none. Added 2026-10-27. */
  genre?: Genre;
  /** Tags to build it with, several at once (of 2d, 25d and 3d one at most; not both cozy and hard, nor firstperson and thirdperson; firstperson and thirdperson are 3d, so never with 2d or 25d). Left out or []: none. Added 2026-10-27. */
  tags?: GameTag[];
  /** Pictures for the AI to build from (2026-11-04): up to 10 ids from POST /attachments, in their order. They are
   * references (look, colours, characters, layout) unless the prompt asks for one to be used in the game itself. */
  images?: string[];
  /** "Ask me first" (2026-11-04): the AI may ask up to 3 short questions before it builds, only when the idea leaves a
   * real gap (what you play, the goal, the controls, the look). Left out: false, it builds at once. */
  ask?: boolean;
  /** A random key of this create (2026-12-26): the same key again answers with the game it made, not a second one. */
  key?: string;
}

/** POST /projects/:id/messages: ask for a change. 409 while a run is active or waiting in line on this project. */
export interface SendMessageBody {
  /** Required, except with `answers` (then the API writes the player's message from them). */
  text?: string;
  model: ModelChoice;
  effort?: Effort;
  confirm?: boolean;
  /** Pictures sent with it (2026-11-04): up to 10 ids, each from POST /attachments or an earlier message of this game (a
   * picture sent again is copied for this message). */
  images?: string[];
  /** "Ask me first" for this change (2026-11-04), as CreateProjectBody.ask. Ignored when it answers questions (the AI
   * asks once per request). */
  ask?: boolean;
  /** The answers to the open questions (the game's newest message asked them), one per question in their order: the
   * answer's words (a tapped one, or the player's own, up to 120 letters), or null for You decide. 400 when no questions
   * are open. A message with `text`, while questions are open, is their answer in the player's own words, with `answers`
   * too when some were tapped. Either way the build gets the request asked about, the questions and the answers, and
   * never asks again; sent on the AI and effort the questions were asked on, the price agreed then holds (no
   * needs_confirm). */
  answers?: (string | null)[];
}

/** PATCH /me (2026-11-04): what the player changes about their account here. Answers with Me. */
export interface UpdateMeBody {
  /** "Ask me first" as the player leaves the tick: on /create (`new`) or in a game's chat (`edit`). */
  askFirst?: { new?: boolean; edit?: boolean };
}

/** POST /projects/:id/restore: make an old version the current one (as a new version). */
export interface RestoreBody {
  n: number;
}

/** PATCH /projects/:id: rename (1-60 letters; later builds keep it), share or unshare, and show it in the gallery or not
 * (`listed`, only while shared), and the game's public line (`ownerPitch`, 2026-11-20: one line of plain text, 1-150
 * letters, no links; null goes back to the AI's line). Sharing, the gallery and the line are the owner's (403 owner_only). */
export interface UpdateProjectBody {
  name?: string;
  shared?: boolean;
  listed?: boolean;
  ownerPitch?: string | null;
}

/** DELETE /me: closes the account. `confirm` must be exactly "DELETE" (the user typed it). */
export interface DeleteAccountBody {
  confirm: "DELETE";
}

/** What a checkout buys: a plan (one at a time: a second plan is a change on the billing page) or the credit pack. */
export type CheckoutItem = "plan:medium" | "plan:high" | "plan:ultra" | "plan:ultraplus" | "pack";

/**
 * POST /billing/checkout: opens a Paddle transaction for the overlay. `consentVersion` is the wording
 * version of the tick box the user ticked (the site's current one; another version is refused, so a
 * stale page can't record old wording) and `acceptedTerms` says the acceptance line was shown.
 */
export interface CheckoutBody {
  item: CheckoutItem;
  consentVersion: string;
  acceptedTerms: true;
}

/** POST /billing/plan-change: the paid plan to move to (up now, down at the renewal). */
export interface PlanChangeBody {
  plan: Exclude<PlanId, "free">;
}

/**
 * POST /beta/code (beta 1, 2026-10-25): a beta code typed on the closed-beta page by someone signed in but not invited.
 * Six digits (spaces and dashes are ignored). A right code invites that email and adds the code's credits once.
 */
export interface BetaCodeBody {
  code: string;
}

export interface BetaCodeResult {
  /** Credits the code added to the account (0 when the account was already in). */
  credits: number;
}

/**
 * GET, POST and DELETE /beta/waitlist (2026-11-19): someone signed in but not invited asks to be told when TypePlay opens
 * to everyone (the closed-beta page's "Tell me when it opens"), or takes it back. Each answers the state after.
 */
export interface WaitlistState {
  /** On the list. */
  on: boolean;
  /** The address the email goes to: the one signed in. */
  email: string;
  /** When they asked (ISO); null when not on the list. */
  askedAt: string | null;
}

/**
 * POST /me/push (notifications, 2026-10-29): this device turns notifications on. The browser's own subscription, as
 * PushSubscription.toJSON() gives it: the push service's address for this browser and the keys to encrypt for it. One
 * row per address: an address another account had moves to this one. At most 20 devices per account (the oldest goes).
 */
export interface PushSubscriptionBody {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

/** DELETE /me/push: this device turns notifications off (and at sign-out). Only the device's own address is needed. */
export interface PushEndpointBody {
  endpoint: string;
}

/**
 * POST /feedback (beta 1, 2026-10-23): "Send feedback" from the account menu or a game's More menu. `text` (what happened)
 * and `expected` take up to 4,000 letters each, line breaks kept. `gameId` and `messageId` attach the user's own game and
 * one of its messages (the tick box); the API notes the version playing then. The browser comes from the request's
 * User-Agent header. At most 10 a day per user.
 */
export interface FeedbackBody {
  text: string;
  expected?: string;
  /** The site's path it was sent from, e.g. "/games/k3x9p2m7qd" (no query string). */
  page: string;
  gameId?: string;
  messageId?: string;
}

// ---- Responses -----------------------------------------------------------------------------
// GET  /me                       -> Me
// GET  /projects                 -> ProjectSummary[]   (newest first)
// POST /projects                 -> Project            (status "running", or "queued" when every builder is busy; its first two messages are the prompt and the agent message)
// GET  /projects/:id             -> Project
// POST /projects/:id/messages    -> Project            (with the new user + running agent message)
// POST /projects/:id/restore     -> Project
// POST /projects/:id/cancel      -> Project            (stops the active run: on a paid plan the AI it used until then is charged, on Free nothing; or takes a waiting one out of the line, never charged; the game stays at its last version)
// GET  /estimate?kind=new|edit&model=fast|smart|best[&effort=low|medium|high]   -> Estimate
// GET  /projects/:id/events      -> text/event-stream of RunEvent (see below)
//
// Added 2026-10-18 (account, game management, share pages):
// PATCH  /projects/:id           -> Project            (UpdateProjectBody: rename, share / unshare)
// DELETE /projects/:id           -> { ok: true }       (stops a running build first; removes the game, its versions,
//                                                       messages, files, published builds and share page)
// GET    /projects/:id/download  -> application/zip    (the Godot project at its current version, without .godot/ and
//                                                       export/, plus README.txt; 409 busy while building, 404 before a build)
// GET    /me/usage?cursor=&limit= -> UsagePage         (credit history, newest first; limit 1-100, default 25)
// GET    /me/export              -> AccountExport      (as a download: Content-Disposition: attachment)
// DELETE /me                     -> { ok: true }       (DeleteAccountBody; stops builds, deletes every game, the ledger,
//                                                       the user and the sign-in record; the next call is 401)
// GET    /public/games/:id       -> PublicGame         (no sign-in; 404 unless shared and built)
//
// Added 2026-10-18 (the public gallery and play counts; PLAN.md "Better than the competitors" #9):
// PATCH  /projects/:id           { listed }: show it in the gallery or not (400 unless shared; unsharing takes it out too)
// GET    /projects, /projects/:id  ProjectSummary gains listed, galleryHidden and plays (all time)
// GET    /public/gallery?sort=popular|new&cursor=&limit= -> GalleryPage   (no sign-in; limit 1-48, default 24; listed, shared,
//                                                       not hidden, built; popular = plays in the last 7 days)
// GET    /public/games/:id       PublicGame gains plays
// POST   /public/games/:id/play  -> 204                (no sign-in, no body: the share page's game started, one more play for the
//                                                       game today. Nothing about the visitor is kept; an address past its limit
//                                                       (held in memory only) or a game that isn't shared gets 204 all the same)
// POST   /public/games/:id/report -> 204               (ReportBody; no sign-in; 400 bad_request, 404 not shared, 429 too_many)
//
// Added 2026-10-20 (payments part 1, the credit ledger; docs/payments-design.md):
// GET  /me                       credits.expiring: the credits ending soonest (Free: this month's; plans: the carried month)
// GET  /me/usage, GET /me/export UsageEntry.kind gains "expire" and "reversal"; "what" says e.g. "Free credits ended"
// POST /projects, POST /projects/:id/messages   402 free_paused when Free builds have cost $20 of AI today across TypePlay
// Free credits: 20 at sign-up and 20 more a month (unused ones end with the month); plan credits carry over one month.
//
// Added 2026-10-20 (payments part 2, Paddle; docs/payments-design.md §5-7, §9):
// GET  /me                       billing: MeBilling (mode, status, pendingPlan, periodEndsAt, cancelsAt, hold)
// POST /webhooks/paddle          Paddle only (no sign-in: the Paddle-Signature header is the check) -> { ok: true }
// POST /projects, POST /projects/:id/messages   403 billing_hold while a payment is disputed (chargeback)
// DELETE /me                     cancels the subscription at Paddle first; 409 billing_busy within the hour before a
//                                renewal, 503 billing_off when Paddle doesn't answer ("Try again in an hour")
//
// Added 2026-10-22 (the payments review): GET /me/export gains `payments` (each with the tick box's version and time)
// and `billing`; PlanChangePreview gains `taxNowUsd` (optional); a plan or renewal payment refunded in full ends the
// plan at once (Me.plan free, the subscription left as it is at Paddle).
//
// Added 2026-11-04 (pictures in the game builder: players attach reference pictures they made or generated elsewhere):
// POST   /attachments            -> 201 Attachment     (the body is the picture's bytes, PNG, JPEG or WebP by content, at most
//                                                       10 MB: 400 bad_request in one plain sentence otherwise, 413 past
//                                                       10 MB; metadata such as a phone's location is removed; 429
//                                                       too_many past 30 waiting to be sent or 120 an hour)
// DELETE /attachments/:id        -> { ok: true }       (a picture not sent yet; 404 otherwise)
// GET    /attachments/:id        -> image/png|jpeg|webp (the clean picture, at most 2048 px; its owner only, 404 for anyone else)
// GET    /attachments/:id/thumb  -> image/webp         (at most 320 px; the same rule)
// POST   /projects, POST /projects/:id/messages   `images`: up to 10 ids (400 when one is gone or another's); Message.images
// Deleting a game, or the account, deletes its pictures; one never sent is deleted after a day.
//
// Added 2026-10-20 (payments part 3, the billing endpoints; docs/payments-design.md §7-9):
// GET    /billing                       -> BillingInfo          (the plan, the subscription, credits by part, payments, consent)
//   Every route here that calls Paddle: 429 too_many past 20 a minute per user.
// POST   /billing/checkout              -> { transactionId }    (CheckoutBody; the browser opens Paddle's overlay with it)
// GET    /billing/checkout/:id          -> CheckoutStatus       (completed once the payment is on the account)
// POST   /billing/checkout/:id/verify   -> CheckoutStatus       (no webhook in 20 s: the API asks Paddle and applies the payment itself)
// GET    /billing/plan-change?plan=     -> PlanChangePreview    (what an upgrade costs now, or that a downgrade waits for the renewal)
// POST   /billing/plan-change           -> PlanChangePreview    (PlanChangeBody; up: the card is charged and the credits follow in a
//                                                                moment; down: pendingPlan until the renewal)
// DELETE /billing/plan-change           -> { ok: true }         (undo a waiting downgrade)
// POST   /billing/cancel                -> { cancelsAt }        (at the end of the paid period; the plan and its credits stay until then)
// DELETE /billing/cancel                -> { ok: true }         ("Keep my plan")
// POST   /billing/portal                -> PortalLinks          (Paddle's portal: invoices, the card, withdrawal)
// Their errors: 503 billing_off (no keys, sandbox billing not for this user, or Paddle not answering), 403 plan_required
// (a pack on Free), 403 billing_hold, 409 billing_busy (a plan while subscribed, a pending change, a renewal within the
// hour, a declined card), 400 bad_request (an unknown item or plan, the tick box's wording version not current,
// acceptedTerms missing, "the plan you're on"), 404 not_found (another user's checkout).
//
// Added 2026-10-18 (Android export, package 7; docs/android-export-design.md §9; owner only):
// GET    /me                                     features: { android } (false = the server has no Android toolchain: hide the pill)
// GET    /projects/:id/android                   -> AndroidState        (no side effects; 404)
// POST   /projects/:id/android                   -> AndroidState        (SetupAndroidBody; makes the upload key; 403 plan_no_export,
//                                                                        409 busy (already set up) / name_taken, 400, 503 android_off)
// PATCH  /projects/:id/android                   -> AndroidState        (UpdateAndroidBody; 400, 409 name_taken / busy (package locked
//                                                                        without confirmPackageChange))
// POST   /projects/:id/android/builds            -> AndroidBuild        (StartAndroidBuildBody; 202, the queued row; 403, 404 (no setup, no
//                                                                        such version), 409 busy (a build of this game is queued or running,
//                                                                        or the game is being built), 429 too_many)
// POST   /projects/:id/android/builds/:bid/cancel -> AndroidBuild       (queued -> cancelled; running -> the job is killed; 404)
// GET    /projects/:id/android/builds/:bid/download -> the signed file  (Content-Disposition: attachment; filename="<slug>-v<versionCode>.<ext>";
//                                                                        APK as application/vnd.android.package-archive; 404, 410 expired)
// POST   /projects/:id/android/builds/:bid/link  -> AndroidLink         (a 10-minute no-sign-in link for the phone; 404)
// GET    /android/dl/:token                      -> the signed file     (no sign-in; the link above; Cache-Control: no-store; 404 after 10 min,
//                                                                        or when the build is gone). Where builds live in R2 the answer is a 302
//                                                                        to a presigned URL made at that moment (good for a few minutes, never
//                                                                        past the link's 10), also no-store: browsers and phones just follow it.
// GET    /projects/:id/android/icon              -> image/png          (the app's icon picture: the uploaded PNG, else the start-screen picture
//                                                                        a build would use; owner only; 404 without Android setup or a picture;
//                                                                        Cache-Control: private, max-age=300; the site fetches it with the sign-in header)
// GET    /projects/:id/android/key               -> application/zip    (<slug>-upload-key.jks + README.txt with the password; owner only,
//                                                                        5 downloads a day: 429 too_many)
// Progress: no new stream. GET /projects/:id/events emits { type: "android", build } on every status change of a
// build of that game; the Android page refetches GET /projects/:id/android on it. ProjectSummary.status is
// "exporting" while a build runs; chat, restore, download and delete answer 409 busy then.
//
// Added 2026-11-22 (the Google Play publish wizard; PLAN.md "Better than the competitors" #5; owner only, no credits):
// GET    /projects/:id/play                      -> PlayState           (no side effects; 403 plan_no_export on Free, 403 owner_only
//                                                                        for a member, 404 for anyone else or before Android setup,
//                                                                        503 android_off)
// PATCH  /projects/:id/play                      -> PlayState           (UpdatePlayBody; 400 bad_request naming the field)
// POST   /projects/:id/play/pictures             -> PlayState           (202: the feature graphic and screenshots of the current
//                                                                        version, a headless capture in the runner (~1 min); 409 busy
//                                                                        (one at a time; not while the game is built or an Android
//                                                                        build runs), 429 too_many (6 sets a day per game))
// GET    /projects/:id/play/files/:name          -> image/png | image/jpeg (icon.png, feature.jpg, shot-N.png; owner only;
//                                                                        Cache-Control: private, no-store; Vary: Authorization; nosniff)
// GET    /projects/:id/play/listing.zip          -> application/zip     (the icon, the feature graphic, the picked screenshots, the
//                                                                        texts as .txt and README.txt with the Play Console steps;
//                                                                        owner only; never the key: that stays GET …/android/key)
// GET    /public/privacy/:projectId              -> PlayPrivacyPage     (no sign-in; only while the owner has hostedPrivacy on and
//                                                                        the server offers privacy pages (PLAY_PRIVACY_PAGES=1); 404
//                                                                        otherwise; the site draws it at typeplay.app/privacy/<projectId>)
// Progress: GET /projects/:id/events emits { type: "play" } when the pictures job starts, ends or fails; the wizard
// refetches GET /projects/:id/play on it. While the pictures job runs the game is reserved like an Android build
// (ProjectSummary.status "exporting"; chat, restore and delete answer 409 busy).
//
// Added 2026-12-15 (the Windows build and the Steam guide; the block above them; owner only, no credits, no AI):
// GET    /me                                     features.windows (WINDOWS_EXPORT on for this account; absent/false: hide)
// GET    /projects/:id/steam                     -> SteamState          (no side effects; 404 for anyone not in the game, 403
//                                                                        owner_only for a member, 503 windows_off)
// PATCH  /projects/:id/steam                     -> SteamState          (UpdateSteamBody; 400 bad_request naming the field;
//                                                                        403 plan_no_export on Free)
// POST   /projects/:id/windows/build             -> SteamState          (202: a Windows build of the current version (~1 min);
//                                                                        403 plan_no_export, 404 (no version), 409 busy (one at
//                                                                        a time; not while the game is built or another export
//                                                                        of it runs), 429 too_many (10 a game a day))
// GET    /projects/:id/windows/download          -> application/zip     (<slug>-windows-v<n>.zip: <slug>.exe and README.txt;
//                                                                        owner only; 404 before a build, 410 past its 30 days)
// POST   /projects/:id/steam/pictures            -> SteamState          (202: up to 8 screenshots at 1920×1080 and Steam's seven
//                                                                        capsules of the current version (~1-2 min); 409 busy,
//                                                                        429 too_many (6 sets a game a day))
// GET    /projects/:id/steam/files/:name         -> image/png | image/jpeg (a picture of the kept set; owner only; private, no-store)
// GET    /projects/:id/steam/pictures.zip        -> application/zip     (the screenshots and capsules by Steam's names, the
//                                                                        texts, the AI answers and README.txt with the steps)
// Progress: GET /projects/:id/events emits { type: "steam" } when a Windows build or a pictures set starts, ends or fails;
// the guide refetches GET /projects/:id/steam on it. Either job holds the game like an Android build (ProjectSummary.status
// "exporting"; chat, restore and delete answer 409 busy meanwhile).
//
// Added 2026-10-23 (beta 1: the closed beta and feedback; PLAN.md package 6):
// every signed-in route           403 invite_only while the closed beta is on (BETA_INVITE_ONLY) and the signed-in email
//                                 isn't invited: GET /me included (the site shows its closed-beta screen); no user is made
// POST /feedback                  -> { id }             (FeedbackBody; 201; 400 bad_request, 404 not_found (not your game),
//                                                       429 too_many (10 a day))
// GET  /me/export                 gains `feedback`
//
// Added 2026-10-25 (beta codes, Luka 10-24):
// POST /beta/code                 -> BetaCodeResult     (BetaCodeBody; signed in, the one route an uninvited email may call: it
//                                                       is the way in; 400 bad_request (not six digits), 403 code_wrong (wrong,
//                                                       used up, or used by this account already), 429 too_many (5 wrong an
//                                                       hour per email, 50 an hour in all))
//
// Added 2026-10-26 (the build queue, apps/server/README.md "The build queue"):
// POST /projects, POST /projects/:id/messages   no more 409 busy when every builder is busy: the build waits in line
//                                 (status "queued", `queue`; its agent message is "queued"), then starts by itself ("started").
//                                 Credits are checked as before when it is sent and again when it starts (and for a Free build the
//                                 kill switch, free_paused), so a build can leave the line with a "failed" message and 0 credits.
//                                 A queued build counts as one of the plan's builds at once (409 busy past it, as before).
// POST /projects/:id/cancel       also takes a waiting build out of the line (its message: failed, 0 credits).
// POST /projects/:id/restore, POST /projects/:id/android/builds   409 busy while the game's build waits in line too.
// GET  /projects/:id/events       { type: "queued", messageId, queue } when a build joins the line and when its place or wait
//                                 changes; a build that waited past the limit (30 minutes after its turn) leaves with "failed".
// Message.startedAt: when the build started.
//
// Added 2026-10-27 (the gallery as a library, /explore):
// GET  /public/gallery            gains sort=all (A to Z by name), genre=<Genre> (only games built with that genre skill) and
//                                 q=<words> (names containing them, any case; up to 60 letters); a first page (no cursor) also
//                                 says `total` (games matching genre and q) and `genres` (games per genre in the whole gallery).
//                                 The cursor belongs to its sort, genre and q (400 bad_request for another genre or a bad one).
//
// Added 2026-10-27 (more genres and tags): Genre gains platformer, shooter, arcade and adventure; GameTag gains firstperson,
// scifi, fantasy, roguelike, turnbased and 2players. POST /projects refuses firstperson with 2d (400), as it refuses the pairs.
//
// Added 2026-10-29 (notifications; the block "Notifications" above):
// POST   /me/push                -> { ok: true }       (PushSubscriptionBody; 201; 400 bad_request: not a push service's https
//                                                       address, or keys of the wrong size)
// DELETE /me/push                -> { ok: true }       (PushEndpointBody; that address's row, whichever account had it; none: ok)
// GET    /me/events              -> text/event-stream of AccountEvent (below): the account's build ends, from any game
// GET    /me/export              gains `notifications` (the devices, without their addresses)
//
// Added 2026-11-04 (the build time on each answer): Message.finishedAt on an agent message that started (with startedAt).
//
// Added 2026-11-04 (questions before a build, packages/agent/tools/questions.mjs; "Ask me first"):
// POST /projects, POST /projects/:id/messages   `ask`: the run asks first when the idea leaves a real gap: its answer is a
//                                 done message with `questions`, no version, charged for the calls it made (at least 0.1;
//                                 the "done" event as for any answer); a clear idea builds at once, the call in its charge
// POST /projects/:id/messages     `answers` (or a typed `text`) while the newest message holds questions: their answer; the
//                                 build gets them and never asks again; 400 bad_request for `answers` with none open
// PATCH  /me                      -> Me                 (UpdateMeBody: the tick's starting state, remembered per account)
// GET    /me                      `askFirst`
// GET    /me/usage                a questions answer's line says "Questions before a new game on Fast" (or a change)
// GET    /me/events               a notice of kind "asked" when the AI asks
// Added 2026-11-04 (the Assets tab: every picture, 3D model, sound and font a version uses; docs/design/assets.md). Owner
// only: 404 for anyone else, and for a build that is none of the game's versions. Cache-Control: private, no-store.
// GET /projects/:id/assets/:buildId                  -> GameAssets   (a version built since the tab: listed at build time;
//                                                      the current version of a game made before it: its files, listed at
//                                                      the first ask (409 busy while the game is being built); an older
//                                                      one: source "none")
// GET /projects/:id/assets/:buildId/:assetId         -> the asset, as Download saves it (Content-Disposition: attachment with
//                                                      a file name): a picture file as it is, a look as PNG (an animated one
//                                                      as its sprite sheet, frames left to right), a model as one .glb with
//                                                      its textures inside (when turnable; else its file), a sound or a font
//                                                      as its file (a sound made in code as WAV)
// GET /projects/:id/assets/:buildId/:assetId/picture -> image/png|jpeg|webp: a picture whole, a look's first frame, a model's
//                                                      still (404 for sounds and fonts)
// GET /projects/:id/assets/:buildId/:assetId/thumb   -> image/webp, at most 320 px (the same rule)
// Deleting the game, or the account, deletes them.
//
// Added 2026-11-04 (pair developing; the block "Pair developing" above; docs/design/pair-developing.md):
// Every game route now lets in the game's members as well as its owner: GET /projects/:id, its events, people, assets
// and pictures (view); messages, restore, cancel (a member: the builds they asked for), rename, download, GET
// /estimate?game=<id> (the owner's plan's numbers) (edit). Only the owner: PATCH { shared, listed }, DELETE, Android,
// invitations and removing people (403 owner_only for a member). Anyone else: 404, as for a game that isn't there.
// A member's message is charged to the owner (the owner's credits, plan, Free day and kill switch); its errors say so.
// GET    /projects/:id/people              -> GamePeople      (view; the owner also gets the emails, the invitations and
//                                                             each member's credits this month)
// POST   /projects/:id/invites             -> 201 InviteLink  (InviteBody; owner; 400: not an email, yourself, already in,
//                                                             the game full (10 besides the owner, invitations included);
//                                                             429 too_many past 30 links a day; one waiting for that
//                                                             address gets a new link)
// POST   /projects/:id/invites/:inviteId/link -> InviteLink   (owner; a new link, 7 more days; the old link stops working)
// DELETE /projects/:id/invites/:inviteId   -> { ok: true }    (owner; takes it back)
// DELETE /projects/:id/members/:userId     -> { ok: true }    (owner; they lose access at once; a build they asked for that
//                                                             is going or waiting stops, as a Stop does)
// POST   /projects/:id/leave               -> { ok: true }    (a member leaves, the same way; 400 for the owner)
// GET    /shared                           -> SharedGame[]    (the games you build with their owners, newest change first)
// GET    /invites                          -> Invitation[]    (the invitations for your email still waiting, newest first)
// GET    /invites/link/:token              -> Invitation      (the link's; 403 wrong_account for another email; 404 when it
//                                                             ended: taken back, answered, replaced or past 7 days)
// POST   /invites/:id/accept               -> { projectId }   (your email's; you are an editor from now; 404 as above)
// POST   /invites/:id/decline              -> { ok: true }
// GET    /projects/:id/events              { type: "people" } when someone joins, leaves or is removed ({ type: "people",
//                                          invites: true } when only an invitation changes); { type: "removed" } to the one
//                                          taken out, then the stream ends
// GET    /me/usage                         UsageEntry.by on a charge for a member's message
// GET    /me/export                        gains `shared`
//
// Added 2026-11-19 (the closed beta's waitlist; apps/server/src/beta/waitlist.ts):
// GET    /beta/waitlist                    -> WaitlistState   (signed in, before the invite check like the beta code: an
//                                                             email that isn't invited may call it, and no user is made)
// POST   /beta/waitlist                    -> WaitlistState   (on the list; again: the same, its first ask kept; 400
//                                                             bad_request when the email gets in already: invited, an
//                                                             admin, or the closed beta off; 429 too_many past 10 joins
//                                                             and leaves an hour)
// DELETE /beta/waitlist                    -> WaitlistState   (off the list; again: the same; 429 as above)
// A beta code or an invite that lets the email in takes it off the list.
//
// Added 2026-11-20 (gallery games in search; apps/server/README.md "The public gallery"):
// GET    /public/games/:id                 PublicGame gains `listed` (in the gallery now: the share page may be in search),
//                                          `genre`, `listedAt` (while listed) and `builtAt` (the playing version's time)
// GET    /public/sitemap                   -> GallerySitemap  (no sign-in; every game in the gallery as { id, updatedAt },
//                                                             newest first, at most 50,000; Cache-Control public,
//                                                             max-age=300)
//
// Added 2026-11-20 (the game's public line; apps/server/README.md "The game's public line"):
// GET    /public/games/:id                 PublicGame gains `pitch` (the owner's line, else the AI's; null: none yet)
// GET    /projects, /projects/:id, events  ProjectSummary gains `pitch` (the AI's, after each build) and `ownerPitch`
// PATCH  /projects/:id                     { ownerPitch: string | null }: the owner's own line (1-150 letters, no links;
//                                          400 with the reason), null back to the AI's; owner only (403 owner_only)
//
// Added 2026-11-22 (the Tune panel; the block "The Tune panel" above):
// GET    /projects/:id/tuning              -> TuningView   (the owner and members; 404 for anyone else; tunables [] when the
//                                                          game has no valid tuning.json; while a build or a save changes its
//                                                          files: the numbers last read of the current version, or 409 busy
//                                                          when none were read yet)
// PUT    /projects/:id/tuning              -> TuneResult   (TuneRequest; no AI, no credits, no message: a new version labelled
//                                                          "Tuned: Gravity 1800 (was 2600)", its web build exported again; no
//                                                          change: no version; 400 bad_request (a name the game lacks, not a
//                                                          number), 404, 409 busy while a build, restore, Android build or
//                                                          another save of this game goes on)
//
// Added 2026-12-14 (iOS export to TestFlight and the App Store wizard; the block above them; docs/ios-export-design.md).
// Paid plans (403 plan_no_export), no credits; 503 ios_off while IOS_EXPORT is off. Keys and tokens are never in an
// answer, a log line or an error message: only `endsIn` and the check's sentence.
// GET    /me                                  features.ios
// GET    /me/ios                              -> IosAccountState   (the owner's Apple key, Codemagic token and certificate as the site may see them)
// PUT    /me/ios/asc-key                      -> IosAccountState   (SaveAscKeyBody; Apple is asked first with read-only calls (the apps,
//                                                                   the team's certificates, bundle ids); saved only when it works, else
//                                                                   400 bad_request in one plain sentence (not a .p8, a wrong Issuer ID or
//                                                                   Key ID, a revoked key, a role that can't make certificates) or 409
//                                                                   ios_agreement (the Account Holder must accept an agreement first);
//                                                                   429 too_many past 20 tries an hour)
// POST   /me/ios/asc-key/check                -> IosAccountState   (asks Apple again; the answer in ascKey.check)
// DELETE /me/ios/asc-key                      -> IosAccountState   (forgets it here; the page says to revoke it in App Store Connect too)
// PUT    /me/ios/codemagic                    -> IosAccountState   (SaveCodemagicBody; Codemagic is asked first, then TypePlay's builder
//                                                                   app is added to that account (once) and its secret settings written;
//                                                                   400 as above, 429 too_many)
// POST   /me/ios/codemagic/check              -> IosAccountState
// DELETE /me/ios/codemagic                    -> IosAccountState   (forgets it; TypePlay's builder app and its secret settings are removed
//                                                                   from that Codemagic account first, while the token still works)
// PUT    /me/ios/certificate                  -> IosAccountState   (SaveIosCertificateBody; 400 unless its public key is one of the team's
//                                                                   distribution certificates'; needs the Apple key saved first: 409
//                                                                   ios_setup)
// DELETE /me/ios/certificate                  -> IosAccountState   (back to TypePlay's own key for the team)
// GET    /projects/:id/ios                    -> IosState          (no side effects; 404; 403 plan_no_export / owner_only; 503 ios_off)
// POST   /projects/:id/ios                    -> IosState          (SetupIosBody; 400 (the bundle id's rules), 409 busy (set up already) /
//                                                                   name_taken (another game on TypePlay has it))
// PATCH  /projects/:id/ios                    -> IosState          (UpdateIosBody; 400 (a lower version, the rules), 409 name_taken / busy
//                                                                   (bundle locked without confirmBundleChange))
// POST   /projects/:id/ios/register           -> IosState          (registers the bundle id at Apple with the owner's key (already there in
//                                                                   this team: fine), learns the team id, then looks for the app record;
//                                                                   409 ios_setup (no working key), 409 name_taken (another Apple team has it))
// POST   /projects/:id/ios/app-record         -> IosState          (looks for the App Store Connect app with this bundle id and keeps its id;
//                                                                   409 ios_app_record while there is none, with what to make and where)
// POST   /projects/:id/ios/builds             -> IosBuild          (StartIosBuildBody; 202, the queued row; 404 (no setup, no such version),
//                                                                   409 busy (a build of this game is on, or the game is being built),
//                                                                   409 ios_setup (key, token or bundle id missing or failing its check),
//                                                                   409 ios_app_record, 409 ios_cert_limit, 429 too_many)
// POST   /projects/:id/ios/builds/:bid/cancel -> IosBuild          (queued, exporting, uploading: stopped here; on the cloud Mac: cancelled
//                                                                   there too; publishing can't be taken back once Apple has the upload)
// GET    /projects/:id/ios/builds/:bid/log    -> text/plain        (the export's output, then the cloud Mac's steps and its failing step's
//                                                                   log, secrets masked; owner only; Cache-Control: private, no-store)
// POST   /projects/:id/ios/builds/:bid/ipa-link -> IosLink         (the signed .ipa on Codemagic, a link made with the owner's token, good
//                                                                   for 10 minutes; 404 without one, 410 gone when Codemagic dropped it)
// Progress: GET /projects/:id/events emits { type: "ios", build } on every status or step change and when TestFlight's
// processing ends; the iOS page and the wizard refetch. ProjectSummary.status is "exporting" only while Godot exports
// (about a minute); the cloud Mac builds a frozen copy, so chat, restore and Android stay open meanwhile.
// GET    /projects/:id/appstore               -> AppStoreState     (403 plan_no_export / owner_only, 404 before POST …/ios, 503 ios_off)
// PATCH  /projects/:id/appstore               -> AppStoreState     (UpdateAppStoreBody; 400 bad_request naming the field)
// POST   /projects/:id/appstore/pictures      -> AppStoreState     (202: iPhone screenshots (1206×2622 / 2622×1206) of the current version, a capture
//                                                                   in the runner (job store, ~1 min); 409 busy, 429 too_many (6 sets a
//                                                                   day per game))
// GET    /projects/:id/appstore/files/:name   -> image/png         (icon.png, shot-N.png; owner only; Cache-Control: private, no-store)
// GET    /projects/:id/appstore/listing.zip   -> application/zip   (the icon, the picked screenshots, the texts as .txt and README.txt with
//                                                                   the App Store Connect steps; never a key)
// GET    /public/privacy/:projectId           the same page also for an iOS game whose owner picked hostedPrivacy
// Progress: { type: "appstore" } when the pictures job starts, ends or fails.
// GET    /me/export                           games[].ios and `ios` (which accounts are saved, their last 4 characters)
// DELETE /projects/:id, DELETE /me             also remove the iOS rows; DELETE /me also removes TypePlay's builder app from the
//                                              owner's Codemagic account while the token works, and says to revoke the Apple key

export type ApiErrorCode =
  | "unauthorized" // no or bad token
  | "not_found"
  | "busy" // a run is already active or waiting in line on this project, or the plan's builds at once are used (409)
  | "no_credits" // not enough credits (402)
  | "daily_limit" // Free plan: 5 credits a day used (402)
  | "free_failed_limit" // too many of this Free account's builds today were stopped or didn't work; until 00:00 UTC (402)
  | "free_paused" // Free builds are paused until 00:00 UTC: the day's free allowance is used up across TypePlay (402)
  | "model_not_in_plan" // e.g. Smart on Free (403)
  | "needs_confirm" // estimate passes the ask-first limit and confirm wasn't sent (409)
  | "plan_required" // a credit pack needs a paid plan (403)
  | "billing_hold" // a payment was disputed with the bank: buying and building are paused until an admin clears it (403)
  | "billing_busy" // something must happen first: undo a pending change, wait for the renewal within the hour, update a declined card (409)
  | "billing_off" // payments aren't available: no keys, or Paddle isn't answering (503)
  | "plan_no_export" // Android export needs a paid plan (403)
  | "android_off" // this server has no Android toolchain (503)
  | "too_many" // too many builds, key downloads, reports or feedback notes for now (429)
  | "name_taken" // another game on TypePlay already uses this package name (409)
  | "invite_only" // the closed beta: this signed-in email isn't on the invite list (403, every signed-in route)
  | "code_wrong" // a beta code that isn't right, is used up, or this account used already (403, POST /beta/code)
  | "owner_only" // pair developing: a member asked for what only the game's owner does (share, invite, Android, delete) (403)
  | "wrong_account" // pair developing: the invitation is for another email than the one signed in (403; the message names it, half hidden)
  | "builds_paused" // TypePlay's AI account is out of money for now (Anthropic's monthly spend limit or a low balance): no builds start until it clears (503)
  | "gone" // a route that no longer serves users: the whole-project download (410)
  | "admin_only" // an /admin/* route for someone not in ADMIN_EMAILS, or signed out (403)
  | "not_opted_in" // the admin panel's gallery: the game's owner hasn't put it in the gallery (403; only "Ask the owner")
  | "ios_off" // the App Store wizard is off on this server (IOS_EXPORT) (503)
  | "windows_off" // the Windows build and the Steam guide are off on this server or for this account (WINDOWS_EXPORT) (503)
  | "ios_setup" // iOS needs a step first: the Apple key, the Codemagic token or the bundle id is missing or fails its check; the message names it (409)
  | "ios_app_record" // no App Store Connect app with this game's bundle id yet: the owner makes it there once (409)
  | "ios_cert_limit" // the Apple team is at its distribution certificate limit and none can be reused here (409)
  | "ios_agreement" // Apple wants the team's Account Holder to accept an updated agreement in App Store Connect first (409)
  | "bad_request"
  | "server_error";

export interface ApiError {
  error: ApiErrorCode;
  /** One plain sentence the site can show as is. */
  message: string;
}

// ---- Live run events -----------------------------------------------------------------------
// GET /projects/:id/events streams Server-Sent Events, `data: <RunEvent JSON>` per event. A user has at most 10 streams
// open (these and GET /me/events together): one more ends the oldest with `event: replaced` and no data.
// The browser reads it with fetch() (so it can send the Authorization header), not EventSource.
// On connect the server first sends a "snapshot" so a page opened mid-run catches up; when no run
// is active it sends the snapshot and keeps the stream open for the next run (heartbeat comments
// every 20 s). Events are for one project.

export type RunEvent =
  | { type: "snapshot"; project: Project }
  /** A build waits for a free builder: sent when it joins the line and whenever its place or rough wait changes (2026-10-26). */
  | { type: "queued"; messageId: string; queue: QueuePlace }
  /** A run began (after POST /projects or POST /messages, or when a build waiting in line got its turn). `startedAt`: 2026-10-26. */
  | { type: "started"; messageId: string; model: ModelChoice; effort: Effort; startedAt?: string }
  /** Progress, for the "building…" line: short plain words, e.g. "Writing the player", "Testing the game", "Step 2 of 2: polish". */
  | { type: "progress"; messageId: string; text: string; at: string }
  /** A new game is ready to try while its build goes on (2026-12-26; a first build in steps, on Fast): the message is still
   * running and now carries `versionN` 1, and `version` is the game as it is so far, to play at once. Nothing is charged
   * yet. The end comes as `done`: the finished game is the same version 1 with a new `buildId`; the same `buildId` means
   * that nothing better came after it (the message says so). It never ends as `failed` once this was sent. */
  | { type: "playable"; message: Message; version: Version; project: ProjectSummary }
  /** The run finished: the agent message is final, and on success there is a new version to play. `credits`: the
   * owner's balance after it, on the owner's streams only (pair developing, 2026-11-04: a member's stream never carries it). */
  | { type: "done"; message: Message; version: Version | null; project: ProjectSummary; credits?: CreditBalance }
  /** The run failed or was cancelled, or a build left the line without starting (stopped, waited too long, or no longer
   * allowed at its turn: the message says which): nothing charged (but a Stop on a paid plan: `message.credits`), the game is unchanged. `credits` as for done. */
  | { type: "failed"; message: Message; project: ProjectSummary; credits?: CreditBalance }
  /** An Android build of this game changed status (2026-10-18). The game page ignores it; the Android page refetches its state. */
  | { type: "android"; build: AndroidBuild }
  /** The Play wizard's pictures job of this game started, ended or failed (2026-11-22): the wizard refetches GET /projects/:id/play. */
  | { type: "play" }
  /** An iOS build of this game changed status or step, or TestFlight finished processing it (2026-12-14): the iOS page refetches. */
  | { type: "ios"; build: IosBuild }
  /** The App Store wizard's pictures job of this game started, ended or failed (2026-12-14): the wizard refetches GET /projects/:id/appstore. */
  | { type: "appstore" }
  /** The game's Windows build or its Steam pictures job started, ended or failed (2026-12-15): the guide refetches GET /projects/:id/steam. */
  | { type: "steam" }
  /** Someone joined or left the game or was removed (pair developing, 2026-11-04): the page fetches the game again (and
   * the people list, if open). `invites`: only an invitation changed (made, renewed, taken back, declined): who is in is
   * the same, so only an open people list reads again. */
  | { type: "people"; invites?: true }
  /** You are no longer in this game (the owner removed you, or you left in another tab): the stream ends after it. */
  | { type: "removed" };

// GET /me/events (2026-10-29) streams the account's own events the same way, for every page of the site at once: each
// event comes with `id: <server ms>`, and so does a comment block at the start and every 20 s (the heartbeat). Sent back
// as the Last-Event-ID header on a reconnect, it brings the notices since then again (those of the last 30 minutes, kept
// in the API's memory), so a page that lost the stream for a moment, or across a restart of the API, misses nothing; the
// site skips a notice it already has (by messageId). No snapshot: a page opened later learns of earlier ends from the
// game's own page.
export type AccountEvent =
  /** A build of one of the account's games ended, other than by the player's Stop. */
  { type: "notice"; notice: RunNotice };

export * from "./admin.js";
