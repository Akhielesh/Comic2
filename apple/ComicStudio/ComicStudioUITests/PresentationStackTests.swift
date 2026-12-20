import XCTest

/// The presentation stack's pairings (M1 plan § 3.3, critique 5), from the Debug presentation demo
/// (COMIC_UI_TEST_PRESENTATION_DEMO): each demo layer has its real screen's style and can present any kind over
/// itself. Each test presents one pairing, checks the upper layer is shown, closes it, and checks the lower layer is
/// back and usable.
final class PresentationStackTests: XCTestCase {
    @MainActor
    func testSignInOverTheWorkspace() {
        assertPairing(root: "workspace", over: "signIn", overTitle: "Sign-in sheet")
    }

    @MainActor
    func testAccountOverTheWorkspace() {
        assertPairing(root: "workspace", over: "account", overTitle: "Account")
    }

    @MainActor
    func testReaderOverTheWorkspace() {
        assertPairing(root: "workspace", over: "reader", overTitle: "Reader")
    }

    @MainActor
    func testSheetOverTheReader() {
        assertPairing(root: "reader", over: "sheet", overTitle: "Sheet")
    }

    @MainActor
    func testSheetOverAccount() {
        assertPairing(root: "account", over: "sheet", overTitle: "Sheet")
    }

    @MainActor
    func testGateOverASheet() {
        assertPairing(root: "sheet", over: "gate", overTitle: "Gate")
    }

    @MainActor
    private func assertPairing(root: String, over: String, overTitle: String,
                               file: StaticString = #filePath, line: UInt = #line) {
        continueAfterFailure = false
        let app = launchApp(environment: [UITestLaunch.presentationDemoKey: root])
        let lower = app.staticTexts["demo.0.title"]
        XCTAssertTrue(lower.waitForExistence(timeout: 15), "The demo's \(root) layer never appeared.",
                      file: file, line: line)

        let present = app.buttons["demo.0.present.\(over)"]
        XCTAssertTrue(present.waitForExistence(timeout: 5), file: file, line: line)
        present.tap()
        let upper = app.staticTexts["demo.1.title"]
        XCTAssertTrue(upper.waitForExistence(timeout: 10), "\(overTitle) was not presented over \(root).",
                      file: file, line: line)
        XCTAssertTrue(upper.label.hasPrefix(overTitle), "Found \(upper.label).", file: file, line: line)
        // A busy CI simulator can take several seconds over each look at the screen.
        XCTAssertTrue(waitUntil(present, isHittable: false, timeout: 15), "\(overTitle) covers the \(root) layer.",
                      file: file, line: line)

        app.buttons["demo.1.close"].tap()
        waitForDismissal(of: upper, file: file, line: line)
        XCTAssertTrue(waitUntil(present, isHittable: true, timeout: 15), "The \(root) layer is back and usable.",
                      file: file, line: line)
        XCTAssertTrue(lower.exists, file: file, line: line)
    }
}
