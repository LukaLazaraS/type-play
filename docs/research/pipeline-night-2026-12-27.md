# The pipeline, measured on the night of 2026-12-27: what to improve next

Where the numbers come from: 19-20 saved live sessions (10-27 to 12-26), 277 local runs, `packages/agent/runs.jsonl`,
`learn/errors.jsonl`, and tonight's messages (`data/night-2026-12-27/*-messages.md`). $ are API prices. What was changed
tonight is in `docs/overnight/2026-12-27_pipeline.md`; this file is what is still open, best first.

Reading tonight's $: this PC's Max login writes the cache for an hour ($8 per million on Opus), the live server for 5 minutes
($5). Beaver Valley's first change shows $1.52 here and would have cost about $1.30 live.

## 1. A Best (Opus) change that reaches its $1.50 cap is thrown away

- **Evidence:** the cap is a round number from 2026-10-14, set before games grew. 3 of 5 live Opus changes ended within $0.21 of
  it. Beaver Valley's live change on 11-09 ended at $1.492 after 12 minutes with 7 errors in one test, and all of it was rolled
  back; the player asked again hours later and it passed at $1.372. One wish cost $2.86 and two waits.
- **Tonight:** Beaver Valley's second message (a goal for each day, 37 turns) cost $2.99 here, $2.55 at live prices, and passed its
  check, because it ran with `--budget 5`. Live it would have been stopped at $1.50 and rolled back whole.
- **The app promises more than the cap allows:** a Best change at high effort shows "22-31 credits"; 31 credits is $1.86, the cap
  is 25. The dearest of the 11 measured in beta 1 stand right under it (p90 24.6 credits, $1.48).
- **Idea:** `BUDGET.edit.opus` 1.5 → 3 (one number in `run.mjs`). Not done tonight because it is money: a change that fails is
  ours to pay, so each failed Best change could cost up to $3 instead of $1.50. A player's own credits still limit it: the
  key proxy stops a run at what the player has left (`credits.ts` `runLimitCredits`), as today. A cheaper half: one short
  repair try in the same session when only the check fails.
- **Saves:** about $1.5 and 12+ minutes each time, and a player who isn't told "it failed" for a wish that was nearly done.

## 2. Different games can share the cached rules

- **Evidence:** the first call of every live Opus session writes 16.4K tokens (about $0.08) and reads none. Tested on Haiku: a
  second message in the same game folder already reads the rules from the cache (17.9K read); another game's folder doesn't
  (4.8K read, 13.9K written), because the SDK puts the folder's path in the system prompt. With
  `systemPrompt.excludeDynamicSections: true` it does (17.1K read, 1.6K written).
- **Saves:** $0.07-0.08 per Opus message, but only when two messages with the same rules run within 5 minutes. One player's
  messages are mostly 3.6-43 minutes apart, so this pays from launch, not before.

## 3. The notes and the file list in the first message

- **Evidence:** 146 of 169 changes start by reading `NOTES.md`; 99 of them read only the notes and the file list (about 4,470
  characters). The runner could put both in the first message.
- **Saves:** one turn, under $0.005 on Opus and a few seconds, on nearly every change.

## 4. 3D rules out of 2D games

- **Evidence:** the rules are about 33K characters (9-10K tokens): BASE 16.2K, FAST 6.9K, GOTCHAS 3.4K, EDIT 3.3K, the genre
  3-5K. A 2D change carries the 3D lines too.
- **Saves:** about 2% of an Opus message. A rule left out by mistake costs more than that, so it needs a quality test first.

## Looked at and left alone

- `Edit: string not found`: 163 times in 65 sessions, about $0.02 in all.
- "Cannot infer the type of … variable" is still the most common real error (about 28 games), and GOTCHAS already names it first.
  Game-days with it fell from 20 of 62 (second half of October) to 3 of 20 (first half of November).
- Python in the server's image instead of a rule against it: the rule is one line, needs no deploy of its own and took the lost
  scripts from 3 of 3 runs to 0 of 4.
