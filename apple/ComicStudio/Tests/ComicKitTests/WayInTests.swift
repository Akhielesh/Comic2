import Foundation
import XCTest
@testable import ComicKit

/// Where the Home Screen's quick actions and the App Shortcuts lead.
final class WayInTests: XCTestCase {
    private let open = "Ab3dEf6hIj9kLm2nP"
    private let unfinished = LibrarySamples.comic(1)

    private func destination(_ way: WayIn, isSignedIn: Bool = false, open: String? = nil,
                             unfinished: LibraryComic? = nil, namesComic: Bool = false) -> WayIn.Destination {
        way.destination(isSignedIn: isSignedIn, openComic: open, unfinished: unfinished, namesComic: namesComic)
    }

    func testAQuickActionComesBackByItsName() {
        for way in WayIn.allCases {
            XCTAssertEqual(WayIn(quickAction: way.quickAction), way)
        }
        XCTAssertNil(WayIn(quickAction: "continueReading"))
        XCTAssertNil(WayIn(quickAction: "ai.dreamstreamstudio.comicstudio.approveEverything"))
    }

    func testContinueReadingIsOfferedOnlyWithSomethingToContinue() {
        XCTAssertEqual(WayIn.quickActions(hasUnfinished: true), [.continueReading, .newComic, .search])
        XCTAssertEqual(WayIn.quickActions(hasUnfinished: false), [.newComic, .search])
    }

    func testContinueReadingOpensTheNewestPlaceOrTheLibrary() {
        XCTAssertEqual(destination(.continueReading, unfinished: unfinished), .comic(unfinished, aloud: false))
        XCTAssertEqual(destination(.continueReading), .library)
        XCTAssertEqual(destination(.continueReading, open: open, unfinished: unfinished), .stay,
                       "the comic being read stays")
    }

    func testTheHomeScreenOpensTheComicItNames() {
        XCTAssertEqual(destination(.continueReading, open: open, unfinished: unfinished, namesComic: true),
                       .comic(unfinished, aloud: false))
        XCTAssertEqual(destination(.continueReading, open: unfinished.id, unfinished: unfinished, namesComic: true), .stay)
        XCTAssertEqual(destination(.continueReading, open: open, namesComic: true), .stay)
    }

    func testReadToMeReadsTheComicBeingRead() {
        XCTAssertEqual(destination(.readToMe, open: open, unfinished: unfinished), .readOpenComicAloud(open))
        XCTAssertEqual(destination(.readToMe, unfinished: unfinished), .comic(unfinished, aloud: true))
        XCTAssertEqual(destination(.readToMe), .library)
    }

    func testThePersonsOwnComicStaysOpenLikeAnyOther() {
        let own = "own.aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
        XCTAssertEqual(destination(.readToMe, isSignedIn: true, open: own, unfinished: unfinished), .readOpenComicAloud(own))
        XCTAssertEqual(destination(.continueReading, isSignedIn: true, open: own, unfinished: unfinished), .stay)
        XCTAssertEqual(destination(.continueReading, isSignedIn: true, open: own, unfinished: unfinished, namesComic: true),
                       .comic(unfinished, aloud: false), "the Home Screen has named another one")
    }

    func testNewComicAsksForAnAccountFirst() {
        XCTAssertEqual(destination(.newComic, isSignedIn: true), .newComic)
        XCTAssertEqual(destination(.newComic, open: open, unfinished: unfinished), .signInThenNewComic)
    }

    func testTheLibraryAndSearchAreAlwaysThere() {
        XCTAssertEqual(destination(.library, open: open, unfinished: unfinished), .library)
        XCTAssertEqual(destination(.search, isSignedIn: true, open: open), .search)
    }
}
