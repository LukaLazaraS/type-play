// AGENT_FAKE=1: a simulated run for site development and tests, so nobody burns the agent.
// A few progress lines over ~5 s, then success with an existing demo build's pack, reported like a
// two-step build whose second step was rolled back: $0.14 of work in all (costUsd, our accounting),
// $0.10 in the game the player gets (chargeUsd, what they pay: 1.7 credits), with 9 next-step
// ideas. A prompt containing "FAIL" fails; "LONG" takes ~45 s ("LONG:<n>": n x 5.3 s); "HOLD" stays on its first line until stopped (the
// screens shown while a build runs, photographed the same every time: apps/web/scripts/shot-compare.mjs); a change with
// "FILL" makes the game fill every screen.
// The size check (packages/agent/tools/size-check.mjs) as run.mjs runs it, on changes on Fast and Smart only: "TOOBIG"
// stops such a change before anything is built, its answer offering `job.bigger` when there is one. "CHECKUSD:<n>" is
// what that check (or, for a new game, the genre call) reports it cost; $0 otherwise, so the tests' figures stay exact.
// The pictures a run gets (2026-11-04: the folder run.mjs --images reads) are written into FAKE.md, each one's name, size
// and SHA-256, so a test sees that they reached the run byte for byte.
// Questions before a build (2026-11-04, packages/agent/tools/questions.mjs) as run.mjs asks them: with "Ask me first"
// (job.ask) a prompt with "VAGUE" stops before anything is built with two questions (one for a change) as the answer;
// "ASKUSD:<n>" is what that call reports it cost, asked or not ($0 otherwise); "VAGUE LONGQ" asks the worst case the chat
// must hold. A size-check stop wins over questions. A build answering them (job.answered) writes "- answered" (and
// "sized" when the size check was skipped) into FAKE.md.
// The Assets tab (2026-11-04): "ASSETS", "ASSETS3D" and "ASSETSWORST" (the worst real data) leave asset files and the
// build's capture, "NOCAPTURE" none
// (fake-assets.ts); any other prompt, a capture with nothing in it.
// The public line (2026-11-20, packages/agent/tools/pitch.mjs) in the PITCH file, in the build's commit, as run.mjs keeps
// it: a new game gets FAKE_PITCH.new; a change keeps the line it had, "REPITCH" writes FAKE_PITCH.edit, "NOPITCH" leaves
// none, "BADPITCH" a line with a link (the server must take it as none). "PITCHUSD:<n>" is what the call reports it cost
// ($0 otherwise, as the ideas: the tests' figures stay exact).
// The playable core (2026-12-26, runs.service `publishCore`): a new game on Fast with "CORE" is built in steps, as the real
// one is: its core is handed over after ~1.5 s ($0.06: 1 credit), then the build goes on to its usual end ("LONG" and "HOLD":
// for longer; FAIL, REFUSED and INFRAKILL1 end it with nothing better). "COREONLY": no later step passes, so the game is that
// core; "LASTBAD": one does, and the last doesn't. "SLOWCORE": the core's publishing takes 3 s more (runs.service).
// "AFTERCORE:<n>[,<n>…]": model calls after it, one after the other, as METER's. "ICONFIRST": ICONUSD's icon was paid for
// before it was handed over (METER's call has it in). "LOSTANSWER" (runs.service): the database saves the core, and the
// finished game after it, but its answer never comes. A keyword and not every new game: the
// other tests count one build and one notice a game, and most of the games they make are Fast ones.
// FROM:<name> on a new game: one of our real games instead of the template (fromGame below).
// TUNE on a new game (the Tune panel, 2026-11-22): a tuning.json and a main scene that prints and draws its numbers
// (fakeTunables below), so a save's real web export and an Android build of it show the numbers they carry.
// It makes a real git commit, like the agent would.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Platform } from "@typeplay/shared";
import { pathToFileURL } from "node:url";
import { config, ROOT } from "../env.js";
import { git } from "../games/git.js";
import type { AgentHandle, AgentJob, AgentResult } from "./agent.js";
import { fakeAssetFiles, fakeCapture } from "./fake-assets.js";

const LINES = ["Reading your idea", "Writing the player", "Building the level", "Testing the game", "Making it look nice"];

/** The pack every fake build plays: the robot runner demo if present, else any demo build. */
function demoPack(): string | null {
  const builds = config.gamesBuildsDir;
  const preferred = join(builds, "robot-runner", "index.pck");
  if (existsSync(preferred)) return preferred;
  if (!existsSync(builds)) return null;
  for (const id of readdirSync(builds)) if (existsSync(join(builds, id, "index.pck"))) return join(builds, id, "index.pck");
  return null;
}

/**
 * FROM:<name> in a new game's prompt: one of our real games, packages/agent/output/<name> (its committed files at HEAD,
 * laid over the template, with its own start-screen picture and web build), so a real game goes through the rest of the
 * flow: test/android-real.mjs exports the home page's Rooftop Ninja (FROM:fix-show-runner) for real on this PC.
 */
function fromGame(job: AgentJob): string | null {
  const name = job.kind === "new" ? /FROM:([a-z0-9-]+)/.exec(job.prompt)?.[1] : undefined;
  if (!name) return null;
  const dir = join(ROOT, "packages/agent/output", name);
  if (!existsSync(join(dir, "project.godot"))) throw new Error(`FROM:${name}: no game in ${dir}`);
  return dir;
}

/** A stand-in for the check's start-screen picture: the dusk desert, drawn flat (360×640 PNG). */
export function fakePoster(): Buffer {
  const w = 360;
  const h = 640;
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const sky = ["#1c1240", "#2a1858", "#3d206b", "#572877", "#6a2c7a"].map(hex);
  const [sun, dune, near, sand] = ["#ffb347", "#a63e68", "#d9645a", "#f3a35c"].map(hex);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const wave = (a: number, f: number, p: number) => a * Math.sin((x / w) * Math.PI * f + p);
      let c = sky[Math.min(4, Math.floor((y / (h * 0.62)) * 5))];
      if ((x - 250) ** 2 + (y - 330) ** 2 < 46 ** 2) c = sun;
      if (y > 400 + wave(18, 2, 0.5)) c = dune;
      if (y > 470 + wave(14, 3, 2)) c = near;
      if (y > 540 + wave(8, 2, 1)) c = sand;
      raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    let c = 0xffffffff;
    for (const b of body) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The game folder's screens as packages/agent/run.mjs sets them: the PLATFORM word and project.godot's window. */
function setPlatform(dir: string, platform: Platform | "auto") {
  const display: Record<string, string> =
    platform === "computer"
      ? { "size/viewport_width": "1152", "size/viewport_height": "648", "handheld/orientation": "0" }
      : platform === "fill"
        ? { "size/viewport_width": "720", "size/viewport_height": "720", "stretch/aspect": '"expand"', "handheld/orientation": "6" }
        : {};
  let text = readFileSync(join(dir, "project.godot"), "utf8");
  for (const [key, value] of Object.entries(display)) text = text.replace(new RegExp(`^window/${key}=.*$`, "m"), `window/${key}=${value}`);
  writeFileSync(join(dir, "project.godot"), text);
  writeFileSync(join(dir, "PLATFORM"), `${platform}\n`);
}

/** The run's pictures as one FAKE.md line: "1.png 5120 <sha256> view 2048 | 2.jpg …" (the clean picture, then its AI view's size). */
function picturesLine(dir: string): string {
  const files = readdirSync(dir)
    .filter((f) => /^\d+\.(png|jpg|webp)$/.test(f))
    .sort((a, b) => parseInt(a) - parseInt(b));
  const parts = files.map((f) => {
    const bytes = readFileSync(join(dir, f));
    const view = join(dir, `${parseInt(f)}.view.webp`);
    return `${f} ${bytes.length} ${createHash("sha256").update(bytes).digest("hex")} view ${existsSync(view) ? statSync(view).size : 0}`;
  });
  return `- pictures: ${parts.join(" | ")}\n`;
}

async function commitAll(dir: string, msg: string) {
  await git(dir, "add", "-A");
  await git(dir, "commit", "-qm", msg.slice(0, 72));
}

/** What the core of a new game in steps ("CORE") cost so far, dollars: 1 credit. */
const CORE_USD = 0.06;
/** No later step passed ("COREONLY"), or only the last one didn't ("LASTBAD"): the folder's build is of a step thrown away. */
const rolledBack = (job: AgentJob) => /COREONLY|LASTBAD/.test(job.prompt);

/** A build's work, all of it, or the parts of a new game in steps ("CORE"): its core, then the later steps. */
async function fakeWork(job: AgentJob, part: "all" | "core" | "rest" = "all") {
  if (part !== "rest") await fakeFiles(job);
  else if (!job.prompt.includes("COREONLY")) appendFileSync(join(job.dir, "FAKE.md"), "- a later step\n");
  if (part !== "core") await fakeClosing(job);
  await commitAll(job.dir, part === "rest" ? `new (later): ${job.prompt}` : `${job.kind}: ${job.prompt}`);
  await fakeExport(job, part === "rest" && rolledBack(job));
}

/** The core, handed over as run.mjs --early does (packages/agent/tools/early.mjs). False: none. */
async function fakeCore(job: AgentJob): Promise<boolean> {
  await fakeWork(job, "core");
  const { keepCore } = (await import(pathToFileURL(join(ROOT, "packages/agent/tools/early.mjs")).href)) as { keepCore(dir: string, to: string): boolean };
  return keepCore(job.dir, job.earlyDir!);
}

/** The game's own files, before the public line and the icon. */
async function fakeFiles(job: AgentJob) {
  if (job.kind === "new") {
    cpSync(join(ROOT, "packages/agent/templates/blank"), job.dir, { recursive: true });
    appendFileSync(join(job.dir, ".gitignore"), ".godot/\nexport/\n.agent-log.jsonl\n");
    setPlatform(job.dir, job.platform ?? "auto");
    // GENRE:<word> in the prompt: the GENRE file run.mjs writes for the genre skill it picked (the word as given, junk too).
    const genre = /GENRE:(\S+)/.exec(job.prompt)?.[1];
    if (genre) writeFileSync(join(job.dir, "GENRE"), `${genre}\n`);
    await git(job.dir, "init", "-q");
    await commitAll(job.dir, "template");
  } else if (job.prompt.includes("FILL")) {
    setPlatform(job.dir, "fill"); // as the agent does when asked to make a game fit other screens too
  }
  const from = fromGame(job);
  if (from) execFileSync("tar", ["-x", "-f", "-"], { windowsHide: true, cwd: job.dir, input: execFileSync("git", ["-C", from, "archive", "--format=tar", "HEAD"], { windowsHide: true, maxBuffer: 256 * 1024 * 1024 }) });
  appendFileSync(join(job.dir, "FAKE.md"), `- ${job.kind}: ${job.prompt}\n`);
  if (job.answered) appendFileSync(join(job.dir, "FAKE.md"), `- answered${job.sized ? " sized" : ""}\n`);
  if (job.imagesDir) appendFileSync(join(job.dir, "FAKE.md"), picturesLine(job.imagesDir));
  // A first build's picks in the files run.mjs keeps them in: GENRE for a picked genre (with none, run.mjs writes the
  // one it picks itself), TAGS for the tags (no tags, no file).
  if (job.kind === "new" && job.genre) writeFileSync(join(job.dir, "GENRE"), `${job.genre}\n`);
  if (job.kind === "new" && job.tags?.length) writeFileSync(join(job.dir, "TAGS"), `${job.tags.join(" ")}\n`);
  fakeAssetFiles(job.dir, job.prompt); // ASSETS, ASSETS3D: files for the Assets tab (fake-assets.ts)
  if (job.kind === "new" && job.prompt.includes("TUNE")) fakeTunables(job.dir);
}

/** What run.mjs does when the game is built: its public line and its icon. */
async function fakeClosing(job: AgentJob) {
  // The public line, as run.mjs leaves it in the build's commit.
  const pitchFile = join(job.dir, "PITCH");
  if (job.prompt.includes("NOPITCH")) rmSync(pitchFile, { force: true });
  else if (job.prompt.includes("BADPITCH")) writeFileSync(pitchFile, "Race five rivals round a tropical island, then grab free coins at play.example.com today.\n");
  else if (job.kind === "new" || job.prompt.includes("REPITCH")) writeFileSync(pitchFile, `${FAKE_PITCH[job.prompt.includes("REPITCH") ? "edit" : "new"]}\n`);
  // The icon (2026-12-04), as run.mjs leaves it in the build's commit: made for a new game, kept by a change unless it asks
  // for a new one (NEWICON, or the button's message), none with NOICON. Its colour follows the prompt, so a new one differs.
  if (job.prompt.includes("NOICON")) rmSync(join(job.dir, "meta"), { recursive: true, force: true });
  else if (job.kind === "new" || job.prompt.includes("NEWICON") || /new icon/i.test(job.prompt)) {
    mkdirSync(join(job.dir, "meta"), { recursive: true });
    writeFileSync(join(job.dir, "meta", ".gdignore"), "");
    writeFileSync(join(job.dir, "meta", "ICON.png"), await fakeIcon(job.prompt));
  }
}

/** The check's web build and pictures of the game as it is now; `stale`: of a step that was thrown away, its picture no use. */
async function fakeExport(job: AgentJob, stale = false) {
  const from = fromGame(job);
  const own = (f: string) => (from && existsSync(join(from, f)) ? join(from, f) : null);
  const pack = own("export/web/index.pck") ?? demoPack();
  if (!pack) throw new Error("no demo build to fake with (run apps/games/scripts/build-demo.mjs)");
  mkdirSync(join(job.dir, "export/web"), { recursive: true });
  copyFileSync(pack, join(job.dir, "export/web/index.pck"));
  // NOPOSTER: a picture that isn't a PNG, so the build publishes without a poster.
  const poster = own("export/screenshot-start.png");
  const none = stale || job.prompt.includes("NOPOSTER");
  if (poster && !none) copyFileSync(poster, join(job.dir, "export/screenshot-start.png"));
  else writeFileSync(join(job.dir, "export/screenshot-start.png"), none ? "not a picture" : fakePoster());
  writeFileSync(join(job.dir, "export/.gdignore"), "");
  await fakeCapture(job.dir, job.prompt); // what tools/capture.mjs captures of this commit (none with NOCAPTURE)
}

/** A 1024x1024 icon PNG whose colours come from the prompt (the fake icon step). */
async function fakeIcon(prompt: string): Promise<Buffer> {
  let h = 0;
  for (const c of prompt) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="hsl(${hue},70%,45%)"/><circle cx="512" cy="512" r="300" fill="hsl(${(hue + 180) % 360},80%,60%)" stroke="#111" stroke-width="40"/></svg>`;
  return (await import("sharp")).default(Buffer.from(svg)).png().toBuffer();
}

/** TUNE's numbers (the Tune panel's tests): three, as the rules teach the agent to write them. */
export const FAKE_TUNING = {
  gravity: { label: "Gravity", default: 2600, min: 1200, max: 4000, step: 100 },
  jump: { label: "Jump power", default: 1, min: 0.5, max: 2, step: 0.1, unit: "×" },
  lives: { label: "Lives", default: 3, min: 1, max: 9, step: 1, unit: "lives" },
};

/**
 * TUNE on a new game (the Tune panel, 2026-11-22): a tuning.json and a main scene that reads it through lib/tuning.gd (the
 * template's), printing and drawing "TUNED gravity=<n> jump=<n> lives=<n>", so a test sees which numbers a real export
 * (the save's web export, an Android build, a preview's `tune`) plays with. The build itself still publishes the demo pack.
 */
function fakeTunables(dir: string) {
  writeFileSync(join(dir, "tuning.json"), JSON.stringify(FAKE_TUNING, null, 2) + "\n");
  writeFileSync(
    join(dir, "main.gd"),
    [
      "extends Node2D",
      "# A test game (the fake agent's TUNE): its numbers from tuning.json through lib/tuning.gd, printed and drawn.",
      'const Tuning = preload("res://lib/tuning.gd")',
      "",
      "func _ready() -> void:",
      '\tvar line := "TUNED gravity=%s jump=%s lives=%d" % [Tuning.value("gravity"), Tuning.value("jump"), Tuning.whole("lives")]',
      "\tprint(line)",
      "\tvar label := Label.new()",
      "\tlabel.text = line",
      "\tlabel.position = Vector2(40, 600)",
      '\tlabel.add_theme_font_size_override("font_size", 40)',
      "\tadd_child(label)",
      "",
    ].join("\n"),
  );
}

/** A failing change leaves the folder as a real failed run would: a commit of a half-done change and
 * an untracked file. The server's reset must take both away. */
async function fakeMess(job: AgentJob) {
  if (!existsSync(join(job.dir, ".git"))) return;
  appendFileSync(join(job.dir, "FAKE.md"), `- ${job.kind} (failed): ${job.prompt}\n`);
  await git(job.dir, "add", "-A");
  await git(job.dir, "commit", "-qm", "half-done change");
  writeFileSync(join(job.dir, "junk.txt"), "left behind by a failed run\n");
}

/**
 * Tests only (FAKE_METER=1, env.ts): a prompt with "METER:<n>" makes one Haiku call through the key proxy at once, whose
 * mock answer reports <n> output tokens, so the e2e can check what the live server meters (a Stop included). With "HANG"
 * the call asks for a stream, which the mock begins and never ends: only `cut` (the kill) ends it, as a killed agent's.
 */
function fakeModelCall(job: AgentJob, cut: AbortSignal, tokens = Number(/METER:(\d+)/.exec(job.prompt)?.[1] ?? 0)): Promise<void> {
  if (!job.auth || !tokens) return Promise.resolve();
  return fetch(`${job.auth.baseUrl}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": job.auth.token, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: tokens, messages: [{ role: "user", content: "fake" }], ...(job.prompt.includes("HANG") ? { stream: true } : {}) }),
    signal: cut,
  })
    .then((r) => r.text())
    .then(
      () => undefined,
      () => undefined,
    );
}

/** A fake run's public line: a new game's, and a change's that rewrites it ("REPITCH"). */
export const FAKE_PITCH = {
  new: "Jump a little robot over desert cactuses, grab the coins on the way and see how far your run can go before dusk.",
  edit: "Jump a little robot over desert cactuses at night, dodge falling meteors and keep your run going until sunrise.",
};

/** A fake run's 9 next-step ideas, best first, as the real ideas call returns them. */
const IDEAS = {
  new: ["Add a double jump", "Add coins to collect", "Add flying traps", "Add a second level", "Add a boss at the end", "Add a slow-motion power-up",
    "Add moving platforms", "Add a magnet for coins", "Add a timer challenge"],
  edit: ["Add a shield power-up", "Add a boss at 500 m", "Add jump sounds", "Add lives and hearts", "Add a shop for hats", "Add a daily challenge",
    "Add a night level", "Add dust when landing", "Add a high score board"],
};

const MODEL_NAME = { fast: "Fast", smart: "Smart", best: "Best" } as const;

/** A fake run's size check: { tooBig, costUsd } for a change on Fast or Smart; null where run.mjs makes none (a new game,
 * Best, or a change answering questions on the same AI: --sized). */
function fakeSizeCheck(job: AgentJob): { tooBig: boolean; costUsd: number } | null {
  if (job.kind !== "edit" || job.model === "best" || job.sized) return null;
  return { tooBig: job.prompt.includes("TOOBIG"), costUsd: Number(/CHECKUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0) };
}

/** A fake run's questions call (job.ask, never on a build answering questions): its questions for a "VAGUE" prompt, and
 * what it cost (ASKUSD:<n>). Null where run.mjs makes none. */
function fakeAsk(job: AgentJob): { asked: AgentResult["asked"] | null; costUsd: number } | null {
  if (!job.ask || job.answered) return null;
  const costUsd = Number(/ASKUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0);
  if (!job.prompt.includes("VAGUE")) return { asked: null, costUsd };
  // "LONGQ": the worst case the chat must hold (the walk-through's break-ui pass): three questions at the length limits,
  // four answers each, a long word that can't break, and another script.
  if (job.prompt.includes("LONGQ")) {
    const items = [
      {
        label: "Spielfigur und Rolle",
        text: "Wen oder was steuerst du in diesem Spiel, und wie soll sich deine Spielfigur von allen anderen Figuren unterscheiden?",
        options: ["Einen Weltraumpiratenkapitän", "Eine Drachenreiterin mit Schild", "Superlangesunbrechbareswortohnepause", "Einen kleinen Roboter"],
      },
      { label: "Ziel", text: "Was ist das Ziel?", options: ["So weit wie möglich kommen", "Alle Sterne sammeln, bevor die Zeit abläuft", "Die Burg verteidigen", "Den Boss besiegen"] },
      { label: "かたち", text: "ゲームの見た目はどんな感じにしますか？", options: ["かわいいドット絵", "ネオンの宇宙", "水彩の森"] },
    ];
    return {
      asked: { intro: "Drei kurze Fragen, damit ich genau das Spiel baue, das du dir vorstellst. (This is a test answer.)", questions: { decide: "Du entscheidest", own: "Selbst schreiben", lang: "de", items } },
      costUsd,
    };
  }
  const items =
    job.kind === "new"
      ? [
          { label: "You play", text: "Who do you play as?", options: ["A robot", "A cat", "A dragon"] },
          { label: "Goal", text: "What is the goal?", options: ["Run as far as you can", "Collect the stars"] },
        ]
      : [{ label: "Two players", text: "How do the two players play?", options: ["Both at once", "Taking turns"] }];
  const intro = items.length === 1 ? "One quick question before I change it. (This is a test answer.)" : "Two quick questions, so I build the game you have in mind. (This is a test answer.)";
  return { asked: { intro, questions: { decide: "You decide", lang: "en", items } }, costUsd };
}

export function runFakeAgent(job: AgentJob): AgentHandle {
  const timers: NodeJS.Timeout[] = [];
  let started = false;
  let killed = false;
  let resolveDone: (r: AgentResult) => void = () => {};
  const done = new Promise<AgentResult>((resolve) => (resolveDone = resolve));
  // The run ends only once its model call is answered, as a real agent's last call is before it stops.
  const cut = new AbortController();
  let called = fakeModelCall(job, cut.signal);
  const finish = (r: AgentResult) => void called.then(() => resolveDone(r));
  // "LONG": ~45 s instead of ~5, like a short real build, so screens shown while a build runs can be tried out.
  // "LONG:<n>": n times ~5 s, its core later too, so the wait before it can be looked at.
  const times = Number(/LONG:(\d+)/.exec(job.prompt)?.[1] ?? 0);
  const stretch = times || (job.prompt.includes("LONG") ? 8 : 1);
  const hold = job.prompt.includes("HOLD");
  // "CORE": its core first (handed over, or being written still), then the rest.
  const inSteps = job.kind === "new" && job.model === "fast" && !!job.earlyDir && /\b(SLOW)?CORE(ONLY)?\b/.test(job.prompt);
  let cored = false;
  let coring: Promise<void> = Promise.resolve();
  const sized = fakeSizeCheck(job);
  const tooBig = !!sized?.tooBig;
  const asking = fakeAsk(job);
  const asked = !tooBig ? (asking?.asked ?? null) : null; // a size-check stop wins over questions
  // The genre call (a new game), the size check (a change on Fast or Smart) and the questions call: part of the answer's charge.
  const side = {
    classifyCostUsd: job.kind === "new" ? Number(/CHECKUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0) : 0,
    sizeCheckCostUsd: sized?.costUsd ?? 0,
    askCostUsd: asking?.costUsd ?? 0,
  };
  LINES.slice(0, hold || tooBig || asked ? 1 : LINES.length).forEach((text, i) => timers.push(setTimeout(() => job.onProgress(text), (300 + i * 1000) * stretch)));
  if (asked) {
    // Questions before the build, as run.mjs asks them: nothing built, the questions as the answer.
    timers.push(
      setTimeout(() => {
        if (killed) return;
        started = true;
        finish({ ok: false, asked, playerMessage: asked.intro, costUsd: 0, messageCostUsd: 0, chargeUsd: 0, suggestions: [], suggestionsCostUsd: 0, ...side });
      }, 1500),
    );
  } else if (tooBig) {
    // Stopped before the build, as run.mjs stops it: the game folder untouched, the check's message as the answer.
    timers.push(
      setTimeout(() => {
        if (killed) return;
        started = true;
        const offer = job.bigger ? `, or pick ${MODEL_NAME[job.bigger]} to do more at once` : "";
        finish({
          ok: false,
          tooBig: true,
          playerMessage: `Ten new levels and flying traps are two big jobs, more than ${MODEL_NAME[job.model]} can finish in one message. Send one now, like "Add flying traps", and the levels next${offer}. (This is a test answer.)`,
          costUsd: 0,
          messageCostUsd: 0,
          chargeUsd: 0,
          suggestions: [],
          suggestionsCostUsd: 0,
          ...side,
        });
      }, 1500),
    );
  } else {
    // A new game in steps ("CORE"): its core at ~1.5 s, and the calls after it ("AFTERCORE").
    if (inSteps) {
      timers.push(
        setTimeout(() => {
          coring = (async () => {
            if (!(await fakeCore(job)) || killed) return;
            cored = true;
            const commit = (await git(job.dir, "rev-parse", "HEAD")).trim();
            await called; // the core's own cost has METER's call in it
            if (killed) return;
            const iconUsd = job.prompt.includes("ICONFIRST") ? Number(/ICONUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0) : 0;
            job.onCore?.({ commit, costUsd: CORE_USD + side.classifyCostUsd + side.askCostUsd, iconUsd, minutes: 0 });
            for (const n of /AFTERCORE:([\d,]+)/.exec(job.prompt)?.[1].split(",") ?? []) if (!killed) await (called = fakeModelCall(job, cut.signal, Number(n)));
          })().catch(() => {}); // no core: the build goes on without
        }, times ? 2000 * times : 1200),
      );
    }
    timers.push(
      setTimeout(async () => {
        if (killed || hold) return;
        started = true;
        await coring;
        if (job.prompt.includes("FAIL")) {
          await fakeMess(job).catch(() => {});
          return finish({ ok: false, costUsd: 0.02, messageCostUsd: 0, chargeUsd: 0, ...side });
        }
        // "REFUSED": the model says no to the request.
        if (job.prompt.includes("REFUSED")) return finish({ ok: false, refused: true, costUsd: 0.02, messageCostUsd: 0, chargeUsd: 0, ...side });
        // Our server killing the run (2026-12-04, runs.service `retry`): the kernel's OOM kill, half-written files left.
        // INFRAKILL1: only the first attempt (the retry builds); INFRAKILL2: every attempt (the "too busy" end).
        if (job.prompt.includes("INFRAKILL2") || (job.prompt.includes("INFRAKILL1") && (job.attempt ?? 1) === 1)) {
          await fakeMess(job).catch(() => {});
          return finish({ ok: false, costUsd: 0.05, messageCostUsd: 0.05, chargeUsd: 0, infra: "oom", error: "killed for memory (the kernel's OOM killer)", ...side });
        }
        try {
          await fakeWork(job, cored ? "rest" : "all");
          finish({
            ok: true,
            ...(cored ? { coreOnly: job.prompt.includes("COREONLY"), staleExport: rolledBack(job) } : {}),
            playerMessage:
              job.kind === "new"
                ? "Your game is ready! Tap or press Space to play. (This is a test build.)"
                : "Done! Your change is in. (This is a test build.)",
            costUsd: 0.14,
            messageCostUsd: 0,
            chargeUsd: cored && job.prompt.includes("COREONLY") ? CORE_USD : 0.1,
            suggestions: IDEAS[job.kind],
            suggestionsCostUsd: 0, // the real call costs ~$0.001; kept at 0 so the tests' cost figures stay exact
            pitchCostUsd: Number(/PITCHUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0), // the same (PITCHUSD:<n> to see it charged)
            iconCostUsd: Number(/ICONUSD:([\d.]+)/.exec(job.prompt)?.[1] ?? 0), // the icon step's, the same (ICONUSD:<n>)
            ...side,
          });
        } catch (e) {
          finish({ ok: false, costUsd: 0, messageCostUsd: 0, chargeUsd: 0, error: (e as Error).message });
        }
      }, 5300 * stretch),
    );
  }
  return {
    done,
    // Once the files are being written, let that finish; the server then rolls it back.
    kill: () => {
      killed = true;
      timers.forEach(clearTimeout);
      cut.abort();
      if (!started) void coring.then(() => finish({ ok: false, costUsd: 0, messageCostUsd: 0, chargeUsd: 0, error: "cancelled" }));
    },
  };
}
