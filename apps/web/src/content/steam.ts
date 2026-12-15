// The Windows build and Steam guide's words (2026-12-15): /games/<id>/steam. Every Steam, itch.io and Windows rule the
// guide states is in STEAM_RULES below with whose page it comes from, the page and the day it was read; the page's words
// quote only these.
// A rule Valve changes is changed here. A rule we could not find on Valve's own pages is not stated (the store texts'
// length limits; the "30 days before the first release" some guides repeat: Valve's onboarding page says 21).
// TypePlay never uploads to Steam: the owner uses their own Steamworks account, pays Valve's fee and accepts Valve's
// terms themselves.
import type { SteamCapsuleRole, SteamStepId } from "@typeplay/shared";
import { android } from "./android";

/** Valve's order (validation r1 item 5): the store page (pictures, texts) goes for review, then public as Coming Soon at
 * least two weeks before release; the build needs its review only before release (apps/server/src/steam/logic.ts STEP_IDS). */
export const STEP_ORDER: SteamStepId[] = ["build", "account", "pictures", "texts", "upload", "release"];
const stepN = (id: SteamStepId) => STEP_ORDER.indexOf(id) + 1;
/** The day the rules below were first read; a rule read again since carries its own day. */
export const RULES_READ = "2026-12-15";
/** Valve's fee for each new app (Steam Direct), in US dollars: the fee rule and the pricing page's Steam answer. */
export const APP_FEE_USD = 100;

const FEE = "https://partner.steamgames.com/doc/gettingstarted/appfee";
const ONBOARDING = "https://partner.steamgames.com/doc/gettingstarted/onboarding";
const COMING_SOON = "https://partner.steamgames.com/doc/store/coming_soon";
const REVIEW = "https://partner.steamgames.com/doc/store/review_process";
const SURVEY = "https://partner.steamgames.com/doc/gettingstarted/contentsurvey";
const ASSETS = "https://partner.steamgames.com/doc/store/assets/standard";
const LIBRARY = "https://partner.steamgames.com/doc/store/assets/libraryassets";
const ART_RULES = "https://partner.steamgames.com/doc/store/assets/rules";
const UPLOAD = "https://partner.steamgames.com/doc/sdk/uploading";
const ITCH_RULE = "https://itch.io/docs/creators/quality-guidelines#accurately-tag-your-use-of-generative-ai";
const ITCH_FIELD = "https://itch.io/t/4309690/generative-ai-disclosure-tagging";
const SMARTSCREEN = "https://learn.microsoft.com/en-us/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/";
const SMART_APP_CONTROL = "https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003";

/** Each rule the guide states, whose page says it, the page and the day it was read (one data file: brief step 1). */
export const STEAM_RULES = [
  { id: "fee", by: "Valve", url: FEE, read: RULES_READ, rule: `Steam Direct: a ${APP_FEE_USD} USD (or equivalent) fee for each new app, paid to Valve, not refundable; Valve pays it back once the app has $1,000 Adjusted Gross Revenue. VAT or GST may be added.` },
  { id: "paperwork", by: "Valve", url: ONBOARDING, read: "2026-12-16", rule: "Valve's order: sign the digital paperwork, pay the app fee, then add your bank and tax details and verify your identity. The tax check can take up to 30 days. The bank account's holder must have the name you give when onboarding." },
  { id: "fee-wait", by: "Valve", url: ONBOARDING, read: "2026-12-16", rule: "For your first few titles on Steam: a 21-day wait between paying the app fee and releasing that game." },
  { id: "coming-soon", by: "Valve", url: COMING_SOON, read: RULES_READ, rule: "A new product needs a public Coming Soon page for at least two weeks before it is released. The page goes public only after Valve's review: Mark As Ready For Review, then, once approved, Post as Coming Soon." },
  { id: "review-time", by: "Valve", url: ONBOARDING, read: RULES_READ, rule: "Valve reviews the store page and the build; a review takes 1-5 days." },
  { id: "review-early", by: "Valve", url: REVIEW, read: "2026-12-16", rule: "Valve recommends sending the store page for review at least 7 business days before you want it live (a recommendation, not a rule)." },
  { id: "review-build", by: "Valve", url: REVIEW, read: RULES_READ, rule: "The build on the default branch is reviewed: the full game, not a demo, it must not crash at start, and each platform needs a launch option pointing at its executable." },
  { id: "played", by: "Valve", url: REVIEW, read: RULES_READ, rule: "Before sending the build: launch it from your Steam library and play it at least 5 minutes (in the past 7 days, or since the last build)." },
  { id: "branch", by: "Valve", url: UPLOAD, read: RULES_READ, rule: "An uploaded build is not set live on the default branch automatically: that is done in the App Admin panel." },
  { id: "steampipe", by: "Valve", url: UPLOAD, read: RULES_READ, rule: "Builds are uploaded with SteamPipe: the SDK's ContentBuilder (steamcmd and an app build script) or SteamPipeGUI on Windows. The account that uploads needs Edit App Metadata and Publish App Changes To Steam." },
  { id: "shots", by: "Valve", url: ASSETS, read: RULES_READ, rule: "Screenshots: at least 5, 1920×1080 or larger at 16:9, of the game being played only; mark at least 4 as suitable for all ages." },
  { id: "capsules", by: "Valve", url: ASSETS, read: RULES_READ, rule: "Store capsules: header 920×430, small 462×174 (the logo nearly fills it), main 1232×706, vertical 748×896." },
  { id: "library", by: "Valve", url: LIBRARY, read: RULES_READ, rule: "Library: capsule 600×900, hero 3840×1240 (no text; keep the middle 860×380 clear of anything important), logo 1280 wide and/or 720 tall on a transparent PNG (the name only)." },
  { id: "art-rules", by: "Valve", url: ART_RULES, read: RULES_READ, rule: "Capsules show only artwork, the game's name and an official subtitle: no review scores, awards, discounts or calls to buy. The library capsule includes the logo; the hero is artwork only." },
  { id: "survey-ai", by: "Valve", url: SURVEY, read: RULES_READ, rule: "The content survey asks about AI: Pre-Generated (content made with AI tools during development that ships in the game) and Live-Generated (made by AI while the game runs, with the guardrails described). Describe the use in detail." },
  { id: "itch-ai", by: "itch.io", url: ITCH_RULE, read: RULES_READ, rule: "itch.io asks every project with generative AI material to tag it accurately." },
  { id: "itch-field", by: "itch.io", url: ITCH_FIELD, read: RULES_READ, rule: "itch.io's \"Generative AI disclosure\" field: yes adds the AI Generated tag, no adds No AI; the kinds are Graphics, Sound, Text & Dialog and Code." },
  { id: "smartscreen", by: "Microsoft", url: SMARTSCREEN, read: "2026-12-16", rule: "SmartScreen checks a downloaded app's reputation: a file, an app or a certificate with an established reputation shows no warning; a file that isn't well known and downloaded often gets a warning, advising caution." },
  { id: "smart-app-control", by: "Microsoft", url: SMART_APP_CONTROL, read: "2026-12-16", rule: "Smart App Control (Windows 11) asks Microsoft's cloud service about an app and lets one with a valid signature run; it has no way to let one app through. It can be turned off in the Windows Security app." },
] as const;
export type SteamRuleId = (typeof STEAM_RULES)[number]["id"];
export const ruleOf = (id: SteamRuleId) => STEAM_RULES.find((r) => r.id === id)!;

/** The capsules' names on Steamworks, in the order the page shows them. */
export const CAPSULE_NAMES: Record<SteamCapsuleRole, string> = {
  header: "Header capsule",
  small: "Small capsule",
  main: "Main capsule",
  vertical: "Vertical capsule",
  library_capsule: "Library capsule",
  library_hero: "Library hero",
  library_logo: "Library logo",
};

/** "a", "a and b", "a, b and c". */
const and = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(0)} MB`;
/** A day ("2026-12-15", or a full timestamp: its date part) in words. */
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export const steam = {
  title: "Windows and Steam.",
  lead: "Your game as a Windows app, and the steps to a Steam store page: the build, the pictures and the words made for you. You publish it from your own Steamworks account. Nothing here costs credits.",
  back: "Back to the game",
  documentTitle: (game: string) => `Windows and Steam: ${game} | TypePlay`,
  stepsLabel: "Steps to Steam",
  stepOf: (n: number) => `Step ${n} of ${STEP_ORDER.length}`,
  status: { todo: "To do", done: "Done", attention: "Needs a look" },
  stepWord: (n: number) => `Step ${n}`,
  nav: { back: "Back", nextTo: (name: string) => `Next: ${name}`, last: "Back to the game" },
  count: (done: number) => `${done} of ${STEP_ORDER.length} done`,
  said: { done: (title: string) => `${title}: done.`, attention: (title: string) => `${title}: needs a look.` },
  saving: "Saving…",
  saved: "Saved",
  notSaved: "Not saved. Check your connection; we try again with your next change.",
  signIn: "Sign in to make a Windows app of your game.",
  cantOpen: "Can't open this page.",
  yourGames: "Your games",
  opening: "Opening…",
  off: "Windows builds aren't available yet.",
  noGame: { text: "Build your game first. The Windows app is made from a version of your game.", action: "Back to the game" },
  /** A rule's link: whose page it is ("Valve's page", "itch.io's page", "Microsoft's page"). */
  source: (by: string) => `${by}'s page`,
  /** Under a step's rules: whose pages, and the days they were read. */
  checked: (by: string[], days: string[]) => `As ${and(by.map((b) => `${b}'s`))} pages said on ${and(days.map(day))}.`,

  plan: {
    title: "Windows and Steam come with a plan.",
    text: "Every paid plan builds the Windows app and opens this guide, for no credits. Here is what it makes for you:",
    makes: [
      "Your game as one Windows .exe, ready to share or to upload to Steam.",
      "Screenshots and all seven Steam capsules at Steam's sizes, taken from your game.",
      "The store page's texts, drafted from your game.",
      "The answers to Steam's and itch.io's AI questions, true for your game.",
      "The SteamPipe upload script with your App ID filled in.",
    ],
    action: android.plan.action,
    href: android.plan.href,
  },

  steps: {
    build: { title: "The Windows app", next: "The app", lead: "One .exe with your game inside, in a zip. It runs on 64-bit Windows without installing anything." },
    account: { title: "Your Steamworks account", next: "Your account", lead: "Steam pages are published from your own Steamworks account. Start it early: Valve's checks and waits take weeks." },
    upload: { title: "Upload the build", next: "Upload", lead: "Your app goes to Steam with Valve's SteamPipe tool. TypePlay writes the script for it." },
    pictures: { title: "Store pictures", next: "Pictures", lead: "Screenshots and Steam's capsules, taken from your game at the sizes Steam asks for." },
    texts: { title: "Texts and AI answers", next: "Texts", lead: "The store page's descriptions and the answers to the AI questions in Steam's content survey and on itch.io. Then the store page goes to Valve for review, and public as Coming Soon." },
    release: { title: "Build review and release", next: "Release", lead: "Valve reviews the build before release, and a new game waits: the earliest day you can release shows here." },
  } satisfies Record<SteamStepId, { title: string; next: string; lead: string }>,

  build: {
    make: "Make the Windows app",
    again: "Make it again",
    making: "Making the Windows app… about a minute.",
    madeOf: (n: number) => `Made from version ${n} of your game`,
    older: (built: number, now: number) => `This build is of version ${built}; your game is at version ${now} now. Make it again to ship the latest.`,
    expired: "This build was deleted after 30 days. Make it again.",
    download: (bytes: number) => `Download the zip (${mb(bytes)})`,
    keeps: (iso: string) => `Kept until ${day(iso)}, or until you make a new one.`,
    left: (n: number) => (n === 1 ? "1 more build today." : `${n} more builds today.`),
    none: "No builds left today. Try again tomorrow.",
    failed: "The last build didn't work.",
    chat: "Open the chat",
    details: "Details",
    icon: { own: "The icon is your own picture.", game: "The icon is your game's icon.", poster: "The icon is from your game's start screen.", none: "The icon is Godot's own: give your game an icon to use yours." },
    smartTitle: "When Windows warns you",
    smart: [
      "The first time you open it, Windows may say \"Windows protected your PC\". That is SmartScreen: it warns about an app until the app, or the certificate it is signed with, is well known, as a new game isn't yet.",
      "Click \"More info\", then \"Run anyway\". Tell the people you send it to the same.",
      "On Windows 11 with Smart App Control on, an app without a signature can be blocked with no way to run it: Smart App Control can't let one app through, only be turned off in the Windows Security app. A code-signing certificate avoids it.",
    ],
    rules: ["smartscreen", "smart-app-control"] as SteamRuleId[],
    keys: "F11 or Alt+Enter switches full screen. Close it with the window's X or Alt+F4.",
    sha: "SHA-256",
  },

  account: {
    ready: "My Steamworks account is set up and the app fee is paid",
    feeDay: { label: "The day you paid the app fee", hint: "For the 21-day wait before release." },
    open: "Open Steamworks",
    href: "https://partner.steamgames.com/",
    rules: ["paperwork", "fee", "fee-wait"] as SteamRuleId[],
    after: "Then make the app in Steamworks: its App ID and a Windows depot.",
  },

  upload: {
    ids: "Your App ID and the Windows depot's ID, from Steamworks",
    appId: { label: "App ID", hint: "Digits only, from your app's page in Steamworks." },
    depotId: { label: "Depot ID", hint: "Digits only: the depot for Windows in SteamPipe › Depots.", same: "The depot has its own ID, not the App ID: see SteamPipe › Depots." },
    idsMissing: "Add your App ID and Depot ID above to finish this step.",
    how: [
      "Download the Steamworks SDK from Steamworks and open its tools/ContentBuilder folder.",
      "Unzip your Windows app into ContentBuilder/content.",
      "Download the script below into ContentBuilder/scripts (the download keeps its .vdf name; text pasted into Notepad is often saved as .txt).",
      "Open ContentBuilder/builder in File Explorer, type cmd in its address bar and press Enter, then run the command below there with your build account's name and password.",
      "In Steamworks, App Admin › SteamPipe › Builds: set the new build live on the default branch.",
      "Add a launch option for Windows that points at the .exe.",
      "Launch it from your Steam library and play it for at least 5 minutes.",
    ],
    gui: "On Windows you can use SteamPipeGUI from the same SDK instead of the command.",
    script: "The build script",
    command: "The command",
    copyScript: "Copy script",
    downloadScript: "Download script",
    copyCommand: "Copy command",
    uploaded: "Uploaded, set live on the default branch, and played from my library",
    rules: ["steampipe", "branch", "played", "review-build"] as SteamRuleId[],
  },

  pictures: {
    make: "Take the pictures",
    again: "Take them again",
    making: "Taking pictures of your game… about a minute.",
    madeOf: (n: number) => `Taken from version ${n}`,
    older: (n: number, now: number) => `These are of version ${n}; your game is at version ${now} now.`,
    shots: (n: number) => `${n} screenshots`,
    capsules: "Capsules",
    look: "Look at each capsule before you upload it: Steam allows only the art and the game's name on them, so one showing other words should be taken again.",
    all: "Download all (pictures and texts)",
    gettingAll: "Getting the zip…",
    one: "Download",
    oneOf: (what: string) => `Download ${what}`,
    shot: (n: number) => `Screenshot ${n}`,
    up: "The pictures are on my store page",
    failed: "The last pictures didn't work.",
    left: (n: number) => (n === 1 ? "1 more set today." : `${n} more sets today.`),
    loading: "Loading…",
    none: "Couldn't load this picture.",
    rules: ["shots", "capsules", "library", "art-rules"] as SteamRuleId[],
  },

  texts: {
    short: { label: "Short description", hint: "Under the header capsule on the store page." },
    about: { label: "About this game", hint: "The long description." },
    steamAi: { label: "Steam content survey: AI", hint: "For the AI section of the content survey in Steamworks." },
    itchAi: { label: "itch.io: Generative AI disclosure", hint: "For the field on your itch.io project's edit page." },
    copy: "Copy",
    reset: "Use the draft again",
    drafted: "Drafted from your game's records by code, no AI. Edit them: you send these answers as the developer, and you are responsible for them.",
    facts: {
      title: "What TypePlay knows about this game",
      models: (m: string[]) => (m.length ? `Code written by ${m.join(", ")}.` : "Code written by Anthropic's Claude models."),
      art: "Pictures and animations drawn by that code.",
      sound: "Sound effects made by that code.",
      library: (n: number) => (n === 1 ? "1 free 3D library (CC0, made by people)." : `${n} free 3D libraries (CC0, made by people).`),
      files: (n: number) => (n === 1 ? "1 other file with no recorded source." : `${n} other files with no recorded source.`),
      pictures: (n: number) => (n === 1 ? "1 picture you attached in the chat." : `${n} pictures you attached in the chat.`),
    },
    done: "The texts and the AI answers are filled in on Steam",
    rules: ["survey-ai", "itch-ai", "itch-field"] as SteamRuleId[],
    /** The step's end: the store page's review and Coming Soon (Valve: before the two-week wait can start). */
    review: {
      title: "The store page's review",
      text: "With the pictures and texts on the store page, send it for review in Steamworks. Once Valve approves it, make it public as Coming Soon: the two weeks before release count from that day.",
      rules: ["review-early", "review-time", "coming-soon"] as SteamRuleId[],
    },
    pageSent: "The store page is sent for review",
    comingSoon: { label: "The day your Coming Soon page went public", hint: "For the two-week wait." },
  },

  release: {
    buildSent: "The build is sent for review",
    earliest: (iso: string) => `The earliest you can release: ${day(iso)}.`,
    afterFee: (iso: string) => `21 days after the fee: ${day(iso)}.`,
    afterComingSoon: (iso: string) => `Two weeks of Coming Soon: ${day(iso)}.`,
    noDates: `Give the day you paid the fee (step ${stepN("account")}) and the day your Coming Soon page went public (step ${stepN("texts")}), and the earliest release day shows here.`,
    rules: ["review-time", "fee-wait", "coming-soon"] as SteamRuleId[],
  },

  /** On the game screen and in its menu. */
  entry: "Windows and Steam",
  pill: "Steam",
};
