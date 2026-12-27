# The pipeline, measured on the night of 2026-12-27: what to improve next

Where the numbers come from: 19-20 saved live sessions (10-27 to 12-26), 277 local runs, `packages/agent/runs.jsonl`,
`learn/errors.jsonl`, and tonight's messages (`data/night-2026-12-27/*-messages.md`). $ are API prices. What was changed
tonight is in `docs/overnight/2026-12-27_pipeline.md`; this file is what is still open, best first.

Reading tonight's $: this PC's Max login writes the cache for an hour ($8 per million on Opus), the live server for 5 minutes
($5). Beaver Valley's first change shows $1.52 here and would have cost about $1.30 live.

## 1. A Best (Opus) change that reaches its $1.50 cap is thrown away

- **Done (HQ, live since 12:35):** the cap is $3, and the server's own limit no longer comes first (13:05).
- **After noon:** 6 of the next 16 messages cost more than $3 at live prices ($3.03, $3.03, $3.17, $3.18, $3.69, $4.29); five passed.
  They are the night's big wishes (several faults or a whole new look in one message), so $3 stays until real players' changes show more.

- **Evidence:** the cap is a round number from 2026-10-14, set before games grew. 3 of 5 live Opus changes ended within $0.21 of
  it. Beaver Valley's live change on 11-09 ended at $1.492 after 12 minutes with 7 errors in one test, and all of it was rolled
  back; the player asked again hours later and it passed at $1.372. One wish cost $2.86 and two waits.
- **Tonight:** Beaver Valley's second message (a goal for each day, 37 turns) cost $2.99 here, $2.55 at live prices, and passed its
  check, because it ran with `--budget 5`. Live it would have been stopped at $1.50 and rolled back whole.
- **All of tonight's messages:** 10 of the 13 until noon cost more than $1.50 at live prices ($1.55, $1.61, $1.86, $1.87, $2.48, $2.55, $2.58,
  $2.62, $2.70,
  $2.71), and all ten passed. They are bigger wishes than most players write.
- **The app promises more than the cap allows:** a Best change at high effort shows "22-31 credits"; 31 credits is $1.86, the cap
  is 25. The dearest of the 11 measured in beta 1 stand right under it (p90 24.6 credits, $1.48).
- **Idea:** `BUDGET.edit.opus` 1.5 → 3 (one number in `run.mjs`). Not done tonight because it is money: a change that fails is
  ours to pay, so each failed Best change could cost up to $3 instead of $1.50. A player's own credits still limit it: the
  key proxy stops a run at what the player has left (`credits.ts` `runLimitCredits`), as today. A cheaper half: one short
  repair try in the same session when only the check fails.
- **Saves:** about $1.5 and 12+ minutes each time, and a player who isn't told "it failed" for a wish that was nearly done.

## 2. A lighter check between the first and the last one

- **Evidence:** the agent waits for whole checks 38% of a live session (77 of 205 minutes in 19 sessions; Smart 55%, Best 31%; a
  check takes 99 s there in the middle on Best, 43 s on Smart). Tonight it was 258 of 382 minutes, but here a third of a check is
  waiting for the other sessions' browsers (85 of 282 s in one timed run), which the live server mostly doesn't have.
- **Where the time goes** (Rock Haul, timed, without that wait): import, all 6 tests and the export 35 s; the phone page with its 5
  pictures 43 s; the computer page 23 s; the "slow phone, first visit" page 45 s; the busiest moment, with its own export, 35 s.
  The tests take 1-2 s each: running them side by side would gain nothing.
- **Idea:** `check.mjs --look`: import, tests, export and the pictures, without the last two pages; for the rounds in which the
  agent moves a colour or a camera. The whole check still decides at the end (`tools/last-check.mjs` accepts nothing less).
- **The agent works around it today:** Rock Haul 7 wrote another day into the game's save code three times and ran the whole check
  each time, only to photograph that day, then put it back. 6 saved sessions changed the game like that; one forgotten line would ship.
  `--look` with the `look("…")` moments of idea 3 takes such pictures from a test, the game untouched.
- **Would save:** about 80 of 180 s a round here, with 1-5 such rounds a message; time, hardly any $. Not built: it needs a pair of
  runs that shows the agent still ends with the whole check. Tonight's `--test board` already takes the rounds that only need a test.

## 3. The agent sees what it changed (a "look test")

- **Evidence:** the check's pictures show the title, play and game over. In at least 21 of 299 past sessions the agent's last words
  name a shop, popup, effect or character it never looked at, and tonight it said so three times (Beaver Valley 1 and 2, and a
  Smart replay of Sparkle Cleaners).
- **Tried tonight:** a `look("shop open")` helper in a test of the agent's own; the check photographs up to 4 such moments in the
  same browser (about 4 s each), and 5 lines of rules. It works, and the agent used it unasked in both replays:

  | Message | Without | With | Did it look better? |
  |---|---|---|---|
  | Sparkle Cleaners, van shop, pause and result (Smart) | $0.285, 10 min | $0.457, 24 min | No: both fine |
  | Beaver Valley, a real beaver (Best) | $1.52, 21 min | $1.85, 30 min | It saw the face, the gnawing and the slap; the tail is still a round disc |

- **Why not in:** 22-60% dearer and no better picture in two of two. Seeing is not judging: the agent looked at the disc and
  called it a paddle.
- **Next try:** the look pictures plus one cheap question to a second model that sees only the player's words and the pictures
  ("what in the wish can't you see here?"). About $0.01 a message on Haiku; unverified.
- **Would save:** the "it doesn't look like I asked" second message, $0.2-1.5 each.

## 4. Different games can share the cached rules

- **Evidence:** the first call of every live Opus session writes 16.4K tokens (about $0.08) and reads none. Tested on Haiku: a
  second message in the same game folder already reads the rules from the cache (17.9K read); another game's folder doesn't
  (4.8K read, 13.9K written), because the SDK puts the folder's path in the system prompt. With
  `systemPrompt.excludeDynamicSections: true` it does (17.1K read, 1.6K written).
- **Saves:** $0.07-0.08 per Opus message, but only when two messages with the same rules run within 5 minutes. One player's
  messages are mostly 3.6-43 minutes apart, so this pays from launch, not before.

## 5. The notes and the file list in the first message

- **Evidence:** 146 of 169 changes start by reading `NOTES.md`; 99 of them read only the notes and the file list (about 4,470
  characters). The runner could put both in the first message.
- **Saves:** one turn, under $0.005 on Opus and a few seconds, on nearly every change.

## 6. 3D rules out of 2D games

- **Evidence:** the rules are about 33K characters (9-10K tokens): BASE 16.2K, FAST 6.9K, GOTCHAS 3.4K, EDIT 3.3K, the genre
  3-5K. A 2D change carries the 3D lines too.
- **Saves:** about 2% of an Opus message. A rule left out by mistake costs more than that, so it needs a quality test first.

## 7. The freeze check doesn't say what caused the freeze

- **Evidence:** Buzz Bite's new look (12:02 UTC, 82 minutes, $4.82) failed on one line only: 7 shaders compiled about 3 s after the first
  tap. The agent tried several fixes, wrote "couldn't find the cause", and the runner rolled everything back. Its session brought the
  version back by hand and spent message 5 partly on the freeze.
- **Idea:** `tools/web.mjs` already hooks every shader the page links. Keep the names of the shader's own uniforms, which tell a
  material from a particle, a text or a sky, and put them in the `[freeze]` line beside the time.
- **Saves:** most of such a failure ($3-5 and over an hour on Opus). Seen once tonight; not measured how often live.

## 8. The icon step can overwrite a better icon

- **Evidence:** Rock Haul's message that asked for an icon among other things: the agent drew one, then the separate icon step (Haiku)
  replaced it, while the reply still described the agent's. Found by the Rock Haul session.
- **Idea:** when the change itself wrote a new icon file, the icon step keeps it.
- **Saves:** a player who gets the icon the reply describes, and the icon step's own calls.

## Looked at and left alone

- `Edit: string not found`: 163 times in 65 sessions, about $0.02 in all.
- "Cannot infer the type of … variable" is still the most common real error (about 28 games), and GOTCHAS already names it first.
  Game-days with it fell from 20 of 62 (second half of October) to 3 of 20 (first half of November).
- Python in the server's image instead of a rule against it: the rule is one line, needs no deploy of its own and took the lost
  scripts from 3 of 3 runs to 0 of 4.
