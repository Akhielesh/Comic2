import UIKit
import XCTest

/// Whether a picture has come: covers and thumbnails say nothing of it to VoiceOver, so a test looks at the screen.
extension XCTestCase {
    /// How much of `element` has a colour that `isWanted` takes, by its red, green and blue. The element has to be on the
    /// screen.
    @MainActor
    func share(of element: XCUIElement, where isWanted: (UInt8, UInt8, UInt8) -> Bool) -> Double {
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
        let wanted = stride(from: 0, to: pixels.count, by: 4).filter { isWanted(pixels[$0], pixels[$0 + 1], pixels[$0 + 2]) }
        return Double(wanted.count) / Double(width * height)
    }

    /// A page or a cover in a colour that nothing the app draws has.
    func magentaPicture() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 240, height: 360)).pngData { draw in
            UIColor(red: 0.85, green: 0, blue: 0.75, alpha: 1).setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 240, height: 360))
        }
    }

    /// Whether most of `element` shows `magentaPicture` within `timeout` seconds.
    @MainActor
    func showsMagenta(_ element: XCUIElement, within timeout: TimeInterval = 30) -> Bool {
        comesTrue(within: timeout) {
            element.exists && self.share(of: element) { $0 > 150 && $1 < 90 && $2 > 130 } > 0.4
        }
    }
}
