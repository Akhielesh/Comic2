import UIKit
import XCTest

/// A comic whose balloons lie over its art. The app letters it by itself on every iPhone lane: no way to a web page, the
/// words on every page, and the same after a turn. The art has no white in it, so the white on the screen is a balloon's.
final class ReaderLetteringSmokeTests: XCTestCase {
    private static let wait: TimeInterval = 30

    @MainActor
    func testBalloonsAreDrawnOverTheArtAndOnTheNextPage() throws {
        continueAfterFailure = false
        let app = launchReader(link: "https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=1&lang=en",
                               publication: try balloonFixture(), artwork: harbour())
        for page in 1...2 {
            let art = app.descendants(matching: .any).matching(identifier: "Page \(page) artwork").first
            XCTAssertTrue(art.waitToExist(timeout: Self.wait))
            XCTAssertFalse(app.buttons["Read original layout"].exists, "The app letters page \(page) itself.")
            XCTAssertTrue(comesTrue(within: Self.wait) { self.paper(on: art) > 0.004 }, "Page \(page) shows its balloons.")
            if page == 1 {
                attachDesignScreenshot(app, named: "lettered-page")
                app.buttons["reader.nextPage"].tap()
            }
        }
        attachDesignScreenshot(app, named: "lettered-next-page")
    }

    /// How much of the element is as white as a balloon's paper.
    @MainActor
    private func paper(on element: XCUIElement) -> Double {
        guard let picture = UIImage(data: element.screenshot().pngRepresentation) else { return 0 }
        let (width, height) = (200, 300)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { _ in
            picture.draw(in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        guard let image = small.cgImage,
              let context = CGContext(data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                      space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return 0 }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        let white = stride(from: 0, to: pixels.count, by: 4).filter { pixels[$0] > 235 && pixels[$0 + 1] > 235 && pixels[$0 + 2] > 235 }
        return Double(white.count) / Double(width * height)
    }

    /// The bilingual fixture with one more thing said on each page, all of it in balloons over the art.
    private func balloonFixture() throws -> String {
        let data = Data(try bilingualStoryFixture().utf8)
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var document = try XCTUnwrap(fixture["doc"] as? [String: Any])
        document["pageDesign"] = nil
        var pages = try XCTUnwrap(document["pages"] as? [[String: Any]])
        for index in pages.indices {
            var panels = try XCTUnwrap(pages[index]["panels"] as? [[String: Any]])
            var lines = panels[0]["lines"] as? [[String: Any]] ?? []
            lines.append(["id": "ln_said_\(index)", "kind": "speech", "speakerId": "c_1",
                          "text": "The harbour lamps are lit, and the paper boats come home."])
            panels[0]["lines"] = lines
            pages[index]["panels"] = panels
        }
        document["pages"] = pages
        fixture["doc"] = document
        return String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
    }

    /// Dusk over water: something to see through a balloon's edge, and nothing white.
    private func harbour() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 600)).pngData { draw in
            UIColor(red: 0.16, green: 0.27, blue: 0.33, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 400, height: 380))
            UIColor(red: 0.91, green: 0.6, blue: 0.32, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 300, width: 400, height: 80))
            UIColor(red: 0.1, green: 0.45, blue: 0.45, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 380, width: 400, height: 220))
        }
    }
}
