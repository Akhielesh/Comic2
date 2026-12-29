import Foundation
import XCTest
@testable import ComicKit

/// Which of a published cover's two files a place asks for.
final class CoverSizeTests: XCTestCase {
    private let folder = ComicCatalogAPI.origin.absoluteString
        + "/storage/v1/object/public/comic-assets/pub/K1234567890abcdefghijk/"

    private func cover(_ name: String) throws -> URL {
        try XCTUnwrap(URL(string: folder + name))
    }

    func testAShelfsCoverIsTheSmallFileAndALargeOneIsNot() throws {
        let large = try cover("cover-0123456789ab-w1080.webp")
        let small = try cover("cover-0123456789ab-w480.webp")
        for pixels in [1, 239, 480, 481, 720] {
            XCTAssertEqual(CoverSize.smallCopy(of: large, pixels: pixels, isLandscape: false), small, "\(pixels)")
        }
        XCTAssertNil(CoverSize.smallCopy(of: large, pixels: 721, isLandscape: false))
        // 480 pixels are the longer side of a landscape cover.
        for pixels in [239, 480] {
            XCTAssertEqual(CoverSize.smallCopy(of: large, pixels: pixels, isLandscape: true), small, "\(pixels)")
        }
        for pixels in [481, 720, 721] {
            XCTAssertNil(CoverSize.smallCopy(of: large, pixels: pixels, isLandscape: true), "\(pixels)")
        }
        XCTAssertEqual(CoverSize.smallCopy(of: large), small)
    }

    /// The sizes the Library draws its shelves at, on every iPhone and iPad, and the sizes a comic's page has.
    func testEveryShelfAsksForTheSmallFile() throws {
        let large = try cover("cover-0123456789ab-w1080.webp")
        for (points, scale) in [(204.0, 3.0), (204, 2), (252, 2), (240, 3)] {
            let pixels = CoverCacheLedger.pixels(for: points * scale)
            XCTAssertNotNil(CoverSize.smallCopy(of: large, pixels: pixels, isLandscape: false), "\(points) at \(scale)")
        }
        let page = CoverCacheLedger.pixels(for: 312 * 3)
        XCTAssertNil(CoverSize.smallCopy(of: large, pixels: page, isLandscape: false))
    }

    func testACoverWithoutCopiesHasOnlyItsOwnFile() throws {
        for name in ["cover-0123456789ab.webp", "glass-hills.webp", "cover-0123456789ab-w480.webp",
                     "cover-0123456789ab-w1080.png", "cover-w1080.webp.png"] {
            XCTAssertNil(CoverSize.smallCopy(of: try cover(name)), name)
            XCTAssertNil(CoverSize.smallCopy(of: try cover(name), pixels: 240, isLandscape: false), name)
        }
    }

    /// Both files are kept on the device under names of their own, and a comic kept offline answers for either.
    func testBothFilesHaveTheirPlaceOnTheDevice() throws {
        let large = try cover("cover-0123456789ab-w1080.webp")
        let small = try XCTUnwrap(CoverSize.smallCopy(of: large))
        XCTAssertEqual(CoverCacheLedger.fileName(for: small), "K1234567890abcdefghijk_cover-0123456789ab-w480.webp")
        XCTAssertNotEqual(CoverCacheLedger.fileName(for: small), CoverCacheLedger.fileName(for: large))
        XCTAssertEqual(OfflineFile.fullSize(of: small), OfflineFile.fullSize(of: large))
    }
}
