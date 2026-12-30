#if DEBUG && targetEnvironment(simulator)
import SwiftUI

/// The UI tests' stand-in for the studio (D6; `ComicStudioUITests/StudioPanelTests.swift`). A Debug simulator build
/// launched with `COMIC_UI_TEST_STUDIO_PAGE` loads that HTML in the first-party web views (the Studio and its
/// dashboard) at the comics origin, instead of the network, so the tests drive the real navigation rules and panels
/// offline. A UI test that names no page gets a quiet one: the real site answers when it likes, and asks for the
/// sign-in sheet over whatever the test is doing. With `COMIC_UI_TEST_STUDIO_SHEET=1` the page loads in a sheet over the
/// studio instead, the way a web view sits in any presented sheet or cover. With `COMIC_UI_TEST_STUDIO_SILENT` nothing
/// answers for the page until somebody taps Try again; the value is how many times sooner the words of that wait come.
/// Release builds hold none of this; the `release` check asserts that no `COMIC_UI_TEST_` key is in the binary.
@MainActor
enum StudioTestPage {
    /// Nothing answers for the page.
    static var isSilent = silence != nil

    private static var silence: Double? {
        ProcessInfo.processInfo.environment["COMIC_UI_TEST_STUDIO_SILENT"].flatMap(Double.init)
    }

    /// A time of the wait for the studio, as this launch keeps it.
    static func wait(_ seconds: TimeInterval) -> TimeInterval { seconds / max(silence ?? 1, 1) }

    /// The HTML a first-party web view loads instead of its destination, or nil to load the destination.
    static func html(inSheet: Bool) -> String? {
        guard let page = ProcessInfo.processInfo.environment["COMIC_UI_TEST_STUDIO_PAGE"] else {
            return DebugLaunchRoute.isUITestLaunch ? quietPage("The studio is open.") : nil
        }
        guard showsSheet, !inSheet else { return page }
        return quietPage("The test page is in the sheet.")
    }

    private static func quietPage(_ words: String) -> String {
        """
        <!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">\
        <title>Studio</title></head><body><p>\(words)</p></body></html>
        """
    }

    static var showsSheet: Bool {
        ProcessInfo.processInfo.environment["COMIC_UI_TEST_STUDIO_SHEET"] == "1"
    }
}

/// Presents the test page in a sheet over the studio a moment after it appears (once a covering presentation has
/// settled), when `COMIC_UI_TEST_STUDIO_SHEET` asks.
struct StudioTestSheet: ViewModifier {
    let controller: StudioWebController
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $shown) {
                StudioTestSheetPage(destination: controller.destination)
            }
            .task {
                guard StudioTestPage.showsSheet, controller.surface == .studio, !controller.isInTestSheet else { return }
                try? await Task.sleep(for: .seconds(1))
                if !Task.isCancelled { shown = true }
            }
    }
}

private struct StudioTestSheetPage: View {
    @StateObject private var controller: StudioWebController

    init(destination: WebStudioDestination) {
        _controller = StateObject(wrappedValue: StudioWebController(destination: destination, inTestSheet: true))
    }

    var body: some View {
        StudioWebView(controller: controller)
            .onAppear { controller.startIfNeeded() }
    }
}

extension StudioWebController {
    convenience init(destination: WebStudioDestination, inTestSheet: Bool) {
        self.init(destination: destination)
        isInTestSheet = inTestSheet
    }
}
#endif
