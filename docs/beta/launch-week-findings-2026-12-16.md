# The open launch's first week: who came, where they stopped, what they cost (2026-12-16)

The open launch (everyone can sign up and buy) has been live since **2026-12-09 ~00:15 Tbilisi** (PLAN.md package 9).
Read on **2026-12-16, 17:14-17:30 UTC**, the same way as beta 1 (`beta1-findings-2026-11-19.md`), through the project's
own read path, `admin:live` (the npm script `admin:live` is `tsx src/admin-live.ts`, run from `apps/server`):
`stats --since 2026-12-09`, `stats` (from the start), `list`, `feedback list`, `health --days 8`, `gallery reports --all`
and `run status` (TypePlay's own runs, read only). Beside these: the API's public `https://api.typeplay.app/health`, and
Cloudflare's zone analytics for typeplay.app (the admin overview's own visits source, `src/admin/cloudflare.ts`) read
with the read-only `CLOUDFLARE_ANALYTICS_TOKEN` from the root `.env` by a script that prints counts only. No write
command, grant, invite or mail; no SQL of our own. Each admin command writes at most one BillingAudit row (who looked).
People are named by role, never by address.

## The short answer

**Almost nobody came.** In 8 days: **2 sign-ups, 0 messages, 0 games, 0 payments.** No outside person (new or from the
betas) sent a single message in the launch week; the last message from any player was on **2026-11-19**. Nothing in the
repo or HQ's notes shows a launch post, an ad, a mail or the demo video (git log since 12-08, `docs/launch/`, parked #16
the demo video and #23 the marketing research both still open; the launch waitlist mail had nobody to go to,
`launch-waitlist-mail.md`). The product side answers: the site, /create, /pricing, /explore and the API return 200, the
API says billing live and ready, sign-up open (`inviteOnly: false`), the runner up, 0 in the queue (`/health`, 17:25 UTC);
TypePlay's own 13 builds this week built. So the next step is bringing people, not product fixes.

## Who

**13 accounts** in the live database (`admin:live list`): Luka's admin account and two more under his name (as beta 1
named them), our test account (10-17), the showcase account, and **8 outside people**:

| Outside people | Joined | Since then |
|---|---|---|
| 5 beta 1 testers (code, Ultra 300) | 10-27 → 11-12 | last message 11-16; 75-300 credits left each (`list`); none came back this week |
| 1 beta 2 person (invited on Free) | 11-19 | built one game on 11-19 (2.8 credits), nothing since |
| **2 launch sign-ups (Free)** | **12-13 and 12-14** | **0 messages** (`stats --since 2026-12-09`: "messages 0 on 0 day(s)") |

Beta 2 invited 13 people on 11-19; **12 of 13 never signed in** (`stats`: "invites 20 (12 never signed in)"; the one who
did is the beta 2 person above). **8 outside people, 2 of them new: a very small sample, so counts only, no rates.**

## The funnel, 2026-12-09 → 12-16 17:15 UTC

| Step | Count | Source |
|---|--:|---|
| Visitors, Cloudflare's daily unique addresses added up | **1,705** (8 days before: 1,176) | Cloudflare `httpRequests1dGroups` 12-09..12-16 (12-16 partial); bots included, see below |
| Page views (HTML) | 1,657 (8 days before: 983) | same |
| /create opened by a browser | ~26 | Cloudflare `httpRequestsAdaptiveGroups` (sampled), HTML, browser user agents |
| /pricing opened by a browser | ~19 | same |
| /explore opened by a browser | ~23 | same |
| Signed up (Google sign-in → account) | **2** | `stats --since 2026-12-09`: "Google sign-ins 2", both with an account (none stopped: no closed-beta page now) |
| Sent a first message | **0** | `stats --since`: funnel "sent a first message 0" |
| A first game built (and the time to it) | **0** (no time to measure) | same |
| A second message | 0 | same |
| Messages on a second day | 0 | same |
| A game shared this week | 0 | `stats --since`: no game made since 12-09; the "shared 6" in its funnel are old games |
| The billing page or checkout opened | not recorded | the API keeps no checkout-open event; `/health`'s Paddle count: 18 events processed, **the last on 2026-10-18** |
| A payment | **0** | `list`: no subscription status on any account, every Free account at its 20; `/health`: no Paddle event since 10-18, so no `transaction.completed` or `payment_failed` since launch |
| Feedback notes / gallery reports | 0 / 0 | `feedback list`, `gallery reports --all` |

**Bots fill most of the visitor count.** Of Cloudflare's sampled HTML requests on typeplay.app this week, the largest
browser family is "Unknown" (5,877 of 10,215) and the largest country Belgium (5,064, a cloud data centre's address
space); curl (789), GoogleBot, YandexBot, BingBot and AppleBot follow, and many of the most requested paths are
scanners hunting for `/.env`, `/.git/config` and WordPress files. Requests from browser user agents: the home page ~796,
/create ~26, /pricing ~19, /explore ~23 in the whole week, and those include HQ's own live checks. **Real people reaching
/create: a few dozen at most; 2 signed up.** The site has no tracker by design, so humans can't be counted closer.

**Where visitors come from: not readable here.** The sign-up source (`User.signupSource`, the first `ref`, `utm_source`
or referring site) is recorded for both sign-ups but shown only on `/admin` → Marketing (Luka's sign-in); no `admin:live`
command prints it. Cloudflare's referrer field is not available on this zone's plan ("does not have access to the field
'clientrefererhost'"). Countries by requests (bot-heavy): Belgium, Georgia, USA, Germany, Netherlands.

## Failed, stopped or refused builds

**No player build this week**, so none failed, stopped or was refused for a player. `health --days 8`'s "12 build(s)
failed" are all TypePlay's own: the 12 players' games' icon runs ("Make a new icon for this game.", Fast/medium, HQ's
icon roll-out) at **2026-12-10 02:36 UTC**, each failed in 2.1-7.5 min at $0.00 (`run status`). The cause: the check
failed games made before `tuning.json` on a missing file the icon run can't add; fixed the same night (`e116c96`,
`run.mjs --icon-only`), and the 12 reruns at 02:48 all built (v2-v15, $0.01-0.03 each). The players saw nothing: those
runs are TypePlay's, in their games' history as our change. Queue: longest wait 6.9 min, none over 10 min, nothing killed
or retried (`stats --since`, "The build queue").

## Cost

| Who | AI cost (what we paid) | Credits charged | Per account | Source |
|---|--:|--:|---|---|
| The 2 launch sign-ups, this week | **$0.00** | 0 | **$0.00** | `stats --since 2026-12-09` |
| All 8 outside people, since 10-27 | $44.01 | 729.1 on answers | $5.50 (the 6 who built: $7.34) | `stats`: the 5 beta 1 testers $43.85 / 726.3, the beta 2 person $0.16 / 2.8 |
| TypePlay's own runs this week (icons, a showcase game) | $0.33 | 0 (free) | | `stats --since`: "TypePlay's own fixes (admin run): 25, AI $0.33"; `health`: "Spend this month: $0.33" |

- **$0.060 of AI per credit charged** over all outside use ($44.01 / 729.1): the 1 credit = $0.06 rule still holds;
  nothing new to test it on this week.
- **The Free plan's cost:** at most 20 credits a month and 5 a day, so at most **$1.20 a month and $0.30 a day of AI per
  account** at $0.06 a credit (`docs/pricing.md` puts the ceiling at $1.42 a month); the kill switch stops all Free builds
  for the day past $20 of AI (`FREE_DAILY_AI_USD`). Measured: the one outside Free account that built (beta 2) cost
  **$0.16 for 2.8 credits** in its first month. This week's Free AI: $0.00.
- **Who hit the limit:** **0 of 3 outside Free accounts** (beta 2 and the 2 launch sign-ups) ran out of the 20 or of a
  day's 5 (`stats`, Free part: "out of the first 20 within 30 days: 0 of 2; out of a day's 5 at least once: 0 of 2", the
  two being the beta 2 person and one of Luka's); 2 of the 3 never ran a build. No paid outside account ran out either
  (the 5 testers hold 75-300).

## What the app says a message costs, against what it charged

No player message was sent this week, so there is nothing new to test. For the record, the estimate table fixed on
11-19 (`6cb6ab1`) against every player charge so far (`stats`, "Answers by kind and AI"); these are mostly the charges
it was fitted to, so it is a consistency check, not a test:

| Kind, AI/effort | Built | Charged: p10 / median / p90 | The app says: about (range) | Above the high |
|---|--:|---|---|--:|
| New game, Best/high | 10 | 31.7 / 56.3 / 61.4 | 56.3 (31.3-75) | 0 |
| New game, Best/medium | 3 | 43.8 / 45.5 / 46 | 45 (25-60) | 0 |
| New game, Smart/medium | 1 | 20.1 | 15 (10-22) | 0 |
| New game, Fast/medium | 3 | 1.1 / 1.7 / 2.7 | 4.5 (3-8) | 0 |
| Change, Best/high | 11 | 5.4 / 21.5 / 24.6 | 20 (6-28) | 0 |
| Change, Best/medium | 7 | 0.8 / 9.7 / 23.6 | 10 (3-14) | 1 |
| Change, Best/low | 1 | 3.2 | 8 (2.4-11.2) | 0 |
| Change, Smart/medium | 7 | 2.7 / 4.4 / 8.9 | 4.5 (2.5-9) | 0 |
| Change, Fast/medium | 13 | 0.2 / 0.4 / 0.7 | 0.4 (0.2-0.7) | 1 |

2 of 56 built answers above the high (was 33 of 40 Smart and Best before the fix). The only build made after the fix,
by a real person who saw the new estimate: the beta 2 person's Fast new game on 11-19, **2.7 charged against "about 4.5
(3-8)"**: below, as it should be (a hold never charges more).

## The next steps, ranked by what they bring in money

At this week's pace (2 sign-ups in 8 days, 0 builds) and `docs/pricing.md`'s planning share of 3% of Free users paying,
one paying user needs ~33 sign-ups: **about 130 days**. Every product fix below the first two waits on people arriving.

| # | Step | Its number | Size (job-shape.md) | Needs Luka |
|---|---|---|---|---|
| 1 | **Bring people: the marketing research and its first posts**, each with a `?ref=` link so `/admin` → Marketing shows what works; the demo video's place on the home page is ready (`content/demo.ts`) | 2 sign-ups and 0 builds in 8 days; nothing was posted at the launch; ~33 sign-ups per payer at 3% | medium (the research, `docs/launch/marketing-research.md`'s brief) + posts | Yes: his word starts parked #23; the demo video is his ~4 h (parked #16) |
| 2 | **Tell the 17 warm people it is open**: the 12 beta 2 invitees who never signed in and the 5 beta 1 testers idle since 11-16 (75-300 credits each), one plain mail each from Luka's Gmail in the automation Edge, as beta 2's on 11-19 | beta 2's mail brought 1 of 13 in; the testers' 3 weeks were $43.85 of AI for 726 credits, ~$145 at list price | tiny to small | No (HQ sends as on 11-19); the beta 1 testers are his friends and family, so a word from him may work better. **HQ, 12-16: not the 12 invitees.** Beta 2's mail promised no further mail unless they reply (`beta2-2026-11-19.md`, "After") |
| 3 | **Why 2 of 2 new sign-ups sent no message**: a live walk-through as a brand-new Free account (Google sign-in → /create → first message) at desktop and phone width, and what the first screen asks of a stranger | 0 of 2 sent a first message (beta 1: 9 of 9, all invited friends) | small | No |
| 4 | **The launch numbers readable without Luka's sign-in**: an `admin:live overview` read command printing what `/admin` overview and Marketing show (sign-up source, plays and active users for 7 days, the funnel) | 3 figures this doc needed are `/admin`-only: source, plays this week, active users | small (a read script; `npm run check`) | No |
| 5 | **One real purchase on the live checkout** (Medium $20, refunded after), PLAN package 9's "Left" | 0 Paddle events since 10-18: the live checkout has never taken a real payment end to end, so a fault would lose the first buyer silently | tiny | Yes: a payment, ~5 min |

**The PLAN rows weighed with this week's data (none in the top five):**

- **Row 8, small Haiku edits when credits run out, with a daily cap.** Proposed cap: **10 Fast edits a day**; a Fast change
  is charged median 0.4 credits, p90 0.7 (13 built, table above), so 10 cost ~$0.24-0.42 of AI a day, **at most ~$7-13 a
  month per user who uses all of it every day** (most would use far less). This week **0 accounts ran out** (the testers
  hold 75-300, the Free ones 17-20), so it brings nothing now; it starts to pay once users hit the end of their credits.
- **Row 7, the play-test bot.** Keep it **off by default**: it adds ~4 min and $0.07 on Sonnet (`RESULTS.md`) to a first
  game that already takes 15-25 min, and a stranger's first wait is the costlier problem. No build this week to measure.
- **Row 10's leftovers** (a Linux build, GodotSteam features, keyboard hints in the Steam screenshots): $0 now. The
  Windows export is live for the owner only, not yet for paid plans; 0 paying users; 0 Android exports ever by players.
- **Row 11's creator stories and game jams.** Creator stories need games with players or income: the most played player
  game has 18 plays in total (`stats`), none qualify. A weekly game jam is a way to bring people (step 1's family), but it
  needs an audience to announce it to first: part of the marketing research, not before it.

## What could not be read

- **Human visitors**: Cloudflare counts addresses, bots included; the site has no tracker. Only an upper bound.
- **Where sign-ups came from** (`User.signupSource`), **plays this week**, **active users**: `/admin` only (Luka's
  sign-in); not logged in. Cloudflare's referrer field is not on this zone's plan.
- **The billing page or checkout opened**: not recorded anywhere (no event until a payment completes or fails).
- **The server's own numbers** (OOM kills, restarts, 5xx, disk): on the server only; `health` from this PC says so. The
  09:00 Telegram report has them.
