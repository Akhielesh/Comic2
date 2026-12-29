import XCTest
@testable import ComicKit

/// Who may see which copies, when a copy goes, and what is kept as a file at all.
final class OfflineRulesTests: XCTestCase {
    private let person = "11111111-2222-4333-8444-555555555555"

    func testEveryOwnerHasItsOwnFolder() {
        XCTAssertEqual(OfflineOwner.reader.folder, "reader")
        XCTAssertEqual(OfflineOwner.account(person.uppercased()).folder, "account-" + person)
        for id in ["", "short", "../../outside", "a/b/c/d/e/f", String(repeating: "a", count: 65), "abcdefgh é"] {
            XCTAssertNil(OfflineOwner.account(id).folder, id)
        }
    }

    func testOtherAccountsGoAndTheSignedOutReadersStay() {
        let folders = ["reader", "account-" + person, "account-99999999-2222-4333-8444-555555555555", "arriving"]
        XCTAssertEqual(OfflineOwner.account(person).strangers(among: folders), Array(folders[2...]))
        XCTAssertEqual(OfflineOwner.reader.strangers(among: folders), Array(folders[1...]))
        // An account whose id cannot name a folder still never leaves another's behind.
        XCTAssertEqual(OfflineOwner.account("").strangers(among: folders), Array(folders[1...]))
    }

    func testDownloadsRespectWiFiOnly() {
        XCTAssertEqual(OfflinePermission(connection: .none, wifiOnly: false), .needsConnection)
        XCTAssertEqual(OfflinePermission(connection: .none, wifiOnly: true), .needsConnection)
        XCTAssertEqual(OfflinePermission(connection: .metered, wifiOnly: true), .needsWiFi)
        XCTAssertEqual(OfflinePermission(connection: .metered, wifiOnly: false), .allowed)
        XCTAssertEqual(OfflinePermission(connection: .free, wifiOnly: true), .allowed)
    }

    func testLimits() {
        XCTAssertEqual(OfflineLimit.allCases.map(\.title), ["250 MB", "500 MB", "1 GB", "2 GB"])
        XCTAssertEqual(OfflineLimit(stored: 0), .large)
        XCTAssertEqual(OfflineLimit(stored: 250), .small)
    }

    private func verdict(_ status: Int, _ body: String, isJSON: Bool = true, sameAddress: Bool = true) -> OfflineVerdict {
        OfflineVerdict(status: status, isJSON: isJSON, isSameAddress: sameAddress, body: Data(body.utf8))
    }

    func testOnlyAClearAnswerRemovesACopy() {
        let refusal = #"{"error":{"message":"Not found","code":"NOT_FOUND"}}"#
        XCTAssertEqual(verdict(404, refusal), .gone)
        XCTAssertEqual(verdict(410, refusal), .gone)
        // The same status from something else on the way says nothing about the comic.
        XCTAssertEqual(verdict(404, "<html>Not found</html>", isJSON: false), .unknown)
        XCTAssertEqual(verdict(404, refusal, sameAddress: false), .unknown)
        XCTAssertEqual(verdict(404, "{}"), .unknown)
        for status in [0, 204, 301, 302, 400, 401, 403, 408, 429, 500, 502, 503, 504] {
            XCTAssertEqual(verdict(status, refusal), .unknown, "\(status)")
            XCTAssertTrue(verdict(status, refusal).keepsCopy)
        }
        XCTAssertFalse(OfflineVerdict.gone.keepsCopy)
        XCTAssertFalse(OfflineVerdict.unlisted.keepsCopy)
    }

    func testAPublishedAnswerIsReadForWhatTheLibraryMayShow() {
        func publication(_ fields: String, rest: String = "") -> String { #"{"publication":{\#(fields)}\#(rest)}"# }
        for rating in ["G", "PG", "PG-13"] {
            XCTAssertEqual(verdict(200, publication(#""visibility":"public","rating":"\#(rating)""#)), .listed)
        }
        XCTAssertEqual(verdict(200, publication(#""visibility":"public","rating":"R""#)), .gone)
        XCTAssertEqual(verdict(200, publication(#""visibility":"unlisted","rating":"PG""#)), .unlisted)
        XCTAssertEqual(verdict(200, publication(#""visibility":"public""#)), .unlisted)
        XCTAssertEqual(verdict(200, publication(#""visibility":"public","rating":"PG""#, rest: #","teaser":true"#)), .gone)
        XCTAssertEqual(verdict(200, "not json"), .unknown)
        XCTAssertEqual(verdict(200, "{}"), .unknown)
    }

    func testAFileNameLeadsBackToItsAddress() throws {
        let page = OfflineFixture.url("page-1.webp")
        let name = try XCTUnwrap(OfflineFile.name(of: page))
        XCTAssertEqual(name, "K1234567890abcdefghijk_page-1.webp")
        XCTAssertEqual(OfflineFile.url(of: name), page)
        let underscored = OfflineFixture.url("a_b_c.png")
        XCTAssertEqual(OfflineFile.name(of: underscored).flatMap(OfflineFile.url(of:)), underscored)
        XCTAssertEqual(CoverCacheLedger.fileName(for: page), name)

        let storage = page.deletingLastPathComponent().absoluteString
        for address in ["https://example.com/pub/K1234567890abcdefghijk/page-1.webp", storage + "a/page.webp",
                        storage + "page.svg", storage + "..", storage + "page.webp?x=1", storage + "page.webp%0A",
                        storage] {
            XCTAssertNil(URL(string: address).flatMap(OfflineFile.name(of:)), address)
        }
        for name in ["", "index.json", "../K1234567890abcdefghijk_page.webp", "K1234567890abcdefghijk_page.webp\n"] {
            XCTAssertNil(OfflineFile.url(of: name), name)
        }
    }

    func testASmallerCopyLeadsToThePictureThatIsKept() throws {
        let cover = OfflineFixture.url("cover-0123456789ab.webp")
        for name in ["cover-0123456789ab-w480.webp", "cover-0123456789ab-w1080.webp", "cover-0123456789ab.webp"] {
            XCTAssertEqual(OfflineFile.fullSize(of: OfflineFixture.url(name)), cover, name)
        }
        // A page's small copy, which the reader asks for, is answered with the page that is kept.
        let page = OfflineFile.fullSize(of: OfflineFixture.url("page-0123456789ab-w480.webp"))
        XCTAssertEqual(OfflineFile.name(of: page), OfflineFile.name(of: OfflineFixture.url("page-0123456789ab.webp")))
        for name in ["cover-w1080-0123456789ab.webp", "cover-0123456789ab-w720.webp", "audio-0123456789ab.wav"] {
            XCTAssertEqual(OfflineFile.fullSize(of: OfflineFixture.url(name)), OfflineFixture.url(name))
        }
    }

    func testAnErrorPageIsNeverAPage() {
        let page = "K1234567890abcdefghijk_page-1.webp"
        let line = "K1234567890abcdefghijk_audio-1.wav"
        XCTAssertTrue(OfflineFile.matches(page, head: OfflineFixture.picture(100).prefix(12), bytes: 100))
        XCTAssertTrue(OfflineFile.matches(page, head: Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A]), bytes: 100))
        XCTAssertTrue(OfflineFile.matches(page, head: Data([0xFF, 0xD8, 0xFF, 0xE0]), bytes: 100))
        XCTAssertTrue(OfflineFile.matches(line, head: OfflineFixture.recording(100).prefix(12), bytes: 100))
        XCTAssertFalse(OfflineFile.matches(page, head: OfflineFixture.recording(100).prefix(12), bytes: 100))
        XCTAssertFalse(OfflineFile.matches(line, head: OfflineFixture.picture(100).prefix(12), bytes: 100))
        XCTAssertFalse(OfflineFile.matches(page, head: Data("<!DOCTYPE ht".utf8), bytes: 100))
        XCTAssertFalse(OfflineFile.matches(page, head: Data(), bytes: 0))
        XCTAssertFalse(OfflineFile.matches(page, head: OfflineFixture.picture(100).prefix(12),
                                           bytes: OfflineFile.largestPicture + 1))
    }

    func testSizesInWords() {
        let sizes = [(0, "0 KB"), (1, "1 KB"), (999, "1 KB"), (849_600, "850 KB"), (999_499, "999 KB"),
                     (999_500, "1 MB"), (42_300_000, "42 MB"), (999_499_999, "999 MB"), (999_500_000, "1 GB"),
                     (1_240_000_000, "1.2 GB"), (12_000_000_000, "12 GB"), (-5, "0 KB")]
        for (bytes, words) in sizes { XCTAssertEqual(OfflineWords.size(bytes), words, "\(bytes)") }
    }

    func testTheQuestionNeverInventsASize() {
        XCTAssertEqual(OfflineWords.question("Paper Moon"), "Keep “Paper Moon” offline?")
        XCTAssertEqual(OfflineWords.questionDetail(bytes: 42_000_000, isAccount: false, lettersOnline: false, device: "iPad"),
                       "42 MB to download. It stays on this iPad until you remove it.")
        let unknown = OfflineWords.questionDetail(bytes: nil, isAccount: false, lettersOnline: false, device: "iPhone")
        XCTAssertEqual(unknown, "Its size isn’t known until it has downloaded. "
                       + "It stays on this iPhone until you remove it.")
        XCTAssertNil(unknown.rangeOfCharacter(from: .decimalDigits))
    }

    func testAnAccountIsToldThatSigningOutRemovesItsComics() {
        XCTAssertEqual(OfflineWords.questionDetail(bytes: 42_000_000, isAccount: true, lettersOnline: false, device: "iPhone"),
                       "42 MB to download. It stays on this iPhone until you remove it or sign out.")
        XCTAssertTrue(OfflineWords.limitNote(isAccount: true, device: "iPhone").hasSuffix("remove them or sign out."))
        XCTAssertTrue(OfflineWords.limitNote(isAccount: false, device: "iPhone").hasSuffix("until you remove them."))
    }

    func testStatesInWords() {
        XCTAssertNil(OfflineWords.state(.notKept, bytes: 5))
        XCTAssertEqual(OfflineWords.state(.downloading(done: 5, of: 20, .allowed), bytes: 0), "Downloading, 25%")
        XCTAssertEqual(OfflineWords.state(.downloading(done: 5, of: 20, .needsWiFi), bytes: 0), "Waiting for Wi-Fi")
        XCTAssertEqual(OfflineWords.state(.downloading(done: 5, of: 20, .needsConnection), bytes: 0),
                       "Waiting for a connection")
        XCTAssertEqual(OfflineWords.state(.kept, bytes: 42_000_000), "Kept offline, 42 MB")
        XCTAssertEqual(OfflineWords.percent(1, of: 0), 0)
        XCTAssertEqual(OfflineWords.percent(199, of: 200), 99)
        // No line shouts, and none shows a number the person cannot use.
        let notices: [OfflineWords.Notice] = [.needsConnection, .needsWiFi, .gone, .notInLibrary, .noAnswer, .noRoom]
        for notice in notices {
            let text = notice.title + notice.message(device: "iPhone")
            XCTAssertFalse(text.contains("!"))
            XCTAssertNil(text.rangeOfCharacter(from: .decimalDigits))
        }
        XCTAssertEqual(OfflineWords.Notice.gone.title, "This comic isn’t available any more.")
    }
}

/// Invented comics for the offline tests.
enum OfflineFixture {
    static let slugs = ["AAAAAAAAAAAAAAAA1", "BBBBBBBBBBBBBBBB2", "CCCCCCCCCCCCCCCC3", "DDDDDDDDDDDDDDDD4"]
    private static let keys = ["K1234567890abcdefghijk", "L1234567890abcdefghijk", "M1234567890abcdefghijk",
                               "N1234567890abcdefghijk"]

    static func url(_ name: String, comic: Int = 0) -> URL {
        URL(string: ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/pub/"
            + keys[comic] + "/" + name)!
    }

    static func snapshot(_ comic: Int = 0, pages: Int = 3, recordings: Int = 0, bytes: Int = 100,
                         hasCover: Bool = false, lettersOnline: Bool = false) -> OfflineSnapshot {
        OfflineSnapshot(slug: slugs[comic], title: "Paper Moon \(comic)", rating: "PG",
                        data: Data(repeating: 0x20, count: bytes),
                        pictures: (hasCover ? [url("cover-0.webp", comic: comic)] : [])
                            + (0..<pages).map { url("page-\($0).webp", comic: comic) },
                        recordings: (0..<recordings).map { url("audio-\($0).wav", comic: comic) },
                        lettersOnline: lettersOnline)!
    }

    static func picture(_ bytes: Int) -> Data { file("WEBP", bytes) }
    static func recording(_ bytes: Int) -> Data { file("WAVE", bytes) }

    private static func file(_ kind: String, _ bytes: Int) -> Data {
        let head = Data("RIFF".utf8) + Data([1, 2, 3, 4]) + Data(kind.utf8)
        return head + Data(repeating: 7, count: max(0, bytes - head.count))
    }
}
