# TypePlay on YouTube: what we make, will it work, what it brings

HQ research, 2026-12-26 (job `typeplay-youtube-study-20261226`). Page one is the answer; the proof is below it. Every number was read
on 2026-12-26 from public pages unless it says otherwise; "est." = our estimate, with its method; "unverified" = not checked.
The script: [youtube-pilot-script.md](youtube-pilot-script.md). The calculation: [youtube-funnel.mjs](youtube-funnel.mjs)
(`node docs/launch/youtube-funnel.mjs`).

## Page one: the answer

**You were right: YouTube alone will not make TypePlay money.** Make a small test of 6 long videos, with a stop rule. Do not start a
channel "for ever".

**What do we make?** One story: **"I built a game with AI, but I get one sentence a day."** One game grows for 7 days, strangers play it
at the end, and every real number is shown: time, credits, plays. TypePlay is the tool on the screen, and you say in the first minute
that you make it. Your voice, no face. Not a TypePlay demo: 77 videos led by a no-code game maker have a median of **227 views**.

**Will it work?** It is not pure luck, but most channels get little. From 150 new channels in our niche:

| After 8 videos of 8-30 minutes | Chance (est., section 1) |
|---|---|
| One video over 10,000 views | 1 in 3 to 1 in 2 |
| One video over 50,000 views | 1 in 10 to 1 in 4 |
| One video over 100,000 views | 1 in 30 to 1 in 8 |
| All 8 together, the middle channel | 12,000 to 43,000 views |

**What does it bring?** Dollars a month after a year of the same work, cancellations taken out (section 5):

| | Low | Middle | High | Sign-ups a month, middle |
|---|---|---|---|---|
| Our long videos, 8 a month | $0 | **$32** | $1,855 | 15 |
| Our Shorts, 40 a month | $0 | **$5** | $76 | 2 |
| Creators on 30% commission, 1 / 3 / 6 videos a month | $0 | **$24** | $962 | 23 |
| Ads, $1,000 a month | -$1,001 | **-$755** | $1,645 | 114 |

"High" needs every step to go well at once. Our long videos alone reach $1,000 a month in **0 to 3 of 100** cases.
**$1,000 a month needs about 412 sign-ups a month, or 735,000 long-video views every month** at middle rates. $5,000 needs five times that.

**So why make 6 videos at all?** The subject is growing now, a hit costs no money, and the pilot is also the proof that creators, Show HN
and Product Hunt need. 8 middle videos equal about $130 of ads, so your hours are the real price: about 3 for the pilot, 1.5-2 for each next one (est.).

**The stop rule** (a video is read when it is 7 days old):

1. **After 4 long videos: none passed 3,000 views → stop.** Of 25 new channels that started like this, 1 later got a 10,000-view video.
2. **After 6: none passed 10,000 → stop.** Of 23 such channels, 1 did later.
3. **Views but no users:** 20,000 views in all and fewer than 5 sign-ups from `yt-tp` → change the ending once, 2 more videos, then stop.
4. **Go on only with a hit:** a video over 10,000 → the next two are the same format. Over 50,000 → a series, 2 a week.

**Before a video goes up, HQ checks one limit:** all Free builds together stop for the day at $20 of AI, about 70 new Fast games (`FREE_DAILY_AI_USD`,
[pricing.md](../pricing.md)). A 1,000,000-view video brings about 560 sign-ups, most in a few days (est.), so on a hit HQ raises it for those days: 560 first games cost ~$160 at most.

**The clear path, one step at a time.** Startups with no audience get the first users by hand, then borrow other people's audiences, and
buy ads last (Lovable, Bolt and Rork each started from one audience or one person's post: [marketing-plan.md](marketing-plan.md) Q1).

| Step | When | What | Go to the next step when |
|---|---|---|---|
| 1. A stranger gets a game | now | The core of a new game plays after ~5-7 minutes, not 10-25 (job `typeplay-play-early-20261226`) | 4 of 10 new sign-ups play a first game |
| 2. The pilot | 12-28 → 01-09 | 7 days of building, then the video and 5 Shorts | It is live before Product Hunt (01-12) |
| 3. Borrowed audiences | 01-05 → 01-31 | Show HN, Product Hunt, and the 30 creators below with a free Ultra month and 30% | 5 creators posted, or 100 sign-ups |
| 4. Videos 2 to 6 | 01-14 → 02-06 | The stop rule decides at 4 and at 6 | A video over 10,000 |
| 5. Money for growth | when a payer brings more than they cost | First a paid creator video, then ads | 3 of 100 sign-ups pay, measured |

Views are only one lever. Raising payers from 3% to 5%, or sign-ups from 8% to 14%, brings as much as 80% more views, and helps every channel at once.

---

## 1. How likely is a hit

**Method.** YouTube search for 24 phrases about AI and games, sorted by relevance and by date, then every one of the 30 newest videos of
each channel found. On topic = an AI word and a game word in the title, 3 minutes or longer, 7-90 days old. YouTube rounds the views. The title rule lets a few
wrong videos in. "Least biased" = channels found only by the date sort, so not picked because they had already won.

| Channels under 100K subscribers | Videos | Median views | Over 10K | Over 50K | Over 100K |
|---|---|---|---|---|---|
| All 254 channels with 3+ such videos | 1,674 | 3,600 | 35.5% | 12.7% | 6.9% |
| Least biased 119 of them | 691 | 894 | 25.6% | 8.5% | 3.9% |
| 0-1K subscribers (114 channels) | 673 | 213 | 5.9% | 0.6% | 0% |
| 1-10K (71) | 523 | 8,200 | 44.6% | 15.1% | 7.8% |
| 10-30K (41) | 302 | 16,000 | 61.3% | 29.1% | 16.9% |
| 30-100K (28) | 176 | 23,000 | 77.8% | 23.9% | 13.6% |
| **New channels (first video under 150 days ago), 150** | 695 | **571** | 17.1% | 4.6% | 2.4% |
| **New, least biased 89** | 396 | **170** | 8.6% | 1.8% | 0.3% |
| New, only videos of 8-30 minutes, all / least biased | 299 / 126 | **3,200 / 1,300** | 32% / 20% | 9% / 5% | 5% / 1% |

**What it says**

- **A few videos take most views:** the top 5% of videos hold 54% of all views.
- **It is not only luck.** Length and subject move the median 5 to 20 times: 3-6 minutes 150 views, 6-10 minutes 3,800, **10-16 minutes
  9,600, 16-30 minutes 14,000**, over 30 minutes 472. (Longer videos also come from better channels, so this is a link, not a proof.)
- **More uploads alone do not help:** a new channel's videos 1-3, 4-6 and 7-10 have medians of 571, 836 and 559.
- **A hit comes early or not at all:** of 51 new channels that got a 10K video, 38 got it with their first or second upload.
- **After a hit the views fall back:** Clydiie 1.33M, 308K, then 42K, 39K, 33K, 15K, 3K. One hit is not a channel.

**Where the page-one odds come from:** 20,000 draws of 8 videos from new channels with 2 or more videos of 8-30 minutes (72 channels, and the 33
least biased). The two groups give the two ends of each range.

## 2. What works

I read the transcript, comments and thumbnail and looked at frames of the first 30 seconds of 30 videos. The 25 that teach us most:

| # | Video, channel (subscribers) | Views, length | Who we see or hear | First 30 seconds | Body, thumbnail | What the comments ask or say |
|---|---|---|---|---|---|---|
| 1 | [I Spent 2 Weeks Making A Game With Claude… It's Playable](https://www.youtube.com/watch?v=rAht11qJka0), Clydiie (25K) | 1.33M, 15:57 | Voice | The finished game, then "getting here was an absolute nightmare", then "what it cost" | Player, world, boss, cost, full play at the end. One cinematic game picture | "Done by humans with better judgement" (2.3K likes) |
| 2 | [I Spent 12 Days Making a Game With Claude… I Almost Quit](https://www.youtube.com/watch?v=gxeMisB4J9E), Clydiie | 308K, 12:34 | Voice | "We started with nothing but capsules… somehow we ended up with this" | 3 engines. Day 1 beside Day 12 | "An actual project, not click baiting" |
| 3 | [Claude Makes The Same Game at Every Effort Level](https://www.youtube.com/watch?v=Q0Htihy9p6w), Edophobia (11K) | 412K, 15:12 | Voice, strong accent | One clear question: does more effort help? | The same runner 6 times; time, use, quality. Low beside max | Jokes about the accent, "do another one of these" |
| 4 | [I Gave Claude $15,000 To Build A Video Game!](https://www.youtube.com/watch?v=tpbXZyRxWNY), Brendan Jowett (71K) | 1.0M, 22:22 | Face | "The exact same game four times": 10 min, 1 h, 10 h, 100 h | One rung at a time | "Now make it fun, that's the difficult part" (1.2K) |
| 5 | [AAA Game in 10 hours](https://www.youtube.com/watch?v=EgxSL5SyuW8), Claude Knows My API Key (40K) | 629K, 20:04 | Voice | 1 minute, 1 hour, 10 hours, said at once | Ladder, then a free download | "Do 100 hour comparison"; jokes about the AI's odd habits |
| 6 | [GTA 6 in 1 Minute vs 1 Hour vs 1 Day](https://www.youtube.com/watch?v=frtu4yMZYyk), Silas AI (16K) | 626K, 29:32 | Face | Starts the 1-minute version at second 15 | Ladder; prompts and games given away | Jokes about the patience and money it took; "try it with 13 years" |
| 7 | [Which AI Can Make the Scariest Horror Game?](https://www.youtube.com/watch?v=2QtSWxrf4-Q), quisshy ai (56K) | 433K, 46:29 | Voice | The contest and its rules | Rounds, scores. Two monsters side by side | Jokes about the two AIs; "focus more on general gameplay" |
| 8 | [Viral Roblox Game in 7 Days using FREE Claude ($0 Spent)](https://www.youtube.com/watch?v=TJUfgCFLqns), NotBeastXD (2K) | 203K, 11:45 | Avatar, voice | The tool, then the $0 rule | Days, launch, players. 0 → 1,465 players | How good free Claude is, and its daily limit |
| 9 | [Viral Roblox Game In 7 Days](https://www.youtube.com/watch?v=U72i4MhDiKc), Potter (2K) | 216K, 19:07, **first video** | Avatar, voice | "I decided to give it a challenge… only seven days" | Day 1 to 5, launch, result. Day 1: 0, Day 7: 100K | Use, credits, whole cost |
| 10 | [Claude AI Made My Puzzle Game (No Coding), Real AdMob Earning](https://www.youtube.com/watch?v=-q2GJmwNjbQ), SHAHG (45K) | 257K, 6:39 | Voice, graphics | "I don't know a single line of coding… 3,800 people… How much? At the end" | Build, Play Store, income | They ask for part 2, up to publishing |
| 11 | [One AI Agent Built My Dream Game in 18 Days](https://www.youtube.com/watch?v=_xr_nHjuNSs), SmithyAI (1K) | 136K, 9:01 | Calm voice | One white cube; "64,000 of them make a house" | One step after another | "Inspirational"; what it cost |
| 12 | [Claude Opus 5 Took 7 Hours to Build This Game](https://www.youtube.com/watch?v=MsFYd8EdAXw), RemakeBench (8K) | 345K, 12:23 | Voice | The test and who is in it | Cost and time beside each scene | "Honest thumbnail" |
| 13 | [Best AI tool for indie games (Tesana, sponsored)](https://www.youtube.com/watch?v=nsEfeVbk-Nc), Stefan 3D AI (237K) | 257K, 10:35 | Face | "I just found one of the best AI tools" | Review | "This is clearly a sponsor" |
| 14 | [I turned my cat into a horror game](https://www.youtube.com/watch?v=gWnl5eNTR9g), PolyMars (420K), paid by Rosebud | 1.02M, 20:04 | Face | A cat, a sister, a bet: scare her | The tool is inside the story; the sister plays | They love the cat; some are sad: "from coding a game with C++ to just using Scratch and AI" |
| 15 | [Best AI Game Builder… (I Tried All)](https://www.youtube.com/watch?v=ordRjXns820), Mikey No Code (186K) | 67K, 25:00 | Face | "Have you ever dreamed…" | List of tools with links | "Try to monetize one"; "isn't it constant back and forth?" |
| 16 | [Can AI Make A Viral Roblox Game In 24 Hours](https://www.youtube.com/watch?v=b715CMdnbSI), Dumble (6K) | 374K, 12:30 | Avatar | "Weeks, even months… today, 24 hours" | Idea, prototype, bugs, launch, result | "A top tier idea"; tips from other makers; someone offered to buy the game |
| 17 | [nobody wants to play your ai slop game](https://www.youtube.com/watch?v=fneawXa6TZc), scasm (6K) | 371K, 13:58 | Face | The claim, in one angry sentence | Why AI games fail | "Why would I spend more time with their game than the dev did?" (3.1K) |
| 18 | [I Played This Viral Vibecoded Game…](https://www.youtube.com/watch?v=eykYkrCpleQ), Joe Reframe (9K) | 130K, 10:53 | Voice | Praise that turns into a joke | Plays it, finds the holes | "A tech demo at most", no complete game loop (779) |
| 19 | [Make a Game With Claude Code and Publish It on Steam](https://www.youtube.com/watch?v=r2z01arn2aE), Mr omi (29K) | 241K, 7:53 | AI voice | The question everybody has, then "the typical one earns about $300" | Steps, honest numbers | "Short, right to the point" |
| 20 | [I Left Opus 5.6 Running for 3 Days](https://www.youtube.com/watch?v=WWk7fYpE6RE), Can It Code? (27K) | 9.6K after 1 day, 13:35 | Voice | "I didn't help. I just played and complained a lot" | Three days, sponsor inside | They hate the hidden ad |
| 21 | [A viral Steam game in 24 h](https://www.youtube.com/watch?v=tsuOeATXm78) (French), Aywen (385K) | 846K, 28:51 | Face | One of the two games, then the goal | Other YouTubers rate the games | Shock at the result; they want to see other creators play it |
| 22 | [$50k AI Game Jam Without Using AI](https://www.youtube.com/watch?v=6mky7qkwUzk), Taper Games (14K) | 1.66M, 15:41 | Voice | The prize, then "what if I don't use AI?" | A 4-day jam, humour | "Disqualified due to containing human slop" (11K likes) |
| 23 | [AI Built My Roblox Game in 2 Hours, It Made $1,000 in 7 Days](https://www.youtube.com/watch?v=fDZ8GX4aGzc), Sanji Nai-Chien (158K) | 1.50M, 22:22 | Face | The money, then the rules | 2-hour clock, 7-day result, free prompts | Free plans; "best AI teacher" |
| 24 | [No one wants to play your AI game](https://www.youtube.com/watch?v=SgDwclX9ePU), imAnnaMolly (77K) | 495K, 21:56 | Face | People are angry about AI games at Steam Next Fest | Argues it through | Learning to code and draw is worth more than AI (1.5K) |
| 25 | [I Made a Game With Claude in 2 Weeks. It Has 4 Players.](https://www.youtube.com/watch?v=PT8ZiyliYCY), Dev & Pixel (12) | **27** after 1 day, 9:26 | Two voices | Funny and honest | A good story | None. A good video on an empty channel can still get nothing |

Not counted as lessons: an Andrew Vikuk video with 1.03M views but 82 likes and 5 comments (the views look paid for, unverified), and
two live streams (xQc 965K, Asmongold 1.71M). Two short sponsored Clydiie videos got 2.2K and 3.1K on the channel that had 1.33M.

**The pattern**

1. The finished game is on the screen in the first 5 seconds, then the start, then the rules with a clock.
2. **One game that grows**, or the same game made several ways. Not seven different games.
3. The cost is said out loud, because viewers ask: cost, tokens or plans come up in 74 of the 930 comments I saved, on 20 of the 25 videos.
4. At least 15 of the 25 show no face. A strong accent got jokes, and 412K views. Your voice is enough.
5. Thumbnails: before beside after, with a day or a number; three words at most; a real picture of the game.
6. Viewers punish hidden ads and low effort, and respect human choices. So you say "I make TypePlay" in the first minute.

**Title words** (1,674 videos, median views): a famous game's name 10,000; "AI vs AI" 6,500; an AI model's name 5,400 (without one 1,700); money
or Steam 4,650; horror 4,000; how-to 3,550; "I made" 2,800; time challenge 2,150, but 10.2% of those pass 100K (all videos: 6.9%); "one prompt" 914.
Our own rule of no model names costs us clicks. It stays, because the app only says Fast, Smart and Best.

### Three formats, ranked for TypePlay

HQ's first guess was "one sentence a day for 7 days, and tried to sell the games". The test changed two things: the hits follow **one** game,
not seven, and "strangers played it" is a result we can show after a week, while selling needs a store page first (that is format 3).

| Rank | Format | Why | Luka gives (est.) | HQ makes alone |
|---|---|---|---|---|
| **1** | **One sentence a day** (7 days, one game, strangers play, all numbers) | Videos 2, 8, 9, 11 and 16 are this shape, and 8, 9 and 11 come from channels under 3K subscribers. Fits our free plan: 7 days cost ~7 of the 20 credits (est. from measured averages), so "$0" is true. The comments write the next episode | 2 min a day + 1 h voice | Recording, cut, captions, thumbnails, 5 Shorts, upload |
| **2** | **The ladder:** the same small game after 1 sentence, 10 changes, 50 changes | Videos 3-6: 412K to 1.0M. It answers "does more work make it better?" and is made in one day. Second, because those channels already had 11-71K subscribers | 1-1.5 h voice and playing | Everything else, also the games |
| **3** | **"I put an AI-made puzzle game on Google Play. Here is what it earned."** | Video 10 (257K) and 19 (241K); comments on 10 and 15 ask for the publishing part and for a game that earns. Our real advantage is the Android file, and these viewers want to make a game, not only watch. Third, because the result needs 30+ days in the store | 1-2 h voice, over 5 weeks | Store page, upload, numbers |

**Do not make:** TypePlay demos and "best AI game maker" videos on our own channel (median 227), videos under 8 minutes, AI thumbnails.

**The six:** 1 pilot (Sat 01-09) · 2 ladder with a runner (Thu 01-14) · 3 day 8 and on, with the viewers' sentences (Tue 01-19) · 4 ladder with a puzzle
(Sat 01-23) · **stop rule, 01-30** · 5 the best format again (Tue 02-02) · 6 Google Play (Sat 02-06; the game goes to the store by 01-06 so it has 30 days) ·
**stop rule, 02-13**.

## 3. The wave and the rivals

**Still rising in searches, but makers are arriving faster.** Google Trends, worldwide, YouTube search (100 = the highest week):

| Search | Early October | Late November | Last 2 weeks |
|---|---|---|---|
| "claude game" | 24 | 57 | 74 → 100 |
| "ai game" | 52 | - | 100 |
| "make a game with ai" | 5-6 | 12 | 18 |
| "roblox ai" | 36 | - | 99 |
| "ai game maker" (us) | 3-5 | 3-5 | 3-5, flat |

In 229 channels, new videos a week went from 45 (60-90 days ago) to 155 (last 7 days). The share that pass 100K went from 16.8% to about 10%, though the newer
ones had less time. So: start now, and don't expect "ai game maker" searches to bring people.

**What viewers see in these videos** (titles of 2,831 videos, 90 days): Claude 41%, Roblox 24%, GPT or Codex 17%, Unreal 7%, Godot 5%, Unity 3%.

**For someone who saw such a video and wants to try:**

| | They saw: a coding AI + Unreal, Unity or Roblox | [Spawn](https://www.spawn.co/) (not in our list of rivals until today) | TypePlay |
|---|---|---|---|
| Start | Install an engine, connect tools, learn both | In the browser | **In the browser, one sentence** |
| Price | AI plan from $20 to $200 a month | **Free**, with a daily limit | Free: 20 credits a month, 5 a day; plans from $20 |
| AI on the free plan | Their own | **A top model** (its page: GPT-6.3 Astra) | Our Fast AI only |
| What you can make | **Big 3D worlds, almost any type** | **Multiplayer browser games** | Small games: runner, puzzle, racer, tower defence |
| Players | **Roblox brings its own players** | **Its own players**, also in its phone apps; creators get 50% of the money | You bring them |
| Take the game out | Yes, it is your project | No export to stores or other engines (its FAQ) | **Android file for Google Play, Windows app, Godot project** (paid plans) |
| Price before each step | No | No (unverified) | **Yes** |

**Where we lose, plainly:** big 3D games, multiplayer, players waiting for your game, the AI on the free plan, and price against Spawn. A viewer who wants
the game from video 1 will be disappointed here. **Where we win:** no setup, the price before you press, and a small game that leaves the website and goes to
Google Play as yours. So the videos show small games and never promise the big ones.

*Other ways to answer Spawn:* say "your game leaves with you" in every video's last minute, put the Android video (format 3) earlier if video 1 or 2
brings "can I publish it?" comments, and let a new game be playable sooner.

## 4. Creators

30 channels with 5K-250K subscribers that make these videos. Typical = median of their last 10 videos older than 7 days. Contacts are from public pages only;
"About page" = YouTube's "View email address" button (sign-in and a CAPTCHA, 1 minute each, Luka). Ordered by how well their videos fit small games.

| # | Channel | Subs | Typical views | A recent video | Public contact | Why they fit |
|---|---|---|---|---|---|---|
| 1 | [SHAHG](https://www.youtube.com/@shahgideas) | 45K | 14.5K | Puzzle game, real AdMob earning (257K) | shahgx01@gmail.com | Makes our exact case: small Android game, no code |
| 2 | [Edophobia](https://www.youtube.com/@Edophobia) | 11K | 44.5K | Same game at every effort level (412K) | edophobiabusiness@gmail.com | Small games compared; Fast, Smart and Best fits their format |
| 3 | [Mr omi](https://www.youtube.com/@mr_omix) | 29K | 81.5K | Game to Steam, full workflow (241K) | business.mromi@outlook.com | Publishing guides; "to Google Play" is open |
| 4 | [Mikey No Code](https://www.youtube.com/@mikeynocode) *(old list)* | 186K | ~53K est. (4 game videos found by search) | Best AI Game Builder, tried all (67K) | mikeyno-code.com | Reviews no-code tools, lives from affiliate links |
| 5 | [Easy AI Coding](https://www.youtube.com/@EasyAICoding) *(old list)* | 12K | 3.8K | Make FREE Games (13K) | helloeasyaicoding@gmail.com | Beginners who want free and easy |
| 6 | [Clive the Copycat](https://www.youtube.com/@clivethecopycat) | 9K | 15K | Brainrot mobile ads into real games (16K) | none shown: a public comment | Many tiny games in each video |
| 7 | [ZEHER RAJA](https://www.youtube.com/@ZEHERRAJA) | 20K | 9.7K | Survival game with Rosebud, part 2 (12K) | zeherraja.business@gmail.com | Already made a series on a tool like ours |
| 8 | [AI Oriented (Chong-U)](https://www.youtube.com/@AIOriented) *(old list)* | 34K | 20.5K | Built and shipped a 3D game (136K) | About page | Tries browser makers: Spawn this week |
| 9 | [Can It Code?](https://www.youtube.com/@CanItCode) *(old list)* | 27K | 40K | AI game effects workflow (138K) | About page | Tests what AI can really do |
| 10 | [JC BuenaVentura](https://www.youtube.com/@The_Ai_Vice) *(old list)* | 15K | 9.5K | 2D Godot game from code only (130K) | Raydevzllc@gmail.com | Godot users can open our project file |
| 11 | [Skai Generated](https://www.youtube.com/@imskaigenerated) | 41K | 26K | Dream game, no coding experience (47K) | hello@gener8tive.ai | Same promise, same viewer |
| 12 | [Creauctopus](https://www.youtube.com/@miniyeti88) | 53K | 9.7K | Mobile game with AI, earn money (149K) | About page | Mobile games |
| 13 | [Games BY ARSH](https://www.youtube.com/@Gamesbyarsh) | 16K | 12K | Made a cartoon game (37K) | gamesbyarsh@gmail.com | Small phone games |
| 14 | [Code Lover](https://www.youtube.com/@Code_Lover_182) | 81K | 77K | 3 AIs build Hill Climb Racing (1.0M) | manashbuisnesslover@gmail.com | Small racers and runners; viewers in India, few will pay $20 (est.) |
| 15 | [RemakeBench](https://www.youtube.com/@remakebench) | 8K | 13K | 7 hours to build this game (345K) | About page | Shows cost and time, as we do |
| 16 | [Silas AI](https://www.youtube.com/@Silas-AI) | 16K | 23K | 1 Minute vs 1 Hour vs 1 Day (626K) | brands@silasedel.com | Ladder videos, takes affiliate links |
| 17 | [quisshy ai](https://www.youtube.com/@quisshyai) | 56K | 78K | Scariest horror game (2.4M) | About page (unverified) | AI against AI; we could be a contestant |
| 18 | [Clydiie](https://www.youtube.com/@Clydiie) *(old list)* | 25K | 37.5K | 2 weeks, it's playable (1.33M) | About page | Best storyteller here; already sells sponsor spots |
| 19 | [Max Blade](https://www.youtube.com/@MaxBladeTv) | 22K | 69K | $349 against $4.40 for one game (68K) | none shown: a public comment | Compares price |
| 20 | [Enigma](https://www.youtube.com/@enigma33121) *(old list)* | 11K | 118K | Spider-Man, two AIs (482K) | enigmayt632@gmail.com | AI against AI |
| 21 | [Zo](https://www.youtube.com/@ZoDevAI) | 9K | 33K | Viral Roblox game in 24 hours (41K) | ZoDevAI.work@gmail.com | Time challenges |
| 22 | [AI PILLED](https://www.youtube.com/@AiPilled) | 8K | 27.5K | Make my dream game (194K) | AiPilledContact@gmail.com | Contests; last video 30 days ago |
| 23 | [Dumble](https://www.youtube.com/@DumbleDEV) | 6K | 245K | Viral game in 24 hours (374K) | About page | The 24-hour format |
| 24 | [Viral Echoes](https://www.youtube.com/@ViralEchoes2) | 10K | 138.5K | Merging games (287K) | viralechoesbusiness@gmail.com | Tries every new tool |
| 25 | [Cole](https://www.youtube.com/@ColeMNTY) | 27K | 109.5K | Clash Royale in Roblox (384K) | colemnty@gmail.com | Small remakes; Roblox viewers |
| 26 | [LanceyPoo](https://www.youtube.com/@LanceyPooAi) | 19K | 24K | Viral Roblox game, full process (137K) | About page | Shows the whole process |
| 27 | [AlaaB211](https://www.youtube.com/@AlaaB211) | 18K | 22.5K | Merged two games (172K) | com.vij5@gmail.com | AI experiments every week |
| 28 | [Boxy](https://www.youtube.com/@TheOnlyBoxy) | 34K | 38.5K | Roblox horror game with AI (50K) | theonlyboxyyt@gmail.com | Story videos |
| 29 | [fwjelaa](https://www.youtube.com/@fwjelaa) | 6K | 23.5K | 2-hour free course (287K) | fwj@fwjelaa.com | Teaches beginners |
| 30 | [Minimunch](https://www.youtube.com/@Minimunchdev) | 120K | 121K | Same game in different engines (923K) | minimunch@faiz.mov | A big one to try once |

**Against the old 30** ([marketing-ready-2026-12-18.md](marketing-ready-2026-12-18.md) section 3): 7 stay (marked). Dropped, because their typical views are
low: MrWonderHow (290), Letta Corporation (1,850), Uniday Studio (3,850, Portuguese), SmartyRBX (5,300, Roblox only), JAKL Studios (6,150, engine
developers). Reserve: the other 9 YouTube rows, which make few AI-game videos or did not show up in this search. The 9 X and TikTok rows are not comparable (no view numbers) and stay as they are.
**The mail of Mon 12-28 should go to this list**; nobody was contacted.

### The offer

| Who | What they pay creators | Source |
|---|---|---|
| Lovable | Up to $450 once per new subscriber, by plan; 10,000+ followers | [its page](https://lovable.dev/partners/affiliates) (our older note said $100) |
| Base44 | $100 once per paying user | [its page](https://base44.com/affiliates) |
| SEELE | 30% for 12 months | [its page](https://www.seeles.ai/resources/affiliate) |
| Higgsfield | Up to 25% for up to 12 months | [its page](https://higgsfield.ai/affiliate) |
| Rosebud | 20%, length not said | [its page](https://lab.rosebud.ai/affiliates) |
| Tesana | No public page found; it pays for clips (unverified) | - |

**Ours: a free Ultra month (600 credits, at most ~$43 of AI) and 30% of every payment for 12 months**, paid 30 days after the customer pays, "I got free access
and earn a commission" said in the video. It matches the best offer of a direct rival. On Medium it is $6.00 of $20, and we keep $5.12 to $7.95. At 50% we would
keep $1.12 to $3.95, too thin. A fixed $100 is not possible for us: a payer leaves about $90 in their whole time with us (middle).

**Honest: commission alone will not convince the bigger ones.** At middle rates a 25,000-view video earns the creator about **$15** in a year, and channels of
this size get about $84-222 for one sponsored part (Sponsorbloom and Influesque averages, from search results, unverified).
*Other ways:* give them a finished idea instead of money ("your viewers write one sentence, you build it live"), feature their game in our gallery, or pay for
**one** video, $150 at most, as a test after 3 of 100 sign-ups pay. At middle rates such a video is worth $34 to us, at high rates $383.

**The tool: none for now.** Each creator gets `?ref=creator-<handle>`, and `/admin` already counts sign-ups, first games and payments per source, so HQ can pay the first
creators by hand once a month. From about 5 creators with paying users: **[FirstPromoter](https://firstpromoter.com/pricing), $49 a month**, which has a
[guide for Paddle Billing](https://help.firstpromoter.com/en/articles/8971503). Tolt costs $99 and takes 2% of payouts ([page](https://tolt.com/pricing)). Rewardful works only with Paddle's old
system (comparison sites, unverified).

## 5. The calculation

All inputs are at the top of [youtube-funnel.mjs](youtube-funnel.mjs) with their sources. The chain, and the three cases:

| Step | Low | Middle | High | From |
|---|---|---|---|---|
| Views → clicks | 0.3% | 0.7% | 1.5% | Agencies' ranges, 0.2-3% ([Passo](https://passo.co/blog/posts/influencer-marketing-benchmarks-2026), [Creators Agency](https://creatorsagency.co/blog/youtube-creator-performance-benchmarks-personal-finance-2026), [OpenSponsorship](https://opensponsorship.com/blog/influencer-marketing-benchmarks-click-through-rates)). Our own check: video 5's free game had 961 downloads from 628,833 views, 0.15%, a floor |
| Clicks → sign-ups | 4% | 8% | 14% | [marketing-plan.md](marketing-plan.md) Q2 |
| Sign-ups → first game | 40% | 55% | 70% | est.: 9 of 9 friends, 1 of 3 strangers since launch |
| Sign-ups → payers | 1% | 3% | 5% | marketing-plan.md; low is est. |
| Payers lost each month | 23% | 17% | 12% | [ChartMogul](https://chartmogul.com/reports/saas-retention-the-ai-churn-wave/) (AI products under $50 keep 23% of the money after a year), RevenueCat 2026 (from search results) |
| We keep per payer a month | $11.12 | $15.23 | $18.14 | [pricing.md](../pricing.md); the mix of plans is est. |

**One month of the same work, and dollars a month after a year of it**

| | Views | Clicks | Sign-ups | First games | New payers | Paying after a year | $ a month |
|---|---|---|---|---|---|---|---|
| Long videos, low | 1,336 | 4 | 0.2 | 0.1 | 0 | 0 | $0 |
| Long videos, middle | 27,000 | 189 | 15 | 8 | 0.45 | 2.4 | **$32** |
| Long videos, high | 155,800 | 2,337 | 327 | 229 | 16 | 107 | $1,855 |
| 40 Shorts, middle | 120,000 | 29 | 2.3 | 1.3 | 0.07 | 0.4 | $5 |
| Creators, low | 2,500 | 8 | 0.3 | 0.1 | 0 | 0 | $0 |
| Creators, middle | 40,500 | 284 | 23 | 12 | 0.7 | 3.6 | **$24** |
| Creators, high | 165,000 | 2,475 | 347 | 243 | 17 | 113 | $962 |
| $1,000 of ads, low | - | 667 | 27 | 11 | 0.3 | 1.1 | -$1,001 |
| $1,000 of ads, middle | - | 1,429 | 114 | 63 | 3.4 | 18 | **-$755** |
| $1,000 of ads, high | - | 3,333 | 467 | 327 | 23 | 153 | $1,645 |

- **The odds, every input drawn separately:** half of the months stay under 6-21 sign-ups and $9-28; one in ten passes 83-255 sign-ups and $140-407;
  $1,000 or more in 0-2.7%.
- **One hit is not a business:** a single 1,000,000-view video at middle rates brings 560 sign-ups, 17 payers, $256 in the first month and $1,359 in all.
- **Shorts are a side bet that costs you nothing:** if one ran like HQ's Keyhole (5.69M views a week), it would bring ~475 sign-ups a month and $1,016. Only
  1 of HQ's channels did that so quickly, and its viewers came to watch, not to make (est.).

**Backwards, every month**

| Goal | Case | Paying at once | New payers | Sign-ups | Clicks | Long-video views |
|---|---|---|---|---|---|---|
| $1,000 | middle | 73 | 12 | 412 | 5,149 | **735,574** |
| $1,000 | high | 57 | 7 | 137 | 979 | 65,246 |
| $5,000 | middle | 363 | 62 | 2,060 | 25,745 | **3,677,870** |
| $5,000 | high | 285 | 34 | 685 | 4,893 | 326,232 |

At low rates neither goal is possible: a free account costs as much as a sign-up brings. *Other ways to the same $1,000 with fewer views:* more sign-ups who
play and pay (step 1 of the path), viewers who want to make games (format 3 and how-to titles), or bigger plans: one Ultra payer leaves $50 a month, four times a Medium one.

## 6. The pilot

[youtube-pilot-script.md](youtube-pilot-script.md): ready to read, with 5 titles, 3 thumbnails, 5 Shorts, and who does what each day. The real numbers stay as
blanks until the 7 days have happened.

## 7. What was not checked

- **YouTube Studio numbers of other channels** (stayed to watch, click rate on thumbnails) are private. Everything here is views, titles, frames and comments.
- **Click rates:** I wanted to measure tracked links in 420 descriptions. YouTube then blocked this PC's anonymous requests (HTTP 429, about 04:40 on 12-26), and
  I stopped. So the click rate is agencies' ranges plus one real count. *Other ways:* our own `?ref=yt-tp` after the pilot, or the check again in small steps.
- **Our own rates:** 3 sign-ups and 1 first game since launch are too few to use. The middle column is other companies' averages. Put our numbers into the script
  after 100 sign-ups and run it again.
- I can't hear audio: "accent" comes from the comments, "calm" is my reading of the transcript.
