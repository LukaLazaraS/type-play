// The Android screens' words (docs/android-export-design.md §11-12): the pill, the plan panel,
// setup, the hub, the signing key and the phone link (the Google Play wizard is content/play.ts). Plain player
// language; the two file kinds are explained once, in `formats`, and named APK and AAB after that.
import { site } from "./site";

export const APP_NAME_MAX = 30;
export const PACKAGE_MAX = 80;
/** The build's file is kept this long; "Build again" afterwards. */
export const FILE_DAYS = 30;
/** The phone link's life. */
export const LINK_MINUTES = 10;

/** The same rules as the API's (apps/server/runner/android-prepare.mjs), so a bad name is said before the request. */
const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const RESERVED = ["com.example.", "com.android.", "android.", "com.google."];
export function packageNameProblem(name: string): string | null {
  if (!name) return "Type a package name.";
  if (name.length < 3 || name.length > PACKAGE_MAX) return `A package name is 3 to ${PACKAGE_MAX} characters.`;
  if (!PACKAGE_RE.test(name)) return "A package name looks like com.yourname.game: lowercase letters, digits and underscores, dots between parts, each part starting with a letter.";
  if (RESERVED.some((p) => name.startsWith(p))) return `Google Play doesn't allow names starting with ${RESERVED.map((p) => p.slice(0, -1)).join(", ")}.`;
  return null;
}
/** The suggested package name: app.typeplay.<slug>_<game id>, as the API makes it when none is given. */
export function defaultPackageName(gameName: string, projectId: string): string {
  let slug = gameName
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20)
    .replace(/_+$/, "");
  if (!slug || /^[0-9]/.test(slug)) slug = `g${slug}`;
  return `app.typeplay.${slug}_${projectId}`;
}

export const android = {
  pill: "Android",
  /** A soft hyphen at its syllable: 200% text on a 280px phone breaks it "An-droid.", never "Android / ." (2026-11-21). */
  title: "An\u00ADdroid.",
  /** Under the title: what this page is for, in one line. */
  lead: "Your game as an app: on your own phone today, on Google Play when you're ready.",

  /** The two file kinds, explained once. */
  formats: {
    apk: { name: "APK", what: "a file you install on your own phone" },
    aab: { name: "AAB", what: "the file Google Play takes" },
    line: "An APK is a file you install on your own phone. An AAB is the file Google Play takes. Both are signed with a key made for this game.",
  },

  /** Free: no exports (the API answers 403 plan_no_export). */
  plan: {
    title: "Android builds come with a plan.",
    text: "Free is for making and playing in the browser. Every paid plan builds Android apps for no credits, up to 10 builds a game a day.",
    action: "See the plans",
    href: "/billing?change=1",
  },
  /** This server has no Android toolchain (Me.features.android is false). */
  off: "Android builds aren't available yet.",
  /** The game has no build yet. */
  noGame: { text: "Build your game first. The Android app is made from a version of your game.", action: "Back to the game" },

  setup: {
    title: "Set up Android.",
    lead: "Android needs a name for the app and a package name, its id on Google Play. The icon is optional. Then you build.",
    go: "Set up Android",
    busy: "Setting up…",
    /** After setup the hub appears, with this line above it. */
    done: "Android is set up. Build the APK to put the game on your phone.",
  },
  identity: {
    title: "This app",
    edit: "Change",
    save: "Save",
    busy: "Saving…",
    cancel: "Cancel",
    appName: { label: "App name", hint: `The name under the icon and in the store. ${APP_NAME_MAX} letters at most.` },
    packageName: {
      label: "Package name",
      hint: "Made from the game's name. Players never see it.",
      own: "Use my own",
      ownHint: "Like com.yourname.game: lowercase letters, digits and underscores, with dots between the parts.",
      suggested: "Use the suggested one",
      /** Under the field before the first AAB. */
      lock: "This can't change after your first upload to Google Play: a new name is a new app.",
      /** After the first AAB. */
      locked: "Fixed by your first Play package. Changing it makes a new app on Google Play.",
      /** The ask when it is locked and the user changes it anyway. */
      ask: "Change the package name? Google Play will treat it as a new app: your current listing can't update to this one.",
      confirm: "Change it anyway",
    },
    icon: {
      label: "Icon",
      poster: "The game's start screen, cropped square.",
      game: "The game's icon (change it in Share).",
      own: "Your own PNG.",
      placeholder: "A neutral icon, until the game has a start screen or you upload one.",
      upload: "Upload a PNG",
      replace: "Upload another",
      usePoster: "Use the game's picture",
      useGame: "Use the game's icon",
      rules: "A square PNG, 512×512 or bigger, under 1 MB.",
      notPng: "That isn't a PNG file.",
      notSquare: "That file isn't square, or is smaller than 512×512.",
      tooBig: "The icon must be under 1 MB.",
    },
  },

  build: {
    title: "Build",
    version: "Version",
    current: "playing now",
    apk: { action: "APK for your phone", time: "usually under a minute" },
    aab: { action: "AAB for Google Play", time: "usually 2 to 4 minutes" },
    leave: "You can leave this page: it keeps going.",
    stop: "Stop",
    stopping: "Stopping…",
    /** The live line per status. */
    queued: "Waiting for its turn",
    ahead: (n: number) => (n === 1 ? "1 build ahead of it" : `${n} builds ahead of it`),
    running: "Building",
    signing: "Signing with your key",
    /** Today's allowance is used (10 a game, 30 an account a day). */
    noneToday: "That's today's builds for this game. More tomorrow.",
    noneTodayUser: "That's today's builds for your account. More tomorrow.",
  },

  builds: {
    title: "Your builds",
    empty: "No builds yet. Your first one appears here with its download.",
    status: {
      queued: "Waiting",
      running: "Building",
      signing: "Signing",
      done: "Ready",
      failed: "Didn't work",
      expired: "Expired",
      cancelled: "Stopped",
    } as Record<string, string>,
    download: "Download",
    downloading: "Getting the file…",
    phone: "Phone link",
    checks: "Checks",
    details: "Details",
    again: "Build again",
    /** A game-code failure: building again fails the same way; the chat is the way out. */
    chat: "Open the chat",
    cancel: "Stop",
    /** An expired row. */
    expired: `Files are kept ${FILE_DAYS} days. Build again for a fresh one.`,
    /** The file is kept 30 days; said as what to do, not as the app expiring. */
    expires: (days: number) => (days <= 0 ? "Download it today" : days === 1 ? "Download it by tomorrow" : `Download it within ${days} days`),
    /** Where the launcher icon came from, on a done row. */
    icon: { poster: "icon: the start screen", own: "icon: your PNG", game: "icon: the game's icon", placeholder: "icon: neutral" } as Record<string, string>,
  },

  phone: {
    title: "On your phone",
    caption: "On a computer? Scan this with your phone.",
    /** When the link is too long for a code (the API's is not; a very long API address would be): the text alone. */
    noCode: "Send this link to your phone, or open it there.",
    life: (minutes: number) => (minutes <= 0 ? "This link has expired. Make a new one." : minutes === 1 ? "Good for 1 more minute." : `Good for ${minutes} more minutes.`),
    expired: "This link has expired.",
    again: "New link",
    copy: "Copy link",
    copied: "Copied",
    steps: [
      "Open the link on your phone and download the file.",
      "Tap the download. Android asks to let your browser install apps: allow it once.",
      "If Google Play Protect warns you, it is because the app is not from the Play Store yet: tap More details, then Install anyway.",
      "If you later install the Play version, uninstall this one first: the two are signed differently.",
    ],
  },

  key: {
    title: "Your signing key",
    text: "This key signs the Android builds of this game. You don't need it to put the app on your phone: TypePlay keeps an encrypted copy, so your builds here keep working. Download it to publish updates from your own computer, and keep it with its password: anyone who has it can upload versions of your game.",
    /** Behind "If you lose it". */
    more: "Google Play keeps the real signing key for you (Play App Signing); this one only proves it is you who uploads.",
    lostTitle: "If you lose it",
    lost: "Google can replace it: Play Console > Protected with Play > Play Store protection > Manage Play app signing > Request upload key reset. The new key works about two days later.",
    fingerprint: "Fingerprint (SHA-256)",
    download: "Download signing key",
    downloading: "Getting the key…",
    inside: "A .zip with the key file and a README that has its password. 5 downloads a day.",
    never: "Not downloaded yet.",
    downloaded: (n: number, when: string) => `Downloaded ${n === 1 ? "once" : `${n} times`}, last on ${when}.`,
  },

  checks: {
    lead: "What Google Play looks at, checked on the file itself.",
  },

  /** While an Android build runs, the game page says so (chat, restore and delete wait). */
  exporting: {
    stage: "Building the Android version…",
    composer: "An Android build is running. You can type your next change and send it when it's done.",
  },

  help: site.email,
} as const;
