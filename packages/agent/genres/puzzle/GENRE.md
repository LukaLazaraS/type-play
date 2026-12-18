## Genre: puzzle (grid puzzles: match-3, box pushing, sliding, connect, logic)

Use these as defaults, then make the game the player's own: theme, pieces, one twist.

- **Scripts**: `main.gd` (states TITLE / PLAY / WIN or OVER, input, score/moves/timer),
  `board.gd` (grid data + rules, no drawing), `pieces.gd` or `board_view.gd` (drawing and
  tweens: each piece kind a baked look, each piece a sprite; the empty board drawn once),
  `levels.gd` (level data, if the game has levels), `hud.gd` (`CanvasLayer`).
  Keep the rules in plain data (an Array of rows) so tests and solvers can use them.
- **Portrait** (the project's default): board centred, HUD above it, buttons below it.
  Cell size from the viewport = min(available width / columns, available height / rows), so
  it also fits wide screens.
- **Controls, all three**: swipe (drag ≥ 30 px in a direction) and tap (tap a piece, then a
  neighbour) for phones; arrow keys / WASD for keyboards. On-screen Undo and Restart buttons
  (≥ 64 px) in levelled games.
- **Feel**: every move animates (tween 0.12-0.2 s): swaps, slides, falls, clears (pop: scale
  up, fade). Invalid moves bounce back. Small screen shake or flash on big combos or a win.
- **Match-3**: the starting board has no matches and at least one possible move; after every
  move, clear → gravity → refill → repeat until stable (cascades), each cascade step scoring
  more (combo ×2, ×3…); if no move is possible, reshuffle with a short message. At least 5
  piece kinds on any board 6x6 and up: with 3, random refills keep making lines and one swap's
  cascade clears 30+ pieces; with 4 and goal 30, 1 level in 7 is still won by one swap (measured).
- **Match-3 with levels**: a moves limit and a goal that changes between levels (score;
  collect N of a colour; break ice tiles); boards change shape (holes, ice) as levels go on;
  HUD panel: big moves number, the goal with gem icons and counts, score with a star bar.
  Specials: 4 in a line → striped (clears its row / column), L or T → bomb, 5 → rainbow. A
  greedy test bot (the swap that lines up the most pieces) plays each level. Level 1 is easy but
  real play, never won by one swap:
  Level 1 (8x8): 5 kinds, goal 50 pieces, 25 moves; the greedy bot's median 5-8 moves
  (7x7: goal 40, 6x6: goal 30; a score or colour goal set to the same play). A bot that counts
  the whole move (cascades, specials) clears more than these plain numbers assume: set the goal
  from the game's own bot, aiming its median at 6-8 (one build needed goal 80). Each later level
  needs a higher bot median or gives fewer spare moves than the one before (bigger goal, fewer
  moves, a new goal type, holes or ice, a 6th kind); star targets come from its scores.
  Level-select map: a winding trail of stops (stars, a lock on locked ones) through a drawn
  scene (meadow, river, trees), the current stop marked.
- **Levels** (box pushing, sliding, logic): 5+ levels, easy → hard, the first one teachable in
  a few moves. Write a solver (BFS over states) and verify every level is solvable; store the
  minimum moves and show a star rating against it. Never ship an unsolvable level.
- **Win / lose**: a clear win screen (moves, stars, "Next level"), level select or "continue"
  saved with `ConfigFile`; timed modes show the time bar and add time on matches.
- **Tunables** ("×" scales the number above): "Animation speed" ×1 (0.5-2, step 0.1), and what sets how hard it is:
  "Moves per level" ×1 (0.5-2, 0.1) or "Time limit" 60 s (20-180, 5), "Points per piece" 10 (5-50, 5), "Combo bonus" ×1
  (0-3, 0.25), "Hints" 3 (0-9, 1) where there are hints.
- **Test**: `test/core_test.tscn`: the board loads valid (match-3: no starting matches, a move
  exists; levels: the solver solves level 1; match-3 with levels: the greedy bot plays level 1
  from 30 boards, board i from fixed seed i in the generator that also makes its refills (`seed(i)`,
  or the board's own `rng.seed = i`), wins every one within the moves limit, none in 1 move,
  median ≥ 5 moves and ≤ the moves limit / 3), a valid move changes the board as the rules say, an invalid move is
  rejected, and winning/losing shows the right screen.
  `test/stress_test` ("Fast games"): the biggest board of the last level, a bot making moves the
  whole time (match-3: cascades and specials going off).
