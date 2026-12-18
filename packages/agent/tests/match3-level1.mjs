// Match-3 level 1 must be easy but real play: never won by one swap (one lucky cascade), won by the
// greedy bot within the moves limit. Plays the standard match-3 rules the puzzle genre prescribes (no
// starting line, a move exists; clear -> gravity -> random refill, repeated while lines form) with a
// greedy bot (the swap that lines up the most pieces) on seeded boards. Specials are left out: they
// only make later moves bigger, and the game's own core_test bot plays with them.
//
//   node tests/match3-level1.mjs                  the level-1 numbers genres/puzzle/GENRE.md states
//   node tests/match3-level1.mjs <game folder>    that game's level 1 (levels.gd + board.gd)
//   node tests/match3-level1.mjs --sim <kinds> <goal> [cols]x[rows] [runs]   print the numbers only
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const RUNS = 200;

// A small seeded PRNG (mulberry32): the same boards on every run.
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n) => Math.floor(next() * n) };
}

function matches(g, cols, rows) {
  const hit = new Set();
  for (let r = 0; r < rows; r++) {
    let run = 1;
    for (let c = 1; c <= cols; c++) {
      if (c < cols && g[r][c] >= 0 && g[r][c] === g[r][c - 1]) { run++; continue; }
      if (run >= 3) for (let i = 0; i < run; i++) hit.add(r * cols + c - 1 - i);
      run = 1;
    }
  }
  for (let c = 0; c < cols; c++) {
    let run = 1;
    for (let r = 1; r <= rows; r++) {
      if (r < rows && g[r][c] >= 0 && g[r][c] === g[r - 1][c]) { run++; continue; }
      if (run >= 3) for (let i = 0; i < run; i++) hit.add((r - 1 - i) * cols + c);
      run = 1;
    }
  }
  return hit;
}

const swap = (g, a, b) => { const t = g[a[0]][a[1]]; g[a[0]][a[1]] = g[b[0]][b[1]]; g[b[0]][b[1]] = t; };

// The greedy bot's swap: the one that lines up the most pieces, or null when there is no move.
function bestSwap(g, cols, rows) {
  let best = null;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const b = [r + dr, c + dc];
      if (b[0] >= rows || b[1] >= cols) continue;
      swap(g, [r, c], b);
      const n = matches(g, cols, rows).size;
      swap(g, [r, c], b);
      if (n > 0 && (!best || n > best.n)) best = { n, a: [r, c], b };
    }
  }
  return best;
}

function newBoard(kinds, cols, rows, R) {
  for (;;) {
    const g = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const ok = [];
        for (let k = 0; k < kinds; k++) {
          const line = (c >= 2 && row[c - 1] === k && row[c - 2] === k) || (r >= 2 && g[r - 1][c] === k && g[r - 2][c] === k);
          if (!line) ok.push(k);
        }
        row.push(ok[R.int(ok.length)]);
      }
      g.push(row);
    }
    if (matches(g, cols, rows).size === 0 && bestSwap(g, cols, rows)) return g;
  }
}

// Clear -> gravity -> refill, until no line is left. Returns the pieces cleared.
function resolve(g, kinds, cols, rows, R) {
  let total = 0;
  for (;;) {
    const m = matches(g, cols, rows);
    if (m.size === 0) return total;
    total += m.size;
    for (const i of m) g[Math.floor(i / cols)][i % cols] = -1;
    for (let c = 0; c < cols; c++) {
      const kept = [];
      for (let r = rows - 1; r >= 0; r--) if (g[r][c] >= 0) kept.push(g[r][c]);
      while (kept.length < rows) kept.push(R.int(kinds));
      for (let i = 0, r = rows - 1; r >= 0; r--, i++) g[r][c] = kept[i];
    }
  }
}

// Moves the greedy bot needs to clear `goal` pieces (a board with no move is reshuffled, not a move).
function play(kinds, goal, cols, rows, seed) {
  const R = rng(seed);
  let g = newBoard(kinds, cols, rows, R), cleared = 0, moves = 0;
  while (cleared < goal && moves < 500) {
    const s = bestSwap(g, cols, rows);
    if (!s) { g = newBoard(kinds, cols, rows, R); continue; }
    swap(g, s.a, s.b);
    cleared += resolve(g, kinds, cols, rows, R);
    moves++;
  }
  return moves;
}

export function measure({ kinds, goal, cols, rows, limit = Infinity, runs = RUNS }) {
  const mv = [];
  for (let i = 0; i < runs; i++) mv.push(play(kinds, goal, cols, rows, 1000 + i));
  mv.sort((x, y) => x - y);
  return {
    median: mv[Math.floor(runs / 2)], min: mv[0], p10: mv[Math.floor(runs / 10)], p90: mv[Math.floor(runs * 0.9)],
    max: mv[runs - 1], oneMove: mv.filter((m) => m <= 1).length, wins: mv.filter((m) => m <= limit).length, runs,
  };
}

const show = (s) => `moves to clear: median ${s.median}, min ${s.min}, p10 ${s.p10}, p90 ${s.p90}, max ${s.max}; ` +
  `won in 1 move ${s.oneMove}/${s.runs}; won within the limit ${s.wins}/${s.runs}`;

// The rule's level-1 line, e.g. "Level 1 (8x8): 5 kinds, goal 50 pieces, 25 moves; the greedy bot's median 5-8 moves".
export function ruleFromGenre(text) {
  const m = text.match(/Level 1 \((\d+)x(\d+)\): (\d+) kinds, goal (\d+) pieces, (\d+) moves; the greedy bot's median (\d+)-(\d+) moves/);
  if (!m) return null;
  const [cols, rows, kinds, goal, limit, floor, ceiling] = m.slice(1).map(Number);
  return { cols, rows, kinds, goal, limit, floor, ceiling };
}

// A game's level 1: the first entry in levels.gd with goal / moves / kinds, the size from board.gd.
// A dev tool for one game, not a full parser: it takes the first {…} in levels.gd as level 1 and treats every goal as
// pieces cleared (a colour or score goal is not modelled).
function ruleFromGame(dir) {
  const gd = readdirSync(dir).filter((f) => f.endsWith(".gd")).map((f) => readFileSync(join(dir, f), "utf8"));
  const lv = readFileSync(join(dir, "levels.gd"), "utf8");
  const num = (src, key) => { const m = src.match(new RegExp(`"${key}"\\s*:\\s*(\\d+)`)); return m ? Number(m[1]) : null; };
  const first = lv.slice(lv.indexOf("{"), lv.indexOf("}") + 1);
  const size = (key) => { for (const s of gd) { const m = s.match(new RegExp(`const ${key}\\s*:?=\\s*(\\d+)`)); if (m) return Number(m[1]); } return null; };
  return { cols: size("COLS") ?? 8, rows: size("ROWS") ?? 8, kinds: num(first, "kinds"), goal: num(first, "goal"), limit: num(first, "moves") };
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--sim") {
    const [kinds, goal] = [Number(args[1]), Number(args[2])];
    const [cols, rows] = (args[3] ?? "8x8").split("x").map(Number);
    const s = measure({ kinds, goal, cols, rows, runs: Number(args[4] ?? RUNS) });
    console.log(`${cols}x${rows} kinds ${kinds} goal ${goal}: ${show(s)}`);
    return;
  }
  const fails = [];
  let rule;
  if (args[0]) {
    const dir = args[0];
    if (!existsSync(join(dir, "levels.gd"))) { console.error(`no levels.gd in ${dir}`); process.exit(1); }
    rule = ruleFromGame(dir);
    const genre = ruleFromGenre(readFileSync(join(here, "../genres/puzzle/GENRE.md"), "utf8"));
    rule.floor = genre?.floor ?? 5;
    if (genre && rule.kinds < genre.kinds) fails.push(`level 1 has ${rule.kinds} kinds; the rule asks for at least ${genre.kinds}`);
    console.log(`${dir} level 1: ${rule.cols}x${rule.rows}, ${rule.kinds} kinds, goal ${rule.goal}, ${rule.limit} moves`);
  } else {
    rule = ruleFromGenre(readFileSync(join(here, "../genres/puzzle/GENRE.md"), "utf8"));
    if (!rule) {
      console.error("FAIL genres/puzzle/GENRE.md states no level-1 numbers (\"Level 1 (8x8): K kinds, goal N pieces, M moves; the greedy bot's median A-B moves\")");
      process.exit(1);
    }
    console.log(`GENRE.md level 1: ${rule.cols}x${rule.rows}, ${rule.kinds} kinds, goal ${rule.goal}, ${rule.limit} moves, median ${rule.floor}-${rule.ceiling}`);
  }
  const s = measure(rule);
  console.log(show(s));
  if (s.oneMove > 0) fails.push(`${s.oneMove}/${s.runs} boards won in 1 move (one cascade does the level)`);
  if (s.median < rule.floor) fails.push(`median ${s.median} moves is below the floor ${rule.floor}`);
  if (rule.ceiling && s.median > rule.ceiling) fails.push(`median ${s.median} moves is above ${rule.ceiling}: level 1 is no longer easy`);
  if (s.wins < 0.99 * s.runs) fails.push(`only ${s.wins}/${s.runs} won within ${rule.limit} moves`);
  for (const f of fails) console.error(`FAIL ${f}`);
  if (fails.length) process.exit(1);
  console.log("match3-level1: ok");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
