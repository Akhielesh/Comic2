import XCTest

extension SeriesScript {
    /// The same series in a Library whose newest comics have only its second issue. The first is older, and is answered
    /// only when it is asked for by its address; it is rated PG-13, so the kids-friendly filter leaves it out.
    static func library(_ catalog: String) throws -> [String: String] {
        let projects = "/rest/v1/projects", host = "bdjfmxfmhqhzvgrhbbzm.supabase.co"
        let row = { (slug: String, name: String, rating: String, more: [String: Any]) -> [String: Any] in
            ["name": name, "is_public": true, "is_forced_private": false, "content_rating": rating, "studioVersion": 4,
             "shareSlug": slug].merging(more) { $1 }
        }
        let route = { (query: String?, rows: [[String: Any]]) -> [String: Any] in
            var route: [String: Any] = ["method": "GET", "host": host, "path": projects,
                                        "steps": [["status": 200, "body": rows] as [String: Any]]]
            route["query"] = query
            return route
        }
        let members = [first, second, third].enumerated().map { ["s": $1, "n": $0 + 1] as [String: Any] }
        let scenario = try JSONSerialization.jsonObject(with: Data(catalog.utf8)) as? [String: Any]
        let others = (scenario?["routes"] as? [[String: Any]] ?? []).filter { $0["path"] as? String != projects }
        let routes = others + [
            route("setKind=not.is.null", [row(series, "Moon Pirates", "PG-13", ["setKind": "series", "setMembers": members])]),
            route("shareSlug=in.(", [row(first, titles[first] ?? "", "PG-13", [:])]),
            route(nil, [row(second, titles[second] ?? "", "PG", [:])])
        ]
        var environment = try environment(opening: series, answers: [
            series: [seriesPage()], first: [issue(first)], second: [issue(second)]
        ])
        environment[UITestLaunch.openURLKey] = nil
        environment["COMIC_UI_TEST_SCENARIO"] = String(
            decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self
        )
        return environment
    }

    /// An issue whose pages are files of its own, as every comic's are: having one issue is not having the other.
    static func ownIssue(_ slug: String) throws -> [String: Any] {
        let json = try JSONSerialization.data(withJSONObject: issue(slug), options: .withoutEscapingSlashes)
        let own = String(decoding: json, as: UTF8.self)
            .replacingOccurrences(of: "pub/S", with: slug == first ? "pub/S" : "pub/T")
        return try JSONSerialization.jsonObject(with: Data(own.utf8)) as? [String: Any] ?? [:]
    }

    /// The first issue with more pages than a reader makes ready by itself, nine at the most.
    static func longIssue(pages count: Int) -> [String: Any] {
        var long = issue(first)
        guard var doc = long["doc"] as? [String: Any], let page = (doc["pages"] as? [[String: Any]])?.first,
              let (path, address) = (long["urls"] as? [String: String])?.first(where: { $0.key.hasSuffix("1.webp") }) else {
            return long
        }
        let name = { (file: String, page: Int) in file.replacingOccurrences(of: "1.webp", with: "\(page).webp") }
        doc["pages"] = (1...count).map { number in
            page.merging(["id": "page-\(number)", "n": number, "readerAlt": "The harbour on page \(number).",
                          "render": ["asset": ["path": name(path, number)]]]) { $1 }
        }
        long["doc"] = doc
        long["urls"] = Dictionary(uniqueKeysWithValues: (1...count).map { (name(path, $0), name(address, $0)) })
        return long
    }

    /// `answer` for something that opens from its link alone.
    static func unlisted(_ answer: [String: Any]) -> [String: Any] {
        var publication = answer["publication"] as? [String: Any] ?? [:]
        publication["visibility"] = "unlisted"
        return answer.merging(["publication": publication]) { $1 }
    }
}

extension XCUIApplication {
    /// The title of the series' shelf, a heading and a button in one.
    @MainActor var seriesShelfTitle: XCUIElement { named("shelf.series-" + SeriesScript.series) }

    /// The line on a comic's page that says which issue it is.
    @MainActor var comicSeriesLine: XCUIElement { named("comic.series") }

    @MainActor
    func libraryCover(_ slug: String) -> XCUIElement { buttons.matching(identifier: "library.comic." + slug).first }

    @MainActor
    private func named(_ identifier: String) -> XCUIElement {
        descendants(matching: .any).matching(identifier: identifier).first
    }
}

extension XCTestCase {
    /// The audit for the controls named here, on a screen of covers or of a comic's pages: the words lettered in the art
    /// and the system's own glass are reported there too. The growth of these controls' text is checked at AX5 instead,
    /// as on the shelves (`auditShelves`).
    @MainActor
    func auditControls(_ identifiers: Set<String>, of app: XCUIApplication) throws {
        try auditAccessibility(of: app) { issue in
            guard let element = issue.element, identifiers.contains(element.identifier) else { return true }
            return issue.auditType == .dynamicType
        }
    }

    /// The audit for the page of a series. A row holds a cover, whose letters are art, so what is read from the screen's
    /// pixels is left out there.
    @MainActor
    func auditSeriesPage(_ app: XCUIApplication) throws {
        try auditAccessibility(of: app) { issue in
            guard let name = issue.element?.identifier, issue.auditType != .dynamicType else { return true }
            if name == "set.start" || name == "set.more" { return false }
            return !name.hasPrefix("set.issue.") || issue.auditType == .contrast || issue.auditType == .textClipped
                || issue.auditType == .elementDetection
        }
    }

    /// Scrolls down until `element` is well above a tab bar at the bottom: fast while it is far away, as at the largest
    /// text sizes, then slowly, as a slow swipe carries no momentum.
    @MainActor
    func comeDown(to element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitToExist(timeout: 15), file: file, line: line)
        let height = app.frame.height
        for _ in 0..<30 {
            let top = element.frame.minY
            if top >= 0 && top <= height * 0.6 { break }
            if top < 0 {
                app.swipeDown(velocity: .slow)
            } else {
                app.swipeUp(velocity: top > height * 2.5 ? .default : .slow)
            }
        }
        XCTAssertTrue(waitUntil(element, isHittable: true), "\(element) should come onto the screen.", file: file, line: line)
    }

    /// The system draws its sheet outside the app. Where XCTest cannot read its Cancel, the corner it stands in is tapped.
    @MainActor
    func cancelCalendar(_ sheet: XCUIElement, in app: XCUIApplication) {
        let button = app.buttons["Cancel"]
        let discard = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Discard")).first
        _ = button.waitToExist(timeout: 15)
        for _ in 0..<4 {
            if discard.exists {
                discard.tap()
            } else if button.exists {
                button.tap()
            } else {
                sheet.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(CGVector(dx: 44, dy: 32)).tap()
            }
            if comesTrue(within: 5, { !sheet.exists }) { return }
        }
        waitForDismissal(of: sheet)
    }
}
