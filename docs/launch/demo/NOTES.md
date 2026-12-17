# The demo clip (recorded 2026-12-17)

What TypePlay's marketing clip is made from, the numbers it shows, and how to rebuild it. The rules it follows are in
[demo-video.md](../demo-video.md) section 1; this is a short screen-recorded take on its section 3 script. There is no phone,
Android, voice or chat-change beat, because none was recorded.

## The files

| File | Use | Duration | Size | fps | Resolution |
|---|---|---|---|---|---|
| [typeplay-demo-45s-16x9.mp4](typeplay-demo-45s-16x9.mp4) | YouTube, Product Hunt, X | 43.23 s | 6.90 MB | 30 | 1920x1080 |
| [typeplay-demo-45s-9x16.mp4](typeplay-demo-45s-9x16.mp4) | Shorts, Reels, TikTok | 42.93 s | 6.74 MB | 30 | 1080x1920 |
| [typeplay-demo-15s-9x16.mp4](typeplay-demo-15s-9x16.mp4) | Meta ad, Shorts (works muted) | 14.87 s | 3.36 MB | 30 | 1080x1920 |
| [typeplay-demo.gif](typeplay-demo.gif) | Reddit, README, Product Hunt (loops) | 9.83 s | 6.78 MB | 12 | 800x450 |

All measured with ffprobe 8.0 after fix round 1. The MP4s are H.264, TV range (tagged `tv`, BT.601), with no audio track: every cut is silent. Meta and Reddit autoplay muted, and HQ has no
licensed music library on this PC (the channels' `sound/music` folders are empty). Add music in the editor if you want it.

## How it was recorded, and why

**It was recorded on a local copy of the app with the real AI: the same screens as typeplay.app.** Live has no test account and
only Google sign-in, and making any new account was ruled out. So the clip ran on a stack of its own on this PC
(`dev-env.mjs` `useOwnStack` + `startStack`: a throwaway database, ports picked free). The API ran the **real game agent**
(`realAgent: true`: AGENT_FAKE off, AGENT_AUTH=max, Luka's login, which is allowed for dev), not the fake one.

- **The account** was a new Free user in that throwaway database (`player@example.com`, test data). It signed in off camera
  through Google's stand-in (`gis-stub.mjs`, as `shot-first-message.mjs` does). No frame shows a sign-in, an email address or
  the dev sign-in box.
- **Live parity:** live runs site build `c1178b4`. On `main`, the screens recorded here differ from it only by the
  Windows/Steam pill and menu row. Those show only when the account has `features.windows`, so the API ran with
  `WINDOWS_EXPORT` and `IOS_EXPORT` empty. The site ran with Google's button on, dev sign-in off, open sign-up and billing off
  (Paddle has no client token, so the page has no "Get credits" link). Next's dev badge was hidden. No worktree was needed.
- **One real Fast build** (the cap was 3). The Puzzle starter's sentence "Make a match-3 puzzle game with cute fruit." was
  typed on /create, with the Puzzle genre, Fast (the only AI on Free) and Medium effort. "Ask me first" was unticked before
  recording, so the AI asked no questions first.
- **The phone** was a 390x844 touch viewport at device pixel ratio 2.77 (1080x2338) on the same account. The phone's typing take
  stops before Build: the one build was started from the computer. Both pages then sat on the game's page for the whole wait.

### The real numbers

| What | Number | Source |
|---|---|---|
| Price shown before Build | "about 4.5 credits" | /create, both viewports |
| Credits shown before | "20 credits left, 5 more today on Free." | /create |
| Build time | **22 min** on the app's line "Fast · 22 min · 4.4 credits · version 1". Its clock read 22:14 on the last running frame. The API's record is 16:15:29 to 16:37:48 UTC (22.3 min). It took 22.4 min from the Build press to the finished game | the game page; the API's message |
| Credits charged | **4.4** ("4.4 credits used" on the game page) | the game page; API |
| Credits after | 15.6 left, **0.6 more today** | the header; `/me` |
| AI cost (API-equivalent) | **$0.241** for the build: step 1/2 core, 10.9 min, $0.203; step 2/2 polish, 10.8 min, $0.038. About $0.018 more for the icon, pitch, ideas and reply. Fast, medium effort | `packages/agent/runs.jsonl` line 272 (game `rzd59w8z4g`) |
| Result | "Fruit Crush", version 1, 5 levels. It played without a fault in the takes | the game |

**4.4 credits is well above the ~1.7 the marketing plan assumed** (Q4 step 1). It leaves a new Free account **0.6 credits
for the rest of that day**: a viewer who builds the same sentence can't send a second message until tomorrow. 22 min is
inside the 10 to 25 min the app says (`newGameMinutes`). It is the plan's "one risk": the clip says it as "Real time: 22 min."

### The speed-up factors

Each wait is the app's own page, one picture a second, shown at real speed for its first and last second (so the clock is
readable at both ends), with the middle sped up. Every sped-up part carries an orange "Sped up ×N" chip.

| Cut | Wait on screen | Sped up | Clock at start / end |
|---|---|---|---|
| 45 s 16:9 | 9 s | ×189 | 0:01 / 22:14 |
| 45 s 9:16 | 9 s | ×188 | 0:15 / 22:14 |
| 15 s 9:16 | 3.8 s | ×732 | 0:15 / 22:14 |
| GIF | 3 s | ×1326 | 0:01 / 22:14 |

The phone page's first 8 s were its sign-in loading, before the clock, so its wait starts at 0:15. The last 7 s of each wait
already showed the finished game, so they were cut. The chip on each cut shows the factor computed for that cut (demo-edit.mjs
`wait()`). Everything else runs at real speed. Jump cuts remove the seconds between steps.

### Playing it

The game was played for real, never staged. `demo-play.mjs` reads the board off a fresh picture before every move. It finds
each fruit by its body colour from the game's own `fruit.gd`, and takes the geometry from `board_view.gd`: 8x8 cells of 80 at
(40, 280) in a 720x1280 view. It swipes the best swap (a mouse drag on the computer; on the phone, a tap on the fruit and then
on its neighbour, which the game also takes) and taps the "Next level" card when it shows. In the takes, one swap on level 1
set off a cascade that cleared the level at once, and levels 2 to 4 show combos up to x6.

**What changed on the way:** the recorder crashed after the build, on a CDP touch swipe ("Internal error", headless Edge). Its
stack went down with it. So the play takes were recorded on the version 1 build's own play page on the games origin (what the
app's "Open in a new tab" opens), served by `apps/games/scripts/serve.mjs` (`demo-play-alone.mjs`). It is the same build,
`rzd59w8z4g-v1`. A headless screencast sends frames at CSS size (390x844 on the phone), so the play takes use 1920x1080 and
1080x2338 viewports at pixel ratio 1, and the typing takes are back-to-back screenshots at full pixels. The typing was
retaken on a fresh stack with no build. It is the same sentence, price line and "20 credits left" as the first take. The 16:9
cut's 3 s Build press ("Starting…") is the first take's own screencast, the one real build, upscaled from 1280x720.

## Captions

All in Gabarito (the site's display font, read from `apps/web/.next`), white on ink #170d33, with hot orange #ff5a36 for
"ONE", the chip and "typeplay.app". Six words at most, each on screen for at least 2.4 s. In the vertical cuts they sit at 20%
of the height, centred: not in the bottom quarter, not at the right edge. They name no model, AI maker or rival, and avoid
every phrase in "What you must not say".

45 s: "I typed ONE sentence." / "This is what I typed." / "Free plan. About 4.5 credits." / "Real time: 22 min." /
"4.4 credits. Version 1." / "It plays in your browser." / "Match 3. They pop." / "Same game, phone size." (16:9) or "Same
game on a computer." (9:16) / end card. 15 s: hook / "This is what I typed." / "Real time: 22 min." / "Then I played it." /
end card. End card: "Type it. Play it.", "typeplay.app", "Free to start. 13+" on ink.

"Same game, phone size." is worded on purpose: the phone is an emulated phone viewport in Edge, not a real phone.

## What the rivals' demos taught (from docs/references.md; their videos were not re-watched this time)

Rosebud's "Describe a Game. Play It." video, followed by four one-line steps, and Tesana's playing-game videos lead with the
result. So this clip opens on the game popping and only then shows the sentence. Unlike them, it shows the real wait with the
clock and the real credit price, which is the honest gap the rivals hide (demo-video.md "What the rivals show").

## Fix round 1 (2026-12-17, the final review; the same raw footage, demo-edit.mjs only)

- **End-card ink.** The ink measured #23193b. JPEG frames decode as full range (yuvj420p), and joining those to the TV-range
  end card made players misread the ink. Every part is now converted with `scale=out_range=tv` and encoded with
  `-color_range tv`. Re-measured on the last frame of each MP4: ink **#160b31** (#170d33 within YUV rounding), orange **#ff5a36**.
- **16:9, empty loading frame cut.** The Build press now ends on "Starting…" (first take 14.6 to 15.65 s).
- **9:16, the "Same game on a computer." beat is gone.** Its game was ~340 px in a black box. Its time went to phone play
  (14 to 27.5 s), with two more captions: "5 levels to clear." and "Made on the Free plan."
- **16:9, the game is bigger.** The hook and play show the phone take's game (HUD and board) at the frame's full height over a
  blurred copy of itself. The phone beat is now the computer's play page with the phone's page beside it, inside a drawn phone
  bezel. Its captions: "Same game, phone size." then "Computer or phone."
- **16:9 chip** moved under the site's header (it covered the logo).
- **9:16 captions moved lower.** On the wait and on "4.4 credits. Version 1." they sit at 62% of the height, so the game's
  title no longer sticks out beside them and the app's own lines show.
- **GIF.** It fades from ink at the start and back to ink at the end, for a smooth loop seam. A small "typeplay.app" tag shows
  top right, and the play part is cropped to the game over its blur. That made it 6.78 MB (was 2.40 MB), still under 8 MB.
- **16:9 end card:** "Free to start. 13+" is 1.5× larger.
- **Not done:** item 9. The 9:16 play captions can still cover the top of the "Level clear!" card for about 2 s.

## Rebuild

1. `npm run build -w @typeplay/server` (the API is run from `dist`).
2. Recording, which makes one real Fast build (~4.4 credits of a throwaway Free account, ~$0.24 of AI, ~22 min):
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-clip.mjs` (frames into `docs/launch/demo/raw/`, git-ignored).
   `DEMO_FAKE=1` is a dry run on the fake agent; `DEMO_TYPE_ONLY=1` retakes only the typing. After the build it waits for
   command files in `raw/cmd/` (stop with `raw/cmd/stop.mjs`).
3. Play takes: `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-play-alone.mjs <buildId> both 16`
   (`demo-play.mjs` holds the board reader).
4. Cut: set the moments in `raw/timeline.json` (source seconds), then
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-edit.mjs` (about 4 min). It writes the four files here.

Shared files changed: `apps/web/scripts/dev-env.mjs` (opt-in `realAgent` for `startStack`; the default is unchanged) and
`.gitignore` (`docs/launch/demo/raw/`). The real build also added its normal lines to `packages/agent/runs.jsonl` and its game
folder `data/projects/rzd59w8z4g` (git-ignored).

## Not checked

- Sound: none is in the files. The game's own sounds were not recorded (the headless screencast has no audio).
- A real phone: the phone shots are an emulated touch viewport.
- The rivals' videos were not re-watched (budget); the notes above come from docs/references.md.
