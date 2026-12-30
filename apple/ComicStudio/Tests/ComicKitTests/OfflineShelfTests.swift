import XCTest
@testable import ComicKit

/// What is written down of each comic, what makes room, and what stays.
final class OfflineShelfTests: XCTestCase {
    private let start = Date(timeIntervalSince1970: 1_000)
    private func at(_ seconds: TimeInterval) -> Date { start.addingTimeInterval(seconds) }
    private func name(_ page: Int, comic: Int = 0) -> String {
        OfflineFile.name(of: OfflineFixture.url("page-\(page).webp", comic: comic))!
    }

    /// Comics of `sizes` bytes each that were read one after the other, the first one longest ago.
    private func shelf(sizes: [Int], asked: Set<Int> = []) -> OfflineShelf {
        var shelf = OfflineShelf()
        for (comic, size) in sizes.enumerated() {
            _ = shelf.take(OfflineFixture.snapshot(comic, bytes: 10), now: at(Double(comic)))
            shelf.stored(name(0, comic: comic), bytes: size - 10, of: OfflineFixture.slugs[comic])
            shelf.read(OfflineFixture.slugs[comic], now: at(Double(comic)))
            if asked.contains(comic) { shelf.ask(OfflineFixture.slugs[comic], now: at(Double(comic))) }
        }
        return shelf
    }

    func testOnlyAComicTheLibraryCouldShowIsKept() {
        func snapshot(slug: String = OfflineFixture.slugs[0], rating: String? = "PG", data: Data = Data([1]),
                      pictures: [URL] = [OfflineFixture.url("page-0.webp")]) -> OfflineSnapshot? {
            OfflineSnapshot(slug: slug, title: "Paper Moon", rating: rating, data: data, pictures: pictures,
                            recordings: [])
        }
        XCTAssertNotNil(snapshot())
        XCTAssertNil(snapshot(slug: "../outside"))
        XCTAssertNil(snapshot(rating: nil))
        XCTAssertNil(snapshot(rating: "R"))
        XCTAssertNil(snapshot(data: Data()))
        XCTAssertNil(snapshot(pictures: [URL(string: "https://example.com/page.webp")!]))
        XCTAssertEqual(snapshot(pictures: [OfflineFixture.url("a.webp"), OfflineFixture.url("a.webp")])?.files.count, 1)
    }

    func testACopyCountsWhatIsHere() throws {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        XCTAssertEqual(shelf.take(OfflineFixture.snapshot(pages: 2, recordings: 1), now: start), [])
        XCTAssertEqual(shelf[slug]?.missing.count, 3)
        shelf.stored(name(0), bytes: 400, of: slug)
        shelf.stored("K1234567890abcdefghijk_other.webp", bytes: 400, of: slug)
        let copy = try XCTUnwrap(shelf[slug])
        XCTAssertEqual(copy.bytes, 500)
        XCTAssertEqual([copy.fileCount, copy.keptFileCount, copy.pageCount, copy.keptPageCount], [3, 1, 2, 1])
        XCTAssertFalse(copy.isWhole)
        XCTAssertEqual(shelf.slug(ofFile: name(1)), slug)
        XCTAssertNil(shelf.slug(ofFile: name(1, comic: 1)))
        shelf.lost(name(0), of: slug)
        XCTAssertEqual(shelf[slug]?.bytes, 100)
    }

    func testACopyWithoutACatalogCardStillHasOne() throws {
        var shelf = OfflineShelf()
        _ = shelf.take(OfflineFixture.snapshot(pages: 12, recordings: 1, hasCover: true), now: start)
        let card = try XCTUnwrap(shelf[OfflineFixture.slugs[0]]?.card)
        XCTAssertEqual(card, LibraryComic(id: OfflineFixture.slugs[0],
                                          link: URL(string: "https://comics.dreamstreamstudio.ai/c/AAAAAAAAAAAAAAAA1")!,
                                          title: "Paper Moon 0", rating: "PG", pages: 12,
                                          cover: OfflineFixture.url("cover-0.webp")))
        XCTAssertTrue(card.isListable)
        XCTAssertNotNil(card.cover.flatMap(CoverCacheLedger.fileName), "It is a cover the Library can draw.")

        _ = shelf.take(OfflineFixture.snapshot(1, pages: 2), now: start)
        XCTAssertEqual(shelf[OfflineFixture.slugs[1]]?.card?.facts, "2 pages · Rated PG")
        XCTAssertNil(shelf[OfflineFixture.slugs[1]]?.card?.cover, "Without a cover the title stands in its place.")
    }

    /// A Studio Original's cover is in the app, and wide where the comic is.
    func testAKeptOriginalIsStillOne() throws {
        let wide = try XCTUnwrap(StudioOriginals.editions.first { $0.isLandscape })
        var shelf = OfflineShelf()
        _ = shelf.take(try XCTUnwrap(OfflineSnapshot(slug: wide.slug, title: wide.title, rating: "PG", data: Data([1]),
                                                     pictures: [OfflineFixture.url("page-0.webp")], recordings: [])),
                       now: start)
        let card = try XCTUnwrap(shelf[wide.slug]?.card)
        XCTAssertTrue(card.isOriginal && card.isLandscape)
        XCTAssertEqual(card.coverShape, wide.coverShape)
    }

    func testARenewedComicLosesThePagesItNoLongerShows() {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        _ = shelf.take(OfflineFixture.snapshot(pages: 3), now: start)
        for page in 0..<3 { shelf.stored(name(page), bytes: 10, of: slug) }
        shelf.ask(slug, now: start)
        // Page 2 has been withheld since: it is not among the files any more.
        XCTAssertEqual(shelf.take(OfflineFixture.snapshot(pages: 2), now: at(9)), [name(2)])
        XCTAssertEqual(shelf[slug]?.isWhole, true)
        XCTAssertEqual(shelf[slug]?.isAsked, true)
        XCTAssertEqual(shelf[slug]?.openedAt, start)
        // A new page has to be downloaded, and only the person starts that.
        XCTAssertEqual(shelf.take(OfflineFixture.snapshot(pages: 4), now: at(9)), [])
        XCTAssertEqual(shelf.state(of: slug, download: nil), .unfinished)
    }

    func testStates() {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        XCTAssertEqual(shelf.state(of: slug, download: .allowed), .notKept)
        _ = shelf.take(OfflineFixture.snapshot(pages: 2), now: start)
        shelf.stored(name(0), bytes: 10, of: slug)
        XCTAssertEqual(shelf.state(of: slug, download: nil), .notKept)
        shelf.ask(slug, now: start)
        XCTAssertEqual(shelf.state(of: slug, download: nil), .unfinished)
        XCTAssertEqual(shelf.state(of: slug, download: .needsWiFi), .downloading(done: 1, of: 2, .needsWiFi))
        shelf.stored(name(1), bytes: 10, of: slug)
        XCTAssertEqual(shelf.state(of: slug, download: .allowed), .kept)
    }

    func testStoppingLeavesOnlyWhatWasRead() {
        var shelf = OfflineShelf()
        let (unread, read) = (OfflineFixture.slugs[0], OfflineFixture.slugs[1])
        _ = shelf.take(OfflineFixture.snapshot(0), now: start)
        _ = shelf.take(OfflineFixture.snapshot(1), now: start)
        shelf.read(read, now: start)
        shelf.ask(unread, now: start)
        shelf.ask(read, now: start)
        XCTAssertTrue(shelf.stopAsking(unread))
        XCTAssertFalse(shelf.stopAsking(read))
        XCTAssertNil(shelf[unread])
        XCTAssertEqual(shelf[read]?.isAsked, false)
        XCTAssertFalse(shelf.stopAsking(unread))
    }

    func testTheOldestReadMakesRoomFirst() {
        let shelf = shelf(sizes: [100, 100, 100])
        let slugs = OfflineFixture.slugs
        XCTAssertEqual(shelf.room(for: 50, of: slugs[3], limit: 350), .fits(removing: []))
        XCTAssertEqual(shelf.room(for: 60, of: slugs[3], limit: 350), .fits(removing: [slugs[0]]))
        XCTAssertEqual(shelf.room(for: 200, of: slugs[3], limit: 350), .fits(removing: [slugs[0], slugs[1]]))
        // Reading one again makes it the youngest.
        var again = shelf
        again.read(slugs[0], now: at(100))
        XCTAssertEqual(again.room(for: 60, of: slugs[3], limit: 350), .fits(removing: [slugs[1]]))
    }

    func testTheComicBeingReadNeverMakesRoomForItself() {
        let shelf = shelf(sizes: [100, 100])
        let slugs = OfflineFixture.slugs
        XCTAssertEqual(shelf.room(for: 50, of: slugs[0], limit: 200), .fits(removing: [slugs[1]]))
        // Alone it would be over: it stays as far as it got, and nothing is removed for nothing.
        XCTAssertEqual(shelf.room(for: 101, of: slugs[0], limit: 200), .full)
        XCTAssertEqual(shelf.room(for: 201, of: slugs[3], limit: 200), .full)
    }

    func testComicsTheyAskedForNeitherCountNorGo() {
        let shelf = shelf(sizes: [1_000, 100, 100], asked: [0])
        let slugs = OfflineFixture.slugs
        XCTAssertEqual(shelf.automaticBytes, 200)
        XCTAssertEqual(shelf.bytes, 1_200)
        XCTAssertEqual(shelf.room(for: 50, of: slugs[3], limit: 200), .fits(removing: [slugs[1]]))
        XCTAssertEqual(shelf.room(for: 5_000, of: slugs[0], limit: 200), .fits(removing: []))
        XCTAssertEqual(shelf.excess(over: 0), [slugs[1], slugs[2]])
        XCTAssertEqual(shelf.excess(over: 100), [slugs[1]])
        XCTAssertEqual(shelf.excess(over: 200), [])
        XCTAssertEqual(shelf.asked.map(\.slug), [slugs[0]])
        XCTAssertEqual(shelf.automatic.map(\.slug), [slugs[2], slugs[1]])
    }

    func testWhatComesBackFromTheDeviceIsChecked() throws {
        let kept = shelf(sizes: [100, 100], asked: [1])
        let data = try JSONEncoder().encode(kept)
        var back = try JSONDecoder().decode(OfflineShelf.self, from: data)
        back.dropUnsound()
        XCTAssertEqual(back.copies, kept.copies)

        let text = String(decoding: data, as: UTF8.self)
        for (old, new) in [("\"PG\"", "\"R\""), ("page-1.webp", "..\\/x"), (OfflineFixture.slugs[0], "outside")] {
            var changed = try JSONDecoder().decode(OfflineShelf.self, from: Data(text.replacingOccurrences(of: old, with: new).utf8))
            changed.dropUnsound()
            XCTAssertNil(changed[OfflineFixture.slugs[0]], new)
        }
    }

    func testAnIndexFromBeforeIsReadAsItIs() throws {
        var kept = shelf(sizes: [100, 100], asked: [1])
        let data = try JSONEncoder().encode(kept)
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        root["batches"] = nil
        let old = try JSONDecoder().decode(OfflineShelf.self, from: JSONSerialization.data(withJSONObject: root))
        XCTAssertEqual(old.copies, kept.copies)
        XCTAssertEqual(old.batches, [:])
        // A note that cannot be read costs no copy.
        root["batches"] = ["x": 1]
        XCTAssertEqual(try JSONDecoder().decode(OfflineShelf.self, from: JSONSerialization.data(withJSONObject: root)).copies,
                       kept.copies)

        // What was fetched ahead is written down with the rest, and has to be here.
        let slug = OfflineFixture.slugs[0]
        kept.stored(name(1), bytes: 40, of: slug, isAhead: true)
        var back = try JSONDecoder().decode(OfflineShelf.self, from: JSONEncoder().encode(kept))
        back.dropUnsound()
        XCTAssertEqual(back.copies, kept.copies)
        XCTAssertEqual(back.aheadFiles.map(\.name), [name(1)])
        back.lost(name(1), of: slug)
        XCTAssertEqual(back.aheadFiles, [])
        XCTAssertEqual(back[slug], old[slug])
    }

    func testTheOpenComicsPagesAheadStayLongest() {
        var shelf = shelf(sizes: [100, 100])
        let slugs = OfflineFixture.slugs
        let ahead = { (comic: Int, page: Int) in
            OfflineShelf.AheadFile(slug: slugs[comic], name: OfflineFile.name(of: OfflineFixture.url("page-\(page).webp", comic: comic))!)
        }
        for comic in 0..<2 {
            for page in 1...2 {
                shelf.stored(ahead(comic, page).name, bytes: 50, of: slugs[comic], isAhead: true)
            }
        }
        func room(_ bytes: Int, limit: Int, isAhead: Bool = false) -> OfflineShelf.Room {
            shelf.room(for: bytes, of: slugs[1], limit: limit, isAhead: isAhead)
        }
        XCTAssertEqual(room(50, limit: 450), .fits(removing: []))
        XCTAssertEqual(room(50, limit: 400), .fits(removing: [], ahead: [ahead(0, 2)]))
        XCTAssertEqual(room(50, limit: 350), .fits(removing: [], ahead: [ahead(0, 2), ahead(0, 1)]))
        XCTAssertEqual(room(50, limit: 300), .fits(removing: [slugs[0]]))
        XCTAssertEqual(room(50, limit: 200), .fits(removing: [slugs[0]], ahead: [ahead(1, 2)]))
        // A page that is itself only for later takes nothing from the comic it belongs to.
        XCTAssertEqual(room(50, limit: 200, isAhead: true), .full)
        XCTAssertEqual(shelf.excess(over: 200), [], "Nothing that was read goes before what nobody has looked at.")
        XCTAssertEqual(shelf.aheadExcess(over: 200), [ahead(0, 2), ahead(0, 1), ahead(1, 2), ahead(1, 1)])
        XCTAssertEqual(shelf.excess(over: 150), [slugs[0]])
        XCTAssertEqual(shelf.aheadExcess(over: 150), [ahead(1, 2), ahead(1, 1)], "The first comic goes as a whole.")
    }

    func testEveryChangeCounts() {
        var shelf = shelf(sizes: [100])
        let before = shelf.revision
        shelf.remove(OfflineFixture.slugs[3])
        XCTAssertEqual(shelf.revision, before)
        shelf.remove(OfflineFixture.slugs[0])
        XCTAssertGreaterThan(shelf.revision, before)
    }

    func testTheCoverIsNoPage() throws {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        _ = shelf.take(OfflineFixture.snapshot(pages: 12, hasCover: true), now: start)
        shelf.stored("K1234567890abcdefghijk_cover-0.webp", bytes: 10, of: slug)
        var copy = try XCTUnwrap(shelf[slug])
        XCTAssertEqual([copy.fileCount, copy.keptFileCount, copy.pageCount, copy.keptPageCount], [13, 1, 12, 0])
        XCTAssertEqual(OfflineWords.offlineLine(copy, device: "iPhone"), "This comic isn’t saved for offline reading.")
        for page in 0..<5 { shelf.stored(name(page), bytes: 10, of: slug) }
        copy = try XCTUnwrap(shelf[slug])
        XCTAssertEqual(OfflineWords.offlineLine(copy, device: "iPhone"), "5 of 12 pages saved on this iPhone.")
    }

    /// A page in frames shows several pictures, and two pages can show the same one.
    func testAPageIsKeptOnceAllItsPicturesAreHere() throws {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        func snapshot(pages: [[Int]]?) throws -> OfflineSnapshot {
            let url = { (picture: Int) in OfflineFixture.url("page-\(picture).webp") }
            return try XCTUnwrap(OfflineSnapshot(slug: slug, title: "Paper Moon", rating: "PG", data: Data([1]),
                                                 pictures: [OfflineFixture.url("cover-0.webp")] + (0..<4).map(url),
                                                 pages: pages?.map { $0.map(url) }, recordings: []))
        }
        _ = shelf.take(try snapshot(pages: [[0, 1], [1, 2, 3], [0], []]), now: start)
        func counts() -> [Int?] { [shelf[slug]?.fileCount, shelf[slug]?.pageCount, shelf[slug]?.keptPageCount] }
        XCTAssertEqual(counts(), [5, 3, 0])
        shelf.stored(name(0), bytes: 10, of: slug)
        XCTAssertEqual(counts(), [5, 3, 1], "the page that is one picture")
        shelf.stored(name(1), bytes: 10, of: slug)
        XCTAssertEqual(counts(), [5, 3, 2])
        XCTAssertEqual(OfflineWords.offlineLine(shelf[slug], device: "iPhone"), "2 of 3 pages saved on this iPhone.")
        for page in 2..<4 { shelf.stored(name(page), bytes: 10, of: slug) }
        XCTAssertEqual(counts(), [5, 3, 3])
        XCTAssertEqual(shelf[slug]?.isWhole, false, "the cover is still to come")

        // The index an earlier version wrote has no such lists. There each picture is a page.
        let index = String(decoding: try JSONEncoder().encode(shelf), as: UTF8.self)
        XCTAssertEqual(try JSONDecoder().decode(OfflineShelf.self, from: Data(index.utf8)).copies, shelf.copies)
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(index.utf8)) as? [String: [String: [String: Any]]])
        XCTAssertNotNil(root["copies"]?[slug]?.removeValue(forKey: "pageFiles"))
        var old = try JSONDecoder().decode(OfflineShelf.self, from: JSONSerialization.data(withJSONObject: root))
        old.dropUnsound()
        XCTAssertEqual([old[slug]?.pageCount, old[slug]?.keptPageCount], [4, 4])
        // A list with a picture the comic does not have was not written by the app.
        root["copies"]?[slug]?["pageFiles"] = [["K1234567890abcdefghijk_other.webp"]]
        old = try JSONDecoder().decode(OfflineShelf.self, from: JSONSerialization.data(withJSONObject: root))
        old.dropUnsound()
        XCTAssertNil(old[slug])
    }

    func testAComicSaysWhenItsLetteringNeedsAConnection() throws {
        var shelf = OfflineShelf()
        let slug = OfflineFixture.slugs[0]
        let lettering = "Some pages need a connection; their words are in the transcript."
        XCTAssertEqual(OfflineWords.questionDetail(bytes: 42_000_000, isAccount: false, lettersOnline: true,
                                                   device: "iPhone"),
                       "42 MB to download. It stays on this iPhone until you remove it. " + lettering)
        _ = shelf.take(OfflineFixture.snapshot(pages: 2, lettersOnline: true), now: start)
        shelf.stored(name(0), bytes: 1_999_900, of: slug)
        XCTAssertEqual(OfflineWords.offlineLine(shelf[slug], device: "iPhone"),
                       "1 of 2 pages saved on this iPhone. " + lettering)
        shelf.stored(name(1), bytes: 1_000_000, of: slug)
        XCTAssertEqual(OfflineWords.offlineLine(shelf[slug], device: "iPhone"), lettering)
        // Published again with its lettering in the art.
        _ = shelf.take(OfflineFixture.snapshot(pages: 2), now: start)
        XCTAssertNil(OfflineWords.offlineLine(shelf[slug], device: "iPhone"))
    }

    func testDownloadsInWords() {
        var shelf = shelf(sizes: [42_000_000, 78_000_000], asked: [1])
        let slugs = OfflineFixture.slugs
        XCTAssertEqual(OfflineWords.summary(shelf), "2 comics, 120 MB")
        XCTAssertEqual(OfflineWords.signOutNote(shelf, device: "iPhone"),
                       "Comics you kept offline from your account will be removed from this iPhone.")
        XCTAssertEqual(OfflineWords.facts(of: shelf[slugs[0]]!, state: .notKept), "42 MB · 1 of 3 pages")
        XCTAssertEqual(OfflineWords.facts(of: shelf[slugs[1]]!, state: .unfinished),
                       "78 MB · Part of it hasn’t downloaded.")
        XCTAssertEqual(OfflineWords.facts(of: shelf[slugs[1]]!, state: .kept), "78 MB")
        XCTAssertEqual(OfflineWords.offlineLine(shelf[slugs[0]], device: "iPhone"), "1 of 3 pages saved on this iPhone.")
        XCTAssertEqual(OfflineWords.offlineLine(nil, device: "iPhone"), "This comic isn’t saved for offline reading.")
        for page in 1..<3 { shelf.stored(name(page), bytes: 1, of: slugs[0]) }
        XCTAssertNil(OfflineWords.offlineLine(shelf[slugs[0]], device: "iPhone"))
        shelf.remove(slugs[1])
        XCTAssertNil(OfflineWords.signOutNote(shelf, device: "iPhone"))
        shelf.removeAll()
        XCTAssertNil(OfflineWords.summary(shelf))
    }
}
