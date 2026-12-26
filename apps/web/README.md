# TypePlay site (`apps/web/`, live on typeplay.app)

Next.js 16 (App Router, Turbopack), Tailwind 4, Motion, Phosphor icons. One project holds the
public pages (home, pricing, terms, privacy, refunds) and, from package 4 on, the app.

```bash
npm install
cp .env.example .env.local   # NEXT_PUBLIC_GAMES_ORIGIN, see below
npm run dev                  # http://localhost:3000
npm run check                # tsc + eslint (with typeplay/ui-only, the shared-pieces rule) + that rule's tests
npm run shots                # screenshots of every page into ../.impeccable/review (Playwright on the installed Edge)
```

The playable games come from the separate **games origin** (`../games`, live on typeplay.dev).
Run it alongside the site in dev: `cd ../games && npm run build-demo && npm run serve` (port 3001).
`npm run posters` captures the edit demo's poster images (`content/demo.ts`) into `public/games/`, on a games origin of
its own (a port picked free); `scripts/shot-demo.mjs` checks every demo version plays and pictures the section at 1280,
390 and 320 px.

## Where things live

- `src/content/`: everything that is a fact, not a layout: `site.ts` (name, domains, email,
  seller, plans, platforms, games origin), `games.ts` (the test games on the home page),
  `demo.ts` (the "say what to change" steps), `legal.ts` (terms, privacy, refunds).
- `src/components/ui/`: every UI piece, once (Luka, 10-24): `Button`, `ButtonLink`, `InkPill`, `TextButton`,
  `IconButton`, `Chip`, `Pressable`, `TextField` / `TextArea` / `Select`, `Checkbox`, `Toggle`, `Segmented`,
  `ChoiceRows`, `Popover`, `Menu`, `Dialog`, `Tabs` / `PillNav`, `Card`, `Panel`, `Ask`, `Strip`, `Callout`,
  `ErrorLine`, `PageWidget`, `AppIcon`, `GameCard`, `Avatar` and the rest. Pages and the parts below compose them;
  `eslint/ui-only.mjs` fails a raw `<button>`, `<input>`, `<dialog>`, a popover or a piece's class anywhere else
  (DESIGN.md "Components"). A missing piece, or a new look of one, is made there first.
- `src/components/`: the home-screen world's parts (`StatusBar`, `Dock`, `GameIcon`, `Notice`,
  `PromptForm`, `BuildingIcon`, `Launcher`, `GameFrame`, `Demo`, `LegalSheet`, `Wallpaper`,
  `Ground`, `Footer`). Client components only where there is state or motion.
- `src/app/globals.css`: all tokens and the public pieces' styles (the app's in `components/app/app.css`), each
  under the name of its component; no inline styles in TSX.
- `public/games/`: screenshots of the test games (JPEG comments carry their origin).
- `scripts/`: dev tooling only (screenshots, posters); not shipped. `shot-compare.mjs` shoots every page and popup at
  phone and desktop width on a base commit and on the working tree, with the same fixtures, and lists the pairs that
  differ (`node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-compare.mjs --base <ref>`, from the repo root;
  shots and the list in `.impeccable/review/compare/`). `shot-launch.mjs` walks the home page and /pricing at every phone
  shape in both billing-off states (the closed beta; open sign-up before billing), 44 px buttons on the touch shapes,
  worst-case data (4-digit credits, long words) at 320 and 360, 200% text at 320 and 390, what the first screen shows
  (the home hero sideways, /create?plan= signed out), the credits table against the API's estimate and a fresh
  visitor's paths from the prompt box and from a paid plan's button, with Google's button on as live (its script
  answered by the stand-in in `scripts/gis-stub.mjs`, never Google's; shot-signin uses the same). The walk-throughs that start a
  stack of their own (`shot-beta`, `shot-compare`, `shot-header`, `shot-launch`, `shot-platform`, `shot-queue`) take ports
  picked free and a database of the run's own, so
  any number run at once beside the local site and the tests; two in one checkout take turns, as their `next dev` share
  `tsconfig.json` (`scripts/dev-env.mjs`, `docs/environments.md` "The automated tests"). `shot-header.mjs` checks the
  status bar on phones (280-430px, signed in with 20, 1,299.1 and 12,345.6 credits, and signed out, on the pages it is on;
  a few minutes). "Nothing wider than the screen" is measured against the viewport the context was given, never
  `window.innerWidth`: a phone context (`isMobile`) lets the page grow to fit what overflows, and innerWidth with it.

Design authorities: `../../PRODUCT.md` (product record) and `../../DESIGN.md` (the design system).

## The app (package 4): sign-in, /create, /games, the game page

Built 2026-10-17 against the API contract in `packages/shared` (types only).

**The gate.** The app exists only when `NEXT_PUBLIC_APP=1`. `.env.development` (committed, no
secrets) sets it for `npm run dev`; `next build` never reads that file, so the live build is the
public site alone until the API has a server (package 5). It works through file names
(`next.config.ts`, `pageExtensions`): app routes end in `.app.tsx` / `.app.ts` (`create/page.app.tsx`,
`games/…`, `auth/callback/route.app.ts`, `src/proxy.app.ts`), the placeholder /create is
`create/page.site.tsx`, and the status bar's account place is aliased to `components/SignInPill.tsx`
or `components/app/AccountSlot.tsx` (which also carries all app styles, `components/app/app.css`).
`npm run build` = today's public site; `NEXT_PUBLIC_APP=1 npm run build` adds the app.

**A local site for Luka** (no deploy to look at changes): `node scripts/local-site.mjs start | update | stop | status`
runs a built copy of this checkout on http://localhost:3000 (Google sign-in, real builds, its own Postgres on :54329,
the showcase games in the gallery) in the background until `stop`; `update` after a batch. Details in the script's head.

**Run it locally** (one at a time, not the root `npm run dev`):

```bash
node scripts/local-db.mjs start                            # this PC's Postgres (typeplay_dev; docs/environments.md)
DEV_AUTH=1 AGENT_FAKE=1 node apps/server/dist/main.js     # API on :3002, fake builds (apps/server/README.md)
node apps/games/scripts/serve.mjs                          # games origin on :3001
NEXT_PUBLIC_DEV_AUTH=1 npm run dev -w web                  # site on http://localhost:3000
```

- **Google sign-in** (Supabase, PKCE): open the site as **http://localhost:3000** (that is the
  address Supabase allows back; 127.0.0.1 is not). `/auth/callback` swaps the code for the session
  cookie; `src/proxy.app.ts` refreshes it on /create and /games. The Supabase URL and publishable
  key are public by design and live in `src/content/app.ts` (`node scripts/supabase-config.mjs`
  copies them from the root `.env`, printing only lengths). Never the secret key.
- **Google's own button** (`NEXT_PUBLIC_GOOGLE_BUTTON`, 2026-11-04; `"1"` in `deploy/server/compose.yaml` since
  2026-11-20, `docs/launch/google-sign-in-name.md`; DESIGN.md "Google's button"): `"1"` replaces the redirect through Supabase with Google's button on
  this site (Google Identity Services, `lib/google-button.ts`, `components/ui/GoogleButton.tsx`); Google's token goes
  to Supabase's `signInWithIdToken` with a one-time nonce, so Google's screens and emails name typeplay.app, never the
  Supabase project. Where a blocker stops Google's script, the redirect as before; `"only"` shows a line instead. The
  Google client ID is public and sits in `src/content/app.ts` beside Supabase's values (the same script writes it).
  Google draws it only on its client's JavaScript origins, and the live client doesn't list this PC's localhost for
  it (a dev-only client comes with the test environment), so locally it falls back to the redirect.
  Google's script loads with `hl=en` (its frame would pick the language from where the visitor is). The status bar's
  **Sign in** (`components/SignInPill.tsx`) opens `/create?signin=1&next=<the page>`: the sign-in at the top, on a
  phone's first screen, and back to that page after it (`next` checked by `lib/safe-next.ts`).
  Walk-through of every value: `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-signin.mjs`.
- **Dev sign-in** (tests only): `NEXT_PUBLIC_DEV_AUTH=1` shows "Dev sign-in" on /create, which
  signs in as `dev:<email>` (the API must run with `DEV_AUTH=1`). A production build with it set
  refuses to start (`next.config.ts`), and the code ignores it outside `next dev`.
- `NEXT_PUBLIC_API_ORIGIN` (default `http://127.0.0.1:3002`).
- **Tests with screenshots** (through the CPU limiter, one browser):
  `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-app.mjs` (on a stack of its own since 2026-11-20: a
  database of its own, ports picked free, the fake agent and the Android and Paddle fakes; build the API first) signs in (dev), builds,
  plays, changes, fails a change ("FAIL"), restores, checks credits and the Free plan's locks, then
  the phone layout, then the 10-18 additions below (60 checks, shots in `.impeccable/review/app/`). `scripts/shot-worst.mjs` renders
  worst-case data (long names, 0 and 1,287 credits, 60 messages, 21 versions, a failed first build)
  by answering the API's calls in the browser; it needs only the site.

Where it lives: `src/lib/` (`session.ts` sign-in state, `api.ts` the API and the live events read
with `fetch()`, `supabase.ts`, `format.ts`), `src/components/app/` (account menu, model picker,
chat, composer, game stage, versions), `src/app/create/CreateApp.tsx`, `src/app/games/`.

### Account, game management, share pages (added 2026-10-18)

- **/account**: the Google profile, plan and credits, the **credit history** (every credit in and out:
  when, what, which game, the prompt; 25 at a time, Show more), **Download my data** (a .json file),
  **Delete my account** (asks first: type DELETE; then signs out and says goodbye). "Plan and billing"
  goes to **/billing** ("Plan and billing" below, since 10-20).
- **Games**: **Manage** on /games turns the icons into rows with Rename and Delete
  (asks first). On the game page the bar has **Share** and **More** (Rename,
  Play in a new tab on phones, Delete game); both are the shared `Popover` (`components/ui/Popover.tsx`).
  Game icons and the frame before Play show the build's start screen (`poster.png`) when it has one.
- **Effort** (Low / Medium / High) under the model switch in the chat and on /create, with one honest
  line each (`content/app.ts` `efforts`); the estimate follows it. Default Medium; the Free plan gets
  all three (pricing limits its model, not its effort).
- **Genre and Tags** on /create (2026-10-27; `content/app.ts` `genres`, `gameTags`): the eight genre pictures (two rows
  of four, drawn in `public/genres/*.svg`; Puzzle keeps its photo until Luka picks it or `public/genres/puzzle.svg`: one
  line in `genres`; contact sheet: `node packages/agent/tools/cpu.mjs node apps/web/scripts/genre-icons.mjs`) are one
  pick at most (`ui/IconChoice.tsx`: radios, a tap or Space on the picked one picks none; none picked: the AI decides
  from the idea), the fourteen tags toggle chips (`ui/Chip.tsx` `pressed`), several at once, one at most of 2D, 2.5D and 3D, of
  First-person and Third-person, of Cozy and Hard; First-person and Third-person bring 3D (2D and 2.5D go) and go when 3D does. Sent with the build as `genre` and `tags`; the game agent follows them (`packages/agent/tags/`). Kept with the
  idea while the visitor signs in (`typeplay.picks`), cleared once the build starts or a new idea comes from the home
  page. /create starts clean each time it is shown (`components/app/StartsClean.tsx`: Next keeps visited pages hidden in an `<Activity>` with
  their state, `next.config.ts` `cacheComponents`); while its cost question is open, Build my game is `aria-disabled` (grey, keeps the focus,
  ignores presses), as is the chat's Send. Walk-through: `scripts/shot-create-return.mjs`; a stranger's way from home to the first game, both orders at 1440 and 390 (signed out the sign-in sits under the idea; back from it with `?ready=1` the page goes to Build): `scripts/shot-first-message.mjs`. Walk-through: `scripts/shot-kinds.mjs` (its own stack and database, `useOwnStack`: desktop, 200% zoom, phones at
  390, 320 and 280 px, the sending state, picks kept by an older page).
- **Share page `/play/<id>`** (public, no sign-in; `app/play/[id]/`): the game in its frame, its name,
  "Made with TypePlay" and **Make your own** (/create). Per-page title, description and canonical
  address; the link preview is `/play/<id>/preview.png` (`card.tsx`: the start screen in an ink frame
  on the dusk desert, the site's fonts from `assets/fonts/`, SIL OFL). A route handler, not the
  `opengraph-image` file: under the app gate's `.app.tsx` names Next 16.4 links that file and then
  answers 404. **In search only while the game is in the gallery** (2026-11-20, HQ's decision for parked
  row 13): the API's `PublicGame.listed` (its maker put it there, it is shared and built, no admin took it
  out) makes the page `index, follow`, with a search title and description that put the name first
  (`content/seo.ts` `gameTitle`, `gameDescription`: "Sky Stack: play a free arcade game online | TypePlay", for a
  long name "Scrap Siege: free tower defence game"; "Sky Stack: chase a high score in quick rounds. A free arcade game
  in your browser, no download or sign-up. 1,240 plays. Made with TypePlay.", what you do in the genre in a player's
  words (`genreHook`, one per genre and one for none) and the plays from 10; under 60 and 155 letters, shorter forms for
  long names), the same words in its link preview, and schema.org data
  (`gameStructuredData`, one `@graph`): a `VideoGame` only (a `WebApplication` co-type would need a rating or reviews
  for Google's software app type, so Search Console would list every page as invalid) (name, address, picture, genre, web browser, free with an offer
  at 0 USD, published when it went into the gallery, modified when it last changed, its plays as a `PlayAction`
  count, TypePlay as publisher; nothing about the maker, no ratings) and a `BreadcrumbList` (TypePlay, the gallery,
  the game). Shared by link only, taken out:
  `noindex, follow` with the same link preview (a link is for friends). The genre is in the figures under the name
  ("Arcade · Made with TypePlay · 12 plays", each part whole), a gallery game's dates under it ("In the gallery since
  12 Nov 2026 · updated 18 Nov 2026", from `listedAt` and `builtAt`; one date when the build is from that day or before;
  none on a link-only page), and under the invitation **More games** (`MoreGames.tsx`, on link-only pages too): up to
  12 other gallery games as the gallery's cards, its genre's most played first, then the gallery's, never itself,
  rendered on the server, in whole rows at each width (`OtherGames.tsx`); "More <genre> games" only when every card is
  that genre, else "More games to play"; no answer from the API, no row. **The game's own line** (its description,
  2026-11-20; the API's `PublicGame.pitch`, the owner's line else the AI's, `apps/server/README.md` "The game's public
  line"): one sentence of at most 150 letters under the name, before the figures (`.play__pitch`, white 16px, wrapping in
  the column the frame makes: its own width counts for nothing, so a long line never widens a portrait game's column;
  the frame leaves it room, `--play-chrome`, so Play stays on the first screen at 390 × 844). It is the page's
  description, link preview (og and twitter) and `VideoGame.description`: the line, then " Play free in your browser, no
  download." or " Free in your browser." when that fits whole in 155 letters, else the line alone (never cut inside a
  word, never "…"; an owner's line without a full stop gets one before the tail). A game without one (built before
  2026-11-20 and not changed since, until the backfill gives gallery games theirs) keeps the genre's words above. A
  link-only page shows it too and stays `noindex`. **While the API doesn't answer**, the share
  page and `/explore` answer **503 with `Retry-After: 120`** (`src/proxy.app.ts` asks the API first, then sends the
  page as it renders, with its own "We can't load … right now", under that status; a search engine keeps a page
  through a 5xx and comes back, where a 200 with an error or noindex would drop it). The proxy asks for documents only
  (a browser's or a crawler's page request): the app router's prefetches (`Next-Router-Prefetch`; the status bar's
  Games link prefetches `/explore` on every page) and in-app moves (`RSC`, `_rsc`) go straight on, so a page view
  elsewhere asks the API nothing (measured on a production build: 2 requests per home page load before, 0 after).
  Private by
  default; unsharing makes the page (and its preview) 404 at once, since nothing is cached. The real
  404 status comes from `src/proxy.app.ts`: it asks the API first and sends an unshared game to the
  prerendered `/play/not-shared` (the page itself streams after its shell, as Cache Components pages do,
  too late to change the status; checked on a production build). App builds only, like the rest: the
  live site has no API yet.
- **Tests:** `scripts/shot-app.mjs` now also checks effort, share (signed out, the preview, unshare →
  404), rename, the .zip, Manage and delete, the account page, the data file, the delete-account ask
  and a real account deletion (60 checks). `scripts/shot-worst.mjs` adds the new screens with worst-case
  data; pass real shared game ids as a 5th argument to include share pages.
- **`scripts/shot-app.mjs`** builds through the real ask-first flow (High effort on /create → the API's
  409 → "Build it") and, whatever happens, closes both its test accounts at the end (`DELETE /me`), so
  a run that stops halfway leaves no game folder, builds or rows behind. Share pages the API can't
  answer for (down, a deploy) say "We can't load this game right now" instead of Next's error page
  (`lib/public.ts` `UNAVAILABLE`; the preview answers 503). A game the loader can't load shows
  "This game couldn't load" with Try again in the frame (`GameFrame`, play.html's `error` message).
- **Live updates that end for good** (signed out, the game deleted from another device, a stream the
  API keeps refusing): `watchProject` reports `stopped`, and the game page says so in place of the
  "Reconnecting…" line: a 401 signs out, a 404 says the game was deleted with a link to /games, anything
  else offers Retry. On the first drop after being live it fetches the project once, so a build that
  finished meanwhile shows even if reconnecting keeps failing. `Me.notice` (one sentence: no free
  credits because this email closed an account lately) shows on /create and /account.
- **A second dev server** for tests beside the one on :3000 (each `next dev` locks its folder):
  `NEXT_DIST_DIR=.next/test npx next dev -p 3010` with `NEXT_PUBLIC_DEV_AUTH=1`,
  `NEXT_PUBLIC_API_ORIGIN` / `NEXT_PUBLIC_GAMES_ORIGIN` pointing at test servers (the API then needs
  `CORS_ORIGINS=http://localhost:3010`). It adds `.next/test/…` lines to `tsconfig.json`: don't commit those.

### Plan and billing (payments part 3, 2026-10-20)

The spec is `docs/payments-design.md` §7-9; the facts and words in `src/content/billing.ts` (the tick box
and its wording version, the plan facts from `site.ts`, where a purchase starts). Everything is app
builds only and talks to the API's `/billing` routes (`apps/server/README.md` "Billing endpoints").

- **`/billing`** (`app/billing/BillingClient.tsx`). With billing on (the API's `Me.billing.mode` is sandbox
  or live **and** the build carries a Paddle client token) the page is: the **strips** that need a decision,
  one sentence and one button each (past due with Update card; a scheduled cancel with Keep my plan; a
  downgrade waiting with Keep High; a refund with Paddle for approval; a plan that lapsed with Get a plan;
  a disputed payment); the **plan card** (Free: "20 credits a month, up to 5 a day, on Fast." and "14 left,
  3 more today. 20 more on 1 Nov."; paid: the price, "Next payment 17 Nov: $50 plus tax, Visa ending 4242."
  and the credits to spend by part, "160 credits to spend: 20 free (until 1 Nov), 100 from Medium (carry
  over to 17 Dec, up to 100) and 40 from a pack (until 18 Oct 2027)"), with Buy a credit pack / Change plan /
  Cancel plan (asks first; the last step is the ink button); the **plan picker** (Free, cancelled or lapsed:
  Get Medium → the checkout; subscribed: Upgrade → Paddle's own preview, "You pay $16.50 now (tax
  included), charged to Visa ending 4242, and get about 87.5 credits now; then $50 a month from 17 Nov" →
  Upgrade to High; Switch at renewal → "Nothing now. From 17 Nov you pay $20 a month…" → the downgrade
  strip); and the **payment card** (Update card and Invoices and receipts open a fresh portal link in a
  new tab, one `POST /billing/portal` per click; "Withdraw from contract here"; the consent record "On 17 Oct
  you asked us to start right away (wording v1)"; the help email and phone; the payments with their tax,
  invoice number and what became of them: paid and refundable until, refunded, disputed, refund pending).
  Billing off, or no token in the build: the beta text ("opens here soon"). `?change=1` opens the picker at
  once (the game page's panels link there).
- **`/billing/checkout?item=plan:<id>|pack&back=<path>`** (`app/billing/checkout/CheckoutClient.tsx`): the
  sum ("$50 a month, plus tax where it applies. Renews every month until you cancel. 275 credits a month;
  unused ones carry over once, up to 275." / "Add 40 credits. $10 plus tax. Good for 12 months; used after
  your plan credits."), the required tick box (wording v1; the version goes with `POST /billing/checkout`
  and the API stores it with the time), "By continuing you accept the Terms of service and the Refund
  policy.", then **Continue to payment** → `Paddle.Checkout.open({ transactionId, settings: { displayMode:
  "overlay", theme: "light", locale: "en", allowLogout: false } })`. `components/app/Paddle.tsx` loads
  `https://cdn.paddle.com/paddle/v2/paddle.js` once, on these pages only, `Paddle.Environment.set("sandbox")`
  under `NEXT_PUBLIC_PADDLE_ENV=sandbox`, `Paddle.Initialize` once with the token. On `checkout.completed`
  the page says "Paid. Adding your credits…", asks `GET /billing/checkout/:id` every 2 s and `POST …/verify`
  at 20 s (and every 20 s after: the API pulls the transaction from Paddle itself when no webhook landed),
  and after 90 s adds "Paddle confirmed your payment and is emailing the receipt; your credits should
  appear within a few minutes, else write to hello@typeplay.app". `checkout.closed` before paying: "Nothing
  was charged." Done: "You're on Medium. 100 credits added." with Back to your game (`back=/games/<id>`) or
  Make a game. A pack on Free ("Credit packs are for paid plans. Get Medium first") and a plan while
  subscribed ("Change it on the billing page") are turned away before Paddle opens.
- **Game page**: the API's 402 `no_credits`, 402 `daily_limit`, 402 `free_paused` and 403 `billing_hold`
  become an ask-style panel in the composer (`Composer.tsx`): "You've used this month's free credits. 20
  more arrive on 1 Nov. Or get Medium…" [Get Medium, $20 a month]; on a paid plan "You're out of credits
  until 17 Nov. Add 40 for $10 now, or move up to High (275 a month)." [Add 40 credits, $10] [Upgrade];
  "Today's 5 free credits are used. More at 00:00 UTC…"; the kill switch's sentence; the hold's sentence;
  every button deep-links to the checkout and back to the game. A past-due plan shows its strip above the
  composer with Update card. **/account**: "Renews on 17 Nov." / "Ends on 17 Nov." / "Moves to Medium on…",
  and closing an account with a plan says "Your High plan is still active: it is cancelled when the account
  closes." **`/create?plan=<id>`** (the pricing CTAs; `site.ts` says `ultra-plus`, the API `ultraplus`) sends
  a signed-in user straight to the checkout; signed out, the sign-in comes back to it. `src/proxy.app.ts`
  refreshes the session on `/billing/*` too.
- **Env** (`.env.development` has them commented out with where they come from; put the real ones in
  `.env.local`): `NEXT_PUBLIC_PADDLE_ENV` (sandbox | live) and `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` (`test_…` /
  `live_…`, public by design: it goes to every browser). Both are read at build; `next.config.ts` refuses a
  token whose prefix doesn't match the env, and a live token outside a production build. Without a token
  the billing pages say "opens here soon" and nothing else changes. Live: build args in
  `deploy/server/compose.yaml` (`deploy/server/Dockerfile` passes them to `next build`).
- **Copy rules** (docs/pricing.md): credits "to spend", "added", "ended", "refunded"; never balance, wallet,
  coins or gifts. Prices in US dollars; "plus tax" where Paddle adds it; an upgrade's charge is shown tax
  included because that is the number Paddle's preview gives and the card is charged.
- **Tests.** `scripts/shot-app.mjs` first checks `/billing` and the checkout with billing off against the
  API it was given, then starts a sandbox API of its own (on a port picked free) pointed at the Paddle stub
  (`apps/server/test/paddle-stub.mjs`), sends the browser's API calls there and replaces `window.Paddle`
  with a stand-in that completes the transaction at the stub (the real paddle.js can't pay against a
  stub): the Free card and picker, pricing → `/create?plan=medium` → the checkout, the tick box, the
  overlay's settings, the paid state, the done state through the 20 s verify (no webhook from the stub),
  a closed overlay ("Nothing was charged"), the pack confirmed by a signed webhook within seconds, the paid
  card with the credits by part and the payments, the upgrade preview and its confirm (then Paddle's
  `subscription_update` transaction by webhook → High), Switch at renewal → the strip → Keep High, Cancel
  plan → ask → the strip → Keep my plan, the portal in a new tab, the account page's renews line and
  close warning, the composer panels with a paid user and a Free user at 0 credits (planted with the admin
  CLI; the daily limit, kill switch and hold played back), the past-due strip, the phone layouts and 320 px.
  **The site under test must be started with `NEXT_PUBLIC_PADDLE_ENV=sandbox
  NEXT_PUBLIC_PADDLE_CLIENT_TOKEN=test_shots`** (any `test_` token; nothing real is called); the check that
  says so fails otherwise and the rest of that part is skipped. `scripts/shot-worst.mjs` renders the billing
  page with every strip at once, 1,287.4 credits in five parts, 30 payments of every kind and status, a long
  card name, a Free user with 0 credits whose plan lapsed, the upgrade preview with a $12,345.67 charge, and
  the checkout page's turn-aways, at desktop, phone and 320 px.

**The Paddle sandbox on this PC** (what the stub can't prove; docs/payments-design.md §12 "Manual", §14):

1. Keys, development's: the root `.env.local` holds `PADDLE_ENV=sandbox`, `PADDLE_API_KEY=pdl_sdbx_apikey_…`,
   the five `PADDLE_PRICE_*` (`npm run paddle:catalog -w @typeplay/server -- --env sandbox`) and
   `PADDLE_WEBHOOK_SECRET` (step 2); `apps/web/.env.local` holds `NEXT_PUBLIC_PADDLE_ENV=sandbox` and
   `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN=test_…`. Paddle > Checkout settings needs the default payment link
   (`https://typeplay.app/billing`) before any overlay opens.
2. Webhooks to this PC: `node apps/server/scripts/webhook-tunnel.mjs 3062` (a quick tunnel that forwards only
   `POST /webhooks/paddle`), then `npm run paddle:destination -w @typeplay/server -- --env sandbox --url
   <its address>` (makes the destination and writes its secret, or moves it to the new address); `--off`
   at the end, when the tunnel's address dies.
3. `npm run build -w @typeplay/server`, then `scripts/paddle-sandbox.mjs` through the CPU limiter: `stack`
   (the API on :3062 and the site on :3060, on this PC's `typeplay_sandbox` database), `buy` (a real overlay
   checkout with a test card), `call`, `state`, `page`, `portal` (its header). In Git Bash, set
   `MSYS_NO_PATHCONV=1` for commands with a `/path` argument.

Proven 2026-10-25: a plan with `4242 4242 4242 4242` (the overlay asks email and country, then the card;
the credits by webhook within seconds), 3-D Secure `4000 0038 0000 0446` (the bank's page inside the
overlay, then done), declined `4000 0000 0000 0002` (Paddle's own message, nothing charged), the upgrade
(the preview's charge is what Paddle bills; 174.9 credits for Medium → High on day 1), switch at renewal
(nothing now, exactly the new price next) and its undo, cancel and keep back to back, two packs, the portal
links (overview, cancel, update card), Paddle's simulations (signed with the destination's secret; their
example ids are parked, nothing granted), refunds (`admin refund <email> last` → the strip "A refund of $…
is with Paddle for approval", the credits on hold → approved within 5 minutes: the pack's 40 credits gone; a
plan month refunded in full ends the plan; the payments list says refunded; Paddle keeps its fee, `retained_fee`
$1.09 on the pack and $1.68 on Medium, 5% + $0.50 of the total with tax).

Still open: the receipt and "Subscription Price Changed" emails (sandbox mail reaches only the account's
own domain: a purchase as `hello@typeplay.app` sends them to Luka), `4000 0027 6000 3184` (pays, then declines
the renewal a month later: past due, and whether `current_billing_period` advances), a California-address
checkout (Paddle's auto-renew box), and the overlay on a real phone (Safari). Found by the run and built the
same day: a refund of a plan's payment also cancels its subscription at Paddle (Luka: a refund means they don't
want it any more; before, the plan ended here but Paddle renewed it next month).

### Export to Android (package 7, 2026-10-18)

The screens of `docs/android-export-design.md` §11-12 against the contract's "Android export" block; the API side
is `apps/server/README.md` "Android export". App builds only; every sentence is in `src/content/android.ts`
(APK and AAB are explained once there; the failure sentences and the checks come from the API as they are).

- **The Android pill** in the game's bar, next to Share, when the game has a build and the API says
  `Me.features.android` (a server without the toolchain shows no pill). It links to **`/games/<id>/android`**
  (`app/games/[id]/android/`, parts in `components/app/android/`). While a build runs the pill is hot, the stage
  says "Building the Android version…" and the composer is off with "An Android build is running" (the API
  answers 409 to chat, restore, download and delete meanwhile; `ProjectSummary.status` is `exporting`, kept in
  step from the `{ type: "android" }` events).
- **Free plan**: "Android builds come with a plan" with See the plans → `/billing?change=1`. No build yet: "Build
  your game first".
- **Setup** (`Setup.tsx` + `IdentityForm.tsx`): the app name (prefilled from the game's, 30 max), the package name
  (the suggested `app.typeplay.<slug>_<id>` read-only; "Use my own" opens the field, checked with the API's own
  rules before sending: `packageNameProblem` in `content/android.ts`), the icon (the game's start screen, or an
  uploaded PNG checked in the browser: PNG magic, square, 512 or more, under 1 MB; sent as base64 with `PATCH`
  after setup). One hot button, "Set up Android", makes the key.
- **The hub** (`Hub.tsx`): **Build** (the version, "APK for your phone" hot and "AAB for Google Play" quiet with
  their usual times, the live state from the events: Waiting for its turn with the queue position → Building →
  Signing, a clock, Stop, "You can leave this page"; off while the game itself is building or today's builds are
  used); **Your builds** (`BuildList.tsx`: a row per build, newest first, Download, Phone link on APKs, Checks on
  finished rows (`Checks.tsx`: the API's list, a tick or the hot dot and one sentence), the failure sentence with
  Details (the last 4 KB of the log), Build again on failed, stopped and expired rows, or Open the chat after a
  game-code failure (building again would fail the same way), "Download it within N days"); **This app** (name,
  package, the icon, Change → the same form; after the first AAB the package is fixed and a change asks first, then
  sends `confirmPackageChange`. The icon tile shows the uploaded PNG on every visit: this visit's upload from memory,
  later visits from `GET …/android/icon` (`useAppIcon.ts`: fetched with the sign-in header, shown from an object URL,
  revoked on leave; the request is made only when the game has an uploaded icon, and with `cache: "no-store"` like every
  API call, so a replaced icon shows at once whatever the route's `max-age`). No upload: the game's start screen from the
  games origin; the neutral icon when there is neither, or when the PNG can't be fetched. The tile fades its picture in
  and holds the neutral icon back for 450 ms while the PNG is on its way (no flash of one picture before the other), and
  has a 1px hairline inside its edge so a light icon doesn't melt into the white card); **Your signing key** (`KeyCard.tsx`:
  one paragraph saying nothing has to be done with it, Download signing key → the .zip, the count; the Play
  recovery path and the fingerprint in pairs behind "If you lose it"); **Publish on Google Play**
  (`components/app/play/PlayEntry.tsx`, since 2026-11-22 in place of the static checklist: "N of 7 done", the next
  step, a step that needs a look, and Open the guide → the wizard below). After setup, one line says "Android is set
  up…" and the keyboard lands on Build.
- **The phone link**: `POST …/link` on the row (opened by the Download itself on an APK) → a QR code drawn in the
  page (`lib/qr.ts`, byte mode, level M, versions 1-10, no library; checked against jsQR) beside the link, a
  countdown of its 10 minutes, Copy link, New link when it expired, and the install steps (allow your browser once,
  Play Protect's "Install anyway", uninstall before the Play version). On a phone (under 640px) the steps come first
  and the code is hidden. The API's phone link is always the short `/android/dl/<token>` (~80 characters), also where
  builds live in R2: there the API answers the link with a redirect to a freshly presigned URL (`apps/server/README.md`
  "Android export"), so the code always fits. A link longer than a code can hold (the encoder stops at 213) would show as
  text alone.
- **Run it**: the API with the Android fake, `DEV_AUTH=1 AGENT_FAKE=1 ANDROID_EXPORT=1 ANDROID_FAKE=1
  ANDROID_KEY_MASTER=<64 hex> node apps/server/dist/main.js` (`node deploy/deploy.mjs android-key` makes a key
  into the root `.env`; any 64 hex chars do for tests). Without `ANDROID_EXPORT` the pill is simply absent.
- **Tests**: `scripts/shot-android.mjs` is the Android part of `shot-app.mjs` (called from it; the API under test
  must run with the fake, else that part says so and is skipped) and runs alone with the same arguments: a test
  user of its own builds a game, sees the pill and the Free panel, is put on Medium by the admin CLI, sets up
  (the names, a refused `com.example` name, a 512 and a refused 300 px icon), builds an APK (the live state, the
  row, the 8 green checks, the download named `<slug>-v1.apk`), opens the phone link (the QR's text is the link;
  fetched without sign-in it serves the file), downloads the key zip, builds an AAB (the package locks; a change
  asks and goes through), fails a build (the fake fails an app named FAIL: the sentence, Details), stops a running
  one, sees the game page in the exporting state (played back), then phones and 320 px; and the icon: the tile shows the
  uploaded PNG from memory right after setup with no request, after a reload the card asks the API for it with the sign-in
  header (200, `image/png`) and shows the very PNG that was uploaded, Change shows it in the form's tile, an icon that can't
  be fetched leaves the neutral icon and a working card, the card at 390 and 320 px with a real (drawn) icon, another icon
  uploaded (a light one: a later visit shows the new bytes, not the old, and the tile keeps a hairline edge), and "Use the
  game's picture" (the start screen again, and a later visit makes no icon request) (55 checks, screenshots `android-*`,
  `android-this-app-*` and `game-android-exporting-desktop` in `.impeccable/review/app/`; the helpers `squarePng` /
  `iconPixel` draw the icons in the script, no picture files). Between builds it ages the
  game's rows by two minutes in the dev database (the one-a-minute guard), as the API's own e2e does. The account
  is closed at the end whatever happened. `scripts/shot-worst.mjs` adds the page with a 60-letter app name, an
  80-character package name, 30 builds of every status (a failed one quoting a long error line and a 4 KB log,
  0 bytes, 213.7 MB, expiring today, failing checks with three permissions), today's builds used, a 199-character
  phone link, the edit form with a refused name, setup on a phone, the plan panel at 320 px, the page on a server
  without the toolchain, and the game page while exporting; `SHOT_FILTER=<regex>` renders only the matching screens.
- **For Luka's yes** (not built): the one legal line (`legal.ts`: "we keep an encrypted copy of your Android
  upload key…"), `site.ts` `platforms` Android → "now" at go-live, and the real build times in place of "usually
  under a minute / 2 to 4 minutes" once measured on the server.

### The Google Play wizard (2026-11-22)

`/games/<id>/android/play` (`app/games/[id]/android/play/`: `page.app.tsx` + `PlayClient.tsx`; the steps in
`components/app/play/`; every sentence in `content/play.ts`; the API's `GET/PATCH /projects/:id/play` and friends,
`apps/server/README.md` "The Google Play publish wizard") takes a first-time publisher from the game to a store listing.

- **Gates**, in order: signed out → sign in; another user's or a missing game → "Can't open this page."; Android off on
  the server → the Android page's off line; Free → the plan panel with what the wizard makes (`data-panel="plan"`); no
  build yet → back to the game. The Android page's Google Play card (`PlayEntry`) sits right under Build, and before
  setup under the setup card (`before`: the account step first). Before Android is set up the page still opens: step 1's answers are kept in the page and
  saved with the setup, and step 2 holds the Android page's own setup form (`Setup bare`).
- **Seven steps** (`PlayStepId`; `StepList` in `components/ui/`): the list beside the open step on a computer, above it
  on a phone; one step open at a time, in `?step=<id>` (a reload or a shared link opens the same step; no `?step` opens
  the first not done). Back and "Next: <title>"; Next moves the keyboard to the step's heading. A step's status
  (to do, done, needs a look) comes from the API; only step 1 has "Mark as done".
- **The steps**: account (kind, when it was made, the 12 testers / 14 days rule, the sign-up and trader notes); key (app
  name and package with Copy, `KeyDownload` from `KeyCard.tsx`, "If you lose it", developer verification); the AAB
  (build live over the game's events, its checks, the download, "build this version" after an update, rebuild when
  expired, which a done build past its `expiresAt` is at once: `aabStatus`); pictures (the icon at once; the feature graphic and screenshots from `POST …/play/pictures`, fetched with the
  sign-in header into object URLs (`usePlayPicture.ts`); while the icon is cut from the start screen, a warning and the
  owner's own upload right there (`PATCH …/android` `iconPng`, `android/readIcon.ts` shared with `IdentityForm`); 2-8
  screenshots picked in order with `PickTile`, the start screen out of the suggested pick while 2 play ones are left, a
  pick under 2 kept in the page until it can be saved; each picture's Download and Download all = `listing.zip`); texts (title 30,
  short 80, full 4,000 with live counters, the draft until edited and Back to the draft, category, email, developer name,
  the privacy policy with Copy and the Google Sites steps, or TypePlay's hosted page when the server offers it); the
  check (lines by file / listing / declarations with a link to the step that fixes each, the rating answers and "These
  fit my game", the build number already on Play); Play Console (every part in order with its section, Copy on each
  value, the files, a Done tick each; the closed test's link, invite, start day, testers and "Day N of 14"; the three
  Apply for production drafts).
- **Saving** (`usePlaySave.ts`): every change shows at once and is sent as one merged PATCH after 700 ms of quiet
  (choices at once), one request at a time; a refused change (400) reloads the state, a lost one keeps its body and says
  "Not saved"; leaving or hiding the page sends what waits with `keepalive`. A half-typed email or address is not sent
  (the field says why). The state follows the game's events (`play` and the AAB's `android`).
- **The hosted privacy page** `/privacy/<projectId>` (`app/privacy/[id]/page.app.tsx`): public, `noindex`, not in the
  sitemap, rendered on the server from `GET /public/privacy/:projectId` (`lib/public.ts` `publicPrivacy`); the API's 404
  is the site's 404 (off, or the owner turned it off).
- **Run it**: the API as for Android export plus `PLAY_PRIVACY_PAGES=1` (the fake capture comes with `ANDROID_FAKE=1`).
- **Walk-through**: `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-play.mjs [outDir] [--quick]` on a
  stack of its own (`startStack`): a Medium user walks all seven steps (copies, the key, AAB and picture downloads, the
  pick order, texts saved as typed and across a reload, the hosted page on and off, every Console tick and the
  countdown), a second browser sees the same progress, another user gets not-found, Free gets the plan panel, then every
  phone shape, sideways, a tablet and a computer at 100% and 200% text (fields and standalone links 44px for a finger,
  the short description whole), the Android page before setup and as the hub at 320 and 390, and the worst case (a 30-letter name, an
  80-letter package, 8 screenshots, every check failing, 4,000 letters, the icon cut, an AAB past its 30 days, no
  pictures, a failed pictures job). Shots and
  contact sheets in `.impeccable/review/play/`.

### The App Store wizard (2026-12-14)

`/games/<id>/ios` (`app/games/[id]/ios/`: `page.app.tsx` + `IosClient.tsx`; the steps in `components/app/appstore/`;
every sentence and limit in `content/appstore.ts`, checked against Apple's and Codemagic's own pages on 2026-12-14; the
API's `/me/ios…`, `/projects/:id/ios…` and `/projects/:id/appstore…`, `apps/server/README.md` "iOS export"; the design:
`docs/ios-export-design.md` §16) takes a game to TestFlight with the owner's own Apple and Codemagic accounts, no Mac.

- **Entry**: the game page's **App Store** pill beside the Android one (`Stage.tsx` `.stage__ios`, a computer), and on a
  phone the More menu's "Publish on the App Store" (`GameMenu.tsx`, `phoneOnly`); both only for the owner, with a build,
  when `/me` says `features.ios`.
- **Gates**, in order: signed out → sign in; another user's or a missing game → "Can't open this page."; iOS off on the
  server (`features.ios` false) → its line; Free → the plan panel (`data-panel="plan"`, what the wizard does, the plans);
  no build yet → back to the game. The first open sets the game's iOS identity up with the API's defaults
  (`POST /projects/:id/ios`; the wizard's state answers 404 before it).
- **Seven steps** (`AppStoreStepId`, `StepList`, one open, `?step=<id>`; no `?step` opens the first not done; status
  from the API): (1) the Apple account (`AccountStep`: Individual or Organization, enrolment, API access by the Account
  Holder, agreements, Mark as done); (2) the App Store Connect key (`KeyStep`: Apple's exact steps, why a team key with
  Admin, Issuer ID + Key ID (filled from `AuthKey_<id>.p8`) + the .p8, checked by Apple on save, then only "Key ID ends
  in …", the team, Check again, Use another, Forget it here with how to revoke it at Apple); (3) Codemagic
  (`CodemagicStep`: the token from Account settings → API token, its minutes, what TypePlay puts in the account, the
  certificate: TypePlay's one per team with Apple's count, or the owner's own PEM, expiry and the team's limit); (4) the
  bundle ID and app record (`AppStep`: the name on the iPhone, the bundle ID with Copy, the owner's own, Register, then
  the one hand step Apple's API can't do with each value to copy (`Paste`), "I made it: find it"); (5) the build
  (`BuildStep`: what's missing with a link to its step, the version and build number, live over the game's `ios`
  events through each stage (`CheckLines` `now`), Stop until Apple has the upload, done with TestFlight's state and how
  to install it, failed in one sentence with the step that fixes it per `IosFailCode`, Details: checks, the .ipa link
  (a tab opened inside the press), the log); (6) store pictures and texts (`ListingPictures`, `ListingTexts`: the icon
  1024 with no alpha, 1-10 screenshots at 1206 × 2622 picked in order, `listing.zip`; name 30, subtitle 30, promo 170,
  description 4,000, keywords 100 bytes counted in bytes (`Field` count `unit`), categories, email, developer, support
  and privacy addresses (TypePlay's hosted page when offered), review notes, Back to the draft); (7) App Store Connect
  (`ConsoleStep`: the check by group with the step that fixes each line, then the 10 parts in order, each with where it
  is, what to type with Copy, the age-rating answers and "These fit my game", "Data Not Collected fits my game", and a
  Done tick).
- **Secrets**: the .p8 and the token are read in the page, sent once to the API and dropped from the page's state; no
  answer ever holds them (the API shows a Key ID's or token's last 4), nothing goes to `localStorage`. Saving
  (`useAppStoreSave.ts`) is the Play wizard's: one merged PATCH after 700 ms, `keepalive` on leaving.
- **Run it**: the API with `IOS_EXPORT=1` and `IOS_KEY_MASTER` (64 hex); `IOS_FAKE=1` answers for Apple and Codemagic
  with the triggers in `apps/server/README.md` "iOS export".
- **Walk-through**: `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-ios.mjs [outDir] [--quick]
  [--shapes=320,computer]` on a stack of its own with the iOS fake: a Medium user walks all seven steps (each refusal
  of the key, the token, a bad bundle ID and the record; a key checked, forgotten, saved again; the own certificate and
  back; a build through its stages to TestFlight, Details, the .ipa and log; a stopped build; Codemagic's and the game's
  failures; screenshots made, picked and downloaded, texts kept across a reload; all 10 parts ticked), a second browser,
  another user, Free and iOS off; then each step in every state (empty, saved, checking, refused, building per status,
  failed, done, cancelled, the worst case) at every phone shape, sideways, a tablet and a computer at 100% and 200%
  text; and no secret or server key name in any answer, script or storage. `iosPart` (steps 1-5 to
  TestFlight) is exported for `shot-app.mjs`. Shots and contact sheets in `.impeccable/review/ios/`.

### The public gallery (added 2026-10-18)

PLAN.md "Better than the competitors" #9 with #4's share pages; the API's side: `apps/server/README.md` "The public gallery".

- **Two steps, both the maker's.** Sharing makes `/play/<id>` public to anyone with the link. While a game is shared, the
  Share menu shows a second switch, **Show it in the gallery** (off by default), that puts it on `/explore` too. Turning
  sharing off takes it out of the gallery as well, and sharing again leaves it out until the switch goes on again. When an
  admin took it out after a report, the switch's line says so and names the support address; its link keeps working.
- **Description** (the game's public line, 2026-11-20): the Share menu's last part, the owner's alone (as sharing: a
  member of a pair-developed game has no Share menu; the API answers their edit 403 `owner_only`). Shown before the game
  is shared, so the owner knows what goes public: the sentence as the page shows it (`.share__pitch`, set off by a rule on
  its left, no box: a box would read as a field), whose it is ("Written by the AI from your game. A change that makes a
  different game rewrites it." or "Yours. Changes to the game leave it as it is."), where it shows (its page; link
  previews; search while in the gallery), **Edit** (the Field `TextArea`, 150 letters at most counted as the API counts
  them, an emoji one, the letters left from 120, Enter saves, Escape cancels and leaves the menu open, a pasted line comes
  in as one line; the API's no, a link or an @name, under the box) and, when the owner wrote their own,
  **Use the AI's**. No line yet: "None yet. Your next change to the game writes one, or write your own." and Write one.
  Saving the AI's own words back clears the owner's (the API stores null). The privacy note under the gallery switch
  names the description among what anyone sees.
- **`/explore`** (`app/explore/`; app builds only, like the share pages; **in search** since 2026-11-20: it shows only
  games their makers put there; one canonical, `/explore`, for every order, genre and search; "Explore free browser
  games"; a schema.org `CollectionPage` whose `ItemList` is the first page of Popular by address and name,
  `galleryStructuredData` in `content/seo.ts`): "Explore." with one line; the **top game in its frame** (the week's most played, whatever the
  library below shows) on the share page's ink stage (Play loads the real game in place, full screen on a phone; the name
  links to its page; Full screen, Share, Report this game) with the "Make your own game." invitation beside an upright one
  on wide screens; then **the library** (2026-10-27, Luka: a real library, not a few games): "Every game." with the count
  ("6 games", "1 of 6 games" when filtered), a **search** by name (`ui/SearchField`; every word anywhere in the name, any
  case; a quarter second after the last letter; Escape or the clear button empties it), the **order** (`ui/PillChoice`:
  **Popular**, most plays in the last 7 days; **New**, the newest in the gallery; **All**, every game A to Z), the
  **genres** that have games ("Any genre" first; one sideways-scrolling row on phones), then every game as a **card**
  (the start screen at 3:4, letterboxed when the game is wide; the name; the plays as `ui/PlayCount`, the outline play
  mark and the number, this week's on Popular and all of them otherwise, the full words for screen readers and as the
  tooltip, nothing when there are none; the genre under them; a Play chip; a flag to report it; the card opens
  `/play/<id>`), six across at full width, two on phones, the top game among them; **Show more games** with "24 of 306"
  (24 a page, fetched by the browser), and the invitation again at the end. Every choice changes the cards in place: the
  cards there dim while the next ones come (a newer choice drops the older answer), a screen reader hears the new count,
  and the address follows (`?sort=new&genre=puzzle&q=fox`, replaced, so Back still leaves the page), so a reload or a
  shared link opens the same view. The first pages are rendered on the server at request time (`lib/public.ts`
  `galleryFirst`), so a game taken out leaves at once. States: empty (Make a game), one game (the top game alone, no
  library), no match ("No game names match …", Show every game), the API not answering (Try again). Far-off cards are
  skipped by the browser (`content-visibility`), so hundreds stay smooth.
- **Plays.** A share page's frame, and the gallery's top game, send `POST /public/games/:id/play` when the frame says the
  game started (`ready`), once per page view (`lib/gallery.ts` `countPlay`; Try again doesn't count twice). The maker sees
  the count beside the version in the game's bar, in the Share menu, under the icon on /games (instead of "2 h ago") and in
  Manage ("shared, in the gallery · 1.2K plays"); the share page shows it to everyone ("Made with TypePlay · 1.2K plays").
  Past 999 they read short (`lib/format.ts` `playsWord`: 1.2K, 10M), and a figures line only breaks between its parts.
- **Report this game** (`components/app/ReportDialog.tsx`, words in `content/gallery.ts`): under the share page's frame, on
  the gallery's top game, and as each listing's flag. A modal `<dialog>` in paper at the popovers' radius and entrance: five
  reasons (the terms' "What you may not do" in player words), one optional line (500 letters), Send; then "Thanks for
  telling us." A second report from the same visitor about the same game within a day is thanked and not stored (the API's
  429). Escape, Cancel or a tap beside it close it; the focus goes back to the button that opened it.
- **Links in:** the status bar's **Games** on every page (2026-10-27; the public build, which has no gallery, keeps the
  home page's `/#games`), the share page's "More games made with TypePlay" and /games' "Explore games".
- **Tests:** `scripts/shot-gallery.mjs`, inside `shot-app.mjs` or alone
  (`node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-gallery.mjs [outDir] [siteUrl apiUrl]`: alone on a
  stack of its own, `dev-env.mjs` `startStack`, unless both addresses are given; shots in
  `.impeccable/review/gallery/` by default when alone): the empty gallery, the Share menu's switch, a play counted once per
  page view and the counts the maker sees, /explore signed out (Popular, New and All in place, a genre, a search, no
  match, an address with a view), a report from a listing and on a share page
  (and a second one from the same visitor), an admin hide (out of the gallery, the link still works, the maker's Share
  menu), phones, then worst cases planted in the database and removed afterwards (300 games, 60-letter, unbreakable, emoji,
  Georgian and Japanese names, 9,999,999 plays, missing and broken pictures, a wide game on top, Show more twice, 320 px).

### Beta 1: the closed beta and Send feedback (added 2026-10-19)

PLAN.md package 6; the API's side: `apps/server/README.md` "The closed beta and feedback"; go-live: `docs/beta/runbook.md`.

- **The closed-beta page** (`components/app/ClosedBeta.tsx`): when the API answers 403 `invite_only` (any call, `GET /me`
  included; `lib/api.ts` marks the session, `lib/session.ts` `uninvited`), the app's pages show "TypePlay is in a closed
  beta." instead of themselves: who it is for and that it opens to everyone soon, then **Have a beta code?**: a six-digit
  box (digits only, a pasted code replaces the one there, the number keyboard, `one-time-code`) and the one hot **Join
  the beta** (10-25, Luka's beta codes: `POST /beta/code`). A wrong code: the API's sentence (the tries left; a limit's
  sentence stays while typing), and the box keeps its focus and the code, selected, so the keyboard stays up. A right
  one: a fresh `GET /me` (`refreshMe({ fresh: true })`: the one sent on load was answered "not invited"), the page gives
  way to the app, and one focused line above it says "You're in the beta. We added 50 credits." (if `GET /me` still says
  not invited: "Your code worked. Reload the page to start."). Then "No code yet?" over two quiet buttons, **Play the
  games** (the home page's games) and **Tell me when it opens** (2026-11-19, the waitlist: 14 of beta 1's 22 sign-ins
  stopped here; `/beta/waitlist`, which an uninvited account may call): then, under Play the games, "You're on the list.
  We'll email <the address> when TypePlay opens to everyone." (a Callout marked done with a check, a status, focused)
  with a quiet **Take me off the list** (the keyboard back on the button, "You're off the list." said politely); nothing
  shows there until the API says which. Then a Field panel
  with the address this browser is signed in with and two quiet buttons, **Use another account** (Google's account
  chooser, `prompt=select_account`; the new sign-in replaces this one) and Sign out, and the idea saved in this browser
  quoted (cut at three lines) when there is one. It fades in where the page was. It works through a `layout.app.tsx` in `create/`,
  `games/`, `account/` and `billing/` (the `InviteGate`), so every page under them is covered and the public pages (home,
  pricing, the legal pages, `/explore`, `/play/<id>`) are as before. The answer is kept for the tab (`sessionStorage`), so
  a reload shows the page at once while `GET /me` asks again. The status bar's account place shows only the avatar letter,
  and its menu the address, one line on the closed beta and Sign out (no credits, no My games); on phones the page behind
  the account menu dims (any account). The live updates stop on a 403 instead of retrying.
- **Before sign-in** (`NEXT_PUBLIC_CLOSED_BETA=1` at build time, set in `deploy/server/compose.yaml` next to
  `NEXT_PUBLIC_APP`; `content/beta.ts`): the signed-out /create and /games say "A closed beta for now: sign in with
  Google, then type the beta code from your invitation." instead of the Free plan's line. Set it to `"0"` together with the API's
  `BETA_INVITE_ONLY` when the app opens to everyone.
- **Send feedback** (`components/app/Feedback.tsx`): one quiet entry in the account menu (under Plans and credits) and
  one in the game page's **More** menu. A modal `<dialog>` in the report dialog's box, put straight into `<body>`:
  "What happened?" and "What did you expect? Optional" (Field text boxes three and two lines tall that grow, 4,000
  letters each, a figures counter from 3,600: "214 letters left", "That's the most one note holds…" at the end), on a
  game's page the checkout's tick box **Attach this game, so we can play the version you see** with the game's name under
  it (ticked; from the account menu too while a game page is open: `setFeedbackGame`), one muted line on what is kept, a
  hot **Send feedback** that waits for words (Ctrl or Cmd + Enter sends), Cancel. Escape, Cancel or a tap beside it close
  it and the keyboard goes back to the avatar or the More button; the words wait in this browser (a reload, the other
  entry's dialog) until a note is sent. Sent: "Thanks for telling us." with what we have and the address we'd write to.
  The API's refusals show in the dialog with the words kept; after the day's 10 Send stays off. On phones the boxes stop
  at 160px and Send sticks to the dialog's foot. Limits in `content/beta.ts`; the privacy policy names the notes
  (`content/legal.ts`, "What we collect").
- **Tests:** `scripts/shot-beta.mjs` starts a stack of its own on ports picked free (the API with the closed beta on,
  the games origin, the site as `next dev` with `NEXT_DIST_DIR=.next/beta`; tsconfig.json is put back afterwards) on a
  database of its own, so it never touches the dev stack:
  `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-beta.mjs [outDir]` (build the API first; shots in
  `.impeccable/review/beta/`). It signs in uninvited (the page on /create, /games, /account and /billing, one hot action,
  the account menu, no user row, the public pages as before, Sign out and the closed beta said before sign-in; the
  waitlist on and off, at 390 and 320 px too, and a code that takes its row away), then
  invites a tester, builds a game and sends feedback from More and from the account menu (the game attached, a three-line
  box from the first open, the keyboard back on the menu's button, the thanks, the row in the database, a draft kept
  across Escape), then worst cases: an unbreakable address and a 4,000-letter saved idea at 320 px (the buttons inside
  their panel), a 60-letter Georgian game name, 3,999 and 4,000-letter notes, the day's 10 used (Send off), phones at 390
  and 320 px. It closes its test accounts and removes the invite and its audit rows afterwards.

### Next-step ideas and the first-build wait (Luka's UX batch 1, 2026-10-24)

- **Ideas for your next change** (`components/app/ChatLog.tsx`): under the newest answer, while its version is the one
  playing, up to three Field pills on the player's side; a tap puts the idea in the box with the caret at its end
  (`Composer` `prefill`), so the cost shows and the player sends it or changes it first (filling, not sending: a tap
  never spends credits). Another tap adds its idea to the same message ("Add coins to collect, add flying traps": one
  build, one charge), never the same one twice (`withIdea`; HQ's call for Luka, 10-24). They come with the answer:
  `packages/agent/tools/next-steps.mjs` makes 9, best first, in one Haiku call beside the player-message rewrite, from
  the game's requests so far and its NOTES.md (~$0.001), and its cost is part of the answer's charge like every AI cost
  a player causes (batch 3.1, Luka 10-24); stored on the message (`Message.suggestions`, migration
  `20261025000000_suggestions`, the contract's `Message.suggestions`). **More ideas**: a fourth pill with a plus mark
  adds the other six under the first three (which stay), then goes until the next answer; no call of its own (batch 4.1).
- **The preview's device** (batches 2.2 and 3.2, `components/app/DeviceMenu.tsx`, `Stage.tsx`): one pill beside Share
  with the device's icon and name opens the list, each with its size: Phones iPhone (393 × 852), Android (412 × 915),
  Small phone (iPhone SE, 375 × 667); Tablet iPad (820 × 1180); Computer Laptop (1366 × 768), Desktop (1920 × 1080),
  Fill the window (the stage as before, the default). The game runs at that size in CSS pixels, drawn smaller by a scale
  when the stage is smaller, in a flat bezel; phones and tablets open the game's own way up, with Turn beside the pill.
  The same frame is resized, so the game keeps running. Hidden on phones and tablets and in windows under 700 px; a bar
  under 620 px wide drops its version line so the name keeps room. It opens on the device the game is made for.
  **The bar keeps the name readable and More whole** (10-27): `useFit` in `Stage.tsx` measures the bar with whatever
  pills are in it and, when the name would be left less than its first word with "…" or More would run past the edge,
  drops the pills' words, then the version line (`data-fit`). A menu open meanwhile follows its pill (`ui/Popover.tsx`
  places it again when its trigger changes size). Walk-through: `scripts/shot-bar.mjs` (every mix of device, Turn,
  Android, Shared and a 60-letter name from 1024 to 1920 px, every 16 px and each change of step to the pixel, and the
  Share menu while sharing turns on; `--base <ref>` also checks that wherever the bar already fit it is laid out exactly
  as before; `--menu` only the menu; mocked API, its own site on a port picked free; 5.4 min with `--base`).
- **Made for** (the platform choice, 10-25; `components/app/PlatformSwitch.tsx`, words in `content/app.ts` `platforms`):
  **Best fit** (first and picked, Luka 10-26: nothing is sent, the agent picks one shape under its base rules and the
  game records it after the first build), Phone, Computer or Any screen. The game page opens the preview on the
  recorded shape and says "Made for phones." (or computers) on a screen it isn't made for, with one tap to ask for it
  in the chat. Walk-through: `scripts/shot-platform.mjs`.
- **While the first build runs** (`components/app/WhileYouWait.tsx`): under the build's progress on the stage, "Play one
  while you wait": three games as cards, the gallery's listings in small (the start screen at 3:4 with a Play chip, the
  name under it, no kind line: most games have no genre; batch 4.2), the gallery's most played this week, then the home
  page's games; one of the kind the first sentence sounds like first, then other kinds; and **More in the gallery**. A tapped game plays in the
  stage (full screen on a phone) with the build's line above it and Close; when the build is done that line becomes
  "<name> is ready." with a hot **Play it** (also over the game while it is full screen: `GameFrame` `notice`). Phones
  open the game page on Play during a first build. **The way back from the gallery** (`components/app/BuildPill.tsx`,
  mounted from the account slot, put into `<body>`): the gallery button remembers the game for this tab
  (`sessionStorage`), and every other page shows an ink pill that follows the build ("Building your game 1:23") and turns
  into "<name> is ready. Play it"; gone once the player is back on the game's page or closes it.
- **A new game that can be played before it is finished** (2026-12-26, new games on Fast; the API's side in
  `apps/server/README.md` "A first build's playable core"; words in `content/app.ts` `early`; `lib/versions.ts` `isEarly`: the
  build runs and the project has a build already, so a reload or a second tab shows the same as the `playable` event did):
  the stage has the game with its Play, and its busy line says "Ready to try. Still getting better."; no version count, no
  versions strip, and Tune waits for the end. Playing another game meanwhile, or on another page: "<name> is ready to
  try." with Play it (`ReadyLine` `early`). On a phone the chat's running answer has its Play, and the Play tab its dot.
  **When the finished game comes**, it loads by itself if nobody has played; if they have, the update bar says "The
  finished game is ready." with **Play it** and **Later** (then the Finished game chip), and the game in play goes on, at its
  size (the versions strip comes with the finished game): same bar, same rule as for any new version. When nothing better came, the game stays the one it is and nothing is
  offered. Stop's question says the game stays. The wait says when a game on Fast can first be played
  (`firstPlayMinutes`, next to `newGameMinutes`). Walk-through: `scripts/shot-first-message.mjs` (orders A, C and D).
- **A build waiting for its turn** (the build queue, 2026-10-26; the API's side in `apps/server/README.md` "The build
  queue"; words in `content/app.ts` `inLine`, `lib/format.ts` `placeWords`): when TypePlay is building as many games as
  it can, a new build waits in line instead of being turned away (status `queued`, `Project.queue` = its place, a rough
  wait and when it would leave the line; the `queued` event when they change). The chat's answer has the still dot
  (`Pulse still`) and "Waiting for its turn" over "Fast · 2 builds ahead · about 6 min"; a first build's stage shows the sky
  and the ground standing still (`AppTile waiting`; at its start `landed`, so only the sun and the robot paste in), the
  state, the place on its own line, what happens ("Yours starts by itself, and nothing is charged while it waits"; on Free
  also "Builds on paid plans go first.") and the games to play meanwhile; a change's stage line says "Version 2 is waiting
  for its turn: 2 builds ahead, about 30 min" over the game; a rough wait past the moment it would leave the line says when
  ("The queue is long right now: if yours hasn't started by 14:32…"). The composer has Stop (it takes the build out of the
  line) and says so; the build pill says "Your game is in the queue", the /games tile "in the queue"; a build that left the line
  without starting says "Didn't start, not charged". One `sr-only` announcer in the game page reads out the place when it
  changes, the start and why a build left the line (the panels aren't live meanwhile: each change is heard once). Each
  part of the place stays on one line (non-breaking spaces): a line breaks only after a "·". Walk-through:
  `scripts/shot-queue.mjs` (its own stack with one builder; 46 checks; shots in `.impeccable/review/queue/`).

### Notifications (2026-10-29)

A build that ends (a new version, a change too big for its AI, or one that didn't build or didn't start; never the player's
own Stop) is told wherever the player is. The API's side, from its one end-of-run place: `apps/server/README.md`
"Notifications".

- **On the site** (`components/app/Notices.tsx`, mounted with the build pill from the account slot into one toast region,
  `components/ui/Toast.tsx`): on every page but the game's own, a toast per game with its name, what happened and **Play
  it** / **See why** / **See what to do**, until the player closes it; up to three, newest last, above the build pill (whose
  game it leaves to the build pill). One tab per browser reads the account's stream (`GET /me/events`; `lib/notices.ts`: the
  tab holding a Web Lock, the others waiting for it, and the tab on screen taking it over when the reading tab has gone
  quiet for 45 s, as a frozen background tab does) and writes each notice into `localStorage`, which every tab shows from:
  one stream per browser, closing a notice in one tab closes it in all, and a game's page on screen closes its notices (the
  chat says it) and the device's notifications about it (`lib/push.ts` `closeShown`). The stream's last event id is kept
  there too, so the next reader starts where the last one stopped (the API brings back the last 30 minutes). One `sr-only`
  status line reads each notice out once; nothing takes the focus.
- **The tab** (same file, `useTabAttention`): while it is in the background and a build ends, its title is "(1) Spike Cat is
  ready" and its icon the mark with the hot dot (`public/icons/attention.svg`, `attention-32.png`, from `scripts/brand.mjs
  --notify`), back when the player looks at it; a title the page changes meanwhile (a first build naming the game) is kept
  for afterwards.
- **On the device, even with the site closed** (Web Push; `public/sw.js`, `lib/push.ts`): the service worker is registered
  only on a device that turns notifications on, has no fetch handler (nothing is cached; pages load as without it), shows one
  notification per build end (`tag`) whose tap opens the game's page (an open tab with it, or a new one), and shows nothing
  while a page of the site is on screen (the site says it), except on Safari and every iPhone browser, where a push that
  shows nothing three times costs the permission (there it shows, silently). `pushsubscriptionchange` subscribes again with
  the same key; the API learns the new address at the site's next start (`syncDevice`, once per tab), which also turns off
  a subscription another account made on this device. Every sign-out turns notifications off for the device (the API's
  row, then the subscription) and clears the notices kept in the browser (`lib/session.ts`).
- **The question** (`components/app/NotifyAsk.tsx`): never on page load. At the first build an account starts on a device:
  "Tell me when it's ready?" on the ink stage under a first build's note, or in the composer while a change builds; only
  where the browser can push (`pushSupport`: an iPhone in Safari only once TypePlay is on the Home Screen, iOS 16.4+) and
  while the permission is still undecided. **Yes, tell me** asks the browser (its prompt comes straight from the tap), then
  subscribes and tells the API; either answer is the last time it asks on that device for that account. **/account**: a
  Notifications card with the switch for this device (on: the same as yes; off: forgets the device on the API and in the
  browser), and what stands in the way when something does (blocked in the browser's settings; the Home Screen on iPhone).
- **The key**: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the public half of the API's VAPID pair (dev: `apps/web/.env.local`, written by
  `node apps/server/scripts/vapid-keys.mjs dev`; live: put into the build by `deploy.mjs site` from the root `.env`'s
  `VAPID_LIVE_PUBLIC_KEY`). Without it the site offers no notifications (no question, no card); the notices and the tab's
  title still work.
- Walk-through: `scripts/shot-notify.mjs` (its own stack and database; 37 checks; shots in `.impeccable/review/notify/`). It
  can't subscribe in headless Edge (no push service there), so the device's side is tried in a real browser: the reply of
  2026-10-29 says how.

### Pictures (2026-11-04)

Players attach pictures they made or generated elsewhere to a message (a drawing of the hero, colours, a level sketch, a
screenshot of a game to be like), so the AI builds from them; the AI puts one into the game as art only when they ask.
The API's side (the checks, where they live, who may fetch them, how the run gets them): `apps/server/README.md` "Pictures
with a message".

- **Where:** the composer on the game page and the idea box on /create (signed in), both with the same pieces. **Add
  pictures** is a round picture button at the end of the words inside the box (`ui/FileButton.tsx` with `icon`; the
  picker takes several at once, PNG, JPG and WebP); a picture pasted into the words (Ctrl+V, a phone's paste) or dropped
  on the composer or the idea box joins too, and while files are dragged over it the box wears the keyboard's ring
  (`ui/Field.tsx` `ringed`); a file dropped elsewhere on the page is ignored instead of opening in the tab.
- **The box's pictures** (`components/app/Pictures.tsx`: `usePictureTray`, `PictureTray`, `AddPictures`,
  `usePictureDrop`): each uploads as it is attached (`api.pictures.upload`, the file as it is), shown at once from the
  local file as a square tile (`ui/Thumb.tsx`) dimmed under the breathing dot until it lands, with a small ink Remove circle
  (24px drawn, 44px to a finger) that also deletes the upload. Up to 10 a message: a type, a size past 10 MB or an 11th is
  refused before uploading, and what the API refuses (a program renamed .png) comes back as the API's sentence with the
  file's name, in the error line ("“cat.png” isn't a PNG, JPG or WebP picture."). Send (and Build) waits for pictures still
  on their way, then sends their ids (`images`); the box empties after a send. One `sr-only` status line says "2 pictures
  added." and "Picture removed.".
- **Sent again:** the size check's one tap ("Use Smart for this") puts that message's pictures back in the box with its
  words, and Try again after a failed first build sends the first message's pictures again; the API copies them.
- **In the chat** (`components/app/MessagePictures.tsx`, the player's bubble in `ChatLog.tsx`): the message's pictures
  over its bubble as tiles from the right (80px, 68px on phones); a tap opens **the viewer** (`ui/PictureViewer.tsx`, a
  `Dialog` with `look="picture"`): the picture whole on Field over ink at 92%, as large as the screen lets it be and never
  more than twice its own size, "2 of 3" between Previous and Next (and the arrow keys, said by a polite live line), Close
  in the screen's corner (and Escape, and a tap beside it); the keyboard goes back to the tile. Pictures are fetched with
  the sign-in header and kept as object URLs for the page's life (`lib/pictures.ts`; a picture uploaded from this device
  shows from its own file); the whole picture only when the viewer opens.
- Words: `content/app.ts` `pictures`. Privacy: `content/legal.ts` "What we collect" (Pictures) and Anthropic's line.
- Walk-through: `scripts/shot-pictures.mjs` (its own stack and database; shots in `.impeccable/review/pictures/`, at 1440,
  390 and 320 px): /create with four pictures, Remove, a program renamed .png refused, Build with three, the chat and the
  viewer (2 of 3, →, Escape back to the tile), the composer with a pasted and a dropped picture sent with a change, ten odd
  pictures (tall, panorama, 8×8, lines on nothing, a long phone file name, a big photo) in the composer, the chat and the
  viewer, and a full box at 320 px with the 11th refused; no sideways scrolling anywhere.

### Questions before a build (2026-11-04)

With **Ask me first** the AI may ask up to three short questions before it builds, only where the idea leaves a real gap.
The API's side (where the call runs, the money, the price question): `apps/server/README.md` "Questions before a build".

- **The tick:** /create's `Checkbox` under Effort, ticked at first; the composer's small one (`size="small"`) beside
  Effort, off at first. Each saves the account's choice at once (`saveAskFirst` in `lib/session.ts`, `PATCH /me`); every
  send says `ask` itself.
- **The questions** (`components/app/QuestionsCard.tsx`, shown by `ChatLog.tsx` for an answer with `questions` while it is
  the newest message and nothing runs): each question a `ui/ChipChoice.tsx` (pill radios: the answers, then on their own
  row You decide picked at first and Type my own, which opens a growing box where Enter moves on and never builds), then
  **Build it**, which sends `answers` on the AI and effort the questions were asked on (no price question: agreed when the
  idea was sent), described by that AI and its estimate. The card takes the questions' `lang`; the page's announcer says
  they came. Afterwards the AI's bubble lists the questions and the player's bubble says the answers (the API writes it).
- **Around it:** while questions are open the composer is its box and Send only (the card's AI and price are the only
  ones), and what is sent there answers them, with the card's taps so far (`onDraft`, `answers` with `text`); a first
  build's stage says "A few questions first." under the still sky and ground, with **Answer them** on a phone
  (`focusQuestions`: the Chat tab, the keyboard on the first question), and Try again is not offered then; a change's line
  over the game says a question waits; a game played meanwhile, the build pill and the notices have an `asked` state
  ("Answer them"). After Build it a phone goes to Play for a first build; with a mouse the keyboard goes to the box.
- Words: `content/app.ts` `questions`.
- Walk-through: `scripts/shot-questions.mjs` (its own stack and database; shots in `.impeccable/review/questions/`, at
  1440, 390 and 320 px): the tick on /create, a vague idea's questions in the chat (the phone's stage and Answer them),
  the arrow keys, Type my own, Build it and the chat after it, the composer's tick remembered, a change's question answered
  from the box, and three questions at the length limits in another script at 320 and 1440 px; no sideways scrolling.
### Assets (2026-11-04)

Every picture, 3D model, sound and font the game's current version uses, including the art and sounds the AI made in
code (captured once at build time), with Download and Change it (`docs/design/assets.md`). The API's side (how lists are
made, kept and checked): `apps/server/README.md` "The Assets tab".

- **Where:** on a phone the game page's tabs are Chat / Play / Assets; on a computer the chat stays on the left and the
  game's bar starts with a Play / Assets switch (`ui/PillBar.tsx` `Tabs` with `tone="recess"`; hidden under 960 px). On
  Assets the stage shows the list in place of the game, whose frame stays loaded and running underneath (`hidden`, never
  unmounted: a game in play loses nothing), and the pills that act on the frame (device, turn, full screen, new tab) go;
  a new version arriving meanwhile puts the hot dot on Play.
- **The list** (`components/app/Assets.tsx`): loaded the first time the tab opens (`lib/assets.ts` `useAssetList`), then it
  follows the current version. Chips by kind with their counts (`PillChoice apart tone="recess"`, only kinds there are), a
  search box past 12 assets (`SearchField tone="recess"`: name, key or file), and the grid of **tiles** (`ui/AssetTile.tsx`):
  the asset whole on a Field square (at most three times its own size), its name and one figures line ("4 frames", "Sound ·
  0.13 s", "3D model", "Font · TTF"); a sound has a round play button on its square (one sound at a time, `playSound`).
  Thumbnails come as tiles near the screen, four fetches at a time, and tiles use `content-visibility: auto`. The grid is
  one tab stop: the arrow keys move by a tile or a row, Home and End to the ends, Enter opens.
- **The viewer** (`components/app/AssetViewer.tsx` in `ui/Viewer.tsx`, the picture viewer's frame): the asset large (a
  picture never more than four times its own size; an animated look plays its sprite sheet at 8 frames a second, still
  under reduced motion with Play the frames; a model turns in `ui/ModelView.tsx`, Google's `<model-viewer>`, loaded only
  when a model is opened, from one self-contained .glb; a sound has a big Play with its progress, and the keyboard starts
  on it; a font shows a pangram and its letters in itself, `FontFace`), then its name, how it was made, its measures,
  where it is used and its handle, **Change it** and **Download**; Previous / Next and the arrow keys move through the list
  as filtered.
- **Change it** (`GameClient.tsx` `changeAsset`): the asset's picture (a picture, a look's first frame, a model's still)
  is fetched and handed to the composer's tray as a file (`prefill.files` → `tray.add`), exactly as a dropped picture, so
  it uploads and is checked like any attachment; the box gets the starter sentence with the asset's handle in brackets
  ("Change the picture “Gold coin” (coin) ", rules/EDIT.md tells the AI what the handle is; with no colon at its end, two in a row read as one sentence). A sound or a font goes in as
  the sentence alone. On a phone the Chat tab opens; on a computer the list stays open beside the box, for more.
- Words: `content/app.ts` `assets`. Downloads go through `saveFile` (the file's name from the API).
- Walk-through: `scripts/shot-assets.mjs` (its own stack and database, fake builds with assets; shots in
  `.impeccable/review/assets/` at 1440, 390 and 320 px): a 2D game's 9 assets with chips and counts, the arrow keys, the
  viewer (an animated look, a sound, a font; →, Escape back to the tile), Change it into the box, a 3D game's model loaded
  in model-viewer, a game with nothing to list (its Ask in the chat button), one listed from its files, Download, and
  the worst real data (a fake build with German, Japanese and emoji names, a long key, 2048×64, 64×1024 and 1×1 pictures,
  24 frames, 3 minutes of music, 115 assets: the search, the viewer within the screen); no sideways scrolling anywhere.

### The Tune panel (2026-11-22)

A game's own numbers (speed, gravity, lives…, the agent's `tuning.json`) as sliders beside the game: trying numbers
restarts the game with them, keeping them is a new version; neither uses the AI or credits. The API's side (the clamp,
the save, the export): `apps/server/README.md`; the file's rules: `packages/agent/tools/tuning.mjs`.

- **Where:** the **Tune** pill (`SlidersHorizontal`) first in the game's bar for the owner and members whenever the game
  has a build (on a phone, the Play tab's bar; it loses its word with the bar's other pills). Open, it is paper (InkPill
  `expanded`); numbers tried and not kept put the hot dot on it. The panel (`components/app/Tune.tsx`, Ink Recess on the
  ink stage) sits in `.stage__split` with the game's screen: beside the game when that box is wider than tall and at
  least 640 px (a computer, a phone held sideways), under it otherwise (an upright phone, a narrow window, at most 58% of
  the height; the versions give it their room under 960 px). The split is always there, so opening the panel never moves
  the frame in the tree (that would reload the game). Escape closes it and the keyboard goes back to the pill. Under the
  game, and beside it in a short room (under 30em tall: a phone sideways), the whole panel scrolls with Keep in a foot
  that stays at its bottom (under 22.4em it scrolls along: large text); a panel under 21.2em wide shows Undo as its arrow
  alone, beside Keep. Measured in em so 200% text counts as a smaller room.
- **Each number:** its words, a typed number (`ui/NumberBox.tsx`: Enter or leaving keeps it, Escape puts it back, the
  arrows step it; the panel clamps and snaps it as the API does, `lib/tune.ts` = `tuning.mjs clampValue`, and says the
  range and steps under it when it had to), its unit, a slider (`ui/Slider.tsx`, a native range: keyboard, screen readers,
  `aria-valuetext` with the unit; a tick at the AI's number), a reset to the AI's number while it differs, a Sun Amber dot
  on the ones not kept yet. Reset all (the AI's numbers), Undo changes (the kept ones), **Keep these numbers**
  (`PUT /projects/:id/tuning`): busy while the game is exported again, then "Kept as version 6. No credits used.", the
  frame on the new build, the version in the list ("Tuned: …"; Restore rolls back as for any version). No balance is read
  again and no message is added.
- **Trying numbers:** every move shows its number; 300 ms after the last release (the range's own `change` event, or a
  number typed) the frame restarts with them: `GameFrame` `tune` → `play.html?…&tune=<JSON>` in a new iframe (a new src in
  the old one would add a step to the browser's Back), the loading pill saying "Restarting with your numbers…". Numbers
  tried before Play start the game in place (`GameFrameHandle.start`, never full screen). A version waiting behind the
  update bar is loaded by a try (the numbers are the current version's). Closing the panel keeps the numbers playing.
- **States:** the numbers are asked for when the panel first opens and again for every new version (an AI change, a
  restore, a keep); while a build, a change in line or an Android build holds the game nothing is asked (the API answers
  busy) and the last numbers stay, off, under one line why; a new version keeps the tried numbers it still has, in its
  ranges, and says so when some are gone. A game with no numbers says so, with **Ask for sliders** (the ready sentence in
  the chat box; a phone opens the Chat tab). Errors are the API's sentence (`ErrorLine`).
- Words: `content/app.ts` `tune`. Walk-through: `scripts/shot-tune.mjs` (its own stack and database, the fake agent's
  `TUNE` game; shots and contact sheets in `.impeccable/review/tune/`): the flow on a 1366x768 computer against the real
  API, then every phone shape, a phone sideways, a tablet and 200% text at 320 px, with the real game and the worst case.

### Pair developing (2026-11-04)

The owner invites someone by email to build the game with them; what a member sends is paid from the owner's credits
(`docs/design/pair-developing.md`; the API's side and the rules: `apps/server/README.md` "Pair developing").

- **People** (`components/app/People.tsx`, a `Popover` with `dim`: it opens over paper, so the page behind it dims): on a
  computer the quiet button at the end of the chat's header, after "12.4 credits used" (the faces of the others,
  ui/Faces.tsx, and for the owner the plus, with the word Invite while no one else is in; a full header cuts the credits
  figure, never "Your games"); on a phone, where that header is hidden, an ink pill at the end of the page's tab bar
  (`Tabs` `after`, beside the tab list, not in it, 44px wide at least: the plus while the owner is alone, else the
  people and how many are in; under 390px the tabs and the pill take less padding, under 360px the pill shows its icon
  only, so the bar fits at 320px). The page holds two of them, so every id inside one is its own (`useId`). The owner types an
  address and Invite (a wrong one: the API's sentence under the box), then gets the link to send, with the keyboard on
  Share… (where the phone has a share sheet) or Copy link, described by "Now send this link to … for 7 days" ("the link
  sent before no longer works" after New link); sees each member (email, credits this month, Remove after an inline
  question whose keyboard waits on Keep) and each invitation waiting (its address whole, until when, New link and Take
  back under it), and the limit. Each list change shows at once and the list reads again on the stream's people events
  (`changed`). A member sees who is in and Leave this game (also in More, in place of Delete game).
- **The chat** (`ChatLog.tsx`): in a game more than one person has written in, each player message has its sender's name
  above it (You for yours), and someone else's is ink with white words; a build going or waiting for someone else says
  "for <name>"; the AI's questions take answers only from the one who asked (others see them read only, and who answers).
- **A member's composer** (`Composer.tsx` `paidBy`, `othersBuild`): the owner's plan's AIs and estimates
  (`useEstimates(…, game)`: `GET /estimate?game=`), "about 0.3 credits · luka pays" (wrapping when the name is long), no
  balance and no past-due strip of their own, the out-of-credits answers in the owner's terms with no checkout, and no
  Stop on someone else's build (Send waits, the tip says whose change is building). The owner may stop a member's build,
  after an inline question. Share and Android are the owner's (`Stage.tsx`).
- **/invite/<token>** (`app/invite/[token]/`): who invites you, the game's picture, who pays ("From luka, until …" with
  the owner's face); Accept and open it, No thanks; signed out: sign in and back; another account: which address it is
  for, which one you're signed in as, and Use another account (signs out); ended or declined: says so (declined moves
  the keyboard to its title, `PageWidget` `titleRef`); accepted already: opens the game. Never indexed, no referrer (the
  address holds the secret).
- **My games** (`GamesClient.tsx`): Invitations first (a quiet Accept that opens the game and a No thanks text button:
  the page's hot button stays New game), then your games, then **Shared with you** (each tile says whose game it is).
  `/me/usage` lines a member sent say "sent by <name>" (`UsageList.tsx`).
- Words: `content/app.ts` `people`.
- Walk-through: `scripts/shot-members.mjs` (its own stack and database, fake builds; two browsers, the owner's and a
  friend's, at 1440 and 390 px; shots in `.impeccable/review/members/`): invite from the panel (its label, the arrow keys
  staying in the box on a phone, an error under the box, the keyboard on sending the link), the invitation in My games
  and on its page, accept (and the link again opens the game), both send and the chat says who, the member's composer,
  Shared with you, the member's panel, the owner's panel with the member's credits, the worst case (a long name, the
  game full of invitations to long addresses, each shown whole), leaving; then the tab bar at 320, 360 and 375px with
  1, 3 and 10 people in; no sideways scrolling anywhere.

## Known trap

Turbopack's file watcher on this PC misses edits to `globals.css` (and `app.css`): restart
`npm run dev` after changing them. `next.config.ts` allows `127.0.0.1` as a dev origin so
screenshots work.

## SEO and sharing (set up 2026-10-16)

- **Every public page is static HTML** built at deploy (`○ Static` in `next build`): crawlers and
  link-preview bots get the full content without running JavaScript. The signed-in app will be
  `noindex`; SEO is for the public pages, the gallery and its games' share pages (since 2026-11-20).
- **Per page:** title (template `%s | TypePlay`), description, canonical URL (`alternates.canonical`).
  The pricing description is built from `plans` in `content/site.ts`.
- **Share card and icons:** files in `src/app/` (`opengraph-image.png` + `twitter-image.png`
  1200×630, `favicon.ico`, `icon.svg`, `apple-icon.png`) and `public/icons/` (manifest icons), all
  drawn by `node scripts/brand.mjs` from the site's own parts. Re-run it after a design change.
  `manifest.ts`: name, colours, icons. `viewport.themeColor` colours the phone's browser bars.
- **Structured data:** `content/seo.ts` (Organization, WebSite, WebApplication with the plans' prices
  from `site.ts`), rendered on the home page by `components/JsonLd.tsx`. Validates with 0 errors.
- **`robots.ts`** blocks only `/app` and `/api`; pages kept out of search say `noindex` themselves
  (a robots block would hide the noindex). **`sitemap.ts`** lists the public pages; dates only where
  real (the legal pages' `site.updated`). In app builds (2026-11-20) also `/explore` and every game in the
  gallery (`/play/<id>`, `lastModified` when its page last changed: its playing version or its going into the
  gallery, whichever is later, the same as its `dateModified`), read from the API's
  `GET /public/sitemap` at request time, kept 60 s in the server's memory (`SITEMAP_CACHE_SECONDS`; the last list
  is kept while the API doesn't answer, so an outage doesn't empty the sitemap; requests that come while a read is under
  way wait for it, so 50 at once ask the API once) (`lib/public.ts` `gallerySitemap`, `connection()`: a sitemap is a
  special route handler, static unless it uses a request-time API); an API that doesn't answer leaves the
  games out, never an error. Link-only, hidden and unshared games are never in it. At 50,000 games the API's
  list stops (one sitemap file's limit): then `generateSitemaps`.
- **The search check:** `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-search.mjs` (a stack of its
  own, no browser): what a crawler reads in the HTML as served, as Bingbot (no JavaScript) and Googlebot: a gallery
  game's page index with its title, description, canonical, link preview, `VideoGame` (free, its dates) and
  breadcrumb; link-only and hidden pages `noindex`; an unshared game's page 404; `/explore` indexable with one
  canonical and its `CollectionPage` holding only the gallery game; the genre on
  the page and its "In the gallery since" date (none on a link-only page); More games on a link-only page (the gallery
  game, never itself) and its heading (a genre's name only over that genre's games); a `VideoGame` only; the game's line
  (2026-11-20): under the name in the page as served, the description and both link previews the line and the long tail,
  the `VideoGame` description the line, a link-only page showing it and still `noindex`, the owner's 150-letter line
  alone and whole, a stop before the tail on an owner's line without one, back to the AI's, and a game without a line
  keeping its genre's words; with the API
  down, 503 with Retry-After on the share page and `/explore` and the sitemap keeping its
  list; `sitemap.xml` with `/explore` and
  the gallery game only; the sitemap with the API down.
- **Search engines:** Google Search Console, domain property `typeplay.app` on lazarashvili02@gmail.com
  (verified by a DNS TXT record on Cloudflare, keep it), sitemap submitted 10-16. Bing, Yandex and
  others get IndexNow pings after every `deploy.mjs site` (key file `public/55500354baed5d4122f52d78448b595d.txt`).
- **Measured 10-16** (Lighthouse, mobile, live): SEO 100, Accessibility 100, Best Practices 100,
  Performance 92-99 (simulated slow-phone LCP 2.2-3.3 s; real LCP 0.57 s). Inlining the CSS was tried
  and made it worse (the stylesheet is ~117 KB raw): keep it linked.
- **Measured 10-17** (local production build, Lighthouse mobile): the home HTML is ~14.0 KB gzipped,
  just under the ~14.6 KB that arrives in the first network round trip; going over cost +0.1-0.15 s
  FCP (a full next/image srcset on the 8 icons did it, so `GameIcon` trims it). Don't drop the
  Martian Mono preload: the browser fetches it at the first layout anyway, and without the preload
  FCP went from 0.78 s to 1.07 s. LCP (the headline) sits at 2.4 or 2.95 s depending on whether the
  lazy images start before the first paint; the rest of it is the ~200 KB of JS.
