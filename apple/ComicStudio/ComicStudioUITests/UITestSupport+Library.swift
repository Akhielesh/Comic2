import XCTest

extension XCTestCase {
    /// The Seventh Parrot fixture holds one page of the comic; here it is six pages, all with that page's art.
    func parrotInSixPages() throws -> String {
        let bundle = Bundle(for: type(of: self))
        let url = try XCTUnwrap(bundle.url(forResource: "OriginalParrotPage", withExtension: "json"))
        var book = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        var document = try XCTUnwrap(book["doc"] as? [String: Any])
        let page = try XCTUnwrap((document["pages"] as? [[String: Any]])?.first)
        document["pages"] = (1...6).map { number in
            page.merging(["id": "page-\(number)", "n": number]) { _, new in new }
        }
        book["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: book), as: UTF8.self)
    }

    /// The scripted catalog with a series, whose issues are Studio Originals in this order.
    func libraryScenario(withSeries title: String, of slugs: [String]) throws -> String {
        let series: [String: Any] = [
            "name": title, "is_public": true, "is_forced_private": false, "content_rating": "PG", "studioVersion": 4,
            "shareSlug": "LibrarySeries0001", "setKind": "series",
            "setMembers": slugs.enumerated().map { ["s": $1, "n": $0 + 1] as [String: Any] }
        ]
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let routes = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).map { route -> [String: Any] in
            guard route["path"] as? String == "/rest/v1/projects" else { return route }
            return route.merging(["steps": [["status": 200, "body": [series]] as [String: Any]]]) { $1 }
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self)
    }

    /// Scrolls until the middle of `element` is clear of a tab bar at the bottom. Slow swipes carry no momentum.
    @MainActor
    func bringCoverIntoReach(_ element: XCUIElement, in app: XCUIApplication,
                             file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitToExist(timeout: 15), file: file, line: line)
        // Its place comes first: asking whether something off the screen can be tapped can fail the test (see waitUntil).
        for _ in 0..<8 {
            if element.frame.midY <= app.frame.maxY - 160 && element.isHittable { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.isHittable, "The cover never came into reach.", file: file, line: line)
    }

    /// The audit on a screen of covers. Their Dynamic Type is checked at AX5 (`ShellAccessibilityTests`): the masthead's
    /// name and a shelf card's title and pages line all grow and stay on screen.
    /// The audit's own Dynamic Type check reports a different line each run ("partially unsupported": a card's pages,
    /// another card's, a title), with no fixed size capping any of them, and the run stops at the first
    /// one; so here its reports are listed in the test's output rather than failing it. The titles under the covers are
    /// cut at two lines by design and the featured comic's first sentence at three, and VoiceOver still reads them
    /// whole, so the audit's clipped-text check and its text detection (which reads the cut line on screen and finds no
    /// element with those words) report them. Text detection also reads words with no element at all: the titles lettered on the
    /// covers, and the cards' lines blurred under the floating tab bar's glass; each card's VoiceOver label carries
    /// its title. The contrast check reads such words too, and names no element for them. Every line the app writes is
    /// an element, so its contrast is still checked; a report with none is listed in the output. So is a clipped text
    /// with no element: the audit makes the text smaller and larger while it looks, and by the time it reports a title
    /// cut at its two lines, that card may have been laid out again. A clipped button or field still fails.
    @MainActor
    func auditShelves(of app: XCUIApplication, named screen: String,
                      alsoSkipping skip: @escaping (XCUIAccessibilityAuditIssue) -> Bool = { _ in false }) throws {
        var dynamicTypeReports: [String] = []
        var paintedWords = 0, clippedWords = 0
        try auditAccessibility(of: app) { issue in
            if skip(issue) { return true }
            switch issue.auditType {
            case .dynamicType:
                let label = issue.element?.label ?? "(no element)"
                let frame = issue.element.map { "\($0.frame)" } ?? "-"
                dynamicTypeReports.append("\(label) at \(frame): \(issue.detailedDescription)")
                return true
            case .textClipped:
                guard issue.element == nil else { return issue.element?.elementType == .staticText }
                clippedWords += 1
                return true
            case .elementDetection: return issue.element == nil || issue.element?.elementType == .staticText
            case .contrast:
                guard issue.element == nil else { return false }
                paintedWords += 1
                return true
            default: return false
            }
        }
        if !dynamicTypeReports.isEmpty {
            print("\(screen) Dynamic Type reports, checked at AX5 instead:\n"
                  + dynamicTypeReports.joined(separator: "\n"))
        }
        if paintedWords > 0 { print("\(screen) contrast reports with no element (words in the art): \(paintedWords)") }
        if clippedWords > 0 { print("\(screen) clipped-text reports with no element: \(clippedWords)") }
    }
}
