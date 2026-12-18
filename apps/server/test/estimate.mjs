// The estimate against real charges (PLAN package 10, 2026-12-18), no database:
//   npm run test:estimate -w @typeplay/server   (also part of the server's `npm run check`; reads src/credits/credits.ts)
// test/estimate-charges.json holds the measured built answers (live beta 1 and this PC's agent runs; how it was made is
// in its "about"). The table (credits.ts TABLE / EFFORT_FACTOR) was set on all of them, so this is a fit check that fails
// on drift, not a held-out test. For every group (kind, AI, effort) with at least 8 builds, the estimate the app shows
// (credits.ts `estimate`) must be:
//   - within 20% of the group's median charge (what a build of that kind usually costs);
//   - never below that median (it may not promise less than half the builds cost);
//   - an upper end ("up to", the hold) that at least 80% of the group's builds stayed under.
// The real held-out result is printed under it, not held to: each group split by day into halves (the JSON's "set"), a
// number set from the first half alone (its median) against the second half's median. It says how far one half of the
// builds predicts the other, which is why the app shows a range (lib/format.ts) where a group spreads.
// Groups with fewer builds are printed, not held to it. New measurements go into the JSON (`admin:live stats --charges`);
// when a group drifts past 20%, recalibrate TABLE / EFFORT_FACTOR and docs/pricing.md, never the test's limits.
import { readFileSync } from "node:fs";
import { estimate } from "../src/credits/credits.ts";

const { rows } = JSON.parse(readFileSync(new URL("./estimate-charges.json", import.meta.url), "utf8"));
/** The table before 2026-12-18 (beta 1, 2026-11-19), to print the old error beside the new one. */
const OLD = {
  table: { edit: { fast: [0.4, 0.2, 0.7], smart: [4.5, 2.5, 9], best: [10, 3, 14] }, new: { fast: [4.5, 3, 8], smart: [15, 10, 22], best: [45, 25, 60] } },
  factor: { new: { low: 0.9, medium: 1, high: 1.25 }, edit: { low: 0.8, medium: 1, high: 2 } },
};
const oldEstimate = (kind, model, effort) => OLD.table[kind][model].map((c) => Math.max(1, Math.round(c * OLD.factor[kind][effort] * 10)) / 10);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (x) => `${x >= 0 ? "+" : ""}${Math.round(x * 100)}%`;

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? "  ok  " : "  FAIL"} ${what}`);
  if (!cond) failures++;
};

const groups = new Map();
for (const r of rows) {
  const k = `${r.kind} ${r.model}/${r.effort}`;
  groups.set(k, [...(groups.get(k) ?? []), r]);
}
let tested = 0;
const errs = { old: [], new: [] };
// "Charged more than the app said": before 2026-12-18 the app showed one number (the typical, "about 4.5 credits"); now
// it shows the range from the typical to the upper end ("about 5-8 credits", lib/format.ts estimateText).
const over = { old: 0, new: 0, n: 0 };
const heldOut = [];
for (const [k, list] of [...groups.entries()].sort()) {
  const { kind, model, effort } = list[0];
  const est = estimate(kind, model, "ultra", effort);
  const [oldTypical] = oldEstimate(kind, model, effort);
  const all = list.map((r) => r.credits);
  const train = list.filter((r) => r.set === "train").map((r) => r.credits);
  const test = list.filter((r) => r.set === "test").map((r) => r.credits);
  if (all.length < 8) {
    console.log(`  --   ${k}: ${list.length} builds, too few (median ${median(all)}; the app shows ${est.typical}, ${est.low}-${est.high})`);
    continue;
  }
  tested++;
  const m = median(all);
  const err = (est.typical - m) / m;
  const oldErr = (oldTypical - m) / m;
  errs.new.push(Math.abs(err));
  errs.old.push(Math.abs(oldErr));
  const under = all.filter((c) => c <= est.high).length / all.length;
  over.old += all.filter((c) => c > oldTypical).length;
  over.new += all.filter((c) => c > est.high).length;
  over.n += all.length;
  ok(Math.abs(err) <= 0.2, `${k}: shows ${est.typical} against the median ${m} of ${all.length} builds: ${pct(err)} (was ${oldTypical}: ${pct(oldErr)})`);
  ok(est.typical >= m, `${k}: ${est.typical} is not below the median charge (${m})`);
  ok(under >= 0.8, `${k}: ${Math.round(under * 100)}% of the builds stayed under the upper end ${est.high}`);
  if (train.length && test.length) {
    const t = median(train);
    const h = median(test);
    heldOut.push({ k, t, h, err: (t - h) / h, inRange: h <= est.high, top: est.high, n: `${train.length}/${test.length}` });
  }
}
ok(tested >= 6, `${tested} groups held to their charges`);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
console.log(`\nMean error of the typical against the medians: new ${Math.round(mean(errs.new) * 100)}%, old ${Math.round(mean(errs.old) * 100)}% (worst: new ${Math.round(Math.max(...errs.new) * 100)}%, old ${Math.round(Math.max(...errs.old) * 100)}%)`);
console.log(`Builds charged more than the app said before Build: new ${over.new} of ${over.n}, old ${over.old} of ${over.n} (old: one number, the typical; new: up to the upper end)`);
console.log(`\nHeld out (printed, not held to): a number set from the first half's median against the second half's median`);
for (const g of heldOut) console.log(`  ${Math.abs(g.err) <= 0.2 ? "within" : "MISS  "} ${g.k} (${g.n}): ${g.t} against ${g.h}, ${pct(g.err)}; the second half's median ${g.inRange ? "is at or under" : "is ABOVE"} the top the app shows (${g.top})`);
console.log(`  ${heldOut.filter((g) => Math.abs(g.err) <= 0.2).length} of ${heldOut.length} groups within 20%; mean ${Math.round(mean(heldOut.map((g) => Math.abs(g.err))) * 100)}%`);
if (failures) {
  console.log(`\n${failures} failed: the estimate drifted from what builds are charged. Recalibrate credits.ts TABLE / EFFORT_FACTOR on test/estimate-charges.json (and docs/pricing.md, site.ts).`);
  process.exit(1);
}
console.log("The estimate matches the real charges.");
