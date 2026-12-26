# TypePlay API (`apps/server`)

The backend: users, projects, game agent runs, versions and credits. NestJS 12 + Prisma 7 on
Supabase Postgres, port 3002. It implements the contract in `packages/shared/src/index.ts`
exactly; the site (`apps/web`) talks only to it. Runs on Luka's PC for now; ready for its own
server at https://api.typeplay.app ("Live mode" below, going live: `deploy/README.md` "The API").

## Run it

```
npm install                                   # once, at the root
npm run dev -w @typeplay/server               # watch mode: tsc --watch + node --watch
npm run build -w @typeplay/server && npm run start -w @typeplay/server
npm run check -w @typeplay/server             # type-check + lint (root `npm run check` runs it too)
```

Root `npm run dev` starts it with the site (:3000) and the games origin (:3001). Builds need the
games origin running to be played: http://127.0.0.1:3001/play.html?g=<buildId>.

On this PC it works on `typeplay_dev`, this PC's Postgres (`docs/environments.md`; `npm run dev` starts the server
first, `predev`), never the live database: the API, `npm run admin` and the Prisma CLI read the committed
`.env.development` before the root `.env`, and refuse a database that isn't on this PC. The live beta's database is
reached only with `npm run admin:live -w @typeplay/server -- <command>`.

On this PC (not in production) the server limits itself at start to 12 of the 16 cores at
below-normal priority (`packages/agent/tools/cpu.mjs`); the agent, Godot and the hidden browser
it starts inherit that.

## Env keys (root `.env`, git-ignored; names only)

- `DATABASE_URL` (transaction pooler, the app), `DIRECT_URL` (session pooler, migrations): the live values in `.env`;
  on this PC `.env.development` / `.env.autotest` set them to `typeplay_dev` / this PC's Postgres first (`src/env-files.ts`; each test run then sets its own database)
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (sign-in check; `docs/auth.md`)
- Optional: `PORT` (3002), `HOST` (127.0.0.1), `DATA_DIR` (`<repo>/data`), `GAMES_BUILDS_DIR`
  (`apps/games/builds`), `GODOT_VERSION` (4.7.2), `GODOT_EXE`, `MAX_RUNS` (3), `QUEUE_ALERT_MIN` (10) and `QUEUE_ALERT_EVERY_MIN` (60) (the line alert, "The build queue"), `RUN_TIMEOUT_MIN` (40; a new game whose core step is done by then is delivered without the later steps: `run.mjs --deadline`, `packages/agent/tools/time-left.mjs`),
  `QUEUE_WAIT_MIN` (30) and `QUEUE_FREE_DELAY_MIN` (10) ("The build queue"),
  `R2_GAMES_BUCKET` (typeplay-games), `BROWSER_EXE` (the check's hidden browser), `ASSET_LIBRARY`
  (the 3D model library's root; `/assets` in the runner)
- Who pays for the agent: `AGENT_AUTH` = `max` (default: the Claude Code login on this PC, Luka's Max)
  or `api` (needs `ANTHROPIC_API_KEY`; the key proxy adds it, see "Live mode"). `KEY_PROXY_HOST` /
  `KEY_PROXY_PORT` (127.0.0.1:8787) / `KEY_PROXY_URL` (what the agent is given); `ANTHROPIC_UPSTREAM` (tests)
- Where builds go: `GAMES_PUBLISH` = `folder` (default, `GAMES_BUILDS_DIR`) or `r2` (the typeplay-games
  bucket behind typeplay.dev; needs `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`)
- Live server only: `RUNNER_SOCKET` (runs go to the runner container, "Live mode"). The runner's own:
  `RUNNER_MAX_PROJECT_MB` (512: a game folder bigger than this after an agent job fails the job),
  `RUNNER_MAX_PROCS` (512: processes per job, `prlimit --nproc`), `TYPEPLAY_SERVER` (`1` in `compose.yaml`, handed to
  every job: the check's Godot and browser use the container's whole CPU cap instead of keeping a developer PC's 4 cores
  free, `packages/agent/tools/cpu.mjs`)
- The closed beta: `BETA_INVITE_ONLY` (on in production unless `0`, off on this PC unless `1`): section "The closed
  beta and feedback" below
- Dev only: `DEV_AUTH=1` (sign in as `Bearer dev:<email>`, user id `dev-<slug>`; the server refuses
  to start with it when `NODE_ENV=production`), `AGENT_FAKE=1` (fake runs, below), `TRUST_PROXY=1` (read the
  visitor's address from `CF-Connecting-IP` for the gallery's in-memory limits; always on in production), `FAKE_METER=1`
  (tests, with `AGENT_FAKE=1` and `AGENT_AUTH=api`: fake runs make their model call through the key proxy, below)
- Paddle: `PADDLE_ENV`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET` (+ `_PREVIOUS`), the five `PADDLE_PRICE_*`,
  `ADMIN_EMAILS`, `BILLING_JOBS`, `PADDLE_API_URL` (tests): section "Billing: Paddle" below
- Android export: `ANDROID_EXPORT`, `ANDROID_KEY_MASTER` (+ `_PREV`), `SIGNER_SOCKET`, `EXPORTS_DIR`, `MAX_ANDROID_BUILDS`,
  `ANDROID_BUILD_TIMEOUT_MIN`, `ANDROID_STORE`, `R2_EXPORTS_BUCKET`, `ANDROID_TOOLCHAIN`, `API_PUBLIC_URL`, and on this PC
  `JAVA_HOME`, `ANDROID_HOME`, `BUNDLETOOL_JAR`, `ANDROID_BUILD_TOOLS`, `GRADLE_SEED`, `ANDROID_ICONS`; `ANDROID_FAKE=1`
  (dev/tests; with it `ANDROID_LINK_SECONDS` shortens the phone link's life, and `ANDROID_STORE=r2` keeps the "bucket" in a
  folder): section "Android export" below
- The Google Play publish wizard: `PLAY_PRIVACY_PAGES` (`1`: the hosted privacy pages), `PLAY_PICTURES_TIMEOUT_MIN` (6),
  `SITE_URL` (the privacy page's address): section "The Google Play publish wizard" below
- iOS export and the App Store wizard: `IOS_EXPORT` (`1` everyone, `admins` ADMIN_EMAILS only, else off), `IOS_KEY_MASTER`
  (64 hex; `IOS_KEY_MASTER_PREV` while rotating), `IOS_BUILDER_REPO` / `IOS_BUILDER_REF`, `IOS_CERT_MAX` (3), and for
  dev/tests only `IOS_FAKE=1`, `IOS_FAKE_STEP_SECONDS`, `CODEMAGIC_API_URL`, `ASC_API_URL`: section "iOS export" below
- Windows export and the Steam guide: `WINDOWS_EXPORT` (`1` everyone, `admins` ADMIN_EMAILS only, else off),
  `WINDOWS_BUILD_TIMEOUT_MIN` (9), `WINDOWS_TEMPLATE`, and for dev/tests only `WINDOWS_FAKE=1`: section "Windows export and the Steam guide" below
- Notifications: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (the pair every push is signed with; both or neither),
  `VAPID_SUBJECT` (mailto:hello@typeplay.app), `PUSH_ALLOW_LOCAL=1` (tests only): section "Notifications" below
- The Anthropic spend stop: `HQ_ALERT_URL` (live: the hq-heartbeat container's internal path, set in `deploy/api/compose.yaml`;
  unset: the log only), `API_SPEND_ALERT_USD` (300), `SPEND_STATE_FILE` (`data/api-spend.json`): section "The Anthropic spend stop"

The game agent gets none of the `.env` keys (it runs shell commands) and never our API key: on this
PC it runs on the Claude Code login (Luka's Max); with `AGENT_AUTH=api` it gets the key proxy's
address and a token for that run only.

`GET /health` (no sign-in): `{ ok, runner, runs, agent, billing, android, ios, inviteOnly, push }`, 503 when the runner doesn't answer.
`npm run r2:check -w @typeplay/server` puts a throwaway build on R2, reads it back from
https://typeplay.dev and deletes it (passed 2026-10-17).

## Fake runs (`AGENT_FAKE=1`)

For the site's development and tests, so nobody burns the agent: progress lines over ~5 s, then a
version that plays the robot-runner demo pack with a drawn poster, reported like a two-step build
whose second step was rolled back: $0.14 of work in all (`costUsd`, kept for our accounting), $0.10
in the game the player gets (`chargeUsd`: 1.7 credits charged). A prompt containing `FAIL` fails
(charged 0) and, on an edit, leaves the folder as a failed run would (a commit of a half-done change
and an untracked `junk.txt`, which the reset must take away); `SLOW` publishes slowly (3 s), so a test
can land a Stop after the agent has finished; `LONG` takes ~45 s instead of ~5 (the screens shown while a first
build runs; `LONG:<n>`: n times ~5 s); on a new game on Fast, `CORE` hands its playable core over first ("A first build's
playable core" below; `SLOWCORE`, `COREONLY`, `LASTBAD`, `AFTERCORE:<n>`, `ICONFIRST` and `LOSTANSWER` beside it: the head of `src/runs/fake-agent.ts`;
without it a fake build has no core); `NOPOSTER` writes a picture that isn't a PNG, so the
build publishes without a poster; `FILL` on a change makes the game fill every screen (its `PLATFORM` word and window, as
the agent does when asked to make a game fit other screens too); a first build sets them for the request's platform, and
writes `GENRE` for a picked genre and `TAGS` for tags, as run.mjs does; a build that works brings nine fixed next-step ideas; with `FAKE_METER=1`, `METER:<n>` makes one Haiku call through the key proxy at the
start, whose (mock) answer reports `<n>` output tokens (with `HANG` it begins and never ends: a Stop cuts it); `REFUSED`
is the model's no; with Ask me first, `VAGUE` asks before the build (`LONGQ` the worst
case) and `ASKUSD:<n>` is that call's cost ("Questions before a build" below); `TUNE` on a new game writes a `tuning.json`
and a main scene that prints and draws its numbers ("The Tune panel" below). Real git commits, real builds, real ledger
entries.

Each database test run gets a database of its own, `typeplay_autotest_<script>_<id>` (`test/test-db.mjs` starts this
PC's Postgres if needed, makes it from this checkout's migrations and drops it when the run ends), and every API it
starts takes a port picked free for the run (`scripts/test-run.mjs`; `docs/environments.md` "The automated tests"). So
any number of runs, from any checkout, go at the same time, beside the live beta, `npm run dev` and the local site.

```
npm run test:e2e -w @typeplay/server          # 473 checks (2026-10-27); starts its own API with DEV_AUTH=1 AGENT_FAKE=1 (API_URL to use yours);
                                              # makes and deletes its own test users; the Supabase sign-in record check runs only where
                                              # the database is a Supabase project's (the online test environment, later); starts
                                              # a second API of its own for the run timeout and the interrupted-run recovery,
                                              # one with MAX_RUNS=1 for the build queue (and a restart of it),
                                              # one with TRUST_PROXY=1 for the gallery (several visitors, fresh limits),
                                              # one with BETA_INVITE_ONLY=1 for the closed beta, and one (with its key
                                              # proxy) with AGENT_AUTH=api FAKE_METER=1 and a mock Anthropic ("Security review 10-20")
npm run test:ledger -w @typeplay/server       # the ledger's arithmetic (53 checks, no database; after a build)
npm run test:queue -w @typeplay/server        # the build queue's order and rough waits (21 checks, no database; after a build)
npm run test:views -w @typeplay/server        # the game page's answer when a build ends while it is read (3 checks, no database; after a build)
npm run test:pictures -w @typeplay/server     # attached pictures: what is taken and refused, what is kept (no database; after a build)
npm run test:proxy -w @typeplay/server        # the key proxy's metering against a mock Anthropic (no key, no network); bodies too big or of too many JSON values, in a process with the live server's heap
npm run test:stop:e2e -w @typeplay/server     # what a Stop costs on a paid plan and on Free, through the key proxy with a mock Anthropic (starts its own APIs, ~40 s)
npm run test:playearly:e2e -w @typeplay/server # a first build's playable core: each way it can end, what it costs, a Stop, a deletion and a restart (its own APIs, ~3 min)
npm run test:firstday:e2e -w @typeplay/server # the Free plan's first day: 10, then 5; a closed account's email gets none; the $20 a day stops it too (its own API)
npm run test:billing -w @typeplay/server      # Paddle webhooks, inbox, handlers, admin and services against a stub (233 checks; starts its own APIs)
npm run test:android -w @typeplay/server      # Android export's pure parts: preset, names, crypto, manifest check, zip/ELF, the phone link, a Stop against the queue (133 checks, no database)
npm run test:android:e2e -w @typeplay/server  # Android export end to end with a fake job + signer, the icon route (a 1 MB icon included), a fake R2 bucket (96 checks; starts its own API)
npm run test:android:real -w @typeplay/server # the real Godot export, Gradle and signer on this PC: a real APK and AAB of one of our games (needs scripts/android-setup-win.mjs; "Android export")
npm run test:play -w @typeplay/server         # the Play wizard's pure parts: drafts, check, rating, steps, validator, the store icon (243 checks, no database)
npm run test:play:e2e -w @typeplay/server     # the Play wizard end to end with a fake pictures job (129 checks, a fake R2 bucket included; starts its own API)
npm run test:play:real -w @typeplay/server    # one real store pictures set of Rooftop Ninja on this PC (needs the Android toolchain; "The Google Play publish wizard")
```

## Account, game management, share pages (added 2026-10-18)

Routes (all in the contract's endpoint list, `packages/shared/src/index.ts`):

- `PATCH /projects/:id` `{ name?, shared? }`: rename (1-60 letters, one line) and share or unshare. A
  rename sticks: later builds keep it instead of the game agent's name (`Project.renamed`). Sharing
  needs a build. Neither moves the game up the list (`updatedAt` stays).
- `DELETE /projects/:id`: stops a running build first, then deletes the rows (messages, versions),
  the game folder, its published builds (`builds/<id>-v*`, only that game's own, so their links stop
  working) and its run logs. The credit ledger keeps its charges (the balance depends on them); the
  history then says "A game you deleted".
- `GET /projects/:id/download`: **410 `gone` for every user** since 2026-11-30 (Luka, 11-27: players take the APK and AAB,
  never the whole project; a stranger still gets 404). For support only, on the server:
  `npm run admin -w @typeplay/server -- game zip <projectId> [file]` writes the Godot project at its current version as
  `<name>.zip` (no `.git/`, `.godot/`, `export/`, agent log; symlinks and special files skipped; ≤ 5,000 files and
  256 MB), plus `README.txt` (open it in Godot 4.7; mentions `assets/CREDITS.md` when there is one).
  `src/games/download.ts`, `src/games/zip.ts` (no dependency).
- `GET /me/usage?cursor=&limit=`: the credit history, newest first, 25 a page (what, which game, the
  prompt that ran). `GET /me/export`: everything about the account as a JSON file.
- `DELETE /me` `{ confirm: "DELETE" }`: closes the account: every game as above, then the user row
  (its ledger goes with it, cascade), then the Supabase sign-in record (`DELETE FROM auth.users`, same
  database, so the API needs no Supabase secret key; tested on a throwaway Supabase user). What stays
  is a **tombstone** (`ClosedAccount`, `src/auth/tombstone.ts`): the old user id, so the account's
  still-valid sign-in tokens are refused for 2 hours across API restarts and a second tab can't bring
  it back as a new account; and the email scrambled (SHA-256 with a fixed salt, not reversible), so a
  sign-up with the same email within 90 days gets no Free credits again (the account works, with 0
  credits, and `GET /me` carries a `notice` saying why; the privacy policy says we keep it). Rows older
  than 90 days are removed at the next closing. No payment records are in our database yet (Paddle
  keeps invoices).
- `GET /public/games/:id` (no sign-in, `@Public()`): a shared, built game's name, build and poster;
  404 for private, unshared or missing (no difference). The share page `/play/<id>` reads it. Since 2026-11-20 also
  `listed`, `genre`, `listedAt` and `builtAt` ("The public gallery" below).
- `GET /estimate` takes `&effort=low|medium|high`: a new game about 0.9× and 1.25× the medium numbers, a change
  0.8× and 2× (measured in beta 1, `credits.ts`); the credit checks before a run use the same effort.
- **Posters:** `publishBuild()` also publishes the check's `export/screenshot-start.png` as
  `builds/<id>/poster.png` (only a real PNG, ≤ 8 MB, never after a rolled-back step);
  `Version.poster` says whether it did. Fake runs draw one (`fake-agent.ts`).
- **The Free plan's mark** (2026-10-20): `publishBuild()` writes `badge` into `game.json`: `true` when the game's owner
  is on Free as the build is published (`runs.service.ts` reads the owner's plan right before), `false` on a paid plan;
  `apps/games/play.html` shows "Made with TypePlay" for `true` only (`apps/games/README.md`). Builds are immutable, so a
  plan change rewrites no build: the next version follows the plan then, and **a restore reuses the old build, so it keeps
  that build's badge** (after an upgrade, restoring a version made on Free brings the mark back until the next change).
  Android builds never carry it. Tests: `test/e2e.mjs` "the Free plan's mark" (12 checks: a Free owner's build `true`,
  `admin plan medium` then the next build `false` and version 1 unchanged, restore 1 keeps `true` and restore 2 `false`,
  and Godot's import cache: a planted `.godot/` gone after a restore and after a failed run's reset, the folder clean).

Migration `20261018000000_share_rename_poster` (applied to the dev database 10-18). Dev only:
`CORS_ORIGINS=http://localhost:3010` lets a second test site call the API.

## The public gallery, play counts, reports (added 2026-10-18)

PLAN.md "Better than the competitors" #9 with #4's share pages. `src/gallery/` (`gallery.service.ts`, `limits.ts`,
`admin-gallery.ts`), the routes in `src/public.controller.ts`; the site's side: `apps/web/README.md` "The public gallery".

- `PATCH /projects/:id` `{ listed }`: shows a shared game in the public gallery (typeplay.app/explore) or not. 400 unless
  it is shared (or shared in the same request); `shared: false` sets `listed: false` too, and sharing again leaves it out.
  `listedAt` is the first time it went in and stays: going back in later doesn't move it up in New. Neither a listing nor
  an admin's hide moves the game up its maker's list (`updatedAt` stays).
- `GET /public/gallery?sort=popular|new|all&genre=&q=&cursor=&limit=` (no sign-in, `no-store`): listed, shared, not hidden
  games with a build; 24 a page (`limit` 1-48). Popular orders by plays in the last 7 UTC days (today included), then
  `listedAt`, then id; New by `listedAt`, id; All (2026-10-27) by the name in lower case, A to Z, then id. `genre` keeps one
  genre's games; `q` keeps names holding every one of its words (the first 5), anywhere and in any case (`ILIKE`, with `%`,
  `_` and `\` as plain letters; 60 letters at most, else 400). "Any case" is the database's: Latin letters always; other
  scripts (Ракета, ракета) only where its locale folds them, not on this PC's C-locale Postgres (the live one: not checked).
  Keyset cursors (base64url JSON of the last row's keys), so paging never repeats a game while the order holds; pass the
  same genre and q with them. Popular can move as people play (the site drops a game it already shows). A first page (no cursor) also says `total` (the games matching genre and q)
  and `genres` (the whole gallery's games per genre, a genre with none left out), two counts beside the page's query. A
  `GalleryGame` is id, name, orientation, platform, buildId, poster, plays (all time), playsWeek, genre and listedAt,
  nothing about the maker.
- **The genre** is the column `Project.genre` (enum `Genre`, 2026-10-27; migration `20261027000000_gallery_library`; platformer,
  shooter, arcade and adventure added the same day by `20261027180000_more_genres`, appended to the enum), copied
  from the game folder's `GENRE` file (run.mjs writes it; read as untrusted data: a plain file of at most 64 bytes, never a
  link or a pipe, a word that names a genre skill or nothing) after every build that makes a version and whenever the game
  goes into the gallery. Games listed before the column existed get theirs when the API starts (`backfillGenres`, logged
  "genres: N gallery game(s) filled in"). Search at scale: the name filter is a scan of the listed games, fine for
  thousands; past that, a `pg_trgm` index on `name` is the step.
- `POST /public/games/:id/play` (no sign-in, no body): the share page's frame said the game started. 204 for anything that
  looks like a game id (404 otherwise, before any work), counted or not; one upsert of `PlayCount` (game, UTC day, count)
  for a shared, built game. **Nothing about the visitor is stored.** The limits live in memory only (`limits.ts`, gone on
  a restart): one address counts at most 3 times an hour per game and 60 times an hour in all, and a game takes at most 120
  a minute whoever sends them (a backstop for addresses that can be made up: the runner reaches the API inside our own
  network, where it could set `CF-Connecting-IP`). An address is held only as an HMAC under a random secret made at start,
  and an IPv6 /64 counts as one. It comes from Cloudflare's `CF-Connecting-IP` on the live server (the firewall lets only
  Cloudflare in on 80/443), from the connection elsewhere (`TRUST_PROXY=1` for tests).
- `POST /public/games/:id/report` `{ reason, text? }` (no sign-in): 204; 400 for a reason other than
  `sexual | hate | copied | scam | other` or a line over 500 letters; 404 unless shared; 429 `too_many` (one report per
  game and address a day, 5 an hour from one address, in memory as above). The line is tidied to one line without control
  characters. `GameReport` keeps the game, the reason, the line and the time, nothing about the sender. **The third open
  report takes the game out of the gallery by itself** (`AUTO_HIDE_REPORTS`; `hiddenReason` "3 reports, waiting for a
  look", audited as `job:reports`); its share link keeps working. A game keeps at most 20 open reports
  (`MAX_OPEN_REPORTS`, 10-20): past that a report is thanked (204) and not stored, so made-up addresses can't fill the
  database. The API log has a line per stored report (`report on <id>: <reason>`); nothing else tells Luka yet.
- `ProjectSummary` gains `listed`, `galleryHidden` and `plays` (all time), `PublicGame` gains `plays`; the account export
  carries them.
- **In search** (2026-11-20, HQ's decision for parked row 13): a share page is in search only while its game is in the
  gallery. One definition decides it, `IN_GALLERY` in `gallery.service.ts` (listed, shared, `hiddenAt` null, `listedAt`
  set, a playing version): the gallery's pages and counts, the share page and the sitemap all use it.
  - `PublicGame.listed` (`GET /public/games/:id`, still `no-store`): in the gallery right now. True, the share page says
    `index` and gets its search title and structured data; false (shared by link only, or taken out by an admin or by
    reports), `noindex`. `PublicGame.genre`: the game's genre, as on a gallery card (null: none). `PublicGame.listedAt`:
    while it is in the gallery, when it first went in (null otherwise, so a link-only page says nothing of it);
    `PublicGame.builtAt`: when the version that plays now was made. The share page's structured data takes its
    published and modified dates from these two.
  - `GET /public/sitemap` (no sign-in) → `{ games: [{ id, updatedAt }] }`: every game in the gallery, newest first, at most
    50,000 (`SITEMAP_MAX`, one sitemap file's limit; past that the site needs a sitemap index). `updatedAt` is the later
    of when the version that plays now was made (a build, or a restore) and when the game went into the gallery (its
    page became public in search), the same date as the share page's `dateModified`; not `Project.updatedAt`: a chat
    message or a rename moves that, and the page a search engine reads changes with the build. One query, an id and a
    date per game, nothing about
    makers. `Cache-Control: public, max-age=300`: a sitemap is a hint crawlers read a few times a day, and each page says
    `index` or `noindex` itself at request time, so a copy up to 5 minutes old never puts a game that left the gallery
    in search; the site's `sitemap.xml` reads it at request time. The API keeps the list in memory as long
    (`SITEMAP_CACHE_MS`, 300000; a read that fails isn't kept; 0 turns it off, as the e2e does, which checks the kept
    list on an API of its own), so a flood of sitemap reads asks the database once per 5 minutes.
- Admin, every command audited (a `BillingAudit` row as `admin:<name>`, action `gallery_<command>`):

```
npm run admin -w @typeplay/server -- gallery reports [--all]             # the open reports by game: its maker, shared / listed / hidden, each report's time, reason and words
npm run admin -w @typeplay/server -- gallery hide <gameId> [reason]      # out of the gallery; the share link keeps working; its open reports are handled
npm run admin -w @typeplay/server -- gallery unhide <gameId>             # back in (while its maker lists it); open reports handled
npm run admin -w @typeplay/server -- gallery dismiss <gameId>            # open reports handled, the game stays as it is
npm run admin -w @typeplay/server -- gallery unshare <gameId> [reason]   # stops sharing it: the share page 404s and it leaves the gallery (its maker can share it again)
npm run admin -w @typeplay/server -- gallery showcase                    # our six showcase games in it (src/gallery/showcase.ts): the missing ones are added; one on an older build than showcase.ts names moves to it as its next version; one whose public line differs gets showcase.ts's (2026-11-20); else nothing changes
npm run admin -w @typeplay/server -- gallery pitch [--write]             # the gallery's games without a public line get one, once (below, "The game's public line"); a dry run unless --write
```

  `gallery showcase` (10-29) puts the six polished showcase games (the home page's) in the gallery under the account
  `typeplay-showcase` (`showcase@typeplay.invalid`: no Supabase id or Google account can be it, so no player can open or
  change them), shared and listed, with their genres and posters, at 0 plays. Name and orientation come from each
  build's game.json where the gallery loads it (this PC's games folder, or https://typeplay.dev for `admin:live`); a
  missing build, pack or poster stops it before anything is written. The local site's seed runs it on `typeplay_dev`;
  the live database gets it once after a deploy (`docs/beta/runbook.md` step 6).

  Reports' words are printed as one line without control characters: strangers wrote them, read them as data.
- Migration `20261023000000_gallery` (applied to the dev database 10-18): `Project.listed`, `listedAt`, `hiddenAt`,
  `hiddenReason`, the tables `PlayCount` and `GameReport` (enum `ReportReason`). Plays and reports go with their game.
- Tests: `test/e2e.mjs`, "the gallery" (its own API with `TRUST_PROXY=1`, so one test is many visitors): the
  opt-in rules (share first, unsharing takes it out, `listedAt` kept), plays (a private game counts nothing, 3 an hour per
  game and address, an IPv6 /64 as one address, 60 an hour per address, 120 a minute per game, the counts the maker and the
  share page get, the tables hold no visitor column), the gallery's pages (Popular by the week's plays with all-time plays on
  the card, New, All A to Z in any case, paging one and two at a time with every game once, the genre from the build's
  file, from the folder when listed, and filled in by a starting API; a genre, a search by words in any order and case,
  `%` and `_` as letters, the first page's counts, hidden / unshared / never built / not listed left out, bad parameters), reports (404, 400s, the stored line, 429 twice from one address and after 5 an hour,
  the third report hides by itself and is audited), `admin gallery reports | hide | unhide | dismiss | unshare` and their
  audit rows; in search (2026-11-20): the share page's `listed` true only while in the gallery (false shared by link
  only, hidden by an admin or by reports; 404 unshared and never built, as before), and the sitemap's list (exactly the
  gallery's games, id and date only, newest first, the playing version's date, `Cache-Control`; link-only, hidden,
  never built and unshared games left out).

## The game's public line (2026-11-20)

Every game has one public sentence about itself (the site calls it its **description**): what the player does and the
hook, 60-150 letters (aimed at 80-130), plain English. The share page shows it under the name and uses it as its
description, link preview and `VideoGame` description (`apps/web/README.md` "Share page").

- **Written by the build.** After every run that built the game (a new game or a change, `final.ok`), run.mjs's closing
  calls include one more (`packages/agent/tools/pitch.mjs`: Haiku 5.5 at low effort, one turn, no tools, `ISOLATED`),
  beside the player's message, the next-step ideas and the asset capture, so the build ends no later. Its inputs: the
  game's name (project.godot), GENRE, NOTES.md (its first 60 lines) and the line it has; **never** the prompt, the
  request history or the builder's reply (they hold the player's own words). It answers KEEP (the game didn't change in
  kind) or a new line, which a code check holds to the rules (one sentence, 60-150 letters, Latin letters, no links,
  @names, hashtags or emoji, nothing about how it was made, nothing personal, no hype words; a length-only fault is
  asked again once). A failed check or call keeps the old line (or none) and never fails the build. The line goes in the
  game folder's `PITCH`, inside the build's own commit (amended after the closing calls; the capture's
  `captured.json` is moved to the amended commit), so it goes with versions, forks and downloads. A failed build,
  questions and a size-check stop write none.
- **Read after the build** (`src/games/pitch.ts` `readPitch`, through `readGameFile`: a plain file inside the folder; a
  line that isn't 60-150 letters without links or @names is no line) into `Project.pitch` in `succeed()`, as GENRE is
  read. A restore leaves `pitch` and `ownerPitch` as they are (as it leaves the name); the next build reads the restored
  folder's PITCH.
- **The owner's own.** `PATCH /projects/:id { ownerPitch }`, the owner only (a member: 403 `owner_only`, "Only the
  game's owner can change its description."): a string is cleaned to one line (control characters out, spaces single)
  and must be 1-150 letters without links or @names (400 with the reason, said for the Share menu); `null` goes back to
  the AI's; the AI's own words sent back store null. Builds never touch it. `ProjectSummary` carries both (`pitch`,
  `ownerPitch`); `PublicGame.pitch` is the one shown, `ownerPitch ?? pitch` (null: none yet, the site says its genre's
  line). Migration `20261120000000_game_pitch`: the two nullable columns.
- **Its cost is in the build's charge** (`pitchCostUsd` in the run's record and `FinalRecord`, added to `sideUsd` like the
  next-step ideas): never a separate charge. Measured (PLAN.md package 9): ~$0.001 and ~8 s a call, beside the capture's
  35-60 s, so no wall-clock added.
- **The showcase games** have no player folder: their lines are in `src/gallery/showcase.ts` (written once by the same
  call from the NOTES.md of the folders their builds came from, on Luka's PC), set by `gallery showcase` when added,
  moved or when the line differs ("given their line"; `updatedAt` kept, so the gallery's order stays).
- **The games in the gallery before lines** get theirs once: `npm run admin -- gallery pitch` (a dry run: each game's line,
  its cost, calls and seconds, and the total) then `--write` (the database only, `UPDATE … WHERE pitch IS NULL`, so a
  line set meanwhile wins; `updatedAt` kept; the folder's PITCH comes with the game's next build). Listed, shared, not
  hidden, built, no line yet, not the showcase's; oldest in the gallery first; one audit row `gallery_pitch`. The same
  call as a build's, from each folder's NOTES.md, GENRE and project.godot read as text the safe way (nothing in a game
  folder is ever run); the call's Claude Code process starts in an empty folder of its own with only the system's
  variables and, on `AGENT_AUTH=api`, the API key.
  **On the live database it runs on the live server, in the api container** (the players' folders are real users' data
  and never come to this PC, `docs/environments.md`; `admin:live` from this PC refuses it), on our API key there:
  ```
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery pitch"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery pitch --write"
  ```
  The last line printed is the total, "(billed to our API key)". On this PC's test databases it uses the Claude Code
  login (the root .env's API key is kept out of the call).
- Tests: `test/e2e.mjs` "the game's public line" (a new build writes it, in the build's commit and charge; a change keeps
  or rewrites it; the owner's line, its 400s, 150 letters in any script; the AI's words typed back; a build with no line;
  a PITCH with a link is none; a restore), `test/members-e2e.mjs` (the member's 403 and what the member sees),
  `packages/agent/tests/pitch.mjs` (the call's rules without a model), `packages/agent/tests/pitch-eval.mjs` (the real
  call on real NOTES.md files, the private case too).

## The game's icon (2026-12-04)

Every game has one square app icon (Luka, 12-04: the home tiles read as shrunken screenshots; "we should make icons on
every game ... when someone builds a game ... changeable"). The method was picked by a test on every home and gallery game
(`docs/research/game-icons-2026-12-04/`: the sheet, the numbers, the pick): **code-made by the game itself**.

- **Made by the build.** After every run that built the game (`final.ok`), run.mjs's closing calls include the icon step
  (`packages/agent/tools/icon.mjs`), beside the player's message, the ideas, the public line and the capture: an isolated
  game-agent call (Haiku 5.5 at low effort; `ICON_MODEL` / `ICON_EFFORT` to change; file tools only, no Bash, 24 turns at
  most, `ISOLATED`) reads how the game draws its hero or key object and writes `res://icon/icon.tscn` + `icon/icon.gd`: that
  object big and centred on a filled background in the game's colours, readable at 48 px, no text. The scene is rendered
  once in the hidden browser (a copy of the game with `tools/icon-render.gd` as an autoload and an empty main scene: the
  game itself never runs; one browser at a time, `tools/web.mjs`) into a 1024x1024 PNG, which the call looks at once and
  may fix (a failed render gets one fix round with its errors). The picture's own check (`checkIcon`): 1024x1024, at most
  2 MB, not one colour, not 90% one flat colour. It goes in the game folder as `meta/ICON.png` (`meta/.gdignore`: Godot
  never imports it into the game), with the scene in `icon/`, **inside the build's own commit** (amended after the closing
  calls, the capture's stamp moved along, as PITCH). A failed call or render keeps the icon there was (or none), removes a
  scene that never rendered, and never fails the build.
- **When.** A new game gets one; a change keeps it, unless the change asks for a new icon ("make a new icon", "I don't like
  the icon": `wantsNewIcon`) or the game has none yet; a change that changes the look (colours, theme, style, night...:
  `wantsLookRender`) renders the existing scene again with no AI call (the scene draws with the game's own code). **An
  icon-only message** (`iconOnlyRequest`: "Make a new icon for this game.", which the game page's "New icon" action sends,
  or a short message asking only that) skips the builder: the check exports the game as it is, the icon step is the run,
  and its commit `icon: …` becomes the next version (the same game with its new icon; the one before stays restorable).
  A failed icon-only run says the game keeps its icon.
- **Its cost is in the build's charge** (`iconCostUsd` in the run's record and `FinalRecord`, added to `sideUsd`): never a
  separate charge. The "New icon" action is therefore charged like a small edit, by what the call cost (measured
  $0.004-0.03 on Haiku; see the research README). Wall time: a new icon starts as soon as the session that made the game
  is done (`startIcon`, on a snapshot of the folder) and runs beside the check, the polish step and the closing calls; at
  the end `finishIcon` copies its scene in and renders again only if a game file the scene names changed. Measured on a
  real Haiku new game: the build's end waited 0.2 s for it (research README "Wall time": with and without, both numbers).
- **Published with the build** (`publishBuild`): `meta/ICON.png` (a 1024x1024 PNG ≤ 2 MB, `games/icon.ts` `folderIcon`,
  read the safe way) as `builds/<buildId>/icon.png` (immutable, like the poster); `Version.icon` says it did. The check's
  picture of play (`export/screenshot-play.png`) goes beside it as `builds/<buildId>/play.png` (`Version.shot`), the
  gallery card's picture in the icons look. A restore copies both flags from the old version (it plays the old build).
- **The owner's own** (owner only; a member: 403 `owner_only`, "Only the game's owner can change its icon."):
  `PUT /projects/:id/icon` with the picture's bytes as the body (any Content-Type but JSON; `main.ts` reads it raw like
  `/attachments`, up to its 10 MB) or JSON `{ png }` (base64 or a data: URL, which the 1.5 MB JSON limit keeps to ~1.1 MB
  pictures; over it, 413 "That picture is too big: 8 MB at most."); PNG, JPEG or WebP, ≥ 256 px, ≤ 8 MB: turned upright, cut to the
  square with the most going on (sharp's attention crop), made 1024x1024 PNG with every metadata block dropped (at most 1 MB, so the Android and Play icons can use it: a photo over it is
  saved in 256 dithered colours), published
  as `builds/icons/<projectId>-<sha256:12>.png` (a new name per picture) and kept as `Project.ownerIcon` (the path) and
  `ownerIconPng` (the bytes, for the Android and Play icons); the one before is taken down. `DELETE /projects/:id/icon`
  goes back to the build's. Builds never touch it; deleting the game takes its file down. Answers the `ProjectSummary`.
- **One icon feeds everything**: `ProjectSummary.icon` / `PublicGame.icon` / `GalleryGame.icon` = the owner's path, else
  `builds/<buildId>/icon.png` of the playing build, else null (the site keeps its picture as before); `ownIcon` on the
  summary. The site: the gallery card and the home tile (in the icons look, below), the share page's favicon and
  apple-touch-icon (always; its link preview stays its picture) and the small icon beside its name (icons look). Android:
  the launcher icon's source order is the app's own uploaded PNG > the owner's icon > `meta/ICON.png` > the published
  `icon.png` > today's start screen > poster (`AndroidService.iconFor`; a game icon counts as `own`: no start-screen
  warning, and the feature graphic carries it). The Play wizard's 512 store icon comes from the same source.
- **The site's icons look is built beside the current one** (`apps/web/src/lib/look.ts`): off unless
  `NEXT_PUBLIC_GAME_ICONS=1`; on any page `?look=icons` or `?look=classic` switches it without a rebuild (kept in the
  cookie `tp_look`). Luka picks (docs/parked.md).
- **Existing games, once.** The home and showcase games: their icons were made on Luka's PC by the same step (the method
  test's Haiku icons): the home tiles' 240 px copies are committed (`apps/web/public/games/icons/`), and each showcase build
  folder got `icon.png` + `play.png` (`apps/games/builds/` is git-ignored: the files live on Luka's PC, and
  `node deploy/deploy.mjs games` uploads them; the 1024 originals are also in `data/icon-sheet/<game>/`); `gallery showcase` then marks their versions (`Version.icon`/`shot`, "given
  their icon"). **The testers' gallery games**: `admin gallery icons` (a dry run: the gallery's games with no build icon and
  no owner icon, not ours) then `--write`, which queues TypePlay's own change (`admin run`, free for the player, ours)
  "Make a new icon for this game." per game: an icon-only run on the runner, its next version. It must run on the live
  server (the players' folders never come to this PC), after the deploy that ships this:
  ```
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery icons"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery icons --write"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js run status"
  ```
- **Two more store games of ours: Almost a Wheel and Splitpress (2026-12-26, HQ job typeplay-own-games).** `showwheel`
  (almost-a-wheel-v1) and `showpress` (splitpress-v1) follow `showblackhole`: `staysOurs`, a single-threaded web export
  on engine 4.7.2 (in each game's repo: its "Web" preset, `--export-release Web <dir>/index.html`; only the
  `index.pck` is ours to publish), the store icon as icon.png, play.png from a store picture, poster.png the first
  screen. On the web they have no ads and no purchases: an ad's reward is free or its button is gone (the games'
  `web.gd`). TypePlay's agent didn't build them, so their page, link preview and share text say "By the makers of
  TypePlay" (`apps/web/src/content/ours.ts`), and `added` dates them on their own day. **Live, in order:** `games` (dry
  run first), `api`, `gallery showcase` (below), `site`. **Way back:** `... node dist/admin.js gallery hide showwheel`
  (and `showpress`) takes it off the gallery at once, `unhide` brings it back; its link works on until `gallery unshare`,
  which only a database write undoes. The code: the rollback images (`deploy/README.md`). A new build of either: folder `-v2`, then its `build` and a `label` in the list.
- **The fifteen showcase games and Luka's account (2026-12-10, HQ job typeplay-icons-round3).** `showcase-list.ts` names
  15: the six, then the home page's other eight (`showrobot` robot-runner-v2, `showfruit` fruit-match-v2, `showtown`
  town-driver-v2, `shownight` night-runner-v2, `showfruitnight` fruit-match-night-v2, `showdash` desert-dash-v2, `showbox`
  box-push-v2, `showcar` little-car-v2) and `showblackhole` (black-hole-galaxy-v1: Black Hole Galaxy's web export from
  `games/BlackHoleGalaxy-godot`, single-threaded, engine 4.7.2, its store icon as icon.png). Each build folder has
  game.json, index.pck, poster.png, icon.png (1024: the 12-04 Haiku icon from `data/icon-sheet/<game>/a-haiku.png`, the
  one the home tile shows; Little Car's new one) and play.png (`packages/agent/tools/card-shot.mjs` on the check pictures
  of the folder the build came from). Ids are never 10 letters (players' random ids are), so none can collide.
  **`admin gallery own <email> [--from <dir>] [--write]`** (`src/gallery/showcase-own.ts`) makes every showcase game but
  Black Hole Galaxy (`staysOurs`: a store game with its own repo, its plugins and its release process; a second copy as a
  TypePlay folder would split its source, and it is far over the agent's small-project budget) a project of the account
  with that sign-in email: the owner and the playing version's commit change, nothing else (share page, plays, line,
  listing, home page). The gallery and share pages name no maker, so to visitors they stay TypePlay's. Its folder arrives
  as a git bundle: `node deploy/deploy.mjs showcase-src [--dry]` bundles each game's source folder (game.json "source",
  committed files only) into `data/showcase-src/` and uploads them to the API's `/data/showcase-src`; the command clones
  each into `<DATA_DIR>/projects/<id>`. All or none; a dry run by default (killed between the clones and the
  transaction, it leaves the cloned folders and a rerun stops at "a project folder is there already": remove
  `<DATA_DIR>/projects/<id>` for those ids, then rerun). The playing version is marked with the folder's HEAD, which for
  showtown, showcar and show3d is one commit newer than the live build (the 11-07 light helper): Luka's first edit ships
  that change too. Afterwards `gallery showcase` leaves a moved
  game's builds, line and listing to its owner (only its icon on our build is still marked), and the stats and the icon
  and line backfills skip the showcase ids whoever owns them; restoring a version from before the folder says so (400).
  Tested in the e2e's showcase checks. **Production, in order** (each needs Luka's go; dry runs of 12-10 below):
  ```
  node deploy/deploy.mjs games          # dry run (games --dry): 22 files: the 9 new builds' game.json/index.pck/poster/icon/play, little-car-v2 icon+play, show-3d-polished-v3/icon.png (part A's)
  node deploy/deploy.mjs api            # the code above; no dry run: its proof is the local build and the full e2e
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery showcase"   # no dry-run mode: the local site's run added the nine (15 on localhost)
  node deploy/deploy.mjs showcase-src   # dry run (--dry): 14 bundles, 0.6 MB
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery own <Luka's sign-in email>"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery own <Luka's sign-in email> --write"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery icons"
  node deploy/deploy.mjs api-ssh "cd /opt/typeplay-api && docker compose exec -T -w /app/apps/server -e ADMIN_NAME=hq api node dist/admin.js gallery icons --write"
  ```
  `gallery icons` read on live 12-10 (read-only): 12 players' games would get an icon (Shape Escape, Mosquito Night, Buzz
  Bite, Scrap Siege, Dead Haul, Sparkle Cleaners, Tank City, Deep Gods, Fish for Nefi, Laser Cats, Rock Haul, Beaver
  Valley); each icon run also runs the check, so its version gets a play picture (run.mjs `writeCard`, publish.ts
  `shotOf`). Last, `node deploy/deploy.mjs site` for the sharp icon serving (fcb1fd5, 8243b91, fc510a6) and the icons look
  for every visitor (`NEXT_PUBLIC_GAME_ICONS: "1"` in `deploy/server/compose.yaml`, an ARG in its Dockerfile). **Shipped
  2026-12-10** (HQ job typeplay-icons-ship, Luka's go), every step in this order: 9 added (27 games in the gallery), 14
  moved to Luka's account, 12 players' icon runs queued; the images before it stay on the servers as
  `typeplay-api:rollback-20261210` and `typeplay-web:rollback-20261210`. **An icon-only run fails the check on a game
  with no `tuning.json`** (made before the Tune panel, 11-22: `tools/tuning-check.mjs` "[tuning] no tuning.json"), since
  that run never edits the game; it rolled back, the game kept its version, nothing charged (all 12 players' games,
  12-10). Fixed the same day: run.mjs runs an icon-only run's check with `--icon-only`, which leaves out only that one
  error (every other check error still fails it); the 12 were queued again after the `api` deploy. Sky Hopper's `show-3d-polished-v3/icon.png` is replaced under
  the same name and typeplay.dev sends builds with `max-age=31536000, immutable` (Cloudflare doesn't cache them,
  `cf-cache-status: DYNAMIC`, read 12-10): no live page showed that file before (the gallery's versions had no icon, the
  home tile is the site's own file), so no browser holds the old one; a later replacement of a published build's file
  goes under a new build name instead.
- Migration `20261204100000_game_icon`: `Version.icon`, `Version.shot`, `Project.ownerIcon`, `Project.ownerIconPng`.
- Tests: `test/e2e.mjs` "the game's icon" (a new build's 1024 PNG in its commit, published, in the charge; a change keeps it;
  a new one when asked; the share page and the gallery card; the owner's upload with EXIF made a clean 1024 PNG, builds
  leave it, its 400s, back to the build's with the file taken down, someone else's game 404; a build without one; a
  restore), `test/members-e2e.mjs` (the member's 403), `test/android-e2e.mjs` (the icon route gives the game's icon before
  the start screen), `packages/agent/tests/icon.mjs` (the step's rules without a model: 48 checks); the real call:
  `docs/research/game-icons-2026-12-04/sheet.mjs` (every home game, Haiku and Sonnet).

## The Tune panel (2026-11-22)

A game's tunable numbers (speed, gravity, lives…) live in its folder's `tuning.json`, which the game agent writes and the
game reads through `lib/tuning.gd`; `packages/agent/tools/tuning.mjs` holds the file's rules. The site shows them as
sliders. Trying numbers costs nothing here: the site reloads the game frame with `play.html?…&tune=` (`apps/games/README.md`).
Keeping them is a new version made with **no AI, no credits, no ledger row and no chat message**.

- `GET /projects/:id/tuning` → `TuningView` (anyone in the game; 404 for anyone else). `tunables: []` when the game has no
  valid `tuning.json` (older games get one with their next AI change); `version: null` before the first build. While a
  build or a save changes the folder it answers from the numbers it last read of the current version, or 409 `busy`.
- `PUT /projects/:id/tuning` `{ values: { name: number } }` → `TuneResult` (owner and members; 404 for anyone else). The
  body is checked before anything runs: an object of at most 12 names by the file's rule with finite numbers (400
  `bad_request` otherwise, and for a name the game lacks). Numbers are clamped to min..max and snapped to the step. No
  number changed: 200, no version. A build, restore, Android build, a build waiting in line or another save of the game:
  409 `busy` (registry purpose `tune`; the game's status stays `idle`, as for a restore, and the download waits for it).
- **A save** (`src/projects/tuning.service.ts`): the project is marked `dirty`, then `tools/tuning.mjs apply --values
  <json>` runs in the game folder (on this PC as a child process; on the live server as the runner's **`tune` job**, as the
  job's own user, since the folder and its `.git` are the agent's; args exactly `--values <json>`, at most 2 KB, 12 names,
  finite numbers, written out again before they reach the command line). It writes `tuning.json` and the NOTES.md block and
  commits "Tuned: Gravity 1800 (was 2600)". Then `exportWeb` (the runner's `export` job live), `publishBuild` as
  `<id>-v<n>` (the Free mark by the owner's plan now; the version before's poster), one transaction for the `Version`
  (label from the CLI) and `currentVersion` (dirty cleared), the version before's Assets list under the new build id,
  `trimExport`. Any failure: the half-published build taken down, the folder back at the current version, 500
  `server_error` "Your numbers couldn't be kept this time, so the game is unchanged." A server stopped mid-save leaves the
  game dirty: the next run, download or save settles the folder first. No event goes to other tabs (as for a restore).
- The Android builds and the download build from the version's commit, so they carry the kept numbers; Restore of an
  earlier version brings its `tuning.json` back.
- Measured on this PC (`npm run test:tuning:e2e`, the fake agent's TUNE game, 11-22): a save takes ~20-28 s, nearly all of
  it Godot: the import step and the export are one editor start each (~10-15 s apiece on this PC at below-normal priority,
  even for a tiny game with its import cache warm). The numbers being tried play at once in the frame meanwhile.
- Tests: `node packages/agent/tools/cpu.mjs npm run test:tuning:e2e -w @typeplay/server` (`-- --android` adds a real APK
  of the tuned game, unzipped for its `tuning.json`); the runner's `tune` job as root on Linux: `test/runner-tune.mjs`
  (WSL, its header says how).

## The closed beta and feedback (beta 1, added 2026-10-19)

PLAN.md package 6: 5-10 testers, free, invite only, credits by hand. Go-live and beta day step by step:
`docs/beta/runbook.md`; the invitation: `docs/beta/invite.md`. The site's side: `apps/web/README.md` "Beta 1".

- **Invite only** (`src/beta/invites.ts`): with `BETA_INVITE_ONLY` on (production's default; `"1"` in
  `deploy/api/compose.yaml`, `0` opens the app to everyone; off on this PC unless `1`), the sign-in check
  (`auth.service.ts` `userFromToken`) asks the `Invite` table after the token is verified and **before** the user row is
  made: an email that isn't invited is **403 `invite_only`** on every signed-in route, `GET /me` included (the site shows
  its closed-beta page on that code), and no user row or Free credits exist for it. `ADMIN_EMAILS` always get in, so Luka
  can't lock himself out. The check runs on every request, so removing an invite locks the account out at once (its
  games and credits stay; an open live-updates stream keeps going until it reconnects). An email is matched lower-cased,
  and for Gmail without its dots and a +tag (`inviteMatch`: Gmail ignores both, so "Luka.L+beta@Gmail.com" lets in
  `lukal@gmail.com`). The invite's first use is noted (`usedAt`). Public routes (`/public/*`, the Paddle webhook, the
  phone links, `/health`) don't sign in, so they are unaffected. `/health` says `inviteOnly`.
- **Beta codes** (Luka, 2026-10-24; `src/beta/codes.ts`, `codes.controller.ts`): six digits a tester types on the
  closed-beta page instead of being invited by address. `POST /beta/code { code }` is the one route an email that isn't
  invited may call: the guard verifies the token and passes only the identity (`@IdentityOnly()` in `auth.guard.ts`, no
  user row; the e2e pins that it is on this route and the waitlist's alone). Spaces and dashes are ignored; not six digits is 400. A right
  code, in one transaction that raises `used` only while `used < uses`, records the use (`BetaCodeUse`, one per code and
  email) and writes an `Invite` with the code; then the account is made as at any first sign-in (the Free plan's 20) and
  the code's credits are added as an `admin` bucket (spent last, never expires; "Beta code" in the credit history; a
  `beta_code` audit row). A request that fails between the two is finished by the account's next code check. Answers:
  200 `{ credits }` (0 when the account was already in: admins, invited emails, the beta off); **403 `code_wrong`** for
  a wrong or removed code ("N tries left this hour"), a used-up one, or a code this account used already (after
  `invite remove`, a code doesn't let the same account back in); **429 `too_many`** after **5 wrong codes an hour per
  email** (`BETA_CODE_TRIES_PER_HOUR`) and **50 an hour in all** (`BETA_CODE_TRIES_PER_HOUR_ALL`, so six digits can't be
  guessed from many accounts either; then the code box waits for the hour, for everyone; `invite add` still works).
  Wrong tries are kept a day (`BetaCodeTry`).
- **The waitlist** (2026-11-19; `src/beta/waitlist.ts`, `waitlist.controller.ts`; beta 1's findings: 14 of 22 Google
  sign-ins stopped at the closed-beta page, which had no way to ask in): `GET`, `POST` and `DELETE /beta/waitlist`
  (`@IdentityOnly()` like the code's route: no user row) read, join and leave the list of people to tell when TypePlay
  opens to everyone, each answering `WaitlistState`. One `WaitlistEntry` per email, keyed by `inviteMatch` (every
  spelling of one Gmail address is one row), with the address as signed in and when they asked; joining again keeps the
  first ask, leaving again is the same. **400 `bad_request`** for an email that gets in already (invited, an admin, the
  closed beta off); **429 `too_many`** past **10 joins and leaves an hour per email** (`WAITLIST_CHANGES_PER_HOUR`, in
  this process's memory like the gallery's limits). A right beta code (in its transaction) and `invite add` take the
  row away. When the app opens to everyone the list is told and emptied (`docs/beta/runbook.md`). Migration
  `20261119000000_waitlist` (applied to the dev database 11-19).
- **What stays outside our tables:** an uninvited Google sign-in still leaves Supabase's own sign-in record
  (`auth.users`: email, name, picture), as any sign-in does; our database keeps nothing else about it, unless they ask to
  be told when TypePlay opens (the waitlist: the address and the day).
- **`POST /feedback`** (`src/feedback/`, the contract's `FeedbackBody`): what happened (required) and what they expected
  (optional), up to 4,000 letters each with line breaks kept and other control characters dropped; the site's path it
  came from (no query string); the browser from the request's User-Agent (400 characters); and, when the tester ticks it,
  their own game (404 for anyone else's), one of its messages (400 otherwise) and the version playing then (`versionN`,
  `buildId`). 201 `{ id }` (10 letters and digits); **10 a day per user** (24 hours; then 429 `too_many`, said plainly).
  The log says only that a note came (`feedback <id> from <user> about <game>`), never its words. A note goes with its
  account (cascade) and loses its game when the game is deleted (the words stay); `GET /me/export` carries them.
- Admin, audited like the rest (a `BillingAudit` row as `admin:<name>`; the invite commands store the address only as
  the tombstone's salted hash of its matched form, so the audit keeps no address after a removal):

```
npm run admin -w @typeplay/server -- invite add <email> [note]     # on the list ("already invited" for another spelling; a note replaces the old one)
npm run admin -w @typeplay/server -- invite list                   # every invite: sent, the first sign-in, the account it lets in (its plan and credits), the note
npm run admin -w @typeplay/server -- invite remove <email>         # off the list: the account stays but gets 403 invite_only until invited again
npm run admin -w @typeplay/server -- code add [123456] [--uses 20] [--credits 50] [note]   # a beta code (random six digits when none is given)
npm run admin -w @typeplay/server -- code list                     # each code: used of uses, credits, made, works / used up / removed, the accounts it let in
npm run admin -w @typeplay/server -- code remove <code>            # it stops working; the accounts it let in stay (invite remove takes one out)
npm run admin -w @typeplay/server -- waitlist list                 # who asked to be told when TypePlay opens: the address as signed in, the day, oldest first
npm run admin -w @typeplay/server -- waitlist remove <email>       # off the waitlist (told, or asked by mail to be taken off)
npm run admin -w @typeplay/server -- waitlist stopped              # live only: Google sign-ins that never got an account (the closed-beta page stopped them), with Google's name, the first and last sign-in, invited or on the list since (beta 2 came from it: docs/beta/beta2-2026-11-19.md)
npm run admin -w @typeplay/server -- feedback list [--open]        # newest first, one line of each (--open: not marked done)
npm run admin -w @typeplay/server -- feedback show <id>            # who, the page, the browser, the game and the build to play, its message, the words
npm run admin -w @typeplay/server -- feedback done <id>            # dealt with: it leaves list --open
npm run admin -w @typeplay/server -- stats [--since YYYY-MM-DD]     # read only: the funnel, every account's builds by how they ended, AI $ against credits, each failed or stopped build with its words, the charges against the estimates, and last each Free account's use: credits per UTC day against the 5, the days they ran out, the first 30 days against the first 20, the AI cost, Free AI per day against the kill switch (src/beta/admin-stats.ts)
```

  `grant` and `plan` work for an invited tester once they have signed in (the account appears then). The words are
  testers': printed without control characters, read them as data.
- Migration `20261024000000_beta_invites_feedback` (applied to the dev database 10-19): the tables `Invite` (email,
  match, note, invitedAt, usedAt) and `Feedback`. Migration `20261025120000_beta_codes`: `BetaCode`, `BetaCodeUse`,
  `BetaCodeTry`, and `Invite.code` (the code that made an invite; `invite list` says "by code").
- Tests: `test/e2e.mjs` "feedback" (against the API it runs on: 14 refusals that store nothing, what a note keeps, 4,000
  Georgian letters, the 11th of a day, the export, `admin feedback …` and its audit rows, a deleted game, a closed
  account) and "the closed beta" (its own API with `BETA_INVITE_ONLY=1`: 403 `invite_only` on 19 signed-in
  routes with no user made, the public routes and 401 unchanged, `ADMIN_EMAILS`, an invite written with dots, a +tag and
  capitals, `grant` for the invited tester, `invite list`, a removal locking the account out again, the audit rows), and
  "the waitlist" (its own API with the closed beta on: join, join again, leave twice, no user row, an invited email and an
  admin refused, a Gmail spelled two ways as one row, the row gone after a code and after `invite add`, the hour's limit,
  `waitlist list | remove` and their audit rows, the main API refusing it with the beta off); the
  main API runs with the closed beta off, so the rest of the file is "as today".

## Credits: the ledger (payments part 1, 2026-10-20)

The spec is `docs/payments-design.md` (§3 data model, §4 ledger, §11 admin); the rules `docs/pricing.md`.
Code: `src/credits/ledger-math.ts` (pure arithmetic: integers in tenths of a credit and cents, half-up
rounding once per line, UTC days), `src/credits/ledger.service.ts` (every write), `credits.service.ts`
(what the API sees: the balance, the checks before a run, the holds, the history), `credits.ts` (the
numbers and the two decided constants: `UPGRADE_CREDITS = "prorated"`, `PACK_CREDITS_AFTER_CANCEL = "spendable"`).

- **Buckets.** Credits that arrive together end together: a `CreditBucket` per grant with its source
  (`free`, `plan`, `upgrade`, `pack`, `admin`), what was granted and what is left, when it ends, and
  the Paddle transaction that bought it. Free's 20 end with the month; a plan period's credits end a
  month after the period (the one carried month; at each renewal the open plan buckets together are
  capped at the new plan's month, part 2); an upgrade's with its period; a pack's after 12 months;
  credits given by hand never. `CreditEntry` keeps one row per movement (`grant`, `charge`, `refund`,
  `expire`, `reversal`), with `tenths` as the exact figure next to the old `amount`.
- **Spend order** (`charge()`): free → plan and upgrade, oldest first → packs → admin. One `charge`
  row per message (note `<new|edit> on <model>`, which the history turns into "New game on Fast");
  its split over buckets is in `CreditAllocation`. A run whose charge passes what is left (the check
  before it used the low estimate) goes into **debt** (`User.debtTenths`, a null-bucket allocation):
  the balance shows the minus, nothing starts, and the next grant settles it first.
  `available` = the open, unfrozen buckets' remaining − debt; a bucket is frozen while a refund of it
  is pending at Paddle (part 2).
- **One lock per user.** Every ledger write is one Prisma interactive transaction that first runs
  `SELECT id FROM "User" WHERE id = $1 FOR UPDATE` (`LedgerService.lock`); `runs.service` takes that
  lock inside its own transaction, so the version, the message, the project and the charge commit
  together. Lock order everywhere: the user first.
- **`settle(user)`** runs at the top of every balance read, charge, grant, history, export and admin
  command when `User.nextSettleAt` has passed (a read with nothing due takes no lock, so `GET /me`
  polling stays read-only), and a 10-minute sweep (`BILLING_JOBS=0` turns it off) catches users who
  never come back. It ends due buckets (one `expire` row each: "Free credits ended", "Credits from
  October ended", "Pack credits ended"), gives Free users the month's 20 once their cycle
  (`freeCycleEndsAt`) has passed, at most one free grant a month per user (so cancel-and-return can't
  farm it; an account without the signup credits still gets its first 20 a month on), drops a
  `past_due` plan to Free a day after `periodEndsAt` (plan credits end, packs stay, `BillingAudit`
  "plan_lapsed"), and recomputes `nextSettleAt`.
- **Kill switch** (`credits.service` `assertCanRun`): each agent message stores the plan the run
  started on (`Message.plan`); once Free runs have cost `FREE_DAILY_AI_USD` ($20 of AI at list price,
  before VAT, failed runs included) since 00:00 UTC, every Free run answers 402 `free_paused` until
  midnight. Paid plans are not affected. A run counts what the agent reported, or what the key proxy metered when that
  is more (`aiSpentUsd`, 10-20: a Stop, a timeout or a crash reports $0, the meter doesn't). The day's number lives in
  `FreeSpend` (one row per UTC day,
  added to by `runs.service` when a Free run ends, never lowered; migration `20261022000000_free_spend`,
  2026-10-22): `Message` rows go with their game when it is deleted, so a sum over them would forget
  what a deleted game cost. One account's part that charged nothing (stopped, timed out, failed; not what our server
  broke) is held in `FreeFailedSpend`: past `FREE_DAILY_FAILED_USD` ($1.00) its next build answers 402
  `free_failed_limit` until midnight, so one account can't close Free for everyone. The tests take their own Free builds out of it again when they clean up.
- **Holds** are unchanged: a run holds its estimate's high in memory until its charge or failure is
  written; `assertCanRun` subtracts a user's holds for its own check only.
- **`GET /me`** adds `credits.expiring` ("12 credits end on 3 Nov": the spendable buckets ending on
  the earliest day); `LedgerService.parts()` gives part 3's `credits.parts` for the billing page.
- **Invariants** (`admin audit`, run by the e2e after every ledger step): per user Σ `CreditEntry.tenths`
  = Σ open buckets' remaining − debt, and the debt = Σ null-bucket allocations; per charge Σ allocations
  = −charge; per bucket remaining = granted − allocations − expiries − reversals ≥ 0, and its grant
  rows = granted; one reversal per Paddle adjustment; `refundedCents ≤ paidCents`; stored events carry their own id.
- The migration `20261020000000_billing` (applied to the dev database 10-20) adds the enums and the
  tables, then backfills in plpgsql: every existing grant became a bucket ("Free plan" → `free`
  ending a month after it came; by hand → `admin`), every charge was allocated in spend order, Free
  users got `freeCycleEndsAt = createdAt + 1 month`. Nothing was renamed; `CreditEntry.amount` stays.
- **Tables ready for parts 2 and 3**, empty today: `Payment` (one per `txn_`, kept with `userId = null`
  after an account closes), `CheckoutSession` (the tick box's version and time), `Adjustment`,
  `Refund`, `PaddleEvent` (stored before processing; the payload never changes), `BillingAudit` (every
  admin command, the settle job's lapses; later webhooks and users), and on `User` the Paddle ids,
  subscription status and dates, `pendingPlan`, `billingFlag`, `paymentMethod`. `LedgerService` already
  has `reverseIn` (one reversal per `adj_`, unique) and `capCarryOverIn` for the webhooks.
- **Part 2 (below, "Billing") fills them**: the webhooks grant with `grantIn` (`source: "plan" | "upgrade" |
  "pack"`, `paymentId`), renewals `capCarryOverIn` first, refunds and chargebacks `reverseIn`. Part 3: `GET /billing`
  and the checkout, plan-change, cancel and portal endpoints (§9) and the `/billing` screens (§8); their
  services are in `src/billing/billing.service.ts` already.

## Billing: Paddle (payments part 2, 2026-10-20)

The spec is `docs/payments-design.md` §5-7 and §10-12; the facts `docs/research/paddle-2026.md`. Code in
`src/billing/`: `paddle.client.ts` (fetch with `Bearer` + `Paddle-Version: 1`, 10 s per call, a GET tried three
times, a POST or PATCH once: Paddle has no idempotency keys, so the caller lists or gets first; no SDK),
`paddle.signature.ts` (the webhook check), `paddle.service.ts` (the mode, the catalog cross-check),
`webhooks.controller.ts` + `inbox.service.ts` (store, answer, then apply), `handlers.ts` (what each event does),
`billing.service.ts` (what the endpoints, the admin and the account close need from Paddle).

**Env keys** (root `.env` on this PC; `api.env` + `deploy/api/compose.yaml` live; names only): `PADDLE_ENV`
(`sandbox` | `live`; unset = billing off), `PADDLE_API_KEY` (`pdl_sdbx_apikey_…` / `pdl_live_apikey_…`, must match
the env), `PADDLE_WEBHOOK_SECRET` (the notification destination's `pdl_ntfset_…`), `PADDLE_WEBHOOK_SECRET_PREVIOUS`
(the old destination's secret while a rotation is going: a rotation = a second destination, two secrets),
`PADDLE_PRICE_MEDIUM|HIGH|ULTRA|ULTRAPLUS|PACK` (from the catalog script), `ADMIN_EMAILS` (sandbox billing on the
live site is only for them; on this PC everyone), `PADDLE_API_URL` (tests only: the stub), `BILLING_JOBS=0` (no
timers: the settle sweep, the inbox's 30-second loop, the 5-minute refund lookup). The web's `NEXT_PUBLIC_PADDLE_ENV`
and `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` are build args in `deploy/server/compose.yaml` (part 3 uses them).
`ENV_FILE_KEYS` keeps every one of them out of the game agent.

**Guards** (`env.ts` `assertPaddleConfig`, part of `assertSafeConfig`): a key without `PADDLE_ENV`, or whose prefix
doesn't match it, refuses to start; with a key all five price ids are required; production refuses `PADDLE_API_URL`
and a live key without a webhook secret. No key → mode `off`: `Me.billing.mode = "off"`, `/billing/*` (part 3) and
the webhook answer 503 `billing_off`. **At start** the API fetches the five prices (`GET /prices/{id}`) and compares
each with `credits.ts` (amount, USD, monthly or one-time, `custom_data.credits` and `plan`/`pack`, `tax_mode`
external): a mismatch refuses to start and says which; Paddle not answering leaves billing "not ready" (`/health`
`billing.ready`, every billing call 503 `billing_off`; `GET /billing` and `GET /me` still answer from our rows) until a
retry every 5 minutes, or the next billing call (at most one try per 10 s), gets through. A key Paddle refuses (401,
or 403 for a key that expired, was revoked or lacks a permission; 2026-10-22) is the same "not ready", never a crash:
the API starts, logs an ERROR, and `/health` carries `billing.problem` ("the key was refused (403 forbidden): check
PADDLE_API_KEY, its permissions and its expiry") until a key that works is in `.env` and the API restarted.

**Catalog**: `npm run paddle:catalog -w @typeplay/server -- --env sandbox|live [--tax-category saas|standard]`
(`scripts/paddle-catalog.ts`): the five products (Medium, High, Ultra, Ultra+, Credit pack; `custom_data.typeplay`
names them) and their USD prices ($20/$50/$100/$200 monthly, $10 once, quantity 1-1 and 1-10, `tax_mode: external`,
each price `custom_data { plan, credits }` / `{ pack: true, credits: 40 }`). Idempotent: lists first, creates only
what is missing, archives nothing (an old price that no longer matches is reported), then prints the five
`PADDLE_PRICE_*` lines. Written against the stub; it runs for real on Monday with Luka's sandbox key.

**Webhooks**: `POST /webhooks/paddle` (`@Public()`; the signature is the check). `main.ts` creates the app with
`rawBody: true` and a 1.5 MB JSON parser (1 MB until 10-20) that also parses the webhook path whatever its `Content-Type` says (Paddle
doesn't document it). The header `Paddle-Signature: ts=<unix>;h1=<hex>[;h1=…]` is checked with HMAC-SHA256 over
`<ts>:<raw body>`, every `h1` against the secret and the previous one in constant time; `|now − ts| > 300 s` is
refused (retries carry a fresh `ts`; the event id dedupe defeats replays) and a skew over 5 s is logged. 401 bad
signature, 400 bad JSON or envelope, 503 billing off, 500 database down (Paddle retries: 60 times over 3 days live,
3 in 15 min sandbox). The event is stored (`PaddleEvent`, `INSERT … ON CONFLICT (id) DO UPDATE SET deliveries + 1`,
a `failed` row back to `received` with its attempts reset: a replay keeps its `event_id`) and `{ ok: true }` goes
out at once; the 11 subscribed types are `received`, anything else `ignored` with its envelope only (no `data`: a
`customer.*` or `address.*` payload carries an email and a postal address, which must not sit here for good). On the
live account a simulated event (`ntfsimevt_…`, Paddle's simulator) is `ignored` the same way, with a warning: the live
destination's usage type is "Platform" only (sandbox: "Platform and simulation"), so an edited simulation can never
grant real credits. `GET /health` adds `billing: { mode, ready, problem, received, processed, ignored, parked, failed, lastEventAt }`.

**Inbox** (`inbox.service.ts`): one in-process loop (after each store, every 30 s, at start) claims
`received` rows that are due, oldest `occurred_at` first, with `FOR UPDATE SKIP LOCKED LIMIT 50`, runs each handler
under the user's lock and writes the outcome: `processed`, `ignored`, `parked` (unknown user, price or currency: a
person looks, `admin events --status parked`), or a retry (`attempts++`, `nextTryAt = now + min(60 s × 2^attempts,
1 h)`, `failed` after 20; a refund whose payment isn't here yet waits the same way, then is `parked`). The handler's note is kept on the row (`error`) for every outcome. Events that end
`parked` or `failed` are told to HQ, one message a pass (`HqAlert`), and counted in the daily report: it can be
money we took and gave nothing for (2026-12-25). Their checkout's status is `review`, with the words for the buyer.

**Handlers** (`handlers.ts`; pure functions of the payload and `occurred_at`, so the verify pull, `admin sync` and
`admin retry` reuse them with synthetic ids `txn:<id>` / `adj:<id>`; every write is idempotent by its natural key):

| Event | What happens |
|---|---|
| `transaction.completed` | USD only (else parked); credits from the line items (`creditsForLines`, proration rates, negative lines subtract; an unknown price or a net ≤ 0 → parked). **A checkout (origin `web`/`api`) counts only when it is one we opened**: the user is the `CheckoutSession` for that `txn_` (none → parked "a checkout we did not open", nothing granted: anyone can open a Paddle checkout from a browser console with another user's email or id in it, the client token being public; `custom_data.userId` naming someone else → parked too). Paddle's own transactions (`subscription_*` origins) resolve the user by `custom_data.userId`, then the Paddle customer, then the subscription (a closed account's id → ignored; nobody → parked). One `Payment` per `txn_` (seen before → done). **Money on a subscription that is not the user's is never applied**: a `subscription_*` transaction on another subscription, or a new checkout's subscription while the user's own is active, past due or paused, is parked (`two_subscriptions` flag and audit when the user's own is live; a person decides, nothing is auto-cancelled). Then by origin: `web`/`api` + plan price → `plan` bucket, the plan set, `subscriptionStatus active`, the subscription id; `subscription_recurring` → `capCarryOverIn` at the new plan's month, the previous period's buckets end a month after that period, then the `plan` bucket ("Renewal: Medium"), the plan from the price paid (a pending downgrade lands here), `pendingPlan` cleared, `active` again after a past-due; `subscription_update` → `upgrade` bucket ending with the period's plan bucket ("Upgrade to High"), the plan from the positive line; `web` + pack price or `subscription_charge` → `pack` bucket for 12 months ("Credit pack"); `subscription_payment_method_change` → nothing. Consent copied from the `CheckoutSession` (else from `custom_data`), `paymentMethod` from `payments[].method_details`, a pack on Free (the plan lapsed between checkout and payment) granted with an anomaly note |
| the same, on a subscription canceled here meanwhile | the credits only: the plan and status stay ended |
| `transaction.payment_failed` | `User.lastPaymentFailedAt = max(occurred_at)` (the banner); Paddle retries, the plan lapses a day after the paid period (`settle`) |
| `subscription.created/updated/activated/past_due/paused/resumed/canceled` | one `applySubscription`: skipped when `occurred_at ≤ subscriptionUpdatedAt`, or when it is not the user's subscription (a second active one → flag `two_subscriptions`; the user's own is never replaced); a subscription the user has none against yet is attached only when it comes from a checkout we opened (`subscription.created` names its first transaction, which has our `CheckoutSession`) or a payment recorded on it, else ignored (a stranger's subscription with this user's email in it changes nothing; the money's events attach the real one); sets the ids, status, `nextBilledAt`, `periodEndsAt` (on `past_due` the paid period's end is kept, so the lapse comes a day after it: to confirm in the sandbox whether `current_billing_period` advances), `cancelsAt` from `scheduled_change`; corrects the current period's plan buckets to end a month after the period (the first transaction carries no `billing_period`); `canceled`/`paused` → plan Free, plan and upgrade buckets end (`canceled`), packs stay spendable (§14(f)), the Free cycle starts. Never sets the plan from `items` |
| `adjustment.created/updated` | upsert by the newest `occurred_at`, the effect once per status: `refund` `approved` → `reverseIn` (ours: all of the frozen bucket; Paddle's own: the refunded share, the bucket stays open if something is left; nothing left → no "Refunded 0" row, the bucket just closes), `Payment.refundedCents` and status, our `Refund` resolved, or flag `refund_review` when Paddle refunded more than the unused share (measured against what was left *before* the reversal: a refund of exactly the unused share, a full refund of an untouched payment included, is the normal case and gets no flag). **A plan or renewal payment refunded in full ends the plan now** (2026-10-22; docs/pricing.md: the plan runs to the end of the paid period, and that period is paid for no longer): when the fully refunded payment is the user's newest plan/renewal one, plan → Free, the remaining plan and upgrade buckets end (`canceled`), packs stay, the Free cycle starts, `BillingAudit` `plan_ended` why `refunded`. **An approved refund of a payment on the user's subscription cancels it at Paddle** (Luka, 2026-10-25: a refund means they don't want it any more; ours or Paddle's alike): right away for the current period's plan or renewal payment (whole or partial), at the period's end for an upgrade's (the month paid for stays); a pack's refund takes its credits only. The handler marks `Adjustment.cancelSubscription` under the lock (handlers never call Paddle); `BillingService.adjustmentCancels` posts `/subscriptions/{id}/cancel` after it: right after our own refund's answer, after `admin sync`, and every 5 minutes until Paddle takes it (already cancelled counts as done). `rejected` → the bucket unfrozen; `pending_approval` → linked; `chargeback`/`chargeback_warning` → the payment's remaining credits removed ("Removed after a chargeback"; none left → no row), `charged_back`, flag `chargeback` (403 `billing_hold` on builds and checkouts until `admin flag <email> clear`), and the subscription cancelled at Paddle the same way, whatever the payment (Luka, 2026-10-26: no second charge, no second dispute); `chargeback_reverse` → logged, restored by hand |

**Services for part 3** (`billing.service.ts`, each tested through the stub): `modeFor(user)` and `meBilling(user)`
(`Me.billing`); `createCheckout` (the customer on the first checkout, `POST /customers` or on 409 `GET
/customers?email=`; `POST /transactions` with `custom_data { userId, item, consentVersion, consentAt }`; a
`CheckoutSession`; 403 `plan_required` for a pack on Free, 409 `billing_busy` for a plan while subscribed; once a
failed renewal's plan has lapsed, the old subscription is ended at Paddle first, then the new checkout opens);
`checkoutStatus` and `verifyCheckout` (the pull: `GET /transactions/{id}` applied through the handler);
`previewPlanChange` / `applyPlanChange` / `undoPlanChange` (409 while Paddle's subscription is on another plan than
ours, an unconfirmed change, and for an "up" whose net now is <= 0; up: `prorated_immediately` preview and PATCH with
`prevent_change`, `chargeNowUsd` tax included and `taxNowUsd` its tax part so a page can say "$15.00 plus $1.50 tax"
(the shared contract has it optional until part 3's controller passes it on); the credits arrive with the
`subscription_update` transaction; down: `do_not_bill`, refused unless
the preview bills nothing now and the next renewal is exactly the new price, then `pendingPlan`; guards: active only,
not within 30 minutes of the renewal, no pending change, a declined card → 409 `billing_busy`); `cancel` / `keep`
(`POST …/cancel next_billing_period`, `PATCH { scheduled_change: null }`, Paddle's answer applied at once);
`portal` (a session per click, links never stored); `requestRefund` and `refundLookups` (admin, below); `sync`;
`cancelForClose`. Paddle not answering → 503 `billing_off`; a refusal → 409 `billing_busy` with Paddle's reason.

**Account close**: `DELETE /me` first cancels a live subscription at Paddle `immediately`; inside Paddle's
30-minute lock before a renewal → 409 `billing_busy`, Paddle not answering → 503 `billing_off`, both "Try again in an
hour", and the account stays. Only Paddle's own "nothing to cancel" (404, or the code `subscription_already_canceled`)
lets the close go on without a cancel; any other refusal keeps the account (a subscription must never keep billing
with nobody behind it). `Payment`, `Adjustment` and `PaddleEvent` rows stay with `userId = null`; a later event
naming that user is `ignored` (its tombstone). `GET /me/export` (`account.service.ts`) lists every payment with the
tick box ticked for it (`payments[].consentVersion`, `consentAt`: the retained acknowledgment of docs/payments-design.md
§14(e)) and the subscription as our rows have it (`billing`); invoices stay at Paddle.

**Admin** (Paddle commands need `PADDLE_ENV` + `PADDLE_API_KEY`; the catalog check runs first):
`events [--status failed|parked|…] [--limit n]`, `event <id>` (the row and its payload), `retry <id>` (the handler
now), `refund <email> <txn|last> [reason]` (under the lock: within 14 days, not refunded, no refund pending, the
bucket open, no build going (409), the quote = the unused share before tax, at most what is left of the money (a
refund Paddle made earlier took its credits out already, so it is not subtracted twice; $0 refused) → the bucket
frozen and a `Refund` row → `POST /adjustments`: `type: full` (no items, no amount) when nothing was used and nothing
refunded before, else `partial` with `tax_mode: external` and the line item's amount; Paddle's answer applied through
the adjustment handler (sandbox approves every 10 minutes, live auto-approves ≤ $400; a full plan refund ends the
plan on approval, see the handlers table); a timeout → `lookup`: the
5-minute job asks `GET /adjustments?transaction_id=` and only posts again when Paddle has nothing), `sync <email>`
(Paddle's subscription, completed transactions and adjustments applied as if webhooks), `downgrade <email> cancel`.
Every command writes `BillingAudit`.

**Tests**: `npm run test:billing -w @typeplay/server` (after a build): `test/billing.mjs` starts `test/paddle-stub.mjs`
(every endpoint of §5's table, Paddle's shapes, recorded calls, switches for a 409 customer, timeouts, a down
Paddle, a declined card, the renewal lock, a cancel refused with another code, a refused key, a wrong price) and an
API of its own on a free port pointed at it (more for the start-up cases; a port something else answers on fails
loudly); 233 checks (191 for parts 1-2, 42 for part 3's endpoints, "Billing endpoints" below):
the signature cases (good, bad, stale, two `h1`, the previous secret, tampered body, no header, bad JSON, bad
envelope), duplicates and replays, the simulator's sequence in order and shuffled (plan + 100 credits exactly once),
the verify pull, renewals with the cap, an upgrade's prorated credits, a declined card, a pending downgrade (undo,
then the renewal at the new price), cancel/keep/canceled with a pack surviving, past due → the lapse after 24 h →
a recovered renewal, `admin refund` (quote, freeze, approved, rejected, $0, during a build, timeout → lookup both
ways), a Paddle-initiated refund (partial, then beyond the unused share), chargeback → hold → cleared, a renewal
during a build, parked/failed/replayed events and `admin events|event|retry`, `admin sync`, portal links, `DELETE /me`
(the lock, a refusal with another "cancel" code, Paddle down, then the cancel and the anonymised rows; "already
canceled" lets it go), the review's cases of 2026-10-22 (a forged checkout naming a subscriber is parked and grants
nothing; a second subscription never replaces the first and its renewal is parked while the user's own renewal still
applies; a stranger's subscription naming a Free user attaches nothing; a forged pack on Free is parked; Paddle's full
refund of an untouched $20 removes the credits, ends the plan, gets no flag and cancels the subscription now; `admin
refund` of an untouched month posts `type: full`, ends the plan on approval and cancels the subscription; the refund
rule of 2026-10-25: 90 of 100 plan credits used gives $2.00 back and cancels now, a pack with 30 of 40 used gives
$2.50 and leaves the plan, a payment past 14 days is refused, an upgrade's refund cancels at the period's end, an upgrade
with every credit used gets $0 (refused); a chargeback cancels the subscription (the month's payment now, a pack's at the
period's end, a second chargeback event nothing more); a chargeback on an empty bucket writes no "Removed 0" row; an ignored event stores no payload; the export lists payments with consent),
and the start-up guards (a catalog mismatch, a refused key with the API up and `/health` saying why, a simulated
event ignored on live, Paddle down, a key in the wrong env, `PADDLE_API_URL` in production). `admin audit` runs after
every step. `test:e2e` and `test:ledger` stay green.

**Monday, with Luka's sandbox keys** (docs/payments-design.md §14, §12 "Manual"): the catalog script for real;
a destination on a tunnel to this PC; the simulator's scenarios against it; a real checkout once part 3's page
exists; what the code marks "to confirm": the downgrade preview's numbers with `do_not_bill`, whether
`current_billing_period` advances on `past_due`, whether simulated webhooks are signed with the destination's secret,
`retained_fee` on a refund, whether the overlay collects the address for a server-created transaction.

## Billing endpoints (payments part 3, 2026-10-20)

`src/billing/billing.controller.ts` maps the contract's `/billing` routes (`packages/shared/src/index.ts`, "payments
part 3") 1:1 onto `billing.service.ts`, checking bodies and query strings with plain 400s:

- `GET /billing` → `BillingInfo` (`info()`; settled first like `GET /me`): the plan; the subscription (status,
  `renewsAt` = the next payment unless a cancel waits, `endsAt`, `cancelsAt`, `pendingPlan`, `paymentFailedAt`, the
  card as "Visa ending 4242", and `lastPlan`, the plan the last payment was for, for "Your High plan ended…" after
  a lapse); `credits.parts` from `LedgerService.parts()` in spend order; `canBuyPack` (a paid plan, no dispute
  hold); the payments newest first, each with what it was ("Medium plan", "Renewal: Medium", "Upgrade to High",
  "Credit pack"), the amount before tax and the tax, the invoice number, `refundableUntil` (14 days), what was
  refunded, its status (paid, partly_refunded, refunded, disputed) and `refundPendingUsd` while a refund is with
  Paddle; the consent record (the newest payment's wording version and time); `hold`.
- `POST /billing/checkout` (`parseCheckout`): `item` is `plan:<paid plan>` or `pack`, `consentVersion` must be the
  current wording (`CONSENT_VERSION` = v1, else 400 "reload the page": a page left open across a wording change
  can't record the old one), `acceptedTerms: true`; 201 `{ transactionId }`. `GET /billing/checkout/:id` and
  `POST /billing/checkout/:id/verify` → `{ status }`. `GET /billing/plan-change?plan=` and `POST /billing/plan-change`
  (`parsePlan`: a paid plan, else 400) → the preview without the subscription id; `DELETE /billing/plan-change`,
  `POST /billing/cancel` → `{ cancelsAt }` (past due: ended at once, `cancelsAt` null), `DELETE /billing/cancel`, `POST /billing/portal` → the links.
- Every route here that calls Paddle: at most `BILLING_CALLS_PER_MIN` (20) a minute per user, else 429 `too_many` "in a
  minute" (Paddle takes 240 calls a minute from our address, for everyone together). The user's open checkout for the
  same item is opened again for an hour, so a second tab can't be paid as well.
- `Me.billing.freeRefillAt` (added here): on Free, when the next 20 credits arrive ("20 more on 1 Nov").
- Billing off, or sandbox billing on the live site for someone not in `ADMIN_EMAILS`: every route is 503
  `billing_off`, and the site shows "opens here soon" from `Me.billing.mode` without calling them.

Tests: `test/billing.mjs` "the billing endpoints" (after the webhook cases, same stub): the info shape on Free and on
a plan, the 400s (a stale wording version, no acceptance, plan:free, no item), checkout → status → verify (the pull
completes it; another user's checkout is 404), a second plan 409, the upgrade preview and apply (then the
`subscription_update` transaction → `lastPlan` high, parts free | plan | upgrade), the downgrade preview, apply, the
409 while it waits, the undo, cancel / cancel again (nothing new at Paddle) / keep, a pack through the endpoint, the
portal, Paddle not answering (`GET /billing` still answers, the portal is 503), and an API without keys (503
`billing_off` on `/billing` and the checkout, `GET /me` still fine). The site's end-to-end run is
`apps/web/scripts/shot-app.mjs` (`apps/web/README.md` "Plan and billing").

## Admin CLI (beta: credits are given by hand)

```
npm run admin -w @typeplay/server -- grant <email> <amount> [note]     # negative takes away (consumed in spend order)
npm run admin -w @typeplay/server -- plan <email> free|medium|high|ultra|ultraplus   # entitlement only, no credits move
npm run admin -w @typeplay/server -- list                              # users, plans, balances, subscription status, flags
npm run admin -w @typeplay/server -- user <email>                      # buckets, debt, Paddle ids and dates, payments, refunds
npm run admin -w @typeplay/server -- audit [email]                     # the ledger's invariants (exit 1 when one fails)
npm run admin -w @typeplay/server -- flag <email> clear                # clears billingFlag (chargeback, two_subscriptions, refund_review)
npm run admin -w @typeplay/server -- events [--status parked|failed|received|processed|ignored] [--limit 50]
npm run admin -w @typeplay/server -- event <evt_id>                    # the stored row and its payload
npm run admin -w @typeplay/server -- retry <evt_id>                    # the handler again, now
npm run admin -w @typeplay/server -- refund <email> <txn_id|last> [reason]   # the unused share, within 14 days ("Billing" above)
npm run admin -w @typeplay/server -- sync <email>                      # Paddle's subscription, payments and adjustments applied as if webhooks
npm run admin -w @typeplay/server -- downgrade <email> cancel          # undo a downgrade waiting for the renewal
```

The public gallery's moderation: `gallery reports | hide | unhide | dismiss | unshare` ("The public gallery" above).
The closed beta and the testers' notes: `invite add | list | remove`, `feedback list | show | done` ("The closed beta and
feedback" above).

A user exists after their first sign-in (the API creates them with the Free plan's 20 credits; in the closed beta only
once they are invited).
A positive grant opens an `admin` bucket (spent last, never ends); every command writes a `BillingAudit`
row as `admin:<ADMIN_NAME or the OS user>`. The last three commands talk to Paddle (`PADDLE_ENV` + `PADDLE_API_KEY`).

## TypePlay's own changes to a game (`admin run`, 2026-11-07)

TypePlay brings a player's game up to the current standard (the speed budgets and the colour check,
`packages/agent/rules/FAST.md`, `rules/BASE.md` "Colours that read") the standard way: a message in the game's chat, a
build by the game agent on this server's key, and on success the game's next version. The chat keeps everything it had,
the next change continues from the new code, and the version before stays restorable. First used for the public games
(docs/research/game-colours-2026-11-07.md).

```
npm run admin:live -w @typeplay/server -- run list                    # the gallery's games: newest version, owner, BUSY / DIRTY
npm run admin:live -w @typeplay/server -- run <gameId> --text "<the chat line>" --prompt-file <file> [--model smart] [--effort high] [--label "<version label>"]
npm run admin:live -w @typeplay/server -- run status [gameId]          # TypePlay's changes: queued, running, done → vN or failed, minutes, $ (ours)
```

- **How it runs:** the CLI writes the two messages (by the account `typeplay-showcase`, named TypePlay: nobody can sign in
  as it) and a `QueuedRun` with `maintenance: true` (migration `20261107000000_maintenance_runs`). The API looks for such
  rows every 15 s (`queue.service` `adopt`) and starts it in the line's order once the game has nothing else going; a
  player's message meanwhile gets 409 busy, as with any waiting build.
- **Free and ours:** no plan or credit check, nothing held or charged, nothing counted by the Free kill switch; the cost
  stays on the message (`costUsd`, `meteredUsd`) for our accounting; the answer says 0 credits.
- **The build:** run.mjs `--maintenance` (with `--sized`: never stopped as too big): the game's `TEMPLATE` goes to the
  current generation first, so the check holds it to every budget and its colours like a new game (a failed attempt's
  rollback takes it back out), with `rules/MAINTENANCE.md` (keep the game theirs: same features, numbers, texts, look apart
  from the colour fix) and a new game's room (twice its turns and budget, and twice the time: 80 minutes, the runner's
  job too). The prompt may be up to 30,000 letters (the
  runner takes up to 32,000 for a prompt, 8,000 for any other value), enough for a reference fix.
- **In the chat:** a game with a message by someone else shows who sent each message (as in pair developing): "TypePlay"
  above the request, "for TypePlay" on the answer; the version's label is `--label`. Nobody is notified (the account has
  no devices).
- Refused: an unknown game, our showcase games (no folder here), a game with no version, or one with a build waiting or
  running. Audited as `game_run`. Tests: `test/e2e.mjs` "TypePlay's own changes".

## Pictures with a message (2026-11-04)

Players attach reference pictures they made or generated elsewhere (a drawing of the hero, a palette, a level sketch, a
screenshot of a game to be like), so the AI builds from them; only when the player asks ("use my drawing as the player")
does the agent copy one into the game as its art (`packages/agent/rules/PICTURES.md`). Code: `src/attachments/`
(`images.ts` the checks and the cleaning, `limits.ts` the numbers and sentences, `store.ts` the files,
`attachments.service.ts`, `attachments.controller.ts`); the site's side: `apps/web/README.md` "Pictures".

- **Upload first, send with the message.** `POST /attachments` takes the picture's bytes as the body (any Content-Type:
  `main.ts` reads that route raw, at most 10 MB, 413 past it with the picture's own sentence) and answers 201
  `Attachment { id, format, width, height, bytes }`: a row with no message yet (staged). `POST /projects` and
  `POST /projects/:id/messages` take `images`: up to 10 ids in their order (400 for an 11th, a repeat, or one that is gone
  or another account's), each a staged picture of the player's, which the player's message claims in the same
  transaction as the message (a second tab sending the same picture at once gets 400 and leaves no message), or one sent
  before with a message of the same game (the size check's one tap, Try again after a failed first build), which is
  copied for the new message (new id, its files copied), so every message owns its pictures. `DELETE /attachments/:id`
  takes back a staged one (404 for a sent one: it stays with its message).
- **Checked by content, cleaned** (`images.ts`, sharp/libvips): not empty, at most 10 MB; the first bytes are PNG, JPEG or
  WebP (a program renamed `.png`, a GIF, an SVG: 400 "That file isn't a PNG, JPG or WebP picture."); at most 50 megapixels
  by its header, refused before decoding (a decompression bomb); the decoder must read the format the bytes said; the
  whole picture decodes with `failOn: "warning"` (a cut or damaged file: 400). Then one decode, turned upright by its EXIF
  orientation, at most 2048 px on its long edge, to plain sRGB pixels, from which three files are encoded: the clean
  picture in its own format (`<id>.png|jpg|webp`), what the AI sees (`<id>.view.webp`: at most 1568 px and 1.15
  megapixels, ~1,500 image tokens) and the chat's thumbnail (`<id>.thumb.webp`, 320 px). Nothing of the file but its pixels
  survives: EXIF (a phone's location), XMP, IPTC, comments, PNG text chunks and colour profiles are gone. At most two
  pictures are decoded at once (`sharp.concurrency` 2, no libvips cache): the live API container has 1 vCPU and 1 GB.
- **Where they live:** `DATA_DIR/attachments/<first two letters of the id>/` (folders 0700, files 0600), the API's own,
  beside the game folders (`data/projects/`), never in a game folder (Godot would pack it into the build). Files are
  written before their row and deleted after it; a sweep at start and every hour deletes staged pictures older than a
  day (row and files), files no row names that are older than an hour, and this PC's run folders older than two hours.
- **Fetched by the people of their game only:** `GET /attachments/:id` (the clean picture) and `/attachments/:id/thumb`
  (WebP) answer the account that uploaded them and, once sent, everyone in the game the message is in (its owner and its
  members: pair developing, 2026-11-04); 404 for anyone else, as for a picture that isn't there; `Cache-Control: private,
  no-store`, `X-Content-Type-Options: nosniff`. The site fetches them with the sign-in header and shows them as object URLs.
- **Deleted with** the game (`removeGame` reads its pictures before the rows cascade, then deletes their files; the
  game's messages and version history go with it), the account (its staged pictures too), or a day unsent. The data
  export lists each message's pictures (`Message.images`: id and size), not the pictures themselves.
- **Into the run:** `StartRun.images` (ids and formats, in order); a build that waits in line keeps the ids in
  `QueuedRun.images` and reads the rows at its turn. On this PC `runs.service` copies them into a private folder of the
  run's own, `data/run-images/<messageId>/` (`<n>.<png|jpg|webp>` the picture, `<n>.view.webp` what the AI sees, n from 1),
  passes `run.mjs --images <folder>` and deletes it when the run ends. On the live server the agent job carries the ids
  (`RunnerJob.images`), and the runner copies the files out of `/data/attachments` (which only it and the API can enter)
  into the job's home, `<home>/refs/` (0700, the job's user's, files 0600: the prompt file's way), adds `--images` itself
  (an `--images` from the API is refused), and the home is wiped after the job. A picture whose files are missing is left
  out (logged) rather than failing the build.
- **The agent** (`packages/agent/run.mjs`): every session's first message carries the pictures' AI views as image blocks
  (the Agent SDK's streaming input), each after a line naming it and its file, then the request; `rules/PICTURES.md` is
  added to the rules on every AI, for new games and changes. The genre call and the size check get only how many
  pictures came. The run's record says `images: n`.
- **Cost:** the pictures are input the AI reads, so they are in the message's metered work and charge (`docs/pricing.md`).
- **Limits per account:** at most 30 pictures waiting to be sent and 120 uploads an hour (429 `too_many`; in memory).
- Migration `20261104000000_attachments` (additive): the enum `ImageFormat`, the table `Attachment` (user, message,
  place, format, size; cascades from the user and the message) and `QueuedRun.images`. sharp (`^0.35.5`) is a dependency
  of the API (it was already in the lock file through Next.js); the Docker build's `npm ci` installs its Linux binaries.
- Tests: `npm run test:pictures -w @typeplay/server` (the checks and the cleaning, no database: a renamed program, a GIF, 10
  MB and a byte, a cut JPEG, a 400-megapixel header, a JPEG in front of a PNG; a photo with GPS EXIF and orientation 6
  comes out upright without it; a PNG with eXIf, tEXt and iTXt chunks comes out without them and without its GPS bytes;
  the three sizes) and the e2e's "pictures" (56 checks: uploads by content, the 413, the location gone, owner-only fetches,
  the 11th, the run getting each picture byte for byte, none in the game's folder or download, a picture sent again
  copied, a build that waited in line, deleted with the game, the 30 waiting, the sweep, a closed account). The live
  server's side, `test/runner-pictures.mjs`, runs the real runner as root in WSL with a fake run.mjs (15 checks, passed
  11-04: the job's own `refs/` 0700 with 0600 files of its user, the API's folder shut to the job, `--images` and bad ids
  refused, the home wiped after the job; how to run it is in its header).

## Questions before a build (2026-11-04)

The player's **Ask me first** (`ask: true` on `POST /projects` and `POST /projects/:id/messages`; /create ticks it for a
new game, the chat's composer leaves it off for a change; each account's tick is remembered, `User.askFirstNew` /
`askFirstEdit`, `PATCH /me`): the AI may ask up to 3 short questions before it builds, only where the idea leaves a real
gap (what you play, the goal, the controls, the look's direction). Competitors and why it works this way:
`docs/research/clarifying-questions-2026-11-04.md`; the night's decisions: `docs/overnight/2026-11-04_questions.md`.

- **Where it runs:** first in the build's own run (`run.mjs --ask`, `packages/agent/tools/questions.mjs`: Haiku, low
  effort, no tools, one turn), so it has the run's isolation (the runner live), meter, hold, queue place and events. It
  sees the request, the picks (genre, tags, screens), the pictures themselves and, for a change, the game's notes. A new
  game's call goes beside the genre call; a change's beside the size check, whose stop wins. None asked: the build goes
  on in the same run. Questions: the run ends before anything is built (`stopAsked`; a new game's template folder is
  cleared) with a `done` answer carrying `questions` (`Message.questions`, JSON `{ decide, items: [{ label, text,
  options }] }`, checked again here by `projects/questions.ts`), no version; notice kind `asked`.
- **The answer:** while that answer is the game's newest message its questions are open. The next message sent is their
  answer: `answers` (one per question: the words, or null for You decide; the API writes the player's message, one
  "Label: answer" line each), a typed `text`, or both (the site's box sends the card's taps with its words: both lines in
  the player's message, both in the build's request). The build gets the request asked about, the questions and the answer
  (`replyTo`, read by `packages/agent/rules/ANSWERS.md`) and the request's pictures, runs with `--answered` (never asks
  again), and a change answered by taps on the same AI also skips its size check (`--sized`). Its version's label is the
  player's words (the request and their message on one line, " · " between: `QueuedRun.label` keeps it while it waits).
  `answers` with none open: 400.
- **Money:** a clear idea: the call (`askCostUsd`) is in the build's charge with the other side calls. Questions: that
  answer is charged at once like the size check's stop (the calls the run made, metered wins, at least 0.1), its credit
  line "Questions before a new game on Fast" (or a change) with the request as its prompt; nothing more is ever charged
  for it, answered or not. The build after it is charged on its own.
- **The price question:** sent on the AI and effort the questions were asked on, the answer counts as confirmed (that
  price was agreed when the request was sent; the estimate never depends on the words). Another AI or effort is a new
  request: `needs_confirm` as usual.
- **Fake runs:** with `ask`, a prompt with `VAGUE` asks (two questions for a new game, one for a change), `VAGUE LONGQ` the
  worst case the chat must hold; `ASKUSD:<n>` is the call's cost. A build answering writes `- answered` (`sized` too) into
  FAKE.md.
- Tests: the e2e's "questions before a build" section; `packages/agent/tests/questions.mjs` (the answer's parsing, no
  model call) and `tests/questions-eval.mjs` (real calls on this PC); the screens: `apps/web/scripts/shot-questions.mjs`.
## The Assets tab (2026-11-04)

Every picture, 3D model, sound and font a game's version uses, for the people of the game (its owner and, since pair
developing, its members) (`docs/design/assets.md`; the site's side:
`apps/web/README.md` "Assets"). Code: `src/assets/` (`importer.ts` makes a version's list, `names.ts` plain names,
`glb.ts` the model re-pack, `media.ts` sounds and fonts by content, `store.ts` the files, `assets.service.ts`,
`assets.controller.ts`).

- **Made once per version.** When a version is published (`runs.service.ts` `succeed`, after its transaction, before the
  player hears it is done; it never fails the build), the API lists the game folder's files itself: pictures (png, jpg,
  webp, svg, bmp, tga), models (glb, gltf, fbx, obj, dae, blend), sounds (wav, ogg, mp3), fonts (ttf, otf, woff, woff2);
  `test/` and `addons/` aren't the game's; a model's textures, buffers and material files belong to the model and aren't
  listed. Where each is used: the scripts and scenes that name it ("Used in Player, World", from their file names; a
  script that only makes it, as an art.gd that draws every look or a sfx.gd that fills the sounds, is left out when others
  use it). Origins from `assets/CREDITS.md` (the library's copy writes it: "Car Kit by Kenney (www.kenney.nl), CC0 1.0").
- **What the game makes in code** comes from the build's capture (`packages/agent/tools/capture.mjs`, run by run.mjs in
  the runner job after the last good commit): `export/assets/captured.json` with each look of lib/looks.gd as a PNG (an
  animated one also as a sprite sheet), each sound made in code as a WAV, and a still of each model. It is taken only
  when its `commit` is the version's (a stale capture is ignored), and read field by field (file names only of the form
  `looks/<n>.png`, `sounds/<n>.wav`, `stills/<n>.png`).
- **Nothing the agent wrote is trusted:** files are read with the download's folder rules (`games/files.ts`: no symlinks
  out, size caps: a picture 20 MB, a model 50 MB, a sound 30 MB, a font 10 MB, a captured picture 16 MB); every picture is
  decoded and encoded again by sharp (nothing but its pixels survives; at most 64 megapixels, 2048 px kept (a sprite sheet's frames may run wider), two at a time,
  shared with the pictures' work); a glTF model is re-packed as one self-contained .glb (`glb.ts`: its JSON parsed and
  written again, buffers and textures read only through the folder's rules and put inside, textures only PNG, JPEG or
  WebP, no extension that needs a decoder the browser would download: Draco, meshopt, Basis), else it is not turnable;
  sounds and fonts are checked by their first bytes. A version lists at most 500 assets and 200 MB. A WAV sound also gets
  its shape (`peaks`: 40 bars, `media.ts` `wavPeaks`) for its tile; a picture drawn in light colours only on a see-through
  ground (stars, glows: even its darkest tenth is light) is marked `light`, and the site shows it on ink; the list is in kind order (pictures, models, sounds,
  fonts), each kind in the order found.
- **Where they live:** `DATA_DIR/assets/<project>/blobs/<sha256>` (each file once per game, however many versions use it)
  and `DATA_DIR/assets/<project>/builds/<build>.json` (the list; builds are immutable, a restore shares its build's list).
  Folders 0700, files 0600. No database table, no migration. Deleted with the game (`removeGame`) and so with the account.
- **Routes** (anyone in the game, 404 for anyone else and for a build that is none of the game's versions; `Cache-Control:
  private, no-store`, `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`): `GET
  /projects/:id/assets/:buildId` (`GameAssets`), `…/:assetId` (the asset as Download saves it, `Content-Disposition:
  attachment` with a name from the asset's), `…/:assetId/picture` (a picture, a look's first frame, a model's still),
  `…/:assetId/thumb` (WebP, 320 px).
- **Older versions:** a version made before the tab has no list. The current one is listed from its files at the first
  ask (`source: "files"`: no art drawn in code, no sounds made in code; 409 busy while a build changes the folder); an older
  one answers `source: "none"` (its files are only in its git history, which this process doesn't read on the live server:
  the runner owns git). The next change lists everything.
- **Fake runs:** `ASSETS` (a 2D game: four looks, one with 4 frames, two sounds made in code, a picture, a sound and a
  font), `ASSETS3D` (a library model with its texture beside it and a still, a .gltf with an outside .bin, a picture, 16 s
  of music), `NOCAPTURE` (no capture); any other prompt leaves an empty capture (nothing to list). `src/runs/fake-assets.ts`.
- Tests: `npm run test:assets -w @typeplay/server` (no database: names, the re-pack, sounds and fonts, a game folder with
  a capture; 45 checks) and `npm run test:assets:e2e -w @typeplay/server` (its own API and database: each kind, the
  headers, owner only, a restore, an older version, deleted with the game). The site's walk-through:
  `apps/web/scripts/shot-assets.mjs`.

## Pair developing (2026-11-04)

A game's owner invites someone by email to build the game with them (`docs/design/pair-developing.md`; why it works
this way: `docs/research/pair-developing-2026-11-04.md`; the site's side: `apps/web/README.md` "Pair developing"). Code:
`src/access/access.service.ts`, `src/members/` (`members.service.ts`, `members.controller.ts`), migration
`20261104180000_pair_developing` (additive: `ProjectMember`, `ProjectInvite`, `Message.authorId` filled with each game's
owner).

- **One place decides who may do what** (`AccessService.game(userId, id, need)`, need `view`, `edit` or `owner`; one
  query: `ownerId = me OR a member row of mine`). Every game route asks it: projects (get, events, messages, restore,
  cancel, rename, share, gallery, download, delete), assets, pictures (`attachments.service.ts` `file`: a picture of a
  message in a game you are in), Android (owner only), feedback with a game, `GET /estimate?game=`, people and
  invitations. Someone not in the game gets 404, as for a game that isn't there; a member asking for the owner's part 403
  `owner_only`. Members are editors: they send to the AI, answer the questions the AI asked them, restore, rename,
  download, and stop the builds they asked for; only the owner invites, removes, shares, puts it in the gallery or on
  Android, deletes it, and stops anyone's build.
- **The owner pays** (`payerOf`, the one line to change for "the sender pays"): a member's message is held, checked,
  claimed, laned and charged as the owner's (`credits.assertCanRun(payer, …, paidBy)` words its refusals in the owner's
  terms; `claimRun(id, payer)`; `QueuedRun.userId` and `Message.plan` are the owner's), and the run knows its sender
  (`StartRun.senderId`, `ActiveRun.senderId`, `QueuedEntry.senderId`, `Message.authorId` on both the player's message and
  the answer): the end's notice and push go to the sender, the owner's balance (`credits` on done and failed) only to
  the owner's streams. `GET /me/usage` says `by` on a charge for a member's message.
- **Invitations:** one per game and address (`ProjectInvite`, matched like beta invites: Gmail's dots and +tags
  ignored); the link's secret (32 random bytes) is returned once, only its SHA-256 is kept; 7 days; a new link replaces
  the old one; declined or taken back, the row goes. Accepted, it is marked (`acceptedAt`, the member row made in the
  same transaction) and stays while its person is in the game: its link then answers `accepted: true` and the site opens
  the game, and accepting again (a second tab) answers the game's id. At most 10 people besides the owner (invitations
  waiting included; counted under the game's row lock) and 30 new links a day per owner. Neither an address nor a link
  is ever logged. No email is sent yet (no sending service): the owner sends the link, and an account with that address
  sees it in `GET /invites`. A game invitation is no way past the closed beta.
- **Leaving:** the owner removes anyone, a member leaves; a build that person asked for that is still going or waiting
  stops (charged as any Stop), the invitation they accepted goes (their address isn't kept; its link is 404), their open
  streams hear `removed` and end, the others hear `people`. Their messages stay. A member's closed account takes their
  memberships, those invitations and their pictures in others' games with it (rows by cascade, files after); their
  messages stay without an author ("a former member"). A change to an invitation alone is `{ type: "people", invites:
  true }` on the stream (who is in is the same: only an open people list reads again).
- **Two at once:** one build per game, as always: of two sends at the same moment exactly one claims the game; the 409
  for the other says whose change is building.
- Tests: `npm run test:members:e2e -w @typeplay/server` (its own API and database: every game route for the owner, an
  editor, someone invited but not in yet, an outsider and no sign-in; inviting, Gmail matching, a new link, taking back,
  declining, expiry, the 10-people and 30-links limits; accepting, and the link once accepted; Shared with you; who pays and what each stream says;
  a Free owner's plan; two people sending at once; stopping someone else's build; questions; pictures; notices; removing
  (the build stops, the stream ends); leaving; a closed account; the game deleted). The site's walk-through:
  `apps/web/scripts/shot-members.mjs`.

## How a message runs

1. Checks (in order): one run per project, going or waiting (409 `busy`), the plan's builds at once per user,
   waiting ones included (Free and Medium one, High and up two, `credits.ts` `runsAtOnce`: 409 `busy`), model in the
   plan (403), credits ≥ the estimate's low after what the user's other runs
   hold (402 `no_credits`), Free: credits left today ≥ the low (5 a day, 10 on the account's first UTC day,
   `ledger.service.ts` `freeToday`), the same rule the site shows (402 `daily_limit`), estimate's high over 25 / 3 on Free without `confirm` (409 `needs_confirm`). The
   run then **holds** its estimate's high (in memory, `CreditsService.heldBy`) until its charge or its
   failure is written, so two messages sent at once can't both spend the same credits. Past `MAX_RUNS` at once
   the build waits in line instead of starting ("The build queue" below; until 2026-10-26: 409 `busy`).
2. `node packages/agent/run.mjs --dir data/projects/<id> --model haiku|sonnet|opus --effort … --events
   [--edit | --platform phone|computer|fill --genre <genre> --tags <tag>,…]` (a first build: the screens, genre and tags
   the player picked on /create, `POST /projects` `platform`, `genre`, `tags`; left out, the agent picks one shape,
   portrait first, and a genre from the idea); its `@@event` lines become the SSE `progress` events (each line cut at 64 KB, at most
   50 MB a run, `src/runs/lines.ts`). Full output: `data/logs/`.
3. Success: the web export is published as `builds/<id>-v<n>/` (`src/games/publish.ts`, `publishBuild()`:
   `apps/games/builds` on this PC, R2 → typeplay.dev live; its `game.json` says `badge: true` when the owner is
   on Free at that moment, "The Free plan's mark" above), then one transaction writes the version, the
   final message and the charge: run.mjs's `chargeUsd` (only the attempts in the game the player gets;
   its `costUsd`, every attempt, is stored on the message for our accounting) plus the player-message
   rewrite, or the key proxy's metered cost when that is more (live server, `Message.meteredUsd`), ÷
   $0.06, rounded up to 0.1, at least 0.1. A Stop that lands after the agent finished still means no
   version (checked inside that transaction; the build already published is taken back).
   **A Stop's charge** (2026-12-26, docs/pricing.md "The credit"): on a paid plan (`Message.plan`) `fail` charges what the
   run used until then (`stopUsd`: the proxy's meter, after `KeyProxy.drain` has counted the calls the Stop cut), once,
   with the message; on Free nothing. The message stays `failed`, its text says the credits (`runs/stopped.ts`), its credit
   line reads "New game on Best, stopped".
   Afterwards the Godot engine files in `export/web/` go (`trimExport`: ~36 MB, the same bytes in every
   game; `index.pck` and the check's pictures stay; the next check or export writes them again). Failed,
   refused, cancelled or timed-out runs charge 0 and the folder goes back to the last version's commit.
   A re-export after a rolled-back last step is tracked on the run, so Stop and a shutdown kill it
   (Godot gets 3 + 4 minutes).
   A first build on Fast has a game to play before its end: "A first build's playable core" below.
4. Restore = a new commit with the old version's files and a new version reusing its build (so it keeps
   that build's Free mark, or its absence).
5. The game's platform (2026-10-25): `Project.platform` is the player's pick at once (the preview opens on it), then
   after every build and restore what the folder's `PLATFORM` word says (run.mjs writes it; read as untrusted data like
   `GENRE`): `phone`, `computer` or `fill` as written, the agent's own pick (`auto`) as the shape it chose, null for a
   game from before (no file). A change can make a game fill every screen ("make it fit here too"); a restore can take
   it back. Views carry it (`ProjectSummary`, `PublicGame`, `GalleryGame`): the site opens the preview on it, says
   "Made for phones." elsewhere, and never asks to turn the phone for a game that fills every screen.
6. The game's genre and tags (2026-10-27, /create's Genre and Tags; `src/games/picks.ts`): `POST /projects` takes one
   `genre` at most (a genre skill: runner, puzzle, racer, towerdefence) and any `tags` (`TAGS`: 2d, 3d, retro, cute,
   cozy, hard; not both 2d and 3d, nor cozy and hard, whose rules contradict), each refused with 400 when it isn't one;
   tags are kept in the list's order. `Project.pickedGenre` and
   `Project.tags` keep the picks; a first build gets them (`--genre`, `--tags`), also when it waits in line (its
   `QueuedRun` row keeps them) or builds again after a failed first try (from the project). run.mjs writes them into the
   game folder (`GENRE`, one word, as before, whatever picked it; `TAGS`, the tags on one line), and every change reads
   them from there, so a change is never sent them. Views carry both (`ProjectSummary.pickedGenre`, `tags`). Nothing
   picked: no flags, and the agent picks a genre from the idea, as before. The gallery's genre is still the folder's
   `GENRE` file.

### A first build's playable core (2026-12-26)

A new game on Fast is built in two or three steps (run.mjs `PLAN`): the first is the game's core, checked and playable
minutes before the rest. The player gets it then, and the finished game takes its place.

- **Handed over** (`packages/agent/tools/early.mjs`): the core passed its check and another step follows, so run.mjs copies
  what publishing reads (the web export, `project.godot`, `PLATFORM`, `GENRE`, the check's pictures, the card's) into
  `--early <dir>` and prints `@@event` `core` with the commit and the cost so far. That folder is outside the game's
  (`data/early/<project>`; live, the runner copies it there from the job's home, `runner.mjs`), since the next step edits the
  game at once; it goes when the build ends and at every start.
- **Published** (`runs.service.ts` `publishCore`) as `builds/<id>-v0`; one transaction makes version 1 of it and the project's
  current one. The message stays `running` (now with its `versionN`), nothing is charged and the hold stays. Then the
  `playable` event (message, version, project) and the first notice. If anything of it fails, it is logged and the build goes
  on as if there were none. Its files are deleted again only when the database surely didn't save it (`savedCore` reads it
  again): a connection lost just after the save must not take the files of the game that is current now.
- **Finished:** the last build is published as `-v1` and takes version 1's place, the same row: a player never sees a second
  version of a game they asked for once. `play.html` keeps one save for both. The first build's files stay a day, for the player still in it
  (`sweepCores`, at the start and every 6 hours; one it can't delete waits for the next sweep), or until the game is deleted.
- **One charge, at the end.** What the core cost is kept in `Message.runSpec.core`, so a restart knows it too. The icon is
  made beside the steps, so the key proxy's figure at the hand-over can have it in: the event says how much (`iconUsd`), and
  the core's price leaves it out (`workUsd`). A game that gets its icon pays for it once, one that doesn't pays nothing for
  it. A core charged at under half of what was metered is a warning in the log.

| How it ends | The game | Charged | The answer |
|---|---|---|---|
| Finished | the finished one | as any build | the agent's |
| No later step passed its check | the core, with its icon and public line | the core and the closing calls | the agent's, then `CORE_TEXT.same` |
| A crash, a refusal, the run's timeout, our server's kill or restart, or the finished game can't be published | the core | the core | `CORE_TEXT.kept`; never built again |
| The credit limit | the core | what was used, up to the limit | `CORE_TEXT.limit` |
| Stop, paid plans | the core | what was used until then | `stoppedWithGame` |
| Stop, Free | the core | the core | `stoppedWithGame` |
| Out of API money | the core | nothing | `CORE_TEXT.kept` |

All of them end the message as `done` with its version (the first two in `succeed`, the others in `endOnCore`). The Free kill switch counts each run's AI once, a
build that ended with its core and a charge is no unfinished build of the account's day, and `Message.stopPays` tells the
site when a Stop costs something (on Free only once there is a game).
Tests: `test:playearly:e2e`, `test/runner-early.mjs` (the runner's part, on Linux), `packages/agent/tests/early.mjs`.

A server that stops mid-run marks that run failed at the next start and resets the folder. When a
folder can't be reset (the runner restarting, a file still held), the reset is tried again after 2, 10
and 30 s, then the project is marked `dirty`: the next run or download resets it first and stops with a
plain message if that still fails. Nothing builds on, or is downloaded from, a dirty folder.

Every reset (a failed, cancelled, timed-out or interrupted run, a dirty folder put right) and every restore
also clears the game folder's `.godot/` (2026-10-20, `src/games/git.ts` `dropImportCache`): Godot's import
cache is git-ignored, so `git reset` and `git clean` leave it, and imports of files that were rolled back
broke the next check after a reset (10-19). The next check or export imports afresh. It runs as
`git clean -qfdx -- .godot`, through the same `git()` as the reset (in the runner on the live server); a
cache that can't be removed is logged and left, never a failed reset.

## Notifications (2026-10-29)

A build that ends is told to the player wherever they are, from one place: `RunsService.ended` (`src/runs/runs.service.ts`),
which every end goes through (a run's: `succeed`, `stopTooBig`, `fail`; a build that left the queue without starting:
`queue.service.ts` `leave`; and those a restart interrupted, at the next start). It sends the game's own event as before
(`GET /projects/:id/events`: the game page, the build pill), then, **unless the player stopped it** (Stop, or the game or the
account deleted meanwhile), the account's notice (`RunNotice`, its words written once in `src/notify/notices.ts`):

- **At most 10 streams a user** (games' and the account's together, `events/event-bus.ts`): one more ends the oldest with
  `event: replaced`, and its page connects again only when it is looked at. Closing the account ends them all.
- **The account's stream**, `GET /me/events` (Server-Sent Events, like the game's): every open page of the site hears the
  account's build ends, any game (the site shows a notice on every page but the game's own, and the tab's title while it is
  in the background: `apps/web/README.md` "Notifications"). Each event and a comment at the start and every 20 s carry an
  `id:` (the server's time in ms); a reconnect sends it back as `Last-Event-ID` (allowed by CORS) and gets the notices since
  then again, from the last 30 minutes the API keeps in memory (`src/events/event-bus.ts`), across a restart too: the
  notices of builds a restart interrupted are made at the next start, before pages reconnect.
- **Web Push** to every device of the account that turned notifications on (`src/notify/push.service.ts`): the payload
  (JSON: the notice and `tag: run-<messageId>`, so a device shows each build end once) encrypted for that browser (RFC 8291,
  aes128gcm) and signed with our VAPID key (RFC 8292) by the `web-push` library; the request goes out with fetch: 10 s,
  never following a redirect, `TTL` a day, `Urgency: high`, `Topic: game-<id>` (a game's newer end replaces one a device
  hasn't received yet). 2xx: `lastSentAt`. 404 or 410 (gone) and 401 or 403 (made with another key): the row is deleted.
  429, 5xx or no answer: one more try after Retry-After (at most 10 s). Never awaited by a run; logged by the push
  service's host and the row's id, never by the address (it works like a password for the device).

A first build's playable core is told too (`early`: "Spike Cat is ready to try."), though nothing ended: then its end says "is
finished", or, when nothing better came, "is ready" with the reason. Both have the build's `messageId` and different tags, so
the second doesn't hide the first; the device closes the first when it shows the second (`apps/web/public/sw.js`).

Which ends: a new version (`ready`), the size check's stop (`toobig`, with the bigger AI the plan has), questions before
the build (`asked`, 2026-11-04: "Spike Cat: 2 questions before the build"), and every way a build
didn't build or didn't start (`failed`: failed, refused, timed out, interrupted, left the queue). A deploy stops running
builds without writing anything (`fail` returns while the server stops), so the next start marks them interrupted, resets
their folders and tells the players, as it does after a crash.

**Devices** (`PushSubscription`, one row per push address; migration `20261029120000_push_subscriptions`): `POST /me/push`
takes the browser's `PushSubscription.toJSON()` and makes the row, or moves it to this account (a device belongs to the
last account that turned notifications on there); only https addresses of the browsers' push services are taken
(`fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com`, port 443: a player
chooses the address, so nothing else is ever fetched), with a 65-byte P-256 key and a 16-byte secret; 20 devices an account
at most (a new one replaces the oldest). `DELETE /me/push { endpoint }` removes that address's row whichever account had it
(the address is the proof; the site calls it when the switch goes off and at every sign-out). The rows go with the account;
the data export lists the devices by date and push service, not by address.

**Keys**: one VAPID pair per environment, never printed. This PC: `node apps/server/scripts/vapid-keys.mjs dev` (the API's
pair in the root `.env.local`, the site's public half in `apps/web/.env.local`) and `... autotest` (the root
`.env.autotest.local`; the e2e and the walk-through make their own pairs anyway). Live: `node deploy/deploy.mjs vapid-key`
(`VAPID_LIVE_*` in the root `.env`, names no code on this PC reads), then `api` writes them into the server's `api.env` and
`site` builds the site with the public half (`deploy/README.md` "Notifications"). The API checks at start that the two
halves belong together; without the pair `/health` says `push: false` and nothing is sent (devices are still kept). A new
pair means every device turns notifications on again: a browser's subscription belongs to the key it was made with.

Tests: `test/e2e.mjs` "notifications" runs an API of its own with a stand-in push service on this PC (`PUSH_ALLOW_LOCAL=1`,
a pair made by the test): devices on and off, refused addresses and keys, one push per finished, too-big, failed and
timed-out build to each device and none for a Stop, decrypted as a browser would and its VAPID signature checked, a 410
removing the device, `Last-Event-ID` bringing back what a page missed, a device moving to another account, and a restart
mid-build telling the device. The site's side: `apps/web/scripts/shot-notify.mjs`.

## The Anthropic spend stop (2026-11-30)

The org is on Anthropic's Start tier: at its monthly spend cap ($500) every model call answers HTTP 429
`enforced_spend_limit_reached` until 00:00 UTC on the 1st; with no money on the account, 400 "credit balance is too low".
The key proxy reads every error answer whole and, on either, trips `src/runs/spend-guard.ts`:

- every build whose agent is still working stops at once and fails with "Builds are paused for now. Your credits are safe:
  nothing was charged. Try again later." (its credits are only held, so nothing is charged); the agent itself gets a 400 it
  won't retry;
- new builds and changes, and queued builds at their turn, are refused: 503 `builds_paused`, the same line (the site shows
  the API's sentence as it is);
- HQ is told at once on Telegram (`src/notify/hq-alert.ts` → `HQ_ALERT_URL` → the hq-heartbeat container's
  `POST /internal/api-alert`, `deploy/api/hq-heartbeat/heartbeat.mjs`), once per episode, and again when builds work again.

It clears by itself: the spend cap's pause lasts until 00:00 UTC on the 1st (Anthropic's reset); a low balance's 15 minutes,
then the next build tries (it works: the episode ends and HQ hears so; still empty: paused again, refunded, no second alert).
`admin builds resume` ends a pause early (the cap raised mid-month); `admin builds status` shows it. The state is one small
file (`SPEND_STATE_FILE`), so a pause survives a restart.

The early warning: after each build's end (at most every 5 minutes) the month's API spend (UTC; per answer the larger of
what the agent reported and what the proxy metered, as `admin stats` counts) is summed; past `API_SPEND_ALERT_USD` ($300)
HQ is told once per month, to ask Anthropic for a higher tier before builds stop.

Tests: `npm run test:proxy` (a fake 429 and a fake 400, pass-through of other errors, the clearing, the month warning) and
`test/e2e.mjs` "the spend stop" (a fake 429 mid-build: failed with the line, credits back, 503 for new builds and changes,
HQ told once, `admin builds resume`, a build works again).

## The build queue (2026-10-26)

When every builder is busy (`MAX_RUNS` agent runs going; an Android build counts as two), a new build no longer gets
409 `busy`: it waits in line and starts by itself (`src/runs/queue.service.ts`; the arithmetic, pure, in
`src/runs/queue-math.ts`).

- **The line is in Postgres** (`QueuedRun`: one row per waiting build, one per game; its agent message has status
  `queued`), so a restart keeps it: at the start the rows are mirrored in `RunRegistry` again and their credits held
  again, and the line moves once what a stopped server left running has been reset. A build the queue had taken out of
  the line but not yet started when the server stopped (its message `queued`, no row) is marked failed (interrupted,
  0 credits). The mirror keeps every check in the registry synchronous, as before: two requests can't both pass the
  per-game or the per-user claim.
- **The order: paid first, first come first served, and a free build ages.** Each row has a turn, `turnAt`: when it was
  queued for a paid plan's build, `QUEUE_FREE_DELAY_MIN` (10) later for a Free one; the line is sorted by turn, then by
  when queued. A paid build that arrives within those 10 minutes goes ahead of a free one; nothing that arrives later
  ever does, so a free build always reaches the front however many paid builds keep coming, and a paid build's place
  never moves back. Aging rather than a reserved share (one start in N kept for Free): a share starves nobody either, but
  a place in line then jumps with the share's counter, so no wait shown could be honest; with aging a build's place
  changes only when one ahead of it starts or leaves or, for a free build in its first 10 minutes, a paid one arrives.
- **The plan's builds at once still apply, waiting ones included** (`credits.ts` `runsAtOnce`: one on Free and Medium,
  two from High): past it, 409 `busy` as before. One build per game, waiting or going: a message, a restore or an
  Android build of a game whose build waits answers 409 `busy`; a download works (the files are as they were).
- **Credits.** The checks run when the build is sent, as before (402 `no_credits` / `daily_limit` / `free_paused`, 403,
  409 `needs_confirm`: nobody waits in line for nothing), and its estimate's high is held from then on (in memory; held
  again after a restart), so the user's other messages can't spend the same credits. **Nothing is charged while it
  waits.** At its turn the checks run again on the user's row as it is then (`CreditsService.assertCanStart`; asking
  first is not repeated): a plan that lapsed meanwhile, a billing hold, the credits after the user's other holds, and for
  a Free build **the kill switch** (`FREE_DAILY_AI_USD`). A build that no longer passes leaves the line without starting,
  its reason in its message ("Free builds were paused while this waited: …", 0 credits). The message's `plan` is the plan
  it started on. A build that started is charged at its end, as every run.
- **The same create twice** (2026-12-26: a lost answer and Build pressed again, a request a proxy repeats): `POST /projects`
  takes `key`, a random value the page keeps for the same request; one key makes one game per account (a unique index),
  and sent again it answers with that game.
- **Stop** (`POST /projects/:id/cancel`) takes a waiting build out of the line ("Stopped. Your game is unchanged, and
  nothing was charged."); deleting the game or the account does too. A Stop and the build's turn can come at once:
  whoever deletes the row has the build (one conditional delete, as the Android queue's claim); when the turn won, the
  build starts and the Stop then stops the run.
- **The wait limit:** a build still waiting `QUEUE_WAIT_MIN` (30) after its turn leaves the line, 0 credits ("This waited
  too long for its turn, so it left the queue…"): a paid build 30 minutes after it was sent, a free one 40. Counted from the
  turn so that, under a load paid builds alone fill, a free build fares as a paid one sent 10 minutes later would, rather
  than always being the one dropped.
- **What the site sees:** `ProjectSummary.status` `queued` with `queue: { ahead, waitMin, lane, leavesAt }` (`leavesAt`:
  when the wait limit would take it out of the line; the site says so when the rough wait runs past it); the agent message
  `queued`, then `running` with `startedAt`, and once it ends `finishedAt` (since 11-04 in the API too: the chat's answer
  line shows how long it ran, its time in line not counted; in the database how long builds wait and take on the server is
  one query). An agent message without `startedAt` left the line without starting (the migration
  `20261026010000_started_backfill` gave the older ones their `createdAt`, as every build started when sent then). Events: `{ type: "queued", messageId, queue }` when a build joins the line and whenever its place
  or rough wait changes (looked at every 30 s while builds wait), `started` when it starts (with `startedAt`), `failed`
  when it leaves without starting.
- **The rough wait** (`queue-math.ts` `waits`): each builder comes free when its build should end (a run its typical
  length after it started and at least a minute from now; an Android build in about 3 minutes, holding two), and each
  waiting build in turn takes the first builder to come free, for its own typical length (`TYPICAL_MIN`, by new or edit
  and model, and for Opus by effort too: its high effort runs 3 to 18 times longer; medians of this PC's runs,
  `docs/research/build-capacity-2026-10-26.md`). Whole minutes, at least 1: a guess from typical lengths, so the site
  says "about".
- `/health` gains `queued`. A restart keeps the line, but it still stops the builds going, so `deploy.mjs api` still
  checks `runs`.
- **A build our server killed is retried at the front of the line, at most twice (2026-12-04; two retries and the
  breaker: Luka, 2026-12-05;** `docs/research/build-capacity-2026-11-07.md` section 4). Only infrastructure failures: the job's process died by a
  SIGKILL the runner didn't send (only the kernel's OOM killer can; the runner reads the container's
  `/sys/fs/cgroup/memory.events` `oom_kill` before and after and answers `{x, s, k: "oom"|"killed"}`; run.mjs ends itself
  so when its Claude Code was SIGKILLed), the runner crashed or was down under it (`runner-client.ts` `infra: "runner"`),
  or a restart of the API (a deploy) interrupted it (`runs.service` `recoverInterrupted`, from the message's `runSpec`,
  written when the build starts). Never a failed check, a refusal, a Stop, the run timeout, the credit limit, out of API
  money or a request too big. The game folder goes back to the last version first, as for every failure; the build gets a
  `QueuedRun` row with its turn now and its message `queued` again with the next `attempt` (migration
  `20261204000000_run_retry`), and `queue-math.ts` `inLine` puts such a build ahead of every turn (`front`); its hold
  moves to the queue. There it waits for a free run slot like any build, and its check waits for a browser slot
  (`web.mjs`, below): a retry never starts into the same squeeze. **Nothing technical reaches the player:** the chat says
  "This is taking a little longer than usual." (`RETRY_TEXT`, the same words for a new game or a change, whatever the
  cause), kept 8 s before the new attempt's own lines;
  the browser-memory message goes to the agent only (in its check output). **No double charge:** a killed attempt charges
  nothing (its AI counts for the Free kill switch and is added to the message's `costUsd` and `runSpec.absorbedUsd`, our
  accounting; a restart's interrupted attempt is written best effort as the API stops); the retry is charged for its own
  work only, from its own record and its own key-proxy token. **No loop:** at most `MAX_ATTEMPTS` 3 attempts (2 retries)
  per message, then "Something went wrong on our side. Please try again in a few minutes." (`FAILED_TEXT.busy`, a new game's too;
  restarts past the cap: the plain "interrupted" line; the chat's line under a failed answer says "Didn't work, not
  charged", so the text doesn't repeat it). **The breaker**
  (`runs/breaker.ts`, in memory): 3 or more runs killed by our server within 15 minutes turn the retries off; every killed
  build then ends with that "try again in a few minutes" line, nothing charged, and HQ gets one Telegram line ("TypePlay
  builds: 3 runs killed by our server within 15 min ...") through `notify/hq-alert.ts`; the next run that finishes cleanly
  turns them on again. Tested by `npm run test:retry:e2e` (fake agent: `INFRAKILL1` kills the first attempt,
  `INFRAKILL2` every one: the cap, the breaker's trip, one alert, no retry while open, its reset) and `npm run
  test:breaker` (the breaker's logic).
- **Browser slots** (2026-12-04, `packages/agent/tools/web.mjs`): at most `BROWSER_SLOTS` (1 on the CPX32) hidden browsers at once
  across all runs, a `flock` on one of the files the runner makes in `BROWSER_SLOT_DIR` (`/run/typeplay-browser-slots`,
  root's, readable by the job users), held by the browser itself, so the kernel frees the slot when it dies. A browser
  waits for its slot (every 0.5 s, up to 20 min) before its start timer and the check's timers run: more builds at once
  make checks longer, never false "the game froze" verdicts or a full container. Each browser is stopped past
  `BROWSER_MEM_MB` (2560) of proportional memory across its process group, and the check says "the game needed more than
  2.5 GB of memory in the browser" instead of "froze". The rough waits leave slot waits out (`queue-math.ts`: a check
  waits up to ~3 minutes in the worst collision measured, all runs in their checks at once, small against a build's). `packages/agent/tests/browser-slots.mjs` (WSL) tests it.
- **The line tells HQ when it grows** (`queue.service` `watchLine`): once a build has waited in line past
  `QUEUE_ALERT_MIN` (10), one Telegram line through `notify/hq-alert.ts` ("TypePlay build line: N builds waiting, the
  longest for M min …"), at most every `QUEUE_ALERT_EVERY_MIN` (60). `admin stats` has "== The build queue ==": waits in
  line (median, p90, max, over 10 min), the builds that waited too long (`QUEUE_WAIT_MIN`), and the ones our server killed
  (retried, built, "too busy"). A retried build's wait counts its first attempt only (a retry's `startedAt` is its own).

## The daily health report (2026-12-04)

One Telegram message to HQ every day at 09:00 Tbilisi (`HEALTH_REPORT_HOUR`, UTC+4 all year), sent by the API on the
server through `notify/hq-alert.ts` (`src/notify/health-report.ts` `HealthReport`), so it comes when HQ's PC is off; only
where `HQ_ALERT_URL` is set, `HEALTH_REPORT=0` turns it off. Each report HQ took writes its Tbilisi day to
`<DATA_DIR>/health-report-sent`; an API that starts after 09:00 with today's report unsent (it was down or restarting)
sends it at once. When none came at all, hq-heartbeat says so at 09:20 Tbilisi ("TypePlay daily report missing: the API
did not send it (down or restarting?)", `deploy/api/hq-heartbeat/heartbeat.mjs`; `npm run test:heartbeat`). The last 24 hours: builds done, failed (by reason, admin
stats' `endOf`) and stopped; builds our server killed, retried and built, and "too busy", with the retries' AI cost (every
attempt of a retried build) and what of it we paid (the killed attempts, a "too busy" build's all); the longest wait in line
(first attempts only) and the builds that waited too long; the API's starts (each start appends to `<DATA_DIR>/api-starts.log`); the host's numbers from
`<DATA_DIR>/host-health.json` (kernel OOM kills from `journalctl -k`, the runner's `memory.events` `oom_kill`, container
restarts and (re)starts, Caddy's 5xx answers, disk and memory, Docker's build cache in GB, named beside the disk when it passes 80%), written every 15 minutes by
`deploy/api/health/host-health.sh` (root, `typeplay-host-health.timer`); the month's Anthropic spend against
`API_SPEND_ALERT_USD` and the org's cap (`API_SPEND_CAP_USD`, 500): "$X of the $300 warning line ($500 cap)"; sign-ups; new gallery reports; Paddle events not applied. A quiet day is "all OK." and four lines of numbers; otherwise the
first line names what is off, the worst first (an old or missing host file is named too). `admin health [--days N]` prints
it now (read only); `admin:live health` on a PC has no starts or host lines (those files are on the server only: its Server
line says so instead of reading this PC's `data/`, which said "the API started 89 times" on 2026-12-10). Tested from fixture numbers by `npm run test:health` (the text, the first-attempt waits, the send on boot; no send; the real one starts with the Part 2
deploy).

Tests: `npm run test:queue` (the order and the waits, no database) and the e2e's "the build queue" (its own API
with one builder, a 3 s free delay and a 15 s wait limit): paid before free, no starvation, nothing charged while
waiting and charged once it ran, Stop and deleting the game, the wait limit, the kill switch at a build's turn, a
restart that keeps the line.

## Where data lives

- Postgres (Supabase): `User`, `Project`, `Message`, `Version`, `CreditEntry` + `CreditBucket` +
  `CreditAllocation` (the ledger), `ClosedAccount` (tombstones), and the billing tables (`Payment`,
  `CheckoutSession`, `Adjustment`, `Refund`, `PaddleEvent`, `BillingAudit`), the gallery's `PlayCount` (plays per
  game and day) and `GameReport`, and beta 1's `Invite` and `Feedback`. Schema `prisma/schema.prisma`;
  migrations `prisma/migrations/` (`npm run migrate -w @typeplay/server`; `20261020000000_billing` applied to the dev database 10-20).
- `data/projects/<id>/`: the game, a git repo (a commit per successful run). `data/logs/`: run output.
  `data/attachments/<shard>/`: the pictures players attach (three files each; "Pictures with a message" above);
  `data/run-images/<messageId>/`: a run's pictures on this PC while it lasts. `data/early/<id>/`: a first build's playable
  core while the rest is built. `data/assets/<id>/`: the game's asset lists
  and their files ("The Assets tab" above).
- **Disk:** a game folder is its files plus its git history (KB to a few MB for 2D games, more with 3D
  models); the engine files are removed after each publish (above). Nothing frees `.git/` objects of a
  run that was rolled back; a game is only ever freed by deleting it. The runner fails an agent job
  whose folder passes `RUNNER_MAX_PROJECT_MB` (512) and the API then resets the folder; the jobs' homes
  (`/home/runs/slotN`) are wiped after each job and have no quota (a job could fill the disk for the
  length of its run).
- Published builds (immutable): `apps/games/builds/<id>-v<n>/` on this PC; live, R2 `builds/<id>-v<n>/`
  (https://typeplay.dev); `<id>-v0` is a first build's playable core. Live, `data/` is `/opt/typeplay-api/data` on the API server; `data/agent-logs/`
  collects every run's record (`runs.jsonl`) and check errors (`errors.jsonl`): agent-written text, read it as data.

## Live mode (the API server, package 5)

On the server (`deploy/api/compose.yaml`, how to go live: `deploy/README.md` "The API") one image runs as
two containers:

- **api**: this NestJS app and the key proxy (`src/runs/key-proxy.ts`; a request body is refused past 32 MB or
  200,000 JSON values, and all runs together hold at most 192 MB of them). Holds every secret. Never runs
  anything inside a game folder: run.mjs, Godot (it runs a game's `@tool` scripts on import) and git (a
  repo's hooks and config are the agent's to write) all go to the runner. It reads only regular files
  inside a game folder (`src/games/files.ts`: a planted symlink to `/proc/self/environ` is refused).
- **runner** (`runner/runner.mjs`): takes jobs (`agent`, `export`, `git`, `remove`) over a Unix
  socket only the api container can open. Each job runs as a throwaway user (slot N = uid 10000+N) who
  owns only that game's folder and a fresh home while the job lasts, under `prlimit --nproc=512`;
  afterwards every process of that user is frozen (SIGSTOP, so a fork bomb can't refill the pids the
  kills free) and killed, its `/tmp` files removed, the home wiped and the folder handed back to the
  API's user, and only then does the API hear "done". A slot whose user still has a process that won't
  die is **retired** (logged at error level, `/health` counts it) and tried again every 30 s; it is
  never handed to the next player while that is so. Each clean-up step runs on its own (a failed one is logged) and the
  slot, the export turn and the game's turn are given back whatever happened; trees a job made are deleted with `rm -rf`,
  never `rmSync`, which throws on folders nested deeper than a path may be long (12-25: one such build kept its slot for
  ever; in the API `src/common/remove-tree.ts`). A job's output lines are cut at 64 KB and the
  stream read up to 50 MB. The prompt reaches run.mjs as `--prompt-file <home>/prompt.txt` (mode
  0600), never in argv: `/proc/<pid>/cmdline` is readable by the other jobs' users. The pictures a message carries go
  the same way: copied from `/data/attachments` (0700, the API's) into `<home>/refs/` (2026-11-04). It holds no
  secrets (it refuses to start if one is in its environment), runs with only the Linux capabilities
  that switching users needs, and its network is internal: no internet; it reaches the api container
  alone, i.e. the key proxy and the REST API, whose routes need a sign-in token (the share pages'
  `GET /public/*` aside).

The production guards (`src/env.ts`, `assertSafeConfig`): the API refuses to start with
`NODE_ENV=production` unless `AGENT_AUTH=api`, `RUNNER_SOCKET` and `GAMES_PUBLISH=r2` are set, or if
it finds a Claude login (`CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_OAUTH_REFRESH_TOKEN`,
`ANTHROPIC_AUTH_TOKEN`, a `.claude/.credentials.json`, or an `sk-ant-oat…` token as the API key), or
`DEV_AUTH` or `AGENT_FAKE` (a fake-run server would charge credits for demo builds). Tried one by
one on 2026-10-17 (it even found the login file on Luka's PC); `deploy.mjs api` also stops unless the
live `/health` says `agent: "api"`.

**How a run reaches the model without the key.** Each run gets a token (`tp-run-…`) as
`ANTHROPIC_API_KEY` and the proxy as `ANTHROPIC_BASE_URL` (the Agent SDK's hosting guide: "set
`ANTHROPIC_BASE_URL` to route model calls through a proxy that injects the key outside the container").
The proxy swaps in our key. A token works only while its run lasts (≤ 45 min), only for
`POST /v1/messages` (+ `count_tokens`), only for the run's model family plus Haiku, at most 4 calls at
once and 1,000 in all; a body that asks for Anthropic's server tools (web search, web fetch, code execution, an MCP
server), a container or fast mode is a 403 (review 11-30: the runner's way to the internet, or past the meter), and so is a
picture or document given by an address or a file id instead of sent whole (12-26: a few bytes for up to a million tokens). Tested with the real Claude Code binary against a mock Anthropic: it needs only
`POST /v1/messages`, and only our key reached upstream.

**Metering.** The proxy reads the `usage` of every answer it relays (a JSON answer's `usage`; a
stream's `message_start` and `message_delta` events, cache fields included; it asks upstream for
uncompressed answers so it can) and prices it per family with `src/credits/prices.ts` (CLAUDE.md's
table; Haiku ×5 above 100K input tokens in one call). The charge is the larger of what run.mjs reports
and this count, so model calls the agent's shell makes on its own are paid for too; the count is
stored as `Message.meteredUsd`. This exists only where the proxy runs, i.e. the live server: on Luka's
PC the agent runs on the Max login and never goes through the proxy, so `meteredUsd` is null there.
`npm run test:proxy` proves it against a mock.

**What this protects against:**
- The agent (a player's prompt, or a prompt injection) reading our secrets: the database URL, R2 keys,
  Supabase key and Anthropic key are not in the runner container at all, in no variable, file or process.
- Stealing the API key: the agent only ever has its run token, which dies with the run.
- Reading or changing other players' games: a job's user owns only its own folder; the projects folder
  can't be listed; every other folder belongs to the API's user, mode 700. The check's hidden browser
  takes its DevTools commands over a pipe (`--remote-debugging-pipe`, fds 3 and 4), not a localhost
  port, and its file server answers only under a random path (`packages/agent/tools/web.mjs`): all
  jobs share the container's loopback, and a port or a plain path would have let one run drive
  another run's browser or fetch its game.
- Sending data out: the runner has no route to the internet.
- Leftovers between jobs (background processes, temp files, a browser): removed after every job. On
  Linux the browser is started under a watchdog that kills its whole process group the moment its
  check.mjs dies, SIGKILL included; the cross-process browser lock is off in the runner
  (`TYPEPLAY_BROWSER_LOCK=0`: the container caps CPU, and a lock a dead job left in a shared folder
  would be one no other job's user could remove).
- Builds starving the API: the runner is capped at 3 of 4 vCPUs and 5.5 of 8 GB; one job at 512
  processes, one game folder at 512 MB. Inside that cap the checks pin no cores (`TYPEPLAY_SERVER=1`; until 2026-10-27
  they kept a PC's 4 cores "free" and every check shared one vCPU).
- Spending through the proxy on the side: metered and charged (above).
- The Max login reaching the server: the guards above, and `deploy.mjs api` copies only named keys.

**What it does not protect against yet** (next step: a container or a gVisor/Firecracker sandbox per run):
- A Linux kernel bug: all jobs share the server's kernel. An exploit from the agent's shell could become
  root in the runner and then read every game folder (still no secrets: those are in the other container).
- Runs crowding each other: they share the runner's 5.5 GB (the kernel kills game work first), so one
  runaway run can fail another run, but not the API; and there is no disk quota per job: the runner counts each job's
  files (game folder, home, temp folders; every file at least 4 KB) every 10 s and stops it past 4 GB
  (`RUNNER_MAX_JOB_DISK_MB`), so six jobs can still take ~24 GB before they are stopped (review 11-30).
- A game running code in players' browsers: by design, on its own origin (typeplay.dev).

Locally nothing changes: runs are child processes as before. With `AGENT_AUTH=api` and a key in the
root `.env` the proxy also runs on this PC (127.0.0.1:8787), so the live auth path can be tried here.
`runner.mjs` runs only as root on Linux: in the container, or in WSL for tests (`wsl -u root`).

## Android export (package 7, 2026-10-18)

The spec is `docs/android-export-design.md` (the facts `docs/research/android-export-2026.md`); the contract's
"Android export" block in `packages/shared/src/index.ts` lists the routes. Built here: the server side. The web screens
(§11 of the design) are in `apps/web` (its README, "Export to Android"); the legal line waits for Luka's yes.

**What happens** (`src/android/`): paid plans only (Free: 403 `plan_no_export`), no credits charged.

1. **Setup** `POST /projects/:id/android`: the package name (default `app.typeplay.<slug>_<projectId>`, or the user's own;
   rules in `runner/android-prepare.mjs` `packageNameProblem`: reverse-DNS, lowercase, 3-80 chars, no `com.example.` /
   `com.android.` / `android.` / `com.google.`, unique across TypePlay → 409 `name_taken`), the app name (≤ 30), and the
   **upload key**: the signer runs `keytool -genkeypair` (RSA 2048, 10,000 days, alias `upload`, a 32-letter password
   made here), the keystore comes back as bytes + the certificate's SHA-256 and is stored **sealed** (`crypto.ts`:
   AES-256-GCM under `ANDROID_KEY_MASTER`, the project id as associated data, a key-id byte for rotation) in
   `AndroidKey.blob`. `PATCH` changes the app name, the icon (a square PNG ≥ 512, ≤ 1 MB, base64) and the package name,
   which locks after the first AAB (`packageLockedAt`; then `confirmPackageChange: true`, since a new name is a new app
   on Play).
2. **A build** `POST …/android/builds { format: apk | aab, version? }` (202): the build number is `AndroidApp.versionCode + 1`
   in the same transaction as the row (never reused), the id `<projectId>-a<versionCode>`, the version name
   `<versionN>.<versionCode>`. Guards: one build per game at a time (409 `busy`), not while the game is being changed
   (409), one a minute per game, 10 per game and 30 per user a day (429 `too_many`). The queue is the `queued` rows
   (oldest first; a game with a run going is skipped and tried again every 5 s, dropped as `queue_full` after 30 min);
   a row is claimed (`queued` → `running`) and a Stop on a queued row (`queued` → `cancelled`) are each one conditional
   update on `status = queued`, so a Stop that lands as the queue picks the build up either stops the row or goes to its
   job, never both (before 2026-10-18 the Stop could be overwritten and the build ended `done`);
   `MAX_ANDROID_BUILDS` (1) run at once; a running build **reserves the project** (`RunRegistry` purpose `export`:
   chat, restore, download and delete answer 409 busy with the Android wording; `ProjectSummary.status` is
   `"exporting"`) and counts as two run slots against `MAX_RUNS`.
3. **The job** (`job.ts` → the runner's `android` kind, `runner/runner.mjs`; on this PC the same steps as child
   processes; `ANDROID_FAKE=1` a stub): as the job's throwaway user, `git archive <commit> | tar -x` into a scratch copy
   (committed files only, no hooks), `runner/android-prepare.mjs` (deletes a planted `android/`, strips every Android
   preset the agent may have written and appends the server's own, turns on ETC2/ASTC import, sets the orientation if
   missing, writes `export/.gdignore`, makes the launcher icons with `runner/android-icons.gd` from the picture the API
   passed (the user's PNG, else the game folder's `export/screenshot-start.png`, else the published poster; the
   placeholder set from `deploy/api/android/icons` when none or when Godot can't read it; since 2026-12-04 the game's icon comes first: "The game's icon"), hides Godot's boot logo when the
   game names no boot picture of its own (`boot_splash/show_image=false`: the app opens on its icon, then the game; 11-21), for AAB copies the Gradle seed
   into the job's home), `godot --import`, **the close check** (`packages/agent/tools/exit-check.mjs`, below),
   `godot [--install-android-build-template] --export-release Android`
   (**unsigned**: `package/signed=false`; AAB through Gradle offline from the copied seed), then the file is copied to the
   game's gdignored `export/android/unsigned-<id>.<ext>`, which the API reads (`files.ts`, ≤ 300 MB) and removes. The job's
   env adds `JAVA_HOME`, `ANDROID_HOME`, `GRADLE_USER_HOME=$HOME/.gradle`, `GRADLE_SEED`, `ANDROID_ICONS`; the runner runs
   one Android job at a time (`MAX_ANDROID_JOBS`), 15 min each (the API kills at `ANDROID_BUILD_TIMEOUT_MIN` = 14), and
   refuses to start with `ANDROID_KEY_*`, `GODOT_ANDROID_KEYSTORE_*` or `SIGNER_*` in its environment: **no key, password
   or socket ever reaches the runner**, and the job body carries only the icon (≤ 1 MB).
4. **Signing** (`signer-client.ts` → `signer/signer.mjs` over `SIGNER_SOCKET` live, `tools.ts` in-process here): the API
   puts the unsigned file in `EXPORTS_DIR/<id>/`, opens the sealed key and sends the bytes + password in the request;
   the signer first **inspects the unsigned file** (`aapt2 dump badging`, `zipalign -c -P 16 4`, the zip's `lib/<abi>/`;
   or `bundletool dump manifest` + `dump config` + every `.so`'s ELF LOAD alignment) and **refuses to sign** one that is
   not what the API asked for (`inspect.ts` `mismatches`: package, version code and name, debuggable, target SDK < 36,
   ABIs other than arm64-v8a, any permission, no 16 KB alignment → the build fails as `mismatch`, logged as a possible
   tamper); then `apksigner sign --ks-pass stdin` (APK) or `jarsigner -storepass:env` (AAB), verifies the signature and
   that its certificate is the game's key (`apksigner verify --print-certs`; `jarsigner -verify` + `keytool -printcert`
   on the signer's block), and writes `signed.<ext>` + `inspect.json`. The keystore is on disk (0600, the signer's tmpfs)
   only while a tool runs.
5. **Stored** (`store.ts`): `ANDROID_STORE=folder` → `data/android/<projectId>/<id>.<ext>` (served by the API);
   `r2` → the private `typeplay-exports` bucket (`android/<projectId>/<id>.<ext>`; read back through a presigned link, see
   Downloads; with `ANDROID_FAKE=1` the bucket is a folder, `data/android/_r2/`, so the e2e runs these paths without R2). The row gets
   `path`, `bytes`, `sha256`, `checks` (inspect.json), `expiresAt` = +30 days; the hourly sweep deletes expired files and
   marks the rows `expired`. Every transition is written, then emitted on the project's event stream as
   `{ type: "android", build }` (no new SSE plumbing; the Android page refetches `GET /projects/:id/android`).
6. **Downloads**: `GET …/builds/:bid/download` (the signed file, `Content-Disposition` `<slug>-v<versionCode>.<ext>`, APK as
   `application/vnd.android.package-archive`; 410 when expired); `POST …/builds/:bid/link` → a 10-minute no-sign-in URL,
   **always the short `${API_PUBLIC_URL}/android/dl/<token>`** (~80 characters, a 32-byte token; the site draws it as a QR
   code, whose encoder stops at 213 bytes, and a presigned URL is ~450). What opening it does depends on where that build's
   file is (its row's path): in the folder store the API streams it (`Cache-Control: no-store`); in R2 it answers a **302 to a
   presigned GET made at that moment** (`Cache-Control: no-store`, `Referrer-Policy: no-referrer`; the URL lives 5 minutes at
   most and never past the link's own 10: `links.ts` `presignSeconds`; the filename rides in
   `response-content-disposition`), so every visit gets a fresh one. Checked on every opening (`downloadByToken`): the token
   has not run out, it is for that one build, and the build's row is still `done` with the same path (the 30-day sweep or a
   deleted game can take the file within the link's ten minutes: 404). Links live in memory (see "Left for later");
   `ANDROID_LINK_SECONDS` (only with `ANDROID_FAKE=1`) shortens the life for the e2e's expired-token case.
   `GET …/android/icon` → the app's icon picture as `image/png`, owner only (404 for another user or before setup): the
   PNG the user uploaded, else the start-screen picture a build would use as the launcher icon's source (the game folder's
   `export/screenshot-start.png`, then the published poster; uncropped, Godot crops it at build time), 404 when neither;
   `Cache-Control: private, max-age=300`, `Vary: Authorization`, `nosniff`. The site fetches it with the sign-in header and
   shows it from an object URL (the "This app" card, so an uploaded icon shows on later visits too).
   `GET …/android/key` → a zip with `<slug>-upload-key.jks` (PKCS12) + `README.txt` (alias, password, fingerprint, the
   design's plain-English text incl. the Play upload-key reset path), 5 downloads a day, counted on the row.
   `GET /me/export` lists the package, the fingerprint and the builds, never the key; deleting a game cancels its builds
   and removes `data/android/<projectId>/` (or the R2 objects) with the rows (cascade).

**No store build of a game that crashes when it closes** (Luka, 2026-11-17, after Black Hole Galaxy 1.3 crashed at every
Back on Android and swipe-away on iPhone: Play's crash rate 3.90% against Google's 1.09% line; its fix and test are
`games/BlackHoleGalaxy-godot` commit `ac5b737`). Godot 4.7.2 frees each script before the static vars of the others when
a game shuts down, and a lambda (`func(…)`) freed after its own script crashes that shutdown. Every store export runs the
close check (`node packages/agent/tools/exit-check.mjs --godot <exe> <copy>`) after the import and fails as `game` (its
lines start `[close]`) when (1) the code puts a lambda where it can outlive its script: a static var (directly, or an
Array, Dictionary or object one holds), an engine singleton's signal or meta, a plugin's object or class (a `class_name`
under `addons/`) or a native plugin (`Engine.get_singleton`); or (2) the game, run headless for 300 frames with
`--verbose` and quit, exits other than 0 or prints Godot's "orphaned lambdas" line. Android today; iOS and Steam exports
run it before their export when they come. Measured 2026-11-17 on Godot 4.7.2, Windows and the server's Linux build: a
lambda from another script kept in a static var (directly, in an Array or Dictionary, through a static function, inside an
object, or wrapped in a second lambda as in BHG), connected to `Input`'s signal or put in `Engine`'s meta crashed at every
close (Windows: an access violation; Linux: SIGABRT); a method in the same place, a member var, the scene tree's signals,
a coroutine waiting on a singleton's signal and a script's own lambda in its own static var did not. The "orphaned
lambdas" line never printed before the crash, so the exit code is what shows it. The game agent's check runs the same
(`packages/agent/tools/check.mjs`: the code half on every game, the exit code of its first run and of every feature test)
and its rule is in `packages/agent/rules/GOTCHAS.md`. `lib/looks.gd` keeps the draw functions of looks not baked yet in a
static var; since 2026-11-17 it lets them go as the game starts to close (before, a look added and never baked crashed the
close). TypePlay's Android export adds no native plugin (no ads, billing or analytics). Godot 4.8 carries upstream fixes
for this kind of crash (PRs #122533, #120976), not checked yet. Tests: `packages/agent/tests/exit-check.mjs` (bad samples
fail, good ones pass; the run half with Godot) and the classifier's `[close]` cases in `test/android.mjs`.

**Failure codes** → one sentence each (`FAIL_TEXT` in `android.service.ts`): `toolchain` (ours; logged at error level),
`game` (Godot's script/export errors; the first error line is in the message and appended to
`data/agent-logs/errors.jsonl` as `kind: "android-export"`), `gradle` (anything else from the job), `timeout`,
`mismatch`, `sign`, `store`, `interrupted` (rows left `running`/`signing` by a restart), `queue_full`; `logTail` holds the
last 4 KB of the job's output (full log `data/logs/android-<id>.log`). `/health` gains `android: { enabled, running }`;
`GET /me` gains `features: { android }` (false when the server has no toolchain: the site hides the pill).

**Env keys**: `ANDROID_EXPORT=1` turns it on and then needs a 64-hex `ANDROID_KEY_MASTER` (`node deploy/deploy.mjs android-key`
writes one into the root `.env`; `ANDROID_KEY_MASTER_PREV` for a rotation: the old master, which upload keys open with
until the API's next start seals them again under the new one); live, `SIGNER_SOCKET`
(`/run/typeplay-signer/signer.sock`), `EXPORTS_DIR` (`/exports`, a volume shared with the signer), `MAX_ANDROID_BUILDS`
(1), `ANDROID_BUILD_TIMEOUT_MIN` (14), `ANDROID_STORE` (`folder` | `r2`), `R2_EXPORTS_BUCKET` (`typeplay-exports`),
`API_PUBLIC_URL` (`https://api.typeplay.app`, for the phone links), `ANDROID_TOOLCHAIN` (the fingerprint every build row
records; unset, the api reads the image's `/opt/android/TOOLCHAIN`, e.g. `godot4.7.2+agp8.6.1+gradle8.11.1+bt36.1.0+sdk36+jdk17.0.20.1+bundletool1.18.3`,
**to confirm on the first deploy**; on this PC the rows say `godot4.7.2+local`, or with the Windows toolchain below
`godot4.7.2+win+jdk17.0.20.1+bt36.1.0+bundletool1.18.3`). On this PC without a signer
socket the same tools run in-process and need `JAVA_HOME`, `ANDROID_HOME` (with `build-tools/`), `BUNDLETOOL_JAR` (and
optionally `ANDROID_BUILD_TOOLS`, `GRADLE_SEED`, `ANDROID_ICONS`); without them `features.android` is false. `ANDROID_FAKE=1`
(refused in production) stubs the job and the signer for the site's development and the e2e. Production refuses
`ANDROID_EXPORT=1` without the master key, the signer socket and the runner socket (`env.ts` `assertAndroidConfig`).

**Disk**: a job's scratch (the game copy, ~1.2 GB seed copy, the Gradle build: ~1.5-2 GB) lives in the job's home and is
wiped with it; the unsigned and signed copies pass through `EXPORTS_DIR/<id>/` (deleted after the build); kept files are
~25 MB each (`data/android/`, 30 days). The image grows by ~2.2 GB (`deploy/README.md`).

**Tests**: `test/android.mjs` (133 checks, pure: the preset writer strips planted Android presets and keeps the others,
the project.godot patch is idempotent and keeps an orientation, the package-name rules and defaults, seal/open with a
flipped byte / wrong project / wrong key / unknown key id, the PNG parser and icon rules, each manifest mismatch kind and
the checks list, the zip reader and ELF alignment, the runner's and compose's secret boundaries, the failure classifier,
and the phone link: its shape (79 characters against a presigned URL's 429 and more), `presignSeconds`, and the service
with a stubbed database and a clock moved by hand: the redirect for an R2 path, a URL cut to what is left of the link's
life, a token refused past its 10 minutes, for another game's row, with the build swept or the game deleted, an unknown
token; and a Stop against the queue: stopped with one conditional update, sent to the job when the queue claimed the row
first, and a row stopped after it was picked up is not started); `test/android-e2e.mjs` (its own API, `AGENT_FAKE` + `ANDROID_FAKE`: Free 403, setup and its 409s, queued →
running → signing → done on the stream with matching rows and green checks, download, the phone link without sign-in,
the key zip and its counter, the AAB locking the package, a tampered manifest → `mismatch`, a game error → `game`, the
one-a-minute 429, chat during a build → 409, cancel, `/me/export`, an interrupted build failed at the next start, delete
removing rows and files; the icon route: the start-screen picture before an upload, the uploaded PNG byte for byte, 404
for another user, before setup and for an unknown game, 401 signed out, the cache headers; then the API restarted with
`ANDROID_STORE=r2 ANDROID_LINK_SECONDS=4` and a fake bucket and fake R2 keys: a build lands in the fake bucket under an R2
key, its link is the short API link, opening it is a 302 with `no-store` to the right object whose SigV4 signature is
checked against an independent computation, a second opening a second later gets a different, fresh URL, a build stored
in the folder before the switch still streams, after 4 seconds the token is refused (404, no redirect), a build swept
meanwhile is refused, delete clears the fake bucket); and the **WSL toolchain test** `scripts/android-check.sh` (`setup` ~1.3 GB of downloads into
`~/tp-android`, `warm` the Gradle seed with internet, `export` the runner's exact steps on a real game, offline in a
network namespace with only loopback, then `scripts/android-sign-check.mjs` signs and inspects with `dist/android/tools.js`).
**Run 2026-10-18 on td2-haiku**: APK 5 s / AAB 36 s (plus 3 s import, 5 s seed copy), 25.4 MB each, peak RSS 716 / 923 MB,
keygen 0.7 s, sign + inspect 0.9 / 5.8 s, all 8 checks green for both formats, the tamper refusal proven. Found on the
way: Gradle's single-use daemon needs a loopback interface (a namespace with no `lo` fails: the containers have it);
`aapt2` prints `minSdkVersion:` for this template; no "Unable to strip" warning appeared without the NDK.

**The real export on Windows** (2026-11-21, HQ job `typeplay-android-golive-20261121`): `scripts/android-setup-win.mjs
setup` puts the toolchain in `%LOCALAPPDATA%\TypePlay\android` (Temurin JDK 17.0.20.1, the SDK's command-line tools and
licences copied from Android Studio's SDK, build-tools 36.1.0, platforms android-36, bundletool 1.18.3 checked by hash, the
Android templates, a Gradle seed); `warm` fills the seed with internet once and then proves it offline. `env` prints the
variables; `toolchainEnv()` gives them to scripts. Two Windows traps the job now handles (`job.ts` `startLocal`): Godot
reads its editor settings (the JDK and SDK paths) and templates from `%APPDATA%\Godot`, so each job's Godot gets an APPDATA
of its own, with the templates hard-linked in; and Git's GNU tar takes `C:\…` for a remote host, so tar extracts in its
own working folder from `-f -`. **`npm run test:android:real`** (`test/android-real.mjs`, needs the toolchain and `npm
run build`): its own API and database, a Medium user, one of our games laid in by the fake agent's `FROM:<output folder>`
word (Rooftop Ninja, `packages/agent/output/fix-show-runner`, by default; no AI called), setup, a real APK and AAB with
every check, downloaded with the logs and `summary.json` into `data/android-real/<time>/`. **Measured 11-21**: APK 30 s
(26 s export, 4 s signing), AAB 200 s (191 s, 9 s), 26.7 MB; 109 s and 277 s with the PC at full load (Gradle on Windows
is several times slower than in WSL). The live image exports the same game's APK in 12 s (prepare 0.7, import 4.1, close
check 0.7, export 6.7; a throwaway container with the runner's caps, no network). **On the emulator** (the BHG AVDs,
`-read-only -no-snapshot -no-snapshot-save`, and `-gpu host`: SwiftShader's 261 fragment uniform vectors break Godot's
canvas shader, a grey screen), the arm64 APK runs on x86_64 Android 16 through its ARM translation; `adb install` and
bundletool `build-apks` + `install-apks` (the upload key from the key zip) both install, Back ends the game
("OnGodotTerminating"), and `am stack remove <task>` stands in for a swipe-away. The AVDs are Google APIs images (no Play
Store), so Play Protect's wording needs a real phone (parked #14).

**Differences from the spec, and what is left**: Temurin JDK 17 tarball instead of Debian's package (self-contained,
copies between stages, the same bits as the WSL test); the migration is `20261021000000_android` (after the billing
one); `AndroidBuild.id` uses the build number as its sequence; the queue skips a busy game instead of blocking behind it;
the checks list comes from `inspect.json` through `checksOf` at read time. Not built: the legal line of §11, the
`admin android rekey` command (the key-id byte is in place), `test/signer.mjs` with a JDK (the WSL sign check covers it),
the e2e cases inside `test/e2e.mjs` (they live in `test/android-e2e.mjs`), the image's self-test on a real Docker (written
in `deploy/api/android/steps.sh`, **to confirm on the first `deploy.mjs api`**), `bundletool dump config` showing
`PAGE_ALIGNMENT_16K` was **confirmed** in WSL (the AAB passed `pageAlign16k`), the R2 store against the real bucket
(`api-setup --yes` creates it): the redirect, the presigned URL's shape and its SigV4 signature are tested here against a
fake bucket; **to confirm on the first deploy**: that R2 accepts the presigned GET, and an upload and a delete. Admin:
`npm run admin -- android builds <projectId>` and `android toolchain`.

## The Google Play publish wizard (2026-11-22)

HQ job `typeplay-play-wizard-20261122`; the contract is the block "Added 2026-11-22" in `packages/shared/src/index.ts`
(routes and types), the site's side is `apps/web` (`/games/<id>/android/play`, `/privacy/<id>`). Owner only, paid plans
(Free: 403 `plan_no_export`), Android set up first (else 404), 503 `android_off` where Android export is off. No AI, no
credits: every text is drafted by code.

**What happens** (`src/play/`):

- `logic.ts` (pure, no Nest, no database; each rule's R-number from the wizard's research in a comment): the drafts (title
  ≤ 30 from the app name, emoji out; short ≤ 80: the game's public line when it fits and makes no claim, else the genre's
  line + "Plays offline, no ads."; full ≤ 4,000: the line, the genre, "How to play" from NOTES.md's `## Controls` touch
  lines only (keys, mouse and developer notes taken out; each line rewritten as player sentences: no `Phone:` label, "/"
  as "or", ALL-CAPS buttons capitalised, a line it can't make a sentence of left out), and the true facts: offline, no ads, no purchases, no sign-in,
  nothing collected), the category by genre, the privacy policy (only what is true of an exported game: no permissions,
  no internet, no ads, accounts, analytics or third parties; the owner's name and email, or `[your name]` /
  `[your email]` until typed), the content-rating answers by genre and tags, the pre-upload check (20 items: the AAB's
  9 file facts, 10 listing items, the rating; without a usable AAB the file group is the package and one `aab` todo line
  saying why; the icon a warning while it is cut from the start screen; a sure claim in the title fails, a possible
  brand is a warning that says "may"), the 7 step statuses, and the strict PATCH validator (unknown keys and bad
  values: 400 `bad_request`, the message starting `<field>: `; objects merge one level deep, `null` clears).
- `pictures.ts`: the **store icon** made on request from the launcher icon's source (`AndroidService.iconFor`: the owner's
  PNG, else the game's icon (2026-12-04, "The game's icon"), else the start screen): the centre square, 512×512 32-bit PNG on its edge colour, ≤ 1024 KB (quantised if a noisy
  picture needs it), cached by the source's sha256 (64 kept). Never stored.
- **The pictures job** `POST …/play/pictures` (202): the feature graphic (1024×500) and 2-8 screenshots (exactly
  1080×1920 or 1920×1080, PNG, no alpha) of the current version, made by `packages/agent/tools/store-shots.mjs`. The
  start screen's shot carries `start: true` and is left out of the default pick while 2 or more play shots exist. On the
  live server the runner's job `store` (`runner/runner.mjs`: git archive → Godot import → web export → the capture tool →
  `export/store/<setId>/` in the game folder; flags checked by `storeArgs`, no secret, 7 minutes at most, the same
  one-at-a-time turn as Android builds); on this PC the same steps as child processes (`job.ts` `startLocal`, a stop
  kills the whole tree); with `ANDROID_FAKE=1` a stub (app-name words `FAIL`, `BADSIZE`, `SLOW` for the tests). Then
  every file is read back with `readGameFile` (no links, a size cap), checked by its own bytes with sharp, stored, and
  the set before deleted. A failed set keeps the set before (`assets.status` `failed` + one sentence why).
- **Limits**: one set at a time per game (409 `busy`), 6 a day per game (rolling 24 hours, 429 `too_many`), not while
  the game is being built or an Android build of it is queued or running (409). The job holds the game like an Android
  build (`ProjectSummary.status` `exporting`; chat and restore 409 with the pictures' own sentence); an AAB asked for
  meanwhile waits in line and starts when the set is done; deleting the game stops the job and removes everything. It
  times out after `PLAY_PICTURES_TIMEOUT_MIN` (6); a set left `making` by a stopped server is failed at the next start
  ("interrupted by a restart"). `{ type: "play" }` on the game's event stream when a set starts, ends or fails.
- **Storage**: one `PlayListing` row per game (migration `20261122000000_play_wizard`: the progress JSON and the set:
  status, version, commit, orientation, files with size, format, alpha, bytes, sha256 and store path, made at, fail
  message, the day's starts), cascade-deleted with the game. The pictures go where Android builds go (`ANDROID_STORE`):
  `data/play/<projectId>/<setId>/<name>` (folders 0700, files 0600) or R2 `play/<projectId>/<setId>/<name>` (private,
  `no-store`); the bucket's 30-day rule now covers `android/` only (`deploy/deploy.mjs`), so a set stays until the next
  replaces it or the game is deleted.
- `GET …/play/files/<name>` (`icon.png`, `feature.jpg`, `shot-N.png`): `private, no-store`, `Vary: Authorization`,
  `nosniff`, inline. `GET …/play/listing.zip`: the icon, the feature graphic, the picked screenshots as `screenshot-N`,
  the three texts, `privacy-policy.txt` and `README.txt` (the Play Console steps in order, Windows line ends); never the
  key (that stays `GET …/android/key`).
- **The hosted privacy page** `GET /public/privacy/:projectId` (no sign-in): only with `PLAY_PRIVACY_PAGES=1` and the
  owner's `hostedPrivacy` on with a developer name and an email; else 404. `public, max-age=60`, `X-Robots-Tag:
  noindex`; it stays up after a downgrade (the owner's live listing points at it). `privacyPage.url` is
  `${SITE_URL}/privacy/<projectId>` (`SITE_URL`, else https://typeplay.app live and http://localhost:3000 here).

**Env keys**: `PLAY_PRIVACY_PAGES` (`1` in `.env.development` and `.env.autotest`; off on the live server until Luka says
yes), `PLAY_PICTURES_TIMEOUT_MIN` (6), `SITE_URL`.

**Tests**: `npm run test:play` (`test/play.mjs`, 280 checks, no database: drafts for every genre and odd names, the touch
lines from NOTES.md (8 real `## Controls` sections from 6 genres in `test/play-controls.mjs`), every way the check fails, rating, steps, every 400, the privacy facts, the icon on fixture PNGs, the
runner's flags against the API's); `npm run test:play:e2e` (`test/play-e2e.mjs`, 129 checks, its own API and database:
who may on every route, state, PATCH after a restart, the job and its limits, files, the zip without the key, the owner's
icon from the same PATCH as the Android page, the words check, How to play from a real NOTES.md, an AAB past its 30 days
before the sweep (expired, 410), the privacy page on and off, the R2 store with a folder for the bucket, delete); `npm run test:play:real` (`test/play-real.mjs`, needs the Android toolchain: one real set of
Rooftop Ninja through the API, the pictures and `summary.json` into `data/play-real/<time>/`).

**Measured 11-22 on this PC** (Rooftop Ninja, landscape, through `cpu.mjs`): 71.7 s (capture 50 s, 3 screenshots) and
73.1 s (capture 62 s, 6 screenshots); 321 CPU-seconds in 39 processes for the second (the software-rendered hidden
browser is most of it); 0.56-1.0 MB stored per set. **What each step costs us**: drafts, check, rating and privacy text
are code (no AI); a picture set is about 5 CPU-minutes, at most 6 a day per game; storage is one set per game, about
1 MB (8 MB × 8 + the feature graphic at the very worst). **Live 11-22** (a throwaway Medium test account's new Fast
game "Berry Fox", landscape): the AAB in 62 s (8/8 checks), the `store` job in the live runner in 42 s and 43 s (6
screenshots at 1920×1080 RGB, the feature graphic 1024×500 JPEG, the icon 512×512 RGBA; the zip 1.6-1.8 MB with the five
picked shots, the texts and README, no key); no credit moved. Found there and fixed (7fca854): the feature graphic now
carries the icon only when it is the owner's own PNG (a start-screen crop put a shrunken title panel on the banner).
The live server stores in the folder; the R2 store is tested against a fake bucket only.

## iOS export (2026-12-14)

HQ job `typeplay-ios-export-20261212`. The design is `docs/ios-export-design.md`, the research
`docs/research/ios-export-2026.md`, the contract the block "Added 2026-12-14" in `packages/shared/src/index.ts`. Owner
only (another account: 404 on every route), the flag off: 503 `ios_off`; Free reads its state, every write is 403
`plan_no_export`. No AI, no credits. Code: `src/ios/`.

**The route, no Mac of ours:** the owner's own App Store Connect **Team key (Admin role)** and own **Codemagic token**,
sealed at rest (AES-256-GCM under `IOS_KEY_MASTER`, AAD per user and kind, `crypto.ts`) and never in an answer, a log
or `/me/export` (only their last 4). Saving the token adds TypePlay's public builder repo (`IOS_BUILDER_REPO`, default
`https://github.com/LukaLazaraS/typeplay-ios-builder`) as an app in the owner's Codemagic account; the four secrets
(issuer id, key id, the .p8, the certificate's private key) go into that app's secure variable group `typeplay`, never
into a build's start request. A build: **exporting** (Godot writes the Xcode project, `job.ts`; then the Xcode project
check) → **uploading** (a zip to R2 `typeplay-exports/ios/<projectId>/<buildId>.zip`, a 3-hour presigned link) →
**building** / **signing** / **publishing** on the owner's Codemagic Mac (workflow `testflight` of the builder repo at
the tag `IOS_BUILDER_REF`, polled every 30 s, stopped after 90 min) → **done**, then TestFlight `processing` → `ready` or
`invalid` (read with the owner's key). One certificate per Apple team: the owner's own private key when they gave one
(`PUT /me/ios/certificate`, checked against the team's certificates), else one we make (RSA 2048, sealed); a build is
refused with 409 `ios_cert_limit` when the team has `IOS_CERT_MAX` (3) and none matches. The build number is
`max(ours, Apple's highest) + 1`, atomically. Limits: 6 builds a game a day, 20 an account, one a game per 10 minutes, 20
key or token saves an hour.

**Fake mode (`IOS_FAKE=1`, refused in production)**: no Godot, Apple, Codemagic or R2; a build walks every status,
`IOS_FAKE_STEP_SECONDS` (default 2) each, and TestFlight turns ready on the next poll. The `.p8` must still be a real EC
P-256 key (any: `crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" })`). Every error has a trigger:

| Where | Trigger | Answer |
|---|---|---|
| `PUT /me/ios/asc-key` | Key ID ending `FAIL` | 400 "Apple refused the key" |
| | Key ID `AGREEMENT1` | 409 `ios_agreement` |
| | Key ID `DEVELOPER1` | 400: the key can't make certificates (needs Admin) |
| | Key ID `CERTLIMIT1` | saved; the team has 3 certificates, none ours: a build answers 409 `ios_cert_limit` |
| `PUT /me/ios/certificate` | Key ID `NOMATCH001` or `CERTLIMIT1` | 400: none of the team's certificates has this key |
| `PUT /me/ios/codemagic` | a token starting `fail` | 400 "Codemagic refused the token" |
| | a token starting `nominutes` | saved; every build fails with `failCode: "minutes"` |
| bundle id | contains `.taken` | register: 409 `name_taken` |
| | contains `.norecord` | app-record and a build: 409 `ios_app_record` |
| | contains `.apple7` | Apple's highest build is 7, so the next is 8 |
| | contains `.invalid` | the build ends done, then TestFlight `invalid` |
| app name | `#fail-<code>` | the next build fails with that `failCode` at its stage: `toolchain`, `game`, `check` (exporting), `upload` (uploading), `credentials`, `codemagic`, `timeout`, `agreement` (building), `signing`, `cert_limit` (signing), `publish`, `app_record` (publishing) |
| restart | a build in exporting or uploading | failed `interrupted` |

The fake `.ipa` link is `https://example.invalid/typeplay-fake/<id>.ipa`; the log route answers the build's log (the
fake's own lines). `npm run test:ios:e2e -w @typeplay/server` runs all of it (after `npm run build`).

**The App Store wizard** (`GET/PATCH /projects/:id/appstore`): the saved progress (strict PATCH, 400 `bad_request` naming
the field), the drafts by code (`logic.ts`: name, subtitle, promo, description, keywords ≤ 100 bytes, category by genre,
copyright, review notes, privacy text, the age-rating answers by genre), the 7 steps and the checks; pictures
(`POST …/appstore/pictures`, 202): the Play wizard's store job with `--device iphone` (`store-shots.mjs`: 1206×2622 or
2622×1206, App Store Connect's required iPhone class), the icon 1024×1024 without alpha (`icon.ts`) from the same
source as Android's; `listing.zip` holds the texts, the icon, the shots and a README in App Store Connect's order.

**Status (2026-12-15):** deployed live with `IOS_EXPORT` unset (off: `/health` says `"ios":{"enabled":false}`, every route
503 `ios_off`). Proven: a real Codemagic build (6b202f23, 2026-12-14) compiled and signed the IPA with the team's one
existing distribution certificate; only the TestFlight publish is unproven, because App Store Connect has no app record
for the test bundle `app.typeplay.test.ios1` and Apple's API can't make one (`docs/parked.md` #30). Checks:
`test:ios` 62/0, `test:ios:e2e` 93/0, the wizard walk-through `apps/web/scripts/shot-ios.mjs` 2639/2639 (every phone
shape × 100/200% text). **To turn it on:** Luka's sign-in and the test app record (#30), one rerun of
`npm run test:ios:real` to Publishing success, the privacy wording (#29), then `node deploy/deploy.mjs ios-key`,
`IOS_EXPORT: "admins"` in `deploy/api/compose.yaml` for a live trial, then `"1"`. Live, the export runs in the runner's
`ios` job (`runner/runner.mjs`, added 2026-12-15; until then the runner refused the kind and only this PC's local path
ran): the game at its commit into the job's home, `ios-prepare.mjs`, `--import`, the close check, `--export-release iOS`
(the Xcode project, no .ipa), copied with its links into the game's gdignored `export/ios/<buildId>/`, which `job.ts`
trims, checks, zips and removes; flags checked as `ios-prepare.mjs` checks them, a 6-minute backstop over the API's 5,
the Android jobs' turn. Tests: `test:ios` (the runner's flags against the API's) and `test:runner` in WSL (a stand-in
Godot: the steps as the slot's user, the delivery, the agent's folder unchanged). The live image still lacks Godot's
`templates/ios.zip` (203 MB; `deploy/api/Dockerfile` unzips web, Android and Windows only) and `IOS_TEMPLATE_ZIP` for the
check's engine reference: both go in with the live trial.

## Windows export and the Steam guide (2026-12-15)

A game's Windows build (one `.exe` with the game inside, zipped with a README) and the `/games/<id>/steam` guide to a
ready Steam page. Same plans as Android: paid plans, no credits; Free reads the guide (GET 200) and every write is 403
`plan_no_export`. The rules the guide states (Valve's, itch.io's, and Microsoft's on SmartScreen and Smart App Control)
are in `apps/web/src/content/steam.ts` `STEAM_RULES`, each with whose page it is (`by`, shown as `<by>'s page`), its URL
and the day it was read. TypePlay never uploads to Steam: the owner uses their own Steamworks account (Steam Direct fee
`APP_FEE_USD`, $100 per app, paid to Valve) and SteamPipe.

**Status (2026-12-22)**: built and checked (HQ job `typeplay-desktop-steam-20261215`, two fix
rounds and a fresh re-check); **live for every paid account since 2026-12-22**. The checks: `npm run test:steam` (unit), `npm run test:steam:e2e`, the walk-through
`npm run shot:steam -w web` (every step at 280, 320, 390 px and a computer, 100% and 200% text, worst-case data; it fails a
date field whose value is clipped, read in the input's own shadow parts, and a split word in a heading, button, label or
the SmartScreen box), and real Windows exports on this PC. **The trial, owner only (2026-12-16, HQ job
`typeplay-desktop-steam-ship-20261216`)**: the API went live (`daf4753`) with `WINDOWS_EXPORT: "admins"` (`/health`
`windows.enabled` true). The job's steps were run by hand in the live runner (its image, Godot and template, as an
unprivileged user, on a scratch copy of Rooftop Ninja's showcase bundle, no game folder or database touched): import 5 s,
close check OK, export 9 s, a 109,208,944-byte `.exe`, a 39,001,066-byte zip; that `.exe` ran on this PC
(`scripts/windows-run-check.ps1`: input, full screen, resize, closed with exit code 0). **Live for everyone (2026-12-22)**:
two owner exports through api.typeplay.app from the signed-in page (Robot Runner 10 s, Spike Cat 3 downloaded with the
page's own button, SHA-256 as shown there); both `.exe`s ran on this PC and closed with exit code 0. Then `WINDOWS_EXPORT:
"1"`, `api` and `site`. (The site's Windows pages were already live since the 12-21 site deploy, while the API was still
owner-only.) **Two icon faults fixed and live (2026-12-22)**: (1) the running window showed Godot's icon: `project.godot` now gets
`config/icon` too, not only the preset's `application/icon` (the file's); (2) the showcase games exported with
`icon: "none"`: `iconFor` now reads the published build's `icon.png` from the bucket when builds are on R2
(`publishedIcon`; Android, Play and iOS exports share it), and an icon over 1 MB is cut to 512 px instead of skipped.
Checked on live exports of Robot Runner (its own icon) and Spike Cat (no icon of its own, so its start screen): the
picture is on the file and in the title bar, exit code 0. **Next**: a Linux build, GodotSteam features (achievements, overlay), keyboard hints instead of touch hints in the Steam
screenshots.

**Env keys**: `WINDOWS_EXPORT` (`1` everyone, `admins` ADMIN_EMAILS only, else off: every route 503 `windows_off`,
`/me` `features.windows` false), `WINDOWS_BUILD_TIMEOUT_MIN` (9), `WINDOWS_TEMPLATE` (this PC's Godot template
`%APPDATA%\Godot\export_templates\4.7.2.stable\windows_release_x86_64.exe` by default), and for dev/tests only
`WINDOWS_FAKE=1` (refused in production): a small real zip after 1.5 s; a game named with `FAIL` fails, `SLOW` takes 8 s.
`scripts/local-site.mjs` turns it on for http://localhost:3000; live it is `1` since 2026-12-22, `admins` 12-16 to 12-22 (`deploy/api/compose.yaml`).

**Routes** (contract in `packages/shared/src/index.ts`, `SteamState`):
- `GET /projects/:id/steam`: the build, the picture set, the six steps in Valve's order (build, account, pictures,
  texts with the store page's review and Coming Soon at its end, upload, release; progress is saved by field, so a guide
  saved in the earlier order reads the same) with todo/done/attention, the saved progress, the drafts (short text, About this game, Steam's and itch.io's
  AI answers), the SteamPipe build script and command, and the earliest release day from Valve's waits.
- `PATCH /projects/:id/steam`: saves progress (ticks, App ID and depot ID as digits, the fee and Coming Soon days, the
  edited texts; strict keys, 400 names the field). It lives in the `SteamGuide` row, so it survives a reload and another
  browser (the page's `?step=` opens a step).
- `POST /projects/:id/windows/build` 202: one at a time per game, 409 while the game changes or another export runs
  (an Android build, store pictures), 429 after 10 a day. Done is pushed as `{type:"steam"}` on the game's event stream.
- `GET /projects/:id/windows/download`: the zip, `<slug>-windows-v<n>.zip` (410 past its 30 days or when gone).
- `POST /projects/:id/steam/pictures` 202 (6 sets a day): the runner's store job with `--device steam`, a mouse instead
  of touch so no touch buttons show: 5-8 screenshots at 1920×1080 and the seven capsules at Valve's sizes (header
  920×430, small 462×174, main 1232×706, vertical 748×896, library capsule 600×900, library hero 3840×1240 with no
  text, library logo 1280×720 PNG). `GET /projects/:id/steam/files/:name` one picture, `GET .../steam/pictures.zip`
  everything for the store page (pictures, texts, AI answers, the `.vdf`, a README).

**The job** (`src/steam/job.ts`; live the runner's `windows` kind in `runner/runner.mjs`, 10-minute limit, sharing the
Android jobs' turn): the game's commit archived into a scratch folder, then `runner/windows-prepare.mjs` (our "Windows
Desktop" preset replaces any of the agent's: x86_64, `embed_pck` so it is one file, no console, not signed,
`modify_resources` for the icon and version; `project.godot` gets the game's name, no Godot boot logo, no editor plugins,
and the `TypePlayDesktop` autoload from `runner/windows-desktop.gd`: on Windows only it shrinks a window bigger than the
screen to 90% of it, keeping the shape, and F11 / Alt+Enter toggle full screen; closing is the window's X or Alt+F4,
because Esc is often the game's pause), `godot --import`, the close check (the same exit check as Android, so a game
that crashes at close fails here), `--export-release "Windows Desktop"`, and `runner/windows-pack.mjs` (the `.exe` and a
README saying what Windows SmartScreen shows for an app that isn't well known yet (Microsoft: a reputation check, not a
missing signature alone), to click "More info" then "Run anyway", and that Windows 11's Smart App Control can block an
unsigned app with no way through but turning it off; the guide's build step says the same with Microsoft's pages). The API
keeps the latest build in `data/windows/<projectId>/` for 30 days or until the next one (sha256 recorded).

**Icon and version**: Godot 4.7 sets the `.exe`'s icon and version info itself (`application/modify_resources`), no
rcedit or Wine: checked on this PC (Explorer's icon and VersionInfo `FileVersion` `<version>.<build>.0.0`, ProductName
the game's name). On the live Linux runner the version info takes (2026-12-16: ProductName "Rooftop Ninja",
FileVersion 1.0.0.0, read on this PC from the live-built `.exe`); so does the game's own icon (2026-12-22, Robot Runner and Spike Cat,
read from the live-built `.exe`s); with none, the build still works with Godot's icon. The icon is the game's own (as Android's launcher icon), else its start
screen.

**Disk and time**: the server image adds only `windows_release_x86_64.exe` from the templates, 109,268,480 bytes
(104.2 MiB). An exported `.exe` is about 109 MB; the zip about 37-39 MB. On this PC (12 cores, BelowNormal) a build took
27-41 s through the API (import ~9 s, close check ~6 s, export ~18 s, zip ~3 s).

**Tests**: `npm run test:steam` (144 unit checks: the PATCH validator, steps and Valve's waits, the SteamPipe script, the
store texts, the AI answers for each kind of game, the preset and `project.godot`, the helper without lambdas, the zip
read back, the runner's flags against the API's, the capsule sizes), `npm run test:steam:e2e` (47: fake job and
pictures on an API and database of its own), and on Windows `node packages/agent/tools/cpu.mjs npm run
test:windows:real -w @typeplay/server` (the real export of Rooftop Ninja and Gem Crush through the API, then
`scripts/windows-run-check.ps1` starts each `.exe`, sends input, takes pictures, full screen, a resized window, closes
it with WM_CLOSE and reads exit code 0; files in `data/windows-real/<time>/`).

## Admin panel (2026-12-11)

`typeplay.app/admin` (app builds; `apps/web/src/app/admin/`): Luka's numbers, every user and game, the gallery's order,
issues and where sign-ups come from. Never indexed (`robots: noindex, nofollow`), linked from nowhere, not in the sitemap.

**Access.** Every `/admin/*` route is `@Public()` for the app-wide guard and has its own `AdminGuard`
(`src/admin/admin.guard.ts`): it reads the token itself, and no token, a bad token or an email not in `ADMIN_EMAILS`
(`deploy/api/compose.yaml`; comma-separated, lower case) all get the same **403 `admin_only`**. The pages ask
`GET /admin/me` first and show the site's "No such screen" to anyone the API refuses. `test/admin-e2e.mjs`
(`npm run test:admin:e2e`) checks every route for signed out, a bad token and a normal user.

| Page | API | What it shows |
|---|---|---|
| Overview | `GET /admin/overview` | Today (since 00:00 UTC), 7 and 30 days: visitors and page views (Cloudflare), sign-ups, active users (sent a message or their game was played; daily, weekly, monthly), builds started / built / failed, plays (all, gallery), income before tax, refunds and chargebacks, net, AI spend (the larger of reported and metered, as the charge), net minus AI, credits sold / given free / used, income by plan and pack (30 days), the 30-day funnel visitors → sign-ups → first build → paid, all-time totals, and the daily health report's text for the last 24 hours |
| Users | `GET /admin/users?q=`, `/admin/users/:id` | Search by email, name, id or source; plan, credits, games, builds, failed, paid, last active, source. One user: their games, runs, payments, feedback |
| Games | `GET /admin/games?q=&state=&genre=&owner=`, `/admin/games/:id` | Every game, private ones too; filter by private / shared / in the gallery / hidden, genre, owner. One game: Play any version (the games origin's `play.html?g=<buildId>`), the share page, its chat log, runs and costs, Android builds, reports |
| Gallery | `GET /admin/gallery`, `POST /admin/gallery/:id {action}` | The gallery as `/explore` shows it by default; the hidden ones; ours not listed; players' shared games not listed |
| Issues | `GET /admin/issues` | Failed builds (30 days) grouped by their answer's first line, runs our server stopped and ran again (attempt 2), gallery reports, feedback, refunds and chargebacks, failed Android builds; each row opens its game or user |
| Marketing | `GET /admin/marketing` | Sign-ups (90 days) by source with first builds, payers and income; genres; the top first prompts and their words (counts and words only, no names) |

**Gallery writes** (`src/admin/admin-gallery-panel.ts`; each writes a `BillingAudit` row `panel_gallery_<action>`). A
player's game goes in the gallery only on its owner's yes (the terms), so: `hide` / `unhide` only a game its owner listed
or one of ours; `pin` / `unpin` / `up` / `down` only a game in the gallery now; `list` / `unlist` only ours (the showcase
account and the ADMIN_EMAILS accounts); for a player's shared, built, unlisted game only `ask`. Anything else is **403
`not_opted_in`**. Pins (`Project.galleryPin`, highest first) lead `/explore`'s default order (popular), then plays this
week; the cursor carries the pin. **Ask the owner** sets `galleryAskAt` and sends a push (if they have it on); the site
shows the owner a toast on every page (`components/app/GalleryAsks.tsx`, `GET /me/gallery-asks`) with **Allow** (lists
it, as the Share menu does) and **No thanks** (`galleryNoAt`: we don't ask again), `POST /me/gallery-asks/:id {allow}`.

**Sign-up source.** The first page a browser opens keeps the first `utm_source` or `ref` (else the referring site's host)
in its storage (`apps/web/src/lib/source.ts`; no cookie, nothing sent before sign-in); signed in, the site sends it once
(`POST /me/source`), and the API keeps it on `User.signupSource` only if none is set and the account is under a day old.
Links for posts and ads: `https://typeplay.app/?ref=tiktok` or `?utm_source=youtube`.

**The Overview without the panel** (for HQ, no `/admin` sign-in): `npm run admin:live -w @typeplay/server -- overview
[--since YYYY-MM-DD]` (`npm run admin` for this PC's database; `src/admin/admin-overview.ts`). Read only, no
`BillingAudit` row: it prints `GET /admin/overview` as text (the same `AdminService.overview()`; visitors say "not
connected" without `CLOUDFLARE_ANALYTICS_TOKEN` in the root `.env`; the health part is left out, `admin health` prints it)
and then sign-ups by source (`AdminService.bySource`; counts only, never an email) of the accounts that signed up on or
after `--since` (default all time): sign-ups, sent a first message, built a first game (an answer that made a version),
**came back** (a message they sent, a payment or a feedback note on a later UTC day than the sign-up's day; plays don't
count, a play of their game may be someone else's), payments (rows, and paid minus refunds, a chargeback $0). The
showcase account is left out as on the panel; the ADMIN_EMAILS accounts are counted; null sources show as "(none)".

**Visits (Cloudflare).** `src/admin/cloudflare.ts` reads the zone's GraphQL Analytics API (`httpRequests1dGroups`: daily
unique visitors added up over the days, page views, countries), kept 10 minutes. It needs its own read-only token, never
the deploy token (which stays off the server): Cloudflare → My Profile → API Tokens → Create Token → Custom token
`typeplay-analytics`, permissions **Zone · Analytics · Read** and **Zone · Zone · Read**, zone resources Include ·
Specific zone · typeplay.app; put it in the root `.env` as `CLOUDFLARE_ANALYTICS_TOKEN` and run
`node deploy/deploy.mjs api` (an optional key in `api.env`). Without it the panel says "not connected" with these steps.
Checked 2026-12-11: `typeplay-deploy` has no Analytics Read.

**Walk-through.** `node packages/agent/tools/cpu.mjs node apps/web/scripts/shot-admin.mjs [outDir] [--hold]`: a stack of
its own with seeded data, every page at 1440x900 and 390x844 (shots in `.impeccable/review/admin/`); `--hold` keeps it up
and prints the address; sign in there with the dev sign-in as `luka.admin@dev.test`.

## Security review 10-20 (what beta 1 shows the internet)

Read through the code, then tried on an API of its own on this PC: the invite gate on every signed-in route, the routes
without sign-in, ownership on every game route, secrets, the site's redirects and headers.

**Holds, unchanged:**
- **The gate.** The sign-in check is global (`APP_GUARD`) and asks the invite list before the user row is made, so every
  signed-in route (the live-updates stream, downloads, Android, billing, `DELETE /me`) is 403 `invite_only` for an email
  that isn't invited, and no row or credits appear. There are no admin routes over HTTP (the admin is the CLI);
  `ADMIN_EMAILS` is compared lower-cased. Matching: Gmail without dots and +tag (Google can't have two accounts that
  differ only there); a look-alike letter doesn't match. Supabase's own settings (read 10-20 from its public
  `/auth/v1/settings`): Google is the only provider, no anonymous sign-in, email confirmation on (`mailer_autoconfirm`
  false), so nobody can switch their address to an invitee's without that inbox, and Supabase refuses a Google address
  Google hasn't verified. Removing an invite locks the account out at its next request; a live-updates stream already
  open keeps its own game's events until it reconnects (read-only).
- **Ownership**: every game, Android and checkout route goes through the owner check; another user's id is a 404.
- **The address behind the limits** is Cloudflare's `CF-Connecting-IP`, and the firewall takes 80/443 only from
  Cloudflare's ranges (`deploy.mjs` `firewall`). The runner, inside our network, can set the header: hence the per-game caps.
- **Secrets**: none in `/health`, in error answers (an unknown error is one generic sentence; its stack goes to the log),
  in the key proxy's log lines, or in the web bundle (the 10-19 build searched for key prefixes and connection strings:
  none; the Supabase URL and publishable key are public by design).

**Fixed** (each with a test):
1. **The Free kill switch ignored the key proxy's meter** (`runs.service.ts` `aiSpentUsd`). On the live server a Stop, a
   timeout or a crash leaves the agent without its record, so it reports $0 although the model was paid: the $20 a day
   of Free AI (every beta tester is on Free) counted nothing for those, and Stops could spend without limit. Now a run
   counts the larger of what it reported and what the proxy metered. e2e "security review 10-20" (its own API with
   `AGENT_AUTH=api FAKE_METER=1`, a mock Anthropic): a Stop on Free after one $3.00 call is charged 0 credits, stores $3.00
   metered and adds $3.00 to `FreeSpend`; a build with $0.30 metered is charged 5 credits and adds $0.30, not the
   reported $0.14; only our key reaches the model API.
2. **Reports could fill the database**: one per address and game a day, but addresses are cheap (an IPv6 /48 is 65,536
   /64s; the runner can set the header) and nothing capped a game: up to ~100,000 rows a day, against Supabase Free's
   500 MB. Now 20 open reports per game (`MAX_OPEN_REPORTS`); more are thanked and dropped. e2e "the gallery": 25
   reports from 25 addresses, all 204, 20 kept.
3. **A body over the limit was a 500** ("Something went wrong on our side") **and an error with its stack in the log**, for
   anyone, signed in or not (`common/api-error.ts`): now 413 "That request is too big." The limit was also smaller than
   a 1 MB Android icon as base64 (1.4 MB), so icons over ~750 KB failed: now 1.5 MB (`main.ts`). e2e (1.6 MB signed out:
   413 and no stack in the log; 1.2 MB is read) and `test:android:e2e` (a 1,000,000-byte icon uploads byte for byte;
   1.1 MB gets the icon rule's 400).
4. **An open redirect on the site** (`apps/web/src/lib/safe-next.ts`): `safeNext` let `/<tab>/evil.example` through,
   which a browser reads as `//evil.example`, so `/billing/checkout?back=/%09/evil.example` drew its Back links to another
   site, and sign-in's `?next=` used the same check. Now a control or format character, a space or a backslash is refused
   and the result must resolve on this site. `npm run test:links -w web` (22 cases; the old check fails the tab case).
5. **The tests use the live beta's database** (one Supabase project, root `.env`): the e2e's kill-switch check planted $20
   in today's `FreeSpend` and took it out only if nothing in between failed, so a test that died there would pause Free
   builds for real testers until midnight UTC. Now in `finally`; the cleanup also takes out what the meter added.
6. **The gate's test covers the whole contract now**: every signed-in route in its route list (35: the stream, downloads,
   Android, billing), and a new `@Public()` or a second route of main.ts's own fails it (e2e "the closed beta").

**Not changed** (low while the beta is invite-only; the decisions are in docs/parked.md "For Luka's website review"):
- (Ended 10-25: `npm run dev` and the tests have their own databases on this PC, `docs/environments.md`; an API started
  here no longer marks the live testers' builds interrupted, and test games never reach the live gallery.)
- A Stop or a timeout costs the player nothing ("failures are free") though the AI was paid: Free is capped by the kill
  switch (now counting it), a tester moved to Medium isn't.
- The share page's game frame has no `sandbox`: a game's code (Godot's JavaScriptBridge) can send the share page itself
  to another site after a tap.
- Floods without sign-in reach the 1-vCPU API and the site box: a token whose header says HS256 makes us ask Supabase's
  `/auth/v1/user` (no time limit on that call), and `/play/<id>/preview.png?v=<anything>` draws a picture each time. One
  Cloudflare rate-limiting rule (free plan) would cover them.
- ~~The key proxy doesn't meter a streamed call cut by a Stop.~~ Since 12-25 it counts the figures and text that came
  (`Message.meteredUsd`), and the run's dollar limit counts the call's whole reserve. An answer that Anthropic or the
  network broke off counts what is known of it instead (12-26: 2 to 7 of them ended a healthy build at its limit).
- No cap on live-update streams per user (invited users only). `/health` shows the run count and, with billing on, the
  webhook inbox's counts (no secrets). Unsharing a game stops its share page, but its builds stay at
  `typeplay.dev/builds/<id>-v<n>/` for whoever kept the address.

## Left for later

- A container or VM per run (above). Until then: pin the api container's addresses per network
  (compose `ipam`) and bind the REST API to the web network's address only, so the runner reaches
  nothing but the key proxy.
- **A test for the runner**: built 11-30 as `npm run test:runner` (`test/runner-isolation.mjs`, root on Linux: `wsl -u
  root -e <linux node> apps/server/test/runner-isolation.mjs`) and `npm run test:hardening` (the compose file and the
  runner's limits, read as text, anywhere; part of the server's `npm run check`). The history: it was tried by hand in WSL on
  10-17, planned as `apps/server/test/runner.mjs`, run as root in WSL with a temporary `DATA_DIR`,
  `RUNNER_SOCKET` and `RUNNER_HOMES` and a probe `AGENT_SCRIPT` that prints its environment and tries
  things: only `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` and `AGENT_AUTH` arrive from the job's env;
  reading `../<another project>` and `/data/agent-logs` fails with EACCES; after the job the folder is
  uid 1000, mode 0700, with no process or `/tmp` file of the slot's uid left; `git push` and an agent
  job with `--dir` are refused (400); a runner started with `DATABASE_URL` set exits 1; a slot whose
  process survives is retired, not reused. **10-18:** a helper started it and was stopped by a safety
  check while writing the probe script. **10-19:** tried once more on Luka's request and stopped again:
  dropped for good here. Instead: an outside security review of the runner's isolation before the paid
  launch (docs/parked.md), with the 10-17 hand check in WSL and the fixes below meanwhile.
  What it found by reading the code was fixed the same day: the runner now refuses `PADDLE_*` in its
  environment (as `deploy/README.md` says); a job whose stdout or stderr passes 50 MB is stopped, not
  left running to its time limit; a runner restart closes every game folder to 0700 again; the prompt
  is moved into its file before the flag checks (a prompt that is exactly `--dir` no longer gets the
  job refused) and an incoming `--prompt-file` is refused; the check's file server
  (`packages/agent/tools/web.mjs`) refuses an encoded `../` outside the build folder.
- Several API processes: move the in-memory run registry (with its mirror of the build queue), the credit holds and
  the event bus to Postgres or Redis (the ledger itself is already safe across processes: the user-row lock; the queue's
  rows are in Postgres already, and its claims are conditional deletes); the Android
  queue's in-memory parts too (the running set, the phone-link tokens, the key-download counter).
- **A better default Android icon** (seen on the emulator 11-22, HQ job `typeplay-android-golive-20261121`): the
  default is the game's start screen shrunk into the launcher's circle, so a landscape title is cut ("ROOFTOP NI…") and
  its small text can't be read at icon size. The user's own uploaded PNG already replaces it. A square icon the game
  agent draws for the game (its title's first letters and the game's main shape, in the game's colours) would read like
  the icons app builders such as Rork show. Also seen: Godot's exporter leaves a dangling `mipmap/themed_icon` entry when
  no monochrome icon is set (aapt2 warns; nothing points at it), so a monochrome layer for Android 13+ themed icons
  could come with it.
- **Play's two yellow warnings on every TypePlay AAB** (seen on the first Internal testing upload, 11-22, HQ job
  `typeplay-play-internal-20261122`): "There is no deobfuscation file associated with this App Bundle." and "This App
  Bundle contains native code, and you've not uploaded debug symbols." Neither blocks a release, and Godot's AABs have
  no R8 code and always native libraries, so every user's upload shows both. Today: the export's Play checklist should
  say so in one line ("two yellow warnings are normal; publish anyway"), so a user isn't scared off; later: ship a
  native-symbols zip beside the AAB if Godot's Android template ships its symbols (unverified; not built).
  Also seen: Play's create-app form asks for the package name, so the checklist should show it with a copy button; a
  new Internal track says "will not be available to any users" until a tester list exists, so the checklist's first
  step is "add your own Google account as a tester".
- Backups of the API server's `data/` (Hetzner backups, or a nightly copy to R2).
- Paddle: a daily reconciliation job (the verify pull and `admin sync` meanwhile); packs by
  `POST /subscriptions/{id}/charge`. (The billing endpoints and screens are built: payments part 3, 10-18.)
- The privacy policy keeps server logs up to 90 days: nothing prunes `data/logs/` or the live
  `data/agent-logs/*.jsonl` yet (a deleted game's own run logs do go at once).
- The gallery (built 10-18, "The public gallery" above): something that tells Luka of a report (an email, a daily digest)
  instead of `admin gallery reports`; a block that keeps an admin-unshared game from being shared again; the in-memory play
  and report limits move to Redis with several API processes.
- A download zips in memory on the request: fine for today's games (KB to a few MB); stream it if
  games grow toward the 256 MB cap.
