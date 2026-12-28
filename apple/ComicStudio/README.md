# DreamStream Comic Studio for Apple devices

Browse published DreamStream comics, read shared editions, keep the comics already on your device, and open the Studio from one Apple app. For the hardware research, interaction decisions, web parity work and release milestones, see [the device and build plan](DEVICE-AND-BUILD-PLAN.md).

## Review the app as it changes

In Finder, open **Live-Preview-on-Mac.command** with **Terminal** and complete any first-launch prompts. The launcher detects your installed Xcode and simulator SDK, downloads the Apple project from the public `claude/ios-app` branch, and opens the selected iPhone before compiling. Leave Terminal open while you review. It checks for changes every minute and installs successful updates over the previous version, keeping saved comics on the simulator. Save your work before an update relaunches the app. Press **Control-C** in Terminal to stop watching.

Xcode 26.6 opens the phone in **Simulator**. You can bring that window forward from **Xcode → Open Developer Tool → Simulator**. Xcode 27 uses **Device Hub** in the same menu. Select the booted iPhone there and click **View Screen**. If the iPhone shows its Home Screen after the build finishes, tap **DreamStream**. [Apple’s Device Hub guide](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)

## Run on a Mac

1. Open **Set-up-on-Mac.command**. It opens the project in Xcode, builds the app and launches it in an iPhone simulator. The script downloads a simulator runtime and creates an iPhone if needed. Ordinary iPhone and iPad builds use Xcode 16 or newer with an iOS 18 or newer SDK, including Xcode 26.6. The app runs on iOS and iPadOS 17 or newer. Fold gestures on iPhone Duo require an iOS 27.1 or newer SDK and runtime. [Apple’s Xcode requirements](https://developer.apple.com/support/xcode/)
2. To switch devices, choose the **ComicStudio** scheme in Xcode, select **iPhone Duo**, **iPad**, or **My Mac (Mac Catalyst)**, then press **⌘R**.
3. To install on your device, set up the signing file (see **Signing and capabilities** below), choose your connected device and run. The starter uses the provisional identifier `ai.dreamstreamstudio.comicstudio`. If you previously installed an earlier prototype and need its local books, keep that installation’s bundle identifier and signing team when rebuilding.

## Read and create

The app has three tabs: **Library**, **My comics** and **Search**. Each tab keeps its own place, also after the system ends the app; tapping the tab you are on goes back to its first screen, and tapping it again scrolls to the top.

- **Library** shows Studio Originals and community comics published for public reading. Choose a cover or open the shared-link button to paste a DreamStream publication URL. Pull to refresh. **Create comic** opens the Studio.
- **Reading.** Shared links carry the requested page and edition. The native reader supports flat artwork and supported story pages with captions below the illustration. Use the edition menu, transcript, page chooser, arrow keys, or Previous and Next buttons. Wide windows can show facing pages. Books with more complex pages use the complete web layout inside the app. Reader options include a shareable link to the selected page.
- **Read to Me** plays the selected page aloud. When a published line has a cast recording for the selected edition, the reader plays that clip. Otherwise it uses a device voice for the language of the text. Tap **Stop reading** to end playback. Turning the page or changing editions also stops it.
- **iPhone Duo.** In the native reader, open the device fully, enable **Page-turn options → Fold to turn pages**, fold partway, then reopen. Reduce Motion suppresses the decorative tilt. Keep the buttons available for testing with VoiceOver and Switch Control. [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)
- **My comics** offers **Sign in**, which opens the Studio and its own email sign-in until native sign-in arrives, and **+** (New comic), which opens the Studio. Under **On this iPhone** (On this iPad, On this Mac) it lists the drafts and imported PDFs already on the device, each opening at the page you left. Touch and hold a cover, or use its VoiceOver action, to **Remove from this iPhone**; the app asks first, because nothing else keeps a copy. If comics on the device cannot be opened, On this iPhone says so.
- **Search** has its search field (⌘F); results arrive with the rebuilt Library.
- **The Studio** opens full screen over the tabs, on its own start page, and closes with its **Close** button. Nothing of a browser surrounds it: a link you tap to another site opens in an in-app Safari sheet, Mail, Phone and Messages links open outside the app, a script cannot send the page to another site, and the page's alerts, confirmations and prompts are native. It keeps WebKit's persistent website data store. Use the website’s email sign-in; Google's sign-in pages stay closed until native Google sign-in. A top-up page the Studio opens in a new window goes to Safari, and only on the United States storefront.
- **Account.** The person button opens Help, Terms and Privacy until native sign-in.
- **Keyboard.** ⌘1 to ⌘3 switch tabs, ⌘F searches, ⌘N starts a new comic, ⌘⇧O opens a shared link (not while a Safari sheet is open over the Studio), and ⌘W or Escape closes the sheet or screen on top. The Studio closes only with its own Close for now.
- **Drafts on the device (Debug builds only).** Debug builds add **New draft** and **Import PDF** to On this iPhone, an editor for pages, panels, captions and photos (**Edit** in a draft's reader), and PDF export. These files stay on the device. Release builds compile none of it and keep opening and removing what is already there.

Public-book bookmarks stay on the device. The app offers Apple Handoff for a public page and edition on devices using the same Apple Account. Verify Handoff on signed devices. Native account sign-in, offline downloads and notifications are pending. Universal links also need the signed app’s associated-domain entitlement and the deployed Apple association file. A comic link that arrives while My comics shows a question or the Files picker, or while the Studio shows a Safari sheet, opens once that closes. The public URL paste flow works independently of this setup.

## Put it on your iPhone from a Mac, free

A free Apple Account is enough; the paid Apple Developer Program is not needed. Paste this into Terminal on a Mac with Xcode 16 or newer, with the iPhone connected by cable:

```
curl -fsSL https://raw.githubusercontent.com/Akhielesh/Comic2/Dreamstrream-v1/apple/ComicStudio/Install-on-iPhone.command | bash
```

It walks through signing in to Xcode, trusting the Mac and turning on Developer Mode, then builds the production version, installs it and opens it. It also leaves **Install DreamStream on iPhone** on the Desktop: double-click that to update the app, or to renew it, because Apple lets a copy signed with a free account open for 7 days. This copy has an identifier of its own, so it can sit beside the TestFlight app.

## TestFlight

`.github/workflows/testflight.yml` builds the Release app, has Apple sign it in its cloud, uploads it and shares it with an internal TestFlight group. It runs on every change to the app that reaches the production branch, and from **Actions → TestFlight → Run workflow**. No certificate, profile or Mac is needed. Set it up once, with an Apple Developer Program membership:

1. In [App Store Connect → Users and Access → Integrations](https://appstoreconnect.apple.com/access/integrations/api), create a **Team key** with the **Admin** role. Download its `.p8` file; Apple offers it once.
2. In this repository's **Settings → Secrets and variables → Actions**, add three repository secrets: `ASC_KEY_ID` (the key's ID), `ASC_ISSUER_ID` (the Issuer ID above the list of keys) and `ASC_KEY_P8` (the whole text of the `.p8` file).
3. Run the workflow. It registers the identifier `ai.dreamstreamstudio.comicstudio`, then stops and asks for the app record, which Apple lets only a person create: in [Apps](https://appstoreconnect.apple.com/apps), **+ → New App**, platform iOS, bundle ID `ai.dreamstreamstudio.comicstudio`, SKU `dreamstream-ios`.
4. Run it again. When Apple has processed the build, the account holder gets a TestFlight invitation. Later builds arrive on their own.

`scripts/testflight.py` does the App Store Connect steps and prints what is missing. These builds are compiled without `COMIC_STUDIO_SIGNED` and carry no entitlements, so the signing-only features below stay hidden until their capabilities are set up on the App ID.

## Signing and capabilities

The repository builds unsigned. Signing is one local file, so nothing about a team or its capabilities is committed:

1. Copy `Signing.xcconfig.example` to `Signing.xcconfig` next to it and put your Apple Developer Team ID in `DEVELOPMENT_TEAM`. Git ignores `Signing.xcconfig`.
2. Build as usual. `AppleSDK.xcconfig` includes the file when it exists, so the build is signed with `ComicStudio.entitlements` (Sign in with Apple; associated domains `applinks:comics.dreamstreamstudio.ai`, `webcredentials:comics.dreamstreamstudio.ai` and `webcredentials:dreamstreamstudio.ai`; push; the App Group `group.ai.dreamstreamstudio.comicstudio`) and compiled with `COMIC_STUDIO_SIGNED`. The App ID needs each of those capabilities; Xcode's automatic signing can register them when you build from Xcode.
3. Without the file, the build has no team, no entitlements and no `COMIC_STUDIO_SIGNED`. `Kit/Core/AppCapabilities.swift` then reports an unsigned build, and every signing-only feature stays hidden, so CI and the live preview never offer something the system would refuse. A signing-only feature shows only when the build is signed and its server side is ready.

Declared Age Range is listed in `ComicStudio.entitlements` as a comment until the capability is enabled on the App ID. Debug builds also compile with `COMIC_STUDIO_PROTOTYPE`: the flag that keeps creating, importing, editing and exporting comics on the device out of Release builds. The on-device screens check it: Release keeps opening and removing drafts and PDFs already on the device, and compiles out creating, importing, editing and exporting them.

## Code layout and rules

- `ComicStudio/Kit` holds logic that needs only Foundation: hosts, request policy and quiet retries, API failures, transports, capabilities and more. The app compiles it with everything else; `Package.swift` also builds it as the `ComicKit` module, so `swift test` covers it on macOS and Linux. Files in `ComicStudio/Published` reach it through `#if canImport(ComicKit)` / `import ComicKit` / `#endif`, which is false in the app.
- `ComicStudio/Shell` is the app's frame: the three tabs from `AppSection` (`Tab` on iOS 18 and later, `tabItem` on iOS 17), each tab's saved navigation stack, the Studio's full-screen cover, the account button, the commands (`AppCommands`), tab badges and the reader's zoom namespace. `PresentationStack` presents every full-screen task, sheet and gate as a layer (`Presentable`), each layer presenting the next, so any pairing stacks and a link never lands under an open editor; its rules (gates on top, which layers hold a link, one swap at a time) are `Kit/Shell/PresentationLayers.swift`, with tab reselect, saved paths and restorable screens beside it. A screen that shows a modal of its own outside the stack marks it with `holdsLinks(while:key:)`.
- `ComicStudio/OnDevice` holds the comics kept on this device: `ComicStore` (read off the main actor at launch), the covers with Remove, the on-device reader and, in Debug builds only, the editor and PDF export. File names, saved places and shelf order are `Kit/OnDevice/ComicFileRules.swift`; earlier builds' files and saved places keep working.
- `ComicStudio/Workspace` holds the Studio: `StudioSession` keeps one `WKWebView` for the app's whole run, so the Studio opens as it was left; `StudioBridge` answers the page's messages (`docs/ios/README.md` § 3), `StudioMediaPicker` and `StudioMediaStore` bring photos in without location data and keep each until the page has stored it, and `WebUIPanels` shows the page's alerts. `WebStudioView(destination:)` is the way in. The rules are in `Kit/Web`, tested by `swift test`: every navigation (`StudioNavigationPolicy`, with `WebLink` and `BillingHosts`), the bridge's messages, the places a path may name (`StudioPath`) and Back.
- `ComicStudio/Account` holds the person signed in: `AccountSession` is the one place that signs someone in or out, `AccountKeychain` keeps the session, and `AccountKeeper` (`Kit/Account`) renews it, one renewal at a time. Signing out goes through `StudioSession.forgetAccount()` too, so nothing of the last person's stays in the Studio. Google, Apple and Finish your signup show only in a signed build.
- `ComicStudio/Library` holds the Library and a comic's page, painted from the catalog kept on the device and refreshed when it is over 10 minutes old; `Kit/Library` decides the shelves, search and Continue reading, which reads the page the reader keeps under `ComicStudio.publication.page.<slug>`.
- `ComicStudio/Narration` holds Read to me: one player for cast recordings and device voices, with the lock screen and the player bar. `Kit/Narration` holds the queue of lines, casting, sleep timer and speed.
- `ComicStudio/Reader` holds the published reader, one file per part: `ReaderScreen` (state, loading, kept places, sheets), `ReaderPages`, `ReaderPager` (the turns: Flip, Paper, Slide and Fade), the bars, scrubber, page grid, settings, transcript and End card, and `ReadToMeBar`, which joins it to Read to me. `Kit/Reading` decides leaves and spreads, which pages stay decoded, the turn's look under Reduce Motion and Low Power Mode, and the kept place. The zoom from a cover into the reader (`Shell/ReaderZoomTransition.swift`) is off until its own swipe and pinch have been tried with page turns on a device.
- `ComicStudio/Platform` holds the seams for tests: `AppTransport.shared` answers from a scripted scenario when a Debug simulator build is launched with `COMIC_UI_TEST_SCENARIO` (see `Kit/Core/ScriptedTransport.swift`), and `StorefrontProvider` takes `COMIC_UI_TEST_STOREFRONT` (`USA`, another code, or `none`). Debug simulator builds also take `COMIC_UI_TEST_OPEN_URL` (a link opened at launch) and `COMIC_UI_TEST_PRESENTATION_DEMO` (`Shell/DebugLaunchRoute.swift`), `COMIC_UI_TEST_ON_DEVICE` (on-device records, or `keep`, in a folder of their own; `Platform/OnDeviceUITestFixture.swift`) and `COMIC_UI_TEST_STUDIO_PAGE` with `COMIC_UI_TEST_STUDIO_SHEET` (a test page in place of the Studio; `Workspace/StudioTestPage.swift`). `COMIC_UI_TEST_READING` (JSON, `{"<slug>": page}`) gives the Library its saved pages. `COMIC_UI_TEST_ACCOUNT` (`signedIn` or `owesCode`) starts with an invented person, and `COMIC_UI_TEST_PERSON_CHECK` (`passes`) answers the sign-in check without its page (`Account/AccountUITestSeam.swift`); a UI test's session stays in memory. Any `COMIC_UI_TEST_` key also skips restoring the screens an earlier run left open. It also gives the Library empty storage and no bundled comics. Release builds contain none of these.
- `ComicStudio/Design` holds the colour tokens (`DSColor`, colour sets with light, dark and Increase Contrast appearances), the haptics (`dsHaptic`, the only way to play one) and the wrappers for APIs newer than iOS 17 (`dsFormSheetSizing`, `dsZoomSource`, `dsZoomTransition`, `dsScrollPosition`, `dsOnScrolledPastTop`, `dsGlassButtonStyle`, `dsMinimizeTabBarOnScroll`).
- `ComicStudio/PrivacyInfo.xcprivacy` declares no tracking, the data the app collects and the two required-reason APIs it uses (UserDefaults, system boot time).
- `scripts/lint-swift.sh` enforces what the compilers cannot: Kit imports only Foundation, every Published file has the guarded import, no Swift file name is used twice, iOS 18 and 26 APIs only in `Design/`, no undeclared required-reason API, no `print` in `Kit/`, `Account/` or `Workspace/`, haptics only through `Design/HapticVocabulary.swift`, every colour token has its colour set, and no packages. `scripts/lint-swift.sh --self-test` checks the rules themselves.

## Verification

Run `swift test` for the kit, catalog, publication, narration, caption and fold recognizer tests, and `bash scripts/lint-swift.sh` for the source rules. On a Mac, `./scripts/check-apple.sh <mode>` runs one check, the same one CI runs in the cell of that name; `all` runs `package`, `iphone`, `duo`, `ipad`, `catalyst` and `release` (Xcode 27.1 or later).

On CI, `package`, `catalyst` and `release` share one Mac (the `builds` job), and so do `duo` and `ipad` (the `devices` job); every other mode has its own.

| Mode (CI cell) | Xcode and runtime | What it proves |
| --- | --- | --- |
| `package` | 27.2, macOS | The source lint and its self-test, the UI test plan's self-test, and the Swift package tests (ComicKit, the published-comic contract and the fold recognizer) |
| `iphone` (`iphone 1/2`, `iphone 2/2`) | 27.2, newest iOS | The full offline UI suite, split into two shards with `UI_SHARD=1/2` and `UI_SHARD=2/2` |
| `iphone-xcode16` | 16.4, iOS 18.5 | The smoke UI tests built with the iOS 18.5 SDK |
| `iphone-ios17` | 16.4, iOS 17.x | The smoke UI tests on the oldest supported iOS; CI downloads the runtime when the runner lacks it |
| `live-preview-26` (runs `iphone-26`) | 26.6, iOS 26.5 | The owner's launcher (`Live-Preview-on-Mac.command --once`) on `claude/ios-app`, then the smoke UI tests |
| `release` | 27.2, any iOS device | An unsigned Release build: whole-module optimisation and product validation, iOS 17.0, the name DreamStream, the Paper launch screen, the export-compliance flag, the camera, microphone, Photos and speech purpose strings, no `DEBUG` and no `COMIC_STUDIO_PROTOTYPE` (Debug keeps both), the signing switch off (no `COMIC_STUDIO_SIGNED`, no entitlements) unless `Signing.xcconfig` exists, the entitlements file, the privacy manifest in the bundle with its declared types and reasons, the app icon set, no UI test hooks or `ScriptedTransport` in the binary, no on-device prototype in the binary (New draft, Import PDF, the editor, Edit, PDF export), and no package dependencies |
| `duo` | 27.2, iOS 27.1 or later | Builds and launches on iPhone Duo |
| `ipad` | 27.2, newest iOS | Builds and launches on iPad, then the `*iPadTests` classes when there are any |
| `catalyst` | 27.2, macOS | Compiles for Mac Catalyst |
| `nightly` (a daily job, or **Run workflow** with *nightly*) | 27.2, newest iOS | The `*LiveTests` classes, which read production data; never part of a pull request's checks |

To run one shard locally: `UI_SHARD=1/2 ./scripts/check-apple.sh iphone`. To see what a cell will run: `python3 scripts/ui_plan.py --select full --shard 1/2` (or `smoke`, `live`, `ipad`).

**UI test rules.** `scripts/ui_plan.py` reads `ComicStudioUITests` and picks the classes for each cell:

- One `final class <Name>: XCTestCase` per file. Helpers go in files without a class and attach no screenshots.
- Subfolders are fine: Xcode compiles every Swift file under `ComicStudioUITests`, and the plan reads them all. Class names must be unique across the whole folder.
- The suffix decides where a class runs: `SmokeTests` on every iPhone lane and in the full suite, `LiveTests` (real network) only in the nightly job, `iPadTests` in the `ipad` cell, anything else in the full suite. The smoke lanes (`iphone-xcode16`, `iphone-ios17`, `iphone-26`) run only the `SmokeTests` classes; today those are `LibrarySmokeTests` (the Library from a scripted catalog), `ReaderSmokeTests` (a shared link opens the bilingual reader and its Transcript button shows the page's words) and `ShellSmokeTests` (three tabs and no Studio tab, the Studio opening with Close first and closing, and a tap on the shown tab going back to its first screen), so the reader and the shell are proven on iOS 17, the iOS 18.5 SDK and iOS 26.
- A test that needs the network answered passes a scenario: `app.launchEnvironment["COMIC_UI_TEST_SCENARIO"]` holds the JSON (routes by method, host and path, each with its steps), kept next to the test, like `LibraryOriginalsScenario.json`. A Kit or package test can read the same file on Linux, as `ComicCatalogTests` does.
- The gate is 0 failed, 0 skipped and at least as many passed as the selected classes declare `func test…()`, so adding a test never touches a threshold.
- A design screenshot is `attachDesignScreenshot(app, named: "<name>")` with a literal name inside the test class. CI requires exactly the screenshots the selected classes attach and uploads them from each iPhone cell.

The iPhone suite covers the Library from a scripted catalog, shared links, a bilingual reader, Read to Me, the tabs and every pairing of presented screens, the accessibility audit and the largest text size on each tab, drafts already on the device opening at their saved place and being removed, saving and reopening a local draft, the Studio's native alerts, Mail links, Safari sheet and bridge on a test page, the Library's shelves, a comic's page, Continue reading and Search, page turns and the End card, and signing in, the two-step code, My comics and signing out from scripted answers; the nightly job checks the live Library. Physical fold calibration and authenticated account flows need a device or account test.
