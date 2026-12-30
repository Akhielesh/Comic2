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

    // MARK: A whole series

    private let friday = Date(timeIntervalSince1970: 1_800_000_000)

    private func issue(_ number: Int, rating: String? = "PG", arrives: Date? = nil) -> SetIssue {
        SetIssue(slug: "SeriesIssue00000\(number)", number: number, title: "Issue \(number)", rating: rating,
                 arrives: arrives)
    }

    private func several(_ issues: [SetIssue], isCollection: Bool = false, filter: LibraryFilter = .all,
                         _ states: [Int: OfflineState] = [:]) -> OfflineSeveral {
        OfflineSeveral(id: "SeriesPage0000001", isCollection: isCollection, issues: issues, filter: filter,
                       now: friday) { slug in
            states.first { issue($0.key).slug == slug }?.value ?? .notKept
        }
    }

    func testOnlyWhatIsOutAndMayBeShownIsCounted() {
        // The page leaves out hidden issues and a blocked creator's; the rest is this rule's.
        let issues = [issue(1), issue(2), issue(3, rating: "PG-13"), issue(4, rating: nil),
                      issue(5, arrives: friday.addingTimeInterval(60))]
        let all = several(issues, [1: .kept, 2: .unfinished])
        XCTAssertEqual(all.comics, [issue(2), issue(3), issue(4)].map(\.slug))
        XCTAssertEqual([all.kept, all.total], [1, 4])
        let kids = several(issues, filter: .kidsFriendly)
        XCTAssertEqual(kids.comics, [issue(1), issue(2)].map(\.slug))
        XCTAssertEqual([kids.kept, kids.total], [0, 2])
        // One that is on its way already is neither asked for nor here.
        let coming = several([issue(1), issue(2)], [1: .downloading(done: 1, of: 4, .allowed)])
        XCTAssertEqual(coming.comics, [issue(2).slug])
        XCTAssertEqual([coming.kept, coming.total], [0, 2])
        XCTAssertTrue(several([issue(1)], [1: .kept]).comics.isEmpty)
    }

    func testTheQuestionForASeriesNeverInventsASize() {
        func question(_ series: OfflineSeveral, _ bytes: [Int?], refused: Int = 0, letters: Bool = false) -> [String] {
            let answers = bytes.map { OfflineSeveral.Answer.ready(bytes: $0, lettersOnline: letters) }
                + Array(repeating: .refused, count: refused)
            let words = series.question(answers, device: "iPhone")
            return [words.title, words.detail]
        }
        let six = several((1...6).map { issue($0) }, [1: .kept, 2: .kept])
        XCTAssertEqual(question(six, [45_000_000, 45_000_000, 45_000_000, 45_000_000]),
                       ["Keep 4 issues offline?", "About 180 MB. 2 of 6 are already on this iPhone."])
        XCTAssertEqual(question(six, [60_000_000, nil, 60_000_000, 0]),
                       ["Keep 4 issues offline?",
                        "At least 120 MB. The size of 1 issue isn’t known. 2 of 6 are already on this iPhone."])
        let four = several((1...4).map { issue($0) })
        XCTAssertEqual(question(four, [nil, nil, nil, nil]),
                       ["Keep 4 issues offline?", "Their size isn’t known until they have downloaded."])
        XCTAssertEqual(question(four, [0, nil, nil, 0]), ["Keep 4 issues offline?", "The size of 2 issues isn’t known."])
        // One that may not be kept is left out, and that is said.
        XCTAssertEqual(question(four, [1_000_000, 1_000_000, 1_000_000], refused: 1),
                       ["Keep 3 issues offline?", "About 3 MB. 1 issue can’t be kept offline right now."])
        XCTAssertEqual(question(several([issue(1), issue(2)], [1: .kept]), [nil]),
                       ["Keep 1 issue offline?",
                        "Its size isn’t known until it has downloaded. 1 of 2 is already on this iPhone."])
        XCTAssertEqual(question(several([issue(1), issue(2)], isCollection: true), [5_000_000], refused: 1, letters: true),
                       ["Keep 1 story offline?",
                        "About 5 MB. 1 story can’t be kept offline right now. "
                            + "Some pages need a connection; their words are in the transcript."])
    }

    func testTheLastNoteSaysWhatIsHere() {
        func note(_ kept: Int, of total: Int, isCollection: Bool = false, isOutOfRoom: Bool = false) -> String {
            OfflineBatch.Result(isCollection: isCollection, kept: kept, total: total)
                .note(isOutOfRoom: isOutOfRoom, device: "iPhone")
        }
        XCTAssertEqual(note(4, of: 4), "4 issues kept offline")
        XCTAssertEqual(note(3, of: 4), "3 of 4 issues kept offline")
        XCTAssertEqual(note(0, of: 4), "None of the 4 issues could be kept offline")
        XCTAssertEqual(note(1, of: 1), "1 issue kept offline")
        XCTAssertEqual(note(0, of: 1), "The issue couldn’t be kept offline")
        XCTAssertEqual(note(2, of: 3, isCollection: true), "2 of 3 stories kept offline")
        XCTAssertEqual(note(1, of: 4, isOutOfRoom: true),
                       "1 of 4 issues kept offline. There isn’t enough room on this iPhone.")
    }

    func testARowSaysWhatItsMarkShows() {
        XCTAssertNil(OfflineWords.spokenMark(.notKept))
        XCTAssertNil(OfflineWords.spokenMark(.unfinished))
        XCTAssertEqual(OfflineWords.spokenMark(.kept), "kept offline")
        XCTAssertEqual(OfflineWords.spokenMark(.downloading(done: 2, of: 5, .allowed)), "downloading, 40 percent")
        XCTAssertEqual(OfflineWords.spokenMark(.downloading(done: 2, of: 5, .needsWiFi)), "waiting for Wi-Fi")
        XCTAssertEqual(OfflineWords.spokenMark(.downloading(done: 2, of: 5, .needsConnection)),
                       "waiting for a connection")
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
