import Foundation
import XCTest
@testable import ComicKit

final class ServerSentEventsTests: XCTestCase {
    private func events(_ pieces: [Data], longest: Int = 1_000) -> [String] {
        var parser = ServerSentEventParser(longestEvent: longest)
        return pieces.flatMap { parser.feed($0) }.map { $0.name + "=" + String(decoding: $0.data, as: UTF8.self) }
    }

    private func events(_ text: String..., longest: Int = 1_000) -> [String] {
        events(text.map { Data($0.utf8) }, longest: longest)
    }

    func testAnEventIsGivenOnceItsBlankLineIsThere() {
        XCTAssertEqual(events("event: hello\ndata: {\"rev\":1}\n\n"), [#"hello={"rev":1}"#])
        XCTAssertEqual(events("event: hello\ndata: {\"rev\":1}\n"), [], "Without its end it may not be whole.")
        XCTAssertEqual(events("data: a\n\ndata: b\n\n"), ["message=a", "message=b"])
        XCTAssertEqual(events("event: x\n\n", "data: a\n\n"), ["message=a"], "A name without data names nothing.")
    }

    func testPiecesMayEndAnywhere() {
        let text = "event: ops\r\ndata: {\"title\":\"Café 🌙\"}\r\n\r\n: keep-alive\n\nevent: done\ndata: {}\n\n"
        let whole = events(text)
        XCTAssertEqual(whole, [#"ops={"title":"Café 🌙"}"#, "done={}"])
        let bytes = Data(text.utf8)
        for cut in 0...bytes.count {
            XCTAssertEqual(events([Data(bytes.prefix(cut)), Data(bytes.dropFirst(cut))]), whole, "Cut at \(cut).")
        }
        XCTAssertEqual(events(bytes.map { Data([$0]) }), whole, "One byte at a time.")
    }

    func testTheThreeLineEndings() {
        for end in ["\n", "\r", "\r\n"] {
            XCTAssertEqual(events("event: a", end, "data: 1", end, end, "data: 2", end, end), ["a=1", "message=2"])
        }
        XCTAssertEqual(events("data: 1\r", "\n\r", "\ndata: 2\r\n\r\n"), ["message=1", "message=2"],
                       "A CR and its LF in two pieces are one ending.")
    }

    func testCommentsAndOtherFieldsSayNothing() {
        XCTAssertEqual(events(": keep-alive\n\n: keep-alive\n\n"), [])
        XCTAssertEqual(events("id: 7\nretry: 10\nevent: a\n: a comment\ndata: 1\nunknown\n\n"), ["a=1"])
    }

    func testDataLinesAreJoinedAndLoseOneSpace() {
        XCTAssertEqual(events("data:1\ndata: 2\ndata:  3\n\n"), ["message=1\n2\n 3"])
        XCTAssertEqual(events("data\n\n"), [])
        XCTAssertEqual(events("\u{FEFF}data: 1\n\n"), ["message=1"], "A byte order mark is no part of the first field.")
    }

    func testAnEventThatIsTooLongIsLeftOutAndTheNextIsRead() {
        let long = String(repeating: "x", count: 300)
        XCTAssertEqual(events("event: a\ndata: \(long)\nevent: b\n\ndata: 2\n\n", longest: 100), ["message=2"])
        XCTAssertEqual(events("data: ", long, long, "\n", "\n", "data: 2\n\n", longest: 100), ["message=2"])
        let many = String(repeating: "data: 12345678\n", count: 40)
        XCTAssertEqual(events(many + "\ndata: 2\n\n", longest: 100), ["message=2"], "Many short lines count too.")
        XCTAssertEqual(events("data: \(long)\n\n"), ["message=" + long])
    }
}
