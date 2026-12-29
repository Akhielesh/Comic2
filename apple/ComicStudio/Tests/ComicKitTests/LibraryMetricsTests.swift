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
}
