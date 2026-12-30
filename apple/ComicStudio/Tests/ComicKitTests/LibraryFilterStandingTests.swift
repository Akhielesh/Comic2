import ComicKit
import XCTest

final class LibraryFilterStandingTests: XCTestCase {
    func testAYoungCreatorStartsWithKidsFriendlyComics() {
        var standing = LibraryFilterStanding()
        standing.signedIn("mira")
        XCTAssertEqual(standing.filter, .all, "Nothing changes before the server has said.")
        XCTAssertNil(standing.isYoung)
        standing.learned(isYoung: true, of: "mira")
        XCTAssertEqual(standing.filter, .kidsFriendly)

        standing.choose(.all)
        standing.learned(isYoung: true, of: "mira")
        standing.signedIn("mira")
        XCTAssertEqual(standing.filter, .all, "What they chose stays for the account.")
        XCTAssertEqual(standing.isYoung, true)

        standing.signedOut()
        XCTAssertEqual(standing, LibraryFilterStanding(), "Nothing of the account stays.")
        standing.signedIn("mira")
        standing.learned(isYoung: true, of: "mira")
        XCTAssertEqual(standing.filter, .kidsFriendly, "They have not chosen since signing in again.")
    }

    func testAFilterChosenBeforeTheAnswerStays() {
        var standing = LibraryFilterStanding()
        standing.signedIn("mira")
        standing.choose(.all)
        standing.learned(isYoung: true, of: "mira")
        XCTAssertEqual(standing.filter, .all)
    }

    /// Search's "Show all comics" chooses the Library's one filter, as the Library's own menu does.
    func testShowAllComicsStays() throws {
        var reader = LibraryFilterStanding()
        reader.choose(.kidsFriendly)
        reader.choose(.all)
        reader.startedSignedOut()
        XCTAssertEqual(reader.filter, .all, "Without an account.")

        var young = LibraryFilterStanding()
        young.signedIn("mira")
        young.learned(isYoung: true, of: "mira")
        XCTAssertEqual(young.filter, .kidsFriendly)
        young.choose(.all)
        XCTAssertTrue(young.hasChosen)
        young = try JSONDecoder().decode(LibraryFilterStanding.self, from: JSONEncoder().encode(young))
        young.learned(isYoung: true, of: "mira")
        XCTAssertEqual(young.filter, .all, "A later answer does not turn it back, after another launch either.")
        young.signedOut()
        young.signedIn("mira")
        young.learned(isYoung: true, of: "mira")
        XCTAssertEqual(young.filter, .kidsFriendly, "The next sign-in starts again.")
    }

    func testEverybodyElseKeepsWhatTheyHad() {
        var standing = LibraryFilterStanding()
        standing.choose(.kidsFriendly)
        standing.startedSignedOut()
        XCTAssertEqual(standing.filter, .kidsFriendly, "Reading without an account has no sign-out.")
        standing.signedIn("noa")
        standing.learned(isYoung: false, of: "noa")
        XCTAssertEqual(standing.filter, .kidsFriendly)
        standing.learned(isYoung: true, of: "somebody else")
        XCTAssertEqual(standing.isYoung, false, "An answer that comes late is not about them.")
        standing.startedSignedOut()
        XCTAssertEqual(standing.filter, .all, "The account’s session ended just before the app was closed.")
    }

    func testAChoiceMadeSignedOutIsNotTheYoungCreators() {
        var standing = LibraryFilterStanding()
        standing.choose(.all)
        standing.signedIn("mira")
        standing.learned(isYoung: true, of: "mira")
        XCTAssertEqual(standing.filter, .kidsFriendly)
    }

    func testTheNextPersonDoesNotGetTheLastOnesFilter() {
        var standing = LibraryFilterStanding()
        standing.signedIn("mira")
        standing.learned(isYoung: true, of: "mira")
        standing.signedIn("noa")
        XCTAssertEqual(standing.filter, .all)
        XCTAssertNil(standing.isYoung)
        XCTAssertFalse(standing.hasChosen)
    }

    func testItIsKeptOverLaunches() throws {
        var standing = LibraryFilterStanding()
        standing.signedIn("mira")
        standing.learned(isYoung: true, of: "mira")
        XCTAssertEqual(try JSONDecoder().decode(LibraryFilterStanding.self, from: JSONEncoder().encode(standing)), standing)
    }
}
