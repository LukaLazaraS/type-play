# Plan: first users in ~2 weeks, launch in ~5 weeks

## Start here (handoff, 2026-10-20 evening)

- **No paid beta (Luka, 10-25, settled):** beta 1 (closed, free: friends and family with the beta code, for feedback),
  then straight to the **open launch** (everyone can sign up and buy; ads). Package 8 merged into the launch (package 9).
  Billing still switches on as soon as the sandbox tests pass and the IE + Small Business Status exist (Mon 10-26),
  even while beta 1 runs.
- **10-25: the Paddle sandbox passed on this PC** (a plan, 3-D Secure, a declined card, the upgrade, switch at renewal,
  cancel and keep, packs, the portal, simulations, refunds: `apps/web/README.md` "The Paddle sandbox on this PC"; two
  bugs fixed on the way), and a refund now also cancels the subscription (Luka 10-25). **Live is prepared, billing
  off:** the live catalog with its five price ids in `deploy/api/compose.yaml`, the live destination
  (`https://api.typeplay.app/webhooks/paddle`), `PADDLE_LIVE_API_KEY` and `PADDLE_LIVE_WEBHOOK_SECRET` in the root
  `.env`; the API accepts them (started on this PC: the five prices match); the live client token is written into the
  switch. Left for go paid (`docs/beta/runbook.md` step 13): the IE (Mon 10-26), then the switch and the `api` and
  `site` deploys. The Cloudflare skip rule is in (Luka 10-26, checked from outside).
- **10-26 (Luka):** the public refund page says a refund of a plan payment also cancels the subscription, so nothing
  renews; a chargeback cancels the subscription too, whatever the payment (no second charge, no second dispute); an
  upgrade's refund keeps cancelling at the period's end, under the same 14-day unused-share rule (every credit used:
  no refund). Billing stays off and nothing is deployed: the go-paid deploys ship it.
- **10-25: beta codes are live** (Luka 10-24): testers sign in with any Google account and type six digits on the
  closed-beta page (`npm run admin:live -w @typeplay/server -- code add | list | remove`, `docs/beta/runbook.md` step 8;
  the first code, 20 uses with 50 credits each, went to Luka 10-25). Invites by address work as before.
- **10-24, beta 1 is live** (closed beta, invite only): typeplay.app with the app on, `api.typeplay.app` on the CPX32
  (`/health` as `docs/beta/runbook.md` step 5), the 10-20 game loader on typeplay.dev; commit `3c7bdcc` (the app switch
  and tonight's doc fixes are not committed yet). Sign-in's redirect fixed the same night (it went to Next's own
  address, https://0.0.0.0:3000: `publicOrigin` in `apps/web/src/lib/safe-next.ts`). **Paddle's live account was
  approved 10-24** (checkout on for typeplay.app; HQ set the dashboard: default payment link https://typeplay.app/billing,
  statement descriptor TYPEPLAY, discount codes and saved cards off, sales tax exclusive, balance USD). Payout details:
  Luka adds his personal USD account, which he says the IE will use too. **Next before any live sale: the IE + Small
  Business Status** (parked rows 2 and 3). Next, in Luka's order: his smoke test (runbook step 7), then the **beta
  code** (a 6-digit code on the closed-beta page instead of inviting each tester by address, Luka 10-24). **Since 10-25
  dev and the automated tests on this PC have their own databases** (`typeplay_dev`, and since 10-27 one per test run,
  on this PC's Postgres: `docs/environments.md`), so they run any time; the admin CLI reaches the live beta only as `npm run
  admin:live`. Sign-in stays on the live Supabase project. The environments are **dev, test and production** (Luka 10-25,
  no "staging"): **test** is an online copy for inner testers on a private domain, later, not now. **No second Supabase
  project (HQ, 10-25):** until test exists the Paddle sandbox purchases run on this PC against a database of their own,
  `typeplay_sandbox`, with a tunnel for Paddle's webhooks (parked row 21). **Billing stays off on the live server until
  both: the sandbox tests pass, and Luka has registered the IE + Small Business Status (Mon 10-26; a sale before that is
  taxed 20%, not 1%); then it goes on and stays on** (`docs/beta/runbook.md` "Go paid"). **Android export goes on** once
  `ANDROID_KEY_MASTER` is in Luka's password manager and his phone test passes.

- **10-20 batch (no Luka input), done and green** (root check 5/5, public build has no app routes; the
  folder moved to `master-project/startups/type-play`: `npm install` relinked the workspaces):
  **security review of beta 1's public surface** (the invite gate holds on all 35 signed-in routes; 5 fixes:
  the Free daily cap counts metered cost on stopped runs, reports capped per game, 413 for big bodies,
  an open redirect in `safe-next.ts`, a test leaving $20 on the cap; `apps/server/README.md` "Security review
  10-20"); **the Free-plan badge** (`apps/games/play.html`, a right-edge tab that never takes taps; `game.json`
  `badge`); `.godot/` cleared after every reset/restore; **showcase polish by chat** (`show-*-polished`, gallery
  "Showcase: original vs polished") and **the low-effort test** (Fast low saves only ~12%: the first step's
  thinking dominates); `apps/web` `prebuild` clears `.next/dev` (stale dev route types broke the public build).

- **Checkpoints 4 + 5 (night of 10-18 → 10-19), done and green** (root `npm run check` 5/5, the public build
  has no app routes, nothing left running; the PC was shut down afterwards at Luka's request):
  **beta kit** (invite-only access: uninvited Google sign-ins get the closed-beta page and no account; `admin
  invite add|list|remove`; "Send feedback" + `admin feedback …`; `docs/beta/invite.md` and
  `docs/beta/runbook.md`); **Android off for beta 1** (`ANDROID_EXPORT: "0"`; `deploy.mjs api` needs no
  Android key while off); **six Opus showcase games** (`packages/agent/RESULTS.md` "2026-10-19: showcase",
  gallery group "Showcase (Opus)", ready in `apps/games/builds/show-*`; on the home page since 10-27, the six
  polished copies in the order Island Rush, Sky Stack, Gingerbread Guard, Petal Pop, Rooftop Ninja, Sky Hopper, then the
  eight earlier test games); **chat edits on big games** (27/27 Fast edits passed, median 0.3 credits as
  priced, range 0.2-1.4; Smart ~6× the credits for the same result; EDIT.md rules tightened; the chat no
  longer looks stuck while the model plans: `RESULTS.md` "2026-10-19: chat edits"); **launch docs**
  (`docs/launch/demo-video.md`, `docs/launch/page-copy-proposals.md`). The runner isolation test is dropped
  (a safety check stopped it twice): parked row 15, an outside review before the open launch.
- **"deploy" (Luka's word, before the Paddle application):** deploy the frozen 10-17 copy of the site
  (the decided pricing, "Your game is yours", the support phone): `node <scratchpad>/site-snapshot/deploy/deploy.mjs site`
  from the session's scratchpad (`C:\Users\lazar\AppData\Local\Temp\claude\c--Users-lazar-Desktop-projects-type-play\4a471dec-4201-431d-b709-7a3aff50a367\scratchpad\site-snapshot`;
  it holds a copy of `.env`: delete the folder after the deploy). The newer privacy sentences in the repo
  (scrambled email, share page address, Android key, gallery, feedback) wait for Luka's website review. If the
  copy is gone (Windows cleans temp folders), deploy the repo after Luka OKs those sentences.
  **10-23 preflight: don't deploy the copy.** It is on Next.js 16.4.0 (two critical advisories published 10-22;
  the repo is on 16.4.3) and its `node_modules` link points at the pre-move `Desktop\projects\type-play`, so it
  can't build as it is. Proposed instead: the repo, `NEXT_PUBLIC_APP: "0"` first, `"1"` once the API is healthy
  (`docs/beta/runbook.md` step 6), pending Luka's word.

- **10-19, the beta-1 kit (package 6):** invite only (`BETA_INVITE_ONLY`, `admin invite add | list | remove`), the closed-beta page, Send feedback (`admin feedback list | show | done`); the invitation `docs/beta/invite.md` and the go-live and beta-day steps `docs/beta/runbook.md` (`apps/server/README.md` "The closed beta and feedback").
- **Checkpoint 3 (10-18 night), done:** the Android follow-ups (phone links always short, 79 characters,
  so the QR works on R2 too; the app icon on later visits; a Stop/claim race fixed), the **public gallery**
  (`/explore`, opt-in listing, anonymous play counts, reports + `admin gallery …`; UI pass by the skills),
  and five runner hardening fixes found by reading the code (`apps/server/README.md` "Left for later").
  **The automated runner isolation test is dropped:** stopped by a safety check twice (10-18, and 10-19 on
  Luka's request). The 10-17 hand check in WSL and the 10-18 fixes stand for beta 1; an outside security
  review of the runner before the paid launch replaces the test (docs/parked.md "Waiting for Luka"). **Checkpoint 4 candidates:** showcase games for the home page made with the new
  genre skills (parked #14: Claude builds candidates, Luka picks), the demo video script (launch);
  real sound effects (parked #10) need Luka's OK to download a CC0 sound library (Kenney's audio packs).

- **Checkpoint 1 (10-18 evening):** Luka works in checkpoints and checks his Max usage at each one
  (the weekly limit was hit once on 10-18 and reset). Done at this checkpoint: **payments complete**
  (parts 1-3 + a 13-finding review fixed: ledger, Paddle webhooks, billing + checkout pages; nothing
  has touched the real Paddle, keys come Monday), **Android export server side** (image, runner job,
  signer, keys, API; proven in WSL: APK 8 s, AAB 44 s), **a UI/UX pass by the skills over every app
  screen** (`DESIGN.md` "App screens", before/after in `.impeccable/review/ux-before|ux-after`).
  Test suites at the gate: root `npm run check`, `test:ledger`, `test:proxy`, `test:android`,
  `test:billing`, `test:e2e`, `test:android:e2e` (apps/server), `shot-app.mjs` + `shot-worst.mjs` (web).
  **Checkpoint 2 (10-18 night), done:** the Android screens (the pill, setup, the hub with APK / AAB /
  phone link with a QR / key download / checks, the Google Play checklist) with their UI pass:
  `apps/web/README.md` "Export to Android", `shot-android.mjs` (43 checks, in `shot-app.mjs` 161).
  **Checkpoint 3 candidates (no Luka input):** the two Android server follow-ups from the screens
  report (a short `/android/dl/<token>` redirect link in R2 mode so the QR stays scannable; a
  `GET …/android/icon` route so an uploaded icon shows on later visits), the runner isolation test in
  WSL (`apps/server/README.md` "Left for later"), the public gallery with play counts (PLAN item 9).
  **Needs Luka:** the Paddle sandbox session (Mon), the server + API key (Wed), the privacy
  wording approvals, the Android defaults (package scheme, no debug builds, encrypted key copy,
  SDK licence), `deploy.mjs android-key` + the master key into his password manager.

- **Checkpoint 2 (10-18 night): the Android screens are built and reviewed** (`apps/web/README.md` "Export to
  Android": the pill, `/games/<id>/android` with setup, the hub, APK/AAB, the phone link's QR, the key, the Play
  checklist; the UI pass by the skills done; tests: `scripts/shot-android.mjs` inside `shot-app.mjs`, `shot-worst.mjs`).
  **Needs Luka:** the legal line in `legal.ts`, `site.ts` Android → "now" at go-live, the measured build times.
- **10-18 night, the public gallery with play counts is built** (item 9 below): the Share menu's "Show it in the gallery", `/explore` (noindex then; indexed since 11-20, package 9), plays counted with nothing about the visitor, Report this game + `admin gallery …`; `apps/web/README.md` and `apps/server/README.md` "The public gallery"; its provisional calls wait in `docs/parked.md` "For Luka's website review".
- **Live:** https://typeplay.app (public pages, Hetzner CX23 + Caddy behind Cloudflare) and
  https://typeplay.dev (games, R2), since 10-15. **The live site is still the 10-16 version**: the
  new plans (Free/Medium/High/Ultra/Ultra+), "Your game is yours", the support phone and lighter
  icons are ready and checked but wait for Luka's "deploy" (the deploy is blocked without his
  explicit yes). `node deploy/deploy.mjs site`; the app stays off live (`NEXT_PUBLIC_APP: "0"` in
  `deploy/server/compose.yaml`). Note: package 5 prep changed `deploy/server/Dockerfile` and
  `compose.yaml` (API origin args); a failed site build changes nothing live.
- **Nothing from 10-16 to 10-18 is committed yet:** commit + push only when Luka says so.
- **Done:** step 1 (Godot check), step 3 (agent core: portrait-first games, the 3D model
  catalogue, the check fails a game whose page stops answering), **step 4 on this PC** (backend
  `apps/server` + app screens in `apps/web`, contract `packages/shared`), **step 5's code**
  (`deploy/README.md` "The API": R2 publish, image, key proxy, a throwaway Linux user per run,
  `api-setup` / `api-assets` / `api`; nothing bought or created). How the agent works and costs:
  `packages/agent/RESULTS.md` (10-17: big games take 5-16 min, no 60-min problem). Gallery:
  `cd packages/agent && npm run gallery` → http://127.0.0.1:8070/.
  **10-18:** /account (credit history, download my data, delete account), rename / download as .zip /
  delete a game, effort per message, share pages `/play/<id>` with link previews (noindex then; gallery games indexed since 11-20, package 9):
  `apps/web/README.md` "Account, game management, share pages". **10-18, the code review's fixes:**
  credit holds and builds-at-once per plan, the charge from `chargeUsd`, a Stop after the agent
  finished charges nothing, closed-account tombstones (privacy text changed, Luka to approve), the
  key proxy meters tokens, runner hardening, the check's browser over a pipe (no port):
  `apps/server/README.md` ("How a message runs", "Live mode"); migration applied to the dev database.
  **10-18, payments part 1 of 3** (`docs/payments-design.md` §3-4, §11): the credit ledger with expiry
  buckets (Free's 20 a month, plan credits carrying over one month, packs for 12), the kill switch,
  `admin user|audit|flag`, migration `20261020000000_billing` applied: `apps/server/README.md`
  "Credits: the ledger". **10-18, part 2 of 3** (§5-7, §10-12): the Paddle client, the catalog script, the
  env guards, `POST /webhooks/paddle` with its inbox and the handlers (plan, renewal with the cap, upgrade,
  pack, cancel, past due, refund, chargeback → hold, account close), the billing services part 3's endpoints
  will call, `admin events|event|retry|refund|sync|downgrade`, `test/billing.mjs` (153 checks against a Paddle
  stub): `apps/server/README.md` "Billing: Paddle". Nothing talked to the real Paddle yet (no keys until
  Monday). **10-18, part 3 of 3, INTERRUPTED, see the top of this list** (§7-9): the `/billing` endpoints (`billing.controller.ts`, `BillingInfo` in the
  contract), the `/billing` page (strips, plan card, picker with Paddle's preview, payments), `/billing/checkout`
  with the tick box and the Paddle.js overlay, the game page's credit panels, `/create?plan=`; tests in
  `test/billing.mjs` and `apps/web/scripts/shot-app.mjs` (against the stub). **Monday's sandbox checklist**
  (keys, test cards, what only real Paddle can confirm): `apps/web/README.md` "Plan and billing".
- **Run everything locally:** `npm run dev` at the root (site :3000, games :3001, API :3002 with
  real builds on Luka's Max), open **http://localhost:3000**. Beta credits by hand:
  `npm run admin -w @typeplay/server -- grant|plan|list`.
- **Luka's PC must never lag:** heavy work through `packages/agent/tools/cpu.mjs` (CLAUDE.md, Known traps).
- **Next, in order:**
  1. Luka says "deploy" → site live before the Paddle application (Mon 10-19).
  2. Luka tests real Google sign-in locally and builds one game (only he can).
  3. **Package 5 go-live:** Luka picks the server (`docs/server-proposal.md`: CPX32 ~$42/month,
     or CX33 if in stock) and creates the Anthropic API key (`ANTHROPIC_API_KEY` in the root
     `.env`); then `api-setup --yes`, `api-assets`, `api` (`deploy/README.md`). Turn on Hetzner
     backups for the games data. The Anthropic question (`docs/anthropic-question.md`) is still open.
  4. **Beta 1 (Fri 10-23):** `NEXT_PUBLIC_APP: "1"`, deploy the site, grant testers credits.
  5. **Done 10-18 night** (`RESULTS.md` "10-17 night"): Haiku builds of big prompts in 3 steps,
     the GOTCHAS line, the tower-defence and racer genre skills, "look finished" rules, `chargeUsd`
     (the player pays only for kept attempts). Luka plays the new games in the gallery
     (`td2-haiku`, `td2-sonnet`, `m3big3-haiku`, `racer-haiku`, `racer-sonnet`) next to the Opus
     ones, and `td2-haiku` / `racer-sonnet` on a phone (frame rate).
  6. Package 7: finish payments part 3 (above), the Paddle sandbox session with Luka's keys, then
     Android export (`docs/android-export-design.md`): **server side built 10-18** (image, runner job, signer,
     queue, keys, contract, tests; WSL-proven: APK 5 s, AAB 36 s offline; `apps/server/README.md` "Android export"),
     the web screens (§11 of the design) are next; the genre skills are done. **The real export end to end 11-21**
     (HQ job `typeplay-android-golive-20261121`): Rooftop Ninja through the API on Luka's PC as a Medium user (the
     Windows toolchain, `apps/server/scripts/android-setup-win.mjs`; `npm run test:android:real`): APK 30 s, AAB 200 s,
     every check green; on the Android 16 emulator the APK (adb) and the AAB (bundletool build-apks + install-apks)
     installed with no warning, played, and quit cleanly on Back and swipe-away; Godot's boot logo hidden (the icon
     splash, then the game). The live image exports the same game's APK in 12 s. Left for Luka: parked #14.
- **Parked items with dates:** `docs/parked.md`.
- **Done 2026-10-13, step 2 (public pages), reviewed and documented:** `PRODUCT.md` (product
  record) and `DESIGN.md` + `.impeccable/design.json` (the "home screen" design system) are
  the design authorities for all UI work in `apps/web/`; load the Impeccable skill for changes.
- **2026-10-14, monorepo (Claude decided, Luka delegated):** `apps/web`, `apps/games`, `packages/agent`,
  npm workspaces + Turborepo; `npm install` once at the root, `npm run dev` starts the site and the
  games origin, `npm run check` runs every package. Reasoning in `docs/decisions.md`. The next
  packages land as `apps/server`, later `apps/desktop`, `apps/mobile`, `packages/shared`.
- **2026-10-14, after Luka's review:** every game on the site is playable (one shared Godot
  web engine + a 12-40 KB `.pck` per game) from the new **`apps/games/` package**, the games origin
  (typeplay.dev live, port 3001 in dev): loader `play.html`, `engine/<version>/`,
  `builds/<id>/{index.pck,game.json}`, see `apps/games/README.md`. The "say what to change" section is a live
  simulation playing four real versions from the runner's git history, and the ship section
  mentions one-click Google Play publishing as next. Competitor pricing research (Lovable,
  Bolt, v0, Replit, Base44, Rosebud, Emergent, Anything, Astrocade, Ludo) is in
  `docs/research/competitor-pricing.md`; it feeds parked #9 (credits design).
- **2026-10-16, full competitor analysis** (~40 AI game builders, the giants' launches, traffic,
  funding, revenue estimates, price per game, store exports, what to copy): `docs/research/competitors.md`,
  detailed reports with sources in `docs/research/competitors/`. Luka approved the resulting
  improvements on 2026-10-17: section **"Better than the competitors"** below.
- **Build notes (2026-10-13):** `apps/web/` is scaffolded (Next.js
  16.4, Tailwind 4, Motion, Phosphor icons); real game data in `apps/web/src/content/games.ts`,
  site facts and plans in `apps/web/src/content/site.ts`, legal drafts in `apps/web/src/content/legal.ts`
  (seller name, refund rules and plan names are drafts for Luka to confirm). `PRODUCT.md` holds
  the product record for the design skills. The home-page direction round is open: four
  first-viewport sketches in `.impeccable/mocks/decision/` (Home Screen = the roll, Title
  Screen, Cut-Paper Pun, category standard); payload `.impeccable/decision-home.json`, seed key
  `350cbde1`. **Luka chose Home Screen (2026-10-13).** Built: home, pricing, terms, privacy,
  refunds, `/create` placeholder, 404; direction contract in the surface brief
  (`.impeccable/surfaces/web-src-app-page-tsx.md`); the other sketches are kept in
  `docs/design/directions/`. Dev server: `npm run dev (root: site + games origin)`; screenshots:
  `node scripts/shot.mjs` (Playwright on the installed Edge; Turbopack's file watcher misses
  CSS edits on this PC, so restart the dev server after editing `globals.css`).

Updated 2026-10-12. Luka works 8+ h/day, 6 days a week. Claude Code (Max 20x) does the typing;
Luka directs, tests, plays the test games and decides. Hours are working hours in sessions;
dates are targets at that pace.

## Who pays for the AI, when

- **Builder** (Claude Code building this repo): Luka's Max, always.
- **Game agent on Luka's PC (dev):** Luka's Max login, now and for every later update. Each
  run reports tokens and API-equivalent $, so cost per build is still measured.
- **Game agent on the live server (beta + launch):** our API key, for everyone including
  Luka. The Max token never goes on that server. The setting is `AGENT_AUTH=max|api`.
- **Ask Anthropic before beta 1 (Luka emails sales this week):** their Claude Code legal page,
  section "Can customers offer Claude Code in their products?", says a platform running Claude
  Code in hosted sandboxes may not pay for its users' Claude usage. The Agent SDK runs the
  Claude Code binary, while the Agent SDK page says products for your own customers are fine
  under the Commercial Terms. Ask which applies to us. If the answer is no, the live agent
  runs on our own loop over the plain API (~2 days of work). Tools, templates and Godot rules
  carry over, so the code that calls the model stays a thin, separate layer.

## Work packages

| # | Target | Work | Done means | Hours |
|---|---|---|---|---|
| 1 ✅ | Mon 10-12 | **Godot check**: done, passed (`proof/RESULTS.md`) | Godot 4.7.2 + export templates on this PC; command-line web export works; the agent builds one small game from one prompt and edits it with a second; Opus / Sonnet / Haiku compared on tokens, $, minutes, and whether the game works | 8 |
| 2 | Tue 10-13 | **Landing page** | Live HTTPS site on our domain: what it does, pricing, terms, privacy, refund policy (14-90 days, Paddle named as merchant of record) → Paddle application sent | 4 |
| 3 (done 10-17; `packages/agent/RESULTS.md`) | Fri 10-16 | **Agent core, 2 genres**. Done: isolated agent, rules + learned mistakes list, NOTES.md + git per edit with rollback, check with game-over shot and feature tests, Haiku-first edits, plain player messages, runner + puzzle genre skills, short-step Haiku builds ($0.07-0.12), gallery, portrait-first games (10-17), 3D model library: 8,449 CC0 models from `E:\3D models` searchable by the agent, which copies only what a game uses (`tools/assets.mjs`, 10-17). Batch test dropped: defaults are decided, users can switch | Runner + puzzle templates; Godot 4 rules for the agent; Kenney CC0 catalogue the agent can search; the agent runs the game and screenshots it before replying; test prompts built and auto-checked in batches, Luka plays the ones that pass | 25 |
| 4 | Wed 10-21 | **Web app (on this PC)** | Login, projects, chat with streaming, preview frame, version history (git per project: undo any edit), credit tracking | 30 |
| 5 | Thu 10-22 | **Server + API** | CPU server; one container per project; web export on every edit; previews on a separate domain; API account with credits; key added by a proxy, never inside containers | 8 |
| 6 | Fri 10-23 | **Closed beta 1** | 5-10 people, free, invite only, credits given by hand | 10 |
| 7 | ~10-30 | **Genres 3-4, Android, payments** | Racer + tower defence (skills done 10-18: `packages/agent/genres/racer`, `genres/towerdefence`, plus "look finished" rules; test builds in `RESULTS.md` "10-17 night": Haiku TD $0.49, Sonnet TD $1.08, racer $0.38 / $0.78, all close to Opus' layout); APK + AAB on demand (signing key handed to the user; one build per project at a time); Paddle checkout, plans, top-ups, webhooks → credits, free-tier limits; **sliders for numbers live 11-22** (row 6 of "Better than the competitors"); **the Google Play publish wizard live 11-22** (row 5: seven steps from a game to a ready Play listing, store pictures from the game, texts and checks by code, no credits; the hosted privacy page waits on Luka's yes) | 37 |
| 8 | - | **Merged into the launch** (Luka, 10-25: no paid beta) | Its work (paying users, cost per user measured, fixes) is package 9's | - |
| 9 | week of 11-09 | **Open launch** | Everyone can sign up and buy; ads; final landing + pricing, demo video (the YouTube channels are the funnel), go live; cost per user measured, fixes (was package 8). **Cost per user measured 11-19** (`docs/beta/beta1-findings-2026-11-19.md`, `admin stats`): $8.77 of AI and 145 credits per outside tester over 3 weeks, $0.060 of AI per credit (the rule holds). Fixed and live 11-19: estimates and plan cards from real charges (they understated Smart/Best 2-4×; a fresh Free Fast build then charged the 4.5 it showed), a waitlist on the closed-beta page (64% of sign-ins stopped there), the size check's key-remap stop, the home page's build times. **Beta 2 from 11-19** (`docs/beta/beta2-2026-11-19.md`): the 13 people the closed-beta page had stopped invited on Free and mailed once; the Free plan's size (20 a month, 5 a day) is set from their use: `admin stats`, its last part. **Final landing + pricing live 11-20** (judged side by side with Astrocade, Rosebud, Rork, Tesana, SEELE, Lovable and Bolt: `docs/references.md`; what went in: `docs/launch/page-copy-proposals.md`): plan cards that follow the app, a "What credits buy" table on /pricing from the API's own estimate (a change, a simple and a big new game per AI, with dollars at Medium's price), held to the API by `apps/web/scripts/numbers-check.mjs` in `npm run check`; billing off said on every buy button and credits link (closed beta: the waitlist; open sign-up: "not on sale yet, Free is how to start"); the paths home → /create → sign-in → first build and pricing → plan checked in both states at every phone shape and at 200% text (`apps/web/scripts/shot-launch.mjs`, 66 checks; `shot-app.mjs` 236 with billing on). **Google's own sign-in button and share pages in search live 11-20** (HQ job `typeplay-signin-name-share-search-20261120`, judged against Astrocade, Rosebud, Lovable and Bolt; parked #28 and #13 in "Done"): Google's button on typeplay.app, brand verified, so Google's window names TypePlay with its logo (Chrome's dialog: typeplay.app), checked with a real sign-in at a phone's size; the header's Sign in opens it on the first screen and comes back to the page; gallery games indexed and in `sitemap.xml` (link-only games noindex), titles with the genre, a hook per genre, VideoGame + BreadcrumbList, the date a game joined the gallery and a row of 12 more gallery games, `/explore` indexable, 503 + Retry-After while the API is down (`apps/web/scripts/shot-search.mjs`). **A one-line description per game live 11-20** (HQ job `typeplay-game-pitch-20261120`; checked live as Googlebot: the line under the name, as meta, OG and Twitter description and the VideoGame description; all 16 gallery games have one: the 6 showcase lines by `gallery showcase`, the 10 players' by `admin gallery pitch --write` in the api container on our API key, $0.0092 with its dry run; `apps/server/README.md` "The game's public line"): every build and change that built the game writes or keeps one sentence about it (`packages/agent/tools/pitch.mjs`: Haiku 5.5 at low effort, one turn, beside the closing calls, from NOTES.md, name and genre, never the prompt; a code check holds its rules; kept in the folder's `PITCH`, in the build's commit), shown under the name on the share page and as its description, link previews and `VideoGame` description (with "Play free in your browser, no download." when it fits whole in 155); the owner edits it or goes back to the AI's in the Share menu (Description); gallery games from before get theirs once (`admin gallery pitch`, on the live server), the showcase's from `showcase.ts`. **Measured on real Fast builds** (Luka's Max login, API-equivalent; `packages/agent/RESULTS.md` 2026-11-20): a new game (Penguin Slide, 17.7 min, $0.164 charged): the call $0.0010, 8.3 s, 6,056 tokens in (2,899 of them a cache write) / 265 out, **0.6% of the build's charge**; a change that kept it ("Make the fish a bit bigger", 5.2 min, $0.009): $0.0012, 9.0 s, 6,444 / 454, 13% of that small change's charge (0.7% of the new build's); a second change that kept it ("Add a night level after 1000 metres", 8.5 min, $0.028): $0.0012, 6.5 s, 6,844 / 432, 4.3%; a change the size check stopped and a failed build make no call. **Wall clock added: 0 s** (the call ends inside the asset capture beside it: 61, 37 and 28 s). Haiku is the model: 12 of 12 lines pass on the quality sample (10 real NOTES.md files and a private case, $0.0007 a line), so Sonnet isn't needed. The ~6K tokens in are mostly the Agent SDK's own floor (the next-step ideas call costs the same, $0.0011); the only cut left is skipping the call when NOTES.md, the name and the genre didn't change, rare since the agent updates NOTES.md on nearly every change. **Every page fits every phone at 200% text, live 11-21** (HQ job `typeplay-ui-200text-pass-20261120`; DESIGN.md "The Large Text Rule"): the shared button wraps its label only when it would take more than 8px of its padding on each side (one-line buttons stay one line, 51px tall); /create, /terms, home, the closed-beta page and the share page's name fit at 200%; the closed-beta sign-in note is a line shorter; no lone dot (soft hyphens in genres, the figures line as parts, /explore's top game too); and what the inventory of every page found beyond the list: e-mails, web addresses and package names break only at their own places (`ui/Address.tsx`), the payments list, the account's balance, the Android pages, /pricing's credits table, the share page's Full screen, and game cards narrow for their text size (a long name breaks at a hyphen, from the live gallery's names). Before/after of every page by `apps/web/scripts/shot-compare.mjs --every-shape` (10 shapes × 100% and 200% text; 1,042 pairs with billing on, the sale-dependent pages again with the closed beta and with billing off): at 200% 123 shots didn't fit before, none after (a word breaks only when it is longer than its whole line); at 100% nothing else moved but the buttons' 50.4 → 51px, addresses breaking at their places instead of mid-word, and /billing's payments at 280px reading down (their state ran over the payment's name before). Two faults in the pictures themselves fixed on the way: Chromium's full-page picture dropped a phone's touch rules (every walk-through now shoots through `pageShot`, `dev-env.mjs`), and the compare's two sites had different push keys. Checked live on typeplay.app at 280, 320, 375 and 390 px with 100% and 200% text (/, /pricing, /terms, /privacy, /refunds, /explore, /create, a share page). Judged against Astrocade, Rosebud, Lovable and Bolt at 280/320 px × 100/200%: each runs wider than the screen, clips or overlaps labels at 200%. **The billing-off before/after done 11-21** (HQ job `typeplay-android-golive-20261121`): the Free plan's game, account and Android pages, 60 pairs (10 shapes × 100/200% text): 24 the same, 36 differing from the pass alone (the 200% layouts; at 100% only the account's address at its places, 173 px); 5 didn't fit before, none after. One fault the word check let through: at 200% on a 280px phone the Android and account titles left their full stop alone on the next line ("Android" / "."), now broken at the syllable ("An-droid.", "Your / ac-count.", the word kept whole wherever it fits: `.title__word`); the check now names a lone full stop or comma as a fault (`dev-env.mjs` `brokenWords`), and its inventory of every page at 280 and 320 px × 200% found two more, fixed: "Your games." signed out (the card keeps 20px a side at normal text and narrows to 12px at 200%) and the Android Play list's "questionnaire," (the line reworded, the same meaning). Still open: the terms' D1 (download any time) and D2 (showing players' games) clauses, Luka's (`page-copy-proposals.md`); the demo video (parked #16, its place on the home page waits in `content/demo.ts`); the IE before billing (#3); the description's privacy sentence (parked "Privacy: search engines may list gallery games", Luka's); the open-launch switch (`NEXT_PUBLIC_CLOSED_BETA` and `BETA_INVITE_ONLY` off) once beta 2's Free data and the IE are in; the C1-C5 copy with Android's go-live (the real APK and AAB proven on the emulator 11-21, package 7; C1's site.ts change written ready; it waits on parked #14: the key in Luka's password manager and his own phone's install). **Open launch live 2026-12-09 ~00:15 Tbilisi** (HQ job `typeplay-go-paid-20261208`): billing live on Paddle (`/health` billing live, ready) and open sign-up (`BETA_INVITE_ONLY` and `NEXT_PUBLIC_CLOSED_BETA` off), the seller named "Individual Entrepreneur" (legal pages dated 8 December 2026), the API server on a CPX42 (8 builds at once), and the work finished since Part 1 (12-01 to 12-07: run dollar cap, share-frame sandbox, isolation fixes, build capacity and retries, daily health report, game icons, plain failure lines) in one deploy of games, api and site. Live checks: a fresh account reaches /create; the live Paddle checkout shows $20/$50/$100/$200 (+ VAT). Left: Luka's one real purchase, the API card before 2027-01-02 (`docs/parked.md` row 24). **The launch's first week read 12-16** (`docs/beta/launch-week-findings-2026-12-16.md`, `admin:live stats --since 2026-12-09` and Cloudflare's zone analytics): **almost nobody came**: 2 sign-ups in 8 days, 0 messages, 0 games, 0 payments, $0.00 of AI per outside user (all 8 outside people since 10-27: $5.50, $0.060 a credit); no player message since 11-19 and no launch post, ad or mail found. Next by money: bring people (marketing research parked #23, the demo video #16, `?ref=` links), mail the 17 warm people it is open, a new Free account's walk-through (0 of 2 sent a first message), an `admin:live overview` read, the one real purchase. **A stranger's way to the first message walked 12-16** (`docs/beta/first-message-walk-2026-12-16.md`, `apps/web/scripts/shot-first-message.mjs`, both orders at 1440 and 390): no step broke and the idea survives the sign-in; fixed (**live 2026-12-17**, build `c1178b4` = live `a21a88b` + `d1d9e0a` only, branch `deploy-first-message`; the Windows/Steam pages on `main` stay off live while Windows is for the owner only; rollback image `typeplay-web:rollback-20261217`): the first build said "a few minutes" for 10 to 25 (now the AI's measured range), the sign-in moved from under the genres to under the idea (954 → 397 px; 1,095 → 346 on a phone), and back from Google the page goes to Build (it was two screens down); proposal: show the playable core while the rest builds. **Marketing plan for the first 300 users written 12-17** (`docs/launch/marketing-plan.md`, parked #23): a demo clip HQ records from the live app, one community post a day and free launch sites from 12-18, creator seeding with free credits, a TypePlay Shorts channel, our own itch.io jam, Show HN 01-05, Product Hunt 01-12, a $249 paid test from 01-12, every link with `?ref=`. **Plan steps 1-2 done 12-17** (HQ job `typeplay-demo-clip-overview-20261217`): the demo clip from one real Fast build (22.4 min, 4.4 credits; `docs/launch/demo/`) and `admin:live overview` with sign-ups by source, its baseline the plan's first Marketing log entry | 20 |
| 10 | **done (2026-12-18**, HQ job `typeplay-estimate-calibration-20261218`) | **Credit estimate matches the charge** (demo v3 build: shown 4.5, charged 7.1, +58%, and one build passed the Free plan's 5-a-day cap; `docs/launch/demo/NOTES.md`) | Calibrated on 101 real charges (`docs/pricing.md` "Measured 2026-12-18"): Fast new game 4.8 (3-8), Smart new 18.5 (12.5-23), Best new 46 (25-60), effort high ×1.3 new / ×2.15 change; shown as a range where the spread is wide ("about 5–8 credits"). `apps/server/test/estimate.mjs` (in `npm run check`) is a fit check on all 101 (the table was set on them): every group of 8+ within ±20% of its median and never below it, worst 14%, builds above what is shown 1 of 90 (old table 43 of 90). Held out for real, one half's median misses the other's by over 20% in 3 of 7 groups (+25%, -22%, -41%), so the app shows a range there; every second half's median is at or under the range's top. Next to Build on /create and Send in a game's chat (`ui/CapNote.tsx`): past the account's credits a warning ("May use up to 8 credits, and you have 4. If it needs more, it stops, keeps nothing it built, and the credits it used are spent."), past Free's day a quiet note ("…more than the 5 left today. It still finishes, taking the rest from this month's free credits."); neither blocks a build the plan allows. **Full e2e rerun green 2026-12-19** (HQ job `typeplay-e2e-rerun-20261219`, localhost, test databases): `test:e2e` 871, admin 88, members 149, retry 32, billing 260, android 101, play 129, ios 93, steam 47, assets 48, tuning 52, `npm run check` with the estimate test, `shot-estimate.mjs --check`; no fix needed, no deploy. 4a648b1 proven: `test/admin-e2e.mjs` now fails if a route on the `@Public()` AdminController lacks its 403 check (signed out, bad token, normal user) | 4 |
| | after | iOS export (cloud Mac), Steam/desktop, Blender tool, text-to-3D, more genres | | |

**Total: about 140 hours, ≈ 3 weeks of work.** The calendar runs to ~5 weeks only because
of the waits below.

## Better than the competitors (Luka approved 2026-10-17)

From `docs/research/competitors.md`: rivals keep games on their own site, charge $8-100 per game,
burn credits on their own errors, and some claim the user's game (Rosebud) or deleted it (Gambo).
Our lane: a real Godot project that goes to the stores, ~$1.33 a game, and the game is the user's.

| # | When | What | Copied from / why | Notes |
|---|---|---|---|---|
| 0 | first big game before beta 1; the full set **before going live** | **Godot test on big and small games** (Luka, 2026-10-17): several games per launch genre, small and big (e.g. a tower defence with waves, 4-5 tower types, upgrades, menu, 3 levels), on Haiku and Sonnet; measure minutes, $, turns and errors, and play each one. The good ones become the site's showcase games (parked #14), so one run does both | Tesana left Godot over ~60-min builds; our biggest test so far is the Haiku match-3 (12 min, 40 turns, `packages/agent/RESULTS.md`) | If big builds pass ~15 min: build in steps and show the playable core early (already done for Haiku). **10-17 first run** (`packages/agent/RESULTS.md` "big games"): TD on Sonnet 5.4 min / $0.61 (froze in the test runs, ran in a re-test: Luka plays it), TD on Haiku 12.8 min / $0.21 (good), 10-level match-3 on Haiku 16 min / $0.43 (core step at 47/50 turns): no 60-min problem; big Haiku prompts need 3 steps; the check now fails a game whose page stops answering |
| 1 | package 4 | **"Your game is yours"** on the home and pricing pages: you own it, no revenue share; you take it with you as an Android app (APK and AAB, paid plans) and share it by its play link | Rosebud's terms claim the output; Gambo deleted users' games on shutdown | The terms say it (`legal.ts` "Your games are yours", "Availability and changes"). **No whole-project download** (Luka, 2026-11-27: "players can download apks but not whole project"; removed for users 11-30, admin-only `game zip` for support) |
| 2 | package 4 | **Cost of every message shown** in the chat, plus a usage list per project; failed builds visibly free | #1 complaint about Tesana, SEELE, Rosebud, Rork | Rule already decided (`docs/pricing.md`: failed builds retried free, credits back) |
| 3 | package 4 | **Genre and tags on the first screen** of `/create` (10-27: the eight genres as drawn pictures, one pick at most: Runner, Platformer, Puzzle, Racer, Shooter, Tower defence, Arcade, Adventure; tags 2D or 3D, First-person, Retro, Cute, Sci-fi, Fantasy, Cozy, Hard, Roguelike, Turn-based, 2 players; left out on purpose: MOBA, Battle Royale, MMO, online play, Open World, Survival craft, Moddable/Automation; the picks steer the build, `packages/agent/tags/`; a Generate idea button is parked #27) | Jabali, Google Playground, Vibecode | |
| 4 | package 4 | **Share page per game** with link preview | Every rival; Playabl pivoted because users treat games as content to show | = parked #18b; the main SEO lever |
| 5 | package 7 | **Google Play publish wizard**: step by step; explains the 12 testers / 14 days rule; checks the game against store rules before upload; makes store screenshots and icon | Rork | **Live 11-22** (HQ job `typeplay-play-wizard-20261122`; rules from Google's Play Console Help, `_HQ` job folder `research-r1.md`). `/games/<id>/android/play`, from the Android page's "Publish on Google Play" card: seven steps as a step list with one open step (`?step=`), progress saved on the server per game (survives a reload, another browser, an API restart): (1) the Play account: personal or organization, $25, ID, device check, D-U-N-S, trader status, the 12 testers / 14 days rule in plain words with what to do; (2) app name, package name (Copy) and the upload key download (the user owns it); (3) the current version's AAB, built and downloaded with its checks; (4) the store pictures: the 512 icon cut by the API from the launcher icon's own picture (a warning and an upload right there when it is a start-screen crop), a feature graphic 1024×500 and 2-8 screenshots at 1080×1920 / 1920×1080 from a headless capture of the game in the runner (`packages/agent/tools/store-shots.mjs`, ~40 s), each downloadable and all in `listing.zip` (never the key); (5) the title, short and full descriptions drafted by code from the game's own line, genre and controls (no AI), editable with counters, category, contact email, a filled privacy policy with Google Sites steps; (6) the pre-upload check (package, build number above the one on Play, target SDK 36, no permissions, 500 MB, arm64, 16 KB, not debuggable, the upload key, the pictures' sizes and formats, text limits and Play's banned words) and the content-rating answers by genre to confirm; (7) every Play Console step in order with what to paste where, and for new personal accounts the closed-test kit: the testers' link, an invite to copy, "day N of 14" and drafts for the three Apply-for-production answers. No credits, no AI (a picture set is ~5 CPU-minutes, `docs/pricing.md`). Beats Rork's and Anything's Play flows on pictures, texts, declarations, the privacy policy, the check, the 14-day kit and key ownership; not built: their one-click upload to internal testing (a later step: a service account the user invites, F70). Tests: `apps/server` test:play 280, test:play:e2e 129, test:play:real; `packages/agent` test:store-shots; walk-through `apps/web/scripts/shot-play.mjs` 805/805 at every shape × 100/200% text. Checked live at 390 and 320 px with a throwaway Medium test account (AAB 62 s, pictures 42 s, no credit moved). **Waits on Luka:** TypePlay hosting the privacy page per game (`/privacy/<id>`, built, `PLAY_PRIVACY_PAGES` off live; parked) |
| 6 | package 7 | **Sliders for numbers** (speed, gravity, spawn rate): the agent keeps tunable values in one file, the app shows sliders, changes cost no AI and no credits | Astrocade; Manus has the best rival panel (its kept values go back through its AI) | **Live 11-22.** The agent keeps 4-8 numbers in `tuning.json` (rules: `packages/agent/tools/tuning.mjs`, game helper `lib/tuning.gd`; the check fails a missing, invalid or unused one and plays the game at every min and max); old games get the file with their next AI change; "add a slider for X" in chat works ($0.011). The **Tune** pill beside the game: a slider and a typed number each, units, the AI's number marked, reset per number, Reset all, Undo; a try restarts the game with the numbers in ~2 s (no save, no AI); **Keep these numbers** is a new version ("Tuned: Run speed 1.2 (was 1)", Restore rolls back) with the web build exported again, no AI, no credits; the APK/AAB and the download carry them. Fast build $0.341 with it vs $0.314 before. Checked live at 390 and 320 px with a test account (Keep 8 s). Later: numbers live while dragging (needs games to read them every frame) |
| 7 | package 7 | **The agent plays its own game before handing it over** (play-test bot) | Summer Engine, Rork, Tesana's Loop | Works (+$0.07, +4 min on Sonnet, `RESULTS.md`); test it on the big game (#0), then decide default on/off |
| 8 | package 9 (was 8) | **When credits run out, small Haiku edits still work** with a daily cap | Makko's "unlimited fallback model" | Changes `docs/pricing.md`: decide the cap with beta 1 numbers |
| 9 | package 9 | **Public gallery** of games with play counts | Astrocade, Tesana, all feeds | With #4 |
| 10 | after launch | **App Store wizard** (Apple ID or API key → cloud Mac build → TestFlight) and Steam export | Rork, Vibecode | **App Store wizard built and deployed, off live (2026-12-15**, HQ job `typeplay-ios-export-20261212`; `docs/ios-export-design.md`, `apps/server/README.md` "iOS export"): `/games/<id>/ios`, 7 steps, the owner's own App Store Connect key and Codemagic token, no Mac, no credits; a real build compiled and signed an IPA; TestFlight publish waits on the test app record (`parked.md` #30) and the privacy wording (#29), then the flag goes on. **Windows export and Steam guide: live for every paid account (2026-12-22**, HQ jobs `typeplay-desktop-steam-20261215` and its round 2; `apps/server/README.md` "Windows export and the Steam guide"): `/games/<id>/steam`, a real Godot Windows `.exe` per game (paid plans, no credits) and six steps in Valve's order (the app, the Steamworks account, store pictures and all seven capsules, texts and AI answers with the store page's review and Coming Soon, the SteamPipe upload, build review and the earliest release day), every Valve, itch.io and Microsoft rule with its page and read date. **Ship (HQ job `typeplay-desktop-steam-ship-20261216`)**: the API went live with `WINDOWS_EXPORT: "admins"` (12-16); the job's steps run by hand in the live runner made a working `.exe` (ran on this PC, closed with exit code 0); 12-22: two owner exports through typeplay.app ran on this PC and closed with exit code 0, then `WINDOWS_EXPORT: "1"`, `api` and `site` went live. **Icons fixed and live (12-22**, HQ job `typeplay-windows-export-icons-20261222`): the game's icon is on the `.exe` file and in the window's title bar, showcase games included (checked on live exports of Robot Runner and Spike Cat). **Next:** a Linux build, GodotSteam features (achievements, overlay), keyboard hints instead of touch hints in the Steam screenshots. `parked.md` #15 |
| 11 | after launch | Creator stories (games with players or income), weekly game jams; "TypePlay vs X" SEO pages + `llms.txt`; AI-disclosure text written for the user at Steam/itch export | Rosebud, Astrocade, Summer Engine; Steam requires AI disclosure | **"TypePlay vs X" pages and `/llms.txt` live (2026-12-15**, HQ job `typeplay-seo-compare-20261215`): `/alternatives` hub + `/alternatives/<rival>` for Rosebud AI, Astrocade, Rork, Lovable and Bolt ("X alternative" is the bigger search); every rival fact with its public source and check date in `apps/web/src/content/compare.ts`, where each rival wins said first, a sourced FAQ (FAQPage JSON-LD) and "Moving from"; `/llms.txt` from `site.ts`; checked by `compare-check.mjs` (in `npm run check`) and `shot-compare-pages.mjs`; in the sitemap (resubmitted in Search Console 12-15), footer "Compare". **AI-disclosure text live with the Steam guide (2026-12-22**, see row 10): its texts step drafts Steam's content-survey AI answer (Pre-Generated, Live-Generated from a scan of the game's scripts and scenes) and itch.io's Generative AI disclosure from what TypePlay records (the models, attached pictures, the CC0 3D libraries, other files), by code, for the owner to edit and send. Creator stories, game jams: not started |

## Waits (start them early)

- **Name + domain:** TypePlay (decided 2026-10-13): typeplay.app (site) + typeplay.dev (games), bought at Cloudflare. Details in `docs/names.md`.
- **Individual Entrepreneur registration + Small Business Status:** next (Paddle approved 10-24), before
  any live sale (billing goes on then, even while beta 1 runs; Luka, 2026-10-23 and 10-25); about a day. Paddle's signup asks no
  IE papers, so the application went in first ("Payments: how to apply" below).
- **Paddle review:** approved 2026-10-24, the day the application went in.
- **Anthropic's answer** on the question above: email this week.
- **Beta testers** take days to try things and reply: line up 5-10 people by ~10-20.
- **Google Play:** new personal accounts need a 14-day closed test before production. Luka's
  account is past this; users publish on their own accounts anyway.

## Stack (decided 2026-10-12)

- **Frontend: Next.js 16 (React).** Claude writes all the code, so this is picked on speed
  and quality, not familiarity: most training data (fewer fix loops); ready-made AI chat UI
  (assistant-ui, AI Elements on shadcn/ui: messages, streaming markdown, tool steps, prompt
  box), saving ~2-3 days; best SEO tooling (metadata per page, sitemaps, static landing and
  pricing, per-game share pages with link previews). Next.js only renders pages and calls
  Nest; self-hosted with `next start`.
- **Backend: NestJS.** Agent sessions last minutes, exports run in containers, results
  stream to the browser, Paddle sends webhooks: that needs a long-running server. Luka knows
  Nest (dumb-money, PetCare, task-manager-backend).
- **Database: Postgres via Prisma**, hosted on Supabase (login and backups included; free
  until launch, then $25/month). Credits and payments need transactions, so relational, not
  MongoDB. Game files aren't in the database: each project is a folder with its own git history.
- **Server: CPU, not GPU.** The game runs on the player's device and the AI runs at
  Anthropic. The server only exports (CPU, seconds) and takes test screenshots (software
  rendering is fine for small games). Picked at package 5; until then everything runs here.
- **Previews and share links:** static files on Cloudflare R2, on a separate domain.
- **Payments:** Paddle → if rejected, Dodo Payments → Whop. Details below.

## Payments: how to apply

Order (Luka, 2026-10-23): the Paddle application first, the Individual Entrepreneur right after
Paddle approves and before the first paid sale. Paddle's signup asks no IE papers
(`docs/payments.md`, "What signup asks of an individual"); only a live sale waits for IE + Small
Business Status. The seller is "Luka Lazarashvili" on the Paddle account and in our terms;
`site.ts` gets `seller.form` once the IE exists.

1. **Claude: landing page** with product description, public pricing page, terms (seller
   name, Paddle as merchant of record), privacy policy, refund policy (14-90 days, refunds
   through Paddle), contact email, HTTPS, no login wall.
2. **Luka: sign up at paddle.com (Paddle Billing)** as an individual: seller details, submit the
   domain for review, identity check (business documents are skipped for individuals). Field by
   field: `docs/launch/paddle-signup.md`. **Approved 2026-10-24** (checkout on for typeplay.app).
3. **Luka: also open a Paddle sandbox account** (free, instant, no review). Claude builds the
   checkout, plans, credit packs and webhooks against it while the review runs; going live
   is a key swap.
4. **Luka, next (Paddle approved 10-24): register as an Individual Entrepreneur with Small Business
   Status** (online, about a day; 1% of turnover up to 500,000 GEL/year instead of the 20% default).
   Payouts: Luka puts his personal USD account into Paddle's payout settings himself; he says the IE
   uses the same account (check with the bank that it is marked for the IE before the first payout:
   TBC's personal-account terms forbid business use without the matching status, `docs/payments.md`).
   Ask a Georgian accountant to confirm this income qualifies. No LLC needed. All before any live
   sale: Small Business Status counts only from the day it is applied for.
5. If Paddle rejects or stalls past ~2 weeks: Dodo Payments (merchant of record built for
   countries Stripe doesn't serve; confirm Georgian ID is accepted at signup), then Whop.

## Money to first users and to launch

| Item | When | Cost |
|---|---|---|
| Claude Code Max 20x | already paid | — |
| Agent and test builds before beta | on Max | $0 |
| Domains | day 2 | $16.40 (typeplay.app + typeplay.dev, $8.20 each; ~$26/yr after) |
| API credits, beta 1 + 2 | from 10-22 | ~$150-300 (buy $50-100 at a time; $40+ → tier 2) |
| Site server (Hetzner CX23) | from 10-15 | ~€7/month |
| Backend server (package 5; may share the CX23) | from 10-22 | ~€0-50/month |
| Supabase | at launch | $25/month (free before) |
| Cloudflare R2, email | | $0 at this size |
| Paddle | per sale | no upfront fee; 5% + $0.50 per sale |
| Apple + Google developer accounts | Luka has both | $0 |
| **To first users** | | **~$100-300** |
| **To launch** | | **~$250-550** |

After launch, per month: ~$50-100 fixed; each free user at most $1.42 of Haiku (20 credits;
keep the free tier tight); each paid user at most ~$6 of API on the $20 plan (`docs/pricing.md`).

## Day 1 (start here)

1. Install Godot 4.7.2 (standard build + export templates); check a command-line web export.
2. `proof/`: the agent (Agent SDK on Max) + a minimal template + one prompt → a game playable
   in the browser; a second prompt edits it.
3. Record per model: tokens, $, minutes per build and per edit, and whether the game works
   (Luka plays it). These numbers set the credit prices.
