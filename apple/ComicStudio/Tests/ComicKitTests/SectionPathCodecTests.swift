import Foundation
import XCTest
@testable import ComicKit

final class SectionPathCodecTests: XCTestCase {
    private enum Section: String, CaseIterable, Hashable {
        case library, myComics, search
    }

    /// The JSON SwiftUI writes for a `NavigationPath` holding one pushed screen (type name, then the value's JSON).
    private let onePushed = Data(
        #"["ComicStudio.OnDeviceComicRoute","{\"id\":\"0F7C1B9E-1D5A-4C1E-9B7A-2D8E5F6A7B8C\"}"]"#.utf8
    )

    func testPathsSurviveARoundTrip() {
        let deeper = Data(#"["A","{}","B","{}"]"#.utf8)
        let stored = SectionPathCodec.encode([Section.myComics: onePushed, .library: deeper])
        XCTAssertEqual(SectionPathCodec.decode(stored, as: Section.self), [.myComics: onePushed, .library: deeper])
    }

    func testTabsAtTheirRootAreLeftOut() {
        XCTAssertEqual(SectionPathCodec.encode([Section.library: Data(), .search: Data()]), Data())
        let stored = SectionPathCodec.encode([Section.library: Data(), .myComics: onePushed])
        XCTAssertEqual(SectionPathCodec.decode(stored, as: Section.self), [.myComics: onePushed])
    }

    func testTheSamePathsAlwaysGiveTheSameBytes() throws {
        let paths: [Section: Data] = [.search: Data("s".utf8), .library: Data("l".utf8), .myComics: Data("m".utf8)]
        let first = SectionPathCodec.encode(paths)
        for _ in 0..<5 {
            XCTAssertEqual(SectionPathCodec.encode(paths), first)
        }
        let text = String(decoding: first, as: UTF8.self)
        let library = try XCTUnwrap(text.range(of: "library"))
        let search = try XCTUnwrap(text.range(of: "search"))
        XCTAssertLessThan(library.lowerBound, search.lowerBound, "Keys are sorted.")
    }

    func testAnythingUnreadableStartsEveryTabAtItsRoot() {
        let unreadable = [
            Data(),
            Data("not json".utf8),
            Data("[]".utf8),
            Data(#"{"paths":{"library":"QQ=="}}"#.utf8),
            Data(#"{"v":2,"paths":{"library":"QQ=="}}"#.utf8),
            Data(#"{"v":1,"paths":{"library":"not base64!"}}"#.utf8),
            Data(#"{"v":1,"paths":"library"}"#.utf8)
        ]
        for value in unreadable {
            XCTAssertEqual(SectionPathCodec.decode(value, as: Section.self), [:],
                           String(decoding: value, as: UTF8.self))
        }
    }

    func testAGoneTabAndAnOversizedPathAreDropped() {
        let big = Data(repeating: 0x41, count: SectionPathCodec.maxBytesPerSection + 1)
        let oversized = big.base64EncodedString()
        let stored = Data(
            #"{"v":1,"paths":{"studio":"QQ==","onDevice":"QQ==","search":"\#(oversized)","myComics":"QQ=="}}"#.utf8
        )
        XCTAssertEqual(SectionPathCodec.decode(stored, as: Section.self), [.myComics: Data("A".utf8)])
        XCTAssertEqual(SectionPathCodec.encode([Section.search: big]), Data(), "An oversized path is never written.")
        let largest = Data(repeating: 0x41, count: SectionPathCodec.maxBytesPerSection)
        XCTAssertEqual(SectionPathCodec.decode(SectionPathCodec.encode([Section.search: largest]), as: Section.self),
                       [.search: largest])
    }
}
