// The home-page simulation (since 2026-12-01): Bubble Sub, one game built from one message on Best, then changed by chat,
// every version shown (packages/agent/RESULTS.md "2026-12-01: the home-page demo thread"). Each version is the agent's
// own commit in agent/output/demo-reef, exported to the games origin by games/scripts/build-demo.mjs (`history`); the
// posters come from web/scripts/posters.mjs. Texts are the messages as typed; minutes are the measured build times
// (agent/runs.jsonl), on the tier that built them.

export type DemoStep = {
  kind: "new" | "edit";
  text: string;
  tier: "Fast" | "Smart" | "Best";
  minutes: number;
  /** Build id on the games origin (games/builds/<id>) */
  id: string;
  /** Poster shown until the engine runs (web/public/games) */
  poster: string;
  /** How long the version stays before the next message, when its change needs longer than the usual 5 s to show. */
  holdMs?: number;
};

/** The demo's game: its name on the frame, and what the page calls it ("The same submarine shooter got 4 edits"). */
export const demoGame = { name: "Bubble Sub", noun: "submarine shooter" };

export const demoSteps: DemoStep[] = [
  {
    kind: "new",
    text: "Make a side-scrolling shooter where my little yellow submarine cruises through a colourful coral reef, shooting bubbles at jellyfish, pufferfish and grumpy crabs. It should shoot by itself so I only steer, fish drop power-ups, and every few waves a giant octopus boss shows up.",
    tier: "Best",
    minutes: 29.1,
    id: "bubble-sub-v0",
    poster: "/games/bubble-sub-v0.jpg",
  },
  {
    kind: "edit",
    text: "Give my submarine a little turtle friend that swims next to it and blows bubbles too.",
    tier: "Fast",
    minutes: 17.8,
    id: "bubble-sub-v1-turtle",
    poster: "/games/bubble-sub-v1-turtle.jpg",
  },
  {
    kind: "edit",
    text: "Add sharks that zoom in fast from the right. Put a few in the first wave too, it's only jellyfish now.",
    tier: "Fast",
    minutes: 7.1,
    id: "bubble-sub-v2-sharks",
    poster: "/games/bubble-sub-v2-sharks.jpg",
    // The first shark comes ~8.5 s after the game is ready (posters.mjs waits as long): hold until it is on screen.
    holdMs: 12000,
  },
  {
    kind: "edit",
    text: "When I pop a creature, make it drop shiny gold coins that I can grab for extra points.",
    tier: "Fast",
    minutes: 8.9,
    id: "bubble-sub-v3-coins",
    poster: "/games/bubble-sub-v3-coins.jpg",
  },
  {
    kind: "edit",
    text: "Make it night in the deep sea: darker water, glowing jellyfish, and a headlight on my submarine.",
    // Fast's size check stopped this message as too big for Fast ($0.0009, the game untouched); the same message on Smart.
    tier: "Smart",
    minutes: 9,
    id: "bubble-sub-v4-night",
    poster: "/games/bubble-sub-v4-night.jpg",
  },
];

/** Every edit the game got by chat, in order (each a version; all of them are demo steps above). */
export const demoEdits = demoSteps.filter((s) => s.kind === "edit").map((s) => s.text);

/** What the agent says while it works, in the player's words. */
export const demoWork = {
  new: ["Planning the game", "Writing the code", "Running it and taking screenshots"],
  edit: ["Reading the game", "Making the change", "Checking it still runs"],
};

const count = (n: number) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? String(n);
export const demoClosing = `${count(demoSteps.length)} real versions of one game, from its history.`;

/**
 * The launch demo video on the home page (parked.md #16; script and shot list in docs/launch/demo-video.md). null until
 * Luka has recorded it: the home page shows nothing for it until then. Set it to the video file on our own origins (an MP4
 * in `public/` or on typeplay.dev, H.264 + AAC so every browser plays it), a poster picture from the video (1280x720 JPEG
 * in `public/`) and, if there is one, the English captions as WebVTT (the .srt the video's YouTube upload uses, converted).
 * Our own file, not a YouTube player: an embedded player loads Google's scripts and cookies on the home page, which the
 * privacy policy ("Who else sees it") would have to name first.
 */
export const demoVideo: { src: string; poster: string; captions: string | null } | null = null;
