import XCTest

/// The page control of a longer comic: a finger that drags along the reader's row scrubs through the book.
final class ReaderPageControlTests: XCTestCase {
    private static let wait: TimeInterval = 15

    @MainActor
    func testDraggingAlongTheRowGoesThroughTheBook() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=4&lang=en",
                               publication: try ninePageFixture(), artwork: twoPanelArtwork())
        let page = app.buttons["Page 4"]
        XCTAssertTrue(page.waitToExist(timeout: 30))
        XCTAssertEqual(page.value as? String, "of 9")
        let art = app.descendants(matching: .any).matching(identifier: "Page 4 artwork").first
        XCTAssertTrue(art.waitToExist(timeout: Self.wait))
        attachDesignScreenshot(app, named: "reader-page-control")

        let next = app.buttons["reader.nextPage"]
        page.press(forDuration: 0.1, thenDragTo: next)
        XCTAssertTrue(app.buttons["Page 9"].waitToExist(timeout: Self.wait), "The row's end is the book's end.")
        XCTAssertTrue(next.isEnabled, "After the last page comes the End card.")
    }

    /// The bilingual fixture as plain artwork that reads from the left, with nine pages.
    private func ninePageFixture() throws -> String {
        let data = Data(try bilingualStoryFixture().utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        document["format"] = ["language": "en", "readingDirection": "ltr", "lettering": "in_art"]
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        let last = try XCTUnwrap(pages.last)
        for number in 3...9 {
            var page = last
            page["id"] = "pg_\(number)"
            page["n"] = number
            pages.append(page)
        }
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }
}
