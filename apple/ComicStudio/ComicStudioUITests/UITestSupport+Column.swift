import UIKit
import XCTest

/// Helpers for the tests of a vertical comic, whose pages are one column that scrolls.
extension XCTestCase {
    /// The parrots' page six times, as a vertical comic. Every page has a picture file of its own, whose name ends in the
    /// page's number.
    func verticalBook() throws -> String {
        let name = { (number: Int) in "pub/K1234567890abcdefghijk/page-00000000000\(number).webp" }
        let json = try parrotBook { document in
            var format = document["format"] as? [String: Any] ?? [:]
            format["kind"] = "webtoon"
            document["format"] = format
            guard let page = (document["pages"] as? [[String: Any]])?.first else { return }
            document["pages"] = (1...6).map { number in
                page.merging(["id": "page-\(number)", "n": number,
                              "render": ["asset": ["path": name(number)]]] as [String: Any]) { $1 }
            }
        }
        var book = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
        var urls = try XCTUnwrap(book["urls"] as? [String: String])
        for path in (1...6).map(name) {
            urls[path] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + path
        }
        book["urls"] = urls
        return String(decoding: try JSONSerialization.data(withJSONObject: book), as: UTF8.self)
    }

    /// Not so long that any comic's page of this shape would scroll, and long enough to be small on every iPad's height.
    func longPicture() -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 450, height: 1_000)).pngData { draw in
            UIColor.white.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 450, height: 1_000))
            UIColor.systemBlue.setFill()
            for row in 0..<4 { draw.fill(CGRect(x: 20, y: 20 + row * 245, width: 410, height: 225)) }
        }
    }

    /// The page's picture. It exists once it has come, also while it is still further down.
    @MainActor
    func columnPage(_ number: Int, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "Page \(number) artwork").first
    }

    /// The page lies across the upper part of the screen, where the reader takes it for the one being read.
    @MainActor
    func isBeingRead(_ number: Int, in app: XCUIApplication) -> Bool {
        let page = columnPage(number, in: app)
        guard page.exists else { return false }
        let place = page.frame, height = app.frame.height
        return place.minY < height * 0.25 && place.maxY > height * 0.36
    }

    /// The page begins at the top of the screen, just under the camera, as one does that was asked for.
    @MainActor
    func beginsAtTheTop(_ number: Int, in app: XCUIApplication) -> Bool {
        let page = columnPage(number, in: app)
        guard page.exists else { return false }
        return page.frame.minY > -2 && page.frame.minY < app.frame.height * 0.16
    }

    /// `verticalBook` with words of its own on every page, each with a recording: "Line 1 of page 2." and so on.
    func spokenVerticalBook() throws -> String {
        var book = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try verticalBook().utf8)) as? [String: Any])
        var document = try XCTUnwrap(book["doc"] as? [String: Any])
        var urls = try XCTUnwrap(book["urls"] as? [String: String])
        let recording = "pub/K1234567890abcdefghijk/audio-0123456789ab.wav"
        urls[recording] = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + recording
        var recorded: [String: Any] = [:]
        document["pages"] = try XCTUnwrap(document["pages"] as? [[String: Any]]).enumerated().map { index, page in
            let lines = (1...3).map { line -> [String: Any] in
                let id = "page-\(index + 1)-line-\(line)"
                recorded[id] = ["path": recording, "ms": 30_000] as [String: Any]
                return ["id": id, "kind": "caption", "text": "Line \(line) of page \(index + 1)."]
            }
            return page.merging(["panels": [["lines": lines]]]) { $1 }
        }
        document["castAudio"] = ["editions": ["en": recorded]]
        book["doc"] = document
        book["urls"] = urls
        return String(decoding: try JSONSerialization.data(withJSONObject: book), as: UTF8.self)
    }

    /// Pushes the column up, or down, by `share` of a screen at a time until `isThere`. The finger comes to rest before
    /// it is lifted, so nothing coasts on.
    @MainActor
    func push(_ app: XCUIApplication, down: Bool = false, by share: CGFloat = 0.5, atMost pushes: Int = 8,
              until isThere: () -> Bool) -> Bool {
        let low = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
        let high = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65 - share))
        for _ in 0..<pushes {
            if isThere() { return true }
            (down ? high : low).press(forDuration: 0.05, thenDragTo: down ? low : high, withVelocity: .slow,
                                      thenHoldForDuration: 0.2)
        }
        return comesTrue(within: 15, isThere)
    }
}
