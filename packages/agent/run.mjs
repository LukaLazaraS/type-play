// The game agent runner: builds a new game or changes an existing one, and records the cost.
//   New game:  node run.mjs --game robot --prompt "Make an endless runner ..." [--model sonnet]
//   Change:    node run.mjs --game robot --edit --prompt "Add a double jump" [--model auto]
// Options: --model haiku|sonnet|opus|auto (auto, the default for edits: Haiku first, and Sonnet
//          only if Haiku's change fails)  --effort low|medium|high
//          --playtest (the agent writes and runs a bot play-test)  --slim (short custom system
//          prompt instead of Claude Code's)  --genre auto|none|<a folder in genres/> (new games;
//          auto: one cheap Haiku call picks it; edits reuse the game's GENRE file)
//          --tags <name>[,<name>…] (new games: the tags the player picked, a file each in tags/; one at most of 2d, 25d and
//          3d; not both cozy and hard, nor firstperson and thirdperson (both are 3D: never with 2d or 25d); edits reuse
//          the game's TAGS file)
//          --platform auto|phone|computer|fill (new games: the screens it is made for, rules/SCREEN_*.md; auto,
//          the default: one shape the agent picks, portrait first; edits reuse the game's PLATFORM file)
//          --steps 1|2|3 (new games: 2 = core, then polish; 3 = core with one level, then the
//          content, then polish; each a short fresh session. Default on Haiku: 3 for a big
//          request, else 2, sized by the same cheap call that picks the genre; else 1)
//          --bigger sonnet|opus|none (a change on haiku or sonnet: the next AI up the player's plan has, offered when the
//          size check stops a request too big for the picked one, tools/size-check.mjs; default: the next one up)
//          --budget <usd> (tests only: overrides the safety cap below; the server never passes it)
//          --dir <path> (the game folder instead of output/<game>; --game is then optional)
//          --images <dir> (the player's pictures for this message, 2026-11-04: <n>.<png|jpg|webp>, the picture itself,
//          and <n>.view.webp, what the AI sees, n from 1 in their order; the server makes the folder. Every session gets
//          them in its first message, with rules/PICTURES.md; the genre call and the size check get how many came)
//          --ask (the player's "Ask me first", 2026-11-04: before anything is built, one cheap call, tools/questions.mjs,
//          decides whether the request leaves a real gap and writes up to 3 questions; questions end the run with
//          asked: true and them as the answer; none: the build goes on, the call's cost (askCostUsd) in its charge)
//          --answered (the request ends with the player's answers to those questions: rules/ANSWERS.md)
//          --sized (a change answering questions on the same AI: the size check ran before the questions, not again)
//          --events (also print `@@event <json>` lines: started, progress in plain words (also
//          "Planning your change…" while the model thinks, tools/thinking.mjs), result;
//          read by the server, apps/server. The result carries costUsd = every attempt, and
//          chargeUsd = only the attempts in the game the player gets: what they are charged; and
//          the chat's 9 next-step ideas, tools/next-steps.mjs, whose cost the server adds to the charge, as it adds the
//          genre call's (classifyCostUsd), the size check's (sizeCheckCostUsd) and the public line's (pitchCostUsd,
//          tools/pitch.mjs: the game's PITCH, kept in its build commit); a change the size check stopped
//          ends with tooBig: true, the game untouched, and the check's message as the answer)
//          --early <dir> (a new game built in steps, with --events: when its core passed the check and a later step
//          will start, the core's files are copied there, tools/early.mjs, and `@@event {"type":"core"}` says so with
//          its commit and what it cost so far (iconUsd: the icon's calls that ended by then, apart: they are in the
//          key's meter already): the server lets the player play it while the rest is built. The result then says
//          coreOnly: true when no later step made it into the game, so it is the game they have already)
// Each game folder is its own git repo: every successful run is a commit, a failed one is
// rolled back, so a change can never leave the game broken.
// Auth: no ANTHROPIC_API_KEY → the Claude Code login on this PC (Luka's Max). AGENT_AUTH=api
// allows a key.
import { query } from '@anthropic-ai/claude-agent-sdk';
import { cpSync, existsSync, readFileSync, appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { thinkingLine } from './tools/thinking.mjs';
import { nextSteps } from './tools/next-steps.mjs';
import { BIGGER, NAMES, SIZED, sizeCheck } from './tools/size-check.mjs';
import { askQuestions } from './tools/questions.mjs';
import { finalCheck } from './tools/final-check.mjs';
import { lastCheck } from './tools/last-check.mjs';
import { NO_KILL } from './tools/no-kill.mjs';
import { NO_HOME_SEARCH } from './tools/no-home-search.mjs';
import { canStart, endInTime, fitsAgain } from './tools/time-left.mjs';
// The models and the isolation every session and call here uses (the game agent sees only its own 7 tools).
import { ISOLATED, MODELS } from './tools/isolated.mjs';
import { PITCH_OPTIONS, genreOf, makePitch, readPitch, savePitch } from './tools/pitch.mjs';
import { writeCard } from './tools/card-shot.mjs';
import { keepCore } from './tools/early.mjs';
import { ICON_DIR, dropIcon, fallbackCut, finishIcon, hasIconFile, hasIconScene, iconDecision, iconOnlyRequest, makeIcon, startIcon } from './tools/icon.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// The agent's shell commands may run 10 minutes (2026-12-04, docs/research/build-capacity-2026-11-07.md section 5, step 3):
// Claude Code's Bash tool stops waiting at 2 by default and leaves the command in the background, which cut every 3D
// check on the server loose. Set here, so every Claude Code session this process starts gets them whatever the
// runner's or the API's environment allow-lists pass.
process.env.BASH_DEFAULT_TIMEOUT_MS = '600000';
process.env.BASH_MAX_TIMEOUT_MS = '600000';
const DEFAULT_EFFORT = { haiku: 'medium', sonnet: 'medium', opus: 'medium' };
const GODOT = process.env.GODOT_EXE || 'C:/Users/lazar/Godot/4.7.2/Godot_v4.7.2-stable_win64.exe';
// Safety caps in API-price dollars (an estimate on Max, real money on the API).
const BUDGET = { new: { haiku: 0.5, sonnet: 2, opus: 4 }, edit: { haiku: 0.15, sonnet: 0.75, opus: 1.5 } };

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const flag = (name) => args.includes(`--${name}`);
const dirOpt = opt('dir');
const game = opt('game') || (dirOpt && basename(resolve(dirOpt)));
// --prompt-file: the live server's runner passes the prompt in a private file, not in argv (/proc/<pid>/cmdline is world-readable).
const prompt = opt('prompt') ?? (opt('prompt-file') ? readFileSync(opt('prompt-file'), 'utf8') : undefined);
const isEdit = flag('edit');
// --maintenance: TypePlay's own change to a player's game (the server's `admin run`): no player wrote it; the game is
// brought up to the current template (its TEMPLATE file, so the check holds it to every budget) and gets more room.
const maintenance = isEdit && flag('maintenance');
// The template generation games are made with now: 3 (2026-11-07) = fast games (2, rules/FAST.md) whose colours read
// (rules/BASE.md "Colours that read"): the check fails a washed-out or too-dark screen.
const TEMPLATE = 3;
// The player's pictures (--images): the AI's view of each goes into every session's first message, and its file's path,
// for the agent to copy into the game when the player asks for that (rules/PICTURES.md). Never in the game folder.
const imagesDir = opt('images') ? resolve(opt('images')) : null;
const pictures = (imagesDir ? readdirSync(imagesDir) : [])
  .flatMap((f) => {
    const m = /^(\d+)\.(png|jpg|webp)$/.exec(f);
    const view = m && join(imagesDir, `${m[1]}.view.webp`);
    return m && existsSync(view) ? [{ n: Number(m[1]), file: join(imagesDir, f).replaceAll('\\', '/'), view }] : [];
  })
  .sort((a, b) => a.n - b.n)
  .slice(0, 10)
  .map((p, i) => ({ ...p, n: i + 1 }));
// --deadline: when the server stops this run (ms since 1970), so a finished core isn't lost to a later step (tools/time-left.mjs).
const deadline = Number(opt('deadline')) || undefined;
// --early: where a first build's playable core is kept for the server (tools/early.mjs).
const earlyDir = !isEdit && flag('events') && opt('early') ? resolve(opt('early')) : null;
const playtest = flag('playtest');
const slim = flag('slim');
// Questions before the build (tools/questions.mjs): --ask may ask; --answered builds with the answers; never both.
const ask = flag('ask') && !flag('answered');
const answered = flag('answered');
let modelKey = opt('model', isEdit ? 'auto' : 'sonnet');
if (!game || !prompt) { console.error('need --game (or --dir) and --prompt'); process.exit(2); }
// The screens a game is made for (Luka, 10-25). One shape, scaled to fit any screen with bars around it: auto
// (the agent picks upright or wide, portrait first), phone (upright) or computer (wide), the last two picked by
// the player; or fill: the layout adapts to every shape. Every game gets the controls for touch, mouse and keys.
const PLATFORMS = ['auto', 'phone', 'computer', 'fill'];
if (!isEdit && !PLATFORMS.includes(opt('platform', 'auto'))) { console.error(`--platform: ${PLATFORMS.join(' | ')}`); process.exit(2); }
// Tags (Luka, 10-27): what the player picked beside the genre on /create, several at once (2d or 3d, retro, …). Each is
// a short rule file, tags/<name>.md, that the agent gets after the genre skill.
const TAGS = readdirSync(join(HERE, 'tags')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
const pickedTags = isEdit ? [] : [...new Set(opt('tags', '').split(',').map((t) => t.trim()).filter(Boolean))];
// Pairs that contradict each other: one of each at most (first-person and third-person are always 3D).
const EITHER = [['2d', '3d'], ['2d', '25d'], ['25d', '3d'], ['cozy', 'hard'], ['firstperson', 'thirdperson'], ['2d', 'firstperson'], ['25d', 'firstperson'], ['2d', 'thirdperson'], ['25d', 'thirdperson']];
if (pickedTags.some((t) => !TAGS.includes(t)) || EITHER.some((pair) => pair.every((t) => pickedTags.includes(t)))) {
  console.error(`--tags: any of ${TAGS.join(', ')}, comma-separated; not both of ${EITHER.map((p) => p.join(' and ')).join(', nor ')}`);
  process.exit(2);
}
// project.godot's window settings per platform, over the template's (portrait 720×1280, stretch aspect "keep").
// Fill: the short side is always 720 and the long side grows to the screen; it turns with the device.
const DISPLAY = {
  computer: { 'size/viewport_width': 1152, 'size/viewport_height': 648, 'handheld/orientation': 0 },
  fill: { 'size/viewport_width': 720, 'size/viewport_height': 720, 'stretch/aspect': '"expand"', 'handheld/orientation': 6 },
};
// The AI a size-check stop offers instead (none: the plan has no bigger one, as on Free).
const bigger = opt('bigger', BIGGER[modelKey] ?? 'none');
if (!['sonnet', 'opus', 'none'].includes(bigger)) { console.error('--bigger: sonnet | opus | none'); process.exit(2); }
if (process.env.ANTHROPIC_API_KEY && process.env.AGENT_AUTH !== 'api') {
  console.error('ANTHROPIC_API_KEY is set: unset it to run on Max, or set AGENT_AUTH=api.');
  process.exit(2);
}

// --events: the server (apps/server) shows these to the player while the game is built, so the
// progress lines are plain words: no file names, no code talk.
const emit = (e) => { if (flag('events')) console.log('@@event ' + JSON.stringify(e)); };
let lastProgress = '', lastProgressAt = 0; // the line the player sees, and when it last changed
const progress = (text) => { if (text && text !== lastProgress) { lastProgressAt = Date.now(); emit({ type: 'progress', text: (lastProgress = text) }); } };
function toolProgress(name, input = {}) {
  const file = String(input.file_path || '');
  const what = basename(file).replace(/\.[^.]*$/, '').replace(/[_\-.]+/g, ' ').trim().toLowerCase();
  if (name === 'Write' || name === 'Edit') {
    if (/NOTES\.md$/i.test(file)) return 'Taking notes';
    if (/project\.godot$/.test(file)) return 'Setting up the game';
    if (/[\\/]test[\\/]|_test\.(gd|tscn)$/.test(file)) return 'Writing a test';
    if (!what || what === 'main') return name === 'Write' ? 'Building the game' : 'Changing the game';
    return `${name === 'Write' ? 'Writing' : 'Changing'} the ${{ hud: 'score display', ui: 'buttons' }[what] || what}`;
  }
  if (name === 'Read' && imagesDir && file.replaceAll('\\', '/').startsWith(imagesDir.replaceAll('\\', '/'))) return 'Looking at your pictures';
  if (name === 'Read' && /\.png$/i.test(file)) return 'Looking at the game';
  if (name === 'Read' || name === 'Glob' || name === 'Grep') return 'Reading the game';
  if (name === 'TodoWrite') return 'Making a plan';
  if (name === 'Bash' && /check\.mjs/.test(input.command || '')) return 'Testing the game';
  if (name === 'Bash' && /assets\.mjs/.test(input.command || '')) return 'Picking 3D models';
  if (name === 'Bash' && /--headless|Godot_v\d/i.test(input.command || '')) return 'Running the game';
  return '';
}

const dir = dirOpt ? resolve(dirOpt) : join(HERE, 'output', game);
const git = (...a) => spawnSync('git', ['-c', 'user.name=game-agent', '-c', 'user.email=agent@local', ...a], { windowsHide: true, cwd: dir, encoding: 'utf8' });
if (isEdit) {
  if (!existsSync(join(dir, '.git'))) { console.error(`no game in ${dir}`); process.exit(2); }
} else {
  // An empty folder is fine: on the live server the runner makes it, owned by the run's own user.
  if (existsSync(dir) && readdirSync(dir).length) { console.error(`${dir} exists: pick another --game`); process.exit(2); }
  mkdirSync(dirname(dir), { recursive: true });
  cpSync(join(HERE, 'templates', 'blank'), dir, { recursive: true });
  appendFileSync(join(dir, '.gitignore'), '.godot/\nexport/\n.agent-log.jsonl\n');
  // The template is portrait and keeps its shape (stretch aspect "keep"); the folder keeps the platform in
  // PLATFORM, so every later edit (and the check's screenshots) follows the same screen rules.
  const display = DISPLAY[opt('platform', 'auto')];
  if (display) {
    let text = readFileSync(join(dir, 'project.godot'), 'utf8');
    for (const [key, value] of Object.entries(display)) text = text.replace(new RegExp(`^window/${key}=.*$`, 'm'), `window/${key}=${value}`);
    writeFileSync(join(dir, 'project.godot'), text);
  }
  writeFileSync(join(dir, 'PLATFORM'), opt('platform', 'auto') + '\n');
  // The template generation the game was made with (TEMPLATE above): 2 (2026-11-04) = fast games (rules/FAST.md): the
  // check requires its stress test and fails shader compiles after play starts; 3 (2026-11-07) also fails washed-out or
  // too-dark colours. Older games (no file, or a lower number) get those as warnings.
  writeFileSync(join(dir, 'TEMPLATE'), `${TEMPLATE}\n`);
  // The tags the same way, in TAGS (one line, as picked); no tags, no file.
  if (pickedTags.length) writeFileSync(join(dir, 'TAGS'), pickedTags.join(' ') + '\n');
  if (opt('seed')) cpSync(resolve(opt('seed')), dir, { recursive: true }); // ports and tests: files the game starts with (Builder only)
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'template');
}
// The game's public line as its last good version has it (PITCH, tools/pitch.mjs): read before any session runs, so a
// PITCH the build session wrote itself never counts; the closing call keeps or replaces this one.
const pitchBefore = readPitch(dir);
// The game's icon (tools/icon.mjs, 2026-12-04), decided the same way before any session runs: a new game gets one, a
// change keeps it unless it asks for a new icon (or there is none yet), a change of the game's look renders its icon scene
// again without AI. A message that asks only for a new icon (the game page's "New icon" button sends one) skips the
// builder: the check exports the game as it is and the icon step is the whole run.
const iconPlan = iconDecision({ isEdit, prompt, hasIcon: hasIconFile(dir), hasScene: hasIconScene(dir) });
const iconOnly = isEdit && iconOnlyRequest(prompt);
const ICON_MODEL = process.env.ICON_MODEL || 'haiku';
const ICON_EFFORT = process.env.ICON_EFFORT || 'low';
// TYPEPLAY_ICON=0 turns the step off (the wall-time measurement's "without" build).
const ICON_ON = process.env.TYPEPLAY_ICON !== '0';
// A new icon starts as soon as the session that made the game is done (a new game's core step, or the change), on a
// snapshot of the folder, so it runs beside the check, the later steps and the closing calls (tools/icon.mjs startIcon).
const EARLY_ICON = ICON_ON && !iconOnly && iconPlan === 'new';
let earlyIcon = null;
let earlyIconAt = 0;
let earlyIconUsd = 0; // its calls that have ended
// Games from before 10-25 have no PLATFORM file: their window stretches to any shape (rules/SCREEN_LEGACY.md).
const platformFile = join(dir, 'PLATFORM');
const savedPlatform = existsSync(platformFile) ? readFileSync(platformFile, 'utf8').trim() : '';
const platform = PLATFORMS.includes(savedPlatform) ? savedPlatform : 'legacy';
emit({ type: 'started', kind: isEdit ? 'edit' : 'new', model: modelKey, game });
progress(isEdit ? 'Reading your game' : 'Reading your idea');

// Genre skill: proven patterns for the game's genre (genres/<name>/GENRE.md). A new game gets
// its genre from one cheap Haiku call (or --genre); the game folder keeps it in GENRE, so
// every later edit gets the same skill. The same call says whether the request is big (levels
// with a menu, many features): big Haiku builds take 3 short steps instead of 2.
const GENRES = readdirSync(join(HERE, 'genres')).filter((g) => existsSync(join(HERE, 'genres', g, 'GENRE.md')));
// What each genre covers, from its skill's heading ("## Genre: puzzle (grid puzzles: …)").
const genreHint = (g) => readFileSync(join(HERE, 'genres', g, 'GENRE.md'), 'utf8').match(/^## Genre: (.*)$/m)?.[1] ?? g;
async function classify(request) {
  let answer = '', costUsd = 0;
  // The pictures aren't sent to this call: only how many came, so a short request that leans on them reads as such.
  const seen = pictures.length ? `\n(The player also attached ${pictures.length === 1 ? 'a picture' : `${pictures.length} pictures`} to it; you don't see ${pictures.length === 1 ? 'it' : 'them'}.)` : '';
  for await (const m of query({
    prompt: `A player asked for this game:\n"${request}"${seen}\n\nGenres:\n${GENRES.map((g) => `- ${g}: ${genreHint(g)}`).join('\n')}\n- none: anything else\n\n`
      + 'Size: "big" only if the request itself asks for several levels or a level map, or lists 4 or more separate features (such as several tower or piece types, upgrades, specials, saving progress, a shop, menus); otherwise "small", also for a short request in a complex genre.\n\n'
      + 'Answer with exactly two words: the genre, then the size. Example: "puzzle small".',
    options: { ...ISOLATED, model: MODELS.haiku, effort: 'low', tools: [], maxTurns: 1, systemPrompt: 'You classify game requests. Answer with two words.' },
  })) {
    if (m.type === 'result') { answer = (m.result || '').trim().toLowerCase(); costUsd = m.total_cost_usd ?? 0; }
  }
  const flat = answer.replace(/defense/g, 'defence').replace(/[^a-z]/g, '');
  return { genre: GENRES.find((g) => flat.includes(g)) || 'none', size: /\bbig\b/.test(answer) ? 'big' : 'small', answer, costUsd };
}
const genreFile = join(dir, 'GENRE');
let genre = opt('genre', 'auto');
// A new game's genre named here (the player's pick on /create) is the game's genre; the agent's own pick (auto) only
// helps, as the request wins over it.
const pickedGenre = !isEdit && !['auto', 'none'].includes(genre);
let size = 'small';
let classifyCostUsd = 0; // part of the charge, like every AI call the player causes
const route = modelKey === 'auto' ? 'haiku' : modelKey;
// The questions call (--ask): its result, and what it cost (part of the charge, as the genre call's).
let asked = null;
let askCostUsd = 0;
const askOptions = { ...ISOLATED, model: MODELS.haiku, effort: 'low', tools: [], maxTurns: 1 };
const logAsked = (a) => console.log(`questions: ${a.questions ? a.questions.items.map((q) => `${q.label}: ${q.text} [${q.options.join(' / ')}]`).join(' | ') : 'none'} ($${a.costUsd.toFixed(4)})`);
if (isEdit) genre = existsSync(genreFile) ? readFileSync(genreFile, 'utf8').trim() : 'none';
else {
  // Size matters only for Haiku's step count; skip the call when nothing needs it. A new game's questions go at the
  // same time (they see the player's picks, never the genre the call picks), so a clear idea waits for neither twice.
  const sizeIt = genre === 'auto' || (route === 'haiku' && !opt('steps'));
  const picks = { genre: pickedGenre ? genre : null, tags: pickedTags, platform: opt('platform', 'auto') };
  const [c, a] = await Promise.all([
    sizeIt ? classify(prompt) : null,
    ask ? askQuestions({ request: prompt, kind: 'new', picks, pictures, query, options: askOptions }) : null,
  ]);
  if (c) {
    if (genre === 'auto') genre = c.genre;
    size = c.size;
    classifyCostUsd = c.costUsd;
    console.log(`classified: "${c.answer}" ($${c.costUsd.toFixed(4)})`);
  }
  if (a) {
    asked = a;
    askCostUsd = a.costUsd;
    logAsked(a);
  }
  writeFileSync(genreFile, genre + '\n');
}
if (genre !== 'none') console.log(`genre skill: ${genre}`);
// A change follows the tags the game was made with (unknown words in the file are skipped).
const tagsFile = join(dir, 'TAGS');
const tags = isEdit ? (existsSync(tagsFile) ? readFileSync(tagsFile, 'utf8').split(/\s+/).filter((t) => TAGS.includes(t)) : []) : pickedTags;
if (tags.length) console.log(`tags: ${tags.join(', ')}`);

// The run's record: runs.jsonl (AGENT_LOG_DIR: on the live server this package is read-only; the runner collects the
// file) and the result event the server reads.
const report = (record, refused = false) => {
  appendFileSync(join(process.env.AGENT_LOG_DIR || HERE, 'runs.jsonl'), JSON.stringify(record) + '\n');
  emit({ type: 'result', ...record, refused });
};
const recordBase = () => ({
  date: new Date().toISOString(), game, kind: isEdit ? 'edit' : 'new', prompt, route: modelKey === 'auto' ? `auto→${route}` : route,
  genre, tags, size, platform, playtest, slim, images: pictures.length, ...(ask ? { ask } : {}), ...(answered ? { answered } : {}),
});

// The size check (tools/size-check.mjs): a change on Fast or Smart too big for it stops here, before anything in the
// game folder changes; Best (and the CLI's auto, which moves to Sonnet itself) is not checked, nor a change answering
// questions on the same AI (--sized: it was checked before them). A change's questions (--ask) go at the same time; the
// size check's stop wins over them (no questions about a request too big to build anyway).
let sized = null;
const checkSize = isEdit && SIZED.includes(modelKey) && !flag('sized') && !maintenance; // TypePlay's own change is never stopped as too big
if (isEdit && (checkSize || ask)) {
  const notesFile = join(dir, 'NOTES.md');
  const [s, a] = await Promise.all([
    checkSize
      ? sizeCheck({ request: prompt, key: modelKey, bigger: bigger === 'none' ? null : bigger, images: pictures.length, query, options: askOptions })
      : null,
    ask
      ? askQuestions({ request: prompt, kind: 'edit', notes: existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : '', pictures, query, options: askOptions })
      : null,
  ]);
  sized = s;
  if (sized) console.log(`size check for ${NAMES[modelKey]}: ${sized.fits ? 'fits' : 'too big'} (${sized.jobs.map((j) => `${j.kind}: ${j.what}`).join(' | ') || 'no jobs read'}), $${sized.costUsd.toFixed(4)}`);
  if (a) {
    asked = a;
    askCostUsd = a.costUsd;
    logAsked(a);
  }
}
const sizeCheckCostUsd = sized?.costUsd ?? 0;
const sizeRecord = sized && { fits: sized.fits, jobs: sized.jobs.map((j) => `${j.kind}: ${j.what}`) };
const stopped = { steps: 0, ok: false, messageCostUsd: 0, suggestions: [], suggestionsCostUsd: 0, costUsd: 0, chargeUsd: 0, minutes: 0, attempts: [] };
if (sized && !sized.fits) {
  // Nothing was built: no attempts, no rewrite, no ideas. The player is charged the check alone (the server), and the
  // questions call that went beside it.
  report({
    ...recordBase(), ...stopped, tooBig: true, bigger, playerMessage: sized.reply,
    classifyCostUsd: 0, sizeCheckCostUsd: +sizeCheckCostUsd.toFixed(4), askCostUsd: +askCostUsd.toFixed(4), sizeCheck: sizeRecord,
  });
  console.log(`\n--- shown to the player ---\n${sized.reply}\n`);
  console.log(`--- STOPPED, too big for ${NAMES[modelKey]}: the game is unchanged; the check cost ~$${(sizeCheckCostUsd + askCostUsd).toFixed(4)}`);
  await new Promise((done) => process.stdout.write('', done)); // the result line out through the pipe first
  process.exit(0);
}
if (asked?.questions) {
  // Questions before the build: nothing was built (a change's folder is untouched; a new game's holds the template the
  // server clears). The answer is the questions; the player is charged the calls that ran (the server).
  report({
    ...recordBase(), ...stopped, asked: true, questions: asked.questions, playerMessage: asked.questions.intro,
    classifyCostUsd: +classifyCostUsd.toFixed(4), sizeCheckCostUsd: +sizeCheckCostUsd.toFixed(4), askCostUsd: +askCostUsd.toFixed(4), sizeCheck: sizeRecord,
  });
  console.log(`\n--- shown to the player ---\n${asked.questions.intro}\n${asked.questions.items.map((q) => `${q.text} ${q.options.join(' / ')} / ${asked.questions.decide}`).join('\n')}\n`);
  console.log(`--- ASKED FIRST: nothing built; the calls cost ~$${(classifyCostUsd + sizeCheckCostUsd + askCostUsd).toFixed(4)}`);
  await new Promise((done) => process.stdout.write('', done));
  process.exit(0);
}

// Every game gets the current feature-test helper on every run (older games and forks may
// predate it or carry an older version; the agent is told not to change it).
const helpers = join(dir, 'test', 'helpers.gd');
mkdirSync(dirname(helpers), { recursive: true });
cpSync(join(HERE, 'templates', 'blank', 'test', 'helpers.gd'), helpers);
// The same for the game helpers in lib/ (shared looks, warm-up: rules/FAST.md): every game gets the current ones, so
// an older game can use them in its next change.
mkdirSync(join(dir, 'lib'), { recursive: true });
for (const f of readdirSync(join(HERE, 'templates', 'blank', 'lib'))) cpSync(join(HERE, 'templates', 'blank', 'lib', f), join(dir, 'lib', f));
// A maintenance change (TypePlay's, --maintenance) lifts the game to the current template generation first: the check then
// holds it to every budget and the colours, as a new game. A failed attempt's rollback takes the file back out.
if (maintenance && !iconOnly) writeFileSync(join(dir, 'TEMPLATE'), `${TEMPLATE}\n`);
// At most 3 catch-up physics steps a frame (Godot's default is 8): a late frame then turns into a moment of slow motion,
// not a slide show (docs/research/game-performance-2026-11-01.md, 2b). Older games get the line on their next run.
{
  const projectFile = join(dir, 'project.godot');
  const text = existsSync(projectFile) ? readFileSync(projectFile, 'utf8') : '';
  if (text && !/^common\/max_physics_steps_per_frame\s*=/m.test(text)) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const line = 'common/max_physics_steps_per_frame=3';
    writeFileSync(projectFile, /^\[physics\]\s*$/m.test(text)
      ? text.replace(/^\[physics\]\s*$/m, (m) => `${m}${eol}${eol}${line}`)
      : `${text.replace(/\s*$/, '')}${eol}${eol}[physics]${eol}${eol}${line}${eol}`);
  }
}

const checkPath = join(HERE, 'tools', 'check.mjs').replaceAll('\\', '/');
const assetsPath = join(HERE, 'tools', 'assets.mjs').replaceAll('\\', '/'); // the 3D model library
const read = (f) => readFileSync(join(HERE, 'rules', f), 'utf8');
// A change to a one-shape game may be the player asking for it to fit other screens too (the game page's
// "Made for phones" hint fills that request in): the edit then also gets the way to switch, and the fill rules.
const screen = read(`SCREEN_${platform.toUpperCase()}.md`).trimEnd()
  + (isEdit && ['auto', 'phone', 'computer'].includes(platform) ? `\n${read('SCREEN_SWITCH.md').trimEnd()}\n${read('SCREEN_FILL.md').trimEnd()}` : '');
const rules = [
  read('BASE.md').replace('{SCREEN}', () => screen).replace('{PLAYTEST}', playtest ? read('PLAYTEST.md') : ''),
  // A developer PC only: a build searched the whole user folder for it (2026-12-27, tools/no-home-search.mjs)
  ...(process.env.TYPEPLAY_SERVER === '1' ? [] : ['\nGodot, if you need to run it yourself, is `{GODOT}`. Never search the disk for it.\n']),
  read('GOTCHAS.md'),
  read('FAST.md'),
  genre !== 'none' && GENRES.includes(genre)
    ? (pickedGenre
      // Picked by the player on /create (10-27): the game is this genre, with their idea inside it.
      ? '\n**The player picked this genre for the game: make it one, with their idea inside it.** Their own words win over the genre defaults below (theme, characters, extra features), never over the genre itself.\n'
      : "\n**The player's request always wins over the genre defaults below.** If they ask for something different, or this genre doesn't fit what they asked for, do what they asked.\n")
      + readFileSync(join(HERE, 'genres', genre, 'GENRE.md'), 'utf8')
    : '',
  // The player chose these on purpose: they win over the genre's defaults, and the game is all of them at once.
  tags.length
    ? `\n**The player picked ${tags.length === 1 ? 'this tag' : 'these tags'} for the game: make it ${tags.length === 1 ? 'so' : 'all of them at once'}.** A tag wins over the genre defaults above; where the player's own words ask for something more specific, follow the words and keep the tag.\n`
      + tags.map((t) => readFileSync(join(HERE, 'tags', `${t}.md`), 'utf8').trimEnd()).join('\n\n') + '\n'
    : '',
  isEdit ? read('EDIT.md') : '',
  maintenance ? read('MAINTENANCE.md') : '',
  // The player's pictures: references by default, the game's art only when asked (new games and changes, every AI).
  pictures.length ? read('PICTURES.md') : '',
  // The player's answers to the questions asked before this build: how to read them, You decide included.
  answered ? read('ANSWERS.md') : '',
].join('\n').replaceAll('{CHECK}', checkPath).replaceAll('{ASSETS}', assetsPath).replaceAll('{GODOT}', GODOT);

// The agent's last message, rewritten for a player who isn't a developer: rules alone don't
// stop "the automatic check passed" or "untested on a phone". One cheap Haiku call, no tools.
// A new game built in two steps passes both replies: the polish reply alone reads like an edit
// ("Your bird now squishes…") when the player has never seen the game.
async function playerMessage(request, reply, { isNew = false } = {}) {
  if (!reply.trim()) return { text: '', costUsd: 0 };
  let text = reply, costUsd = 0;
  // What the builder picked for a point the player left open (or answered "You decide" to) stays, in a few words.
  const what = isNew
    ? 'This is a brand-new game the player has not seen yet: describe the game as a whole (not as changes), how to play (controls), and what the builder picked for anything the player left open, if it says'
    : 'what was changed, how to play (controls), and what the builder picked for anything the player left open, if it says';
  try {
    for await (const m of query({
      prompt: `Player's request: "${request}"\n\nMessage from the game builder:\n${reply}\n\nRewrite the message for the player, who is not a developer: ${what}, in 2-4 short friendly sentences, in the language of the request (never mention the language). Leave out anything about tests, checks, bots, screenshots, files, code, notes, memory, servers, or what wasn't verified (on phones or anywhere). If something the player asked for couldn't be done, say so simply. Reply with the message only.`,
      options: { ...ISOLATED, model: MODELS.haiku, effort: 'low', tools: [], maxTurns: 1, systemPrompt: 'You rewrite messages for players of a game-making app. Reply with the rewritten message only.' },
    })) {
      if (m.type === 'result') {
        if (m.subtype === 'success' && m.result?.trim()) text = m.result.trim();
        costUsd = m.total_cost_usd ?? 0;
      }
    }
  } catch (e) {
    // The SDK can throw here too (a session limit on Max, 2026-10-18): the builder's own words
    // are better than losing the whole run's record after the game was built.
    console.log(`[player message not rewritten] ${String(e?.message || e).split('\n')[0].slice(0, 120)}`);
  }
  return { text, costUsd };
}

const log = join(dir, '.agent-log.jsonl');
/**
 * A session's first message. With pictures, the Agent SDK's streaming input (one user message): a line saying they came,
 * then each picture (the AI's view, WebP) after a line naming it and its file, then the request; images before the text
 * they go with, as the API advises. Without, the request alone, as before. Made anew for every session (a stream is read once).
 */
function firstMessage(request) {
  if (!pictures.length) return request;
  const content = [{ type: 'text', text: `The player attached ${pictures.length === 1 ? 'a picture' : `${pictures.length} pictures`} to this message (see "The player's pictures").` }];
  for (const p of pictures) {
    content.push({ type: 'text', text: `Picture ${p.n} (its file, to copy into the game only if the player asks for that: ${p.file})` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/webp', data: readFileSync(p.view).toString('base64') } });
  }
  content.push({ type: 'text', text: request });
  return (async function* () {
    yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content } };
  })();
}
// One agent session. `extra` adds rules for this session only (the build steps); `inTime`: a step after the core, ended
// (its check too) while there is time to close the build.
async function attempt(key, { request = prompt, extra = '', label = '', inTime = false } = {}) {
  const step = endInTime(inTime ? deadline : undefined);
  const model = MODELS[key];
  const effort = opt('effort', DEFAULT_EFFORT[key]);
  const t0 = Date.now();
  const elapsed = () => `${((Date.now() - t0) / 60000).toFixed(1)}m`;
  const sessionRules = rules + (extra ? '\n' + extra : '');
  console.log(`\n${isEdit ? 'EDIT' : 'NEW'}${label ? ` ${label}` : ''} ${game} on ${model} (effort ${effort}${playtest ? ', play-test' : ''}${slim ? ', slim' : ''}${pictures.length ? `, ${pictures.length} picture(s)` : ''})\n> ${request}\n`);
  progress(label ? label.replace(/^step (\d)\/(\d) (\w+)$/, (_, a, b, w) => `Step ${a} of ${b}: ${{ core: 'the playable game', content: 'levels and extras' }[w] || w}`)
    : isEdit ? 'Making your change' : 'Building your game');
  let result, failure = '', refused = false;
  // The model's silent thinking (10-13 min on a big Opus build, 40-80 s in a Haiku edit) is only a
  // stream of `thinking_tokens` events, so the progress line would sit on the last tool's words and the
  // chat would look stuck: tools/thinking.mjs words it ("Planning your game…", then "Still planning…").
  const thinking = { since: 0 };
  const own = lastCheck({ dir, checkPath }); // the agent's last check, when nothing changed after it
  try {
  for await (const msg of query({
    prompt: firstMessage(request),
    options: {
      cwd: dir, model, effort,
      systemPrompt: slim ? sessionRules : { type: 'preset', preset: 'claude_code', append: sessionRules },
      ...ISOLATED,
      permissionMode: 'bypassPermissions',
      // On a developer PC: never end other work's processes, never search the whole user folder (Luka's phone is in it)
      hooks: { PreToolUse: [...NO_KILL.PreToolUse, ...NO_HOME_SEARCH.PreToolUse] },
      // The SDK's own way to start Claude Code, with the process known to `step`.
      ...(inTime && deadline && { spawnClaudeCodeProcess: ({ command, args: a, cwd, env, signal }) => step.watch(spawn(command, a, { cwd, env, signal, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })) }),
      // --max-turns: the Builder's ports only. A maintenance change reworks a whole game: a new game's room, twice.
      maxTurns: Number(opt('max-turns')) || (maintenance ? 150 : key === 'haiku' ? 50 : 60),
      maxBudgetUsd: Number(opt('budget', maintenance ? BUDGET.new[key] * 2 : BUDGET[isEdit ? 'edit' : 'new'][key])),
    },
  })) {
    appendFileSync(log, JSON.stringify(msg) + '\n');
    own.see(msg);
    if (msg.type === 'system' && msg.subtype === 'thinking_tokens') {
      const line = thinkingLine(thinking, Date.now(), isEdit, { text: lastProgress, since: lastProgressAt });
      if (line) { console.log(`[${elapsed()}] ${line}`); progress(line); }
    } else if (msg.type === 'assistant' || msg.type === 'user') thinking.since = 0; // a tool line or text takes over
    if (msg.type === 'assistant') {
      for (const b of msg.message.content) {
        if (b.type === 'text' && b.text.trim()) console.log(`[${elapsed()}] ${b.text.trim().split('\n')[0].slice(0, 160)}`);
        else if (b.type === 'tool_use') {
          const i = b.input || {};
          console.log(`[${elapsed()}]   → ${b.name} ${String(i.file_path || i.command || i.pattern || '').replaceAll(dir.replaceAll('\\', '/'), '.').slice(0, 110)}`);
          progress(toolProgress(b.name, i));
        }
      }
    } else if (msg.type === 'result') result = msg;
    else if (msg.type === 'system' && msg.subtype === 'model_refusal_no_fallback') refused = true;
  }
  } catch (e) {
    // The SDK throws when a session hits its turn limit or crashes: treat it as a failed
    // attempt (the caller rolls back) instead of dying with the game half-changed.
    failure = step.over ? 'out of time' : String(e?.message || e).split('\n')[0].slice(0, 200);
    console.log(`\n[session ended early] ${failure}`);
    // Its Claude Code was killed outright (SIGKILL: on the server only the kernel's OOM killer sends one; our Stop ends
    // this process first): not the game's failure. End this process the same way, so the runner sees the job killed and
    // the API puts the build back at the front of the line once, uncharged (apps/server runs.service `retry`).
    if (/SIGKILL|signal 9\b|code 137\b/.test(failure)) process.kill(process.pid, 'SIGKILL');
  }
  if (EARLY_ICON && !earlyIcon && result?.subtype === 'success') {
    earlyIconAt = Date.now();
    earlyIcon = startIcon({ dir, query, model: ICON_MODEL, effort: ICON_EFFORT, onCost: (usd) => { earlyIconUsd = usd; } });
  }
  progress('Testing the game');
  // Run without blocking this process, so an icon started above goes on beside the check. Repeated once after a lone
  // browser engine crash (tools/final-check.mjs).
  const passed = !step.over && result?.subtype === 'success' ? own.passed() : null;
  if (passed) console.log("\n[check] the agent's last check passed and nothing changed since: not run again");
  const check = passed ? { status: 0, stdout: passed } : step.over ? { status: 1, stdout: '' } : await finalCheck(() => new Promise((done) => {
    let stdout = '';
    const child = step.watch(spawn('node', [checkPath], { windowsHide: true, cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] }));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (stdout += d));
    child.on('close', (status) => done({ status, stdout }));
    child.on('error', () => done({ status: 1, stdout }));
  }), { again: result?.subtype === 'success', fits: (ms) => fitsAgain(deadline, ms) });
  step.done();
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0 };
  for (const u of Object.values(result?.modelUsage || {})) {
    tokens.input += u.inputTokens; tokens.output += u.outputTokens; tokens.thinking += u.thinkingTokens || 0;
    tokens.cacheRead += u.cacheReadInputTokens; tokens.cacheWrite += u.cacheCreationInputTokens;
  }
  return {
    step: label || undefined, model, effort, minutes: +((Date.now() - t0) / 60000).toFixed(1), turns: result?.num_turns,
    costUsd: +(result?.total_cost_usd ?? 0).toFixed(3), tokens, agentStatus: result?.subtype ?? `error: ${failure}`,
    ok: check.status === 0 && result?.subtype === 'success', reply: result?.result ?? '', checkOutput: check.stdout,
    refused: refused || result?.stop_reason === 'refusal', checkReused: !!passed,
  };
}

// Before the folder goes back to the last good version, a failed attempt's files are kept as one
// commit on the branch `failed` (only the latest): a session cut off by a usage limit lost 19 min
// of a big port on 10-21. HEAD and its history never include it.
const rollback = () => {
  git('add', '-A');
  if (git('commit', '-qm', 'failed attempt (kept for recovery)').status === 0) {
    git('branch', '-f', 'failed', 'HEAD');
    git('reset', '-q', '--hard', 'HEAD~1');
  }
  git('reset', '-q', '--hard'); git('clean', '-qfd');
};
const commit = (msg) => { git('add', '-A'); git('commit', '-qm', msg.slice(0, 72)); };
// New games on Haiku are built in short sessions so no conversation grows past Haiku's
// 100K-token price step: core then polish, or for a big request core (one level), content,
// polish (2026-10-17: a big match-3 core used 47 of 50 turns, 18 of 21 calls in the 5× tier).
// Each step after the core that fails is rolled back to the last good version and the build
// goes on. --steps 1|2|3 overrides.
const steps = isEdit ? 1 : Number(opt('steps', route === 'haiku' ? (size === 'big' ? 3 : 2) : 1));
const PLAN = { 2: ['core', 'polish'], 3: ['core', 'content', 'polish'] }[steps];
const CORE_SCOPE = {
  2: ['', 'a short "Polish ideas" list for step 2'],
  3: ['\nThis is a big request, built in 3 sessions: make ONE level (or the first stretch) fully playable, with the first one or two of each kind of thing (tower types, enemies, specials, cars) working, and keep levels and types as plain data in one script so the rest slots in. Step 2 adds the rest of the content, step 3 the polish.\n',
    'a "Still to do" list (everything the player asked for that isn\'t built yet) and a short "Polish ideas" list'],
}[steps];
const stepRules = (name) => {
  if (name === 'core') return read('STEP_CORE.md').replace('{SCOPE}', CORE_SCOPE[0]).replace('{NEXT}', CORE_SCOPE[1]).replaceAll('{STEPS}', steps);
  return read(name === 'content' ? 'STEP_CONTENT.md' : 'STEP_POLISH.md').replaceAll('{STEPS}', steps);
};
const STEP_REQUEST = {
  content: `Add the rest of the content to the game the player asked for: "${prompt}"`,
  polish: `Polish the game the player asked for: "${prompt}"`,
};
// The core is a game already: the server lets the player play it while the later steps go on. Only when one will start.
let coreCommit = '';
async function offerCore(a) {
  if (!earlyDir || !canStart(deadline)) return;
  await writeCard(dir, { genre: genreOf(dir) || genre });
  if (!keepCore(dir, earlyDir)) return;
  coreCommit = git('rev-parse', 'HEAD').stdout.trim();
  emit({ type: 'core', commit: coreCommit, costUsd: +(a.costUsd + classifyCostUsd + askCostUsd).toFixed(4), iconUsd: +earlyIconUsd.toFixed(4), minutes: a.minutes });
}
const attempts = [];
let final;
if (iconOnly) {
  const check = spawnSync('node', [checkPath, '--icon-only'], { windowsHide: true, cwd: dir, encoding: 'utf8' });
  final = { model: 'none', effort: '', ok: check.status === 0, minutes: 0, turns: 0, costUsd: 0, tokens: {}, reply: 'Made a new icon for the game.', checkOutput: check.stdout };
  attempts.push(final);
} else if (PLAN) {
  for (const [i, name] of PLAN.entries()) {
    if (i > 0 && !canStart(deadline)) {
      console.log(`\nToo little time left for the ${name} step; kept the last working version.`);
      break;
    }
    const a = await attempt(route, { request: STEP_REQUEST[name] || prompt, extra: stepRules(name), label: `step ${i + 1}/${steps} ${name}`, inTime: i > 0 });
    attempts.push(a);
    if (a.ok) { commit(`new (${name}): ${prompt}`); final = a; if (i === 0) await offerCore(a); continue; }
    rollback(); // back to the last good version
    if (i === 0) { final = a; break; } // no playable core: the build failed
    console.log(`\nThe ${name} step did not pass; kept the last working version.`);
  }
} else {
  attempts.push(await attempt(route));
  if (!attempts[0].ok) {
    rollback(); // back to the last good version
    if (modelKey === 'auto' && route === 'haiku') {
      console.log('\nHaiku\'s change did not pass; rolled back, retrying on Sonnet.');
      attempts.push(await attempt('sonnet'));
      if (!attempts[1].ok) rollback();
    }
  }
  final = attempts.at(-1);
  if (final.ok) commit(`${isEdit ? 'edit' : 'new'}: ${prompt}`);
}
progress('Almost done');
// A new game built in steps: the core reply says what the game is, the later ones what was added.
const builderReply = PLAN && final.ok
  ? attempts.filter((a) => a.ok).map((a) => a.reply).join('\n\n')
  : final.reply;
// The asset capture (tools/capture.mjs, 2026-11-04): the art and sounds the game made in code, and a still of each 3D
// model, as files for the game page's Assets tab, from the version the player gets. ~15-20 s of Godot and the hidden
// browser, run beside the two closing AI calls (network time), so the build ends only a few seconds later. It never
// fails the build; its line goes in the log.
function captureAssets() {
  return new Promise((done) => {
    const t = Date.now();
    let out = '';
    const child = spawn('node', [join(HERE, 'tools', 'capture.mjs')], { windowsHide: true, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const kill = setTimeout(() => child.kill(), 200_000);
    const end = () => {
      clearTimeout(kill);
      const line = out.split(/\r?\n/).find((l) => l.startsWith('CAPTURE:')) ?? `CAPTURE: no result (${out.trim().split(/\r?\n/).at(-1)?.slice(0, 160) || 'no output'})`;
      done({ line, seconds: +((Date.now() - t) / 1000).toFixed(1) });
    };
    child.on('close', end);
    child.on('error', end);
  });
}
// The icon (tools/icon.mjs): the early one brought in (rendered again only if the game's look changed meanwhile), or made
// now (a run with no early start: an icon-only message, a look change, a game's first icon at a change); when no code-made
// icon came out, the best square of the check's pictures of play, so every built game has one.
async function iconStep() {
  if (!ICON_ON) return null;
  const t = Date.now();
  let r = earlyIcon
    ? await finishIcon({ dir, early: await earlyIcon })
    : await makeIcon({ dir, decision: iconOnly ? 'new' : iconPlan, query, model: ICON_MODEL, effort: ICON_EFFORT });
  if (!iconOnly && !hasIconFile(dir) && (await fallbackCut(dir))) r = { ...r, action: 'cut', why: r.why || 'no code-made icon', changed: true };
  // waitedSeconds: how long the build's end waited on the icon after its closing calls began (the wall-time cost).
  return { ...r, waitedSeconds: +((Date.now() - t) / 1000).toFixed(1), earlySeconds: earlyIconAt ? +((Date.now() - earlyIconAt) / 1000).toFixed(1) : 0 };
}
// Beside it, the chat's 9 next-step ideas and the game's public line (tools/pitch.mjs: from NOTES.md, never the prompt):
// only when the game changed; both part of the answer's charge (below).
const [message, next, captured, pitched, iconed] = await Promise.all([
  playerMessage(prompt, builderReply, { isNew: !isEdit }),
  final.ok
    ? nextSteps({ dir, reply: final.reply, query, options: { ...ISOLATED, model: MODELS.haiku, effort: 'low', tools: [], maxTurns: 1, systemPrompt: 'You suggest the next small change for a game a player is making by chat. Reply with a JSON array of strings only.' } })
    : { list: [], costUsd: 0 },
  final.ok ? captureAssets() : null,
  final.ok ? makePitch({ dir, current: pitchBefore, query, options: PITCH_OPTIONS }) : null,
  final.ok ? iconStep() : (earlyIcon?.then(dropIcon), null),
]);
if (captured) console.log(`${captured.line} (${captured.seconds} s with its start)`);
// The gallery card's picture of play (tools/card-shot.mjs): the check's best play picture cut to the card, ~1 s.
if (final.ok) {
  const card = await writeCard(dir, { genre: genreOf(dir) || genre });
  if (card) console.log(`card: ${card.moment}${card.wide ? ', wide' : ''}`);
}
// PITCH and the icon below join the build's own commit. Except the core's, when the server has it (offerCore): its version
// points to that commit, which an amend would leave without a name, so they get one after it.
const joinBuild = () => git('commit', ...(coreCommit && git('rev-parse', 'HEAD').stdout.trim() === coreCommit ? ['-qm', `new (closing): ${prompt}`.slice(0, 72)] : ['-q', '--amend', '--no-edit'])).status === 0;
if (pitched) {
  console.log(`pitch: ${pitched.action}${pitched.why ? ` (${pitched.why})` : ''}, $${pitched.costUsd.toFixed(4)}, ${pitched.seconds} s, ${pitched.tokens.input + pitched.tokens.cacheRead + pitched.tokens.cacheWrite} in / ${pitched.tokens.output} out: ${pitched.pitch ? `"${pitched.pitch}"` : '(none)'}${pitched.action === 'rejected' ? ` [answer: "${pitched.answer}"]` : ''}`);
  // PITCH goes into the build's own commit (it travels with the version, a fork and a download, as GENRE does). The
  // capture beside it was stamped with that commit, and the server takes the capture only at the commit the folder is at:
  // the stamp moves with the amend (PITCH changes nothing the capture saw).
  if (savePitch(dir, pitched.pitch)) {
    const before = git('rev-parse', 'HEAD').stdout.trim();
    git('add', '--all', '--', 'PITCH');
    if (joinBuild()) {
      const after = git('rev-parse', 'HEAD').stdout.trim();
      const stamp = join(dir, 'export', 'assets', 'captured.json');
      try {
        const json = JSON.parse(readFileSync(stamp, 'utf8'));
        if (json.commit === before) writeFileSync(stamp, JSON.stringify({ ...json, commit: after }, null, 1) + '\n');
      } catch { /* no capture: nothing to move */ }
    }
  }
}
// The icon (meta/ICON.png and its scene in icon/) goes into the build's own commit the same way, the capture's stamp moved
// along; an icon-only message makes a commit of its own (its version is the same game with a new icon).
if (iconed) {
  console.log(`icon: ${iconed.action}${iconed.why ? ` (${iconed.why})` : ''}, $${(iconed.costUsd ?? 0).toFixed(4)}, ${iconed.seconds ?? 0} s (render ${iconed.renderSeconds ?? 0} s), ${iconed.calls ?? 0} call(s), early ${earlyIconAt ? 'yes' : 'no'}${iconed.rerendered ? `, rendered again at the end (${iconed.rerendered})` : ''}, the end waited ${iconed.waitedSeconds} s`);
  git('add', '--all', '--', 'meta', ICON_DIR);
  const staged = git('diff', '--cached', '--quiet').status === 1;
  if (iconOnly) {
    if (!staged || git('commit', '-qm', `icon: ${prompt}`.slice(0, 72)).status !== 0) {
      final.ok = false;
      message.text = "The new icon didn't come out this time, so the game keeps the icon it has. Try again in a moment.";
    }
  } else if (staged) {
    const before = git('rev-parse', 'HEAD').stdout.trim();
    if (joinBuild()) {
      const after = git('rev-parse', 'HEAD').stdout.trim();
      const stamp = join(dir, 'export', 'assets', 'captured.json');
      try {
        const json = JSON.parse(readFileSync(stamp, 'utf8'));
        if (json.commit === before) writeFileSync(stamp, JSON.stringify({ ...json, commit: after }, null, 1) + '\n');
      } catch { /* no capture: nothing to move */ }
    }
  }
}

// costUsd is the agent's work only (every attempt, for our own accounting); the player-message
// rewrite (messageCostUsd), the next-step ideas (suggestionsCostUsd), the public line (pitchCostUsd), the genre call
// (classifyCostUsd) and the size check (sizeCheckCostUsd) are kept apart, and the server adds them to the charge (Luka,
// 10-24: every AI cost a player causes is theirs). chargeUsd is the agent's part of it: only the attempts
// that are in the game they receive (a step or a Haiku try that failed the check and was rolled back costs
// them nothing, as docs/pricing.md promises); 0 when the run failed.
const record = {
  ...recordBase(), steps, ok: final.ok, playerMessage: message.text, messageCostUsd: +message.costUsd.toFixed(4),
  suggestions: next.list, suggestionsCostUsd: +next.costUsd.toFixed(4),
  // The public line (PITCH): what the game has now, what the call did, and its cost (part of the charge, as the ideas).
  ...(pitched && { pitch: pitched.pitch || null, pitchAction: pitched.action, pitchCostUsd: +pitched.costUsd.toFixed(4), pitchSeconds: pitched.seconds, pitchTokens: pitched.tokens }),
  classifyCostUsd: +classifyCostUsd.toFixed(4), sizeCheckCostUsd: +sizeCheckCostUsd.toFixed(4), sizeCheck: sizeRecord,
  ...(ask ? { askCostUsd: +askCostUsd.toFixed(4) } : {}),
  costUsd: +attempts.reduce((s, a) => s + a.costUsd, 0).toFixed(3),
  chargeUsd: final.ok ? +attempts.filter((a) => a.ok).reduce((s, a) => s + a.costUsd, 0).toFixed(3) : 0,
  minutes: +attempts.reduce((s, a) => s + a.minutes, 0).toFixed(1),
  attempts: attempts.map(({ reply, checkOutput, ...a }) => a),
  // The player has the core already (offerCore): whether the end is that same game, or a better one to offer.
  ...(coreCommit && { coreOnly: attempts.filter((a) => a.ok).length === 1 }),
  ...(captured && { captureSeconds: captured.seconds }),
  // The icon: what the step did and its cost (part of the charge, as the public line's).
  ...(iconed && { icon: iconed.action, iconOnly, iconEarly: !!earlyIconAt, iconCostUsd: +(iconed.costUsd ?? 0).toFixed(4), iconSeconds: iconed.seconds, iconRenderSeconds: iconed.renderSeconds, iconWaitedSeconds: iconed.waitedSeconds, iconTokens: iconed.tokens }),
};
report(record, !record.ok && attempts.some((a) => a.refused));

// The last check's own lines (its verdict, speed, freezes, colours) in the run's log: what the game was measured at.
if (final.checkOutput) console.log(`\n--- last check ---\n${final.checkOutput.split('\n').filter((l) => !/^screenshot |^Open the screenshots/.test(l)).join('\n').trim()}\n`);
console.log(`\n--- agent's own reply ---\n${final.reply || '(none)'}\n`);
console.log(`--- shown to the player ($${message.costUsd.toFixed(4)}) ---\n${message.text || '(none)'}\n`);
if (next.list.length) console.log(`--- next steps ($${next.costUsd.toFixed(4)}) ---\n${next.list.join(' | ')}\n`);
console.log(`--- ${record.ok ? 'OK' : 'FAILED (rolled back)'}: ${record.minutes} min, ~$${record.costUsd} at API prices (player pays $${record.chargeUsd}), route ${record.route}`);
for (const a of attempts) console.log(`    ${a.step ? a.step + ' ' : ''}${a.model} ${a.effort}: ${a.ok ? 'ok' : 'failed'}, ${a.minutes} min, ${a.turns} turns, $${a.costUsd}, ${JSON.stringify(a.tokens)}`);
if (!final.ok) console.log(final.checkOutput);
console.log(`play: node tools/serve.mjs ${dirOpt ? dir : `output/${game}`}`);
