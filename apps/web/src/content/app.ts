// The signed-in app (package 4): its switches, where the API is, and the words its screens use.
import type { Effort, GameTag, Genre, ModelChoice, Platform } from "@typeplay/shared";

export const app = {
  /**
   * The app exists only when NEXT_PUBLIC_APP=1 (apps/web/.env.development sets it for `next dev`).
   * The live build leaves it off until the API has a server (package 5): /create shows the
   * placeholder and the app's routes don't exist (next.config.ts, pageExtensions).
   */
  enabled: process.env.NEXT_PUBLIC_APP === "1",
  /** "Dev sign-in" (`Bearer dev:<email>`) for tests. Never in a production build (next.config.ts refuses it). */
  devAuth: process.env.NEXT_PUBLIC_DEV_AUTH === "1" && process.env.NODE_ENV !== "production",
  /**
   * Google's own sign-in button (2026-11-04, docs/launch/google-sign-in-name.md): on, the sign-in uses Google's button on
   * this site and hands Google's ID token to Supabase (signInWithIdToken), so Google's screens and emails name
   * typeplay.app (TypePlay once Google has verified the brand), never the Supabase project's address. Set at build time
   * (deploy/server/compose.yaml): "1" = on, and where Google's script can't load (a blocker), the redirect through
   * Supabase as before; "only" = on, and there a line that says what to do instead (once Google Cloud no longer lists
   * Supabase's callback); anything else = off, the redirect through Supabase as before.
   */
  googleButton: process.env.NEXT_PUBLIC_GOOGLE_BUTTON === "1" || process.env.NEXT_PUBLIC_GOOGLE_BUTTON === "only",
  /** Where Google's button can't load: the redirect through Supabase (`"1"`), or only a line saying why (`"only"`). */
  googleRedirectFallback: process.env.NEXT_PUBLIC_GOOGLE_BUTTON !== "only",
  apiOrigin: (process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://127.0.0.1:3002").replace(/\/+$/, ""),
  /**
   * Notifications (Web Push, 2026-10-29): the public half of the API's VAPID pair, which this browser subscribes with.
   * Public by design. Empty: the site offers no notifications (the in-site notice and the tab's title still work).
   */
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "",
  /**
   * Paddle.js (payments part 3). The client token is public by design (it goes to every browser);
   * without it the billing pages say "opens here soon" and nothing else changes. `env` sandbox
   * points Paddle.js at the sandbox; a live_ token never builds outside production (next.config.ts).
   */
  paddle: {
    env: (process.env.NEXT_PUBLIC_PADDLE_ENV === "sandbox" ? "sandbox" : "live") as "sandbox" | "live",
    clientToken: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? "",
  },
} as const;

// Supabase (Google sign-in). Both values are public by design: the URL and the publishable key go
// to every browser (docs/auth.md). Never put the secret key here. Written from the root .env by
// `node scripts/supabase-config.mjs`.
export const supabaseConfig = {
  url: "https://bensbaqrtdcamxvcugek.supabase.co", // supabase:url
  publishableKey: "sb_publishable_Pg8588vRvI1RND-JhJhrZg_Ld7ug3op", // supabase:publishableKey
} as const;

// Google sign-in's OAuth client (Google Cloud project typeplay-app, the "TypePlay web (Supabase)" client), for Google's
// own button (app.googleButton). Public by design: it is in every sign-in's address (docs/auth.md). Written from the
// root .env's GOOGLE_CLIENT_ID by the same script; never the client secret.
export const googleConfig = {
  clientId: "1093794003252-t3b2ldeq77m98to4lpah2fcbm17e3k7d.apps.googleusercontent.com", // google:clientId
} as const;

/** Google's button didn't load and there is no redirect to offer instead (NEXT_PUBLIC_GOOGLE_BUTTON=only). */
export const GOOGLE_BLOCKED =
  "Google's sign-in didn't load here. If you use an ad blocker, allow accounts.google.com on this site, then reload the page.";

/** Where the browser keeps the sentence while the visitor signs in (the home page's prompt box too). */
export const DRAFT_KEY = "typeplay.draft";
/** …and the genre and tags picked on /create with it (cleared when the build starts). */
export const PICKS_KEY = "typeplay.picks";

/** The longest idea or change a message holds: the API refuses longer ones (apps/server, MAX_PROMPT). */
export const MAX_TEXT = 4000;
/** A pasted text that was longer (TextArea's `cut`). */
export const PASTE_CUT = `Only the first ${MAX_TEXT.toLocaleString("en-US")} letters fit; the rest was left out.`;

/** How long a new game takes, by AI: the home page's measured figures (beta 1's built answers p10 to p90 and our own runs,
 * 2026-11-19; app/page.tsx says where they come from), also said on the stage while a first build runs (2026-12-16: it
 * said "a few minutes" to a stranger whose Fast game takes 10 to 25). */
export const newGameMinutes: Record<ModelChoice, string> = { fast: "10 to 25", smart: "8 to 30", best: "12 to 25" };
/** When a new game can be tried, by AI (2026-12-26): a new game on Fast is built in steps, and it can be played after the
 * first one while the rest goes on. In our own builds that moment came after 10.9, 16.1 and 18.7 minutes, and on 12-26, on a
 * PC at 100% CPU, after 16.9, 28.0 and 28.7 (left out of the figure: players build on the server). No figure for an AI whose games come in one piece: the note then says how
 * long the whole build takes. */
export const firstPlayMinutes: Partial<Record<ModelChoice, string>> = { fast: "10 to 20" };
/** The stage's note under a first build's progress: when it can be played, or how long it takes. */
export const firstBuildNote = (ai: string, minutes: string, play?: string) =>
  play
    ? `A new game on ${ai} is usually ready to try in ${play} minutes, then gets better while you play. You can leave this page: it keeps building.`
    : `A new game on ${ai} usually takes ${minutes} minutes. You can leave this page: it keeps building.`;

/**
 * A new game that can be played while the rest of it is built (2026-12-26; Stage.tsx, UpdateBar.tsx, ReadyLine.tsx): small
 * plain words, nothing about how it is made and no "version 1". The finished game never throws the player out of the one
 * they are in: it waits over the top of it until they press Play it.
 */
export const early = {
  /** The line above the game while the rest is built. */
  line: "Ready to try. Still getting better.",
  /** After the game's name (another game in the stage, the build pill). */
  toTry: "is ready to try.",
  /** Its line in the games lists. */
  tile: "ready to try",
  /** The finished game, while they play the early one. */
  ready: "The finished game is ready.",
  play: "Play it",
  /** Its name for screen readers (the visible words first). */
  playLabel: "Play it: the finished game",
  laterLabel: "Later: keep playing this one",
  chip: "Finished game",
  chipLabel: "Finished game: play it",
  /** Read out once when it waits. */
  said: "The finished game is ready. This one keeps running until you press Play it.",
  /** Stop, once it can be played: it stays, and it is charged (on every plan). */
  stopAsk: (owner: string | null) =>
    owner ? `Stop here? The game stays as it is now, and ${owner} pays for the credits it used so far.` : "Stop here? The game stays as it is now, and the credits it used so far are charged.",
  /** The Tune panel meanwhile. */
  tune: "The AI is still making this game better. Tune it when it's finished.",
  /** The notifications question, once the game can be played (before that: notify.ask). */
  notify: "Tell me when it's finished?",
};

/** The model picker: one honest line each, for a new game and for a change (docs/pricing.md). */
export const models: { id: ModelChoice; name: string; newGame: string; edit: string }[] = [
  { id: "fast", name: "Fast", newGame: "Cheap. Fine for simple games.", edit: "Quick and cheap. Good for simple changes." },
  { id: "smart", name: "Smart", newGame: "The default for new games.", edit: "For bigger changes, or when Fast didn't get it." },
  { id: "best", name: "Best", newGame: "Slower and costs more. For hard things.", edit: "Slower and costs more. For hard things." },
];

/** How hard the AI thinks, per message: one honest line each. Medium is the default; low moves the cost by about 0.9×
 * for a new game and 0.8× for a change, high by about 1.25× and 2× (measured in beta 1 and packages/agent/RESULTS.md;
 * the API's estimate, apps/server/src/credits/credits.ts). */
export const efforts: { id: Effort; name: string; line: string }[] = [
  { id: "low", name: "Low", line: "Low effort: a bit quicker and cheaper, but it may skip small details." },
  { id: "medium", name: "Medium", line: "Medium effort: the usual. Right for most messages." },
  { id: "high", name: "High", line: "High effort: thinks longer about hard changes. Slower, and up to twice the credits." },
];

/** /create's pick of screens: Best fit (`auto`: nothing is sent, the agent picks one shape under its base rules, and
 * the game records the shape it chose), or a shape the player names. */
export type PlatformChoice = "auto" | Platform;

/** The screens a new game is made for (Luka, 10-25), one tap. Best fit is the first choice and the default (Luka,
 * 10-26): the agent's own pick was the one setup measured to work on iPhone, iPad and laptop in 6 of 6 games. Its line
 * names the trade-off as Phone's and Computer's do and claims no saving: Phone and Computer were not measured on their
 * own, and its 7% under Any screen is within one build's noise. Any screen's extra is measured too: on 6 games it cost 7% more credits and about a minute more than
 * one shape, and side-view games came out small on an upright phone (packages/agent/RESULTS.md, "2026-10-25:
 * platforms"). Not "Every screen": the home page says that of every game (it plays on the web, Android and more). */
export const platforms: { id: PlatformChoice; name: string; line: string }[] = [
  {
    id: "auto",
    name: "Best fit",
    line: "The AI picks: upright for most games, wide for side-view ones. Other screens show it with bars, or turned sideways.",
  },
  { id: "phone", name: "Phone", line: "Upright, the way most phone games are. Computers show it with bars at the sides." },
  { id: "computer", name: "Computer", line: "Wide, like a computer screen. Phones play it turned sideways." },
  {
    id: "fill",
    name: "Any screen",
    line: "Fills phones, tablets and computers, upright or sideways; side-view games come out small on an upright phone. About 7% more credits and a minute longer to build.",
  },
];

/**
 * A build waiting for its turn (the build queue, 2026-10-26: when TypePlay is building as many games as it can, a build
 * waits in line instead of being turned away). Paid plans' builds go first; a free one lines up as if it had come 10
 * minutes later, so it always gets its turn. Nothing is charged while it waits, and Stop takes it out of the line.
 */
export const inLine = {
  /** The state, in the chat's answer, the stage and the build pill (the Android page's own words for its line). */
  state: "Waiting for its turn",
  /** Under the first build's waiting tile. */
  note: "Yours starts by itself, and nothing is charged while it waits. You can leave this page.",
  /** When the rough wait runs past the moment it would leave the line (`time`: that moment, e.g. "14:32"). */
  long: (time: string) => `The queue is long right now: if yours hasn't started by ${time}, it leaves the queue and nothing is charged.`,
  /** Free builds only: why their place can move back. */
  paidFirst: "Builds on paid plans go first.",
  /** The stage's line over a game whose change waits (n: the version it will make). */
  version: (n: number) => `Version ${n} is waiting for its turn`,
  /** Away from the game (the build pill) and over a game played while the first build waits: who is waiting. */
  pill: "Your game is in the queue",
  /** Read out when a build that waited starts (the page's announcer). */
  started: "It's your turn: building now.",
  /** The stage when a first build left the line without starting (stopped, waited too long, not allowed at its turn). */
  firstNotStarted: "The first build didn't start, so nothing was charged. The chat says why. Try again when you like.",
  composer: "Waiting for its turn. Type your next change meanwhile, or Stop to take this one out of the queue.",
  /** The game's icon on /games and its row in Manage. */
  tile: "in the queue",
};

/**
 * The update bar (2026-11-04): a version the AI made while the player was playing waits for them over the top of the game,
 * instead of restarting the game in play; Later folds it into the New version chip.
 */
export const update = {
  ready: (n: number) => `Version ${n} is ready.`,
  restart: "Restart",
  /** Restart's name for screen readers (its visible word first). */
  restartLabel: (n: number) => `Restart with version ${n}`,
  later: "Later",
  /** Later's name for screen readers. */
  laterLabel: "Later: keep playing",
  chip: "New version",
  /** The chip's name for screen readers: what pressing it does. */
  chipLabel: (n: number) => `New version: restart with version ${n}`,
  /** Read out once when it waits (the stage's live line): the game keeps running meanwhile. */
  said: (n: number) => `Version ${n} is ready. Your game keeps running until you restart it.`,
};

/**
 * Notifications (2026-10-29): the site's own question at the first build an account starts on a device (never on page
 * load; never again there once answered), what it says after the answer, and the account page's switch.
 */
export const notify = {
  ask: "Tell me when it's ready?",
  yes: "Yes, tell me",
  /** On the ink stage the quiet answer; in the chat's composer, "Not now" as its other questions say. */
  no: "No thanks",
  notNow: "Not now",
  /** After the yes: what the browser said. */
  on: "Done: this device tells you when it's ready, even with TypePlay closed.",
  blocked: "Your browser blocks notifications from TypePlay. Allow them in its settings for this site, then turn them on in",
  dismissed: "Nothing changed: your browser got no answer. You can turn notifications on any time in",
  failed: "This browser couldn't turn notifications on. Try again in",
  /** The account page's card. */
  card: "Notifications",
  stateOn: "On for this device.",
  stateOff: "Off on this device.",
  stateBlocked: "Blocked by your browser.",
  what: "When a build is done, too big for its AI, or didn't work, this device tells you, even with TypePlay closed. Each phone and computer has its own switch.",
  blockedHow: "Your browser blocks notifications from TypePlay. Allow them in its settings for this site, then turn the switch on.",
  homescreen: "On iPhone and iPad, add TypePlay to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and turn this on.",
  unsupported: "This browser can't show notifications. Chrome, Edge, Firefox and Safari can.",
  failedOn: "This browser couldn't turn notifications on. Try again in a minute.",
};

/** The game page's hint on a screen the game isn't made for: what it's made for, the button, and the request its one
 * tap puts in the chat's box (named screens, not "here": the preview may be a drawn phone on a computer). */
export const fitHint: Record<"phone" | "computer", { made: string; button: string; ask: string }> = {
  phone: { made: "Made for phones.", button: "Ask to make it fit computers", ask: "Make it fit computer screens too." },
  computer: { made: "Made for computers.", button: "Ask to make it fit phones", ask: "Make it fit phone screens too." },
};

/**
 * /create's Genre (Luka, 10-27; itch.io's way: one genre, then tags): the game agent's genre skills as pictures, one at
 * most, two rows of four. None picked: the AI goes by the idea (it picks a skill itself, or none). Each line says what
 * the genre covers, as its skill does (packages/agent/genres/), and how to let the AI pick again. The pictures are drawn
 * (public/genres/), except Puzzle's photo until Luka picks between it and public/genres/puzzle.svg.
 */
export const genres: { id: Genre; icon: string; line: string }[] = [
  { id: "runner", icon: "/genres/runner.svg", line: "Run, jump and dodge as it speeds up." },
  { id: "platformer", icon: "/genres/platformer.svg", line: "Jump between platforms and stomp enemies." },
  { id: "puzzle", icon: "/games/match3_sq.jpg", line: "Match, push or slide pieces on a board." },
  { id: "racer", icon: "/genres/racer.svg", line: "Race cars or the clock around a track." },
  { id: "shooter", icon: "/genres/shooter.svg", line: "Shoot waves of enemies and dodge their fire." },
  { id: "towerdefence", icon: "/genres/towerdefence.svg", line: "Build towers by a road to stop the waves." },
  { id: "arcade", icon: "/genres/arcade.svg", line: "Quick score chasers: flappy, snake, stacker." },
  { id: "adventure", icon: "/genres/adventure.svg", line: "Explore, talk, take quests and find items." },
];
/** None picked (two sentences, as long as a picked genre's line: the line under the row keeps the same room either way). */
export const genreNone = "None picked: the AI decides from your idea. Pick one to choose it yourself.";
export const genreAgain = "Pick it again to let the AI decide.";
/** For screen readers, on the group: what the line under the row says to the eyes. */
export const genreAbout = "Optional. With none picked, the AI decides from your idea; picking the picked one again clears it.";

/**
 * /create's Tags (Luka, 10-27), after the genre: several at once, each a rule the game agent follows
 * (packages/agent/tags/); one at most of 2D, 2.5D and 3D, First-person or Third-person, Cozy or Hard (picking one
 * unpicks the others: their rules contradict); First-person and Third-person are always 3D (picking one picks 3D, so 2D
 * and 2.5D go). In groups: the view, the look, the feel, the way it plays. A tag's line says what it does to the game.
 */
export const gameTags: { id: GameTag; name: string; line: string }[] = [
  { id: "2d", name: "2D", line: "Flat, seen from the side or from above." },
  { id: "25d", name: "2.5D", line: "A 3D-drawn world played on a flat plane: side-on, or from a fixed angle." },
  { id: "3d", name: "3D", line: "A 3D world with real models and a camera that follows." },
  { id: "firstperson", name: "First-person", line: "Seen through the hero's eyes, always in 3D." },
  { id: "thirdperson", name: "Third-person", line: "Your hero seen from behind, with a camera that follows, always in 3D." },
  { id: "retro", name: "Retro", line: "Big pixels, a few bold colours and chip sounds, like an old arcade game." },
  { id: "cute", name: "Cute", line: "Round, friendly characters with big eyes and bouncy moves." },
  { id: "scifi", name: "Sci-fi", line: "Space, robots, lasers and neon lights." },
  { id: "fantasy", name: "Fantasy", line: "Knights, magic, dragons and castles." },
  { id: "cozy", name: "Cozy", line: "Calm and kind: no timer, no losing, warm colours." },
  { id: "hard", name: "Hard", line: "A real challenge that gets tough fast, and one tap to try again." },
  { id: "roguelike", name: "Roguelike", line: "A new run every time, with upgrades to pick along the way." },
  { id: "turnbased", name: "Turn-based", line: "Take your time: you move, then the game answers." },
  { id: "2players", name: "2 players", line: "Two people on one screen: split keys, or half the phone each." },
];
export const tagsNone = "Pick any that fit, or none. One at most of 2D, 2.5D and 3D; of First-person and Third-person; of Cozy and Hard.";

/** Questions before a build (2026-11-04): the "Ask me first" tick and the questions in the chat. */
export const questions = {
  tick: "Ask me first",
  /** Under the tick on /create (a Checkbox note, two lines at most on a phone), and the composer's tip once touched. */
  tickNote: "If your idea leaves a big gap, the AI asks up to 3 quick questions first.",
  tickTip: (on: boolean) =>
    on
      ? "Ask me first: if a change could mean very different things, the AI asks a quick question before it builds."
      : "Ask me first is off: the AI decides anything you leave open and says what it picked.",
  /** The answer you type yourself: the pill that opens the box (the AI writes it in the player's language; this when it
   * didn't), the box's name and its placeholder. */
  own: "Type my own",
  ownLabel: (question: string) => `Your own answer: ${question}`,
  ownPlaceholder: "A few words",
  /** Before each question, for screen readers. */
  count: (n: number, of: number) => `Question ${n} of ${of}: `,
  build: "Build it",
  building: "Starting…",
  /** Beside Build it: the AI it builds on and its cost (the price agreed when the idea was sent). */
  buildsOn: (model: string, cost: string | null) => (cost ? `Builds on ${model} · about ${cost}` : `Builds on ${model}`),
  /** Build it refused for credits: the way to more. */
  getCredits: "Get credits",
  /** The composer while questions are open: a typed message is their answer, on the AI they were asked on. */
  answerHere: "Or type your answer",
  answerTip: (model: string) => `What you send now answers the questions above, with any you tapped. It builds on ${model}.`,
  /** Read out when they arrive (the page's one announcer). */
  said: (n: number) => `The AI has ${n === 1 ? "a question" : `${n} questions`} before it builds. ${n === 1 ? "It's" : "They're"} in the chat.`,
  /** The stage of a game with no version while its questions are open (and a game played meanwhile). */
  stageLine: "A few questions first.",
  /** Under the game's icon in My games, while its first build waits for the answers. */
  tile: "waiting for answers",
  stageNote: "Tap your answers in the chat, or keep You decide, then press Build it. Nothing more is charged until it builds.",
  /** A change's line over the game while its questions are open. */
  live: (n: number, version: number) => `${n === 1 ? "A question" : `${n} questions`} before version ${version}.`,
  /** The build pill, the stage and the device notice's button. */
  pill: "Your game has questions",
  go: "Answer them",
  goOne: "Answer it",
} as const;

/**
 * Pair developing (2026-11-04; docs/design/pair-developing.md): the owner invites someone by email to build the game with
 * them; every change a member sends is paid from the owner's credits. `who` is a person's name as the API gives it.
 */
export const people = {
  /** The chat header's button: the owner's (invite), a member's (who is in). */
  invite: "Invite",
  inviteLabel: "Invite someone to build this game with you",
  peopleLabel: (n: number) => `People in this game: ${n}`,
  /** The People panel. */
  title: "Build it together",
  lead: "People you invite change this game with the AI, in this chat. What they send is paid from your credits.",
  memberTitle: "People in this game",
  memberLead: (owner: string) => `It's ${owner}'s game: what you send is paid from ${owner}'s credits.`,
  emailLabel: "Their Google account's email",
  emailPlaceholder: "Their Google email",
  send: "Invite",
  sending: "Inviting…",
  /** After an invitation is made: its link, to send yourself (no email goes out yet). A new link: the old one is dead. */
  linkLabel: "Invitation link",
  linkNote: (email: string, renewed = false) =>
    `Now send this link to ${email}.${renewed ? " The link sent before no longer works." : ""} It works only for that address's Google account, for 7 days.`,
  copy: "Copy link",
  copied: "Copied",
  shareSheet: "Share…",
  shareText: (game: string) => `Build ${game} with me on TypePlay`,
  betaNote: "TypePlay is in a closed beta: they also need a beta code to get in.",
  you: "You",
  owner: "Owner",
  editor: "Can edit",
  spent: (credits: string) => `${credits} this month`,
  remove: "Remove",
  removeLabel: (who: string) => `Remove ${who} from this game`,
  removeAsk: (who: string, pays = false) =>
    `Remove ${who}? They lose this game at once, and a change of theirs still building stops${pays ? " (the credits it used so far are charged)" : ""}. What they sent stays in the chat.`,
  removing: "Removing…",
  keep: "Keep",
  waiting: "Invited",
  until: (day: string) => `Link works until ${day}`,
  ended: "Link ended",
  newLink: "New link",
  newLinkLabel: (email: string) => `New link for ${email}`,
  takeBack: "Take back",
  takeBackLabel: (email: string) => `Take back the invitation to ${email}`,
  leave: "Leave this game",
  leaveAsk: (owner: string, pays = false) =>
    `Leave ${owner}'s game? A change of yours still building stops${pays ? ` (${owner} pays for the credits it used so far)` : ""}, and you can come back only with a new invitation.`,
  leaving: "Leaving…",
  stay: "Stay",
  max: (n: number) => `Up to ${n} people besides you.`,
  full: (n: number) => `${n} people are in or invited, the most a game can have. Take an invitation back or remove someone to invite another.`,
  /** In the chat of a shared game. */
  formerMember: "A former member",
  forWhom: (who: string) => `for ${who}`,
  othersBuild: (who: string) => `${who}'s change is building now. You can type yours and send it when it's done.`,
  othersWait: (who: string) => `${who}'s change is waiting for its turn. You can send yours when it's done.`,
  answering: (who: string) => `${who} answers these questions; anything you send is a new request.`,
  answerGone: "These questions can't be answered here any more. Send what you want as a message.",
  /** The composer of a member: whose credits pay. */
  cost: (credits: string, owner: string) => `about ${credits} · ${owner} pays`,
  /** A member's Free builds paused across TypePlay (the kill switch), with the wait as the site says waits. */
  paused: (owner: string, until: string) => `Free builds are paused; they start again ${until}. This game is on ${owner}'s Free plan.`,
  /** The owner, while a member's change builds: Stop asks first. `pays`: on a paid plan a build that runs is charged the
   * credits it used until its Stop (2026-12-26, docs/pricing.md); on Free, or still waiting in line, nothing. */
  ownersTip: (who: string, pays: boolean) =>
    `${who}'s change is building now. You can stop it; ${pays ? "the credits it used so far are charged then" : "nothing is charged then"}.`,
  stopAsk: (who: string, pays: boolean) => `Stop ${who}'s change? It ends now, and ${pays ? "the credits it used so far are charged" : "nothing is charged"}.`,
  /** Your own build on a paid plan: Stop asks first too. A member's: whose credits pay. */
  stopOwnAsk: (owner: string | null) => (owner ? `Stop this build? ${owner} pays for the credits it used so far.` : "Stop this build? The credits it used so far are charged."),
  stopIt: "Stop it",
  keepBuilding: "Keep building",
  /** My games. */
  invitations: "Invitations",
  invitedBy: (owner: string) => `${owner} invites you to build`,
  invitedNote: (owner: string, day: string) => `Changes you send are paid from ${owner}'s credits. Until ${day}.`,
  accept: "Accept",
  acceptLabel: (game: string) => `Accept the invitation to ${game}`,
  accepting: "Joining…",
  decline: "No thanks",
  declineLabel: (game: string) => `No thanks to ${game}`,
  declining: "Declining…",
  shared: "Shared with you",
  sharedStat: (owner: string) => `${owner}'s game`,
  /** The page a link opens (/invite/<token>). */
  pageTitle: (game: string) => `Build ${game} together.`,
  pageLead: (owner: string) =>
    `${owner} invites you to build this game with them: you'll see its chat, its versions and its pictures, and change it with the AI. Every change you send is paid from ${owner}'s credits.`,
  pageNote: (owner: string, day: string) => `From ${owner}, until ${day}.`,
  acceptOpen: "Accept and open it",
  opening: "Opening your invitation…",
  waitingTitle: "You're invited to build a game.",
  signIn: "Sign in with the Google account the invitation was sent to, to see the game and accept.",
  wrongTitle: "This invitation is for another account.",
  signedInAs: (email: string) => `You're signed in as ${email}.`,
  otherAccount: "Use another account",
  endedTitle: "This invitation has ended.",
  failedTitle: "Can't open this invitation.",
  declined: "Invitation declined.",
  declinedLead: (owner: string) => `Nothing changed in ${owner}'s game. If you change your mind, ask ${owner} for a new invitation.`,
  yourGames: "Your games",
  /** You were taken out of a game (removed, or you left in another tab). */
  removedTitle: "You're no longer in this game.",
  removedLead: "Its owner took you out of it, or you left it. What you sent stays in its chat.",
} as const;

/**
 * Pictures with a message (2026-11-04): what the player may attach (the API checks the same by each file's content:
 * apps/server/src/attachments/limits.ts) and the words the box, the chat and the viewer use. `name` is the file's name.
 */
export const pictures = {
  max: 10,
  maxBytes: 10 * 1024 * 1024,
  accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp",
  types: ["image/png", "image/jpeg", "image/webp"],
  add: "Add pictures",
  list: "Pictures to send",
  remove: (name: string) => `Remove ${name}`,
  uploading: (n: number) => (n === 1 ? "Adding your picture…" : `Adding ${n} pictures…`),
  added: (n: number) => (n === 1 ? "Picture added." : `${n} pictures added.`),
  removed: "Picture removed.",
  drop: "Drop them here to add them.",
  wrongType: (name: string) => `“${name}” isn't a PNG, JPG or WebP picture.`,
  tooBig: (name: string) => `“${name}” is over 10 MB. Make it smaller and attach it again.`,
  tooMany: (left: number) => `A message can carry up to 10 pictures${left ? `: ${left === 1 ? "1 was" : `${left} were`} left out` : ""}.`,
  failed: "A picture couldn't be added. Remove it and attach it again.",
  /** In the chat: what a tile opens, and the viewer's title. */
  yours: "Your picture",
  open: (n: number, of: number) => (of === 1 ? "Open your picture" : `Open your picture ${n} of ${of}`),
} as const;

/**
 * The game's icon, owner's side (2026-12-05; lib/icon.ts, components/app/IconPart.tsx): the Share menu's Icon part and the
 * chat line that sets an attached picture as the icon. The AI makes one with every new game; the owner can have it make
 * another (an icon-only change, charged like one), upload their own, or go back.
 */
export const gameIcon = {
  title: "Icon",
  where: "On its page, in the gallery and on the phone.",
  own: "Yours. Changes to the game leave it as it is.",
  ai: "Made by the AI from your game. Changes keep it.",
  none: "None yet: the game's picture shows instead. The AI can make one, or upload your own.",
  /** No icon and no picture of the game either (a build whose start screen wasn't captured). */
  nothing: "None yet. The AI can make one, or upload your own.",
  making: "The AI is making a new icon. It shows here when it's done.",
  waiting: "New icon waits until the change that's running is done.",
  make: "New icon",
  starting: "Starting…",
  upload: "Upload",
  uploading: "Uploading…",
  remove: "Remove",
  removing: "Removing…",
  /** Under the buttons: what New icon costs (the estimate of a small change on Fast), and what Upload takes. */
  cost: (credits: string | null) => `New icon: ${credits ? `about ${credits}` : "a small change's credits"}. Upload: PNG, JPEG or WebP, up to 8 MB, free.`,
  alt: "The game's icon",
  wrongType: "That isn't a PNG, JPEG or WebP picture.",
  tooBig: "That picture is over 8 MB. Make it smaller and upload it again.",
  tooSmall: "That picture is too small: at least 256 × 256 pixels.",
  /** The chat line ("use this picture as the icon"): done, and the two ways it can't go. */
  set: "Done: that picture is the game's icon now. Remove it any time in Share.",
  onePicture: "Attach one picture to use it as the icon, then send again.",
  ownerOnly: "Only the game's owner can change its icon.",
} as const;

/**
 * The Assets tab (2026-11-04, docs/design/assets.md): every picture, 3D model, sound and font the game's current version
 * uses, with Download and Change it. Change it's sentence names the asset and its handle in the code (the look's key, the
 * sound's name, the file's path) in brackets, so the AI changes that one thing (packages/agent/rules/EDIT.md).
 */
export const assets = {
  tab: "Assets",
  /** The switch in the game's bar on a computer (Play / Assets), read as one control. */
  stage: "Show the game or its assets",
  play: "Play",
  list: "The game's assets",
  kinds: { all: "All", picture: "Pictures", model: "3D models", sound: "Sounds", font: "Fonts" },
  filter: "Show",
  count: (n: number) => (n === 1 ? "1 asset" : `${n} assets`),
  search: "Search the assets",
  searchHint: "Search by name",
  noMatch: (q: string) => `Nothing here is called “${q}”.`,
  loading: "Listing the assets…",
  failed: "The assets couldn't be listed.",
  retry: "Try again",
  noGame: "The assets show here once your game is built.",
  empty: "This game draws everything as it runs, so there is nothing to list. Ask in the chat to change anything you see.",
  ask: "Ask in the chat",
  files: "Listed from the game's files: art the AI drew in code shows here after your next change.",
  none: "This version was made before the asset list. Ask for any change and the new version lists its assets.",
  /** How it was made, under its name in the viewer. */
  made: (a: { kind: string; made: string; credit?: string; frames?: number }) =>
    a.made === "code"
      ? a.kind === "sound"
        ? "A sound the AI made in code"
        : a.frames
          ? "An animation the AI drew in code"
          : "Drawn in code by the AI"
      : a.made === "library" && a.credit
        ? `From ${a.credit}: free to use`
        : ({ picture: "A picture file in your game", model: "A 3D model file in your game", sound: "A sound file in your game", font: "A font file in your game" } as Record<string, string>)[a.kind] ?? "A file in your game",
  used: (parts: string[]) => `Used in ${parts.join(", ")}`,
  frames: (n: number) => `${n} frames`,
  seconds: (s: number) => (s < 10 ? `${s.toFixed(2).replace(/0$/, "")} s` : s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`),
  music: "Music",
  sound: "Sound",
  model: "3D model",
  font: "Font",
  fontSample: "The quick brown fox jumps over the lazy dog",
  fontLetters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789",
  change: "Change it",
  download: "Download",
  downloading: "Downloading…",
  playSound: (name: string) => `Play ${name}`,
  stopSound: (name: string) => `Stop ${name}`,
  playFrames: "Play the frames",
  stopFrames: "Stop the frames",
  turn: "Drag to turn it, pinch or scroll to zoom.",
  /** Under Change it and Download: what Change it does, and what it costs (nothing until Send). */
  changeNote: "Change it puts this into your message. Nothing is sent or charged until you press Send.",
  /** The handle in the viewer, named so it reads as what it is. */
  inCode: (key: string) => `In the code: ${key}`,
  inFile: (file: string) => `File: ${file}`,
  soundFailed: "This sound couldn't be played. Try again.",
  keys: "The arrow keys move between the assets; Enter opens one.",
  version: (n: number) => `Version ${n}`,
  noTurn: "This model's file type can't be turned here: download it to open it in a 3D app.",
  close: "Close",
  previous: "Previous asset",
  next: "Next asset",
  of: (n: number, total: number) => `${n} of ${total}`,
  /** A tile's name for screen readers: "Gold coin, picture, 40 by 40". */
  tileLabel: (a: { name: string; kind: string; frames?: number; seconds?: number }) =>
    [a.name, a.frames ? `animation, ${a.frames} frames` : ({ picture: "picture", model: "3D model", sound: "sound", font: "font" } as Record<string, string>)[a.kind], a.seconds ? `${a.seconds.toFixed(1)} seconds` : ""].filter(Boolean).join(", "),
  /** Change it's sentence: the player finishes it ("…(coin) so it shines"); two in a row join with a comma. */
  starter: (a: { name: string; kind: string; key?: string; file?: string; frames?: number; seconds?: number }) => {
    const noun = a.kind === "picture" ? (a.frames ? "animation" : "picture") : a.kind === "model" ? "3D model" : a.kind === "font" ? "font" : (a.seconds ?? 0) >= 15 ? "music" : "sound";
    return `Change the ${noun} “${a.name}” (${a.key ?? a.file ?? a.name}) `;
  },
  changeFailed: "Its picture couldn't be fetched for the chat. Try again.",
  /** The update while the list is open: a new version is ready (said on the Play switch). */
  fresh: ", new version ready",
} as const;

/** The Tune panel (2026-11-22, PLAN.md "Better than the competitors" #6): a game's own numbers as sliders beside it. Trying
 * numbers restarts the game with them; keeping them is a new version. Neither uses the AI or credits. */
export const tune = {
  pill: "Tune",
  /** The pill's words for screen readers: what it opens, and that numbers are being tried. */
  pillLabel: (open: boolean) => (open ? "Close Tune" : "Tune the game's numbers"),
  unkept: ", numbers not kept yet",
  title: "Tune",
  lead: "Move a slider and the game restarts with that number. Free: no AI, no credits.",
  close: "Close Tune",
  loading: "Reading the game's numbers…",
  failed: "The numbers couldn't be read.",
  retry: "Try again",
  emptyTitle: "No numbers to tune yet.",
  emptyNote: "Ask the AI to add sliders: a change like any other, with its credits. Then you change them here as often as you like, for free.",
  emptyButton: "Ask for sliders",
  /** The ready sentence the empty state's button puts into the chat box (the player still sends it). */
  emptyAsk: "Add sliders for the main numbers in my game, like speed, jump height, gravity, enemies and lives, so I can tune them myself.",
  /** Why the sliders are off: one plain line. */
  busy: {
    running: "The AI is changing your game. Tune it when the new version is ready.",
    queued: "A change is waiting its turn. Tune the game when it's done.",
    exporting: "An Android build is running. Tune the game when it's done.",
    saving: "Saving the game with your numbers. This can take a minute.",
  },
  /** After a number's words, for screen readers: it is being tried and not kept. */
  changed: "not kept yet",
  /** The reset arrow: back to the AI's number. */
  reset: (label: string, value: string) => `${label}: back to the AI's number, ${value}`,
  resetAll: "Reset all",
  resetAllHint: "Back to the AI's numbers",
  undo: "Undo changes",
  /** Undo in a narrow panel (a phone; the side panel on a laptop), beside Keep on one row. */
  undoShort: "Undo",
  keep: "Keep these numbers",
  keeping: "Keeping…",
  free: "Free. Uses no AI and no credits.",
  kept: (n: number) => `Kept as version ${n}. No credits used.`,
  nothingNew: "These are the numbers your game already has.",
  restarting: "Restarting with your numbers…",
  /** Said once a try loads (the frame's own pill shows it). */
  restarted: "The game restarted with your numbers.",
  /** Under a typed number the panel had to change: the range and the steps it keeps to. */
  between: (min: string, max: string, step: string) => `From ${min} to ${max}, in steps of ${step}.`,
  number: (label: string, unit: string) => (unit ? `${label}, the number in ${unit}` : `${label}, the number`),
  /** A draft dropped because a new version has other numbers. */
  dropped: "The new version has other numbers: the ones you hadn't kept are gone.",
} as const;
