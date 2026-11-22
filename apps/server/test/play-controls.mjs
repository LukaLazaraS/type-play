// Real "## Controls" sections of NOTES.md, copied verbatim on 2026-11-22 from games the agent built on this PC
// (packages/agent/output is not in git), one per folder, for test/play.mjs: the Play wizard's drafted "How to play" lines
// must read as player sentences for every genre's way of writing them.
export const CONTROLS = {
  // Rooftop Ninja: packages/agent/output/fix-show-runner/NOTES.md
  "fix-show-runner": { genre: "runner", notes: "## Controls\nTap / click / Space / W / Up = jump; again in mid-air = double jump; release early = lower jump.\nTap / Space starts from the title and restarts after game over (0.5 s lock).\n" },
  // a runner made by the Haiku A/B: packages/agent/output/ab-high-haiku/NOTES.md
  "ab-high-haiku": { genre: "runner", notes: "## Controls\nSpace / Up / W / Enter, left click or screen tap = jump (hold = higher, release early = short hop).\nPress again in mid-air = one double jump per flight (resets on landing).\nSame input starts the game from the title and restarts after game over (0.5 s delay).\n" },
  // a racer: packages/agent/output/show-racer-polished/NOTES.md
  "show-racer-polished": { genre: "racer", notes: "## Controls\n- Phone: hold the left / right half of the screen (◀ ▶ buttons drawn there) to steer; the car\n  accelerates by itself; tap the round NITRO button (bottom centre) when its ring is full.\n- Keys: ← → / A D steer, ↓ / S brake, Space / W / ↑ / Shift / N nitro. Space or tap starts / restarts.\n" },
  // a 3D car game: packages/agent/output/car3d-assets-haiku/NOTES.md
  "car3d-assets-haiku": { genre: "none", notes: "## Controls\n- Keyboard: arrow keys or WASD. Up = gas, down = brake/reverse, left/right = steer.\n  Space or Enter starts and restarts.\n- Touch or mouse: LEFT, RIGHT, GAS and BRAKE buttons at the bottom. Tap the screen to start,\n  and tap after a round ends to carry on or try again.\n" },
  // a tower defence: packages/agent/output/fix-show-td/NOTES.md
  "fix-show-td": { genre: "towerdefence", notes: "## Controls\nTitle: tap anywhere / PLAY / Space = highest unlocked map; level list below (locked greyed).\nPlay: tap grass (pulses) then a card to build, or tap a card (gold border) then grass tiles.\nTap a tower: range circle + info panel (Upgrade / Sell 70%). Space or \"Next wave\" = send next wave\nearly (+1 gold per countdown second left). Keys 1-5 pick cards. Speed 1x/2x (Engine.time_scale).\nWin/lose: tap/Space = next map / retry. Menu button top right.\n" },
  // a match-3: packages/agent/output/edit-show-match3/NOTES.md
  "edit-show-match3": { genre: "puzzle", notes: "## Controls\nSwipe a flower (>= 30 px) or tap it then tap a neighbour; arrows/WASD move a gold cursor,\nSpace/Enter picks, arrow swaps. Esc = map. Bottom bar: Map, Hammer (3 uses per level), Restart.\nHammer: tap the hammer button (gold while armed; tap again to put it away), then tap a flower.\nIt smashes that one flower (cracks its ice too; counts for collect/score like a clear), then the\nboard falls and refills, cascades included. Uses do not cost moves. Hint wiggle after 5 s idle.\n" },
  // a match-3 (fruit): packages/agent/output/steps3-match3-haiku-medium/NOTES.md
  "steps3-match3-haiku-medium": { genre: "puzzle", notes: "## Controls\n- Mouse / touch: drag a fruit one cell (30 px+) to swap it, or tap a fruit then a neighbour.\n- Keyboard: arrows or WASD move the cursor. Space (or Enter) picks up the fruit under the\n  cursor; an arrow then swaps it with the neighbour; Space again drops it.\n- Title and game over: tap or Space starts / restarts.\n- Stuck for 6 s with no input: a possible move glows (any press or key clears it).\n" },
  // an arcade catcher: packages/agent/output/cap-build-2d/NOTES.md
  "cap-build-2d": { genre: "arcade", notes: "## Controls\nArrows / A D move; Space, Enter or a click/tap starts and restarts; P or Esc pauses.\nTouch/mouse: drag anywhere, the hedgehog follows the finger's x. No on-screen buttons needed.\n" },
};
