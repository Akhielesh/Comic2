import Foundation
import XCTest
@testable import ComicKit

final class AvatarCropTests: XCTestCase {
    func testThePictureIsDecodedLargeEnoughForItsSquare() {
        XCTAssertEqual(AvatarCrop.longEdge(width: 512, height: 512), 512)
        XCTAssertEqual(AvatarCrop.longEdge(width: 4_032, height: 3_024), 683)
        XCTAssertEqual(AvatarCrop.longEdge(width: 3_024, height: 4_032), 683, "whichever way it was held")
        XCTAssertEqual(AvatarCrop.longEdge(width: 100, height: 100), 512, "a small picture keeps its size as it is read")
        XCTAssertEqual(AvatarCrop.longEdge(width: 60_000, height: 40), AvatarCrop.longest)
        XCTAssertEqual(AvatarCrop.longEdge(width: 0, height: 0), 512)
    }

    func testTheMiddleFillsTheSquare() {
        XCTAssertEqual(AvatarCrop.frame(width: 1_024, height: 512), CGRect(x: -256, y: 0, width: 1_024, height: 512))
        XCTAssertEqual(AvatarCrop.frame(width: 512, height: 2_048), CGRect(x: 0, y: -768, width: 512, height: 2_048))
        XCTAssertEqual(AvatarCrop.frame(width: 128, height: 64), CGRect(x: -256, y: 0, width: 1_024, height: 512),
                       "a small picture is enlarged")
        for (width, height) in [(683.0, 512.0), (512, 683), (8_192, 3), (1, 1), (0, 0)] {
            let frame = AvatarCrop.frame(width: width, height: height)
            XCTAssertTrue(frame.insetBy(dx: -0.001, dy: -0.001).contains(CGRect(x: 0, y: 0, width: 512, height: 512)),
                          "\(width) x \(height) leaves no edge bare")
        }
    }
}
