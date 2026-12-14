// The App Store wizard's words (2026-12-14; docs/ios-export-design.md §16): /games/<id>/ios, its pill on the game page
// and the game's More menu on a phone. Every Apple and Codemagic step here follows their own pages as read on 2026-12-14
// (docs/research/ios-export-2026.md A1-A10, M5; Apple's help pages for API keys, TestFlight's internal testers, App
// Privacy, age ratings and the Digital Services Act; Codemagic's REST API page for the token). A step they change is
// changed here. Plain player language: short sentences, Apple's own names for its screens and buttons, no developer words.
import type { AppStoreCategory, AppStoreConsoleStepId, AppStoreStepId, IosBuildStatus, IosFailCode } from "@typeplay/shared";
import { android } from "./android";

/** The name under the icon on the iPhone, and the App Store name (Apple: 2 to 30 characters). */
export const APP_NAME_MAX = 30;
export const SUBTITLE_MAX = 30;
export const PROMO_MAX = 170;
export const DESCRIPTION_MAX = 4000;
/** Apple counts the keywords in bytes, not letters. */
export const KEYWORDS_BYTES = 100;
export const EMAIL_MAX = 254;
export const DEVELOPER_MAX = 80;
export const URL_MAX = 500;
export const REVIEW_NOTES_MAX = 4000;
/** iPhone screenshots: 1 to 10 per size (A9). */
export const SHOTS_MIN = 1;
export const SHOTS_MAX = 10;
/** A .p8 key file and a certificate's private key are a few hundred bytes; the API takes up to 4 and 8 KB. */
export const P8_MAX = 4096;
export const PEM_MAX = 8192;

export const STEP_ORDER: AppStoreStepId[] = ["account", "key", "codemagic", "app", "build", "listing", "console"];
/** A step's number in the list (1-7), for "Fix it in step 3". */
export const stepN = (id: AppStoreStepId) => STEP_ORDER.indexOf(id) + 1;
export const CONSOLE_ORDER: AppStoreConsoleStepId[] = ["agreements", "app-info", "age-rating", "privacy", "pricing", "trader", "testflight", "version", "review", "submit"];
/** A build still on its way (queued here up to the upload to Apple). */
export const IOS_ACTIVE: IosBuildStatus[] = ["queued", "exporting", "uploading", "building", "signing", "publishing"];
/** The stages a build passes, in order, for its live list. */
export const IOS_STAGES: IosBuildStatus[] = ["queued", "exporting", "uploading", "building", "signing", "publishing"];

/** The App Store's game categories as App Store Connect names them. */
export const CATEGORIES: Record<AppStoreCategory, string> = {
  GAMES_ACTION: "Action",
  GAMES_ADVENTURE: "Adventure",
  GAMES_BOARD: "Board",
  GAMES_CARD: "Card",
  GAMES_CASINO: "Casino",
  GAMES_CASUAL: "Casual",
  GAMES_FAMILY: "Family",
  GAMES_MUSIC: "Music",
  GAMES_PUZZLE: "Puzzle",
  GAMES_RACING: "Racing",
  GAMES_ROLE_PLAYING: "Role Playing",
  GAMES_SIMULATION: "Simulation",
  GAMES_SPORTS: "Sports",
  GAMES_STRATEGY: "Strategy",
  GAMES_TRIVIA: "Trivia",
  GAMES_WORD: "Word",
};

/** Apple's rule for a bundle ID (letters, digits, hyphens, dots between parts), checked before the request; the API has
 * the last word (a name another team has, or one Apple refuses). */
const BUNDLE_RE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export function bundleIdProblem(id: string): string | null {
  if (!id) return "Type a bundle ID.";
  if (id.length > 155) return "A bundle ID is at most 155 characters.";
  if (!BUNDLE_RE.test(id)) return "A bundle ID looks like com.yourname.game: letters, digits and hyphens, with dots between the parts.";
  if (/^com\.(example|apple)\./i.test(id)) return "Apple doesn't allow bundle IDs starting with com.example or com.apple.";
  return null;
}
/** The parts of a version ("1.0", "1.2.3"): numbers, at most three. */
export const versionOk = (v: string) => /^\d{1,4}(\.\d{1,4}){0,2}$/.test(v);
/** An App Store Connect Issuer ID is a UUID; a Key ID is 10 capital letters and digits. */
export const issuerOk = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const keyIdOk = (v: string) => /^[A-Z0-9]{10}$/.test(v);
/** The text of an AuthKey_<id>.p8 file. */
export const p8Ok = (v: string) => /-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(v);
/** An unencrypted RSA private key, PKCS#1 or PKCS#8. */
export const pemOk = (v: string) => /-----BEGIN (RSA )?PRIVATE KEY-----[\s\S]+-----END (RSA )?PRIVATE KEY-----/.test(v);

const ASC = "https://appstoreconnect.apple.com";
const ENROL = "https://developer.apple.com/programs/enroll/";
const CODEMAGIC = "https://codemagic.io/signup";
const CERTIFICATES = "https://developer.apple.com/account/resources/certificates/list";
const TESTFLIGHT_APP = "https://apps.apple.com/app/testflight/id899247664";

export const appstore = {
  /** The pill on the game page (screens wider than a phone) and the More menu's row on a phone. */
  pill: "App Store",
  pillLabel: "App Store: publish your game on the App Store",
  menu: "Publish on the App Store",

  /** The page's headline and its line (the h1 of /games/<id>/ios). */
  title: "App Store.",
  lead: "Seven steps from your game to TestFlight on your iPhone and a listing ready for Apple. Your own Apple account and keys, no Mac needed, and nothing here costs credits.",
  back: "Back to the game",
  documentTitle: (game: string) => `App Store: ${game} | TypePlay`,
  stepsLabel: "Steps to the App Store",
  stepOf: (n: number) => `Step ${n} of ${STEP_ORDER.length}`,
  status: { todo: "To do", done: "Done", attention: "Needs a look" },
  stepWord: (n: number) => `Step ${n}`,
  nav: { back: "Back", nextTo: (title: string) => `Next: ${title}`, last: "Back to the game", label: "Back and next" },
  said: { done: (title: string) => `${title}: done.`, attention: (title: string) => `${title}: needs a look.` },
  count: (done: number) => `${done} of ${STEP_ORDER.length} done`,
  saving: "Saving…",
  saved: "Saved",
  notSaved: "Not saved. Check your connection; we try again with your next change.",
  done: { mark: "Mark as done", marked: "Marked as done", undo: "Not done yet" },
  signIn: "Sign in to put your game on the App Store.",
  cantOpen: "Can't open this page.",
  yourGames: "Your games",
  opening: "Opening…",
  starting: "Starting…",
  checking: "Checking…",
  forgetting: "Forgetting…",
  copyWhat: (what: string) => `the ${what}`,
  /** "Fix it in step 2" and friends, under a check line. */
  fix: (n: number) => `Fix it in step ${n}`,
  look: (n: number) => `Go to step ${n}`,
  openAsc: "Open App Store Connect",
  ascHref: ASC,
  ascAppsHref: `${ASC}/apps`,
  ascAccessHref: `${ASC}/access/integrations/api`,
  ascBusinessHref: `${ASC}/business`,

  /** Under the lead of the steps with files, copies and Apple's site (`computer: true`), on phones only. */
  onComputer: "Easier on a computer; your progress is saved.",
  /** The seven steps, in the order of AppStoreStepId. `title` heads the step; `short` is for links that go to it. */
  steps: {
    account: { title: "Your Apple account", short: "your Apple account", lead: "Your game goes out under your own Apple Developer account. Apple checks who you are first, which takes a day or more, so start it now." },
    key: { title: "App Store Connect key", short: "the Apple key", lead: "A key that lets TypePlay register your app and upload its builds without your Apple password. You can revoke it any time.", computer: true },
    codemagic: { title: "Codemagic", short: "Codemagic", lead: "Codemagic lends a Mac in the cloud that compiles and signs your game. It runs in your own free account." },
    app: { title: "Bundle ID and app record", short: "the app record", lead: "Your app's ID at Apple, registered for you, then the one step Apple keeps by hand: making the app in App Store Connect.", computer: true },
    build: { title: "Build for TestFlight", short: "the build", lead: "A cloud Mac builds the version playing now, signs it and uploads it to Apple. Then you install it from TestFlight." },
    listing: { title: "Store pictures and texts", short: "the listing", lead: "The icon, iPhone screenshots at the size Apple asks for, and your listing's words, drafted from your game." },
    console: { title: "In App Store Connect", short: "App Store Connect", lead: "Everything above goes into App Store Connect, in this order. Tick each part as you finish it, then send it to Apple.", computer: true },
  } satisfies Record<AppStoreStepId, { title: string; short: string; lead: string; computer?: true }>,

  /** Free: the plan panel and what the wizard does (the way to paid plans). */
  plan: {
    title: "The App Store comes with a plan.",
    text: "Every paid plan opens this guide and builds for TestFlight, for no credits. You bring your own Apple Developer account and a free Codemagic account. Here is what it does for you:",
    makes: [
      "Builds your game for iPhone on a cloud Mac. No Mac of your own needed.",
      "Signs it and sends it to TestFlight with your own App Store Connect key.",
      "Registers your app's bundle ID at Apple for you.",
      "The icon and iPhone screenshots at the size Apple asks for.",
      "The App Store texts and a privacy policy, drafted from your game.",
      "Every App Store Connect step in order, with what to paste where.",
    ],
    action: android.plan.action,
    href: android.plan.href,
  },
  /** This server has the App Store wizard off (Me.features.ios false, 503 ios_off). */
  off: "App Store builds aren't available yet.",
  noGame: { text: "Build your game first. The iPhone app is made from a version of your game.", action: "Back to the game" },
  /** The game's iOS setup failed when the page opened it. */
  setupFailed: "We couldn't get the App Store guide ready for this game.",

  account: {
    kind: {
      legend: "Who will publish it?",
      options: [
        { id: "individual", label: "Individual" },
        { id: "organization", label: "Organization" },
      ] as { id: "individual" | "organization"; label: string }[],
      individual: "You, as a person. Your legal name shows as the seller on the App Store. Apple may check your ID in its Apple Developer app.",
      organization: "A company or other legal entity. It needs a D-U-N-S number, free from Dun & Bradstreet (about 5 business days), a public website, and the right to sign for the company. Apple then verifies it. The company's name shows as the seller.",
      none: "Individual is you as a person; Organization is a company. Both can earn money.",
    },
    signUp: {
      title: "Signing up",
      items: [
        "99 US dollars a year, or the price Apple shows for your country.",
        "An Apple Account with two-factor authentication turned on.",
        "Your legal name and address, exactly as on your ID.",
      ],
      link: "Open Apple's enrolment page",
      href: ENROL,
    },
    api: {
      title: "API access, once, by the Account Holder",
      text: "TypePlay works with an App Store Connect API key, never your Apple password. Before anyone in your team can make a key, the Account Holder (the person who enrolled) asks Apple for API access, once:",
      steps: ["In App Store Connect, open Users and Access, then Integrations. App Store Connect API is already open.", "Click Request Access.", "Tick the box to agree to the terms, then click Submit."],
      review: "Apple reviews each request. Codemagic, step 3, doesn't need it, so you can do that meanwhile.",
      link: "Open Integrations in App Store Connect",
    },
    agreements: {
      title: "Agreements",
      text: "The Account Holder accepts Apple's agreements in App Store Connect, under Business. When Apple updates one, uploads stop until it's accepted again. If that happens, this guide says so.",
    },
    ready: "I have an active Apple Developer account.",
    pickKind: "Pick who will publish it, above, and this step is done.",
  },

  key: {
    secret: "TypePlay keeps the key encrypted and never shows it again, not even to you: only the end of its Key ID shows here. You can revoke it in App Store Connect any time.",
    howTitle: "Make the key, in about 2 minutes",
    howShow: "How to make a key",
    how: [
      "Open App Store Connect and sign in as the Account Holder or an Admin.",
      "Open Users and Access, then Integrations. App Store Connect API is already open.",
      "Click Team Keys, then Generate API Key. If you already have a key, click the add button (+).",
      "Name it TypePlay. Under Access, pick Admin.",
      "Click Generate, then Download API Key. Apple lets you download it only once: keep the file somewhere safe.",
      "Copy the Issuer ID, shown above the list of keys, and the Key ID in your key's row.",
    ],
    whyTitle: "Why a team key with Admin",
    why: [
      "Only an Admin key can make the certificate that signs your app. Apple's individual keys can't register apps at all.",
      "TypePlay uses it only to register your app's ID, sign and upload your builds, and read how they are doing.",
      "If your team already has a distribution certificate you can give us (step 3), an App Manager key is enough.",
    ],
    formTitle: "Your key's details",
    issuer: { label: "Issuer ID", hint: "A long ID with dashes, like 57246542-96fe-1a63-e053-0824d011072a.", bad: "That isn't an Issuer ID yet: it's 32 letters and digits in 5 groups with dashes." },
    keyId: { label: "Key ID", hint: "10 capital letters and digits, like 2X9R4HXF34.", bad: "A Key ID is 10 capital letters and digits." },
    file: {
      label: "Key file",
      hint: "The AuthKey_….p8 file you downloaded.",
      pick: "Pick the .p8 file",
      another: "Pick another file",
      picked: (name: string) => `${name}, ready to send.`,
      none: "No file picked yet.",
      bad: "That file isn't an App Store Connect key. It's the AuthKey_….p8 file Apple let you download once.",
      big: "That file is too big for an App Store Connect key.",
    },
    save: "Check and save",
    saving: "Asking Apple…",
    needAll: "Fill in the Issuer ID and the Key ID, and pick the key file.",
    saved: (end: string) => `Saved. Key ID ends in ${end}.`,
    team: (team: string) => `Apple team ${team}.`,
    noProvision: "This key can't make certificates. Make a team key with Admin access, or give TypePlay a certificate your team already has in step 3.",
    checkAgain: "Check again",
    replace: "Use another key",
    cancelReplace: "Keep the saved key",
    forget: "Forget it here",
    forgetAsk: "Forget the key here? Builds stop until you save one again.",
    forgetYes: "Forget the key",
    forgetNo: "Keep it",
    forgotten: "Forgotten here. Revoke it in App Store Connect too: Users and Access, Integrations, Team Keys, then Revoke next to it.",
    checked: (ago: string) => `Checked ${ago}`,
    agreement: "The Account Holder accepts it in App Store Connect, under Business.",
    openBusiness: "Open Business in App Store Connect",
  },

  codemagic: {
    howTitle: "Connect Codemagic, in about 2 minutes",
    howShow: "How to connect Codemagic, and its minutes",
    how: [
      "Sign up at codemagic.io. It's free.",
      "Stay on your personal account, not a team: Codemagic gives free minutes to personal accounts only.",
      "Open Account settings, then API token, and click Show.",
      "Copy the token and paste it below.",
    ],
    signUp: "Open Codemagic",
    signUpHref: CODEMAGIC,
    minutesTitle: "Minutes and money",
    minutes: [
      "A personal account gets 500 free Mac minutes a month, back on the 1st, one build at a time.",
      "A build usually takes 10 to 25 minutes.",
      "Past the free minutes, Codemagic charges about $0.10 a minute, and only once you turn billing on there.",
    ],
    whatTitle: "What TypePlay puts there",
    what: "One app: TypePlay's builder. Its code is public and holds nothing of yours. Your Apple key goes into its secret settings, which Codemagic never shows again. Forget the token here and the builder leaves your account too.",
    formTitle: "Your token",
    token: { label: "Codemagic API token", hint: "From Account settings, then API token.", bad: "That doesn't look like a Codemagic token yet." },
    save: "Check and save",
    saving: "Asking Codemagic…",
    saved: (end: string) => `Saved. Token ends in ${end}.`,
    builderReady: "TypePlay's builder is in your Codemagic account.",
    builderWaits: "TypePlay's builder joins your Codemagic account once your Apple key is saved in step 2.",
    checkAgain: "Check again",
    replace: "Use another token",
    cancelReplace: "Keep the saved token",
    forget: "Forget it here",
    forgetAsk: "Forget the token here? TypePlay's builder leaves your Codemagic account, and builds stop until you save one again.",
    forgetYes: "Forget the token",
    forgetNo: "Keep it",
    forgotten: "Forgotten here, and TypePlay's builder left your Codemagic account. You can revoke the token in Codemagic too: Account settings, API token, Revoke.",
  },

  certificate: {
    title: "The certificate that signs your app",
    noKey: "Once your Apple key is saved, this says how your builds are signed.",
    ours: "TypePlay makes one distribution certificate for your Apple team on your first build, and every game reuses it. It never makes one per build.",
    count: (n: number, max: number) => `Your team has ${n} of Apple's ${max} distribution certificates.`,
    full: (max: number) => `Your team is at Apple's limit of ${max}. Give TypePlay one you already have (below), or revoke one you no longer use.`,
    revoke: "Open Certificates at Apple",
    revokeHref: CERTIFICATES,
    revokeNote: "Revoking a certificate doesn't remove apps already on the App Store, but builds signed with it and not yet sent for review may stop working.",
    own: "Signing with a certificate your team already had.",
    until: (date: string) => `Valid until ${date}.`,
    soon: (days: number) => (days <= 0 ? "It has run out: the next build makes a new one with the same key." : `It runs out in ${days} ${days === 1 ? "day" : "days"}: the next build after that makes a new one with the same key.`),
    useOwn: "Use a certificate you already have",
    ownLead: "Its private key, as an unencrypted PEM file, from where the certificate was made (Codemagic, fastlane, or OpenSSL). TypePlay checks it belongs to one of your team's certificates.",
    pick: "Pick the private key file",
    picked: (name: string) => `${name}, ready to send.`,
    bad: "That file isn't an unencrypted private key. It starts with -----BEGIN RSA PRIVATE KEY----- or -----BEGIN PRIVATE KEY-----.",
    big: "That file is too big for a private key.",
    save: "Check and use it",
    saving: "Checking…",
    useOurs: "Let TypePlay make one instead",
  },

  app: {
    name: { label: "Name on the iPhone", hint: `The name under the icon, ${APP_NAME_MAX} letters at most. You can change it later. The name on the App Store is set in step 6, with its texts.` },
    bundle: { label: "Bundle ID", what: "Your app's ID at Apple. App Store Connect asks for it when you make the app.", lock: "It can't change after your first upload: a new bundle ID is a new app." },
    own: "Use my own bundle ID",
    ownCancel: "Keep this one",
    ownHint: "Letters, digits and hyphens, with dots between the parts, like com.yourname.skyhopper.",
    newApp: "Make it a new app. The old one stays in App Store Connect.",
    save: "Save",
    saving: "Saving…",
    savedName: "Name saved.",
    registerTitle: "Register it at Apple",
    registerText: "TypePlay registers the bundle ID in your Apple team with your key, so it shows in App Store Connect's list.",
    register: "Register the bundle ID",
    registering: "Registering…",
    registered: "Registered in your Apple team.",
    needsKey: "Save your Apple key first, in step 2.",
    recordTitle: "Make the app in App Store Connect",
    recordWhy: "This is the one step Apple's API can't do, so it's yours. It takes about 2 minutes.",
    recordSteps: [
      "Open App Store Connect, then Apps.",
      "Click the add button (+), then New App.",
      "Tick iOS. Type the name below. Pick English (U.S.) as the primary language.",
      "Under Bundle ID, pick yours from the list. Type the SKU below.",
      "Under User Access, pick Full Access, then click Create.",
    ],
    values: { name: "App Store name", language: "Primary language", bundle: "Bundle ID", sku: "SKU" },
    language: "English (U.S.)",
    nameTaken: "Names are unique on the App Store. If Apple says it's taken, try another, and change it in step 6 too.",
    changeName: "Change the App Store name in step 6",
    agreementFirst: "App Store Connect won't let anyone add an app until the Account Holder accepts the latest agreement, under Business.",
    find: "I made it: find it",
    finding: "Looking for it…",
    found: (name: string) => `Found in App Store Connect: ${name}.`,
    notRegistered: "Register the bundle ID first, above.",
  },

  build: {
    current: (n: number) => `From version ${n} of your game, the version playing now.`,
    versionLabel: "Version on the App Store",
    versionHint: "What players see, like 1.0. It only goes up; each release after the first needs a higher one.",
    versionBad: "A version is numbers with dots, like 1.0 or 1.2.1, and higher than the last one.",
    versionSave: "Save",
    versionChange: "Change the version",
    versionKeep: "Keep this version",
    numbers: (version: string, next: number) => `Version ${version}, build ${next}`,
    build: "Build for TestFlight",
    buildThis: "Build this version",
    again: "Build again",
    time: "usually 10 to 25 minutes",
    minutes: "It uses your Codemagic minutes, not credits.",
    needs: "Before the first build:",
    missing: {
      key: "Your App Store Connect key, saved and working.",
      codemagic: "Your Codemagic token, saved and working.",
      register: "The bundle ID registered at Apple.",
      record: "The app made in App Store Connect.",
    },
    older: (old: number, now: number) => `Your last build is from version ${old}. The game is now version ${now}: build this version.`,
    leave: "You can leave this page. It keeps going, and this page shows where it is when you come back.",
    stop: "Stop the build",
    stopping: "Stopping…",
    noStop: "Apple already has the upload, so it can't be stopped now.",
    stages: {
      queued: "Waiting to start",
      exporting: "Making the Xcode project",
      uploading: "Handing it to the cloud Mac",
      building: "Compiling on the cloud Mac",
      signing: "Signing with your certificate",
      publishing: "Uploading to App Store Connect",
    } as Record<string, string>,
    ahead: (n: number) => (n === 1 ? "1 build ahead" : `${n} builds ahead`),
    onCodemagic: "See it on Codemagic",
    uploaded: "Uploaded to App Store Connect.",
    testflight: {
      processing: "Apple is processing it, usually 5 to 30 minutes. This page updates when it's ready.",
      ready: "Ready in TestFlight.",
      invalid: "Apple refused this build.",
    },
    meta: (version: string, build: number, minutes: number | null) => [`version ${version}`, `build ${build}`, minutes !== null ? `${minutes} min on Codemagic` : null].filter(Boolean).join(" · "),
    tfTitle: "Put it on your iPhone with TestFlight",
    tfSteps: [
      "On your iPhone, install TestFlight from the App Store.",
      "In App Store Connect, open your app, then the TestFlight tab.",
      "Click the add button (+) next to Internal Testing. Name the group, tick Enable automatic distribution, then click Create.",
      "Click Invite Testers, tick yourself and anyone in your team you want, then click Add.",
      "Open the invite email on your iPhone, then Install in TestFlight.",
    ],
    tfNote: "Internal testers are people in your App Store Connect team, up to 100, and need no review by Apple. A build can be tested for 90 days.",
    tfApp: "Get TestFlight",
    tfAppHref: TESTFLIGHT_APP,
    openTestflight: "Open TestFlight in App Store Connect",
    details: "Details",
    ipa: "Download the .ipa",
    ipaGetting: "Getting the link…",
    ipaNote: "The signed app file, kept on Codemagic for 30 days. The link works for 10 minutes.",
    log: "Show the log",
    logHide: "Hide the log",
    logGetting: "Getting the log…",
    checks: "Checks",
    checksLead: "TypePlay checks the Xcode project before any of your minutes are used.",
    failed: "That build didn't work.",
    cancelled: "Stopped. Nothing was sent to Apple.",
    chat: "Open the chat",
    gameBuilding: "The game is being built right now. The iPhone build can start when it's done.",
    /** What to do after a failure, by its code. */
    todo: {
      toolchain: "Something broke on our side and we've been told. Try again later.",
      game: "Your game's code stopped the export. Ask for a fix in the chat, then build again.",
      check: "The Xcode project wasn't what we asked for, so nothing was sent. Build again from a version you trust.",
      upload: "Try again.",
      credentials: "Check your saved keys again, in step 2 and step 3.",
      agreement: "The Account Holder accepts Apple's updated agreement in App Store Connect, under Business. Then build again.",
      app_record: "Make the app in App Store Connect, in step 4.",
      cert_limit: "Your team is at Apple's certificate limit: give TypePlay one you have, in step 3.",
      minutes: "Your Codemagic account has no free minutes left this month. Turn on billing in Codemagic, or wait for the 1st.",
      codemagic: "The cloud Mac's build failed. Its last lines are in Details. Build again; if it fails the same way, tell us.",
      signing: "Making or using the certificate failed. Check step 3, then build again.",
      publish: "Apple refused the upload. The reason is above; fix it, then build again.",
      timeout: "It took too long. Build again.",
      interrupted: "Our server restarted during the build. Build again.",
    } satisfies Record<IosFailCode, string>,
    /** The step that fixes each failure, when one does. */
    fixStep: { credentials: "key", app_record: "app", cert_limit: "codemagic", signing: "codemagic" } as Partial<Record<IosFailCode, AppStoreStepId>>,
    billing: "Open Codemagic billing",
    billingHref: "https://codemagic.io/billing",
  },

  listing: {
    icon: {
      title: "Icon",
      size: "1024 × 1024 PNG with no transparency, as Apple asks. Your build uses this same picture.",
      none: "No icon yet: the game needs a start screen or an icon of its own.",
    },
    shots: {
      title: "iPhone screenshots",
      size: (portrait: boolean) => `${portrait ? "1206 × 2622" : "2622 × 1206"}, the size App Store Connect asks for. It makes the smaller ones from these.`,
      pick: `Tap a screenshot to use it or leave it out. The App Store shows them in the order you pick, ${SHOTS_MIN} to ${SHOTS_MAX}.`,
      picked: (n: number) => `${n} of ${SHOTS_MAX} picked`,
      tooFew: `Pick at least ${SHOTS_MIN}.`,
      tooMany: `The App Store takes ${SHOTS_MAX} at most.`,
      reset: "Use the suggested pick",
      tile: (n: number, order: number | null, start = false) => `Screenshot ${n}${start ? ", the start screen" : ""}: ${order === null ? "left out" : `picked, number ${order}`}`,
      startOut: "The start screen is left out of the suggested pick, as its title says little about how the game plays. You can still pick it.",
    },
    make: "Make the screenshots",
    again: "Make them again",
    makeWhat: "TypePlay plays your game in a hidden browser and takes the screenshots. About a minute, no credits.",
    making: "Making the screenshots…",
    makingLine: "Your game is playing itself in a hidden browser. You can leave this page: it keeps going.",
    failed: "The screenshots didn't work.",
    old: (old: number, now: number) => `These are from version ${old}. The game is now version ${now}: make them again so they match.`,
    left: (n: number) => (n <= 0 ? "That's today's screenshot sets for this game. More tomorrow." : n === 1 ? "1 more set today." : `${n} more sets today.`),
    none: "No screenshots yet.",
    loading: "Loading…",
    download: "Download",
    downloadWhat: (what: string) => `Download the ${what}`,
    all: "Download all",
    allWhat: "The icon, the screenshots you picked and every text below, with the App Store Connect steps, in one .zip. Never a key.",
    gettingAll: "Getting the .zip…",
    textsTitle: "Texts",
    draftLine: "Drafted from your game's name, description, genre and controls. Change anything: a field you leave alone follows your game as it changes.",
    toDraft: "Back to the draft",
    name: { label: "Name on the App Store", hint: "Unique on the App Store, 2 to 30 letters. No prices, no other apps' names.", full: `That's the ${APP_NAME_MAX}-letter limit.` },
    subtitle: { label: "Subtitle", hint: "One line under the name: what the game is.", full: `That's the ${SUBTITLE_MAX}-letter limit.` },
    promo: { label: "Promotional text", hint: "Above the description. You can change it any time without a new build.", full: `That's the ${PROMO_MAX}-letter limit.` },
    description: { label: "Description", hint: "What the game is and how it plays.", full: "That's the 4,000-letter limit." },
    keywords: {
      label: "Keywords",
      hint: "Words players might search for, with commas between them and no spaces. Your name and category already count.",
      full: `That's the ${KEYWORDS_BYTES}-byte limit.`,
      /** The count under it is in bytes: an accented letter takes two. */
      left: (n: number) => `${n} ${n === 1 ? "byte" : "bytes"} left`,
    },
    category: { label: "Category", hint: "Games, then the one players would look in." },
    category2: { label: "Second category", hint: "Optional: another place players might look.", none: "None" },
    email: { label: "Contact email", hint: "For App Review and the privacy policy.", bad: "That isn't a whole email address yet, so it isn't saved." },
    developer: { label: "Your name", hint: "Yours, or your studio's: it goes on the privacy policy and the copyright line." },
    support: {
      label: "Support URL",
      hint: "A web page where players can reach you. Apple asks every app for one.",
      usePrivacy: "Use the privacy page's address",
      usePrivacyNote: "TypePlay's privacy page for this game shows your contact email, so it can be your support page too.",
    },
    reviewNotes: { label: "Notes for App Review", hint: "What the game is and how to play it. Drafted for you: no sign-in, no purchases, no data collected.", full: "That's the 4,000-letter limit." },
    badUrl: "Type the whole address of a web page, starting with https://. Until then it isn't saved.",
    privacy: {
      title: "Privacy policy",
      why: "Apple asks every app for a privacy policy: a public web page about this app, even when it collects nothing.",
      filled: "Here is one, filled in. It is true for a game made here: no accounts, no ads, and nothing leaves the phone. If you add online features, write a new one.",
      copy: "Copy the policy",
      copyWhat: "the privacy policy",
      url: { label: "Its web address", own: "Or your own page's web address", hint: "The public page, starting with https://." },
      hosted: {
        label: "Use TypePlay's page for it",
        text: "A page on typeplay.app with this policy, for this game only. It needs your name and contact email above.",
        needs: "Type your name and contact email above first.",
        live: "Live at this address:",
        soon: "It goes live as soon as your name and email are saved.",
        open: "Open it",
        copyWhat: "the privacy page's address",
      },
    },
    copyright: (line: string) => `Copyright line: ${line}`,
  },

  console: {
    moves: "Apple renames and moves App Store Connect's sections now and then. If a name below is a little different, look for the closest one.",
    progress: (done: number, all: number) => `${done} of ${all} ticked`,
    tick: "Done",
    checkTitle: "Before you send it to Apple",
    checkLead: "What App Review would likely refuse, checked here first.",
    allGood: "Everything checked here is fine.",
    summary: (fail: number, warn: number, todo: number) =>
      [fail ? `${fail} to fix` : null, warn ? `${warn} worth a look` : null, todo ? `${todo} not checked yet` : null].filter(Boolean).join(", ") + ".",
    groups: { app: "The app", build: "The build", listing: "The listing", declarations: "The declarations" },
    partsTitle: "The parts, in order",
    files: "Download the files to upload",
    noPictures: "Make the screenshots in step 6 first.",
    noBuild: "Build it in step 5 first.",
    noEmail: "No email yet: type it in step 6.",
    noUrl: "No address yet: step 6 has the policy and how to put it online.",
    noValue: "Not set yet: step 6.",
    values: {
      subtitle: "subtitle",
      category: "category",
      category2: "second category",
      rights: "content rights answer",
      privacyUrl: "privacy policy's address",
      name: "App Store name",
      promo: "promotional text",
      description: "description",
      keywords: "keywords",
      support: "support URL",
      copyright: "copyright line",
      email: "contact email",
      notes: "notes for App Review",
      build: "build",
    },
    rightsYes: "Yes, it contains, shows or accesses third-party content, and I have the necessary rights.",
    rightsYesWhy: "Your game uses free CC0 files from TypePlay's libraries; CC0 gives everyone the rights.",
    rightsNo: "No, it doesn't contain, show or access third-party content.",
    rightsNoWhy: "Everything in your game is drawn in code.",
    rating: {
      lead: "Apple asks every app a questionnaire. These answers are suggested from your game. Check each against your game: you answer for it.",
      likely: (r: string) => `Likely rating: ${r}`,
      confirm: "These fit my game",
      confirmNote: "If you add online play, chat, ads or purchases later, answer the questionnaire again.",
    },
    dataConfirm: "Data Not Collected fits my game",
    dataConfirmNote: "True for a game made here: no accounts, no ads, nothing sent anywhere. Answer again if you add online features.",
    buildLine: (version: string, build: number) => `Version ${version}, build ${build}`,
    steps: {
      agreements: {
        title: "Agreements",
        where: "Business",
        text: "A free game needs only the Apple Developer Program License Agreement, accepted when you enrolled. If a banner asks the Account Holder to accept an updated one, do it first: nothing goes to Apple until then. Paid apps and in-app purchases also need the Paid Apps Agreement; this game has neither.",
      },
      "app-info": {
        title: "App information",
        where: "Apps > your app > General > App Information",
        text: "Paste the subtitle. Under Category, pick Games, then your category, and a second one if you like. Under Content Rights, answer as below.",
      },
      "age-rating": {
        title: "Age rating",
        where: "App Information > Age Ratings > Set Up Age Ratings",
        text: "Pick no in-app controls or capabilities, answer the questions with the answers below, choose Not Applicable under Age Categories and Override, then Save.",
      },
      privacy: {
        title: "App privacy",
        where: "Apps > your app > App Privacy",
        text: "Next to Privacy Policy, click Edit and paste the address. Then click Get Started, pick \"No, we do not collect data from this app\", click Save, and Publish at the top right.",
      },
      pricing: {
        title: "Price and availability",
        where: "Apps > your app > Pricing and Availability",
        text: "Set the price to Free (0.00 US dollars) and keep every country and region.",
      },
      trader: {
        title: "EU trader status",
        where: "Business > Agreements > Compliance > Digital Services Act",
        text: "Apple asks every account, even one not selling in the EU. Click Complete Compliance Requirements, then pick trader or not a trader. A trader's address, phone and email show on the App Store in the EU. Neither Apple nor TypePlay can decide this for you.",
      },
      testflight: {
        title: "TestFlight",
        where: "Apps > your app > TestFlight > Internal Testing",
        text: "Make an internal group with yourself in it, as in step 5, and play the build on your iPhone before you send it to Apple.",
      },
      version: {
        title: "The version page",
        where: "Apps > your app > iOS App > 1.0 Prepare for Submission",
        text: "Upload the screenshots (drag them in or choose them) into iPhone under Previews and Screenshots. Paste the promotional text, description, keywords, support URL and copyright. Under Build, click Add Build and pick yours. Export compliance is already answered by the build.",
      },
      review: {
        title: "App Review information",
        where: "The version page > App Review Information",
        text: "Untick Sign-in required: your game has no sign-in. Type your name, phone and email as the contact, and paste the notes.",
      },
      submit: {
        title: "Send it to Apple",
        where: "The version page > Add for Review",
        text: "Click Add for Review, then Submit to App Review. Apple reviews most apps within a day or two and emails you. If they ask for a change, make it here and build again.",
      },
    } satisfies Record<AppStoreConsoleStepId, { title: string; where: string; text: string }>,
  },
} as const;
