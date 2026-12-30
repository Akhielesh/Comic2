import XCTest

/// A Library with comics for older readers among the others, for the tests of Search under the filter: the Original West
/// of the Glass Hills and the whole style "Night ink", with The Cinder Road, are rated PG-13; the style "Woodcut" has
/// two comics for everybody.
enum FilteredSearch {
    static let west = "library.comic.DSOriginalWest001"
    static let cinder = "library.comic.SearchCinder00001"

    fileprivate static let members: [[String: Any]] = [
        member("The Cinder Road", "SearchCinder00001", rating: "PG-13", style: "Night ink"),
        member("Ash and Iron", "SearchAshIron0001", rating: "PG-13", style: "Night ink"),
        member("Six Bells", "SearchSixBells001", rating: "PG-13", style: "Night ink"),
        member("The Paper Kite", "SearchPaperKite01", rating: "PG", style: "Woodcut"),
        member("A Lamp for Winter", "SearchLampWinter1", rating: "G", style: "Woodcut")
    ]

    private static func member(_ title: String, _ slug: String, rating: String, style: String) -> [String: Any] {
        ["name": title, "is_public": true, "is_forced_private": false, "content_rating": rating, "studioVersion": 4,
         "shareSlug": slug, "shownStyle": style]
    }
}

extension XCUIApplication {
    /// The row of a series Search found.
    @MainActor
    func foundSeries(_ slug: String) -> XCUIElement {
        descendants(matching: .any).matching(identifier: "search.series." + slug).first
    }
}

extension XCTestCase {
    func filteredSearchScenario() throws -> String {
        let catalog = try JSONSerialization.jsonObject(with: Data(try libraryScenario().utf8)) as? [String: Any]
        let routes = try XCTUnwrap(catalog?["routes"] as? [[String: Any]]).map { route -> [String: Any] in
            var rows = FilteredSearch.members
            if route["path"] as? String != "/rest/v1/projects" {
                let steps = route["steps"] as? [[String: Any]]
                rows = (steps?.first?["body"] as? [[String: Any]] ?? []).map { row in
                    row["slug"] as? String == "DSOriginalWest001" ? row.merging(["rating": "PG-13"]) { $1 } : row
                }
            }
            return route.merging(["steps": [["status": 200, "body": rows] as [String: Any]]]) { $1 }
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: ["routes": routes]), as: UTF8.self)
    }

    /// Chooses Kids-friendly in the Library: in the menu beside New comic, or at the accessibility text sizes in the one
    /// beside the account.
    @MainActor
    func chooseKidsFriendly(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let filter = libraryFilter(in: app)
        XCTAssertTrue(waitUntil(filter, isHittable: true), file: file, line: line)
        filter.tap()
        tapWhatIsNamed("Kids-friendly", in: app, file: file, line: line)
        XCTAssertTrue(comesTrue(within: 15) { filter.exists && filter.value as? String == "Kids-friendly" },
                      file: file, line: line)
    }

    /// The Library's filter, whose value is the choice.
    @MainActor
    func libraryFilter(in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "identifier == %@ OR identifier == %@",
                                         "library.filter", "library.more")).first
    }

    /// Taps the element with this name, for one that is a button on one system and something else on another: a menu's
    /// switch, or an iPad's tab, which is along the top or in the sidebar.
    @MainActor
    func tapWhatIsNamed(_ name: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let named = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name))
        var found: XCUIElement?
        XCTAssertTrue(comesTrue(within: 15) {
            found = named.allElementsBoundByIndex.first { !$0.frame.isEmpty && $0.isHittable }
            return found != nil
        }, "“\(name)” should be there to tap.", file: file, line: line)
        found?.tap()
    }
}
