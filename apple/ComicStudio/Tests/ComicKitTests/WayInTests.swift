import Foundation
import XCTest
@testable import ComicKit

/// Where the Home Screen's quick actions and the App Shortcuts lead.
final class WayInTests: XCTestCase {
    private let open = "Ab3dEf6hIj9kLm2nP"
    private let unfinished = LibrarySamples.comic(1)

    private func destination(_ way: WayIn, isSignedIn: Bool = false, open: String? = nil,
                             unfinished: LibraryComic? = nil) -> WayIn.Destination {
        way.destination(isSignedIn: isSignedIn, openComic: open, unfinished: unfinished)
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
        XCTAssertEqual(destination(.continueReading, open: unfinished.id, unfinished: unfinished), .stay,
                       "the comic being read stays")
        XCTAssertEqual(destination(.continueReading, open: open), .stay)
        XCTAssertEqual(destination(.continueReading, open: open, unfinished: unfinished),
                       .comic(unfinished, aloud: false), "the comic the Home Screen names opens")
    }

    func testReadToMeReadsTheComicBeingRead() {
        XCTAssertEqual(destination(.readToMe, open: open, unfinished: unfinished), .readOpenComicAloud(open))
        XCTAssertEqual(destination(.readToMe, unfinished: unfinished), .comic(unfinished, aloud: true))
        XCTAssertEqual(destination(.readToMe), .library)
    }

    func testNewComicAsksForAnAccountFirst() {
        XCTAssertEqual(destination(.newComic, isSignedIn: true), .studio)
        XCTAssertEqual(destination(.newComic, open: open, unfinished: unfinished), .signInThenStudio)
    }

    func testTheLibraryAndSearchAreAlwaysThere() {
        XCTAssertEqual(destination(.library, open: open, unfinished: unfinished), .library)
        XCTAssertEqual(destination(.search, isSignedIn: true, open: open), .search)
    }
}
