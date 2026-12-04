# Game icons: the method test (2026-12-04)

HQ job `typeplay-game-icons-20261204`, Luka's request of 12-04 ("we should test icons ... like Island Rush and Sky
Stack"). Every home game and every gallery game; the sheet: [sheet.png](sheet.png) / [sheet.html](sheet.html) (each icon at
180 and 48 px; the 1024 px originals in `data/icon-sheet/<game>/` on Luka's PC, git-ignored). Made by
[sheet.mjs](sheet.mjs); raw numbers in [numbers.json](numbers.json).

**Pick: (a) code-made by the game itself, on Haiku 5.5 at low effort**: one bold subject drawn with the game's own
shapes and colours on a filled background, readable at 48 px, at about $0.017 a game. Judged by eye on the
sheet at 180 and 48 px against Island Rush and Sky Stack: Haiku's icon is a real store icon on 12 of 14 games (Island
Rush's car on its island, Sky Stack's tower, Petal Pop's flower, Rooftop Ninja's cat, the robots, the fruit, the cars, Box
Push's crate); weak on 2: Sky Hopper (a grey shape on an island, not its hero) and Gingerbread Guard (a lollipop where the
castle reads better). Sonnet is better on exactly those two and level elsewhere, at 8x the
cost: Haiku stays the build's default; the owner's "New icon" or a chat line remakes a weak one, and the home and showcase
games use Sonnet's on those two. **(b) the gameplay cut fails**: the frames carry the game's own words ("GO!", "Level 1",
"GAME OVER", titles, an alphabet strip) and HUD, so the busiest square is often text; it is kept only as the build's last
fallback when no code-made icon comes out. Today's gallery posters are start/menu screens (text panels), not icons. No
generative image model was needed (it would also be a generative part; code-made content is ours).

| Method | Games | $ a game (mean / max) | Wall s a game (mean) | Notes |
|---|---|---|---|---|
| Today: the home crop / the gallery poster | all | $0 | - | hand cut / the start screen |
| (b) gameplay cut (store-shots frames + saliency square) | 24 | $0 | 80 s frames + ~1-30 s cut | no AI; frames are the costly part |
| (a) code-made, Haiku 5.5 low | 14 of 14 | $0.0170 / $0.0251 | 715 s (renders 565 s) | one call + one look at its render |
| (a) code-made, Sonnet 5.5 medium | 14 of 14 | $0.1280 / $0.1855 | 148 s (renders 94 s) | |

(a) runs only where the game's project folder is on this PC (the 14 home games); the testers' gallery games get theirs
on the live server (`admin gallery icons`, apps/server/README.md "The game's icon").

**Wall time.** On this PC each render is a Godot web export of a copy of the game plus the hidden browser (one at a time
across processes); in the sheet the renders also queued behind store-shots' browser, so the seconds above are upper
bounds. **In a build the icon starts as soon as the session that made the game is done** (a new game's core step, a
change's session), on a snapshot of the folder, and runs beside the check, the polish step and the closing calls; at the
end its scene is copied in and rendered again only if a game file it names changed (`finishIcon`). Measured on one real
Haiku new game, the same prompt twice (a frog crossing lily pads, 2 steps), 2026-12-04:

| Build | Total wall | Core step | Polish step | Icon | The end waited on the icon |
|---|---|---|---|---|---|
| With the icon step | 2166 s (36.1 min) | 26.7 min, 29 turns | 8.9 min | new, $0.0097, 65.9 s (render 21.4 s), started after the core step | 0.2 s |
| Without (`TYPEPLAY_ICON=0`) | 1133 s (18.9 min) | 12.0 min, 24 turns | 6.3 min | none | - |

The two totals differ by the agent's own work, not the icon: the core step, which ends before the icon starts, took 26.7
vs 12.0 min (the same prompt, another path, the PC loaded by the sheet and the other job's capacity tests). What the icon
adds to a build is the 0.2 s the end waited, plus at most its 21.4 s of renders holding the shared hidden browser while
the polish step's own check wanted it. A first "without" build (1179 s) failed its check and is not counted.

| Game | frames | (b) cut | (a) Haiku | (a) Sonnet |
|---|---|---|---|---|
| show-racer-polished | 71.8 s | $0, 1.7 s | new, $0.0205, 2678.2 s (render 2212.9 s) | new, $0.1576, 312.3 s (render 252.1 s) |
| show-arcade-polished | 72.2 s | $0, 0.6 s | new, $0.0115, 681.9 s (render 495.4 s) | new, $0.1476, 263.7 s (render 197.5 s) |
| show-td-polished | 50.3 s | $0, 0.5 s | new, $0.0235, 2869.8 s (render 2351.9 s) | new, $0.1855, 132.6 s (render 57.4 s) |
| show-match3-polished | 82.3 s | $0, 0.5 s | new, $0.0112, 82.4 s (render 36.4 s) | new, $0.1502, 92.2 s (render 28.2 s) |
| show-runner-polished | 45.5 s | $0, 0.6 s | new, $0.0251, 365.9 s (render 225.8 s) | new, $0.1139, 181.8 s (render 131.2 s) |
| show-3d-polished | 95.8 s | $0, 0.8 s | new, $0.0232, 238.5 s (render 149.3 s) | new, $0.1619, 190.4 s (render 127 s) |
| robot-runner | 49.2 s | $0, 0.4 s | new, $0.014, 502 s (render 323.3 s) | new, $0.0939, 173.4 s (render 130.9 s) |
| fruit-match | 81.9 s | $0, 0.4 s | new, $0.0109, 529.7 s (render 475.1 s) | new, $0.1013, 88.2 s (render 39.3 s) |
| town-driver | 93 s | - | new, $0.019, 690.3 s (render 604.9 s) | new, $0.1244, 65.5 s (render 24.2 s) |
| night-runner | 54.2 s | $0, 45.8 s | new, $0.0151, 95.4 s (render 46.8 s) | new, $0.1065, 62.6 s (render 23.7 s) |
| fruit-match-night | 174.1 s | $0, 0.2 s | new, $0.017, 255.1 s (render 194.4 s) | new, $0.1229, 60.9 s (render 14.3 s) |
| desert-dash | 73 s | $0, 0.3 s | new, $0.0125, 506.8 s (render 434.4 s) | new, $0.1073, 132.9 s (render 79.2 s) |
| box-push | 98.9 s | $0, 0.3 s | new, $0.0149, 144.2 s (render 95.1 s) | new, $0.0911, 151.2 s (render 114.7 s) |
| little-car | 133.1 s | $0, 0.3 s | new, $0.0201, 363.3 s (render 261.6 s) | new, $0.1281, 170.6 s (render 100.9 s) |
| j8e82myss6 | 94.6 s | $0, 0.5 s | - | - |
| kktodcn7nf | 93.3 s | $0, 0.4 s | - | - |
| l4fo6bytz6 | 51.4 s | $0, 0.3 s | - | - |
| v9o7wo86rr | 52.1 s | $0, 0.3 s | - | - |
| klee2o0zjl | 53.9 s | $0, 0.4 s | - | - |
| 33lipw1tw5 | 51.1 s | $0, 0.4 s | - | - |
| ukxn2q2blx | 100.7 s | $0, 0.3 s | - | - |
| gv8e4lq3y7 | 83 s | $0, 0.3 s | - | - |
| rwrcgqhnik | 98.4 s | $0, 0.2 s | - | - |
| pm0krhm73s | 81.8 s | $0, 0.4 s | - | - |
| i9ffyvejxg | 81 s | - | - | - |
| pyudgc4gzc | 71.3 s | $0, 0.3 s | - | - |
