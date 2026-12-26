// The showcase games' list (src/gallery/showcase.ts reads it; deploy/deploy.mjs `showcase-src` too, through tsx): plain
// data, no server config, so a script on Luka's PC can read it without a database or the API's .env.
import type { Genre } from "@typeplay/shared";

/** The account that owns them. Its id is no Supabase user id (those are UUIDs) and `.invalid` is no one's domain
 * (RFC 2606), so nobody can sign in as it: the games are no player's to open or change. */
export const SHOWCASE_OWNER = { id: "typeplay-showcase", email: "showcase@typeplay.invalid", name: "TypePlay" };

/** Each game's id (its share page typeplay.app/play/<id>), its build on the games origin, its genre for the gallery's
 * filter (the genre skill it would be built with today), what its newest build changed (the version's label), and its
 * public line (2026-11-20): written once by the builds' own call (packages/agent/tools/pitch.mjs) from the NOTES.md of
 * the folder each build was made from on Luka's PC (packages/agent/output/fix-show-*, the 11-07 update of
 * show-*-polished), as the games have no player folder on the server.
 * 2026-12-10: the home page's eight other games and Black Hole Galaxy too, in the home page's order after the six; their
 * lines written by hand in the same voice from each build's NOTES.md. `staysOurs`: `admin gallery own` (showcase-own.ts)
 * never hands it to a player account: a store game of ours with its own repo, not a TypePlay project folder.
 * `added`: the day it joined, for a game that takes its own place by date instead of after the ones before it. */
export const SHOWCASE: { id: string; build: string; genre: Genre; label?: string; pitch: string; staysOurs?: true; added?: string }[] = [
  // 2026-11-07: the builds that pass the speed budgets and the colour check (the 11-04 night's fixes included).
  {
    id: "showracer",
    build: "show-racer-polished-v3",
    genre: "racer",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Race a red car around a winding tropical beach loop, starting last on the grid and passing five rivals over three laps.",
  },
  {
    id: "showarcade",
    build: "show-arcade-polished-v3",
    genre: "arcade",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Tap to drop sliding floors onto a growing tower, slicing off any overhang, as the sky turns from sunset to outer space.",
  },
  {
    id: "showtd",
    build: "show-td-polished-v3",
    genre: "towerdefence",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Build candy towers along a cookie road to stop marching ants and beetles from reaching your gingerbread castle.",
  },
  {
    id: "showmatch3",
    build: "show-match3-polished-v3",
    genre: "puzzle",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Match colourful flowers in a magical garden, swapping and clearing tiles to hit goals in 10 levels and reach the Queen's Bloom.",
  },
  {
    id: "showrunner",
    build: "show-runner-polished-v3",
    genre: "runner",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Leap across night rooftops as a ninja cat, dodging chimneys, crows and drones, collecting fish, and grabbing shields and magnets to keep running.",
  },
  {
    id: "show3d",
    build: "show-3d-polished-v3",
    genre: "platformer",
    label: "TypePlay update: smoother, clearer colours",
    pitch: "Hop across floating islands, grab coins and stars, and dodge spikes and spinning saws on the way to each level's flag.",
  },
  // 2026-12-10: the home page's other eight games (apps/web/src/content/games.ts), from the 11-06 fix-* folders.
  {
    id: "showrobot",
    build: "robot-runner-v2",
    genre: "runner",
    pitch: "Jump a little robot over cactuses across a sunset desert as the run keeps speeding up and your score climbs.",
  },
  {
    id: "showfruit",
    build: "fruit-match-v2",
    genre: "puzzle",
    pitch: "Swap cute fruit on an 8x8 board to match three or more, racing a 60-second clock that every match tops up.",
  },
  {
    id: "showtown",
    build: "town-driver-v2",
    genre: "racer",
    pitch: "Drive a little red car around a small 3D town and grab spinning coins before the clock runs out; each coin buys more time.",
  },
  {
    id: "shownight",
    build: "night-runner-v2",
    genre: "runner",
    pitch: "Run a robot through the desert at night under the moon, jumping cactuses, grabbing coins and catching shields that save you from a hit.",
  },
  {
    id: "showfruitnight",
    build: "fruit-match-night-v2",
    genre: "puzzle",
    pitch: "Line up three or more fruit to reach each round's goal before your moves run out, with a new kind of fruit every round.",
  },
  {
    id: "showdash",
    build: "desert-dash-v2",
    genre: "runner",
    pitch: "Dash across the sunny desert as a little robot, leaping cactuses of every size while the speed keeps rising.",
  },
  {
    id: "showbox",
    build: "box-push-v2",
    genre: "puzzle",
    pitch: "Push every box onto its gold mark across five levels, from easy to tricky, and earn stars for solving each in fewer moves.",
  },
  {
    id: "showcar",
    build: "little-car-v2",
    genre: "racer",
    pitch: "Cruise a red car through a small 3D town, collecting every coin you can before the clock hits zero.",
  },
  // 2026-12-10 (Luka): Black Hole Galaxy, one of our games (CLAUDE.md), its web build from games/BlackHoleGalaxy-godot.
  {
    id: "showblackhole",
    build: "black-hole-galaxy-v1",
    genre: "arcade",
    pitch: "Steer a black hole through space, swallowing asteroids, rockets and planets to grow big enough to eat the sun.",
    staysOurs: true,
  },
  // 2026-12-26 (Luka: every playable game of ours is on TypePlay): two more store games, their web builds from
  // games/almost-a-wheel and games/splitpress. Not made with TypePlay: apps/web/src/content/ours.ts has their credit.
  {
    id: "showwheel",
    build: "almost-a-wheel-v1",
    genre: "arcade",
    pitch: "Launch a triangle down a hill and slam it into the ground to knock its corners off, until it rolls over the line as a wheel.",
    staysOurs: true,
    added: "2026-12-26T06:00:00Z",
  },
  {
    id: "showpress",
    build: "splitpress-v1",
    genre: "arcade",
    pitch: "Hold to crush a ball and let go in the gold: every ball splits into more, until the pile bursts the box.",
    staysOurs: true,
    added: "2026-12-26T06:00:00Z",
  },
];
