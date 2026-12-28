import ComicKit
import XCTest

/// Invented comics for the Library's tests.
enum LibrarySamples {
    static func slug(_ number: Int) -> String { String(format: "Sample%011d", number) }

    static func comic(_ number: Int, _ title: String = "A Quiet Tide", summary: String = "", creator: String? = nil,
                      rating: String = "PG", style: String? = nil, pages: Int? = 12, isLandscape: Bool = false,
                      readsRightToLeft: Bool = false, isOriginal: Bool = false) -> LibraryComic {
        LibraryComic(id: slug(number), link: DreamStreamHosts.publicComicLink(slug(number))!, title: title,
                     summary: summary, creator: creator, rating: rating, style: style, pages: pages,
                     isLandscape: isLandscape, readsRightToLeft: readsRightToLeft, isOriginal: isOriginal)
    }
}

final class LibraryCatalogTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func comics(_ numbers: ClosedRange<Int>) -> [LibraryComic] { numbers.map { LibrarySamples.comic($0) } }

    func testFactsAndRatings() {
        XCTAssertEqual(LibrarySamples.comic(1, pages: 15).facts, "15 pages · Rated PG")
        XCTAssertEqual(LibrarySamples.comic(1, pages: 1).facts, "1 page · Rated PG")
        XCTAssertEqual(LibrarySamples.comic(1, pages: nil).facts, "Rated PG")
        XCTAssertTrue(LibrarySamples.comic(1, rating: "G").isKidsFriendly)
        XCTAssertFalse(LibrarySamples.comic(1, rating: "PG-13").isKidsFriendly)
        XCTAssertFalse(LibrarySamples.comic(1, rating: "R").isListable)
        XCTAssertNil(DreamStreamHosts.publicComicLink("../../elsewhere"))
    }

    func testTheFirstLaunchShowsTheOriginalsThatAreOut() {
        let bundled = StudioOriginals.firstLaunch
        XCTAssertEqual(bundled.count, 9)
        XCTAssertTrue(bundled.allSatisfy { $0.isListable && $0.isOriginal && !$0.summary.isEmpty && $0.style != nil })
        XCTAssertTrue(StudioOriginals.held.isDisjoint(with: bundled.map(\.id)))
        XCTAssertEqual(StudioOriginals.edition("DSOriginalMarg001")?.readsRightToLeft, true)
    }

    func testTheCatalogGoesStaleAfterTenMinutes() {
        XCTAssertTrue(LibraryCatalog().isStale(now: now))
        let catalog = LibraryCatalog(refreshedAt: now)
        XCTAssertFalse(catalog.isStale(now: now.addingTimeInterval(599)))
        XCTAssertTrue(catalog.isStale(now: now.addingTimeInterval(600)))
        XCTAssertTrue(catalog.isStale(now: now.addingTimeInterval(-5)), "A clock set back never keeps a copy fresh.")
    }

    func testAFreshFirstPageKeepsTheLaterPagesItOverlaps() {
        var catalog = LibraryCatalog(members: comics(1...6), nextOffset: 6)
        catalog.replaceFirstPage([LibrarySamples.comic(0)] + comics(1...2), nextOffset: 3, keepingLaterPages: true)
        XCTAssertEqual(catalog.members.map(\.id), (0...6).map(LibrarySamples.slug))
        XCTAssertEqual(catalog.nextOffset, 7, "One comic was added in front, so the next page starts one later.")

        catalog.replaceFirstPage(comics(20...22), nextOffset: 3, keepingLaterPages: true)
        XCTAssertEqual(catalog.members.map(\.id), (20...22).map(LibrarySamples.slug), "No overlap: the page stands alone.")
        XCTAssertEqual(catalog.nextOffset, 3)
        catalog.appendPage(comics(22...24), nextOffset: nil)
        XCTAssertEqual(catalog.members.map(\.id), (20...24).map(LibrarySamples.slug))
        catalog.replaceFirstPage(comics(20...21), nextOffset: 2, keepingLaterPages: false)
        XCTAssertEqual(catalog.members.count, 2)
    }

    func testTheKeptCopyComesBackAndIsCheckedAgain() throws {
        XCTAssertNil(LibraryCatalog(refreshedAt: now).keptCopy(), "An empty catalog never replaces a kept copy.")
        let refused = LibrarySamples.comic(3, rating: "R")
        let series = LibrarySeries(id: LibrarySamples.slug(9), title: "Tides", isCollection: false,
                                   issues: [.init(comic: LibrarySamples.slug(1), number: 1)])
        let catalog = LibraryCatalog(originals: [LibrarySamples.comic(1, isOriginal: true)],
                                     members: [refused] + comics(4...80), series: [series], nextOffset: 96,
                                     refreshedAt: now)
        let kept = try XCTUnwrap(LibraryCatalog(kept: XCTUnwrap(catalog.keptCopy())))
        XCTAssertEqual(kept.originals, catalog.originals)
        XCTAssertEqual(kept.members, comics(4...50), "The first page, without the comic a public surface may not show.")
        XCTAssertEqual(kept.nextOffset, 48)
        XCTAssertEqual(kept.series, [series])
        XCTAssertEqual(kept.refreshedAt, now)
        XCTAssertNil(LibraryCatalog(kept: Data()))
        XCTAssertNil(LibraryCatalog(kept: Data(#"{"version":2,"catalog":{}}"#.utf8)))
    }
}
