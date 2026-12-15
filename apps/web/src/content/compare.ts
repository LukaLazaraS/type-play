// The comparison pages (/alternatives and /alternatives/<rival>, PLAN.md "Better than the competitors" row 11) and the
// rivals' part of /llms.txt. Every fact about a rival is a `Fact`: its words, the rival's own public page that says it
// (read signed out) and the day we read it there. A fact we couldn't find on the rival's own pages is left out, never
// guessed. Facts about TypePlay take every number from site.ts (the pricing page's own source, held to the API by
// numbers-check.mjs), never typed here. `npm run check` (scripts/compare-check.mjs) fails a number in these pages or in
// llms.txt that comes from anywhere else, a rival fact without its page and date, and our prices if they differ from
// the API's. Prices and terms change: recheck a fact on its page before changing its `read` day.
import { credits, plans } from "./site";

/** A fact about a rival: its words, its own public page that says it, and the day we read it there (yyyy-mm-dd). */
export type Fact = { text: string; url: string; read: string };
/** A fact about TypePlay: its words (numbers from site.ts) and our page that says it, if a public one does. */
export type Ours = { text: string; href?: string };

/** The rows every comparison has, in this order, so each page compares like with like. */
export const topics = [
  { id: "makes", name: "What it makes" },
  { id: "free", name: "Free plan" },
  { id: "paid", name: "Paid plans" },
  { id: "units", name: "What you pay with" },
  { id: "web", name: "On the web" },
  { id: "android", name: "Android" },
  { id: "ios", name: "iPhone" },
  { id: "desktop", name: "Desktop and Steam" },
  { id: "owns", name: "Who owns what you make" },
  { id: "sell", name: "Selling it" },
] as const;
export type Topic = (typeof topics)[number]["id"];

export type Rival = {
  slug: string;
  name: string;
  /** Its own site, as people type it. */
  domain: string;
  /** Other domains of its own that its facts may come from (Bolt's terms are its maker StackBlitz's). */
  hosts?: string[];
  /** What it is, in a few words ("an AI game maker and game feed"). */
  kind: string;
  /** The honest answer in two sentences, at the top of its page. */
  lead: string;
  /** The search result's words (at most about 155 letters). */
  description: string;
  facts: Record<Topic, Fact>;
  /** Where it is ahead of TypePlay, each from its own page. */
  ahead: Fact[];
  /** Where TypePlay is ahead, about TypePlay (each true of the live site). */
  behind: string[];
  pickThem: string;
  pickUs: string;
  /** More of its own facts for a question on its page (its FAQ), each with its page; the rest come from `facts`. */
  more?: Partial<Record<QuestionId, Fact[]>>;
};

/** The questions every rival's page answers (its FAQ, and FAQPage in its JSON-LD), in this order. */
export type QuestionId = "move" | "free" | "sell" | "export";
/** A question and its answer: the rival's part from its own facts (each with its page and day; `on`: what it is about,
 * when the question asks about more than one thing), then ours. */
export type Question = { id: QuestionId; q: string; them: (Fact & { on?: string })[]; us: Ours[] };

const free = plans.find((p) => p.id === "free")!;
const medium = plans.find((p) => p.id === "medium")!;
const top = plans[plans.length - 1];
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const count = (n: number) => n.toLocaleString("en-US");

/** TypePlay's column, the same on every page. */
export const ours: Record<Topic, Ours> = {
  makes: { text: "Games only, 2D and 3D. Each one is a real project in Godot, a free game engine, test-run before you get it.", href: "/" },
  free: {
    text: `${count(free.credits)} credits a month, up to ${count(credits.freePerDay)} a day, on Fast. No card.`,
    href: "/pricing",
  },
  paid: {
    text: `${medium.name} ${usd(medium.price)} a month (${count(medium.credits)} credits) up to ${top.name} ${usd(top.price)} (${count(top.credits)}). A pack of ${count(credits.pack.credits)} credits is ${usd(credits.pack.price)}.`,
    href: "/pricing",
  },
  units: {
    text: `Credits, for the work a message did: a Fast change usually ${credits.typical.fastEdit}, a Smart new game ${credits.typical.smartGame}. The estimate shows before it runs; a failed build gives its credits back.`,
    href: "/pricing#credits",
  },
  web: { text: "Plays in your browser as soon as it's built. Share gives a link anyone can open, no account needed, and a public gallery.", href: "/pricing" },
  android: {
    text: "An Android app on every paid plan: the APK to install on a phone and the AAB that Google Play takes, with its signing key, and a step-by-step guide to publishing on Google Play.",
    href: "/pricing",
  },
  ios: { text: "Not yet." },
  desktop: {
    text: "A Windows app on every paid plan, and a step-by-step guide to a Steam page: the store pictures at Steam's sizes, the texts, the answers to Steam's AI questions and the upload script. You upload it from your own Steamworks account.",
    href: "/pricing",
  },
  owns: { text: "You do: the code and art made for your game, and the exported builds.", href: "/terms" },
  sell: { text: "Yes, on every plan, and we take no share of what it earns. Free games carry a small TypePlay badge.", href: "/terms" },
};

/** What TypePlay is ahead on, in the words every page can use (each true of the live site). */
const edge = {
  yours: "Your game is yours on every plan: the terms give you its code, art and builds, and we take no share of what it earns.",
  android: "An Android app of your game on every paid plan, ready for Google Play and signed with a key you keep, and a step-by-step guide to Google Play that makes the store pictures and texts and checks the build.",
  cost: "Each message shows its estimate in credits before it runs, and a build that fails gives its credits back.",
  sliders: "Sliders for your game's numbers (speed, gravity, spawn rate): try a change in seconds, with no AI and no credits.",
  play: "It plays in your browser the moment it's built, and a share link opens for anyone, no account needed.",
  games: "Made for games only: each build is a real game in the Godot engine, test-run before you get it.",
};

/** How a game comes over from another maker, the same on every page ("Moving from Rosebud AI"): TypePlay builds it again
 * from its description (it doesn't open another maker's project files), each step something the live site does. */
export const moving = {
  title: (name: string) => `Moving from ${name}.`,
  lead: (name: string) =>
    `There's no import of ${name}'s project files: TypePlay builds your game again, as a new game in the Godot engine, from what you tell it.`,
  steps: [
    "Describe your game in one sentence on TypePlay: what you do in it, how you win and how it looks.",
    "It builds the game and test-runs it, and it plays in your browser the moment it's built.",
    "Change it by chat until it plays like yours. In the chat, a message can carry screenshots of your old game, so the AI sees how it looked.",
    "Tune its numbers (speed, gravity, spawn rate) with the sliders, with no AI and no credits.",
    `A Smart new game usually takes ${credits.typical.smartGame} credits, and the estimate shows before it runs.`,
  ],
};

/** TypePlay's part of the answers, from the same words as its column (the move answer is `moving`'s, with the rival's name). */
const ourAnswer: Record<Exclude<QuestionId, "move">, Ours[]> = {
  free: [ours.free],
  sell: [ours.sell, { text: "The game is yours: the terms give you the code and art made for it and the exported builds.", href: ours.owns.href }],
  export: [ours.android, ours.desktop, { text: "An iPhone app: not yet." }],
};

/** A rival's questions and answers, in `QuestionId` order: its facts first, then ours. */
export function questions(r: Rival): Question[] {
  const more = (id: QuestionId) => r.more?.[id] ?? [];
  const { android, ios } = r.facts;
  const stores = android.text === ios.text ? [{ ...android, on: "Android and iPhone" }] : [{ ...android, on: "Android" }, { ...ios, on: "iPhone" }];
  return [
    { id: "move", q: `Can I bring my ${r.name} game to TypePlay?`, them: more("move"), us: [{ text: `${moving.lead(r.name)} ${moving.steps[2]}` }] },
    { id: "free", q: `Is ${r.name} free? Is TypePlay?`, them: [r.facts.free, ...more("free")], us: ourAnswer.free },
    { id: "sell", q: "Can I sell a game I make?", them: [r.facts.sell, ...more("sell")], us: ourAnswer.sell },
    { id: "export", q: "Can I put my game on Google Play or the App Store?", them: [...stores, ...more("export")], us: ourAnswer.export },
  ];
}

/** An answer's lines as the page shows them and FAQPage says them ("Rosebud AI, on Android: …", "TypePlay: …"), each
 * with its fact (a rival's, for its page and day) or ours (for our page). */
export const answerLines = (r: Rival, q: Question) => [
  ...q.them.map((f) => ({ text: `${r.name}${f.on ? `, on ${f.on}` : ""}: ${f.text}`, fact: f as Fact, ours: undefined })),
  ...q.us.map((o) => ({ text: `TypePlay: ${o.text}`, fact: undefined, ours: o })),
];

/** An answer as one plain text (FAQPage's `acceptedAnswer`): the same words the page shows. */
export const answerText = (r: Rival, q: Question) =>
  answerLines(r, q)
    .map((l) => l.text)
    .join(" ");

const R = "2026-12-15";

export const rivals: Rival[] = [
  {
    slug: "rosebud-ai",
    name: "Rosebud AI",
    domain: "rosebud.ai",
    kind: "an AI game maker",
    lead: "Both make a game from a sentence and change it by chat. Rosebud hosts your game as a web link and makes art, sound and 3D models on request; TypePlay builds a real Godot game that goes to Google Play as an Android app, and the game is yours on every plan.",
    description: "Looking for a Rosebud AI alternative? TypePlay vs Rosebud AI side by side: prices, Android export and who owns your game, each fact sourced and dated.",
    facts: {
      makes: { text: "Games, made by chatting with its AI, Rosie, with images, sounds, skyboxes and 3D models made from credits.", url: "https://rosebud.ai/pricing", read: R },
      free: { text: "Newbie: 10,000 credits a week.", url: "https://rosebud.ai/pricing", read: R },
      paid: { text: "Indie Dev $15 a month (100,000 credits), 10x Dev $30 (300,000), Pro $50 (1,000,000), Scale $100 (2,000,000).", url: "https://rosebud.ai/pricing", read: R },
      units: { text: "Credits: an edit with Rosie, its default AI, about 2,000; with a premium model about 20,000.", url: "https://rosebud.ai/pricing", read: R },
      web: { text: "A hosted page for every game; without Rosebud branding from 10x Dev.", url: "https://rosebud.ai/pricing", read: R },
      android: { text: "No build of its own: its guide wraps the game's web link in a FlutterFlow app.", url: "https://lab.rosebud.ai/blog/publish-mobile-game-with-ai", read: R },
      ios: { text: "No build of its own either: its guide wraps the game's web link in a FlutterFlow app, as for Android.", url: "https://lab.rosebud.ai/blog/publish-mobile-game-with-ai", read: R },
      desktop: { text: "A Windows build you can publish on Steam, on Pro and higher.", url: "https://rosebud.ai/pricing", read: R },
      owns: { text: "Its terms say Rosebud owns the code, artwork and other content made from your prompts, with no opt-out from its use of your content as data.", url: "https://rosebud.ai/terms-of-service", read: R },
      sell: { text: "Its terms: free-plan games are for personal, non-commercial use only; paid-plan games may be used commercially.", url: "https://rosebud.ai/terms-of-service", read: R },
    },
    ahead: [
      { text: "It makes images, sprite animations, sounds, skyboxes and 3D models for your game on request.", url: "https://rosebud.ai/pricing", read: R },
      { text: "Pro and higher download the project's code, which TypePlay doesn't offer.", url: "https://rosebud.ai/pricing", read: R },
      { text: "Its cheapest paid plan, Indie Dev, is $15 a month.", url: "https://rosebud.ai/pricing", read: R },
    ],
    behind: [edge.yours, edge.android, edge.cost, edge.sliders],
    pickThem: "Pick Rosebud AI if you want art, sound and 3D models made for you, or your game's code to take away.",
    pickUs: "Pick TypePlay if you want to own your game outright and put it on Google Play.",
    more: {
      move: [{ text: "Pro and higher download the project's code.", url: "https://rosebud.ai/pricing", read: R }],
      sell: [{ text: "Its pricing page lists “complete commercial rights to your games” from 10x Dev up.", url: "https://rosebud.ai/pricing", read: R }],
    },
  },
  {
    slug: "astrocade",
    name: "Astrocade",
    domain: "astrocade.com",
    kind: "an AI game maker and game feed",
    lead: "Astrocade is a free arcade where people play short games and make their own with AI, with a big audience and pay for its top creators. TypePlay is for taking your game with you: it is yours to sell, it goes to Google Play as an Android app, and you pay for what you build.",
    description: "Looking for an Astrocade alternative? TypePlay vs Astrocade side by side: price, Android export and who owns your game, each fact sourced and dated.",
    facts: {
      makes: { text: "Games, made with its AI and played in its own feed: “Play Free Online Games or Create Your Own with AI”.", url: "https://www.astrocade.com/", read: R },
      free: { text: "Everything: “Astrocade is 100% free.”", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      paid: { text: "None: it says every tool and feature is free.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      units: { text: "No credits named on its pages.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      web: { text: "Games play on Astrocade, in its feed.", url: "https://www.astrocade.com/", read: R },
      android: { text: "No export of your game named on its pages; games play on Astrocade.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      ios: { text: "No export of your game named on its pages; games play on Astrocade.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      desktop: { text: "No export of your game named on its pages.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
      owns: { text: "You own your content and games, except Astrocade's own parts, and give it a perpetual, irrevocable licence to them.", url: "https://www.astrocade.com/terms-of-service", read: R },
      sell: { text: "Its terms: you may use the service “for your personal, non-commercial use only”.", url: "https://www.astrocade.com/terms-of-service", read: R },
    },
    ahead: [
      { text: "A big audience: more than 15 million people played monthly by October 2026, it says.", url: "https://www.astrocade.com/blog/astrocade-125-million-funding", read: R },
      { text: "It pays creators for plays: its top 100 earn tens of thousands of dollars a year on average, it says.", url: "https://www.astrocade.com/blog/astrocade-125-million-funding", read: R },
      { text: "Making and playing games costs nothing.", url: "https://www.astrocade.com/blog/why-should-you-create-games-on-astrocade", read: R },
    ],
    behind: [edge.yours, edge.android, edge.sliders, edge.games],
    pickThem: "Pick Astrocade if you want players right away and making games should cost nothing.",
    pickUs: "Pick TypePlay if you want to sell your game, own it outright, or put it on Google Play.",
  },
  {
    slug: "rork",
    name: "Rork",
    domain: "rork.com",
    kind: "an AI app builder for iPhone and Android",
    lead: "Rork builds native apps, games among them, submits them to the App Store for review and sends Android builds to Google Play's internal testing from inside the product. TypePlay is made for games alone: each one plays in your browser the moment it's built, the free plan makes real games, and every message shows its cost before it runs.",
    description: "Looking for a Rork alternative for games? TypePlay vs Rork side by side: prices, App Store and Google Play, and the free plan, each fact sourced and dated.",
    facts: {
      makes: { text: "Apps for iPhone, iPad, Android and the web, games among them.", url: "https://rork.com/pricing", read: R },
      free: { text: "Design mode only: 5 design credits a month, at most 5 a day. Building an app needs a paid plan.", url: "https://rork.com/pricing", read: R },
      paid: { text: "Rork Max from $20 a month (100 credits) to $200 (1,000 credits).", url: "https://rork.com/pricing", read: R },
      units: { text: "Credits; its pricing page doesn't say what one buys.", url: "https://rork.com/pricing", read: R },
      web: { text: "Published to the web at your-app.rork.app.", url: "https://docs.rork.com/faq/publishing", read: R },
      android: { text: "An AAB for Google Play, signed with an upload key, and an APK to install.", url: "https://docs.rork.com/faq/publishing", read: R },
      ios: { text: "Built on Rork's own machines and sent to TestFlight and the App Store. You need an Apple Developer account, no Mac.", url: "https://docs.rork.com/faq/publishing", read: R },
      desktop: { text: "Not named on its pricing or publishing pages.", url: "https://docs.rork.com/faq/publishing", read: R },
      owns: { text: "You keep all rights to the content and apps you make.", url: "https://rork.com/terms", read: R },
      sell: { text: "Yes: you keep all rights to what you make.", url: "https://rork.com/terms", read: R },
    },
    ahead: [
      { text: "Fewer steps to the App Store: it builds your iPhone app and uploads it to TestFlight itself, with no Mac.", url: "https://docs.rork.com/faq/publishing", read: R },
      { text: "Apps of every kind, for iPhone, iPad, Apple Watch, Vision Pro, Android and the web, not only games.", url: "https://rork.com/pricing", read: R },
    ],
    behind: [
      "The free plan makes real games, on Fast, where Rork's free plan only designs.",
      edge.play,
      edge.cost,
      edge.sliders,
    ],
    pickThem: "Pick Rork if you want an iPhone app in the App Store with the fewest steps, or an app that isn't a game.",
    pickUs: "Pick TypePlay if you want a game that plays the moment it's built, on a free plan that makes games.",
  },
  {
    slug: "lovable",
    name: "Lovable",
    domain: "lovable.dev",
    kind: "an AI website and web app builder",
    lead: "Lovable builds websites and web apps by chat, with a database, sign-in and hosting built in. TypePlay is the same idea for games: describe a game, play it in your browser in minutes, change it by chatting, and take it to Android.",
    description: "Lovable for games? TypePlay vs Lovable side by side: what each makes, prices, Android export and who owns it, each fact sourced and dated.",
    facts: {
      makes: { text: "Websites and web apps: “Simply chat to instantly build websites and web apps”.", url: "https://lovable.dev/pricing", read: R },
      free: { text: "5 build credits a day, up to 30 a month, plus 20 Cloud credits a month.", url: "https://lovable.dev/pricing", read: R },
      paid: { text: "Pro from $25 a month (100 credits); Business from $50 a month (100 credits).", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      units: { text: "Credits: “Make the button gray” 0.50, “Build me a landing page, use images” 1.70, its pricing page says.", url: "https://lovable.dev/pricing", read: R },
      web: { text: "Your own domain and a code download from Pro; not on Free.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      android: { text: "No mobile or app store export named on its plans page.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      ios: { text: "No mobile or app store export named on its plans page.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      desktop: { text: "Not named on its plans page.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      owns: { text: "You own your projects and the AI's output. You give it a perpetual licence to your data, and it may train on it unless you opt out, free on any plan.", url: "https://lovable.dev/terms", read: R },
      sell: { text: "Yes: you own what you build.", url: "https://lovable.dev/terms", read: R },
    },
    ahead: [
      { text: "A built-in backend: a database, storage, sign-in, realtime and functions, and hosting your published app is free.", url: "https://docs.lovable.dev/integrations/cloud", read: R },
      { text: "Git sync on every plan and a code download from Pro.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R },
      { text: "It builds any website or web app, not only games.", url: "https://lovable.dev/pricing", read: R },
    ],
    behind: [edge.games, edge.android, edge.sliders, edge.play],
    pickThem: "Pick Lovable for a website or a web app with accounts and a database.",
    pickUs: "Pick TypePlay for a game: made for play, test-run, and ready for Android.",
    more: {
      move: [{ text: "Git sync on every plan and a code download from Pro.", url: "https://docs.lovable.dev/introduction/subscription-plans", read: R }],
    },
  },
  {
    slug: "bolt",
    name: "Bolt",
    domain: "bolt.new",
    hosts: ["stackblitz.com"],
    kind: "an AI website and app builder",
    lead: "Bolt builds websites and apps by chat, with databases and hosting included, and phone apps through Expo. TypePlay builds games: play yours in your browser in minutes, change it by chatting, and get its Android app without setting up a computer for it.",
    description: "Looking for a Bolt alternative for games? TypePlay vs Bolt side by side: what each makes, prices, Android and who owns it, each fact sourced and dated.",
    facts: {
      makes: { text: "Websites and web apps, and phone apps through Expo.", url: "https://support.bolt.new/integrations/expo", read: R },
      free: { text: "1M tokens a month, at most 300K a day, with Bolt branding on websites.", url: "https://bolt.new/pricing", read: R },
      paid: { text: "Pro $25 a month (from 10M tokens, no daily limit); Teams $30 a seat a month.", url: "https://bolt.new/pricing", read: R },
      units: { text: "Tokens: “how Bolt measures the work it does on your project.”", url: "https://bolt.new/pricing", read: R },
      web: { text: "Website hosting on every plan; your own domain on Pro.", url: "https://bolt.new/pricing", read: R },
      android: { text: "Through Expo, on your own computer with Node.js and Git, an Expo account and its build command, and a Google Play developer account.", url: "https://support.bolt.new/integrations/expo", read: R },
      ios: { text: "Through Expo the same way, with an Apple Developer account.", url: "https://support.bolt.new/integrations/expo", read: R },
      desktop: { text: "Not named on its pricing page.", url: "https://bolt.new/pricing", read: R },
      owns: { text: "You keep your content, and it assigns you the AI's output. It may train on eligible content unless you opt out (not for accounts in the EEA, UK or Switzerland).", url: "https://stackblitz.com/terms-of-service", read: R },
      sell: { text: "Yes: the AI's output is assigned to you.", url: "https://stackblitz.com/terms-of-service", read: R },
    },
    ahead: [
      { text: "Unlimited databases and website hosting on every plan, and your own domain on Pro.", url: "https://bolt.new/pricing", read: R },
      { text: "It builds websites, web apps and phone apps, not only games.", url: "https://support.bolt.new/integrations/expo", read: R },
    ],
    behind: [
      "No build setup: TypePlay makes the Android app on its own servers, on every paid plan, signed with a key you keep.",
      edge.games,
      edge.sliders,
      edge.play,
    ],
    pickThem: "Pick Bolt for a website or an app you'll keep developing in code.",
    pickUs: "Pick TypePlay for a game you can play at once and put on Google Play with no build setup.",
  },
];

/** "2026-12-15" → "15 December 2026", as the pages say it. */
export function readOn(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** "https://rosebud.ai/pricing" → "rosebud.ai/pricing": a source as the page shows it. */
export const sourceLabel = (url: string) => url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");

/** The latest day a rival's facts were read: its page's date. */
export const rivalRead = (r: Rival) =>
  [...Object.values(r.facts), ...r.ahead, ...Object.values(r.more ?? {}).flat()]
    .map((f) => f.read)
    .sort()
    .at(-1)!;

/** The latest day any rival fact was read: the pages' "checked" date. */
export const lastRead = rivals.map((r) => rivalRead(r)).sort().at(-1)!;

export const rivalBySlug = (slug: string) => rivals.find((r) => r.slug === slug);
