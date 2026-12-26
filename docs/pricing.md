# Pricing, credits, refunds and fees: decided

Decided by Luka on 2026-10-16 (parked #9 closed). The analysis behind it: the private page
"What a Game Costs" (https://claude.ai/code/artifact/7354ec85-75d1-484c-b8c6-d47df0647693), the
market research in `docs/research/competitor-pricing.md` (10-14) and
`docs/research/pricing-2026-10-16.md` (10-16: website and app builders re-checked, refunds, Paddle
fees), and the full game-builder analysis in `docs/research/competitors.md`. The site reads every
number from `apps/web/src/content/site.ts` (`plans`, `credits`, and `estimates`, the app's own estimate); legal text in
`legal.ts`. `npm run check` fails when those differ from `apps/server/src/credits/credits.ts`
(`apps/web/scripts/numbers-check.mjs`).

## The plans

Names are game graphics settings (Luka). **Every paid plan has the same AI** (Fast, Smart and
Best on every message); a bigger plan only buys more credits per dollar. The pricing page says
so in its lead and in "Does Ultra make better games?".

| Plan | Price a month | Credits a month | $ per credit | Per dollar vs Medium | Extras |
|---|---|---|---|---|---|
| Free | $0 | 20, at most 5 a day (10 on the first day) | | | Fast only; play + share link; badge; no export; no packs |
| **Medium** | $20 | 100 | $0.20 | | Fast/Smart/Best, exports as they arrive, no badge, version history, carry-over, packs |
| High | $50 | 275 | $0.182 | +10% | everything in Medium, two builds at once |
| Ultra | $100 | 600 | $0.167 | +20% | everything in High, new genres first |
| Ultra+ | $200 | 1,300 | $0.154 | +30% | everything in Ultra, priority help by email |
| Credit pack | $10 once | 40 | $0.25 | | paid plans only; lasts 12 months |

- **US dollars in every country**, tax added at checkout by Paddle (`tax_mode: "external"`).
  Local currencies later, with rounded prices per country through Paddle's price overrides
  (Claude has charged rupees in India since 2026-07; ChatGPT uses £/€/₹); not before launch.
- **Monthly only until launch.** Yearly plans later, at "2 months free".
- **Unused plan credits carry over one month**, capped at one month's amount, while subscribed.
  Free credits never carry over. Pack credits last 12 months.
- **Spend order:** free daily credits, then the oldest plan credits, then packs.
- **Upgrades** apply at once (Paddle `prorated_immediately`, the extra credits added); downgrades
  at the next renewal.
- **Exports** cost no credits on paid plans (our CPU). iOS, when it comes, is charged in credits
  for the cloud-Mac minutes.

## The credit

**1 credit = $0.06 of AI work** (Anthropic API at list price). It sells for $0.20 on Medium, so
the price of AI to the user is 3.3× its cost. "100 credits for $20" is the market's standard
number (Rork, a0.dev, Base44, Emergent all sell exactly that).

- A message is charged for the work it actually did (tokens × model price ÷ $0.06), rounded up
  to 0.1 credit, minimum 0.1. A bigger game or a longer prompt costs more credits; one credit is
  always the same amount of AI, so no single message can lose money.
- The estimate shows next to the send button before it runs. A message whose estimate passes
  **25 credits** on a paid plan (8 on Free, 2026-11-19: just above a Fast new game's high, so a typical one goes
  straight through and one at high effort, up to 10, asks; it was 3) stops and asks first. From 10 credits up the
  estimate shows in whole credits ("about 56"; "up to 57" for 56.3, an upper bound rounded up), below 10 with one
  decimal ("about 4.5"); charges and balances keep their 0.1 (2026-11-19).
- A build the model refuses costs nothing; a build that fails our check is retried free, and if
  it still fails its credits come back automatically.
- **A build the player stops** (2026-12-26, HQ V2 #28 on proposal P2 of `docs/audit-2026-12-25.md`): on a paid plan it is
  charged the AI it used until the Stop, at the normal rate, never more than the run's own cap or what the payer has, and
  Stop asks first. Free still: any Stop on the Free plan (it counts for the account's $1 a day of unfinished builds), a
  build still waiting in line, one that failed by itself before the Stop, one the model refused and one our server broke.
  A first build on Fast that the player can already play (2026-12-26) is charged on every plan when it stops there: the game
  is theirs. Free pays for the part they have, a paid plan for what the AI used until the Stop. When a later part of it fails by
  itself, only the part they have is charged, on every plan.
  Deleting the game, leaving it or being removed from it while the build runs is the same Stop. In a game with several
  people the owner pays, as for a finished change, whoever stops it.
- **The size check** (10-29): before a change on Fast or Smart is built, one cheap Haiku call (~$0.0003-0.001)
  judges whether it fits that AI (Fast: one change; Smart: a few, or one new feature). It is part of the
  message's charge, like the reply rewrite and the next-step ideas. Too big: nothing is built, and the answer says
  what to send instead (or the bigger AI, when the plan has it), charged as any answer: 0.1 credit. Best is not checked.
- **The Google Play wizard** (11-22, paid plans, like the Android export): **no credits, no AI**. The listing texts,
  the pre-upload check, the content-rating answers and the privacy policy are written by code from what the game already
  has (its AI-written public line was paid for at build time); the 512 icon is a crop by the API. The one cost is the
  store-pictures capture: about 5 CPU-minutes a set (Godot web export + the hidden browser; 321 CPU-s measured on this
  PC), at most 6 sets a game a day: on the CPX32 ($42.59 a month for 4 vCPU) about $0.0012 of server time a set,
  0.02 credit's worth, so not charged. Storage: one set per game, about 1 MB. The AAB itself is the Android export's
  (free, as before).
- **Pictures** (11-04): the pictures attached to a message are part of what the AI reads (up to ~1,500 tokens each, at
  most 10), so they are in the message's metered work and its charge like everything else; no separate price.
- **Questions before a build** (11-04, "Ask me first"; on for new games, off for changes): one cheap Haiku call
  (~$0.0006-0.001 measured) decides whether the idea leaves a real gap. None: it is part of the build's charge, like the
  genre call. Questions: that answer is charged at once like the size check's stop (its calls, at least 0.1 credit) and the
  build after the answers is charged on its own, never asking again; an answer never given costs nothing more.

Typical cost of one message at medium effort. **Source since 2026-11-19: beta 1's measured charges** (the paragraph
under the table; Fast new game from our three local Haiku builds since the 11-04 rules, charged 3.1, 4.6 and 7.6 credits:
`packages/agent/RESULTS.md` attach-ref-robot, `runs.jsonl` real-fast and beta1-fast-frog; the beta's two were from October,
before those rules). The API's estimate
next to the send button is this table (`apps/server/src/credits/credits.ts` `TABLE`); effort moves it per kind: a new
game ×0.9 at low and ×1.3 at high, a change ×0.8 and ×2.15 (2026-12-18). Since 2026-12-18 the app shows the range
"about 5–8 credits" when the top is 25% or more above "usually" (one number otherwise), and the table is tested against
real charges (below, "Measured 2026-12-18").

| Message | AI it runs on | Credits, usually (range) | User price on Medium |
|---|---|---|---|
| Fast edit | Haiku 5.5 | 0.4 (0.2-0.7) | $0.08 |
| Fast new game | Haiku 5.5, 2 steps | 4.8 (3-8) | $0.96 |
| Smart edit | Sonnet 5.5 medium | 4.5 (2.5-9) | $0.90 |
| Smart new game | Sonnet 5.5 medium + genre skill | 18.5 (12.5-23) | $3.70 |
| Best edit | Opus 5.5 medium | 10 (3-14) | $2.00 |
| Best new game | Opus 5.5 medium | 46 (25-60) | $9.20 |

**Measured 2026-12-18** (HQ job `typeplay-estimate-calibration-20261218`; the demo v3 Fast build was shown 4.5 and
charged 7.1, `docs/launch/demo/NOTES.md`). 101 real charges: beta 1's 56 built answers on live (10-17 to 11-19, read
with `npm run admin:live -w @typeplay/server -- stats --charges`: one line per answer, no account, no words; no players'
builds on live since) and our own ok runs since 10-27 in `runs.jsonl` (Fast new games only since the 11-04 rules). Credits
charged, p10 / median / p90, against what the app showed:

| Group | Builds | p10 / median / p90 | Shown before | Shown now |
|---|---|---|---|---|
| Fast new game, medium | 17 | 2.7 / 4.6 / 7.1 (max 7.6) | 4.5 | 4.8, shown "5–8" |
| Smart new game, medium | 9 | 12.7 / 18.2 / 23 | 15 | 18.5, shown "about 19" (top 23) |
| Best new game, high | 11 | 39.3 / 58 / 63 (max 76.3) | 56.3 | 59.8, shown "60–78" |
| Best new game, medium | 3 | median 45.5 | 45 | 46, shown "46–60" |
| Fast edit, medium | 20 | 0.2 / 0.4 / 0.7 (max 2.4) | 0.4 | 0.4, shown "0.4–0.7" |
| Smart edit, medium | 8 | median 4.15 | 4.5 | 4.5, shown "5–9" |
| Smart edit, high | 14 | median 8.5 | 9 | 9.7, shown "10–20" |
| Best edit, high | 11 | median 21.5 | 20 | 21.5, shown "22–31" |
| Best edit, medium | 7 | median 9.7 | 10 | 10, shown "10–14" |

Why the demo build cost more than shown: one number was shown for a wide spread (6 of 17 Fast new games cost more than
5); puzzle builds since the 12-17 genre work (the level-1 bot test, the goal set from the game's own bot, 3 levels) cost
more than arcade ones (median 5.9 vs 4.5; their core step $0.20-0.37 vs $0.11-0.34; the demo's was $0.372, 34 turns); the
side calls (reply, ideas, pitch, icon, size check) grew from ~$0.003 to ~$0.017 a build since the 12-04 icon, +0.3
credit. No retries. Smart new games, Best new games at high and Best changes at high showed a "usually" below their median.

The test (`apps/server/test/estimate.mjs` on `test/estimate-charges.json`, part of the server's `npm run check`) is a fit
check, not a held-out test: the table was set on all 101 charges. For each group of 8+ builds "usually" must be within
±20% of the group's median and never below it, and at least 80% of its builds must cost no more than the range's top; it
fails when new charges drift. Against those medians: mean error 5% new, 6% old; worst 14% new (Smart change at high, +14%)
vs 18% old (Smart new game, -18%); the old table was below the median in 4 of 7 groups, and 43 of 90 of these builds cost
more than the old "usually" vs 1 of 90 above the new range's top. **Held out for real** (printed by the same test, not held
to it): each group split by day into halves, a number set from the first half's median misses the second half's median by
more than 20% in 3 of 7 groups (Smart new game +25%, Fast change -22%, Best change at high -41%; mean 14%), so one number
can't be promised within 20% from this much data; the app shows a range for those spreads, and in all 7 groups the second
half's median is at or under the range's top. Smart new game's start minimum (the range's low end) went from 10 to 12.5
credits; Free's start rule is unchanged (what is left of the day's credits must cover the low end, 3 for a Fast new game).
A genre factor (puzzle dearer) is not in: 3 puzzle builds are too few.

**Measured 2026-11-19 in beta 1** (live, read with `npm run admin:live -w @typeplay/server -- stats`; 54 built answers
of 9 testers, 10-27 to 11-16; credits charged, p10 / median / p90, against the estimate the app showed then). New games:
Best at high effort 31.7 / 56.3 / 61.4 (10; shown 30.6, 23.4-43.2: 8 above its high), Best at medium 43.8 / 45.5 / 46
(3; shown 17), Smart at medium 20.1 (1; shown 6.7), Fast 1.1 and 1.7 (2; shown 1.7, 1.2-2.1). Changes: Best at high
5.4 / 21.5 / 24.6 (11; shown 5.9), Best at medium 0.8 / 9.7 / 23.6 (7; shown 3.3), Smart at medium 2.7 / 4.4 / 8.9 (7;
shown 1.3, all 7 above its high), Fast at medium 0.2 / 0.4 / 0.7, at most 2.4 (13; shown 0.3, 4 above its high). Our
own runs agree (`packages/agent/RESULTS.md`, `runs.jsonl`): Sonnet medium new games since 10-27 cost 9-23 credits (27
builds), Opus high new games 32-78 (the six showcase games). So the old table understated Smart and Best 2-4×; the
table above is these numbers. The 1 credit = $0.06 rule held ($0.060 of AI per credit charged). With them a paid plan
asks first (over 25) for every Best new game and for a Smart new game or a Best change at high effort; Free (Fast only)
asks first over 8, so only a Fast new game at high effort (up to 10).

**Measured 2026-10-18 with the "look finished" rules and the tower-defence / racer skills**
(`packages/agent/RESULTS.md` "10-17 night", one run each): new games cost 2-3× the table's
rows because they do more. Fast: a small racer 6.3 credits ($0.38), a big tower defence 8.2
($0.49; 4.4 at effort low, same layout), a 10-level match-3 13 ($0.78). Smart: racer 13 ($0.78), big tower defence 18 ($1.08).
Best on the same big prompts: 51-69 ($3.04-4.15). The table's "usually" numbers stay until the
beta measures real prompts; the estimate next to the send button must use the real model and
prompt size, not these averages.

**Measured 2026-10-19: chat edits on big games** (`packages/agent/RESULTS.md` "chat edits on big games": five
Opus-built showcase games of 2,000-2,600 lines, 19 Fast and 4 Smart edits typed like a player, each checked, tested and
measured; 31 runs with the re-runs; every one passed on the first attempt, none rolled back). **Fast edit: median 0.3 credits, range
0.2-1.4** (a number, a look or a small fix 0.2-0.4; a new mechanic, map, level, track or button 0.6-1.4): the table's 0.3
holds, its range 0.1-0.5 does not (8 of 19 cost more). **Smart edit: median 1.75, range 1.0-3.6** (table: 1.3, 0.8-2.1); on the
same four prompts Smart cost 5-6× Fast's credits (7-10× the dollars) for the same result. Edits do not get dearer with the
size of the game; a new mechanic does (the model's thinking, and crossing Haiku's 100K step adds about a third). So "350 Fast
edits" per 100 credits is ~200-230 at the mean (0.44-0.51 credits) and ~250-330 at the median (0.3-0.4), and the Fast range the app shows next to the
send button understates a new mechanic by up to 3×. Nothing above is changed in the table or on the site: the numbers
are Luka's call (parked, "For Luka's website review"). (2026-11-19: the table and the site changed to beta 1's numbers, above.)

What a plan buys (Smart new game 18.5, Best new game 46, Fast new game 4.8, Fast edit 0.4; 2026-12-18): Medium ≈ 5 Smart
new games, 2 Best, or 250 Fast edits (≈ 3 Smart games with 20 Fast edits each); High ≈ 14 Smart or 5 Best; Ultra ≈ 32
or 13 Best; Ultra+ ≈ 70 or 28 Best. Free ≈ 4 Fast new games or 50 Fast edits. The plan cards (`site.ts`) say these: Free
"about 4 Fast new games", Medium "about 5 Smart new games, 2 Best, or 250 Fast changes", High to Ultra+ "about N Smart
new games or N Best", computed from the estimate's "usually" and rounded down. Under the plans, "What credits buy"
(2026-11-20) shows one message per row and AI, with its dollars at Medium's $0.20: a change and a simple new game at the
estimate's "usually", a big new game (levels, menus, upgrades) at the top of its range, "about" (nothing caps a charge: you pay for the
work a message did, so a very big game can cost more; since 2026-12-01 a run stops at 3× its estimate's top (at least 5 credits) or at the
credits the user has, whichever is less, and is charged at most that: `credits.ts` `RUN_LIMIT_HOLDS`). (Before, from the old
table: Medium ≈ 15 Smart, 6 Best or 350 Fast edits; High ≈ 41; Ultra ≈ 90; Ultra+ ≈ 195; Free ≈ 12 Fast new games.)

**Against the market:** per credit we sit on the market line ($0.20). Per game we are still
below the paid game builders (vendor figures: Jabali $0.67-1, SEELE $1.30-15, Rork $4-8, Tesana
$8-12; real finished-game costs in `competitors.md` are higher still). Per edit we are the
cheapest. Luka chose the $0.06 credit over $0.09 so the price sits mid-market instead of lowest.

## What each plan keeps

Fee and tax model: Paddle 5% + $0.50 on the price **plus** tax (average tax assumed 12%), our 1%
Small Business tax on what Paddle pays out, 18% Georgian reverse-charge VAT on the Anthropic bill
(unless the accountant finds it reclaimable, parked #2). The buyer's own VAT/sales tax is added
on top and paid by Paddle; it is not ours.

| Plan | Paddle fee | Tax | AI + VAT, every credit used | We keep, every credit used | We keep at 60% use |
|---|---|---|---|---|---|
| Medium $20 | $1.62 | $0.18 | $7.08 | **$11.12 (56%)** | $13.95 (70%) |
| High $50 | $3.30 | $0.47 | $19.47 | **$26.76 (54%)** | |
| Ultra $100 | $6.10 | $0.94 | $42.48 | **$50.48 (50%)** | |
| Ultra+ $200 | $11.70 | $1.88 | $92.04 | **$94.38 (47%)** | |
| Pack $10 | $1.06 | $0.09 | $2.83 | **$6.02 (60%)** | |

Not in these numbers: servers (€7-50/month), Supabase ($25/month from launch), payouts (~$15 SWIFT
each to a Georgian bank; Payoneer may be cheaper), refunds (Paddle keeps its fee), chargebacks
($20 each, never returned). Paid users can't push us below zero because every message is charged
at its real cost; only free users and fixed costs can.

## The free plan

20 credits a month, at most 5 a day, Fast only. One account can cost at most **$1.42** a month.
**The first day has 10** (2026-12-26, the audit's P1): the UTC day the account was made. A first Fast game takes about 4.5, so a
day of 5 refused the first change. It is at most $0.30 more AI that day and nothing more in the month. An email that closed an
account in the last 90 days gets no second first day (`ledger.service.ts` `balance`, `credits.ts` `FREE_FIRST_DAY_CREDITS`).
Break-even: a Medium user at 60% use leaves $13.95, so at 3% of free users paying, the average
free account may cost $0.42 (5.9 credits); with 60% light users (1.5 credits), 30% medium (5) and
10% at the cap, the average is 4.4. These shares are assumptions until the beta measures them.
**Kill switch:** free builds stop for the day once free use passes $20 of AI (~280 credits).
Google sign-in only.

## Refunds

**Within 14 days of any payment, for any reason, we refund the credits not yet used** (price ×
unused share of that payment's credits). After 14 days: billing mistakes and legal duties only.
Cancel any time; the plan runs to the end of the paid period. A refund of a plan payment also cancels
the subscription, so nothing renews (Luka, 2026-10-25/26: now for the month's payment, at the period's
end for an upgrade's, never for a pack's); a chargeback, on any payment, cancels it the same way. Text:
`legal.ts` `refunds`.

Why not "no refunds" like Lovable, Bolt, Base44 and Rosebud: they sell through Stripe as the
seller. Paddle, our merchant of record, may refund any buyer within 14 days at its own discretion
and charge it to us (seller terms §10), and EU/UK law gives 14 days anyway. Since the CJEU's
Sky Österreich ruling (C‑234/25, 9 July 2026) a service like ours is a *digital service*, so an
EU buyer can withdraw after using it and pays for what was used. A "no refunds" page would leave
refunds to Paddle's case-by-case calls, risk the review, and push people to chargebacks ($20 each;
Paddle suspends above 0.65%). The unused-share rule is the same as "no refunds" for anyone who
used their credits, and costs us nothing (used credits are paid for).

## Paddle fees (2026)

5% + $0.50 per sale, on the total including tax; no monthly fee; cards, PayPal and subscriptions
the same. Under $10: bespoke pricing (so the pack is $10). Refunds: Paddle keeps its fee.
Chargebacks and pre-chargeback alerts: $20 each. Currency conversion into the payout currency:
mid-market + 2%. Payouts monthly by the 15th, from $100. We receive $18.50 from a $20 US sale,
$18.31 from a German one ($23.80 with VAT), $47.00 from $50, $9.00 from a $10 pack.

## For the payment code (package 7)

- Our own ledger: Paddle sells prepaid credits as one-time products and plans, but keeps no usage
  balance. Every credit grant records its Paddle transaction id, so a refund can be computed per
  payment; the refund is a partial adjustment and its credits are removed.
- Checkout: our own tick box before Paddle opens (EU wording): "Start now: I ask TypePlay to begin
  right away. If I withdraw within 14 days, I pay for the credits I've used. Once all credits from
  this purchase are used, I can no longer withdraw." Store the time and wording version; repeat it
  in the confirmation email.
- Account → Billing links to Paddle's customer portal (cancel; EU "withdraw from contract here").
- A yearly reminder email to every subscriber (California automatic-renewal law); the UK
  subscription rules start in January 2027 (6-monthly reminders).
- Keep a usage log per message, so a Paddle refund review can see what was used.
- Credits wording everywhere: a prepaid allowance for the AI build service; never coins, wallet,
  balance or gifts (Paddle bans selling stored value).

## Still open

- **Support phone number:** Paddle's seller handbook lists "email and phone" under what sellers
  must show; the domain check names only the policies. Luka decides (parked #19).
- The free-plan numbers and the credit value get re-checked with beta data (real conversion,
  real Smart-edit cost). Giving more credits later is easy; taking them away is not.
