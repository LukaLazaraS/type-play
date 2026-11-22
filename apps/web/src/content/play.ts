// The Google Play publish wizard's words (2026-11-22; PLAN.md "Better than the competitors" #5): /games/<id>/android/play,
// its entry card on the Android page and the hosted privacy page. Every rule and number here comes from Google's own
// pages as read on 2026-11-22 (_HQ job typeplay-play-wizard-20261122 research-r1.md, R1-R39); a rule Google changes is
// changed here. Plain player language: short sentences, Google's own names for its screens, no developer words.
import type { PlayCategory, PlayConsoleStepId, PlayStepId } from "@typeplay/shared";
import { android, APP_NAME_MAX } from "./android";

export const TITLE_MAX = APP_NAME_MAX;
export const SHORT_MAX = 80;
export const FULL_MAX = 4000;
export const EMAIL_MAX = 254;
export const DEVELOPER_MAX = 80;
export const PRIVACY_URL_MAX = 500;
export const SHOTS_MIN = 2;
export const SHOTS_MAX = 8;
/** Closed test (personal accounts made after 13 Nov 2023): testers opted in, days in a row (R6). */
export const TESTERS_MIN = 12;
export const TEST_DAYS = 14;

export const STEP_ORDER: PlayStepId[] = ["account", "key", "aab", "pictures", "text", "check", "console"];
export const CONSOLE_ORDER: PlayConsoleStepId[] = ["create", "privacy", "access", "ads", "rating", "audience", "data-safety", "declarations", "category", "listing", "testing", "upload", "testers", "production"];
/** Google Play's game categories (R19), as Play Console lists them. */
export const CATEGORIES: PlayCategory[] = ["Action", "Adventure", "Arcade", "Board", "Card", "Casino", "Casual", "Educational", "Music", "Puzzle", "Racing", "Role Playing", "Simulation", "Sports", "Strategy", "Trivia", "Word"];

const SIGNUP = "https://play.google.com/console/signup";
const TRADER = "https://support.google.com/googleplay/android-developer/answer/17594752";
const SITES = "https://sites.google.com/new";

export const play = {
  /** The page's headline and its line (the h1 of /games/<id>/android/play). */
  title: "Google Play.",
  lead: "Seven steps from your game to a store listing. TypePlay makes the files, the pictures and the words; you put them into your own Play Console. Nothing here costs credits.",
  back: "Back to Android",
  documentTitle: (game: string) => `Google Play: ${game} | TypePlay`,
  stepsLabel: "Steps to Google Play",
  stepOf: (n: number) => `Step ${n} of ${STEP_ORDER.length}`,
  status: { todo: "To do", done: "Done", attention: "Needs a look" },
  stepWord: (n: number) => `Step ${n}`,
  nav: { back: "Back", next: "Next", nextTo: (title: string) => `Next: ${title}`, last: "Back to Android" },
  /** One line for a screen reader when a step's state changes while the page is open. */
  said: { done: (title: string) => `${title}: done.`, attention: (title: string) => `${title}: needs a look.` },
  saving: "Saving…",
  saved: "Saved",
  notSaved: "Not saved. Check your connection; we try again with your next change.",
  done: { mark: "Mark as done", marked: "Marked as done", undo: "Not done yet" },

  /** The seven steps, in the order of PlayStepId. `title` heads the step; `short` is for "Fix it in…" and Next. */
  steps: {
    account: { title: "Your Play account", short: "your account", lead: "Google Play needs a developer account of your own. It takes a few days, so start it first." },
    key: { title: "Name, package and key", short: "the name and key", lead: "What your app is called, its id on Google Play, and the key that proves an upload is yours." },
    aab: { title: "The app file", short: "the app file", lead: "Google Play takes an AAB, an app bundle. TypePlay builds it from the version of your game playing now." },
    pictures: { title: "Store pictures", short: "the pictures", lead: "An icon, a wide feature graphic and 2 to 8 screenshots, made from your game itself." },
    text: { title: "Store texts", short: "the texts", lead: "Your listing's name and descriptions, drafted from your game, and the privacy policy every app needs." },
    check: { title: "Check before you upload", short: "the check", lead: "What Google Play would refuse, checked here first: the file, the listing and the content rating." },
    console: { title: "In Play Console", short: "Play Console", lead: "Everything above goes into your own Play Console, in this order. Tick each part as you finish it." },
  } satisfies Record<PlayStepId, { title: string; short: string; lead: string }>,

  /** The entry card on the Android page (it replaced the static checklist on 2026-11-22). */
  entry: {
    title: "Publish on Google Play",
    lead: "A step-by-step guide from this app to your store listing: the files, the pictures and the words made for you, checked against Play's rules.",
    count: (done: number) => `${done} of ${STEP_ORDER.length} done`,
    next: (title: string) => `Next: ${title}`,
    allDone: "Everything is ready. Come back for each update.",
    attention: (n: number) => (n === 1 ? "1 step needs a look." : `${n} steps need a look.`),
    open: "Open the guide",
    /** On the Android setup screen, before anything is saved. */
    before: "Your Play account needs no setup here: start it now, as Google takes a few days to check it.",
    start: "Start",
  },

  /** Free: the plan panel and what the wizard makes (the funnel to paid plans). */
  plan: {
    title: "Google Play comes with a plan.",
    text: "Every paid plan builds the file Google Play takes and opens this guide, for no credits. Here is what it makes for you:",
    makes: [
      "The signed app file for Google Play, and your own upload key.",
      "The icon, the feature graphic and screenshots, taken from your game.",
      "The title and descriptions, drafted from your game.",
      "A privacy policy that is true for your game.",
      "A check against Play's rules before you upload.",
      "The Play Console steps in order, with a 14-day countdown for your testers.",
    ],
    action: android.plan.action,
    href: android.plan.href,
  },
  off: android.off,
  noGame: android.noGame,
  /** Before Android setup, a step that needs it says so (the key step holds the setup form). */
  needsSetup: { text: "Set up Android first: it names the app and makes its key.", action: "Go to step 2" },
  signIn: "Sign in to put your game on Google Play.",
  cantOpen: "Can't open this page.",
  yourGames: "Your games",
  opening: "Opening…",
  starting: "Starting…",

  account: {
    kind: {
      legend: "Which kind of account?",
      options: [
        { id: "personal", label: "Personal" },
        { id: "organization", label: "Organization" },
      ] as { id: "personal" | "organization"; label: string }[],
      personal: "For you as a person: students, hobbyists and anyone making games on their own. It can earn money too.",
      organization: "For a company or a business. It needs a D-U-N-S number, free from Dun & Bradstreet, which can take up to 28 days.",
      none: "Personal is for you as a person, students and hobbyists included; Organization is for a company. Both can earn money.",
    },
    made: {
      legend: "When was it made?",
      options: [
        { id: "before", label: "Before 13 Nov 2023" },
        { id: "after", label: "After, or new" },
        { id: "unsure", label: "Not sure" },
      ] as { id: "before" | "after" | "unsure"; label: string }[],
      before: "Older personal accounts skip the testers rule below. You can still test with friends first.",
    },
    signUp: {
      title: "Signing up",
      items: [
        "$25, once. Google takes no prepaid cards and doesn't refund the fee if your details are wrong.",
        "You must be 18 or older.",
        "Google may ask for an ID and a card in your legal name. Type the name exactly as on your ID.",
        "Google checks your email and phone with a code. That can take up to 5 days.",
      ],
      personal: "A personal account also proves it has an Android phone: install the Play Console app on it and sign in once.",
      organization: "An organization account also needs its D-U-N-S number, phone and website.",
      shown: "On a personal account, players see your legal name, your country and your developer email.",
      link: "Open Play Console sign-up",
      href: SIGNUP,
    },
    trader: {
      title: "Trader or not?",
      text: "At sign-up Google asks if you are a trader: someone who publishes as a business under EU and UK law. Google looks at four things: earning money from apps, many sales, publishing as a business, and a business id such as a D-U-N-S number. A trader's name, address and phone show on the listing; a non-trader's only email and country.",
      noAdvice: "Neither Google nor TypePlay can decide this for you. Read Google's page before you answer.",
      link: "Google's page on trader status",
      href: TRADER,
    },
    rule: {
      title: "12 testers for 14 days",
      text: `Before a new personal account can put a game on Google Play for everyone, it runs a closed test: at least ${TESTERS_MIN} people opted in for ${TEST_DAYS} days in a row. Someone who leaves early doesn't count, and internal testing doesn't count.`,
      engaged: "Developers report that Google also checks that testers really played, and asks for more testing when they didn't.",
      todo: [
        "Ask friends, family, classmates and the people who follow you. Each needs a Google account and an Android phone.",
        "Ask 15 to 18 of them, so a few dropping out doesn't stop the clock.",
        "Ask them to play a few times a week, and to stay in the test all 14 days.",
        "Send an update in the first week: change something here, build the app file again and upload it.",
        "Day 15: apply for production. Google answers in about 7 days.",
      ],
      kit: "Step 7 has the link to send, an invite message and the countdown.",
    },
    ready: "I have a Play developer account, and Google has verified it.",
  },

  key: {
    appName: "App name",
    appNameHint: `The name under the icon and in the store, ${APP_NAME_MAX} letters at most. You can change it later.`,
    packageName: "Package name",
    packageWhat: "Your app's id on Google Play. Play Console asks for it first when you create the app.",
    packageLock: "It can't change after your first upload: a new package name is a new app, and a used one can never be used again.",
    change: "Change them on the Android page",
    keyTitle: "Your upload key",
    keyText: "This key signs the app file. Google keeps the real signing key for you; this one proves an upload is yours. TypePlay keeps an encrypted copy, so your builds here keep working. Download it, and keep it with its password.",
    lostTitle: "If you lose it",
    verify: "Android developer verification: Google Play registers apps on Play for you. If you share the APK outside Play, register this package name and key in Play Console under Android developer verification.",
    setupTitle: "Set up Android first",
    setupLead: "Name the app and make its key. It takes a moment, and you can change the name later.",
  },

  aab: {
    current: (n: number) => `From version ${n}, the version playing now.`,
    build: "Build the app file",
    rebuild: "Build it again",
    time: android.build.aab.time,
    older: (old: number, now: number) => `Your last app file is from version ${old}. The game is now version ${now}: build this version.`,
    buildThis: "Build this version",
    leave: android.build.leave,
    stop: android.build.stop,
    stopping: android.build.stopping,
    live: { queued: android.build.queued, running: android.build.running, signing: android.build.signing } as Record<string, string>,
    ahead: android.build.ahead,
    ready: "Ready to upload",
    download: "Download the app file",
    downloading: "Getting the file…",
    failed: "That build didn't work.",
    again: "Try again",
    chat: "Open the chat",
    expired: android.builds.expired,
    gameBuilding: "The game is being built right now. The app file can start when it's done.",
    noneToday: android.build.noneToday,
    checks: android.checks.lead,
    update: "For an update later: build again here. The build number goes up by itself, as Google Play needs.",
  },

  pictures: {
    icon: {
      title: "Icon",
      size: "512 × 512 PNG, the same picture as your app's icon.",
      none: "No icon yet: the game needs a start screen, or upload a square icon of your own.",
      /** The icon is cut from the start screen (no PNG uploaded): at Play's small sizes its words and buttons read as a screenshot. */
      cut: "Cut from your start screen, so words on it may be cut off. Play shows the icon very small: upload a square icon of your own.",
      own: "Your own icon.",
      upload: "Upload a square icon",
      replace: "Upload another",
      rules: "A square PNG, 512 × 512 or bigger, under 1 MB. It becomes your app's icon too, from its next build.",
      saving: "Saving the icon…",
    },
    feature: { title: "Feature graphic", size: "1024 × 500, shown at the top of your listing." },
    shots: {
      title: "Screenshots",
      size: (portrait: boolean) => `${portrait ? "1080 × 1920" : "1920 × 1080"}, from your game itself.`,
      pick: `Tap a screenshot to use it or leave it out. Play shows them in the order you pick, ${SHOTS_MIN} to ${SHOTS_MAX}.`,
      picked: (n: number) => `${n} of ${SHOTS_MAX} picked`,
      tooFew: `Pick at least ${SHOTS_MIN}.`,
      tooMany: `Play takes ${SHOTS_MAX} at most.`,
      reset: "Use the suggested pick",
      /** The set's start screen, left out of the suggested pick while 2 or more play screenshots are left. */
      startOut: "The start screen is left out of the suggested pick, as its title says little about how the game plays. You can still pick it.",
      tile: (n: number, order: number | null, start = false) => `Screenshot ${n}${start ? ", the start screen" : ""}: ${order === null ? "left out" : `picked, number ${order}`}`,
      big: "Games with 3 or more screenshots at this size can show in Play's large spots.",
    },
    makeTitle: "Feature graphic and screenshots",
    make: "Make the store pictures",
    again: "Make them again",
    makeWhat: "TypePlay plays your game in a hidden browser and takes the pictures. About a minute, no credits.",
    making: "Making the pictures…",
    makingLine: "Your game is playing itself in a hidden browser. You can leave this page: it keeps going.",
    failed: "The pictures didn't work.",
    old: (old: number, now: number) => `These are from version ${old}. The game is now version ${now}: make them again so they match.`,
    left: (n: number) => (n <= 0 ? "That's today's picture sets for this game. More tomorrow." : n === 1 ? "1 more set today." : `${n} more sets today.`),
    none: "No store pictures yet.",
    download: "Download",
    downloadWhat: (what: string) => `Download the ${what}`,
    all: "Download all",
    allWhat: "The icon, the feature graphic and the screenshots you picked, with the texts and the privacy policy, in one .zip. Never your key.",
    gettingAll: "Getting the .zip…",
    words: "Play refuses pictures with claims written on them, like Best, #1, New, Sale or Play now. Your game's own score, such as Best 54, is part of the game, not a claim. If a screenshot shows a claim, pick other ones.",
    loading: "Loading…",
  },

  text: {
    draftLine: "Drafted from your game's name, description, genre and controls. Change anything: a field you leave alone follows your game as it changes.",
    toDraft: "Back to the draft",
    edited: "Your words",
    title: { label: "Name on Google Play", hint: "No emoji, no ALL CAPS, and no claims like best, #1, top or new.", full: `That's the ${TITLE_MAX}-letter limit.` },
    short: { label: "Short description", hint: "The line players see first, under your name.", full: `That's the ${SHORT_MAX}-letter limit.` },
    full: { label: "Full description", hint: "What the game is and how it plays. No reviews you can't name, no other games' names.", full: "That's the 4,000-letter limit." },
    category: { label: "Game category", hint: "Pick the one players would look in." },
    email: { label: "Contact email", hint: "Shown on your listing, so players can reach you. Also on the privacy policy.", bad: "That isn't a whole email address yet, so it isn't saved." },
    developer: { label: "Your name", hint: "Yours, or your studio's: it goes on the privacy policy." },
    privacy: {
      title: "Privacy policy",
      why: "Google asks every app for a privacy policy: a public web page about this app, even when it collects nothing.",
      filled: "Here is one, filled in. It is true for a game made here: it asks for no permissions, has no ads or accounts, and nothing leaves the phone. If you add online features, write a new one.",
      copy: "Copy the policy",
      copyWhat: "the privacy policy",
      sitesTitle: "Put it on a page of your own, in about 3 minutes",
      sites: [
        "Open Google Sites and start a blank site.",
        "Type the page's title: \"Privacy policy for\" and your game's name.",
        "Paste the policy into a text box.",
        "Press Publish, pick a web address, and publish.",
        "Copy the page's address and paste it below.",
      ],
      sitesLink: "Open Google Sites",
      sitesHref: SITES,
      url: { label: "Its web address", hint: "The public page, starting with https://. Not a PDF." },
      badUrl: "Type the whole address of a web page, starting with https://. Not a PDF. Until then it isn't saved.",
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
    words: "Words Play refuses",
  },

  check: {
    groups: { file: "The app file", listing: "The listing", declarations: "The declarations" },
    allGood: "Everything Play checks here is fine.",
    summary: (fail: number, warn: number, todo: number) =>
      [fail ? `${fail} to fix` : null, warn ? `${warn} worth a look` : null, todo ? `${todo} not checked yet` : null].filter(Boolean).join(", ") + ".",
    fix: (step: string) => `Fix it in ${step}`,
    look: (step: string) => `Go to ${step}`,
    uploaded: {
      label: "Highest build number on Google Play",
      hint: "Leave it empty before your first upload. Play Console shows it in Test and release > App bundle explorer.",
      bad: "A whole number, like 3.",
    },
    rating: {
      title: "Content rating",
      lead: "Play asks every game a questionnaire (IARC). These answers are suggested from your game. Check each against your game: you answer for it, and a wrong answer can get the app taken down.",
      likely: (r: string) => `Likely rating: ${r}`,
      confirm: "These fit my game",
      confirmNote: "If you add online play, chat, ads or purchases later, answer the questionnaire again.",
    },
    audience: { title: "Target audience", text: "Pick 13 and over, unless the game is truly made for children: then Google's Families rules apply. Cute art can still make Google ask." },
    dataSafety: { title: "Data safety", text: "No data collected or shared. True for a game made here: no internet permission, no ads, no accounts." },
  },

  console: {
    moves: "Google renames and moves Play Console's sections now and then. If a name below is a little different, look for the closest one.",
    open: "Open Play Console",
    href: "https://play.google.com/console",
    tick: "Done",
    tickWhat: (title: string) => `Done: ${title}`,
    progress: (done: number, all: number) => `${done} of ${all} ticked`,
    paste: "Paste",
    copyWhat: (what: string) => `the ${what}`,
    /** The listing part's button: the pictures in one .zip, to upload from. */
    filesZip: "Download the files to upload",
    steps: {
      create: {
        title: "Create the app",
        where: "All apps > Create app",
        text: "Type the package name first: Play asks for it now, and it can never change. Then the name, English as the language, Game, and Free. A free app can't become paid later. Tick the declarations and Play App Signing's terms.",
      },
      privacy: { title: "Privacy policy", where: "App content > Privacy policy", text: "Paste your privacy policy's address." },
      access: { title: "Sign-in details", where: "App content > Sign-in details (called App access before)", text: "Pick \"All functionality is available without special access\": your game needs no sign-in." },
      ads: { title: "Ads", where: "App content > Ads", text: "Pick \"No, my app does not contain ads\"." },
      rating: { title: "Content rating", where: "App content > Content rating > Start questionnaire", text: "Type your email, pick Game, and answer with the answers from step 6. Save, then submit." },
      audience: { title: "Target audience and content", where: "App content > Target audience and content", text: "Pick 13-15, 16-17 and 18 and over. Pick younger ages only if the game is truly made for children." },
      "data-safety": { title: "Data safety", where: "App content > Data safety", text: "Answer No to \"Does your app collect or share any of the required user data types?\", then save and submit." },
      declarations: {
        title: "The other declarations",
        where: "App content",
        text: "Government apps: No. Financial features: none. Health: none. News: No. Advertising ID: No, the game has none. If Play asks for trader status for this app, answer as you did at sign-up.",
      },
      category: { title: "Category and contact details", where: "Grow users > Store presence > Store settings", text: "Pick Game and your category, and paste your contact email." },
      listing: { title: "Main store listing", where: "Grow users > Store presence > Store listings", text: "Paste the name and both descriptions, then upload the icon, the feature graphic and the screenshots." },
      testing: {
        title: "A testing track",
        where: "Test and release > Testing > Closed testing",
        text: "Create a track, pick the countries, and add your testers by email list or a Google Group. Accounts without the testers rule may use Internal testing instead, for up to 100 people.",
      },
      upload: { title: "Upload the app file", where: "Test and release > Testing > your track > Create new release", text: "Upload the AAB, keep the release name Play fills in, add a line about what's new, then Save, Review and Start rollout." },
      testers: { title: "Your testers, 14 days", where: "Your closed testing track > Testers", text: "Send the link and the invite below, then count the days here." },
      production: {
        title: "Go live",
        where: "Dashboard > Apply for production",
        text: "After the 14 days, apply for production with the answers below; Google answers in about 7 days. Then: Production > Create new release, with the same app file.",
        older: "Production > Create new release: upload the same app file, then Review and Start rollout. Google's review usually takes a few days.",
      },
    } satisfies Record<PlayConsoleStepId, { title: string; where: string; text: string; older?: string }>,
    values: {
      packageName: "package name",
      appName: "app name",
      email: "contact email",
      privacyUrl: "privacy policy's address",
      title: "name",
      short: "short description",
      full: "full description",
      category: "category",
      link: "testers' link",
      invite: "invite message",
    },
    noPrivacyUrl: "No address yet: step 5 has the policy and how to put it online.",
    noEmail: "No email yet: type it in step 5.",
    files: {
      aab: "Download the app file (AAB)",
      icon: "the icon",
      feature: "the feature graphic",
      shots: (n: number) => (n === 1 ? "the screenshot" : `the ${n} screenshots`),
      /** "The icon, the feature graphic and the 2 screenshots, in one .zip." */
      inZip: (parts: string[]) => {
        const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
        return `${list.charAt(0).toUpperCase()}${list.slice(1)}, in one .zip.`;
      },
    },
    noAab: "Build it in step 3 first.",
    noPictures: "Make them in step 4 first.",
    kit: {
      title: "The closed test",
      link: "The link testers open on their phone. It works once your first release is live on the closed track.",
      inviteTitle: "An invite to send",
      invite: (name: string, link: string) =>
        `Hi! I made a game called ${name}, and I need testers before it can go on Google Play. Could you help?\n\n1. Send me the email of the Google account on your Android phone.\n2. Once I've added you, open this link on that phone and tap Become a tester: ${link}\n3. Install the game from Google Play, play it a few times a week, and please stay in the test for 14 days.\n\nThank you!`,
      tips: ["Invite 15 to 18 people, not just 12.", "Send a reminder on day 3 and day 8.", "Send an update in the first week."],
      started: { label: "First day of the test", hint: "The day your first testers opted in." },
      testers: { label: "Testers opted in", hint: "Play Console shows the number on your track's Testers tab." },
      day: (n: number) => `Day ${n} of ${TEST_DAYS}`,
      from: (date: string) => `Apply for production from ${date}.`,
      over: "The 14 days are done: apply for production now.",
      future: "That day hasn't come yet.",
      fewer: (n: number) => `You need at least ${TESTERS_MIN} testers opted in: ${n} so far. Invite a few more.`,
      notStarted: "Type the first day once your testers are in, and the countdown starts.",
      badNumber: "A whole number, like 14.",
    },
    apply: {
      title: "Your answers for Apply for production",
      lead: "Play asks three sets of questions. Here are drafts from your game: change them to what really happened, because Google reads them. Answers are lost if you leave Play's form, so paste them in one go.",
      sections: [
        { id: "test", title: "About your closed test", copyWhat: "the answers about your closed test" },
        { id: "game", title: "About your game", copyWhat: "the answers about your game" },
        { id: "ready", title: "About your production readiness", copyWhat: "the answers about readiness" },
      ] as { id: "test" | "game" | "ready"; title: string; copyWhat: string }[],
      test: (testers: string) =>
        `How easy was it to recruit testers? I invited friends, family and people who follow my work directly, and ${testers} opted in through the testing link.\n\nDid testers use all features? Yes. The game is short to learn, and testers played it from the start screen to the end of a run, many of them several times.\n\nHow did testers' use compare with production? It matched: they played on their own phones, at home and on the go, as players will.\n\nFeedback and how I got it: testers sent their thoughts by message and in person. I fixed what they found and sent an update during the test.`,
      game: (name: string, genre: string, short: string) =>
        `Who is it for? Players aged 13 and over who enjoy ${genre} games.\n\nWhat does it offer? ${short}\n\nInstalls in the first year: a small number to start, from people who know ${name} and from Google Play search.`,
      ready: "What changed after the test? I fixed the problems testers reported and made the game easier to learn in the first minute.\n\nHow did I decide it was ready? Testers could play from start to finish without problems, the last version had no crashes in Play Console, and their feedback on the update was good.",
      genreFallback: "casual",
    },
  },

  privacyPage: {
    title: (app: string) => `Privacy policy for ${app}`,
    updated: (date: string) => `Updated ${date}`,
    made: "This page is hosted by TypePlay for the app's developer, who wrote and answers for it.",
    unavailable: "This page can't load right now. Please try again in a minute.",
    notFound: "Privacy policy not found",
  },
} as const;
