import Foundation
import XCTest
@testable import ComicKit

/// The Library's measures in the windows it is used in: iPhone, a third of an iPad, an iPad each way up, and wider.
final class LibraryMetricsTests: XCTestCase {
    private let phones: [CGFloat] = [320, 375, 402, 440]
    private let windows: [CGFloat] = [320, 375, 402, 440, 507, 600, 639, 694, 744, 834, 1_024, 1_194, 1_376, 2_560]

    func testNoWindowIsTooNarrowOrTooWide() {
        for width in windows {
            for isUnderTitle in [false, true] {
                let metrics = LibraryMetrics(width: width, isUnderTitle: isUnderTitle)
                XCTAssertGreaterThanOrEqual(metrics.margin, 18, "\(width)")
                XCTAssertEqual(metrics.contentWidth + 2 * metrics.margin, width, accuracy: 0.001)
                let columns = CGFloat(metrics.gridColumns)
                let cover = (metrics.contentWidth - 16 * (columns - 1)) / columns
                XCTAssertTrue((130...275).contains(cover), "\(width): a grid's cover is \(cover) wide.")
                XCTAssertTrue(metrics.gridColumns.isMultiple(of: 2), "\(width)")
            }
        }
        XCTAssertEqual(LibraryMetrics(width: 0).contentWidth, 0)
        XCTAssertEqual([402, 744, 834, 1_194, 1_376].map { LibraryMetrics(width: $0).gridColumns }, [2, 4, 4, 6, 6])
    }

    func testTheLibraryIsCentredAndAPageUnderATitleIsNot() {
        XCTAssertEqual(LibraryMetrics(width: 1_376).contentWidth, 1_240)
        XCTAssertEqual(LibraryMetrics(width: 1_376, isUnderTitle: true).margin, 20)
        XCTAssertEqual(LibraryMetrics(width: 744, isUnderTitle: true).margin, 20)
        for width in phones {
            XCTAssertEqual(LibraryMetrics(width: width), LibraryMetrics(width: width, isUnderTitle: true))
        }
    }

    func testARowsCoverStaysSmallInAWideWindow() {
        for width in phones {
            let metrics = LibraryMetrics(width: width)
            XCTAssertEqual(metrics.rowCoverWidth, metrics.contentWidth / 3)
        }
        for width in windows where width >= 639 {
            XCTAssertEqual(LibraryMetrics(width: width).rowCoverWidth, 180, "\(width)")
        }
    }

    func testRowsGoSideBySideOnlyWhereBothFit() {
        XCTAssertEqual(LibraryMetrics(width: 1_024).rowColumns(isAccessibilitySize: false), 2)
        XCTAssertEqual(LibraryMetrics(width: 1_024).rowColumns(isAccessibilitySize: true), 1)
        XCTAssertEqual(LibraryMetrics(width: 402).rowColumns(isAccessibilitySize: false), 1)
    }

    func testAComicsPageShowsItsWholeCover() {
        let wide = LibraryMetrics(width: 1_194)
        XCTAssertEqual(wide.pageCoverWidth(isLandscape: false, height: 740), wide.contentWidth * 0.34)
        for height in stride(from: CGFloat(300), through: 1_000, by: 100) {
            for width in windows where width >= 694 {
                let metrics = LibraryMetrics(width: width)
                let portrait = metrics.pageCoverWidth(isLandscape: false, height: height)
                XCTAssertLessThanOrEqual(portrait * 1.5, height, "\(width) x \(height)")
                XCTAssertGreaterThanOrEqual(portrait, 133, "\(width) x \(height)")
                let landscape = metrics.pageCoverWidth(isLandscape: true, height: height)
                XCTAssertLessThanOrEqual(landscape * 2 / 3, height, "\(width) x \(height)")
                XCTAssertLessThanOrEqual(landscape, metrics.contentWidth / 2)
            }
        }
    }

    // MARK: The covers on the Library's front

    private func original(_ slug: String) throws -> LibraryComic {
        try XCTUnwrap(StudioOriginals.firstLaunch.first { $0.id == slug })
    }

    func testCoversOnAShelfAreOneHeightAndAsWideAsTheyAre() throws {
        let phone = LibraryMetrics(width: 420)
        func size(_ comic: LibraryComic) -> CGSize { phone.shelfCover(of: comic, textScale: 1) }
        XCTAssertEqual(size(try original("DSOriginalFox0001")).width, 163.2, accuracy: 0.01)
        XCTAssertEqual(size(try original("DSOriginalNine001")).width, 129.54, accuracy: 0.01)
        XCTAssertEqual(size(try original("DSOriginalNite001")).width, 306, accuracy: 0.01)
        XCTAssertEqual(size(LibrarySamples.comic(1, isLandscape: true)).width, 136, accuracy: 0.01,
                       "A member’s cover has the usual place until it has loaded.")
        for comic in StudioOriginals.firstLaunch { XCTAssertEqual(size(comic).height, 204, comic.title) }
        XCTAssertEqual(phone.shelfCover(of: LibrarySamples.comic(1), textScale: 3).height, 306, "It stops growing.")
    }

    func testTheShapesAreThoseOfTheCoversInTheApp() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ComicStudio/Assets.xcassets")
        for edition in StudioOriginals.editions {
            let file = app.appendingPathComponent("Cover-\(edition.slug).imageset/cover.jpg")
            let size = try XCTUnwrap(Self.pixels(ofJPEG: Data(contentsOf: file)), edition.slug)
            XCTAssertEqual(edition.coverShape, size.width / size.height, accuracy: 0.001, edition.slug)
            // The largest place the app draws it at on an iPhone at 3x: the hero, 404 points wide, or its stage.
            XCTAssertGreaterThanOrEqual(max(size.width, size.height), edition.isLandscape ? 1_212 : 780, edition.slug)
        }
    }

    /// The size in a JPEG's frame header.
    private static func pixels(ofJPEG data: Data) -> CGSize? {
        let bytes = [UInt8](data)
        var index = 2
        while index + 8 < bytes.count, bytes[index] == 0xFF {
            let marker = bytes[index + 1]
            if (0xC0...0xC3).contains(marker) {
                return CGSize(width: Int(bytes[index + 7]) << 8 | Int(bytes[index + 8]),
                              height: Int(bytes[index + 5]) << 8 | Int(bytes[index + 6]))
            }
            index += 2 + (Int(bytes[index + 2]) << 8 | Int(bytes[index + 3]))
        }
        return nil
    }

    func testTheLibraryOpensWithALargePicture() throws {
        let west = try original("DSOriginalWest001"), bird = try original("DSOriginalBird001")
        for width in phones {
            let metrics = LibraryMetrics(width: width)
            let landscape = metrics.hero(for: west, isShort: false, isAccessibilitySize: false)
            XCTAssertTrue(landscape.isStacked)
            XCTAssertNil(landscape.stageHeight)
            XCTAssertEqual(landscape.cover.width, metrics.contentWidth, accuracy: 0.01)
            for comic in StudioOriginals.firstLaunch where !comic.isLandscape {
                let portrait = metrics.hero(for: comic, isShort: false, isAccessibilitySize: false)
                XCTAssertEqual(portrait.stageHeight, 292)
                XCTAssertEqual(portrait.cover.height, 260, accuracy: 0.01)
                XCTAssertLessThan(portrait.cover.width, metrics.contentWidth - 32, "\(comic.title) at \(width)")
            }
        }
        let small = LibraryMetrics(width: 375).hero(for: bird, isShort: true, isAccessibilitySize: false)
        XCTAssertEqual(small.stageHeight, 240, "Read stays above the tab bar on an iPhone SE.")

        let largest = LibraryMetrics(width: 420).hero(for: bird, isShort: false, isAccessibilitySize: true)
        XCTAssertTrue(largest.isStacked)
        XCTAssertNil(largest.stageHeight, "The largest text needs the room.")
        XCTAssertEqual(largest.cover, CGSize(width: 220, height: 330))

        let iPad = LibraryMetrics(width: 1_024)
        for comic in [west, bird] {
            let hero = iPad.hero(for: comic, isShort: false, isAccessibilitySize: false)
            XCTAssertFalse(hero.isStacked)
            XCTAssertNil(hero.stageHeight)
            XCTAssertEqual(hero.cover.width / hero.cover.height, CGFloat(comic.coverShape), accuracy: 0.001)
        }
    }

    func testTheFirstPicturesHaveTheSizesTheViewsDraw() throws {
        let comics = StudioOriginals.firstLaunch
        let catalog = LibraryCatalog(originals: comics)
        let shelves = LibraryShelves.home(catalog, reading: ReadingLog(), featured: comics[0].id, filter: .all, now: Date())
        let metrics = LibraryMetrics(width: 420)
        func pictures(isAccessibilitySize: Bool) -> [LibraryFirstScreen.Picture] {
            LibraryFirstScreen(metrics: metrics, isShort: false, textScale: 1, isAccessibilitySize: isAccessibilitySize)
                .pictures(featured: comics[0], shelves: shelves)
        }
        let first = pictures(isAccessibilitySize: false)
        XCTAssertEqual(first.map(\.comic), Array(comics.prefix(4)), "The hero, then the first of its shelf.")
        XCTAssertEqual(first.map(\.longEdge), [384, 204, 204, 204])
        XCTAssertEqual(pictures(isAccessibilitySize: true).map(\.longEdge), [384, 192, 192, 192], "There a shelf is rows.")
        XCTAssertTrue(LibraryFirstScreen(metrics: metrics, isShort: false, textScale: 1, isAccessibilitySize: false)
            .pictures(featured: nil, shelves: []).isEmpty)
    }
}
