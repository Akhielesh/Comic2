import XCTest
@testable import ComicKit

final class CastPageTests: XCTestCase {
    private func member(_ name: String, _ tier: String? = "lead", kind: String? = nil, picture: String? = "p") -> CastPage.Member {
        CastPage.Member(name: name, tier: tier, kind: kind, picture: picture)
    }

    func testWhoIsOnThePageAndInWhatOrder() throws {
        let page = try XCTUnwrap(CastPage(of: [
            member("The Lamp", "extra", kind: "object"), member("Old  Toma \n", "support"), member("Wren"),
            member("Nobody drew me", picture: nil), member("Moss", "support", kind: "animal"), member("  "),
            member("Pip", "extra")
        ]))
        XCTAssertEqual(page.figures.map(\.name), ["Wren", "Unnamed", "Old Toma", "Moss", "The Lamp", "Pip"])
        XCTAssertEqual(page.figures.map(\.role), ["Lead", "Lead", "Support", "Companion", "Prop", "Extra"])
        XCTAssertEqual(page.spoken, "Meet the cast: Wren, Unnamed, Old Toma, Moss, The Lamp, Pip.")
    }

    func testNoMoreThanSixAndTheLeadsStay() throws {
        let page = try XCTUnwrap(CastPage(of: (1...7).map { member("Extra \($0)", "extra", kind: "vehicle") } + [member("Wren")]))
        XCTAssertEqual(page.figures.map(\.name), ["Wren", "Extra 1", "Extra 2", "Extra 3", "Extra 4", "Extra 5"])
        XCTAssertEqual(page.figures.last?.role, "Prop")
    }

    func testAMemberOfAnotherKindComesLast() throws {
        let page = try XCTUnwrap(CastPage(of: [member("New", "newer"), member("Pip", "extra"), member("Old", nil, kind: "animal")]))
        XCTAssertEqual(page.figures.map(\.name), ["Pip", "New", "Old"])
        XCTAssertEqual(page.figures.map(\.role), ["Extra", "Support", "Companion"])
    }

    func testWithoutAPictureThereIsNoPage() {
        XCTAssertNil(CastPage(of: []))
        XCTAssertNil(CastPage(of: [member("Wren", picture: nil)]))
    }
}
