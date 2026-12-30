import UIKit
import XCTest

/// Whether a picture has come: covers and thumbnails say nothing of it to VoiceOver, so a test looks at the screen.
extension XCTestCase {
    /// How much of `element` has a colour that `isWanted` takes, by its red, green and blue. The element has to be on the
    /// screen.
    @MainActor
    func share(of element: XCUIElement, where isWanted: (UInt8, UInt8, UInt8) -> Bool) -> Double {
        let (width, height) = (200, 300)
        guard let pixels = pixels(of: element.screenshot(), width: width, height: height) else { return 0 }
        let wanted = stride(from: 0, to: pixels.count, by: 4).filter { isWanted(pixels[$0], pixels[$0 + 1], pixels[$0 + 2]) }
        return Double(wanted.count) / Double(width * height)
    }

    /// From where to where colours that `isWanted` takes lie across the middle of `app`, which fills the screen, in points.
    /// The frame of a page that stands alone is all the room it has, so a test that asks how wide its picture is measures
    /// it here. The picture of a screen on its side may lie on its side too, so it is read the way it lies.
    @MainActor
    func reach(acrossTheMiddleOf app: XCUIApplication,
               where isWanted: (UInt8, UInt8, UInt8) -> Bool) -> ClosedRange<CGFloat>? {
        let screen = XCUIScreen.main.screenshot(), size = app.frame.size
        guard let picture = UIImage(data: screen.pngRepresentation)?.size, size.width >= 1, size.height >= 1 else { return nil }
        let (across, down) = (Int(size.width), Int(size.height))
        let isUpright = (picture.width > picture.height) == (across > down)
        let width = isUpright ? across : down
        guard let pixels = pixels(of: screen, width: width, height: isUpright ? down : across) else { return nil }
        let wanted = (0..<across).filter { place in
            let pixel = (isUpright ? down / 2 * width + place : place * width + width / 2) * 4
            return isWanted(pixels[pixel], pixels[pixel + 1], pixels[pixel + 2])
        }
        guard let first = wanted.first, let last = wanted.last else { return nil }
        return CGFloat(first)...CGFloat(last + 1)
    }

    /// The red, green, blue and alpha of every pixel of `screenshot`, drawn `width` by `height` pixels large, row by row.
    @MainActor
    private func pixels(of screenshot: XCUIScreenshot, width: Int, height: Int) -> [UInt8]? {
        guard let picture = UIImage(data: screenshot.pngRepresentation) else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { _ in
            picture.draw(in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        guard let image = small.cgImage,
              let context = CGContext(data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                      space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return pixels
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
