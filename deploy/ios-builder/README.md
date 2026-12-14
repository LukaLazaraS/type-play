# TypePlay iOS builder

This repository builds games made on [TypePlay](https://typeplay.app) for iPhone, in the game owner's **own**
[Codemagic](https://codemagic.io) account, and uploads them to the owner's **own** App Store Connect (TestFlight).

- **It holds no data and no secret.** Only `codemagic.yaml`. A build gets one game's Xcode project (exported by Godot
  on TypePlay's servers) from a link that works for 3 hours, checks its SHA-256, compiles it with no secret in that
  step, then signs it and uploads it.
- **The owner's keys stay in the owner's Codemagic account:** TypePlay writes the App Store Connect API key and the
  distribution certificate's private key into this app's secure variable group `typeplay` there. Codemagic encrypts
  them, never shows them again and masks them in build logs.
- **What runs is pinned:** TypePlay starts builds on a release tag (`v1`, `v2`, …), never on a branch, and records the
  tag on each build.
- Removing TypePlay's access: delete this app in Codemagic, or the Codemagic API token you gave TypePlay.

The steps: Download the game → Compile (`xcodebuild archive`, unsigned) → Sign (`fetch-signing-files`, then
`xcodebuild -exportArchive` with the App Store profile) → publish to App Store Connect (not submitted for review).
