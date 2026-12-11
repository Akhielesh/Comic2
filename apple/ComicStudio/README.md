# DreamStream Comic Studio for Apple devices

Browse published DreamStream comics, read shared editions, and open the account dashboard and Studio from one Apple app. For the hardware research, interaction decisions, web parity work and release milestones, see [the device and build plan](DEVICE-AND-BUILD-PLAN.md).

## Review the app as it changes

In Finder, open **Live-Preview-on-Mac.command** with **Terminal** and complete any first-launch prompts. The launcher opens the iPhone screen in Device Hub, downloads the Apple project from the public DreamStream development branch, and builds the app. Leave Terminal open while you review. It checks for changes every minute and installs successful updates over the previous version, keeping saved comics on the simulator. Save your work before an update relaunches the app. Press **Control-C** in Terminal to stop watching.

If you only see Xcode, choose **Xcode → Open Developer Tool → Device Hub**, select the booted iPhone in the sidebar, and click **View Screen**. If the iPhone is showing its Home Screen after the build finishes, tap **DreamStream Comic Studio**. [Apple’s Device Hub guide](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)

## Run on a Mac

1. Open **Set-up-on-Mac.command**. It opens the project in Xcode, builds the app and launches it in an iPhone simulator. On first launch, complete any setup prompts Xcode shows. The script downloads a simulator runtime and creates an iPhone if needed. Xcode 27.2 requires macOS Tahoe 26.6 or later. The project needs the iOS 27.1 SDK or newer and targets iOS and iPadOS 17 or newer. [Apple’s Xcode requirements](https://developer.apple.com/xcode/system-requirements)
2. To switch devices, choose the **ComicStudio** scheme in Xcode, select **iPhone Duo**, **iPad**, or **My Mac (Mac Catalyst)**, then press **⌘R**.
3. To install on your device, select your signing team in **Signing & Capabilities**, choose your connected device and run. The starter uses the provisional identifier `ai.dreamstreamstudio.comicstudio`. If you previously installed an earlier prototype and need its local books, keep that installation’s bundle identifier and signing team when rebuilding.

## Read and create

- **Library** shows Studio Originals and community comics published for public reading. Choose a cover or open the shared-link button to paste a DreamStream publication URL. Pull to refresh.
- **Reading.** Shared links carry the requested page and edition. The native reader supports flat artwork and supported story pages with captions below the illustration. Use the edition menu, transcript, page chooser, arrow keys, or Previous and Next buttons. Wide windows can show facing pages. Books with more complex pages use the complete web layout inside the app. Reader options include a shareable link to the selected page.
- **Read to Me** plays the selected page aloud. When a published line has a cast recording for the selected edition, the reader plays that clip. Otherwise it uses a device voice for the language of the text. Tap **Stop reading** to end playback. Turning the page or changing editions also stops it.
- **iPhone Duo.** In the native reader, open the device fully, enable **Page-turn options → Fold to turn pages**, fold partway, then reopen. Reduce Motion suppresses the decorative tilt. Keep the buttons available for testing with VoiceOver and Switch Control. [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)
- **My comics** opens the protected DreamStream dashboard. **Studio** opens the production web Studio. These views share WebKit's persistent website data store. Use the website’s email sign-in for in-app access. Google sign-in is available in a separate browser session. Pricing and approvals use the existing Studio flow.
- **On device** lets you create a comic without signing in. Add pages and panels, write captions, choose photos, then save and reopen the draft. You can also import PDFs and export a comic as a PDF. These files stay on the device.

Public-book bookmarks stay on the device. The app offers Apple Handoff for a public page and edition on devices using the same Apple Account. Verify Handoff on signed devices. Native account sign-in, offline downloads and notifications are pending. Universal links also need the signed app’s associated-domain entitlement and the deployed Apple association file. The public URL paste flow works independently of this setup.

## Verification

Run `swift test` for catalog, publication, narration, caption and fold recognizer tests. On a compatible Mac, `./scripts/check-apple.sh all` also runs the iPhone UI tests, launches the app on iPhone Duo and iPad simulators, and compiles the Mac Catalyst target. The iPhone suite covers shared links, a bilingual reader, Read to Me, and saving and reopening a local draft. CI uploads the tested simulator app and screenshots of the published reader, local reader and editor. A separate job runs `./Live-Preview-on-Mac.command --once` to check the review launcher. Physical fold calibration and authenticated account flows need a device or account test.
