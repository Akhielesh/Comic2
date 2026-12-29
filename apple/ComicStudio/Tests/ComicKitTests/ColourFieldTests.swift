import ComicKit
import XCTest

final class ColourFieldTests: XCTestCase {
    private let side = ColourField.sampleSide

    /// A picture whose pixel at (column, row) has the colour `paint` gives.
    private func field(_ paint: (Int, Int) -> [UInt8]) throws -> ColourField {
        var rgba: [UInt8] = []
        for row in 0..<side { for column in 0..<side { rgba += paint(column, row) + [255] } }
        return try XCTUnwrap(ColourField(rgba: rgba))
    }

    func testAPlainPictureGivesItsOwnColour() throws {
        let pixels = try field { _, _ in [200, 60, 20] }.pixels(side: 32)
        XCTAssertEqual(pixels.count, 32 * 32 * 4)
        for index in stride(from: 0, to: pixels.count, by: 4) {
            XCTAssertEqual(Array(pixels[index..<index + 4]), [200, 60, 20, 255])
        }
    }

    func testTheColoursStayWhereTheyAreAndFlowIntoEachOther() throws {
        // Blue above, red below.
        let pixels = try field { _, row in row < side / 2 ? [0, 0, 240] : [240, 0, 0] }.pixels(side: 32)
        func pixel(_ column: Int, _ row: Int) -> [UInt8] { Array(pixels[(row * 32 + column) * 4..<(row * 32 + column) * 4 + 3]) }
        XCTAssertEqual(pixel(0, 0), [0, 0, 240])
        XCTAssertEqual(pixel(31, 31), [240, 0, 0])
        let reds = (0..<32).map { pixel(16, $0)[0] }
        XCTAssertEqual(reds, reds.sorted(), "It changes one way, with no bands.")
        XCTAssertLessThan(zip(reds, reds.dropFirst()).map { Int($1) - Int($0) }.max() ?? 0, 60, "And without a step.")
    }

    func testAPictureOfAnotherSizeIsRefused() {
        XCTAssertNil(ColourField(rgba: []))
        XCTAssertNil(ColourField(rgba: [UInt8](repeating: 0, count: side * side * 3)))
    }
}
