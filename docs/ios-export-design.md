# iOS export to TestFlight: implementation spec (HQ V2 job typeplay-ios-export-20261212)

Written 2026-12-14 by builder A from `docs/research/ios-export-2026.md` (FACT keys: C competitors, A Apple, M Codemagic,
G Godot, B Black Hole Galaxy and the read-only probes of Luka's team, E estimates, Q open questions). Shaped like
`docs/android-export-design.md`, whose patterns it reuses (the runner job, the server-written preset, the output check,
AES-256-GCM at rest, the owner-only routes, the wizard with saved progress). Phase 1 (this doc, the research and the
contract in `packages/shared/src/index.ts`) changed no server or web code; phase 2 builds it.

## 0. The shape, in twelve lines

1. On a paid plan, **Publish on the App Store** on the game page opens `/games/<id>/ios`: a wizard from "do you have an
   Apple account" to a build in TestFlight and a listing ready to submit. No credits, no AI, owner only.
2. The user brings **their own Apple Developer account** ($99/year), **their own App Store Connect API key** (Issuer
   ID, Key ID, .p8) and **their own Codemagic account** (API token; 500 free macOS minutes a month, M5). Both are
   checked when saved, encrypted at rest, never shown again beyond "ends in 4957".
3. Godot exports the **Xcode project** headless in the runner (export project only, G1), from the game's committed files
   at one version, with a preset the server writes. No Mac on our side.
4. The api **checks the exported project** before it leaves the server: bundle id, version, build number, no build
   scripts, no packages or pods, no plugin libraries, the plist's export-compliance and privacy entries (section 5).
5. The project is zipped into the private R2 bucket; the user's Codemagic account builds TypePlay's **public builder
   repo** (only a `codemagic.yaml`, pinned by tag), which downloads the zip from a short-lived presigned link and checks
   its SHA-256 (route (a), M7).
6. The cloud Mac signs with **one distribution certificate per Apple team** (a private key TypePlay makes once per team,
   or the user's own), never a new certificate per build (Apple's cap, A4), and uploads to App Store Connect with the
   user's key. TestFlight internal testing needs no review (A5).
7. Apple's API **can't create the app record** (A3): the wizard registers the bundle id itself, then shows the one hand
   step in App Store Connect with every value to copy, and finds the app by its bundle id when the user is back.
8. Version only goes up; the build number is above both ours and Apple's highest for that app, in one transaction.
9. Status is polled from Codemagic (and Apple's processing after the upload) and pushed on the game's event stream:
   queued → exporting → uploading → building → signing → publishing → done → TestFlight ready.
10. The game is held only while Godot exports (about a minute); the 10-20 cloud minutes build a frozen copy.
11. Behind `IOS_EXPORT` (off live until the real proof passed), with its own master key `IOS_KEY_MASTER`.
12. Later: TypePlay's own Codemagic account as a paid option (credits for the minutes) through the same builder
    interface, and one-click submission through the API once the app record exists (section 19).

## 1. The account decision

- **The user's own Codemagic and App Store Connect key** (HQ's decision, brief). Why it holds: the user owns every
  account Apple and Codemagic see (no TypePlay account in the chain of trust for their app), the minutes are theirs
  (500 free a month covers ~25-45 builds, E2), and our cost per build is under a minute of CPU (E3), so no credits.
  The market asks for less (C6: Rork, Vibecode and FlutterFlow run the build on their own account), so the wizard makes
  step (c) a 2-minute, checked step, and the builder is an interface so the convenience option can come.
- **One builder interface** (`apps/server/src/ios/builder.ts`): `IosBuilderClient { ensureApp(); setSecrets(); start(build);
  status(remoteId); cancel(remoteId); ipaLink(remoteId); stepLog(remoteId) }`. `CodemagicClient(token)` implements it for
  `builder: "own"` (the user's token) and, later, for `builder: "typeplay"` (our token, our minutes, charged in credits
  per `docs/pricing.md` "iOS … is charged in credits for the cloud-Mac minutes"). The build row records which.
- **An API key, never an Apple ID password.** Vibecode, Rork and ShipThis sign in with the Apple ID (a web session
  with 2FA that expires, unofficial, C2/C1/C4). A team API key is Apple's documented route for automation (A1), is
  revocable by the user in one click, and needs no 2FA code mid-build. Its one gap, the app record (A3), is one guided
  hand step (section 16 d).
- **Which key:** a **Team key with the Admin role** (A1: individual keys can't use the provisioning endpoints, and
  "Only the Account Holder or Admin role can create distribution certificates"). App Manager works only when the team's
  certificate already exists and its private key is given (section 8). The save check finds out what the key can do
  (section 16 b) and says which key to make instead.

## 2. Trust boundaries

| Piece | Has | Never has |
|---|---|---|
| runner job `ios` (uid 10001-10008, no internet) | the game at one commit (scratch copy), Godot + the iOS template, the icon PNG the api passed in | any key or token, the master key, R2 keys. Its env refusal regex gains `IOS_\w+\|APP_STORE_CONNECT_\w+\|CODEMAGIC_\w+\|CERTIFICATE_PRIVATE_KEY` |
| api | `IOS_KEY_MASTER`, DB, R2 keys; decrypts a user's key or token only inside the call that needs it (a check, a JWT, a Codemagic request) | Godot; nothing runs inside a game folder or the exported project |
| R2 `typeplay-exports` (private) | the Xcode project zip of one build, under `ios/<projectId>/<buildId>.zip`, deleted when the build ends (lifecycle 2 days as the backstop) | keys |
| the user's Codemagic build (their account, a fresh Mac per build) | the zip (presigned link, 3 h), the user's ASC key and the team's certificate private key as **secure** variables of TypePlay's builder app in that account (M3) | our keys, other users' anything |
| the builder repo (GitHub, public, ours) | `codemagic.yaml`, a README, nothing else | any secret: anyone may read it; builds start only through the API (no webhook: Codemagic adds a public repo without one, M1) |
| Apple | the user's app, certificate, profile, builds | — |

A game's code runs on the cloud Mac only as data (the pck is read by the engine on the phone). What could run at build
time is an Xcode script phase, a scheme pre/post action, a Swift package manifest, a Podfile or a plugin library;
section 5 refuses all of them, and the yaml compiles with the secrets taken out of the environment (section 7). The
worst a prompt-injected game could do is fail its own build.

## 3. The pipeline, end to end

1. `POST /projects/:id/ios/builds` → checks (plan, owner, flag, setup, both credentials' last check ok and < 24 h old
   else re-checked now, bundle registered, app record found, certificate usable, no build of this game on, caps) → in
   one transaction: build number = max(`IosApp.buildNumber`, Apple's highest for the app) + 1, the row `queued`.
2. **exporting**: the runner job `ios` (section 4), the project reserved (`registry.reserve(id, "export")`).
3. The api reads the zip from the game's gdignored `export/ios/` (symlink-safe, cap 400 MB), runs the check (section 5),
   writes `checks`, releases the project.
4. **uploading**: streams the zip to R2 (multipart; `r2Put` takes a Buffer today, so phase 2 adds a streaming put),
   SHA-256 on the way, 3 tries.
5. **building**: secrets current in the builder app (section 6), `POST /api/v3/apps/{appId}/builds { workflow_id:
   "testflight", tag: IOS_BUILDER_REF, environment: { variables, groups: ["typeplay"] } }` (M2; a 402 there means no
   minutes left: `minutes`); the row keeps `codemagicBuildId`; polling every 30 s (every 60 s after 10 min) maps Codemagic's status and step names to
   the row (`building`/`signing`/`publishing` + `step`), each change written, then emitted.
6. **done** when Codemagic says `finished` (its publishing step uploaded to App Store Connect); `minutes` from its
   timestamps; `hasIpa` from its artifacts. The zip is deleted from R2.
7. **TestFlight**: the api polls Apple (`GET /v1/builds?filter[app]=<appId>&filter[version]=<buildNumber>`) every 2
   min for 40 min, then every 10 min up to 4 h: `processing` → `ready` (`VALID`) or `invalid` (with Apple's reason).
8. On any failure: `failed` + `failCode` + one sentence + `logTail`; the zip deleted; nothing retried on Codemagic by
   itself (it spends the user's minutes): "Build again".

## 4. The runner job `ios` and the preset

- Body: `{ kind: "ios", project, args: ["--commit", <40 hex>, "--bundle-id", b, "--version", v, "--build-number", n,
  "--app-name", s, "--team-id", t, "--orientation", "portrait"|"landscape", "--build-id", id], files: { "icon.png": … } }`.
  `LIMIT_MS.ios = 5 min`; the Android kind-level semaphore (one heavy export at a time) and the per-project lock.
- Steps, as the job user in `$HOME/build` (the Android job's shape, `docs/android-export-design.md` §3): (1) `git
  archive` of the commit into `game/`. (2) `node ios-prepare.mjs`: deletes `ios/` and `addons/*/ios*` from the copy
  (Godot iOS plugins are `.gdip` files plus libraries), removes `[editor_plugins]` from the copy's `project.godot` (no
  export plugin runs), strips every `platform="iOS"` preset and appends the server's, writes the icon (below). (3)
  `godot --headless --path game --import`. (4) `godot --headless --path game --export-release iOS $HOME/build/out/<name>.ipa`
  (with export-project-only it writes `<name>.xcodeproj` and the folder, no .ipa, G1). (5) Drop what the cloud Mac does
  not need: the debug xcframeworks and, if Q2 proves it builds, the simulator slice (E1). (6) `zip -r -X -y` (keeps
  Unix modes and symlinks; Q1) into `<dir>/export/ios/<buildId>.zip`.
- The preset (unit-tested as text):
  ```
  [preset.N] name="iOS" platform="iOS" runnable=false export_filter="all_resources"
    exclude_filter="export/*,test/*,NOTES.md" export_path="export/ios/<name>.ipa"
  [preset.N.options]
    application/export_project_only=true  architectures/arm64=true
    application/app_store_team_id="<teamId>"  application/bundle_identifier="<bundleId>"
    application/short_version="<version>"  application/version="<buildNumber>"
    application/targeted_device_family=0   (iPhone; Godot's default 2 adds iPad and its 13" screenshots, G2)
    application/additional_plist_content=""  icons/icon_1024x1024="res://export/ios/icon-1024.png"
    storyboard/use_custom_bg_color=true  storyboard/custom_bg_color=<the game's clear colour>
    privacy/tracking_enabled=false  (collected_data/* all false; the required-reason entries are Godot's own, B5)
    plugins/*=false  entitlements/*=default  capabilities/*=default  (min_ios_version: Godot's default, recorded)
  ```
  `<name>`: `game` (fixed: the scheme and project names in the yaml then never depend on the user's text; the name on
  the phone is `CFBundleDisplayName` from `application/name` = the app name, escaped). `teamId`: learned from the API
  (section 8); `use-profiles` writes the profile's team at build time anyway (B4).
- Icon: `ios-icon.gd` (Godot's `Image`) makes `icon-1024.png`, 1024×1024, **RGB with no alpha** (flattened on the
  picture's edge colour; Apple refuses an icon with alpha, A7), from the same source as the Android launcher icon (the
  user's icon, the game's icon, else the start-screen picture); a placeholder only when there is none.

## 5. The Xcode project check (the api, before upload; `src/ios/inspect.ts`, unit-tested on fixtures)

Fails the build with `check` ("The build didn't come out the way we asked, so we didn't send it. Try again from a
version you trust.") and logs a server warning (the tamper detector) unless every line holds:
- **Files**: only the template's tree (G3: `game.xcodeproj/`, `game/` with Info.plist, assets, `Launch Screen`,
  `dummy.*`, `export_options.plist`, entitlements, `en.lproj/`, `game.pck`, `PrivacyInfo.xcprivacy`, the
  `libgodot.ios.release.xcframework`, `MoltenVK.xcframework`, `libgodot_camera.*`), nothing else: no `Podfile`, no
  `Package.swift`, no `.xcworkspace` beyond the project's own, no file in `dylibs/` but `empty`, no symlink leaving the
  tree, zip entries without `..`.
- **Scripts**: `project.pbxproj` has 0 `PBXShellScriptBuildPhase` and 0 `PBXBuildRule`, and no `XCRemoteSwiftPackageReference`;
  the scheme has no `PreActions`/`PostActions`.
- **Values**: Info.plist `CFBundleIdentifier` (or the pbxproj's `PRODUCT_BUNDLE_IDENTIFIER`) = the row's bundle id,
  `CFBundleShortVersionString`/`MARKETING_VERSION` = version, `CFBundleVersion`/`CURRENT_PROJECT_VERSION` = build number,
  `ITSAppUsesNonExemptEncryption` = false (export compliance answered, A7), `UIDeviceFamily` = 1; `PrivacyInfo.xcprivacy`
  present with `NSPrivacyTracking` false (A6); the 1024 icon in the asset catalog is 1024×1024 with no alpha (PNG
  IHDR colour type 2).
- The engine library's SHA-256 equals the template's (recorded at image build), so a game can't swap the engine.

## 6. Handing it to Codemagic: route (a), one public builder repo of ours

Compared (M7): **(a)** one generic public repo whose yaml downloads the project zip from a presigned link passed as a
build variable; **(b)** a repo per game; **(c)** Codemagic natively. (b) puts every user's game on our GitHub (privacy),
needs 100 MB splitting or LFS (B1), private-repo credentials in every user's Codemagic, and GitHub rate limits; (c)
does not exist: a Codemagic build needs an app linked to a repository and a branch or tag, with no source upload and no
yaml through the API (M7). **(a) wins**, and it is Codemagic's own documented white-label pattern (M7): the repo holds
no user data and no secret, is ours (protected branch, signed tags), and one tag pins exactly what runs.

- Repo `typeplay-ios-builder` (public; Luka's GitHub or a TypePlay organisation: section 20). Files: `codemagic.yaml`,
  `README.md` ("this repo builds TypePlay games in your own Codemagic account; it holds no data"). Releases are tags
  `v1`, `v2`…; the api starts builds on the tag in `IOS_BUILDER_REF`, recorded on each row.
- **Adding it** when the token is saved: `GET /api/v3/user/apps`, reuse the one whose repository URL is ours, else the
  legacy `POST https://api.codemagic.io/apps { repositoryUrl }` (the only add-app route; "preview", M1; that a public
  URL needs no credentials is Q5, settled by the first save). Its id → `IosCredential.codemagicAppId`.
- **Secrets**: an app-level variable group `typeplay` in that builder app (`POST /api/v3/apps/{app_id}/variable-groups`),
  its variables written with `secure: true` (`POST /api/v3/variable-groups/{id}/variables`): `APP_STORE_CONNECT_PRIVATE_KEY`
  (the .p8) and `CERTIFICATE_PRIVATE_KEY` (the team's key, section 8). Codemagic stores them encrypted, never returns
  them ("null for secure variables") and masks them in logs and the UI (M3). The v3 routes live on `https://codemagic.io`
  (the schema's `servers`), the legacy ones on `https://api.codemagic.io` (`api.codemagic.io/api/v3/…` answers
  `404 NOT_FOUND`: the first real proof, 2026-12-14). Written when the token is saved (if the
  Apple key is there) and again whenever the key or the certificate key changes; before each build the api compares a
  hash of what it last wrote (kept on the credential row) and rewrites only on a change. The build names the group in
  `environment.groups`. Secrets never go in the build-start variables: those have no secure flag (M3).
- **Per-build variables** (not secret): `GAME_ZIP_URL` (presigned GET, 3 hours: a free account may queue a while),
  `GAME_ZIP_SHA256`, `BUNDLE_ID`, `TYPEPLAY_BUILD_ID`, `APP_STORE_CONNECT_ISSUER_ID`,
  `APP_STORE_CONNECT_KEY_IDENTIFIER`. The link is a bearer link to one build's Xcode project only, made per build,
  gone with the zip.

## 7. The codemagic.yaml (builder repo; from BHG's, nothing BHG-specific)

```yaml
workflows:
  testflight:
    name: TypePlay → TestFlight
    instance_type: mac_mini_m2          # the free tier's machine (M5)
    max_build_duration: 60
    environment:
      xcode: latest                     # Apple's upload minimum moves up each spring (A8); the row records the version used
      groups: [typeplay]                # secure: APP_STORE_CONNECT_PRIVATE_KEY, CERTIFICATE_PRIVATE_KEY (section 6)
    scripts:
      - name: Download the game         # → building, "Downloading your game"
        script: |
          set -euo pipefail
          curl -fsS --retry 3 -o game.zip "$GAME_ZIP_URL"
          echo "$GAME_ZIP_SHA256  game.zip" | shasum -a 256 -c -
          mkdir game && ditto -x -k game.zip game && rm game.zip
          test -z "$(find game \( -name Podfile -o -name Package.swift -o -name '*.dylib' \) -print -quit)"
      - name: Compile                   # → building, "Compiling" (no secret in this step's environment)
        script: |
          cd game
          env -u APP_STORE_CONNECT_PRIVATE_KEY -u CERTIFICATE_PRIVATE_KEY \
            xcodebuild archive -project game.xcodeproj -scheme game -configuration Release -sdk iphoneos \
            -archivePath "$CM_BUILD_DIR/game.xcarchive" CODE_SIGNING_ALLOWED=NO > /tmp/xcodebuild_logs/archive.log 2>&1 \
            || { grep -E "error:" /tmp/xcodebuild_logs/archive.log | tail -40; exit 1; }
      - name: Sign                      # → signing, "Signing with your certificate"
        script: |
          set -e
          keychain initialize
          app-store-connect fetch-signing-files "$BUNDLE_ID" --type IOS_APP_STORE \
            --certificate-key=@env:CERTIFICATE_PRIVATE_KEY --create
          keychain add-certificates
          xcode-project use-profiles --project game/game.xcodeproj    # also writes $HOME/export_options.plist
          xcodebuild -exportArchive -archivePath "$CM_BUILD_DIR/game.xcarchive" -exportPath build/ios/ipa \
            -exportOptionsPlist "$HOME/export_options.plist"         # re-signs the archive (Q4)
    artifacts:
      - build/ios/ipa/*.ipa
      - /tmp/xcodebuild_logs/*.log
    publishing:                         # → publishing, "Uploading to App Store Connect"
      app_store_connect:
        api_key: $APP_STORE_CONNECT_PRIVATE_KEY
        key_id: $APP_STORE_CONNECT_KEY_IDENTIFIER
        issuer_id: $APP_STORE_CONNECT_ISSUER_ID
        submit_to_testflight: false     # internal testers see it after processing; external testing needs Beta App Review (A5)
        submit_to_app_store: false
```

Why compile before signing: the compile step runs the only code the game could influence (none, after section 5),
with no secret in its environment and no certificate in a keychain yet; signing happens afterwards on the archive. If
the proof shows an unsigned archive can't be exported signed (Q4), the fallback is BHG's proven order (signing setup,
then `xcode-project build-ipa` with the secrets unset in that step's environment), and `signing` shows before
`building` ends; the statuses stay the same set.

## 8. Signing: one certificate per Apple team

- **Ours (default)**: the first time a team is seen (the key's check learns the team id), the api makes an RSA 2048
  private key (`generateKeyPairSync`, PEM PKCS#1, the form `fetch-signing-files` reads, M6), seals it as `IosCertKey`
  (userId, teamId). The first build's `fetch-signing-files --create` makes the certificate for that key only if none
  matches it (M6), and every later build of every game of that team reuses it. Profiles: one App Store profile per
  bundle id, made or reused by the same command.
- **Apple's cap (A4)**: 3 Apple Distribution certificates per team (Codemagic's figure; Apple's page prints no number,
  so `teamMax` is a setting, `IOS_CERT_MAX=3`, and Apple's own refusal, "You already have a current Distribution
  certificate or a pending certificate request", also maps to `cert_limit`). Before a build when the team has no
  certificate matching our key, the api counts the team's distribution certificates (`GET /v1/certificates`, types
  DISTRIBUTION and IOS_DISTRIBUTION). At the cap, `409
  ios_cert_limit` and the wizard offers: (1) "Use a certificate you already have": upload its private key (PEM, from
  where it was made: Codemagic, fastlane, Keychain's export) → `PUT /me/ios/certificate` checks it against the team's
  certificates' public keys (the B4 probe's method) and seals it as `source: "own"`; or (2) revoke one you no longer
  use (the Certificates page link; A4 on what revoking does to apps already out).
- **Expiry**: a distribution certificate lasts a year (A4). 30 days before `expiresAt` the wizard says so; after it,
  the next build's `--create` makes a new one for the same key (count unchanged once the old one expired).
- Never: a new key per build (FlutterFlow's 409 loop, C3), a certificate made by the api without the user's build
  asking, a certificate revoked by us.

## 9. Version and build numbers

- `version` ("1.0") is the user's; `PATCH` accepts only a higher one (numeric compare per dot part; at most three
  parts, each ≤ 9999). The App Store needs a new version for each release after the first goes live; the wizard says
  when (after a version is approved, the next build asks "1.0 is live: is this 1.1?").
- `buildNumber`: in the build's transaction, `max(IosApp.buildNumber, appleHighest) + 1`, where `appleHighest` is read
  before the transaction from `GET /v1/builds?filter[app]=…&sort=-uploadedDate&limit=1` (A2) so builds the user uploaded
  elsewhere are respected; written back to `IosApp.buildNumber`; never reused, gaps fine. Two concurrent requests: the
  row lock on `IosApp` serialises them (unit test, as Android's versionCode).

## 10. Data model (`prisma/schema.prisma`, migration `20261215000000_ios`)

```
enum IosCredentialKind { asc codemagic }
enum IosBuildStatus { queued exporting uploading building signing publishing done failed cancelled }
IosCredential  { userId; kind; blob Bytes; keyId Int @default(1); endsIn (4 chars); teamId?; canProvision Boolean?;
                 codemagicAppId?; secretsHash? (what was last written to its secure group); checkOk Boolean?; checkText?;
                 checkedAt?; createdAt; updatedAt; @@id([userId, kind]) }
IosCertKey     { userId; teamId; blob Bytes; keyId Int @default(1); source ("ours"|"own"); certId?; expiresAt?;
                 createdAt; @@id([userId, teamId]) }
IosApp         { projectId @id (Project 1:1, cascade); bundleId @unique; appName (≤ 30); version @default("1.0");
                 buildNumber Int @default(0); teamId?; bundleRegisteredAt?; ascAppId?; ascAppName?; bundleLockedAt?; createdAt }
IosBuild       { id "<projectId>-i<buildNumber>"; projectId; versionN; commit (40 hex); version; buildNumber; status; step?;
                 failCode?; failMessage?; logTail? (4 KB, masked); builder ("own"|"typeplay"); builderRef; codemagicAppId?;
                 codemagicBuildId?; zipKey?; zipBytes?; zipSha256?; checks Json?; hasIpa Boolean @default(false);
                 testflight?; ascBuildId?; minutes Int?; xcodeVersion?; godotVersion; toolchain; queuedAt; startedAt?;
                 remoteStartedAt?; finishedAt?; @@index([projectId, queuedAt]); @@index([status]) }
AppStoreListing { projectId @id; progress Json (AppStoreProgress, validated as PlayListing's); privacyAt?; the pictures
                 set fields as PlayListing (setStatus, makingId, makingAt, setId, setVersionN, setCommit, …) }
```
Credentials are per user (shared by all their games); the certificate key per user and team; identity, builds and the
wizard per game. Deleting a game cascades its rows and R2 zips; deleting the account deletes the user's credentials
after removing the builder app from their Codemagic account (best effort, while the token works).

## 11. Security: secrets at rest, in transit, in logs

- **At rest**: `src/ios/crypto.ts` reuses `android/crypto.ts`'s scheme (AES-256-GCM, `keyId(1) | nonce(12) | tag(16) |
  ciphertext`, `openWith` across current and previous keys, `rewrap` at start) with a generic JSON payload, under its
  own `IOS_KEY_MASTER` (+ `_PREV`): a leak or rotation of one feature's master does not touch the other's, and
  `deploy.mjs ios-key [--rotate --keep-prev]` mirrors `android-key`. AAD binds each blob to its row:
  `ios:asc:<userId>`, `ios:codemagic:<userId>`, `ios:cert:<userId>:<teamId>`: a blob copied to another user or kind
  does not open. Payloads: asc `{ issuerId, keyId, p8 }`, codemagic `{ token }`, cert `{ pem }`.
- **In transit**: browser → api once, over HTTPS, in the PUT body; the site never stores it (the field clears on save,
  no localStorage, `autocomplete="off"`); api → Apple (JWT signed in-process, ≤ 20 min, never stored) and → Codemagic
  (the token in `x-auth-token`; the two secrets as secure variables, M3).
- **Never returned**: the api's iOS serialisers build the answer from `endsIn`, the check and the team id only; a unit
  test serialises every iOS state with a known secret in the rows and asserts it is absent; the e2e greps every
  answer, the server log and the site's built JS for the test key's marker.
- **Never logged**: the iOS clients' errors carry the HTTP status and Apple's/Codemagic's error code and title, never
  a request body or header; `logTail` and `GET …/log` pass through a masker that replaces the user's key id, issuer
  id, token, any PEM block and any `-----BEGIN` line with `[hidden]` (Codemagic also masks secure variables, M3).
- **Forget**: `DELETE /me/ios/asc-key` deletes the blob and tells the user to revoke the key in App Store Connect;
  `DELETE /me/ios/codemagic` first deletes our builder app (and its secrets) from their Codemagic account. Our copies are
  for building their games only (`legal.ts` gains a line, Luka's yes: section 20).

## 12. Contract and endpoints

In `packages/shared/src/index.ts`, block "iOS export to TestFlight and the App Store wizard" (types) and the route list
"Added 2026-12-14" (endpoints, errors). Types: `IosAccountState`, `IosAscKeyInfo`, `IosCodemagicInfo`,
`IosCertificateInfo`, `IosCheck`, `IosApp`, `IosBuild`, `IosBuildStatus`, `IosFailCode`, `IosCheckItem`, `IosState`,
`IosLink`, bodies `SaveAscKeyBody`, `SaveCodemagicBody`, `SaveIosCertificateBody`, `SetupIosBody`, `UpdateIosBody`,
`StartIosBuildBody`; the wizard `AppStoreState`, `AppStoreProgress`, `UpdateAppStoreBody`, `AppStoreStep(Id)`,
`AppStoreConsoleStepId`, `AppStoreCategory`, `AppStoreAssets`, `AppStorePicture`, `AppStoreDraft`, `AppStoreRating`,
`AppStoreCheckItem`. `Me.features.ios`; `RunEvent` `{ type: "ios", build }` and `{ type: "appstore" }`; `ApiErrorCode`
`ios_off` (503), `ios_setup`, `ios_app_record`, `ios_cert_limit`, `ios_agreement` (409); `AccountExport` gains
`games[].ios` and `ios` (no secrets).

## 13. Queue, limits, timeouts, failures, retries, cancel

- **One iOS build per project at a time** (any row in queued..publishing → 409 busy). Exports share the runner's
  Android/store semaphore; on the cloud side each user's own Codemagic concurrency applies (M5).
- **Caps** (abuse guards that also spare the user's minutes): 1 build per game per 10 minutes, 6 per game a day, 20 per
  user a day; key and token saves 20 an hour.
- **Timeouts**: export 5 min (runner backstop 5); upload 5 min; Codemagic `max_build_duration` 60 and our watchdog 90
  min after `remoteStartedAt` (then cancel there, `timeout`); a build still `queued` at Codemagic after 2 h: cancel,
  `minutes` or `timeout` by Codemagic's reason.
- **Restart**: rows in `exporting`/`uploading` → `failed interrupted` (as Android); rows with a `codemagicBuildId` keep
  going (the build is not ours to lose): polling resumes; `queued` rows re-enqueue.
- **Retries** (never a second Codemagic build by itself: it costs the user's minutes): R2 3 tries; Codemagic and Apple
  calls back off on 429/5xx up to 3 tries; polling errors keep trying for 10 min before `codemagic` "We lost contact
  with Codemagic; the build may still finish there: see it on codemagic.io".
- **Cancel**: queued/exporting/uploading → stopped here (job killed, zip deleted); building/signing → `POST
  /api/v3/builds/{id}/cancel` there (M2; 409 = it already ended), the row `cancelled` once Codemagic confirms (or after 2 min); publishing → refused
  ("Apple already has it").
- **Failure → sentence** (each names the step that fixes it): toolchain, game (first error line, to the chat; also
  `errors.jsonl`), check, upload, credentials (which one; "Saved keys: check again"), agreement ("The Account Holder
  must accept Apple's updated agreement: App Store Connect → Business"), app_record, cert_limit, minutes ("Your
  Codemagic account has no build minutes left this month: its Billing page, or wait for the 1st"), codemagic (the
  failing step's last error lines), signing, publish (Apple's ITMS code and our sentence for the common ones: used
  build number, icon alpha, missing privacy manifest, missing purpose string), timeout, interrupted.

## 14. Cost per build

- **The user**: ~10-18 Codemagic minutes (E2) of their 500 free a month (M5); past them Codemagic's pay-as-you-go
  price, M2 $0.095/min (M5) → about $1.00-1.70 a build. Apple: the $99/year membership only.
- **TypePlay**: under a minute of server CPU and ~100-180 MB of R2 for under a day (E1, E3): far below a credit's
  worth, so no credits (as Android and the Play wizard, `docs/pricing.md`). A later `builder: "typeplay"` build costs
  us the Codemagic minutes and is charged in credits then.

## 15. The flag and plan gating

- `IOS_EXPORT=1` (on for everyone) or `IOS_EXPORT=admins` (only `ADMIN_EMAILS`, for a live trial); unset = off
  (`Me.features.ios` false, every iOS route `503 ios_off`). Needs a 64-hex `IOS_KEY_MASTER` (the api refuses to start
  otherwise), the iOS template in the image (`templates/ios.zip` from the same SHA-512-checked tpz, its engine
  library's SHA-256 recorded), and production refuses `IOS_FAKE=1` (the e2e's stub job and mock clients) and any
  `CODEMAGIC_API_URL`/`ASC_API_URL` override. `/health` gains `ios: { enabled, exporting, remote }`; the deploy guard
  also waits while `exporting > 0` (remote builds survive a deploy).
- Paid plans only (`plan_no_export` on Free, as APK/AAB), owner only. The site shows the entry on paid plans when
  `features.ios`; on Free the Android pattern: one line and See the plans.
- Stays **off live** until the real proof (section 18) passed end to end.

## 16. The wizard, step by step (`/games/<id>/ios`; phone first, the Play wizard's pieces)

| Step | The user | The server checks |
|---|---|---|
| (a) account | Reads: Apple Developer Program, $99/year; **individual** (their legal name is the seller, enrolment in about a day, ID check in the Apple Developer app) vs **organization** (a legal entity, a free D-U-N-S number from Dun & Bradstreet, ~5 business days, then Apple's verification; A10). Ticks "I have an active account" and the kind. | Nothing until (b): a key can only be made on an active account. |
| (b) key | Exact clicks (A1): App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys (the first time only the Account Holder can click Request Access, and Apple reviews it, "case-by-case": the wizard says so and keeps the step open) → "+" → name "TypePlay", Access **Admin** (or App Manager) → Generate → **Download API Key (only once)** → copy Issuer ID and Key ID. Picks the .p8 (read in the browser, sent once). | `PUT /me/ios/asc-key`: JWT → `GET /v1/apps?limit=1` (the key works), `GET /v1/certificates` (provisioning access; count; team id from a certificate's OU), `GET /v1/bundleIds?limit=1`. Sentences for 401 (wrong ids, revoked), 403 (role can't provision: which key to make), an agreement error (409 ios_agreement). Shows "Works: team ABCDE12345, 1 of Apple's N certificates". |
| (c) codemagic | Exact clicks: codemagic.io → sign up (GitHub, Google or email) → stay on the **personal account** ("Free minutes are not available if you are using a Team", M5: 500 M2 minutes a month, one build at a time) → Settings → Integrations → Codemagic API → Show → copy. | `PUT /me/ios/codemagic`: `GET /apps` (token works), adds the builder app, writes its secure variables (needs (b) first; else saved and finished when (b) is). |
| (d) app | Bundle id (prefilled, "use my own" with Apple's rule: letters, digits, hyphens, dots) and the name on the phone → **Register at Apple** → then the one hand step with copy buttons: App Store Connect → Apps → "+" → New App → iOS, Name (the App Store name, unique on the store), Primary language, Bundle ID (pick it from the list), SKU `typeplay-<projectId>`, Full Access → Create → **I made it**. | `POST …/ios/register` (`POST /v1/bundleIds`, IOS, name "TypePlay <app name>"; 409 name_taken when another team has it); `POST …/ios/app-record` (`GET /v1/apps?filter[bundleId]=…`) → ✓ with the app's name. |
| (e) build | **Build for TestFlight**; live status line and elapsed clock, "You can leave this page"; after done: Apple processing, then "In TestFlight": install TestFlight on the iPhone, App Store Connect → TestFlight → Internal Testing → "+" group, add yourself (A5), open the invite on the phone. IPA link and log behind Details. | Everything in section 3 step 1; the cap check (section 8). |
| (f) listing | Pictures: iPhone screenshots at the size class Apple requires, Dynamic Island medium display (1206×2622 or 2622×1206, A9), picked 3-10, from `store-shots.mjs` with an App Store size preset (no feature graphic); the 1024 icon shown as the build uses it. Texts drafted by code (name, subtitle, promotional text, description, keywords, category, copyright, review notes), editable with counters; the hosted privacy page (as Play's). Download all as a zip. | Lengths and bytes (keywords ≤ 100 bytes), https URLs, the pictures' sizes and no alpha. |
| (g) console | The App Store Connect steps in order with where to click and what to answer: agreements; App Information (subtitle, category, content rights: "Yes, I have the rights" when the game uses CC0 library files, else "No"); age rating (answers by genre, "likely 4+/9+"); App Privacy (privacy policy URL; "Data Not Collected": true for a game made here today; answer again after adding online features); Pricing (Free, all countries); EU trader status (A10); TestFlight group; the version page (screenshots, texts, support URL, the build: export compliance is already answered by the build, A7); App Review information (contact, notes, no sign-in); Add for Review. | The pre-submit check list (`AppStoreCheckItem`), each line with the step that fixes it. |

Progress (`AppStoreProgress`) is saved on every change (PATCH, debounced in the site), so it survives a reload, a new
device and weeks between steps; the steps' statuses come from the server's checks, not from the ticks alone.

## 17. Tests

- `apps/server/test/ios-unit.mjs` (`node:test`, no server): the preset writer (strips agent iOS presets, exact keys,
  escaping); `ios-prepare` (removes `ios/`, `[editor_plugins]`; idempotent); bundle id rules (good, `_`, too long,
  `com.example.`, taken); version compare; build number monotonic under two concurrent requests and above Apple's;
  `inspect.ts` on fixtures (a good tree; + a `PBXShellScriptBuildPhase`; + a scheme pre-action; + `Package.swift`; + a
  dylib; + a symlink out; a wrong bundle id, version, build number; encryption key missing; icon with alpha); seal/open
  round trips per kind, a swapped user or kind or team in the AAD fails, rotation and rewrap; the masker; the ES256 JWT
  (verified with the public key); the Codemagic status/step → row mapping table; Apple error → sentence table.
- `apps/server/test/ios-clients.mjs`: `CodemagicClient` and `AscClient` against **recorded fixtures** served by a local
  mock (apps list/add, variables set/delete, build start, status sequences, artifact link, cancel, 401/402/404/429/5xx;
  Apple certificates count/match, bundle id register/exists/taken, apps by bundle id, builds' highest number,
  processing states, the agreement error), asserting no secret in any thrown error or log line.
- `test/e2e.mjs` with `IOS_FAKE=1` (stub export job writing a fixture Xcode project zip; the mock servers): Free → 403;
  a member → 403 owner_only; save key (refused → 400, accepted), save token, certificate (match / no match); setup,
  register, app record missing → 409 then found; build → events queued → exporting → uploading → building → signing →
  publishing → done → testflight ready, rows matching; cancel at each stage; second build 409; caps 429; restart
  resumes a remote build and fails a local one; user B → 404 on the game, its builds, logs and IPA link; `/me/ios`,
  every answer, the server log and the built site JS contain no secret marker; `/me/export` lists iOS without secrets;
  delete game and account remove rows (and call the mock's app delete); wizard PATCH merges and survives a reload.
- Real export test (`npm run test:ios:real`, WSL, through the limiter): the blank template and a test game export to a
  zip that passes `inspect.ts`; measures seconds, MB (E1). The walk-through `shot-ios.mjs`: every phone shape × 100 /
  200 % text through steps (a)-(g), like `shot-play.mjs`; `break-ui` with worst-case data.

## 18. The real proof (phase 2; localhost dev stack, its own database)

Never BHG's app record (`com.lazaraGames.blackholegalaxy`), never submitted for review, no new certificate.
1. **Credentials** (values never printed, read by a script that prints lengths only): Luka's App Store Connect key and
   Codemagic token from `games/BlackHoleGalaxy-godot/store/.env` (read only) saved through `PUT /me/ios/asc-key` and
   `PUT /me/ios/codemagic` as the test user's; the certificate private key `D:\game dev\bhg-cert-private-key.pem`
   through `PUT /me/ios/certificate`.
2. **Certificate count first** (done read-only 2026-12-14, B4): the team has **1** distribution certificate, valid to
   2027-08-24, and the backed-up key matches it, so `fetch-signing-files --create` finds it and makes no new one. The
   proof re-reads the count before the build and after it; a count above 1 after the build means a certificate was
   made by mistake: it is revoked at once (`DELETE /v1/certificates/<its id>`, only that one) and reported.
3. **Bundle id** `app.typeplay.test.ios1` registered by our `register` route (an Apple write the brief allows: a new test
   id, nothing of BHG's).
4. **App record**: Apple's API can't make it (A3). The session opens App Store Connect → New App in the automation Edge
   and makes it if Luka's session is signed in there (name "TypePlay iOS Test 1", or with a suffix if taken; SKU
   `typeplay-test-ios1`); if not signed in, the login page is left open for him and the step goes to `docs/parked.md`
   "Waiting for Luka" (2 minutes), while everything up to the upload is proven: the signed IPA is allowed without the
   record, and only `publishing` waits.
5. **Codemagic**: our builder app is added to Luka's account (BHG's app untouched), its secure variables written; one
   build of a small test game (~15 of his 500 free minutes).
6. **Checks of the result**: the IPA downloaded through `ipa-link`: `Payload/game.app/Info.plist` bundle id, version,
   build number, `ITSAppUsesNonExemptEncryption` false; `embedded.mobileprovision`'s team and bundle id; Apple's build
   reaches `VALID` and shows under TestFlight; the certificate count is still 1; the server log and every answer
   grepped for the secrets' markers.
7. Afterwards: the test app stays in App Store Connect (never submitted), the builder app stays in his Codemagic for the
   next proof; minutes, MB and seconds into `docs/research/ios-export-2026.md` E1-E3 and Q1-Q4.
If Codemagic refuses or a credential is missing, the exact missing piece goes into `docs/parked.md` "Waiting for Luka"
as one line with its minutes, and the rest is proven against the recorded fixtures.

## 19. One click to the App Store, later

- **The app record**: the one step Apple's API can't do (A3). Either keep the guided hand step (2 minutes, copy
  buttons), or add an optional Apple ID sign-in that makes it through Apple's web session as Vibecode and ShipThis do
  (C2, C4): unofficial, expires, 2FA codes mid-flow; Luka decides, after launch.
- **Through the API with the same key** (A2; BHG's `asc_submit.mjs` already does the version, build and submission
  part, B3): the internal TestFlight group with the owner in it (`betaGroups`), the version's texts
  (`appStoreVersionLocalizations`, `appInfoLocalizations`), category (`appInfos`), age rating
  (`ageRatingDeclarations`), screenshots (the App Asset Library, which replaced `appScreenshotSets` in API 4.5.1), price and availability, review
  details (`appStoreReviewDetails`), attaching the build, and `reviewSubmissions`. Then (f) and (g) become "Send to
  Apple" with the pre-submit check in front. **Not in the API** (A10): App Privacy labels, so they stay a guided hand
  step; the agreements, which only the Account Holder accepts.
- **Next to try: the owner as an internal TestFlight tester.** After the first upload, the API makes an internal
  TestFlight group with the owner in it (`betaGroups`, `betaTesters`), so the build reaches the owner's iPhone without a
  visit to App Store Connect. Needs the owner's Apple email (one more field in step 1 or 2); ShipThis does this (C4);
  Apple's own page for these two endpoints is unverified. Tried once the app record exists (parked #30).
- **TypePlay's own Codemagic** as a paid option (section 1): removes step (c) for users who pay for the minutes.
- iPad (13" screenshots, `targeted_device_family` 2), Game Center, in-app purchases, a "What's New" per build.

## 20. Luka decides or does (everything else is the Builder's)

1. Say yes to: the default bundle id `app.typeplay.<slug>-<projectId>` (the Android name's scheme with `-`), iPhone
   only at first, TypePlay keeping encrypted copies of each user's App Store Connect key, Codemagic token and
   certificate key to build their games (the `legal.ts` line), and the public builder repo's home (his GitHub
   `LukaLazaraS/typeplay-ios-builder`, or a TypePlay organisation).
2. `node deploy/deploy.mjs ios-key`, then `IOS_KEY_MASTER` into his password manager (lost = every user saves their key
   and token again; no store harm: Apple keys are revocable and the certificates stay).
3. For the proof, only if the automation Edge has no App Store Connect session: make the test app record (2 minutes).
4. Say "deploy" with `IOS_EXPORT` on (proof passed) or off.

## 21. Hours and order

ESTIMATE: 30-40 h of Claude Code: runner job, prepare, preset, icon, image stage 5; the check (`inspect.ts`) and
fixtures 3; crypto, credentials routes, Apple client (JWT, checks, register, app record, numbers, processing) 6;
Codemagic client, builder repo and yaml, the polling worker, cancel, links, logs 6; Nest service, rows, migration,
queue, restart, caps, admin 4; wizard (seven steps, phone first, the review pass) 8; store pictures preset and texts
2; tests and the walk-through 4; the real proof and docs 3. Order: contract (done) → export job + check → Apple and
Codemagic clients on fixtures → service and routes → the real proof on localhost → wizard → walk-through → deploy with
the flag by the proof's result.
