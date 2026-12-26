# A stranger's way to the first message, walked and fixed (2026-12-16)

Why: the launch's first week (`launch-week-findings-2026-12-16.md`, next step 3): 2 outside people signed up, 0 sent a
first message. **Two people prove no cause**, so nothing below is written as *the* reason they stopped; it is what every
visitor we bring later meets on this path.

## How it was walked

- **Localhost, a stack of its own**: `apps/web/scripts/shot-first-message.mjs` (new; `useOwnStack` + `startStack`: a
  database of the run's own, ports picked free, the fake agent). The site as live shows it: open sign-up, Google's own
  button on (`NEXT_PUBLIC_GOOGLE_BUTTON=1`, answered by the stand-in `gis-stub.mjs`, Supabase's id_token grant answered in
  the test browser as `shot-signin` does), no dev sign-in box. A brand-new Free account each time; nothing left this PC
  (checked). The build's prompt gets " LONG" (the fake's ~45 s build) so the wait could be photographed.
- **1440x900 and 390x844** (a phone: touch, `isMobile`), **both orders**:
  - **A** home → type an idea → Make my game → /create signed out → Google → back on /create → Build → the wait → the game.
  - **B** home → the status bar's Sign in, nothing typed → Google → where it lands → /create → type → Build → the game.
- Shots and per-step notes (address, the first screen's words, the idea box, where the next step is):
  `.impeccable/review/first-message-before/` (before the fixes) and `.impeccable/review/first-message/` (after).
  Run it: `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-first-message.mjs` (build the API first).
- **Live, read only**: typeplay.app's signed-out home, /create (with an idea handed over, as the home box does) and
  /pricing at both widths, headless Edge from Playwright (not the automation Edge), no sign-in, nothing sent
  (`.impeccable/review/first-message-live/`). Live matches localhost: the same pages and order; /create's sign-in at
  **954 px** on 1440x900 and **1,095 px** on 390x844 (localhost: the same). The live home shows newer game icons than the
  local fixtures (the 12-10 icon roll-out): data, not layout. Google's real button draws inside its frame a few seconds
  after the page settles (a first full-page shot caught the frame still empty; a probe 8 s later shows "Sign in with
  Google" in place, the same with a normal Edge user agent): not a fault.

## Each step, before the fixes

| Step | What the stranger sees first | What is asked | What they must understand | Idea kept? |
|---|---|---|---|---|
| A1 Home | "Type it. Play it.", the prompt box with an example, **Make my game**, "Free to start. No coding needed. It plays right here in the browser.", 20 game icons with their AI and build minutes | type an idea | nothing yet | — |
| A2 Make my game → /create signed out | "Your game is next.", the idea in its box, then Genre (8 pictures) and Tags (14 chips) | **nothing visible**: Sign in with Google is at 954 px (1440x900) / 1,095 px (390x844), under the picks | that they must sign in, and that it's free: only once they scroll | yes (box filled) |
| A3 Google → back on /create | "Make your game.", the idea, Genre, Tags: the same first screen as before the sign-in | **nothing visible**: Made for, Choose the AI, Effort, Ask me first and **Build my game** are below; Build at ~1,600 px on 1440x900 | credits (20 left, 5 today, "about 4.5 credits"), the AI choice (Fast; Smart and Best "On paid plans"), all under the fold | **yes**, both widths (checked) |
| A4 Build → the wait | the game page: the build's step and a clock counting up, "Tell me when it's ready?", three games to play meanwhile | optional: notifications, play another game | how long: **"This takes a few minutes."** A first Fast game takes **10 to 25 min** (the home page's own figure; beta 1's median 18 min, 9 of 9) | yes (the first message) |
| A5 The game | "Your game is ready!", Play on the stage, ideas for the next change, the composer on Fast | the next change | credits used (1.7 shown) | — |
| B1 Sign in (status bar) | /create?signin=1: "Your game is next.", **Sign in with Google at the top**, "After you sign in, you go back to the page you were on." | sign in | free credits are not named here (the home line said "Free to start") | — (nothing typed) |
| B2 Google → lands | the home page, signed in (20 credits in the bar) | type an idea | — | — |
| B3-B5 /create → type → Build | as A3-A5 | as A3-A5 | as A3-A5 | yes |

No step failed: the idea survived the sign-in at both widths, both orders reached a built game, and the cost question
did not show (Free asks above 8 credits; a Fast new game is about 4.5).

## Against the competitors (`docs/research/competitors/`)

No competitor's first screen is captured as a picture there; the notes give their first message and wait:
Rosebud and Rork start from one prompt box with the send in the box (Rork's shortcuts "Create a 3D Game"); Jabali
shows 22 genre templates; Tesana asks for payment after sign-up (Show HN complaint); times to a first playable game:
Tesana "under 5 minutes" on average, SEELE 2-30 min, Jabali "under 10", Astrocade ~10, Rosebud "minutes". TypePlay's
first message is a prompt box too, but between it and Build stood two screens of optional choices, each time with the
next step out of view, and the slowest first wait of the set was described as "a few minutes". The bar is better than
the best: one action in view at each step, and a wait that says its real length.

## Ranked: what stands between a stranger and the first message

Faults first, then friction.

1. **Fault: the wait said "a few minutes" for 10 to 25.** The stage's note under a first build said "This takes a few
   minutes" while a Fast first game takes 10 to 25 (the home page's measured figure; median ~18). A stranger told "a few
   minutes" who sees the clock at 6:00 has reason to think it broke and leave. **Fixed.**
2. **Friction: after Make my game, the next step was out of view** (954 px on 1440x900, 1,095 px on 390x844, under the
   genres and tags). **Fixed** (small: the same block moved under the idea).
3. **Friction: back from Google, Build was two screens down** (~1,600 px on 1440x900; further on a phone), the first
   screen the same as before the sign-in. **Fixed** (small: the page goes to Build once).
4. Friction, left: **Smart reads "The default for new games." beside "On paid plans"** on a Free account. Accurate
   (it is the default where it is offered) but a stranger on Free reads a default they can't pick. Left: copy of the
   model picker is shared with the paid plans' view; three friction fixes is this job's limit.
5. Friction, left: **the status bar's Sign in (order B) lands on the page it was pressed on**, so a stranger who signs
   in first from home is back on home and must press Make my game again. Correct by design (`next`), one press more.
6. Proposal (built 2026-12-26, see the end of this item): **a shorter first wait.** 10 to 25 min is the slowest first playable of the set above.
   The first build already comes in two steps (a playable core, then the rest; "core playable at ~5-7" min on Haiku,
   `CLAUDE.md`'s table). Showing the core as soon as it plays, while the rest builds, would put a stranger's first game
   in front of them in about the time Tesana and Jabali claim. A change to the runner and the stage, not small.
   **Built:** a new game on Fast can be played as soon as its core passes its check ("Ready to try. Still getting better."),
   and the finished game is offered beside the one in play ("The finished game is ready." with Play it and Later), or simply
   takes its place when nobody has played yet. One charge, at the end (`apps/server/README.md` "A first build's playable
   core"). The wait now says "usually ready to try in 10 to 20 minutes" (`content/app.ts` `firstPlayMinutes`):
   three real builds on 2026-12-26 could be played after 16.9, 28.0 and 28.7 minutes, on a PC busy with other projects'
   renders (100% CPU); the cores in earlier records came at 10.9, 16.1 and 18.7.

## What changed

- `apps/web/src/app/create/CreateApp.tsx`: signed out, **Google's sign-in sits right under the idea** (it was after
  the genres and tags; the plan and status-bar visitors keep it at the top). The genres and tags stay open under it and
  are kept through the sign-in, as before. The loading placeholder stays at the foot, so nothing jumps under the idea.
  That sign-in comes back with `?ready=1`; signed in with an idea in the box, the page **scrolls down to Build once**
  (smooth; instant with reduced motion), the AI choice and credits above it, the keyboard's focus on Build, and the
  address goes back to /create.
- `apps/web/src/components/app/Stage.tsx` + `content/app.ts`: under a first build, **"A new game on Fast usually takes
  10 to 25 minutes. You can leave this page: it keeps building."** (by the AI that runs it; Smart 8 to 30, Best 12 to
  25). The ranges live once in `content/app.ts` `newGameMinutes`; the home page's AI list reads them from there.
- `apps/web/scripts/shot-first-message.mjs`: the walk, with checks: the idea reaches /create and survives the sign-in;
  signed out, the sign-in is on the first screen; back from the sign-in, Build is on the screen; nothing leaves this PC.

## After the fixes

The same walk, both orders, both widths (`.impeccable/review/first-message/`; the pixel figures are each step's own
screen, from `notes.json`):

| Step | Before | After |
|---|---|---|
| /create signed out, Sign in with Google's top | 954 px of 900 (1440), 1,095 px of 844 (390) | **397 px** (1440), **346 px** (390): right under the idea, with "Free to start: 20 credits a month on Fast. Your idea stays here while you sign in, ready to build." |
| Back from Google: Build my game's top | ~1,600 px of 900 (1440); 1,978 px of 844 (390) | **on the screen** at both (1440: ~810 px of 900, the AI choice, effort, Ask me first and "20 credits left, 5 more today on Free" above it; 390: Choose the AI to Build), the focus on Build |
| The first build's note | "This takes a few minutes." | "A new game on Fast usually takes 10 to 25 minutes. You can leave this page: it keeps building." |
| The idea through the sign-in | kept | kept (checked at both widths) |

Fix rounds: 2. Round 1 scrolled smoothly; the walk's own measurement then read the phone's position after its
whole-page picture (which puts a phone context's scroll back to the top), so it reported Build out of view while the
screen showed it in view. Round 2 made the scroll instant (the page has just opened: no motion to follow) and the walk
measures before its pictures.

Checks: root `npm run check` green; `shot-first-message.mjs` 9 of 9 (the idea to /create and through the sign-in, the sign-in on the first screen and Build on the screen after it, at both widths; nothing asked for outside this PC).

## Not checked

- A real Google sign-in (the stand-in answers; Google's own window was checked live with a real sign-in on 11-20).
- A real build's wait (the fake agent's ~45 s; the line's words don't depend on it).
- ~~The live site after the fixes~~: **live 2026-12-17, build `c1178b4`** (live `a21a88b` + `d1d9e0a` only, branch `deploy-first-message`; rollback image `typeplay-web:rollback-20261217`). Checked live signed out, read only: /create's sign-in at 395 px on 1440x900 and 344 px on 390x844, right under the idea; the first build's note ("usually takes ... minutes") in the live scripts; home and /pricing unchanged at both widths. The wait note itself shows only during a signed-in build (no test account on live).
