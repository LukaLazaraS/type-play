// What YouTube, creators and ads can bring TypePlay: views -> clicks -> sign-ups -> first game -> payers -> dollars a month.
// Run: node docs/launch/youtube-funnel.mjs      Every input is here at the top; the plan that uses it: youtube-plan.md.
// "est." = our estimate, with the reason. Everything else names its source. All read 2026-12-26 unless dated.

// ---------------------------------------------------------------- INPUTS
const IN = {
  //                      low     middle  high
  clickRate:            [0.003,  0.007,  0.015], // views -> site. Agencies' ranges 0.2-3% (Passo, Creators Agency, OpenSponsorship, LetsReach).
  //                                                Own check: 961 downloads / 628,833 views = 0.15% on a big game download, a floor.
  signUpRate:           [0.04,   0.08,   0.14],  // visitor -> sign-up: marketing-plan.md, freemium benchmarks 4-14%
  firstGameRate:        [0.40,   0.55,   0.70],  // sign-up -> plays a first game: est. (beta 9 of 9 friends, since launch 1 of 3 strangers)
  payRate:              [0.01,   0.03,   0.05],  // sign-up -> pays: marketing-plan.md, 3-5% is good freemium; low = est., cold viewers
  churn:                [0.23,   0.17,   0.12],  // payers lost per month: ChartMogul AI churn report 2025-12 (AI under $50/month keeps 23%
  //                                                of its money after a year = 11.5%/month), RevenueCat 2026 (about 6 of 100 left = 21%/month)
  keptPerPayer:         [11.12,  15.23,  18.14], // $ we keep a month after Paddle, tax and AI (pricing.md): Medium at full use / 90% Medium
  //                                                at $13.95 + 10% High at $26.76 / 80-15-4-1% Medium-High-Ultra-Ultra+. The mixes are est.
  pricePerPayer:        [20,     23,     29.5],  // $ list price of the same mixes; the commission is paid on it
  freeCostPerSignUp:    [0.50,   0.26,   0.26],  // $ of AI a free account uses: pricing.md average 4.4 credits; low = est., heavier use

  own: {
    videosPerMonth: 8,                           // 2 a week: about 2 h of Luka's voice and checks per video
    viewsPer8Videos:    [1336,   27000,  155800],// simulated from 150 new channels, 8 videos of 8-30 min each, 20,000 draws: p25 of the least
    //                                              biased group / between the two groups' medians (12,030 and 42,833) / p75 of all
    shortsPerMonth: 40, viewsPerShort: [500, 3000, 10000], // est.; HQ's newest channel (Bobble the Alien): median 3,907
    shortsClickRate: 13 / 54000,                 // marketing-plan.md: 54,000 Shorts views gave 13 site visits
    shortsHit: 5.69e6 * 52 / 12,                 // HQ's Keyhole in its 5th week, 5.69M views a week (marketing-plan.md), as a month
    // For the odds below: total views of 8 long videos by new channels, 10th 25th 50th 75th 90th percentile (same simulation).
    odds: { "all 150 new channels": [666, 5576, 42833, 155800, 485100], "least biased 89": [190, 1336, 12030, 70900, 147000] },
  },
  creators: {
    videosPerMonth:     [1,      3,      6],     // est.: videos a month from the 30 asked
    viewsPerVideo:      [2500,   13500,  27500], // Clydiie's two sponsored tool videos (2.2K, 3.1K) / half / all of the 30 creators' median typical video
    commission: 0.30, months: 12,                // our offer; SEELE pays 30% for 12 months, Higgsfield 25%, Rosebud 20%
  },
  ads: { budget: 1000, costPerClick: [1.50, 0.70, 0.30] }, // marketing-plan.md: Meta $0.60, Google "ai game generator" $0.26-3.17
  goals: [1000, 5000],
};

// ---------------------------------------------------------------- MATH
const CASE = ["low", "middle", "high"], n0 = (x) => Math.round(x).toLocaleString("en-US"), n1 = (x) => (x < 10 ? x.toFixed(1) : n0(x));
const usd = (x) => (x < 0 ? "-$" : "$") + (Math.abs(x) < 10 ? Math.abs(x).toFixed(2) : n0(Math.abs(x)));
/** Payers alive after `months` of the same number of new payers each month. */
const alive = (perMonth, churn, months) => (perMonth * (1 - (1 - churn) ** months)) / churn;
/** What one payer leaves in his whole life with us. */
const life = (i, kept = IN.keptPerPayer[i]) => kept / IN.churn[i];
const paidOut = (i) => alive(IN.pricePerPayer[i] * IN.creators.commission, IN.churn[i], IN.creators.months); // commission over one payer's life

function month(i, clicks, { commission = 0, spend = 0 } = {}) {
  const signUps = clicks * IN.signUpRate[i], games = signUps * IN.firstGameRate[i], payers = signUps * IN.payRate[i];
  const at12 = alive(payers, IN.churn[i], 12), kept = IN.keptPerPayer[i] - IN.pricePerPayer[i] * commission;
  return { clicks, signUps, games, payers, at12, net: at12 * kept - signUps * IN.freeCostPerSignUp[i] - spend };
}
const row = (name, views, m) =>
  console.log(`${name.padEnd(34)} ${n0(views).padStart(9)} ${n0(m.clicks).padStart(7)} ${n1(m.signUps).padStart(8)} ${n1(m.games).padStart(7)} ${m.payers.toFixed(2).padStart(7)} ${n1(m.at12).padStart(8)} ${usd(m.net).padStart(9)}`);
const head = (t) => console.log(`\n${t}\n${"".padEnd(34)}     views  clicks sign-ups   games  payers paying@12  $/month`);

head("A MONTH OF THE SAME EFFORT (new per month; paying and $/month are after 12 such months, cancellations taken out)");
for (const i of [0, 1, 2]) {
  const o = IN.own, long = o.viewsPer8Videos[i] * (o.videosPerMonth / 8), sh = o.shortsPerMonth * o.viewsPerShort[i];
  row(`Own channel, long videos, ${CASE[i]}`, long, month(i, long * IN.clickRate[i]));
  row(`Own channel, 40 Shorts, ${CASE[i]}`, sh, month(i, sh * o.shortsClickRate));
}
row("Shorts, if one runs like Keyhole", IN.own.shortsHit, month(1, IN.own.shortsHit * IN.own.shortsClickRate));
for (const i of [0, 1, 2]) {
  const v = IN.creators.videosPerMonth[i] * IN.creators.viewsPerVideo[i];
  row(`Creators on 30%, ${CASE[i]}`, v, month(i, v * IN.clickRate[i], { commission: IN.creators.commission }));
}
for (const i of [0, 1, 2]) row(`Ads, $${n0(IN.ads.budget)} a month, ${CASE[i]}`, 0, month(i, IN.ads.budget / IN.ads.costPerClick[i], { spend: IN.ads.budget }));

console.log("\nONE BIG HIT (one video, once)");
for (const views of [100_000, 1_000_000]) for (const i of [0, 1, 2]) {
  const m = month(i, views * IN.clickRate[i]);
  console.log(`  ${n0(views)} views, ${CASE[i].padEnd(6)} ${n1(m.signUps).padStart(6)} sign-ups  ${n1(m.payers).padStart(5)} payers  ${usd(m.payers * IN.keptPerPayer[i])} the first month, ${usd(m.payers * life(i) - m.signUps * IN.freeCostPerSignUp[i])} in all`);
}

// The low and high rows need every input to be bad, or good, at once. Drawn separately (each input between its low and high, the
// middle most likely; views from the two groups' percentiles), 200,000 months a group:
console.log("\nTHE ODDS FOR OUR OWN CHANNEL'S LONG VIDEOS ($/month after a year of 8 a month, inputs drawn separately)");
let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const tri = ([a, b, c]) => { const [l, m, h] = [a, b, c].map(Math.log), u = rnd(), f = (m - l) / (h - l);
  return Math.exp(u < f ? l + Math.sqrt(u * (h - l) * (m - l)) : h - Math.sqrt((1 - u) * (h - l) * (h - m))); };
const quant = (q) => { const x = rnd(), at = [0.1, 0.25, 0.5, 0.75, 0.9]; if (x <= 0.1) return q[0]; if (x >= 0.9) return q[4] * (1 + (x - 0.9) * 10);
  const k = at.findIndex((p) => p >= x), t = (x - at[k - 1]) / (at[k] - at[k - 1]); return Math.exp(Math.log(q[k - 1]) * (1 - t) + Math.log(q[k]) * t); };
for (const [name, q] of Object.entries(IN.own.odds)) {
  const r = Array.from({ length: 200_000 }, () => { const s = quant(q) * tri(IN.clickRate) * tri(IN.signUpRate);
    return { s, d: alive(s * tri(IN.payRate), tri(IN.churn), 12) * tri(IN.keptPerPayer) - s * tri([0.26, 0.3, 0.5]) }; });
  const p = (k, x) => r.map((y) => y[k]).sort((a, b) => a - b)[Math.floor(x * r.length)], over = (d) => ((100 * r.filter((y) => y.d >= d).length) / r.length).toFixed(1);
  console.log(`  ${name.padEnd(22)} half of the months under ${n1(p("s", 0.5))} sign-ups and ${usd(p("d", 0.5))}; one in ten over ${n0(p("s", 0.9))} sign-ups and ${usd(p("d", 0.9))}; $1,000 or more: ${over(1000)}%`);
}

console.log("\nBACKWARDS: what a month needs to hold the goal (new payers replace the ones who cancel)");
for (const goal of IN.goals) for (const i of [0, 1, 2]) {
  const perSignUp = IN.payRate[i] * life(i) - IN.freeCostPerSignUp[i]; // what one sign-up leaves in the long run
  if (perSignUp <= 0) { console.log(`  ${usd(goal)}  ${CASE[i]}: never, a sign-up costs more than it brings`); continue; }
  const signUps = goal / perSignUp, payers = signUps * IN.payRate[i], clicks = signUps / IN.signUpRate[i], views = clicks / IN.clickRate[i];
  console.log(`  ${usd(goal)}  ${CASE[i].padEnd(6)} ${n0(payers / IN.churn[i]).padStart(4)} paying at once = ${n1(payers).padStart(4)} new payers = ${n0(signUps).padStart(6)} sign-ups = ${n0(clicks).padStart(7)} clicks = ${n0(views).padStart(10)} long-video views, every month`);
}

console.log("\nWHAT WE CAN PAY");
for (const i of [0, 1, 2]) {
  const s = IN.payRate[i] * life(i) - IN.freeCostPerSignUp[i], c = s * IN.signUpRate[i];
  console.log(`  ${CASE[i].padEnd(6)} a payer leaves ${usd(life(i))} in all, a sign-up ${usd(s)}, a click ${usd(c)}; a creator's 25,000-view video is worth ${usd(25000 * IN.clickRate[i] * c)}`);
}
console.log("\nWHAT 30% FOR 12 MONTHS GIVES A CREATOR");
for (const i of [0, 1, 2]) {
  const payers = 25000 * IN.clickRate[i] * IN.signUpRate[i] * IN.payRate[i];
  console.log(`  ${CASE[i].padEnd(6)} ${usd(paidOut(i))} per payer over a year, ${usd(payers * paidOut(i))} from a 25,000-view video; we keep ${usd(life(i) - paidOut(i))} per payer`);
}
for (const pct of [0.2, 0.3, 0.4, 0.5]) console.log(`  ${pct * 100}% of Medium's $20 = ${usd(20 * pct)}: we keep ${usd(11.12 - 20 * pct)} (all credits used) to ${usd(13.95 - 20 * pct)} (60% used) a month`);

console.log("\nWHICH NUMBER MOVES THE MONEY MOST (own channel, middle, $/month after a year)");
const base = () => month(1, IN.own.viewsPer8Videos[1] * IN.clickRate[1]).net;
console.log(`  as it is                          ${usd(base())}`);
for (const [k, v, t] of [["clickRate", 0.015, "clicks 0.7% -> 1.5%"], ["signUpRate", 0.14, "sign-ups 8% -> 14%"], ["payRate", 0.05, "payers 3% -> 5%"], ["churn", 0.12, "cancellations 17% -> 12%"]]) {
  const keep = IN[k][1]; IN[k][1] = v; console.log(`  ${t.padEnd(33)} ${usd(base())}`); IN[k][1] = keep;
}
