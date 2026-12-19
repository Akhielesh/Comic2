# DreamStream Comic Studio for Apple devices

Browse published DreamStream comics, read shared editions, and open the account dashboard and Studio from one Apple app. For the hardware research, interaction decisions, web parity work and release milestones, see [the device and build plan](DEVICE-AND-BUILD-PLAN.md).

## Review the app as it changes

In Finder, open **Live-Preview-on-Mac.command** with **Terminal** and complete any first-launch prompts. The launcher detects your installed Xcode and simulator SDK, downloads the Apple project from the public `claude/ios-app` branch, and opens the selected iPhone before compiling. Leave Terminal open while you review. It checks for changes every minute and installs successful updates over the previous version, keeping saved comics on the simulator. Save your work before an update relaunches the app. Press **Control-C** in Terminal to stop watching.

Xcode 26.6 opens the phone in **Simulator**. You can bring that window forward from **Xcode → Open Developer Tool → Simulator**. Xcode 27 uses **Device Hub** in the same menu. Select the booted iPhone there and click **View Screen**. If the iPhone shows its Home Screen after the build finishes, tap **DreamStream**. [Apple’s Device Hub guide](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)

## Run on a Mac

1. Open **Set-up-on-Mac.command**. It opens the project in Xcode, builds the app and launches it in an iPhone simulator. The script downloads a simulator runtime and creates an iPhone if needed. Ordinary iPhone and iPad builds use Xcode 16 or newer with an iOS 18 or newer SDK, including Xcode 26.6. The app runs on iOS and iPadOS 17 or newer. Fold gestures on iPhone Duo require an iOS 27.1 or newer SDK and runtime. [Apple’s Xcode requirements](https://developer.apple.com/support/xcode/)
2. To switch devices, choose the **ComicStudio** scheme in Xcode, select **iPhone Duo**, **iPad**, or **My Mac (Mac Catalyst)**, then press **⌘R**.
3. To install on your device, set up the signing file (see **Signing and capabilities** below), choose your connected device and run. The starter uses the provisional identifier `ai.dreamstreamstudio.comicstudio`. If you previously installed an earlier prototype and need its local books, keep that installation’s bundle identifier and signing team when rebuilding.

## Read and create

- **Library** shows Studio Originals and community comics published for public reading. Choose a cover or open the shared-link button to paste a DreamStream publication URL. Pull to refresh.
- **Reading.** Shared links carry the requested page and edition. The native reader supports flat artwork and supported story pages with captions below the illustration. Use the edition menu, transcript, page chooser, arrow keys, or Previous and Next buttons. Wide windows can show facing pages. Books with more complex pages use the complete web layout inside the app. Reader options include a shareable link to the selected page.
- **Read to Me** plays the selected page aloud. When a published line has a cast recording for the selected edition, the reader plays that clip. Otherwise it uses a device voice for the language of the text. Tap **Stop reading** to end playback. Turning the page or changing editions also stops it.
- **iPhone Duo.** In the native reader, open the device fully, enable **Page-turn options → Fold to turn pages**, fold partway, then reopen. Reduce Motion suppresses the decorative tilt. Keep the buttons available for testing with VoiceOver and Switch Control. [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)
- **My comics** opens the protected DreamStream dashboard. **Studio** opens the production web Studio. These views share WebKit's persistent website data store. Use the website’s email sign-in for in-app access. Google sign-in is available in a separate browser session. Pricing and approvals use the existing Studio flow.
- **On device** lets you create a comic without signing in. Add pages and panels, write captions, choose photos, then save and reopen the draft. You can also import PDFs and export a comic as a PDF. These files stay on the device.

Public-book bookmarks stay on the device. The app offers Apple Handoff for a public page and edition on devices using the same Apple Account. Verify Handoff on signed devices. Native account sign-in, offline downloads and notifications are pending. Universal links also need the signed app’s associated-domain entitlement and the deployed Apple association file. The public URL paste flow works independently of this setup.

## Signing and capabilities

The repository builds unsigned. Signing is one local file, so nothing about a team or its capabilities is committed:

1. Copy `Signing.xcconfig.example` to `Signing.xcconfig` next to it and put your Apple Developer Team ID in `DEVELOPMENT_TEAM`. Git ignores `Signing.xcconfig`.
2. Build as usual. `AppleSDK.xcconfig` includes the file when it exists, so the build is signed with `ComicStudio.entitlements` (Sign in with Apple; associated domains `applinks:comics.dreamstreamstudio.ai`, `webcredentials:comics.dreamstreamstudio.ai` and `webcredentials:dreamstreamstudio.ai`; push; the App Group `group.ai.dreamstreamstudio.comicstudio`) and compiled with `COMIC_STUDIO_SIGNED`. The App ID needs each of those capabilities; Xcode's automatic signing can register them when you build from Xcode.
3. Without the file, the build has no team, no entitlements and no `COMIC_STUDIO_SIGNED`. `Kit/Core/AppCapabilities.swift` then reports an unsigned build, and every signing-only feature stays hidden, so CI and the live preview never offer something the system would refuse. A signing-only feature shows only when the build is signed and its server side is ready.

Declared Age Range is listed in `ComicStudio.entitlements` as a comment until the capability is enabled on the App ID. Debug builds also compile with `COMIC_STUDIO_PROTOTYPE`: the flag that keeps creating, importing, editing and exporting comics on the device out of Release builds, while Release keeps opening drafts and PDFs already on the device. The on-device screens do not check it yet.

## Code layout and rules

- `ComicStudio/Kit` holds logic that needs only Foundation: hosts, request policy and quiet retries, API failures, transports, capabilities and more. The app compiles it with everything else; `Package.swift` also builds it as the `ComicKit` module, so `swift test` covers it on macOS and Linux. Files in `ComicStudio/Published` reach it through `#if canImport(ComicKit)` / `import ComicKit` / `#endif`, which is false in the app.
- `ComicStudio/Platform` holds the seams for tests: `AppTransport.shared` answers from a scripted scenario when a Debug simulator build is launched with `COMIC_UI_TEST_SCENARIO` (see `Kit/Core/ScriptedTransport.swift`), and `StorefrontProvider` takes `COMIC_UI_TEST_STOREFRONT` (`USA`, another code, or `none`). Release builds contain neither override.
- `ComicStudio/Design` holds the colour tokens (`DSColor`, colour sets with light, dark and Increase Contrast appearances), the haptics (`dsHaptic`, the only way to play one) and the wrappers for APIs newer than iOS 17 (`dsFormSheetSizing`, `dsZoomSource`, `dsZoomTransition`, `dsScrollPosition`, `dsOnScrolledPastTop`, `dsGlassButtonStyle`, `dsMinimizeTabBarOnScroll`).
- `ComicStudio/PrivacyInfo.xcprivacy` declares no tracking, the data the app collects and the two required-reason APIs it uses (UserDefaults, system boot time).
- `scripts/lint-swift.sh` enforces what the compilers cannot: Kit imports only Foundation, every Published file has the guarded import, no Swift file name is used twice, iOS 18 and 26 APIs only in `Design/`, no undeclared required-reason API, no `print` in `Kit/`, `Account/` or `Workspace/`, haptics only through `Design/HapticVocabulary.swift`, every colour token has its colour set, and no packages. `scripts/lint-swift.sh --self-test` checks the rules themselves.

## Verification

Run `swift test` for the kit, catalog, publication, narration, caption and fold recognizer tests, and `bash scripts/lint-swift.sh` for the source rules. On a Mac, `./scripts/check-apple.sh <mode>` runs one check, the same one CI runs in the cell of that name; `all` runs `package`, `iphone`, `duo`, `ipad`, `catalyst` and `release` (Xcode 27.1 or later).

| Mode (CI cell) | Xcode and runtime | What it proves |
| --- | --- | --- |
| `package` | 27.2, macOS | The source lint and its self-test, the UI test plan's self-test, and the Swift package tests (ComicKit, the published-comic contract and the fold recognizer) |
| `iphone` (`iphone 1/2`, `iphone 2/2`) | 27.2, newest iOS | The full offline UI suite, split into two shards with `UI_SHARD=1/2` and `UI_SHARD=2/2` |
| `iphone-xcode16` | 16.4, iOS 18.5 | The smoke UI tests built with the iOS 18.5 SDK |
| `iphone-ios17` | 16.4, iOS 17.x | The smoke UI tests on the oldest supported iOS; CI downloads the runtime when the runner lacks it |
| `live-preview-26` (runs `iphone-26`) | 26.6, iOS 26.5 | The owner's launcher (`Live-Preview-on-Mac.command --once`) on `claude/ios-app`, then the smoke UI tests |
| `release` | 27.2, any iOS device | An unsigned Release build: whole-module optimisation and product validation, iOS 17.0, the name DreamStream, the Paper launch screen, the export-compliance flag, the camera, microphone, Photos and speech purpose strings, no `DEBUG` and no `COMIC_STUDIO_PROTOTYPE` (Debug keeps both), the signing switch off (no `COMIC_STUDIO_SIGNED`, no entitlements) unless `Signing.xcconfig` exists, the entitlements file, the privacy manifest in the bundle with its declared types and reasons, the app icon set, no UI test hooks or `ScriptedTransport` in the binary, and no package dependencies |
| `duo` | 27.2, iOS 27.1 or later | Builds and launches on iPhone Duo |
| `ipad` | 27.2, newest iOS | Builds and launches on iPad, then the `*iPadTests` classes when there are any |
| `catalyst` | 27.2, macOS | Compiles for Mac Catalyst |
| `nightly` (a daily job, or **Run workflow** with *nightly*) | 27.2, newest iOS | The `*LiveTests` classes, which read production data; never part of a pull request's checks |

To run one shard locally: `UI_SHARD=1/2 ./scripts/check-apple.sh iphone`. To see what a cell will run: `python3 scripts/ui_plan.py --select full --shard 1/2` (or `smoke`, `live`, `ipad`).

**UI test rules.** `scripts/ui_plan.py` reads `ComicStudioUITests` and picks the classes for each cell:

- One `final class <Name>: XCTestCase` per file. Helpers go in files without a class and attach no screenshots.
- Subfolders are fine: Xcode compiles every Swift file under `ComicStudioUITests`, and the plan reads them all. Class names must be unique across the whole folder.
- The suffix decides where a class runs: `SmokeTests` on every iPhone lane and in the full suite, `LiveTests` (real network) only in the nightly job, `iPadTests` in the `ipad` cell, anything else in the full suite. The smoke lanes (`iphone-xcode16`, `iphone-ios17`, `iphone-26`) run only the `SmokeTests` classes; today those are `LibrarySmokeTests` (the Library from a scripted catalog) and `ReaderSmokeTests` (a shared link opens the bilingual reader and its Transcript button shows the page's words), so the reader is proven on iOS 17, the iOS 18.5 SDK and iOS 26.
- A test that needs the network answered passes a scenario: `app.launchEnvironment["COMIC_UI_TEST_SCENARIO"]` holds the JSON (routes by method, host and path, each with its steps), kept next to the test, like `LibraryOriginalsScenario.json`. A Kit or package test can read the same file on Linux, as `ComicCatalogTests` does.
- The gate is 0 failed, 0 skipped and at least as many passed as the selected classes declare `func test…()`, so adding a test never touches a threshold.
- A design screenshot is `attachDesignScreenshot(app, named: "<name>")` with a literal name inside the test class. CI requires exactly the screenshots the selected classes attach and uploads them from each iPhone cell.

The iPhone suite covers the Library from a scripted catalog, shared links, a bilingual reader, Read to Me, and saving and reopening a local draft; the nightly job checks the live Library. Physical fold calibration and authenticated account flows need a device or account test.
