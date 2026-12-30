import ComicKit
import XCTest

final class FirstRunPlaceTests: XCTestCase {
    private func place(isShown: Bool = true, hasFeatured: Bool, hasAnswered: Bool, now: FirstRunPlace? = nil) -> FirstRunPlace? {
        FirstRunPlace(isShown: isShown, hasFeatured: hasFeatured, hasAnswered: hasAnswered, now: now)
    }

    func testAComicToReadComesBeforeTheCard() {
        XCTAssertEqual(place(hasFeatured: true, hasAnswered: false), .underFeatured, "The Originals are in the app.")
        XCTAssertEqual(place(hasFeatured: true, hasAnswered: true), .underFeatured)
    }

    func testWithoutAComicOfTheDayItStandsFirst() {
        XCTAssertEqual(place(hasFeatured: false, hasAnswered: true), .first)
        XCTAssertNil(place(hasFeatured: false, hasAnswered: false), "It waits until that is known.")
    }

    func testItDoesNotMoveWhileItIsThere() {
        for hasFeatured in [true, false] {
            for hasAnswered in [true, false] {
                XCTAssertEqual(place(hasFeatured: hasFeatured, hasAnswered: hasAnswered, now: .first), .first)
                XCTAssertEqual(place(hasFeatured: hasFeatured, hasAnswered: hasAnswered, now: .underFeatured),
                               .underFeatured)
                XCTAssertNil(place(isShown: false, hasFeatured: hasFeatured, hasAnswered: hasAnswered, now: .first))
                XCTAssertNil(place(isShown: false, hasFeatured: hasFeatured, hasAnswered: hasAnswered))
            }
        }
    }

    /// As a first launch goes when nothing is on the device: the card is there once, in one place.
    func testAFirstLaunchFromStartToEnd() {
        var now: FirstRunPlace?
        var seen: [FirstRunPlace?] = []
        for (hasFeatured, hasAnswered) in [(false, false), (true, false), (true, true), (false, true), (true, true)] {
            now = place(hasFeatured: hasFeatured, hasAnswered: hasAnswered, now: now)
            seen.append(now)
        }
        XCTAssertEqual(seen, [nil, .underFeatured, .underFeatured, .underFeatured, .underFeatured])
    }
}
