# Marketing steps 4-6, made ready (2026-12-18)

The ready-to-run kit for rows 4, 5 and 6 of [marketing-plan.md](marketing-plan.md) "The order, dates, owners and money".
HQ job `typeplay-marketing-4to6-prep-20261218`. **Nothing was posted, submitted or mailed**, and no site was logged into.
Each step runs on its date. The only thing left for Luka is his logins: Reddit and Indie Hackers (tabs open in the automation
Edge since 12-18), Peerlist, Fazier and TinyLaunch (one each, on 12-21), and his OK on the creator list (section 3).

**How the rules were read.** Reddit answers 403 to scripts from this PC (curl and WebFetch alike), and the Claude in Chrome
extension refuses reddit.com. So every Reddit rule below is the subreddit's own rules page or sidebar, as saved by the
Internet Archive's Wayback Machine (June to August 2026, the newest snapshots there). Each source line links that
snapshot. A rule the mods changed since then is not seen: **on posting day, HQ (or Luka, once he is logged in) opens the
live `old.reddit.com/r/<sub>/about/rules` and compares it before posting.** Indie Hackers was read live
(indiehackers.com answers a normal browser). The benchmark posts come from the same snapshots' front pages (hot, not "top
of 6 months": Reddit's top listings have no snapshot), with the score and comments shown there.

**Links.** Every link carries its source tag. The site stores the first `ref` **or** `utm_source` on the account
(`apps/server/README.md` "Sign-up source"). r/WebGames bans referral links (P6), so its link uses `utm_source`, which reads
as tracking, not referral.

## Section 1. Community posts (step 4, Sat 12-19 → Wed 12-23)

### Can we post? One line each

| Community | Verdict | Why (the rule) |
|---|---|---|
| r/SideProject | **Allowed** | A sub "for sharing and receiving constructive feedback on side projects". Its title format is `[Project name] - [Short description]`. It pins "Share your ***Not-AI*** projects" (648 points), so the sub is tired of AI launches: lead with the story and a real demo |
| r/aigamedev | **Not allowed for TypePlay** | Rule 3: "Commercial GAMES are OK, but direct or indirect promotion of commercial services or products is not allowed." TypePlay is a commercial service. **Replaced by r/nocode** (below) |
| r/WebGames | **Allowed, with a game, not the tool** | Rules P1-P7: one directly linked browser game, no sign-up to play, the title starts with the game's name, no referral links, 3 months before a repost. No rule against AI-made games, but the sub argued about them ("Looking for opinions on AI made web games", 18 points, 117 comments): say it openly |
| r/vibecoding | **Not yet: needs approval first** | Rule 2: "All vibe coding startups must first submit their tool for mod approval via the Vibe Coding Community on X.com." After approval: one introduction post, then major updates only. Approval needs an X account, which is step 7 (Luka's). **For 12-22, replaced by r/IndieDev**; the X community post is ready below for the day the account exists |
| Indie Hackers | **Allowed** | No published posting rules: `/guidelines` answers 404 and `/about` has none (read live 12-18). Founders' numbers posts fill the front page |
| r/nocode (replaces r/aigamedev) | **Allowed, with conditions** | Rule 1: disclose your connection and use the "Promoted" flair. Rule 3: "All product launch posts should be made on the monthly product launch post." Rule 4: "Promoting your own products is allowed, but the post must be first and foremost a value-add post." So: a value post of its own with the Promoted flair, plus the launch text in that month's launch thread |
| r/IndieDev (replaces r/vibecoding on 12-22) | **Allowed** | Its rules page has one rule (no capsule comparison posts except on Wednesdays). Game devs here are mixed on AI: lead with the game and the reader's own ideas |

Checked out, and not used: **r/playmygame** bans it (rule 4: "We do not allow full-AI-generated games here", snapshot
[2026-08-01](http://web.archive.org/web/20260801190300/https://old.reddit.com/r/playmygame/about/rules)).

### The rules, per community, with their sources

**r/SideProject**
- Rules page: no rules listed ([snapshot 2026-08-28](http://web.archive.org/web/20260828184531/https://old.reddit.com/r/SideProject/about/rules)).
- Sidebar: "a subreddit for sharing and receiving constructive feedback on side projects… When submitting a link to a
  project or startup, please use this format: [Project name] - [Short description]" ([snapshot 2026-08-28](http://web.archive.org/web/20260828185331/https://old.reddit.com/r/SideProject/)).
- Pinned: "Share your ***Not-AI*** projects" (648 points, 1,797 comments) and a year-end thread (same snapshot).
- Flair: none required in the rules; unverified whether the post form asks for one (it shows only when logged in).
- Self-promo ratio or day: none stated. Video and links: allowed (the front page's top launch is a video post).

**r/aigamedev** ([rules snapshot 2026-06-11](http://web.archive.org/web/20260611072740/https://old.reddit.com/r/aigamedev/about/rules))
- Rule 3: no direct or indirect promotion of commercial services or products. Rule 4: commercial games allowed if the post
  explains how AI was used, with the "Commercial Self Promotion" flair. Rule 6: no excessive self-promotion; "services or
  job-seeking posts are not permitted". Rule 8: correct flair.
- So no TypePlay post here. A comment that answers someone's question and names TypePlay as ours is "discussion", which
  rule 3 allows; never more than that.

**r/WebGames** ([rules snapshot 2026-08-01](http://web.archive.org/web/20260801185231/https://old.reddit.com/r/WebGames/about/rules))
- P1: playable in a web browser, no download, no webtoys. P2: no repost within three months. P3: "The title of a post must
  start with the game's name"; tags such as [HTML5] may come first, but post flairs are preferred. P4: a direct link to a
  single game, no collections. P5: no sign-up to play. P6: no referral links. P7: standard browsers and devices.
- Flair: the names are unverified (the form shows them only when logged in); pick the genre tag it offers, e.g. Puzzle.
- Video: not the format. The post is the link.

**r/vibecoding** ([rules snapshot 2026-08-23](http://web.archive.org/web/20260823233415/https://old.reddit.com/r/vibecoding/about/rules/))
- Rule 1: no low-effort posts, no "fully generated AI slop" text. Rule 2: dev tools need approval first, through the X
  community https://x.com/i/communities/1898129646782497027 ("Create a post about your tool… If approved, we'll DM you on
  X. Once approved, you can do one 'shill' post as a community introduction. After that, only post major feature
  updates."). Rule 3: project posts must teach how they were built ("Here's the project; here's how I made it").
- Rule 4: no vibe-coding pessimism.

**r/nocode** ([rules snapshot 2026-08-05](http://web.archive.org/web/20260805022632/https://old.reddit.com/r/nocode/about/rules))
- Rules 1-5 as in the table: disclose, "Promoted" flair, launch posts in the monthly launch post, value first, affiliate
  links disclosed. The current month's launch thread is pinned on the sub (find it on the day; its URL changes monthly).

**r/IndieDev** ([rules snapshot 2026-07-28](http://web.archive.org/web/20260728012524/https://old.reddit.com/r/IndieDev/about/rules/))
- One rule: capsule-comparison posts only on Wednesdays. Nothing on self-promotion or AI.

**Indie Hackers** (read live 12-18: [home](https://www.indiehackers.com/), [about](https://www.indiehackers.com/about);
`https://www.indiehackers.com/guidelines` answers 404)
- No posting rules published. The home page's posts are founders' numbers and lessons. Products also get a page of
  their own at `/products/new` (login), which is worth adding the same day.

### The benchmarks: the best-received post of the kind, per community

| Community | The post | Points / comments | Why it worked |
|---|---|---|---|
| r/SideProject | [Deconstruct Sun – An iPhone app for documenting and analyzing site sunlight](https://old.reddit.com/r/SideProject/comments/1w0d5a9/) | 219 / 33 | A 1:33 video post; the body says who made it and why (a landscape architect's own problem), what it does, its first 26 users, its price, and one precise feedback question |
| r/aigamedev | [Week 3 of making my fishing game entirely with AI](https://old.reddit.com/r/aigamedev/comments/1vrj2cl/) | 257 / 62 | A dev log of one game, week by week, with the AI workflow shown. Next: "Duck Hunt-inspired game where the backgrounds fight back" (188 / 46) |
| r/WebGames | No AI-made game post scored on the snapshot; the top discussion is [Looking for opinions on AI made web games](https://old.reddit.com/r/WebGames/comments/1ryldz4/) | 18 / 117 | The sub argues about AI games: our post says it openly and asks about the game, not the tool |
| r/vibecoding | [Day 4 of adding whatever you tell me into my game](https://old.reddit.com/r/vibecoding/comments/1w0f2xn/) | 323 / 170 | A daily series in which commenters decide the next feature. This is TypePlay's whole product (change a game by chat), so it is the format for r/IndieDev and later r/vibecoding |
| r/nocode | Not read (no front-page snapshot was reachable in this job) | - | unverified |
| Indie Hackers | [7 weeks after launching my Mac app: 2,100 downloads, 107 customers and $2.1k in sales](https://www.indiehackers.com/post/7-weeks-after-launching-my-mac-app-2-100-downloads-107-customers-and-2-1k-in-sales-CruK7vG8KOfNsY1X4Bb7) | 24 upvotes / 153 comments (live 12-18) | Numbers in the title. Same pattern: "Week 8 of my relaunch: 41 sign-ups…" (11 / 58) and "What channel took the most work and brought you zero signups?" (17 / 118) |

The snapshots are 2026-08 (Reddit) and 2026-12-18 (Indie Hackers). Reddit's points were read off the archived page; they
may have grown since.

### The posts, fitted (one a day)

Texts keep the plan's appendix rules (say "I make TypePlay"; no model names, no AI maker, no rival names; never "any game",
"instantly", "unlimited" or "free Android app"; numbers as on the live site). On each day HQ reads `admin:live overview`
and fills in today's real numbers where `{…}` stands.

#### Sat 12-19 · r/SideProject (A1, fitted)

- **Type:** video post, the 45-s 16:9 cut ([typeplay-demo-45s-16x9.mp4](demo/typeplay-demo-45s-16x9.mp4); release
  [demo-clip-v2-20261217](https://github.com/LukaLazaraS/type-play/releases/tag/demo-clip-v2-20261217)). The body goes
  in the post's text; the link in it.
- **Title:** `TypePlay - type one sentence, play the game an AI builds for you in the browser`
- **Body:**
> I'm a solo developer and I make TypePlay. I've shipped a mobile game before, and I wanted making a small game to feel
> like writing a message. You type the game you want ("a match-3 puzzle with cute fruit"). An AI writes it in the Godot
> engine, test-runs it and checks it from screenshots, and then you play it in your browser. You change it by chatting
> ("make it night", "add a boss"), and every change is a version you can go back to.
>
> The clip is one real build on the free AI, sped up: 22 minutes and 4.4 credits for a 5-level puzzle.
>
> What I learned:
> - One-shot games disappoint, so it's built around changing the game afterwards, with the price shown before every message.
> - If a build fails, you pay nothing.
> - It's slow (10-25 minutes for a first game on the free AI), but it's a real game: you can download the Godot project,
>   and paid plans build an Android app.
>
> Free plan: 20 credits a month, about 4 small games. 13+.
> Try it: https://typeplay.app/?ref=reddit-sideproject
> A game from one sentence, no account needed to play: https://typeplay.app/play/showmatch3?ref=reddit-sideproject
>
> One question: after the first build, what would make you send a second message?
- **Against the benchmark (Deconstruct Sun):** the same parts (video, who and why, what it does, real numbers, price, one
  question), plus an honest time and price. The Not-AI pin means the post must read like a person's project, not an AI
  launch: no hype words, the slow part said first.

#### Sun 12-20 · r/nocode (replaces r/aigamedev; A2 rewritten as a value post)

- **Flair:** Promoted. **Type:** text post with the 15-s 9:16 clip ([typeplay-demo-15s-9x16.mp4](demo/typeplay-demo-15s-9x16.mp4)).
- **Title:** `What I learned making an AI agent build games people can actually play (disclosure: I make TypePlay)`
- **Body:**
> Disclosure first: I make TypePlay, a no-code game maker. This isn't a launch post (that goes in the monthly thread); it's
> what I learned getting an AI to make games that work for people who don't code.
>
> 1. **Test the build before the user sees it.** Every game is run headless and checked from screenshots; a broken one is
>    fixed or not charged. Most "AI made a game" disappointments are games that never ran.
> 2. **The first build is never the game.** People want to change it, so the chat that edits it matters more than the first
>    prompt. Every change is a version you can go back to.
> 3. **Show the price before the click.** Credits are charged for the work a message did, and the estimate shows first.
> 4. **Be honest about time.** A first game takes 10-25 minutes on the cheap model. I say it on the page rather than hide it.
> 5. **Let people leave with their work.** The whole Godot project downloads, so nobody is locked in.
>
> What would you add for a no-code game maker? If you want to try it: https://typeplay.app/?ref=reddit-nocode (free: 20
> credits a month).
- **In the same day's monthly launch thread** (a comment): the A7 medium text + `https://typeplay.app/?ref=reddit-nocode`.
- New tag: `reddit-nocode` (add to the plan's tag list; done in this job).

#### Mon 12-21 · r/WebGames (A3, fitted)

- **Type:** link post to the game itself. **Flair:** the genre one the form offers (Puzzle).
- **Title:** `Petal Pop: match flowers in a magical garden across 10 levels to reach the Queen's Bloom`
- **Link:** `https://typeplay.app/play/showmatch3?utm_source=reddit-webgames` (plays with no account: P5; one game: P4;
  `utm_source`, not `ref`: P6)
- **First comment (by us, right after posting):**
> I made this with TypePlay, a tool I build, from one typed sentence: "Make a match-3 game in a magical flower garden with
> a level map that winds through the garden. Each level has a different goal, like collecting flowers, breaking ice or
> reaching a score, with special pieces from big matches and up to 3 stars per level." Feedback on the game itself is
> welcome: which level felt unfair?
- Why Petal Pop: the most finished showcase (10 levels, a map, stars) and a genre the sub plays. It hasn't been posted there
  before, so P2 is clear. Not on the same day as another game: one game per post, and the next one after 3 months.

#### Tue 12-22 · r/IndieDev (replaces r/vibecoding; the "Day N of adding whatever you tell me" format)

- **Type:** video post (the 15-s 9:16 clip) or a GIF of the game. **Title:** `Day 1 of adding whatever you tell me into a game made from one sentence`
- **Body:**
> I make TypePlay, a tool that turns one sentence into a Godot game. To see how far "change it by chat" really goes, I'm
> taking one small game (Fruit Crush, from "Make a match-3 puzzle game with cute fruit.") and adding the top comment's
> idea every day, then posting the result and what it cost.
>
> Play today's version: https://typeplay.app/play/{id}?ref=reddit-indiedev
>
> What should it get tomorrow?
- **Run:** each day HQ makes the top comment's change in the game on our own account (one chat message; credits shown),
  posts "Day N" with the new version's link and a short clip. Stop after Day 5 or when a day gets under 5 comments.
- Needs one game page first: Fruit Crush from the demo build is on the local copy only. HQ builds the same sentence on
  the showcase account on live (Fast, about 4.4 credits) on 12-21 and puts its `/play` id here.
- New tag: `reddit-indiedev` (added to the plan's tag list).

#### Wed 12-23 · Indie Hackers (A11, fitted)

- **Title:** `Launched an AI game maker 2 weeks ago: {N} sign-ups, {M} games. What I tried this week, with numbers`
- **Body:**
> I make TypePlay (type a sentence, get a playable Godot game). It went live on Dec 9 with zero marketing: 2 sign-ups and
> 0 games in the first 8 days. My mistake was treating launch as a deploy.
>
> This week I posted once a day and tagged every link, so I can see which source leads to a first game, not just a sign-up:
>
> | Source | Visits | Sign-ups | First game |
> |---|---|---|---|
> | r/SideProject | {…} | {…} | {…} |
> | r/nocode | {…} | {…} | {…} |
> | r/WebGames | {…} | {…} | {…} |
> | r/IndieDev | {…} | {…} | {…} |
>
> What I learned: {one line per source, the honest one}. Next: creator seeding and a game jam in January.
> Which channel brought your first 10 users who actually used the product?
>
> https://typeplay.app/?ref=ih
- **Against the benchmark:** numbers in the title and a table (Beckon 24 / 153, "Week 8 of my relaunch" 11 / 58), and a
  question that invites the reader's own story (the "zero signups" thread got 118 comments).
- Also on 12-23: add TypePlay at `/products/new` with the A7 texts.

#### Later · r/vibecoding (the day the X account exists, step 7)

1. Post in the X Vibe Coding community (https://x.com/i/communities/1898129646782497027) from the TypePlay account: the 15-s
   clip and "I make TypePlay: type one sentence, an AI builds a Godot game, test-runs it, and you play it in the browser,
   then change it by chat. Free to start: typeplay.app/?ref=x"
2. After the mods' DM: one introduction post on r/vibecoding, in its rule 3 form ("here's the project; here's how I made
   it": the agent, the test-run and screenshot check, what failed and what fixed it), with
   `?ref=reddit-vibecoding`. Then the "Day N" series there too.

## Section 2. Free launch sites (step 5, Mon 12-21 → Wed 12-23)

All three still have a free launch (read 12-18); none closed, so no replacement is needed. The submit forms open only
after login, so **the field lists are from public help pages and third-party guides; HQ checks each against the real form
when Luka is logged in and fills only what the form asks.**

### The files for every site

In [launch-sites/](launch-sites/): [logo-512.png](launch-sites/logo-512.png) (512×512, 12.6 KB: fits TinyLaunch's
0.2 MB cap), [cover-1-typeplay.png](launch-sites/cover-1-typeplay.png) (the site's own link-preview image, 1200×630),
[cover-2-match3.jpg](launch-sites/cover-2-match3.jpg) (Petal Pop), [cover-3-racer.jpg](launch-sites/cover-3-racer.jpg)
(Island Rush), [cover-4-td.jpg](launch-sites/cover-4-td.jpg) (Gingerbread Guard); all 1200×630. Video: the 45-s 16:9 cut.

### The texts (A7, fitted to the limits)

- **Name:** TypePlay
- **Tagline (60):** `Type a game idea. Play it in your browser in minutes.` (53)
- **Short description (160):** `TypePlay turns one sentence into a playable game. Change it by chat, keep every version,
  share a link, download the Godot project. Free plan.` (A7 medium, 143)
- **Long description (500+):** A7 long, as in the plan.
- **Categories:** AI, Game development, No-code. **Built with / tags:** Godot, Next.js, NestJS, PostgreSQL (Peerlist's
  "built with" takes 10).
- **Pricing:** Freemium. Free 20 credits a month; paid plans from $20 a month.

### Per site

| | Peerlist Launchpad | Fazier | TinyLaunch |
|---|---|---|---|
| Free? | Yes, free; "a limited number of projects" a week ([Peerlist FAQ](https://help.peerlist.io/individual/launchpad/frequently-asked-questions-about-spotlight-by-peerlist)) | Basic is free **if the site links back** to Fazier (homepage or footer), "reviewed & listed within 30 days"; paid $29-139 ([fazier.com/submit](https://fazier.com/submit)) | Standard Launch is free, in a queue (~4 weeks per [launchdirectories](https://launchdirectories.com/directory/tinylaunch); the site shows 984 queued); Premium $39 skips it ([tinylaunch.com/pricing](https://tinylaunch.com/pricing)) |
| Who | A verified **individual** profile with real name and photo (Luka's), not a company page (same FAQ) | Any account | Any account |
| Form (third-party) | Name ≤ 45, tagline ≤ 60, description ≤ 5,000, up to 3 categories, up to 10 built-with tags, logo 500×500, up to 4 covers 1200×630 (≤ 15 MB), demo video ≤ 100 MB or a URL, project URL; name, tagline, cover and demo link are required ([producthunt-alternatives guide](https://producthunt-alternatives.com/guides/peerlist-launchpad), [favors.dev](https://favors.dev/blog/peerlist-launchpad-guide)) | Name ≤ 40, tagline ≤ 60, description (limit unverified), logo 512 square, 2-4 screenshots 1200×628, one category and up to 3 topics, link ([ideaproof](https://ideaproof.io/launch-directories/fazier), [saascity](https://saascity.io/directories/fazier)) | Name ≤ 30, tagline ≤ 60, description ≤ 10,000 without links, category, URL, logo PNG/JPG/WebP < 0.2 MB (512×512); screenshots unverified ([ideaproof](https://ideaproof.io/launch-directories/tinylaunch-tinylaun-ch)) |
| Launch day | Weeks start Monday and run a week; schedule from the project page ("Schedule Launch"). Mon-Tue random order, then ranked by upvotes, comments, views and clicks; top 3 get a badge and the newsletter, top 5 a backlink. Asking for upvotes breaks the rules: ask for feedback. Start time: unverified | Daily board, said to start 00:00 PST (unverified); the free badge must stay visible, ≥ 120 px wide | Weekly periods from Monday, by votes; top 3 get a badge and a backlink |
| Our date | **Mon 12-21**: schedule for the week of 12-21 | **Mon 12-21** submit; listed within 30 days | **Mon 12-21** submit to the free queue |
| Link | `https://typeplay.app/?ref=peerlist` | `https://typeplay.app/?ref=fazier` | `https://typeplay.app/?ref=tinylaunch` |

**Fazier's free route needs a Fazier link on typeplay.app.** That is a small site change (one footer link or badge), which
this job does not make (its scope is `docs/launch/` only): HQ makes it as its own change in `apps/web` on 12-21, before
submitting. Without it, Fazier is $29 (Lite), which the plan has no money for in step 5.

**Maker comment for Peerlist (its first comment, asks for feedback, not votes):**
> I make TypePlay on my own. Type a game in one sentence; an AI builds it in Godot, test-runs it, and you play it in the
> browser, then change it by chatting. A first game takes 10-25 minutes on the free AI, and a failed build costs nothing.
> What would make you build a second game after the first?

## Section 3. The 30-creator list (step 6)

(filled below)
