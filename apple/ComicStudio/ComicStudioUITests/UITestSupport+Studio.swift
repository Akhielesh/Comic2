import XCTest

extension XCTestCase {
    /// Opens the Studio with `studio-bridge-fixture.html` in its place, as somebody signed in, and waits until the page
    /// and the app have agreed on the bridge.
    @MainActor
    func launchStudioBridgePage(scenario: String = UITestLaunch.offlineScenario) throws -> XCUIApplication {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        let fixture = try XCTUnwrap(Bundle(for: type(of: self)).url(forResource: "studio-bridge-fixture",
                                                                    withExtension: "html"))
        let app = XCUIApplication()
        app.launchEnvironment["COMIC_UI_TEST_SCENARIO"] = scenario
        app.launchEnvironment["COMIC_UI_TEST_STOREFRONT"] = "USA"
        app.launchEnvironment[AccountScenario.accountKey] = "signedIn"
        app.launchEnvironment["COMIC_UI_TEST_STUDIO_PAGE"] = try String(contentsOf: fixture, encoding: .utf8)
        startApp(app)
        app.openStudioWorkspace()
        // It is the app's first web page: a busy Mac can take half a minute to start the process for one.
        XCTAssertTrue(app.webViews.staticTexts["Bridge 2: 6 actions"].waitToExist(timeout: 90),
                      "The page and the app did not agree on the bridge. Accessibility tree:\n" + app.debugDescription)
        return app
    }
}

extension XCUIApplication {
    /// Opens the Studio workspace as somebody who starts a comic does: New comic in the Library, the first story, and
    /// Continue. Launch the app with somebody signed in (`AccountScenario.accountKey`).
    @MainActor
    func openStudioWorkspace(file: StaticString = #filePath, line: UInt = #line) {
        openNewComic(file: file, line: line)
        chooseFirstStory(file: file, line: line)
    }

    /// Opens the Studio workspace again as it was left: New comic, and past its story straight to the Studio.
    @MainActor
    func reopenStudioWorkspace(file: StaticString = #filePath, line: UInt = #line) {
        openNewComic(file: file, line: line)
        tapInSheet(buttons["newComic.openStudio"], file: file, line: line)
    }

    /// In the New comic sheet: chooses the first of the stories, and continues in the Studio with it.
    @MainActor
    func chooseFirstStory(file: StaticString = #filePath, line: UInt = #line) {
        tapInSheet(buttons["newComic.starter.last-tram"], file: file, line: line)
        // At the largest text sizes the sheet moves back up to Continue by itself.
        tapInSheet(buttons["newComic.continue"], file: file, line: line)
    }

    @MainActor
    private func openNewComic(file: StaticString, line: UInt) {
        let library = tabBars.buttons["Library"]
        XCTAssertTrue(library.waitToExist(timeout: 15), "The app did not show its tabs.", file: file, line: line)
        library.tap()
        let create = buttons["library.create"]
        // A studio that has just closed left My comics on screen. A busy tab bar has been seen to miss a tap.
        if !create.waitToExist(timeout: 15) {
            print("The tab bar did not take a tap on Library. It is tapped once more.")
            library.tap()
        }
        XCTAssertTrue(create.waitToExist(timeout: 15), "The Library offers New comic.", file: file, line: line)
        create.tap()
    }

    /// Taps `button` once it is in reach, which may take scrolling. The keyboard is up with the sheet and Continue sits on
    /// it, so the drag starts high up, where the sheet itself is. It stops before the finger lifts: a sheet that went on
    /// moving could carry the button past its bar, and no later drag brings it back.
    @MainActor
    private func tapInSheet(_ button: XCUIElement, file: StaticString, line: UInt) {
        XCTAssertTrue(button.waitToExist(timeout: 15), "\(button) is not in the sheet.", file: file, line: line)
        for _ in 0..<16 {
            if isInReach(button) { break }
            coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
                .press(forDuration: 0.05, thenDragTo: coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)),
                       withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        button.tap()
    }

    /// Whether a tap on the middle of a button in the sheet gets to it. XCTest also calls one hittable that lies under the
    /// bar with Continue or under the keyboard.
    @MainActor
    private func isInReach(_ button: XCUIElement) -> Bool {
        let place = button.frame
        // A button with no frame on the screen is not asked whether it can be tapped.
        guard !place.isEmpty, frame.contains(CGPoint(x: place.midX, y: place.midY)), button.isHittable else { return false }
        let keyboard = keyboards.first
        if keyboard.exists, place.midY > keyboard.frame.minY { return false }
        let goOn = buttons["newComic.continue"]
        return button.identifier == "newComic.continue" || !goOn.frame.intersects(place)
    }
}
