# The demo clip (recorded 2026-12-17)

What TypePlay's marketing clip is made from, the numbers it shows, and how to rebuild it. The rules it follows are in
[demo-video.md](../demo-video.md) section 1; this is a short screen-recorded take on its section 3 script. There is no phone,
Android, voice or chat-change beat, because none was recorded.

## The files

The cuts are not in git (renders): they sit here on disk and, as the durable copy, in the GitHub release
[demo-clip-v2-20261217](https://github.com/LukaLazaraS/type-play/releases/tag/demo-clip-v2-20261217). A new version is a new release.

| File | Use | Duration | Size | fps | Resolution | Sound |
|---|---|---|---|---|---|---|
| [typeplay-demo-45s-16x9.mp4](typeplay-demo-45s-16x9.mp4) | YouTube, Product Hunt, X | 42.67 s | 6.57 MB | 30 | 1920x1080 | AAC 48 kHz stereo, -16.0 LUFS, true peak -2.4 dBTP |
| [typeplay-demo-45s-9x16.mp4](typeplay-demo-45s-9x16.mp4) | Shorts, Reels, TikTok | 42.30 s | 8.13 MB | 30 | 1080x1920 | AAC 48 kHz stereo, -16.0 LUFS, true peak -2.7 dBTP |
| [typeplay-demo-15s-9x16.mp4](typeplay-demo-15s-9x16.mp4) | Meta ad, Shorts (works muted) | 14.60 s | 3.50 MB | 30 | 1080x1920 | AAC 48 kHz stereo, -16.0 LUFS, true peak -3.1 dBTP |
| [typeplay-demo.gif](typeplay-demo.gif) | Reddit, README, Product Hunt (loops) | 9.83 s | 6.78 MB | 12 | 800x450 | none (v1, unchanged) |

v2 (2026-12-17): measured with ffprobe 8.0 and ffmpeg `ebur128=peak=true`. The MP4s are H.264, TV range (tagged `tv`,
BT.601), with the game's own sound: its code-made pops, level-clear chime and loss thud (`sfx.gd`) under the play parts,
silence under the typing, the wait and the end card. No music, no voice, nothing added. Each track is one linear gain to
-16 LUFS (two-pass loudnorm, true-peak ceiling -1.5 dB). The posts still work muted.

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
**Fixed for new games 2026-12-18 (live in the API the same day):** the cause was 3 fruit kinds on level 1 (`levels.gd`). The
puzzle genre now asks for at least 5 kinds, measured level-1 numbers and a level-1 bot test (`packages/agent/genres/puzzle/GENRE.md`,
guarded by `packages/agent/tests/match3-level1.mjs`). A new Fast build of the same sentence (`u9y31xqabs-v1`) took 7-15 moves
to clear level 1, against 1-2 for `rzd59w8z4g-v1` (`apps/web/scripts/play-level1.mjs`). This clip's takes still show the old build.

**What changed on the way:** the recorder crashed after the build, on a CDP touch swipe ("Internal error", headless Edge). Its
stack went down with it. So the play takes were recorded on the version 1 build's own play page on the games origin (what the
app's "Open in a new tab" opens), served by `apps/games/scripts/serve.mjs` (`demo-play-alone.mjs`). It is the same build,
`rzd59w8z4g-v1`. A headless screencast sends frames at CSS size (390x844 on the phone), so the play takes use 1920x1080 and
1080x2338 viewports at pixel ratio 1, and the typing takes are back-to-back screenshots at full pixels. The typing was
retaken on a fresh stack with no build. It is the same sentence, price line and "20 credits left" as the first take. The 16:9
cut's 3 s Build press ("Starting…") is the first take's own screencast, the one real build, upscaled from 1280x720.

### How the sound was taken (v2)

The game was played again with the same play script, on the same build `rzd59w8z4g-v1` on the games origin
(`demo-play-alone.mjs <buildId> both 16`; no app stack, no build, 0 credits), and its sound was recorded **in the same take
as its frames**: new play frames and their sound replaced v1's play takes (the board is random, so v1's moves could not be
reused). `demo-audio-tap.mjs` adds a script before the page loads that wraps `AudioNode.connect`: whatever Godot connects
to the speakers (its sample bus and audio worklet) also feeds an AudioWorklet tap that sends the PCM, with the context's
frame numbers, to the page; context-time/wall-clock pairs (fit residual 6-7 ms) put every sample on the screencast's own
clock. Edge ran headless with `--autoplay-policy=no-user-gesture-required --mute-audio` (nothing on the PC's speakers).
`demo-edit.mjs` cuts each play segment's sound at the same source seconds as its frames, builds one track per cut and
muxes it as AAC 48 kHz; it now also sorts frames by time (a few screencast frames arrive out of order and added length:
the cuts are 0.3-0.6 s shorter than v1). The 16:9 phone beat carries the computer take's sound (the big picture).

**Sync, measured** (`demo-sync-check.mjs`: each sound's start against the frame where the score changes, which the game
sets on the same engine frame as it plays the sound): in the raw takes the sound leads the picture by a median 19 ms
(computer, 35 sounds) and 12 ms (phone, 34 sounds), under one frame. In the finished 45 s 9:16 play part: median -21 ms,
11 of 11 sounds within 2 frames bar one at -102 ms, a 200 ms gap in the source's screencast (the picture held, the sound
did not); the 15 s cut: -5 and +17 ms. Two frames at 30 fps are 67 ms.

v2 cut times: hook from source 11.25 s (v1 11.0: its first 0.4 s was a still board; now the first move moves at 0.1 s),
15 s hook 11.25-13.85; the rest as v1's timeline.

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

**v2 caption fix:** in the 9:16 cuts the first play caption ("It plays in your browser." on 45 s, "Then I played it." on
15 s) sat at 20% of the height and covered the "Level clear!" card's top for ~2 s. It now sits at 62%, inside the card's
empty lower part, below its "Next level" button and hint; checked on contact sheets (one frame every 0.1 s, the 2 s
around the card) in all three cuts. On 16:9 the low caption covers only the card's small "Tap or press Space" hint. The
GIF has no Level clear card under a caption and stays v1.

## Rivals (watched 2026-12-17)

Their own public clips, fetched with yt-dlp, no login; links and 6 frames each in [rivals/](rivals/links.txt) (frames at
0.3, 1.5, 2.9 s and 30/55/85% of the length; 0.5 MB in all). "Sound" is measured (level), not listened to: music vs voice is unverified.

- **Rosebud**, [Describe a Game. Play It.](https://www.youtube.com/watch?v=4kC0u3Gtz1A), 88 s, sound: opens on a rich 3D
  game mid-play with a big two-line caption "Every game here started as one sentence", then the agent's log ("Rosie plans
  it, codes it, draws it"). Better than ours: richer games, a hook in frame 1. Ours better: 2x shorter, the real wait and
  price, one game shown end to end.
- **Astrocade**, [Introducing Astrocade](https://www.youtube.com/watch?v=kg3lZ-xlVlg), 66 s, loud sound: first 3 s are
  kinetic text on purple ("WHAT IF YOU COULD PLAY ANYTHING YOU CAN DESCRIBE?"), no product. Ours better: the product
  from frame 1; theirs more energy.
- **Lovable**, [You can just start.](https://www.youtube.com/watch?v=SDBCEY7Fr9w), 74 s, sound: a black-and-white brand
  film (a START key, dials, archival type), product only in the last third. Not a demo; ours shows the product throughout.
- **Rork**, [Introducing Rork](https://www.youtube.com/watch?v=A81IxmcWsYc), 59 s, silent: a plain screen recording of
  the site in a window ("Build any mobile app, fast."), small UI, no captions. Ours better: bigger picture, captions, sound.

Fixed from this: our hook's first 0.4 s was a still board while Rosebud's frame 1 is mid-action, so the hook now starts on
the first move. Next step, not a re-cut: a richer-looking game (3D or more effects) for the hook needs a new build.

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
- **Not done in round 1:** item 9 (a 9:16 play caption over the "Level clear!" card); fixed in v2 (Captions).

## Rebuild

1. `npm run build -w @typeplay/server` (the API is run from `dist`).
2. Recording, which makes one real Fast build (~4.4 credits of a throwaway Free account, ~$0.24 of AI, ~22 min):
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-clip.mjs` (frames into `docs/launch/demo/raw/`, git-ignored).
   `DEMO_FAKE=1` is a dry run on the fake agent; `DEMO_TYPE_ONLY=1` retakes only the typing. After the build it waits for
   command files in `raw/cmd/` (stop with `raw/cmd/stop.mjs`).
3. Play takes: `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-play-alone.mjs <buildId> both 16` (with the sound since v2; `demo-sync-check.mjs <rawDir>` measures the sync)
   (`demo-play.mjs` holds the board reader).
4. Cut: set the moments in `raw/timeline.json` (source seconds), then
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-edit.mjs` (about 4 min). It writes the four files here.

Shared files changed: `apps/web/scripts/dev-env.mjs` (opt-in `realAgent` for `startStack`; the default is unchanged) and
`.gitignore` (`docs/launch/demo/raw/`). The real build also added its normal lines to `packages/agent/runs.jsonl` and its game
folder `data/projects/rzd59w8z4g` (git-ignored).

## Not checked

- Sound by ear: the levels and sync are measured; nobody listened to the cuts (check once on a speaker).
- A real phone: the phone shots are an emulated touch viewport.

`raw/` (v1 and v2 frames, 2.4 GB, git-ignored) was deleted on 2026-12-17 after the v2 cuts passed their checks, so the
cuts can't be re-edited from frames: a rebuild records again (steps 2-3 above).
