import XCTest
@testable import ComicKit

/// A book's chapters over its pages. The first page is the cover.
final class BookChaptersTests: XCTestCase {
    private func assertCovers(_ chapters: BookChapters, _ count: Int, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(chapters.groups.flatMap { Array($0.pages) }, Array(0..<count), file: file, line: line)
        XCTAssertEqual(Set(chapters.groups.map(\.id)).count, chapters.groups.count, file: file, line: line)
    }

    func testABookWithoutChaptersOrWithOneIsNotDivided() {
        for names in [[nil, nil, nil], [nil, "The harbour", nil], [nil, "The harbour", ""]] as [[String?]] {
            let chapters = BookChapters(names)
            XCTAssertEqual(chapters.groups.map(\.name), [nil])
            XCTAssertTrue(chapters.isEmpty)
            XCTAssertNil(chapters.name(at: 1))
            assertCovers(chapters, 3)
        }
        XCTAssertEqual(BookChapters([]).groups, [])
    }

    func testEachChapterHasItsPages() {
        let chapters = BookChapters([nil, "The harbour", nil, "Out at sea", nil, nil])
        XCTAssertEqual(chapters.groups.map(\.name), [nil, "The harbour", "Out at sea"])
        XCTAssertEqual(chapters.groups.map(\.pages), [0..<1, 1..<3, 3..<6])
        XCTAssertEqual(chapters.starts, [1, 3])
        XCTAssertEqual((0..<6).map(chapters.name(at:)),
                       [nil, "The harbour", "The harbour", "Out at sea", "Out at sea", "Out at sea"])
        XCTAssertNil(chapters.name(at: 6))
        assertCovers(chapters, 6)
    }

    func testThePagesBeforeTheFirstChapterStandByThemselves() {
        let chapters = BookChapters([nil, nil, nil, nil, "Low tide", "High tide"])
        XCTAssertEqual(chapters.groups.map(\.pages), [0..<4, 4..<5, 5..<6])
        XCTAssertNil(chapters.name(at: 3), "page 3")
        XCTAssertEqual(chapters.name(at: 4), "Low tide", "the first chapter starts on page 4")
        assertCovers(chapters, 6)
    }

    func testAChapterMayStartWithTheBookAndAnEmptyNameIsNone() {
        let chapters = BookChapters(["Low tide", "", nil, "High tide"])
        XCTAssertEqual(chapters.groups.map(\.name), ["Low tide", "High tide"])
        XCTAssertEqual(chapters.groups.map(\.pages), [0..<3, 3..<4])
        assertCovers(chapters, 4)
    }

    func testANameIsOneLineAndNoLongerThanTheWebKeepsIt() {
        let long = String(repeating: "Low tide ", count: 500)
        let chapters = BookChapters(["Low\n\n tide", " \n ", long])
        XCTAssertEqual(chapters.starts, [0, 2], "a name of nothing but spaces is none")
        XCTAssertEqual(chapters.name(at: 1), "Low tide")
        XCTAssertEqual(chapters.name(at: 2)?.count, BookChapters.longestName)
    }

    /// Page 1 is withheld: it keeps its place in the book, so the chapter still starts there.
    func testAWithheldFirstPageStillStartsItsChapter() {
        struct Page { var chapter: String?, isWithheld = false }
        let pages = [Page(), Page(chapter: "The harbour", isWithheld: true), Page(), Page(chapter: "Home")]
        let chapters = BookChapters(pages.map(\.chapter))
        XCTAssertEqual(chapters.groups.map(\.pages), [0..<1, 1..<3, 3..<4])
        XCTAssertEqual(chapters.name(at: 1), "The harbour")
        assertCovers(chapters, 4)
    }

    func testTheMarksLieInTheReadingDirection() {
        let starts = BookChapters([nil, "The harbour", nil, nil, "Home"]).starts
        XCTAssertEqual(starts.map { PageScrubber.share(of: $0, count: 5, rightToLeft: false) }, [0.25, 1])
        XCTAssertEqual(starts.map { PageScrubber.share(of: $0, count: 5, rightToLeft: true) }, [0.75, 0])
    }
}
