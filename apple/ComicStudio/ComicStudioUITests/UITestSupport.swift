import UIKit
import XCTest

/// Helpers every UI test can use (M1 plan § 3.1): find a tab whether the system draws a tab bar or a sidebar, launch
/// with a scripted network or a Debug launch route, accept a reader title from the navigation bar or `reader.title`,
/// and run the accessibility audit with the reason for anything it skips. Each package adds its own helpers in
/// `UITestSupport+<Area>.swift` rather than editing this file.
enum UITestLaunch {
    /// A scenario (COMIC_UI_TEST_SCENARIO) that answers every request with 404, so a test never reaches production.
    static let offlineScenario = #"{"routes":[]}"#
    /// The Debug launch route that opens a link at launch, as a universal link would (Shell/DebugLaunchRoute.swift).
    static let openURLKey = "COMIC_UI_TEST_OPEN_URL"
    /// The presentation demo's root layer kind (Shell/DebugLaunchRoute.swift).
    static let presentationDemoKey = "COMIC_UI_TEST_PRESENTATION_DEMO"
    /// The day, counted from the first one the Library was opened on: each has another Studio Original at the top. 0,
    /// which every test starts on, has West of the Glass Hills.
    static let dayKey = "COMIC_UI_TEST_DAY"
    /// The largest accessibility text size (AX5).
    static let largestTextArguments = [
        "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"
    ]
}

extension XCUIApplication {
    /// The tab named `name`: a tab bar button on iPhone (iOS 17 to 26), or the sidebar's row when the tab bar shows as
    /// a sidebar. Before the app has drawn either, the tab bar button, so `waitForExistence` waits for it. A number on
    /// the tab is its value; should a system read it with the name ("My comics, 2 items"), it is still the same tab.
    @MainActor
    func tab(_ name: String) -> XCUIElement {
        let inTabBar = tabBars.buttons.matching(NSPredicate(
            format: "identifier == %@ OR label == %@ OR label BEGINSWITH %@", name, name, name + ","
        )).first
        if inTabBar.exists { return inTabBar }
        let inSidebar = collectionViews.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", name)).first
        return inSidebar.exists ? inSidebar : inTabBar
    }
}

extension XCUIElementQuery {
    /// The first of them. Not XCTest's own `firstMatch`: that one asks the app for one element after another, about
    /// 30 s a question on a busy CI Mac, where this reads the whole screen at once in a fraction of a second. The lint
    /// check keeps `firstMatch` out.
    var first: XCUIElement { element(boundBy: 0) }
}

extension XCTestCase {
    /// Launches the app in portrait. The network is answered by `UITestLaunch.offlineScenario` unless `environment`
    /// passes its own COMIC_UI_TEST_SCENARIO; any COMIC_UI_TEST_ key also makes the app skip restoring the stacks and
    /// screens an earlier test left open.
    @MainActor
    func launchApp(environment: [String: String] = [:], arguments: [String] = []) -> XCUIApplication {
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = UITestLaunch.offlineScenario
        app.launchEnvironment[UITestLaunch.dayKey] = "0"
        for (key, value) in environment {
            app.launchEnvironment[key] = value
        }
        app.launchArguments += arguments
        startApp(app)
        return app
    }

    /// Launches the app, after closing the one that is open. XCTest gives an app up when the system's accessibility code in
    /// it is not ready after a minute. That code runs at the lowest priority there is, so on a busy CI Mac this once
    /// happened to an app that had long been waiting for a tap.
    @MainActor
    func startApp(_ app: XCUIApplication) {
        if app.state != .notRunning && app.state != .unknown { quitApp(app) }
        losingTouch("XCTest did not hear that the app is ready.", "has not loaded accessibility") { app.launch() }
    }

    /// Closes the app. XCTest gives it up when it does not hear within a minute that the app has closed; on CI Macs that
    /// news has got lost although the app had closed at once.
    @MainActor
    func quitApp(_ app: XCUIApplication) {
        losingTouch("XCTest did not hear that the app has closed.", "Failed to terminate") { app.terminate() }
    }

    /// XCTest ends a test there and then when it loses touch with the app, whatever `continueAfterFailure` says. As an
    /// expected failure that end is told apart from a fault: `scripts/ui_gate.py` counts it as a test that has not run,
    /// and `check-apple.sh` runs it once more.
    @MainActor
    private func losingTouch(_ reason: String, _ words: String, _ step: () -> Void) {
        XCTExpectFailure(reason, strict: false) {
            step()
        } issueMatcher: { issue in
            issue.compactDescription.contains(words)
        }
    }

    /// The scripted Library catalog (LibraryOriginalsScenario.json): four Studio Originals and no community comics.
    func libraryScenario() throws -> String {
        let bundle = Bundle(for: type(of: self))
        let url = try XCTUnwrap(bundle.url(forResource: "LibraryOriginalsScenario", withExtension: "json"))
        return try String(contentsOf: url, encoding: .utf8)
    }

    /// Opens `link` in the reader at launch through the Debug launch route, with the publication, artwork and audio
    /// the reader's simulator source answers with (COMIC_UI_TEST_PUBLICATION, _ARTWORK, _AUDIO). `languages` are the
    /// device's ("hi,en"); without them it is set to English.
    @MainActor
    func launchReader(link: String, publication: String, artwork: Data? = nil, audio: Data? = nil,
                      languages: String? = nil) -> XCUIApplication {
        let image = artwork ?? UIGraphicsImageRenderer(size: CGSize(width: 96, height: 32)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 96, height: 32))
        }
        var environment = [
            UITestLaunch.openURLKey: link,
            "COMIC_UI_TEST_PUBLICATION": publication,
            "COMIC_UI_TEST_ARTWORK": image.base64EncodedString()
        ]
        if let audio {
            environment["COMIC_UI_TEST_AUDIO"] = audio.base64EncodedString()
        }
        if let languages { environment["COMIC_UI_TEST_LANGUAGES"] = languages }
        return launchApp(environment: environment)
    }

    /// The bilingual (Hindi and English) fixture the package tests read, with the story-under page design; with a cast
    /// recording, page 2's Hindi line has a recorded clip and page 1 is withheld from the narrator.
    func bilingualStoryFixture(withCastRecording: Bool = false) throws -> String {
        let bundle = Bundle(for: type(of: self))
        let url = try XCTUnwrap(bundle.url(forResource: "bilingual-book", withExtension: "json"))
        let data = try Data(contentsOf: url)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = ["id": "story_under", "paper": "kraft", "frames": "rough"]
        if withCastRecording {
            let path = "pub/K1234567890abcdefghijk/audio-0123456789ab.wav"
            document["castAudio"] = ["editions": ["hi": ["ln_end": ["path": path, "ms": 8000]]]]
            var urls = try XCTUnwrap(fixture["urls"] as? [String: String])
            urls[path] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + path
            fixture["urls"] = urls

            var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
            let first = try XCTUnwrap(pages.firstIndex { $0["n"] as? Int == 1 })
            pages[first]["render"] = ["withheld": "safety"]
            document["pages"] = pages
        }
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    /// Asserts the reader shows `title`: today in its navigation bar, and once the reader draws its own chrome, in the
    /// `reader.title` element. Either passes.
    @MainActor
    func assertReaderTitle(_ title: String, in app: XCUIApplication, timeout: TimeInterval = 10,
                           file: StaticString = #filePath, line: UInt = #line) {
        let inNavigationBar = app.navigationBars[title]
        let ownTitle = app.descendants(matching: .any).matching(identifier: "reader.title")
            .matching(NSPredicate(format: "label == %@", title)).first
        XCTAssertTrue(comesTrue(within: timeout) { inNavigationBar.exists || ownTitle.exists },
                      "The reader's title should be \(title).", file: file, line: line)
    }

    /// Whether `condition` holds within `timeout` seconds, looked at once a second as XCTest's own waits do. One look at
    /// the screen has taken 15 seconds on a CI Mac that other jobs keep busy. XCTest's waiter gives up in the middle of
    /// a look, also of one that would have found it, and records a question cut short there (whether an element can be
    /// tapped) as a failure. Here every look is let finish, and the last one begins once the time is up.
    @MainActor
    func comesTrue(within timeout: TimeInterval, _ condition: () -> Bool) -> Bool {
        let end = Date(timeIntervalSinceNow: timeout)
        while true {
            RunLoop.current.run(until: min(end, Date(timeIntervalSinceNow: 1)))
            let isLast = Date() >= end
            if condition() { return true }
            if isLast { return false }
        }
    }

    /// Waits until `element` has gone (a sheet or cover closed). Just after a sheet or cover moves, a busy CI
    /// simulator can take seconds over one look at the screen, so the wait is long; it ends once the element goes.
    @MainActor
    func waitForDismissal(of element: XCUIElement, timeout: TimeInterval = 15,
                          file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(comesTrue(within: timeout) { !element.exists }, "\(element) should have gone.",
                      file: file, line: line)
    }

    /// Goes to `tab` from another one. In one of some sixty runs a busy simulator's tab bar took a tap, moved as for a tap
    /// on the tab that shows, and stayed where it was. Such a tab is tapped once more and the log says so: were it more
    /// than the odd one, the fault would be the app's.
    @MainActor
    func show(_ tab: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        tab.tap()
        if comesTrue(within: 10, { hasCome(tab) }) { return }
        print("The tab bar did not take a tap on \(tab). It is tapped once more.")
        tab.tap()
        XCTAssertTrue(comesTrue(within: 15) { hasCome(tab) }, "\(tab) should be the tab that shows.", file: file, line: line)
    }

    /// On iOS 26 the Search tab's button turns into the search field when it is tapped, and the bar has no such button any
    /// more. What is not there cannot be asked whether it is selected, so there the field is the sign.
    @MainActor
    private func hasCome(_ tab: XCUIElement) -> Bool {
        tab.exists ? tab.isSelected : XCUIApplication().searchFields.first.exists
    }

    /// Whether `tab` is the one shown, a moment after it was tapped: a busy CI Mac can take a second to say so.
    @MainActor
    func isShown(_ tab: XCUIElement) -> Bool {
        comesTrue(within: 15) { tab.exists && tab.isSelected }
    }

    /// Waits until `element` can be tapped (true) or no longer can (false), as when a pushed screen covers it. An
    /// element with no frame on the screen (a tab under the workspace's full-screen cover on iOS 27) cannot be tapped:
    /// it is not asked whether it can, since XCUITest records that question as an error when there is no point to tap.
    /// Like `waitForDismissal`, the wait is long for a busy CI simulator and ends as soon as the element gets there.
    @MainActor
    func waitUntil(_ element: XCUIElement, isHittable hittable: Bool, timeout: TimeInterval = 15) -> Bool {
        let screen = XCUIApplication().frame
        return comesTrue(within: timeout) {
            guard element.exists else { return !hittable }
            let frame = element.frame
            guard !frame.isEmpty, screen.intersects(frame) else { return !hittable }
            return element.isHittable == hittable
        }
    }

    /// Answers Not Now to iOS's own "Save Password?" and waits until it has gone. On iOS 27 it comes a few seconds after a
    /// filled-in sign-in was sent, also when the password was wrong, and covers whatever the app shows then. It is iOS's
    /// to ask or not: when it does not come, there is nothing to answer.
    @MainActor
    func answerSavePassword(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let notNow = app.buttons["Not Now"]
        guard notNow.waitToExist(timeout: 20) else { return }
        // It shows a moment before it takes a touch, so one tap may do nothing.
        for _ in 0..<5 {
            notNow.tap()
            if comesTrue(within: 5, { !notNow.exists }) { return }
        }
        XCTFail("iOS's question about the password should have gone.", file: file, line: line)
    }

    /// Runs the system accessibility audit on what `app` shows (M1 plan § 3.1, critique 11). Issues on controls the
    /// system draws, which the app cannot change, are skipped: the tab bar (also the floating tab bar on iOS 26) and
    /// the search field `.searchable` draws. So are the checks that read the screen's pixels (contrast, text detection,
    /// clipped text) on content the floating tab bar's glass is drawn over, as content scrolls under it by design:
    /// there the audit reads the glass, not the app's text. On iOS 26 and later a navigation bar's buttons are glass
    /// too: their contrast is skipped (Close on the sign-in sheet, reported there, measures 20 to 1), and so is their
    /// Dynamic Type, as the system stops a bar's words growing at its own size and shows them large on a long press.
    /// The title lettered on a cover without a picture is no element of its own, as the card's name says it. The audit's
    /// contrast check reads it all the same, mostly without naming an element. Some runs it does name one, with the whole
    /// cover as its frame, for letters that stand out 18 to 1. So there the title is measured on the screen, and the
    /// report counts when it is under 4.5 to 1.
    /// A caller may skip more, each with its reason at the call site. The test fails once, with every issue the audit
    /// found.
    @MainActor
    func auditAccessibility(
        of app: XCUIApplication,
        file: StaticString = #filePath, line: UInt = #line,
        alsoSkipping skip: @escaping (XCUIAccessibilityAuditIssue) -> Bool = { _ in false }
    ) throws {
        let tabBar = app.tabBars.first
        let tabBarFrame = tabBar.exists ? tabBar.frame : .null
        // Where the tab bar's glass is drawn: on iOS 27 the tab bar element's own frame does not cover the floating
        // glass around its buttons, so the buttons' frames, with the glass's margin, mark it too.
        let glass = tabBar.exists
            ? tabBar.buttons.allElementsBoundByIndex.map(\.frame).reduce(tabBarFrame) { $0.union($1) }
                .insetBy(dx: -12, dy: -12)
            : .null
        var glassBars: [CGRect] = []
        if #available(iOS 26.0, *) {
            glassBars = app.navigationBars.allElementsBoundByIndex.map(\.frame)
        }
        // Taken first, as the audit may change the text size while it looks.
        let screen = XCUIScreen.main.screenshot()
        var found: [String] = []
        try app.performAccessibilityAudit { issue in
            if let element = issue.element {
                if issue.auditType == .contrast && element.isTitleOnPaperCover {
                    let contrast = self.titleContrast(onCover: element.frame, in: app, on: screen)
                    print("The title on the cover of '\(element.label)' measures \(contrast) to 1")
                    if contrast >= 4.5 { return true }
                }
                if element.elementType == .searchField { return true }
                // The system's own button in that field, there once something is typed.
                if element.elementType == .button && element.label == "Clear text" { return true }
                if !tabBarFrame.isNull && tabBarFrame.contains(element.frame) { return true }
                let readsPixels = issue.auditType == .contrast || issue.auditType == .elementDetection
                    || issue.auditType == .textClipped
                if readsPixels && !glass.isNull && glass.intersects(element.frame) { return true }
                let isDrawnByTheBar = issue.auditType == .contrast || issue.auditType == .dynamicType
                if isDrawnByTheBar && element.elementType == .button
                    && glassBars.contains(where: { $0.intersects(element.frame) }) { return true }
            }
            if skip(issue) { return true }
            // Kept in the log, so a report that fails the run says where it was.
            let place = issue.element.map { "type \($0.elementType.rawValue) '\($0.label)' at \($0.frame)" }
                ?? "no element"
            print("Audit issue: \(issue.compactDescription) on \(place); tab bar \(tabBarFrame), glass \(glass)")
            found.append("\(issue.compactDescription) on \(place)")
            return true
        }
        XCTAssertTrue(found.isEmpty, "The accessibility audit found:\n" + found.joined(separator: "\n"),
                      file: file, line: line)
    }
}

extension XCUIElement {
    /// Whether these are the words on a cover without a picture (`PaperCover`): their frame is the cover's, which is 0.77
    /// (My comics) or two thirds (the Library) as wide as it is tall. A line of text is never that tall for its width.
    @MainActor
    var isTitleOnPaperCover: Bool {
        let cover = frame
        let shape = cover.width / max(cover.height, 1)
        return elementType == .staticText && cover.width >= 40
            && (abs(shape - 0.77) < 0.02 || abs(shape - 2.0 / 3.0) < 0.02)
    }

    /// `waitForExistence` with the last look `comesTrue` gives every wait: a busy CI Mac does not end it halfway.
    @MainActor
    func waitToExist(timeout: TimeInterval) -> Bool {
        waitForExistence(timeout: timeout) || exists
    }

    /// Taps a field until it has the keyboard, for `typeText`, which fails the test without it. On a busy CI Mac a tap
    /// can go nowhere while the field's sheet still moves.
    @MainActor
    func tapToType() {
        let typedInto = XCUIApplication().descendants(matching: .any)
            .matching(NSPredicate(format: "hasKeyboardFocus == 1")).first
        for _ in 0..<3 {
            tap()
            let end = Date(timeIntervalSinceNow: 3)
            repeat {
                RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.3))
                // Two looks: on a busy Mac one answer can take half a minute, and by then the keyboard can be gone.
                if (0..<2).allSatisfy({ _ in typedInto.exists && typedInto.frame.intersects(frame) }) { return }
            } while Date() < end
        }
    }
}
