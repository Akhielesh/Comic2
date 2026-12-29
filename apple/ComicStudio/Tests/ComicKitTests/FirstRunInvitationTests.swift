import ComicKit
import XCTest

final class FirstRunInvitationTests: XCTestCase {
    func testItShowsOnlyToSomebodyKnownToBeSignedOut() {
        let card = FirstRunInvitation(isOver: false)
        XCTAssertTrue(card.shows(to: .signedOut))
        XCTAssertFalse(card.shows(to: .signedIn))
        XCTAssertFalse(card.shows(to: .unsettled), "Nothing flashes up before the account is known.")
    }

    func testUsedOrDismissedItIsOverForGood() {
        var card = FirstRunInvitation(isOver: false)
        card.end()
        XCTAssertTrue(card.isOver)
        XCTAssertFalse(card.shows(to: .signedOut))
        XCTAssertFalse(FirstRunInvitation(isOver: true).shows(to: .signedOut), "Nor at the next launch.")
    }

    func testSigningInAnywhereEndsIt() {
        var card = FirstRunInvitation(isOver: false)
        card.meet(.unsettled)
        card.meet(.signedOut)
        XCTAssertFalse(card.isOver)
        card.meet(.signedIn)
        XCTAssertFalse(card.shows(to: .signedOut), "Signed out again, the person has been here before.")
    }
}
