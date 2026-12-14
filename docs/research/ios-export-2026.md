# iOS export to TestFlight without a Mac: research facts and sources (2026-12-14)

Companion to `docs/ios-export-design.md` (HQ V2 job `typeplay-ios-export-20261212`). Read 2026-12-14 by builder A
and three research passes (competitors, Apple, Codemagic), read-only. Every entry is **FACT** (the source's URL, read
2026-12-14 unless another date is given; a quote where the sentence decides something), **PROBE** (a read-only call or
command run here, what it printed; no secret printed) or **ESTIMATE** (method given). Third-party pages are marked
"third-party"; claims nobody could confirm on the owner's page are marked "unverified". The design cites entries by key
(A3, M7, P2).

## C. How the market takes a user to TestFlight and the App Store

- **C1 Rork** (React Native/Expo apps; its pricing now also lists "iOS apps with SwiftUI" under
  Max; its own build machines). Steps: Publish → Submit to App Store → check App Info
  (icon, name ≤ 30, version, bundle id) → the user types their **Apple ID email and password** (+ Apple's 2FA code) →
  Start Submission → the build lands in TestFlight → "Prepare & Submit to App Store" sends it to review. Automated:
  build, upload, listing text, plain screenshots, review details, privacy answers, an AI pre-review, submission and
  fix-and-resubmit. Keys: no API key; the user's Apple account is the seller; a third party quotes Rork saying credentials are "not
  stored on our servers" (unverified on Rork's own pages) yet asks again when the sign-in expires. Price: "Building and
  publishing an app need a paid plan" (Rork Max from $20/mo; the "$200 tier" in `docs/references.md` is out of date).
  Where users get stuck (Rork's own error pages): a build that never reaches App Store Connect (a capability Apple must
  approve, a version already in review), a missing Info.plist permission string, bundle id or version mismatch, crash
  on open; credits burned in failed-build loops (Trustpilot 1.8/5 per modaal.dev, third-party).
  https://docs.rork.com/faq/publishing · https://docs.rork.com/store-guides/publish-app-store.md ·
  https://docs.rork.com/submitting-to-app-store/apple/submission-errors.md · https://rork.com/pricing ·
  https://modaal.dev/blog/cheap-rork-alternatives (third-party)
- **C2 Vibecode** (Swift apps; its cloud Macs; the best flow found). Publish → Publish to App Store → connect Apple
  once: **"Sign in with your Apple ID and Vibecode creates the key for you"**, or "Use an API Key Instead" (Admin, or App
  Manager with access to certificates and profiles) → confirm the bundle id → the agent hosts privacy and support
  pages, builds, takes screenshots, writes the listing, answers privacy labels and age rating "from code", sets export
  compliance to NO in Info.plist → status words Publishing to the App Store → Submitted for review → Waiting for Review → Apple is
  reviewing it → Approved → Live (its docs, read 2026-12-15). A new app's first release needs a fresh Apple ID sign-in because "the key can't do certain steps" (the
  app record, A3). TestFlight: ask the agent; testers are invited by the user in App Store Connect. Price: Plus $20/mo
  minimum; builds use credits (whether a failed build does is unverified). Stuck points from its docs: Apple sign-in expired, agreements not
  accepted by the Account Holder (blocks the key), app name taken, build number too low, bundle id format, Paid Apps
  Agreement missing for purchases. https://www.vibecodeapp.com/docs/getting-started/deploy-app-store ·
  https://www.vibecodeapp.com/docs/guides/publish-app-without-mac · https://www.vibecodeapp.com/docs/guides/apple-developer-account
- **C3 FlutterFlow** (picked because its model is closest to ours: the user's own App Store Connect key, Codemagic
  builds). Steps: an icon with no alpha → register the bundle id **by hand** in the Developer portal → create the app
  record **by hand** in App Store Connect → paste the app's Apple ID → make a **Team key with the App Manager role**,
  upload the .p8, paste Issuer ID and Key ID → Deploy To App Store → Apple emails when the build arrives → metadata,
  screenshots and Add for Review by hand. Automated: build, signing (Codemagic makes the certificate through the key),
  upload, build-number increment. Builds run on Codemagic through FlutterFlow's backend (`api.flutterflow.io/v2/
  submitCodemagicBuild` in a user's error log), on FlutterFlow's minutes (inference). Paid plans from $39/mo ($29
  yearly). Stuck points: icon with alpha, ITMS-91053 (no privacy manifest), and **"You already have a current
  Distribution certificate or a pending certificate request"**: each build making a new certificate until Apple's cap
  (their help article). https://docs.flutterflow.io/deployment/apple-app-store-deployment ·
  https://www.flutterflow.io/pricing ·
  https://intercom.help/flutterflow/en/articles/7044228-error-step-3-script-fetch-signing-files-exited-with-status-code-1-you-already-have-a-current-distribution-certificate-or-a-pending-certificate-request
- **C4 ShipThis** (Godot games, cloud Macs; the closest to our engine). `npm install -g shipthis` → `shipthis login` →
  `shipthis game wizard ios` → `shipthis game ship`. The wizard **signs in to the Apple Developer account with the Apple
  ID** ("ShipThis generates a session cookie for communicating with the Apple Developer Portal"; 2FA recommended) and
  then creates the App Store Connect API key, the distribution certificate, the bundle id, **the App Store app** and the
  profile, and adds the user as an internal tester. A CLI, not a website; free in beta; $99 Apple membership needed.
  https://shipth.is/docs/guides/godot-ios-without-a-mac · https://www.npmjs.com/package/shipthis ·
  https://github.com/shipth-is/cli (README; issue #282: the tester lands in the wrong group for a team's second game)
- **C5** Who creates the app record: Vibecode, ShipThis (and fastlane `produce`) use an **Apple ID web session**
  (unofficial, expires, needs 2FA codes); FlutterFlow sends the user to App Store Connect by hand. No product creates it
  with an API key, because Apple's API can't (A3).
- **C6** Who brings the build service: Rork, Vibecode (Swift) and FlutterFlow run the build on their own account;
  only Vibecode's old React Native route asked for the user's Expo token. Our "own Codemagic token" is one more account
  than any of them asks for (inference): the wizard must make it short, and the design keeps a TypePlay-run builder as
  a later paid option (`docs/ios-export-design.md` §2).
- **C7** Expo Launch (Expo's own "publish for AI builders": certificates, profiles, bundle ids) takes only Expo
  projects, so not a Godot route. Rork's open-source App Store Connect CLI (`rorkai/App-Store-Connect-CLI`, MIT) works
  with an API key: uploads, TestFlight groups, metadata, screenshots, submit. https://expo.dev/services/launch ·
  https://github.com/rorkai/App-Store-Connect-CLI

## A. Apple: keys, what the API can and can't do, the rules for an upload

Primary sources: Apple's pages and Apple's own OpenAPI spec of the App Store Connect API (4.6.1, file dated
2026-11-19).

- **A1 Keys.** "To get started, the Account Holder must request access to the API… your request is reviewed and approved
  on a case-by-case basis" (once per team). **Team key**: "Required role: Account Holder or Admin" to generate; Users and
  Access > Integrations > App Store Connect API > Team Keys > Generate API Key (or "+") > name > Access (a role) >
  Generate; "Once you generate an API key, you can't edit its name or access level"; the .p8 "is available for download
  a single time… Apple doesn't keep a copy". **Individual keys** "aren't able to use Provisioning endpoints" (so: a
  team key). **Role**: "Only the Account Holder or Admin role can create distribution certificates"; App Manager may
  register App IDs and make profiles only with the per-user "Access to Certificates, Identifiers & Profiles" (whether a
  team key can carry it: unverified; third-party reports show App Manager keys refused with "Only Team Admins can create
  Distribution certificates"). So the wizard asks for **Admin** (App Manager works when the certificate already exists).
  https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api ·
  https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api ·
  https://developer.apple.com/help/account/certificates/certificates-overview/ · https://developer.apple.com/help/account/access/roles/
- **A2 What the API can do** (spec 4.6.1): register a bundle id `POST /v1/bundleIds`; certificates `POST /v1/certificates`
  (from a CSR; type `DISTRIBUTION`); profiles `POST /v1/profiles` (`IOS_APP_STORE`); build upload through the new
  `POST /v1/buildUploads` + `buildUploadFiles` ("You must upload builds using Xcode, Transporter, or the Build uploads
  resource"; altool/Transporter take the same JWT); TestFlight groups and testers (`betaGroups` with
  `isInternalGroup`, `betaTesters`, `betaAppReviewSubmissions`); a build's encryption flag (`PATCH /v1/builds/{id}`
  `usesNonExemptEncryption`); versions and texts (`appStoreVersions`, `appStoreVersionLocalizations`,
  `appInfoLocalizations`), age rating (`ageRatingDeclarations`), content rights (`PATCH /v1/apps/{id}`); screenshots
  (`appScreenshots`, deprecated in 4.5.1 for "App Asset Library images"); `reviewSubmissions`.
  https://developer.apple.com/documentation/appstoreconnectapi/builds ·
  https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds ·
  https://developer.apple.com/documentation/appstoreconnectapi/app-store-connect-api-4-5-1-release-notes
- **A3 The app record can't be made through the API.** "Don't use this API to create new apps; instead, create new apps
  on the App Store Connect website" (read by builder A and by the Apple pass); the spec has only GET on `/v1/apps` and
  GET/PATCH on `/v1/apps/{id}`; no change from 4.0 to 4.6.1. By hand: Apps > "+" > New App (Account Holder, Admin or
  App Manager): Platforms, Name (2-30 characters), Primary Language, Bundle ID ("must match the bundle ID you set in
  the Xcode project"; can't change after a build is uploaded), SKU (letters, numbers, hyphens, periods, underscores;
  can't change), User Access. "You can't add an app… until the Account Holder signs the latest agreement in the
  Business section." Codemagic's publishing needs it first (M6). Third-party: fastlane `produce` makes records through
  the Apple ID web session, not the key.
  https://developer.apple.com/documentation/appstoreconnectapi/apps ·
  https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app ·
  https://developer.apple.com/help/app-store-connect/reference/app-information
- **A4 Distribution certificates.** "Distribution certificates belong to the team" (one serves every app; the App Store
  profile is per bundle id). Apple's page prints no number; Codemagic (third-party): "Apple limits the number of Apple
  Distribution certificates to 3", and at the cap Apple answers "You already have a current Distribution certificate or
  a pending certificate request" (the FlutterFlow loop, C3). Apple keeps no private key: each build machine needs it.
  "iOS Distribution" is "For use with Xcode 11 and earlier": use Apple Distribution (API type `DISTRIBUTION`).
  Revoking one: uploaded, unsubmitted builds "may be marked as Invalid Binary". Valid one year (B4's ends 2027-08-24).
  https://developer.apple.com/help/account/certificates/certificates-overview/
- **A5 TestFlight.** Internal: "up to 100 App Store Connect users" (roles Account Holder, Admin, App Manager, Developer,
  Marketing). External: up to 10,000; "When you add the first build of your app to a group, the build gets sent to App
  Review" (external groups; that internal testing needs no review is an inference from Apple naming review only for
  external groups, and matches BHG's practice, B2). Builds: "You can test a build for up to 90 days".
  https://developer.apple.com/testflight/ · https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview
- **A6 Privacy manifest.** Required for apps using required-reason APIs (FileTimestamp, SystemBootTime, DiskSpace,
  ActiveKeyboards, UserDefaults): "Starting May 1, 2024, apps that don't describe their use of required reason API in
  their privacy manifest file aren't accepted by App Store Connect". Godot 4.7.2 writes `PrivacyInfo.xcprivacy` with
  file timestamp, boot time and disk space on by default (B5).
  https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api
- **A7 Export compliance and the icon.** `ITSAppUsesNonExemptEncryption`: "Set the value for this key to NO… If you
  don't have the key… App Store Connect walks you through an export compliance questionnaire every time you upload"
  (Godot's template sets it, G3). Icon: one 1024×1024 image; "iOS… apps can auto-generate all icon variations from a
  single 1024×1024 pixel image"; no alpha: upload error ITMS-90717 "can't be transparent nor contain an alpha channel"
  (third-party quotes; not found on an Apple page).
  https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption ·
  https://developer.apple.com/documentation/xcode/configuring-your-app-icon
- **A8 Upload minimums.** Since 2026-04-28: "iOS and iPadOS apps must be built with the iOS 26 & iPadOS 26 SDK or
  later" (Xcode 26). From April 2027: the iOS 27 SDK and a minimum deployment target of iOS 15 (Godot 4.7.2's default is
  15.0). https://developer.apple.com/news/?id=ueeok6yw · https://developer.apple.com/news/?id=k1mtkt1k ·
  https://developer.apple.com/news/upcoming-requirements/
- **A9 Screenshots.** "**iPhone:** At least one screenshot for iPhone with Dynamic Island (medium display)": 1179×2556
  or 1206×2622 portrait (landscape the other way); the large display class takes 1260×2736, 1290×2796 or 1320×2868. 1 to
  10 per size, JPEG or PNG, "Images can't include alpha channels or transparencies". "You only need to provide
  screenshots for the highest required resolution. App Store Connect automatically scales them down." That a large-class
  set alone stands in for the required medium class is not stated, so we make **1206×2622** (read by builder A). An
  iPad app also needs iPad 13" shots (2064×2752 or 2048×2732). iPhone "Duo" shots become required in April 2027 for
  apps built with the iOS 27.1 SDK.
  https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications
- **A10 By hand only.** Enrolment ("99 USD per membership year"; organisations need a D-U-N-S number, a legal entity,
  no DBAs, a public website); agreements (free apps run under the Program License Agreement; the Paid Apps Agreement
  only for selling or in-app purchases; only the Account Holder accepts); the app record (A3); **App Privacy labels**
  (no endpoint in the 4.6.1 spec; App Privacy > Get Started; a privacy policy URL is required for iOS); the **EU trader
  status** (DSA), declared at the first new app even when not selling in the EU.
  https://developer.apple.com/programs/enroll/ ·
  https://developer.apple.com/help/app-store-connect/manage-agreements/sign-and-update-agreements ·
  https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy ·
  https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements

## M. Codemagic: the API, signing, and building a game that has no repository

Primary sources: Codemagic's live v3 OpenAPI schema (https://codemagic.io/api/v3/schema/openapi.json, read
2026-12-14), docs.codemagic.io and the cli-tools source; a few token-less requests to `api.codemagic.io` only to see
which routes exist (401 vs 404).

- **M1 Apps.** Adding an app is only in the legacy API ("currently available for developers to preview… may change
  without advance notice"): `POST https://api.codemagic.io/apps { repositoryUrl, teamId? }`; private repos `POST
  /apps/new { repositoryUrl, sshKey: { data, passphrase } }`. That a public HTTPS URL needs no credentials through the
  API is unverified (the UI has a "Public repository" choice); adding the same repo to many accounts is not documented
  either way (both settled by the real proof). Lists: `GET /api/v3/user/apps`, `GET /api/v3/apps/{id}`; delete: no
  documented endpoint (legacy `DELETE /apps/:id` answers 401, not 404). **codemagic.yaml** "must be located in the root
  directory of the repository", read from the branch or tag built; no way to pass yaml by API (only `POST
  /api/v3/apps/{id}/codemagic-yaml/validate`, 20 a minute). https://docs.codemagic.io/rest-api/applications/ ·
  https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started/
- **M2 Builds (v3).** Start: `POST /api/v3/apps/{app_id}/builds { workflow_id, branch | tag (exactly one), labels[],
  instance_type, inputs{}, environment: { variables{}, groups[], software_versions{ xcode, … } } }` → `202 { data: {
  id } }` ("GET /builds/{build_id} can respond 404 for a short while"); **402 when there is "no subscription permitting
  builds and no free build time left"**. Status: `GET /api/v3/builds/{id}`: `initializing, queued, waiting, preparing,
  fetching, testing, building, publishing, finishing, finished, failed, canceled, timeout, skipped`; fields `artifacts[]
  { name, size_in_bytes, type (ipa, …), short_lived_download_url }`, `app_store_connect_status` (`initiated, pending,
  processing, finished, timeout, failed`), `failure_message`, `started_at`, `finished_at`. Steps: `GET
  /api/v3/builds/{id}/actions`; a step's log end: `GET …/actions/{action_id}/log?max_bytes=` (≤ 65,536). Cancel: `POST
  /api/v3/builds/{id}/cancel` → 204, 409 when already finished. Legacy artifact links: `POST
  /artifacts/:secureFilename/public-url { expiresAt }` ("Anyone with access to a public download URL will be able to
  download your build artifact"). Personal accounts keep builds, logs and artifacts 30 days.
  https://codemagic.io/api/v3/schema#tag/builds · https://docs.codemagic.io/rest-api/builds/ · https://docs.codemagic.io/rest-api/artifacts/
- **M3 Variables.** App-level groups `GET/POST /api/v3/apps/{app_id}/variable-groups { name }`; team-level groups (teams
  only); `POST /api/v3/variable-groups/{id}/variables { secure, variables: [{ name, value }] }`, `PATCH`/`DELETE` per
  variable. **Secure values can't be read back** (schema: `value` is "null for secure variables"; secure = "stored
  encrypted and hidden from responses") and are **masked**: "Its value will not be visible in Codemagic UI or build
  logs… made available only while the build is running". Variables passed at build start have no secure flag and their
  masking is not documented (unverified), so only non-secrets go there. The secure route is Codemagic's own white-label
  pattern: one group holding a client's secrets, named in `environment.groups` at build start.
  https://docs.codemagic.io/yaml-basic-configuration/configuring-environment-variables/ ·
  https://docs.codemagic.io/yaml-quick-start/white-label-getting-started/
- **M4 Rate limit**: "The limit is 5,000 requests per hour" (429 with `ratelimit-*` headers). Our polling (one GET per
  active build every 30-60 s) is far below it.
- **M5 Free tier and prices.** "Individuals receive 500 free minutes per month on macOS M2 machines on a personal
  account… reset on the 1st of each month. **Free minutes are not available if you are using a Team.**" "Max 1 parallel
  build"; `max_build_duration` default 60, max 120. Pay-as-you-go M2 **$0.095/min** (M4 $0.114, billing only). A card
  is asked only when billing is enabled (that sign-up needs none: unverified). https://docs.codemagic.io/billing/pricing/ ·
  https://codemagic.io/pricing/
- **M6 Signing and publishing (cli-tools).** `app-store-connect fetch-signing-files BUNDLE --type IOS_APP_STORE
  --create` reads `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_IDENTIFIER`, `APP_STORE_CONNECT_PRIVATE_KEY`,
  `CERTIFICATE_PRIVATE_KEY`; it keeps only distribution certificates "signed with" the given private key and, with
  `--create`, makes one only when none matches ("…if there isn't one that already matches this private key"); it also
  makes a missing bundle id and profile. Then `keychain add-certificates` → `xcode-project use-profiles` →
  `xcode-project build-ipa`. Publishing with keys from env vars: `publishing: app_store_connect: { api_key:
  $APP_STORE_CONNECT_PRIVATE_KEY, key_id, issuer_id, submit_to_testflight, beta_groups }` (the `integration` route
  needs a key saved in Codemagic's UI: no API for it). "You will need to create an app record in App Store Connect
  before you can automate publishing with Codemagic." Build numbers: `get-latest-testflight-build-number` /
  `get-latest-build-number` with Apple's numeric app id.
  https://docs.codemagic.io/yaml-code-signing/alternative-code-signing-methods/ ·
  https://docs.codemagic.io/yaml-publishing/app-store-connect/ · https://github.com/codemagic-ci-cd/cli-tools
- **M7 Building a game that has no repository.** (c) **Nothing native**: a build needs an app linked to a repo and a
  branch or tag; no source upload, no yaml by API; webhooks carry git events only. (a) **One generic builder repo is
  Codemagic's documented white-label pattern**: "only one application linked with your base code is required", assets
  downloaded by a script from ids passed in the API payload, "Avoid adding any sensitive files such as certificates… in
  this archive". Start builds by **tag** so the yaml that meets the user's secrets is fixed per release (the API has no
  commit field). (b) A repo per game works but means thousands of repos and a git host per user's game. Pull requests
  from forks can't start builds in users' accounts: their apps get no webhook (our reasoning, not documented).
- **M8 Terms.** No clause on starting builds on behalf of other users was found; the terms (last updated 2020-10-28)
  grant a "non-sublicensable and non-transferable license" and anticipate third-party apps acting on a user's data
  (§4.6); the FAQ pitches white-label use of the REST API. Each user here uses their own account and token, so we are a
  third-party app of theirs; for `builder: "typeplay"` later, ask Codemagic sales in writing (Enterprise resale exists).
  https://codemagic.io/terms/

## G. Godot 4.7's iOS export

- **G1** `application/export_project_only`: "If `true`, exports iOS project files without building an XCArchive or
  `.ipa` file" (class reference). The tutorial still says "You must export for iOS from a computer running macOS with
  Xcode installed": that is for building the .ipa. With export-project-only, Godot 4.7.2 writes the Xcode project on
  Windows and Linux and only warns ".ipa can only be built on macOS" (third-party test, headless
  `godot --headless --path <game> --export-release "iOS" <out>/<name>.ipa`, ~9 s on Linux; and BHG does exactly this on
  Windows, B1). https://docs.godotengine.org/en/4.7/classes/class_editorexportplatformios.html ·
  https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_ios.html (now the 4.8 docs) ·
  https://macrun.dev/guides/godot-ios-export-without-mac (third-party)
- **G2** Preset options that matter to us (class reference above): `application/app_store_team_id` (10 characters,
  required), `application/bundle_identifier` ("letters, digits, hyphens, and periods"), `application/short_version`
  (what players see), `application/version` (the build number), `application/min_ios_version`,
  `application/targeted_device_family` (BHG: 0 = iPhone only), `application/additional_plist_content` (raw XML into
  Info.plist's root dict), `icons/icon_1024x1024` ("Base icon used to generate the other icons"; `_dark`, `_tinted`
  variants; `icons/app_store_1024x1024`), `storyboard/*` (launch screen: background colour, scale mode, images),
  `privacy/*` (the privacy manifest: `file_timestamp_access_reasons`, `system_boot_time_access_reasons`,
  `disk_space_access_reasons`, `user_defaults_access_reasons`, `tracking_enabled`, `tracking_domains`,
  `collected_data/<category>/*`), `entitlements/*`, `capabilities/*`, `plugins/*`.
- **G3** PROBE, the 4.7.2 template on this PC (`%APPDATA%\Godot\export_templates\4.7.2.stable\ios.zip`, 202,976,946 B,
  76 files, 813 MB unpacked): `libgodot.ios.release.xcframework` holds `ios-arm64/libgodot.a` 188.9 MB and
  `ios-arm64_x86_64-simulator/libgodot.a` 174.7 MB; MoltenVK 6.9 + 13.7 MB. The Xcode project
  (`godot_apple_embedded.xcodeproj`) has **0 `PBXShellScriptBuildPhase`**, one shared scheme
  (`xcshareddata/xcschemes/godot_apple_embedded.xcscheme`), `export_options.plist`, an empty `dylibs/`,
  `PrivacyInfo.xcprivacy`, and its Info.plist template already says
  **`ITSAppUsesNonExemptEncryption` = `false`**. So a plain game's export carries no build-time script, and export
  compliance is answered in the file (A7). The server's image needs `ios.zip` from the same tpz it already checks.
- **G4** Third-party (omarchy-apple-dev, GitHub): Godot 4.7.2's Linux editor exports the iOS Xcode project headless
  with the official template; the template's simulator slice holds x86_64 objects only.
  https://github.com/joshuaswarren/omarchy-apple-dev/blob/main/docs/PROJECT-SHAPES.md
- **G5** Godot 4.8 is the docs' "stable" now (the tutorial page's header, 2026-12-14). TypePlay pins 4.7.2; a
  Godot change follows the Android rule (`docs/android-export-design.md` §2, last item).

## B. Black Hole Galaxy's working route (read only; nothing there changed)

- **B1** `games/BlackHoleGalaxy-godot/store/ios-build.mjs`: `git archive` of the game → `godot --headless --import` →
  `--export-release iOS <dir>/BlackHoleGalaxy.ipa` with `export_project_only=true` (writes the `.xcodeproj`, no .ipa) →
  copies the Xcode project and `codemagic.yaml` into a clone of the GitHub repo `BlackHoleGalaxy-ios`, splits files
  over 95 MB (GitHub's 100 MB limit; the engine library), one orphan commit force-pushed to branch `godot` → starts
  the Codemagic workflow through `POST https://api.codemagic.io/builds` `{ appId, workflowId, branch }` with the
  `x-auth-token` header (the repo has no webhook) → polls `GET /builds/<id>` every 30 s until `finished | failed |
  canceled | timeout | skipped`; step results in `build.buildActions[]`, a script step's log at
  `subactions[].logUrl` (read with the same token).
- **B2** `store/codemagic.yaml` (workflow `ios-release`, `mac_mini_m2`, `max_build_duration: 60`, `xcode: latest`):
  reassemble split files → restore executable bits by content → `pod install` when a Podfile exists → `keychain
  initialize`; `app-store-connect fetch-signing-files "$BUNDLE_ID" --type IOS_APP_STORE
  --certificate-key=@env:CERTIFICATE_PRIVATE_KEY --create`; `keychain add-certificates`; `xcode-project use-profiles` →
  `xcode-project build-ipa --project … --scheme … --config Release` → artifacts `build/ios/ipa/*.ipa` and
  `/tmp/xcodebuild_logs/*.log` → `publishing: app_store_connect: auth: integration` (the named integration `BHG_ASC`),
  `submit_to_testflight: false`, `submit_to_app_store: false`. The certificate key is a **persistent** secure variable
  (group `appstore`): "a new key per build would issue a new certificate each time". BHG-specific parts the generic
  yaml drops: the split-file step (no GitHub), the exec-bit step (zip keeps modes when made on Linux), CocoaPods and
  the AdMob Swift package (no plugins), the e-mail, the bundle id and project names.
- **B3** `store/asc_submit.mjs`: the App Store Connect API from Node with no library: an ES256 JWT (`kid` = key id,
  `iss` = issuer id, `aud: appstoreconnect-v1`, ≤ 20 min, `dsaEncoding: 'ieee-p1363'`) signed with the .p8 by
  `node:crypto`; creates the App Store version, attaches the TestFlight build once `VALID`, sets What's New, turns
  phased release on, `--submit` sends it to review. The same JWT code serves our server's key check.
- **B4** PROBE, Luka's team through BHG's key (`store/.env`; GETs only, 2026-12-14): `GET /v1/certificates` → 200,
  **one certificate in the team, type `DISTRIBUTION`, expires 2027-08-24, and its public key matches the backed-up
  private key `D:\game dev\bhg-cert-private-key.pem`** (parked #22 names the backup); `GET /v1/profiles` → one
  `IOS_APP_STORE` profile, active; `app.typeplay.test.ios1` is not registered and has no app record; the key sees 1 app;
  `GET /v1/users` → 200 (the key reads the team's users; it also made BHG's certificate through Codemagic, so it can provision: A1); `GET
  /v1/appCategories/GAMES/subcategories` → the 16 game subcategories (`GAMES_ACTION`, `_ADVENTURE`, `_BOARD`, `_CARD`,
  `_CASINO`, `_CASUAL`, `_FAMILY`, `_MUSIC`, `_PUZZLE`, `_RACING`, `_ROLE_PLAYING`, `_SIMULATION`, `_SPORTS`,
  `_STRATEGY`, `_TRIVIA`, `_WORD`). The team id: the distribution certificate's subject OU equals the bundle id's
  `seedId` (10 characters), so the API gives the team id without asking the user; **BHG's preset team id differs from
  both**, and BHG still ships because `xcode-project use-profiles` writes the profile's team into the project at build
  time (B2). Probe scripts: kept outside the repo (`%TEMP%\tp-ios-probe\`).
- **B5** PROBE, BHG's last export (`store/out/ios-work/xcode`, 459 MB unpacked): the engine xcframework 347 MB (both
  slices), the pck 24 MB, plugin dylibs 67 MB (AdMob etc.; a TypePlay game has none), `PrivacyInfo.xcprivacy` with
  Godot's own required-reason entries (file timestamp `DDA9.1`/`C617.1`, system boot time `35F9.1`, disk space
  `E174.1`/`85F4.1`, `NSPrivacyTracking` false), Info.plist with `ITSAppUsesNonExemptEncryption` `<false />` and the
  launch storyboard. BHG's builds take ~15-25 min on Codemagic's `mac_mini_m2` (`store/RELEASE.md`).

## E. Estimates (method given)

- **E1** The Xcode project zip of a plain TypePlay game: template release slice 189 MB + simulator slice 175 MB +
  MoltenVK + the pck (5-30 MB) ≈ 390 MB unpacked; static libraries deflate to roughly 35-45 % (typical for `.a`
  archives) → **~140-180 MB zipped with both slices, ~75-100 MB with the simulator slice and the debug
  xcframeworks dropped** (Codemagic builds for devices only). Measured in phase 2 (the first real export).
- **E2** Cloud Mac time per build: BHG's 15-25 min includes CocoaPods and the AdMob Swift package; a plain game skips
  both → **~10-18 min**, so Codemagic's free 500 macOS minutes a month (M5) are ~25-45 builds for the user. Measured
  in the real proof.
- **E3** Our server time per build: the Godot export ~10-30 s (G1's 9 s plus import), zip ~10 s, R2 upload of ~100 MB
  ~10-30 s; the rest is polling (one GET a minute). Under a minute of CPU per build, so like Android it costs no
  credits (`docs/pricing.md`).

## Q. Open questions (settled by the real proof)

- **Q1** Does an Xcode project zipped on Linux keep the executable bits Codemagic needs (zip with `-X` off, Info-ZIP
  stores Unix modes), or does the yaml still need BHG's exec-bit step? Keep the step until the proof shows it unneeded.
- **Q2** Does dropping the simulator slice (and its line in the xcframework's Info.plist) build cleanly? If not, ship
  both (E1).
- **Q3** The actual minutes and IPA size of a plain game (E2).
- **Q4** Can `xcodebuild -exportArchive` sign an archive compiled with `CODE_SIGNING_ALLOWED=NO` (the design's compile-then-sign order)? Else BHG's order (B2) with the secrets unset in the build step.
- **Q5** Does `POST /apps` take our public repo with no credentials, in many accounts (M1)? The first token save answers it.

## The best flow in the market

**Vibecode** (C2): one Apple sign-in, then everything to "submitted for review": it makes the API key itself, the app
record (through the Apple ID session), certificates, the build, screenshots, the listing, privacy labels and age
rating "from code", hosted privacy and support pages, plain status steps, an e-mail when Apple decides, "Fix with AI"
on a rejection. Its costs: an Apple ID password and 2FA in a third party's hands (a session that expires mid-flow),
builds charged in credits even when they fail, and it explains only some of the account steps.

## Ours beats it by

1. **No Apple password anywhere**: a revocable Team API key the user makes and controls (A1); Vibecode, Rork and
   ShipThis hold an Apple ID session (C1, C2, C4).
2. **The user owns every account in the chain**, the build minutes included (their own Codemagic, 500 free a month,
   M5): no vendor between them and their app, and no credits for building (Vibecode and Rork charge even failed builds).
3. **Never the certificate trap**: one certificate per team, reused (M6), the count checked before the first build,
   "use the certificate you have" at Apple's cap (A4); FlutterFlow's users hit the 409 loop (C3).
4. **Every hand step explained with exact clicks and a works-check**: the $99 account and individual vs organization
   with D-U-N-S (only Vibecode covers it, C2), the key (checked the moment it is pasted), the one app-record step with
   copy buttons (Apple's own limit, A3; FlutterFlow leaves both the bundle id and the record to the user), agreements,
   App Privacy, age rating, EU trader status (none of them walks it).
5. **Nothing to fix by hand in the build**: export compliance in the plist (A7), the privacy manifest (A6), an icon
   with no alpha (A7), build numbers that only go up above Apple's own (M6), the screenshot size Apple requires (A9),
   iPhone-only so no iPad shots are asked (A9); a project check refuses a tampered export before it costs a minute.
6. **Game-aware**: age-rating answers by genre, content rights from the game's assets (CC0 or drawn in code),
   "Data Not Collected" true by construction for a game made here, screenshots of real play.
7. **Progress saved per game on the server**: the wizard can be left for the weeks Apple's enrolment takes and picked
   up on any device.

Where we stay behind for now: the app record is one 2-minute hand step (Vibecode does it through the Apple ID), the
Codemagic account is one more sign-up, and submission is the user's click in App Store Connect; `docs/ios-export-design.md`
§19 plans the API route for the last one.
