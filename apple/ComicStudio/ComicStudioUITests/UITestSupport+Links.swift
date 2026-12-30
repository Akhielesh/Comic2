import UIKit
import XCTest

/// An invented series of three issues, two of them out, as the web's server answers for its links
/// (COMIC_UI_TEST_PUBLICATIONS). The covers are scripted as missing, so each is drawn from its title.
enum SeriesScript {
    static let series = "Mp4SeriesPage0001"
    static let first = "Mp4Issue000000001"
    static let second = "Mp4Issue000000002"
    static let third = "Mp4Issue000000003"
    static let titles = [first: "The Lantern Tide", second: "Salt and Stars", third: "The Quiet Fleet"]

    private static let key = "S1234567890abcdefghijk"
    private static let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
    /// The third issue comes out in three days.
    static let release = Date(timeIntervalSinceNow: 3 * 86_400)

    static func link(_ slug: String) -> String { "https://comics.dreamstreamstudio.ai/c/" + slug }

    /// `answers` by slug, one request after another, for a launch that opens `slug`.
    static func environment(opening slug: String, answers: [String: [Any]], day: Int = 0) throws -> [String: String] {
        let json = try JSONSerialization.data(withJSONObject: answers)
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 200, height: 300)).pngData { draw in
            UIColor.systemBlue.setFill()
            draw.fill(CGRect(x: 0, y: 0, width: 200, height: 300))
        }
        return [
            UITestLaunch.openURLKey: link(slug), UITestLaunch.dayKey: String(day),
            "COMIC_UI_TEST_PUBLICATIONS": String(decoding: json, as: UTF8.self),
            "COMIC_UI_TEST_ARTWORK": picture.base64EncodedString(),
            // Nothing an earlier run read of them is left.
            "COMIC_UI_TEST_READS": [first, second, third].joined(separator: ",")
        ]
    }

    static func seriesPage() -> [String: Any] {
        let issues = [first, second, third].enumerated().map { index, slug -> [String: Any] in
            var issue: [String: Any] = ["slug": slug, "n": index + 1, "title": titles[slug] ?? "", "pageCount": 3,
                                        "aspect": "2:3", "rating": "PG"]
            if slug == third { issue["releaseAt"] = milliseconds(release) }
            return issue
        }
        return answer(series, title: "Moon Pirates", about: "A crew of three sails the night sky.",
                      doc: ["brief": ["title": "Moon Pirates", "logline": "A crew of three sails the night sky."],
                            "series": ["kind": "series", "count": 2, "members": issues] as [String: Any],
                            "pages": [Any]()])
    }

    /// An issue of three pages that names its series.
    static func issue(_ slug: String) -> [String: Any] {
        let title = titles[slug] ?? ""
        let number = slug == first ? 1 : slug == second ? 2 : 3
        let pages = (1...3).map { page -> [String: Any] in
            ["id": "page-\(page)", "n": page, "readerAlt": "The harbour on page \(page).",
             "render": ["asset": ["path": picture(page)]], "panels": [Any]()]
        }
        var issue = answer(slug, title: title, about: "",
                           doc: ["brief": ["title": title], "pages": pages, "issueOf": pointer(number),
                                 "format": ["language": "en", "readingDirection": "ltr", "lettering": "in_art",
                                            "kind": "comic"]])
        issue["urls"] = Dictionary(uniqueKeysWithValues: (1...3).map { (picture($0), storage + picture($0)) })
        return issue
    }

    /// The third issue before its time.
    static func teaser() -> [String: Any] {
        var teaser = answer(third, title: titles[third] ?? "", about: "A fleet without a light.", doc: nil)
        var publication = teaser["publication"] as? [String: Any] ?? [:]
        publication["releaseAt"] = milliseconds(release)
        teaser["publication"] = publication
        teaser["teaser"] = true
        teaser["issueOf"] = pointer(3)
        return teaser
    }

    private static func picture(_ page: Int) -> String { "pub/\(key)/page-00000000000\(page).webp" }

    private static func milliseconds(_ date: Date) -> Int { Int(date.timeIntervalSince1970) * 1_000 }

    private static func pointer(_ number: Int) -> [String: Any] {
        ["slug": series, "title": "Moon Pirates", "n": number, "count": max(2, number)]
    }

    private static func answer(_ slug: String, title: String, about: String, doc: [String: Any]?) -> [String: Any] {
        var answer: [String: Any] = [
            "publication": ["slug": slug, "visibility": "public", "languages": ["en"], "defaultLang": "en", "rating": "PG",
                            "card": ["v": 1, "title": title, "description": about, "pageCount": 3, "aspect": "2:3"]
                                as [String: Any]] as [String: Any]
        ]
        if let doc { answer["doc"] = doc }
        return answer
    }
}

extension XCTestCase {
    /// Scrolls the page until `element` can be tapped. A list draws only what is near the screen.
    @MainActor
    func scroll(_ app: XCUIApplication, to element: XCUIElement, isAbove: Bool = false,
                file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<8 {
            if waitUntil(element, isHittable: true, timeout: 2) { return }
            if isAbove { app.swipeDown() } else { app.swipeUp() }
        }
        XCTAssertTrue(waitUntil(element, isHittable: true), "\(element) should come onto the screen.", file: file, line: line)
    }
}
