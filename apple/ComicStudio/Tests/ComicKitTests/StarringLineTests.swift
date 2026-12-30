import XCTest
@testable import ComicKit

final class StarringLineTests: XCTestCase {
    func testTheNamesAreJoinedAsPeopleSayThem() {
        XCTAssertNil(StarringLine([]))
        XCTAssertEqual(StarringLine(["Mira"])?.text, "Starring Mira")
        XCTAssertEqual(StarringLine(["Mira", "Tara"])?.text, "Starring Mira and Tara")
        XCTAssertEqual(StarringLine(["Mira", "Tara", "Bo"])?.text, "Starring Mira, Tara and Bo")
        XCTAssertEqual(StarringLine(["Mira", "Tara", "Bo", "Old Ana"])?.text, "Starring Mira, Tara, Bo and Old Ana")
    }

    func testNamesAreToldApartFromTheWordsAroundThem() {
        XCTAssertEqual(StarringLine(["मीरा", "तारा"])?.parts,
                       [.words("Starring "), .name("मीरा"), .words(" and "), .name("तारा")])
    }

    func testNamesWrittenFromRightToLeftKeepTheirOrder() {
        XCTAssertEqual(StarringLine(["ليلى", "Bo", "سامي"])?.parts,
                       [.words("Starring "), .name("\u{2068}ليلى\u{2069}"), .words(", "), .name("Bo"),
                        .words(" and "), .name("\u{2068}سامي\u{2069}")])
        // Written with the ready-made forms of the letters, as some keyboards still do.
        XCTAssertEqual(StarringLine(["\u{FEE2}\u{FEF3}"])?.parts.last, .name("\u{2068}\u{FEE2}\u{FEF3}\u{2069}"))
    }

    func testNoNameTurnsTheOthersRound() {
        XCTAssertEqual(StarringLine(["Mira\u{202E}", "\u{2067}Tara", "Bo"])?.text, "Starring Mira, Tara and Bo")
        XCTAssertEqual(StarringLine(["Mira", "\u{202E}"])?.text, "Starring Mira")
        XCTAssertNil(StarringLine(["\u{202E}\u{202C}"]))
    }
}
