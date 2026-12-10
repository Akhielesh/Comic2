# DreamStream Comic Studio for Apple devices

The native prototype combines a personal comic library, an editor and an iPhone Duo reader. For the hardware research, interaction decisions, web parity work and release milestones, see [the device and build plan](DEVICE-AND-BUILD-PLAN.md).

## Run on a Mac

1. Open **Set-up-on-Mac.command**. It locates Xcode or opens Apple’s Mac App Store listing, waits for first-launch setup, downloads an iOS simulator runtime if needed and opens the project. Xcode 27.2 requires macOS Tahoe 26.6 or later. The project needs the iOS 27.1 SDK or newer and targets iOS and iPadOS 17 or newer. [Apple’s Xcode requirements](https://developer.apple.com/xcode/system-requirements)
2. In Xcode choose **ComicStudio**, select **iPhone Duo**, an ordinary **iPhone**, or **iPad**, then press **⌘R**. To check the desktop build, select **My Mac (Mac Catalyst)**.
3. To install on your device, select your signing team in **Signing & Capabilities**, choose your connected device and run. The starter uses the provisional identifier `ai.dreamstreamstudio.comicstudio`. If you previously installed an earlier prototype and need its local books, keep that installation’s bundle identifier and signing team when rebuilding.

## Try it

- Open **After the Last Light**. Advance a page and return to the Library. Reopen the comic to resume. In a wide window the reader shows facing pages when the lettering has room. Select the page number above either leaf to keep that page when returning to a narrow screen.
- On a Duo, open the book fully and enable **Page-turn options → Fold to turn pages**. Pause near flat, gently fold partway, then reopen. Full closure keeps the bookmark. Xcode Device Hub can reproduce the open, closed and intermediate poses. Verify the feel on hardware before release. [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)
- On iPhone, iPad or Mac, use the page controls or arrow keys. Original comics also respond to horizontal swipes. Imported PDFs use PDFKit paging and zoom.
- In **Studio**, create or edit a comic. Change a caption, add a panel, choose built-in artwork or your own photo, then save. Open the result from Library and export a PDF. A wide iPad editor shows a live page preview beside the controls.
- In **Library**, use the link button to paste a published DreamStream comic link. Preview its title, language-specific synopsis, page count and rating. **Read in browser** opens the web reader. The native fold gesture applies to comics and imported PDFs in the local reader.

## Verification

Run `swift test` for the web publication contract and fold-gesture tests. On a Mac, `./scripts/check-apple.sh all` runs the package tests, builds and launches on ordinary iPhone, iPhone Duo and iPad simulators, and compiles for Mac Catalyst. A simulator smoke test checks installation and launch. The device plan lists the separate interaction checks.

Local drafts, imported PDFs and reading positions stay on the current device. Signed-in library sync, native rendering of published editions, Director generation, and TestFlight distribution are later milestones.
