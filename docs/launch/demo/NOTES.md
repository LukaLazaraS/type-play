# The demo clip (recorded 2026-12-17)

What TypePlay's marketing clip is made from, the numbers it shows, and how to rebuild it. The rules it follows are in
[demo-video.md](../demo-video.md) section 1; this is a short screen-recorded take on its section 3 script. There is no phone,
Android, voice or chat-change beat, because none was recorded.

## The files

The cuts are not in git (renders): they sit here on disk and, as the durable copy, in the GitHub release
[demo-clip-v3-20261218](https://github.com/LukaLazaraS/type-play/releases/tag/demo-clip-v3-20261218) (v2: [demo-clip-v2-20261217](https://github.com/LukaLazaraS/type-play/releases/tag/demo-clip-v2-20261217)). A new version is a new release.

**Current: v3 (2026-12-18)**, a new real build whose level 1 takes real play: several swaps, then "Level clear!" (v2's
level 1 cleared in one swap's cascade). Details in "v3" below. Release [demo-clip-v3-20261218](https://github.com/LukaLazaraS/type-play/releases/tag/demo-clip-v3-20261218).

| File | Use | Duration | Size | fps | Resolution | Sound |
|---|---|---|---|---|---|---|
| [typeplay-demo-45s-16x9-v3.mp4](typeplay-demo-45s-16x9-v3.mp4) | YouTube, Product Hunt, X | 41.70 s | 6.08 MB | 30 | 1920x1080 | AAC 48 kHz, -16.0 LUFS, true peak -5.6 dBTP |
| [typeplay-demo-45s-9x16-v3.mp4](typeplay-demo-45s-9x16-v3.mp4) | Shorts, Reels, TikTok | 42.00 s | 8.61 MB | 30 | 1080x1920 | AAC 48 kHz, -16.0 LUFS, true peak -5.6 dBTP |
| [typeplay-demo-15s-9x16-v3.mp4](typeplay-demo-15s-9x16-v3.mp4) | Meta ad, Shorts (works muted) | 14.60 s | 3.17 MB | 30 | 1080x1920 | AAC 48 kHz, -16.0 LUFS, true peak -6.5 dBTP |
| [typeplay-demo-v3.gif](typeplay-demo-v3.gif) | Reddit, README, Product Hunt (loops) | 9.83 s | 5.57 MB | 12 | 800x450 | none |

v2 (history, still on disk beside v3):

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

## v3 (2026-12-18): a new build whose level 1 takes real play

Why: v2's game ("Fruit Crush") cleared level 1 with one swap's cascade, so the clip showed one move and "Level clear!". The
puzzle genre was fixed (commits `bbf221b`, `8473b0d`, `1999074`), and v3 records a new build made after that fix. Same cut
structure, captions, caption places, colours, end card and v2 fixes (TV range, ink, phone bezel, GIF fade and tag).

**The build** (one real build, no retake): `l7ej8wf7ds-v1`, "Fruit Swap", 3 levels (Sunny Orchard: clear 100 fruits in 25
moves; Berry Lane: 30 cherries in 22; Lemon Hill: 120 in 22). Fast (claude-haiku-5-5), medium effort.

| What | Number | Source |
|---|---|---|
| Price shown before Build | "about 4.5 credits" | /create |
| Build time | **26 min** ("Fast · 26 min · 7.1 credits · version 1"; the clock read 26:20 on the last running frame). The API's record is 11:50:01.9 to 12:16:22.5 UTC (26.3 min) | the game page; the API |
| Credits charged | **7.1** ("7.1 credits used"), more than the 4.5 shown before Build and more than Free's 5 a day | the game page; API |
| Credits after | 12.9 left (was 20), 0 more today ("Today's free credits are used up. More tomorrow.") | the header; `/me` |
| AI cost (API-equivalent) | **$0.405** over 25.9 min: step 1/2 core, 18.7 min, $0.372 (34 turns); step 2/2 polish, 7.2 min, $0.033. About $0.019 more for the icon, pitch, message, ideas and the classify | `packages/agent/runs.jsonl` line 274 (game `l7ej8wf7ds`) |

**Product finding (not fixed by this job):** this build's 7.1 credits overran the shown 4.5-credit estimate by 58% and went
over the Free plan's 5-a-day cap in one build.

**Level 1, measured:** `play-level1.mjs` on this build: 10, 10, 14, 14, 17 moves to the card (median 14), none bounced. The
play take's own run (both viewports) reached the card after 12 bot moves (11 swaps and 1 bounce), card "Level clear! 2020
points · 14 moves left".

**Play takes:** `demo-play-alone.mjs l7ej8wf7ds-v1 both 24 <raw> <geometry.json>`. 24 moves, not 16: level 1 takes 10-17,
and the take goes on into level 2 for the phone beat. This build's board is the same 8x8 at (40, 280), but its title's Play
button is at (360, 668) and the card's Next level at (360, 795), so the script takes an optional geometry file (`start`, `card`,
`cardHold`; this one was `{"start":[360,668],"card":[360,795],"cardHold":2600,...}` with the six fruit colours as `ref`).
`cardHold` keeps the card up 2.6 s before the tap (the first take tapped it after ~1.1 s; that take is in `raw/take1/`).

**Level 1 in each cut, first render** (round 1 below changed the 9:16 45 s and 15 s rows; jump cuts between swaps, every piece at real speed with its own sound; no speed-ramp, so no
"Sped up" chip on play; source seconds of `p-play`, cut times from the cut's start):

| Cut | Level-1 swaps shown before "Level clear!" | Pieces | Card on screen |
|---|---|---|---|
| 45 s 16:9 | hook 2 (14.65-16.15, 20.9-22.4); play 4: score 60 → 1580 → 1890 → 1920 → 2020 (10.35-11.85, 27.1-28.6, 31.25-32.55, 33.3-34.85) | play 23.2-31.7 s | 28.8-31.7 s |
| 45 s 9:16 | hook 2 (as 16:9); play 6: 60 → 530 → 1190 → 1640 → 1920 → 2020 (10.35-11.85, 17.05-18.55, 22.95-24.45, 27.1-28.6, 31.25-32.55, 33.3-34.85), then level 2 (38.6-43.0) | play 22.0-38.0 s | 30.6-33.6 s |
| 15 s 9:16 | hook 2 (14.65-15.95, 20.9-22.2); play 2: 1890 → 1960 → 2020 (31.35-32.35, 33.45-34.85) | play 8.2-11.6 s | 10.3-11.6 s |
| GIF | 2: 1640 → 1960 → 2020 (27.2-28.4, 33.4-34.85) | play 6.0-9.8 s | 8.3-9.8 s |

The card appears at source ~34.5 s, so the play captions end before it (16:9 "Match 3. They pop." 3.0+2.2 s, 15 s and GIF
"Then I played it." 1.7 s and 1.9 s); 9:16's "3 levels to clear." shows above the card, with it. The moments, caption times,
level count and game region are in `raw/timeline.json` (`gameRegion` [1080, 1410, 0, 209]: v2's 1300 cut off this board's
bottom row and the card's button).

**Wait speed-ups** (clock 0:12 to 26:20 in every cut): 16:9 9 s ×224, 9:16 9 s ×224, 15 s 3.2 s ×1305 (was 3.8 s: the two
level-1 swaps and the card took the time), GIF 3 s ×1568 (first render; round 1 below changed the 15 s and GIF waits).

**Captions with this build's numbers:** "Free plan. Estimate: 4.5 credits.", "Real time: 26 min.", "Used 7.1 credits.
Version 1.", "3 levels to clear." (round 1 wording).

**Sync:** this game plays a swap sound when a swap starts, 0.16 s (the swap tween) before the pop and the score change, so
the swap sounds read -146 to -194 ms against the score and are not drift; the pops are the measure. Raw takes
(`demo-sync-check.mjs`, `DEMO_SCORE` set to this HUD): d-play median -19 ms (27 of 29 matched), p-play -11 ms (41 of 43),
take 1's p-play -13 ms (50 of 52). Finished cuts, first render (the same rule on the cut's own frames and track, hook and play parts): 16:9 hook +3 / play -23 ms; 9:16 hook
+3 / play -17 ms (-28 to +27); 15 s hook +3 / play +23 ms. Every pop is within 28 ms, under 1 frame.

**Checked:** ffprobe (sizes above, 30 fps / GIF 12, v2's resolutions, every cut no longer than v2's: 41.70 ≤ 42.67, 42.00 ≤
42.30, 14.60 ≤ 14.60, 9.83 ≤ 9.83); `ebur128=peak=true` -16.0 LUFS on all three MP4s; frames every 1 s and a 0.1 s sheet
around "Level clear!" in each cut, looked at: several swaps before the card, no one-swap clear, no caption over the card, no
sign-in, email or dev badge. v2's four files unchanged (same sizes).

**v3 fix round 1 (2026-12-18, the independent review; the same raw/, no new build or take):**
1. **The bounce line.** In the main play take (take 2) the bot's one bounced swap (~29.45 s) left "Those don't line up. Try
   another swap!" under the board through the last swaps and under the card, which read as the play failing. The 9:16 45 s
   and 15 s play parts now come from the first take (`raw/take1/p-play`), which never bounced (9 swaps, 25 → 16 moves, card
   "Level clear! 2440 points · 16 moves left" from 30.05 to 31.45 s; its sound sync -13 ms). 9:16 45 s: 6 swaps (10.35-11.85,
   14.7-16.4, 18.9-20.2, 23.1-24.4, 25.2-26.4, 27.3-31.45 with its cascade and the card), then level 2 (31.55-36.4); the card
   shows at 31.75-33.15 s of the cut. 15 s: 3 swaps from 62/100 (23.15-24.3, 25.25-26.1, 27.35-28.45), then the card
   (30.0-31.4); card at 11.2-12.6 s. The hooks keep take 2's swaps from before the bounce; 16:9 and the GIF keep take 2,
   whose crop to the game hides that line.
2. **The typed sentence** is held whole, with its period, for 1.5 s or more: 9:16 45 s `p-type` 6.5-10.5 (1.5 s), 15 s
   8.0-10.5 (1.5 s), 16:9 `d-type` 6.9-10.9 (1.9 s), GIF 7.9-10.4. Same lengths as before (the GIF's is 0.5 s shorter).
3. **15 s:** the end card is 2.0 s (was 3.0) and the wait 3.0 s (was 3.2), so the play part is 4.5 s (was 3.4).
4. **Price captions** (the manager's decision: the gap shown openly): "Free plan. Estimate: 4.5 credits." and "Used 7.1
   credits. Version 1." on every cut that has them; "Real time: 26 min." stays.
5. **GIF:** its wait is 3.5 s (was 3), so "Sped up ×1044" shows 1.5 s.
Re-checked after round 1: ffprobe and loudness (table above), every cut no longer than v2's; sync on the finished play parts:
16:9 play -23 ms, 9:16 hook +3 / play -3 ms (-60 to +28, 16 pops), 15 s hook +3 / play +7 ms (0 to +21), all within 2
frames; 1 s frames and the 0.1 s Level clear! sheets looked at: no bounce line in any 9:16 level-1 shot, no caption over the
card. Wait speed-ups now: 16:9 and 9:16 ×224, 15 s 3.0 s ×1565, GIF 3.5 s ×1044.

**Code:** `demo-edit.mjs`: `DEMO_SUFFIX=-v3` writes the `-v3` names; a timeline moment may be a list of pieces; `T.d.pressSrc`,
`T.gameRegion`, `T.levels`, `T.wait15`, `T.capTimes`, and since round 1 `T.chargeCap`, `T.end15`, `T.waitGif`,
`T.p.playLongSrc` / `playShortSrc` (all optional, v2's values without them). `demo-play-alone.mjs`: the
optional geometry file. `demo-sync-check.mjs`: `DEMO_SCORE`.

## Rebuild

1. `npm run build -w @typeplay/server` (the API is run from `dist`).
2. Recording, which makes one real Fast build on a throwaway Free account (v2: 22 min, 4.4 credits, $0.24 of AI; v3: 26 min,
   7.1 credits, $0.41):
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-clip.mjs` (frames into `docs/launch/demo/raw/`, git-ignored).
   `DEMO_FAKE=1` is a dry run on the fake agent; `DEMO_TYPE_ONLY=1` retakes only the typing. After the build it waits for
   command files in `raw/cmd/` (stop with `raw/cmd/stop.mjs`).
3. Play takes: `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-play-alone.mjs <buildId> both 16` (with the sound since v2; `demo-sync-check.mjs <rawDir>` measures the sync)
   (`demo-play.mjs` holds the board reader).
4. Cut: set the moments in `raw/timeline.json` (source seconds), then
   `node packages/agent/tools/cpu.mjs node apps/web/scripts/demo-edit.mjs` (about 4 min). It writes the four files here
   (`DEMO_SUFFIX=-v3` adds a suffix to the names, `DEMO_CUTS=w45,v15` renders only those cuts).

Shared files changed: `apps/web/scripts/dev-env.mjs` (opt-in `realAgent` for `startStack`; the default is unchanged) and
`.gitignore` (`docs/launch/demo/raw/`). The real build also added its normal lines to `packages/agent/runs.jsonl` and its game
folder `data/projects/rzd59w8z4g` (git-ignored).

## Not checked

- Sound by ear: the levels and sync are measured; nobody listened to the cuts (check once on a speaker).
- A real phone: the phone shots are an emulated touch viewport.

`raw/` (v1 and v2 frames, 2.4 GB, git-ignored) was deleted on 2026-12-17 after the v2 cuts passed their checks, so the
cuts can't be re-edited from frames: a rebuild records again (steps 2-3 above). v3's `raw/` (5.8 GB) was deleted the same way on 2026-12-18
after its cuts passed the final validation and fix round 1.
