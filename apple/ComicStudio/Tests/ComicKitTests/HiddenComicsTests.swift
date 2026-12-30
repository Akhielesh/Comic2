import Foundation
import XCTest
@testable import ComicKit

/// Hide this comic: what is kept, and what a hidden comic leaves.
final class HiddenComicsTests: XCTestCase {
    private typealias Samples = LibrarySamples
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func hidden(_ numbers: Int...) -> HiddenComics {
        var hidden = HiddenComics()
        for number in numbers { hidden.hide(.init(id: Samples.slug(number), title: "Comic \(number)")) }
        return hidden
    }

    func testTheLastHiddenComesFirstAndOnce() {
        var comics = hidden(1, 2, 1)
        XCTAssertEqual(comics.entries.map(\.id), [Samples.slug(1), Samples.slug(2)])
        XCTAssertEqual(comics.ids, [Samples.slug(1), Samples.slug(2)])
        comics.show(Samples.slug(1))
        XCTAssertEqual(comics.entries.map(\.title), ["Comic 2"])
        comics.show(Samples.slug(9))
        XCTAssertEqual(comics.entries.count, 1)
        comics.hide(.init(id: "../elsewhere", title: "Not a comic"))
        comics.hide(.init(id: Samples.slug(3), title: ""))
        XCTAssertEqual(comics.entries.count, 1)
    }

    func testTheKeptListIsCheckedWhenItIsRead() throws {
        let comics = hidden(1, 2)
        XCTAssertEqual(HiddenComics(kept: comics.kept), comics)
        XCTAssertEqual(HiddenComics(kept: nil), HiddenComics())
        XCTAssertEqual(HiddenComics(kept: Data("not json".utf8)), HiddenComics())
        let odd = """
        [{"id":"\(Samples.slug(1))","title":"One"},{"id":"\(Samples.slug(1))","title":"Again"},
         {"id":"short","title":"No"},{"id":"\(Samples.slug(2))","title":""}]
        """
        XCTAssertEqual(HiddenComics(kept: Data(odd.utf8)).entries, [.init(id: Samples.slug(1), title: "One")])
    }

    func testAHiddenComicLeavesEveryShelfTheHeroAndRelatedComics() {
        let series = LibrarySeries(id: Samples.slug(50), title: "Moon Pirates", isCollection: false,
                                   issues: (1...3).map { .init(comic: Samples.slug($0 + 10), number: $0) })
        let whole = LibraryCatalog(originals: (1...3).map { Samples.comic($0, style: "Gouache", isOriginal: true) },
                                   members: (11...14).map { Samples.comic($0) }, series: [series], nextOffset: 48,
                                   refreshedAt: now)
        let gone: Set = [Samples.slug(1), Samples.slug(12)]
        let shown = whole.without(gone)
        func featured(_ catalog: LibraryCatalog) -> String? {
            LibraryShelves.featured(in: catalog, reading: ReadingLog(), finished: [], filter: .all, day: 0, now: now)?.id
        }
        XCTAssertEqual(featured(whole), Samples.slug(1))
        XCTAssertEqual(featured(shown), Samples.slug(2))
        let shelves = LibraryShelves.home(shown, reading: ReadingLog(), featured: featured(shown), filter: .all, now: now)
        XCTAssertFalse(shelves.isEmpty)
        XCTAssertTrue(gone.isDisjoint(with: shelves.flatMap(\.items).map(\.id)))
        XCTAssertEqual(shelves.first { $0.kind == .series(series.id) }?.items.map(\.caption), ["Issue 1", "Issue 3"])
        let related = LibraryShelves.related(to: Samples.comic(2, isOriginal: true), in: shown, filter: .all)
        XCTAssertEqual(related?.items.map(\.id), [Samples.slug(3)])
        XCTAssertTrue(LibrarySearch.results(for: "quiet", in: shown.comics).allSatisfy { !gone.contains($0.id) })

        XCTAssertEqual(shown.nextOffset, 48, "The next page still starts where the catalog says.")
        XCTAssertEqual(shown.refreshedAt, now)
        XCTAssertEqual(whole.without([]), whole)
    }

    func testAHiddenComicLeavesContinueReadingAndKeepsItsPlace() {
        let catalog = LibraryCatalog(members: [Samples.comic(1)])
        var log = ReadingLog()
        log.note([Samples.slug(1): 4, Samples.slug(2): 5], now: now)
        // The second one is known only from the card kept when it was opened.
        log.opened(Samples.comic(2), now: now)
        XCTAssertEqual(log.unfinished(in: catalog, now: now).count, 2)
        let gone: Set = [Samples.slug(1), Samples.slug(2)]
        let shown = log.without(gone)
        XCTAssertTrue(shown.unfinished(in: catalog.without(gone), now: now).isEmpty)
        XCTAssertEqual(shown.unfinishedPage(of: Samples.comic(1)), 4)
        XCTAssertEqual(log.without([]), log)
    }

    func testTheNextStoryIsNeverAHiddenOne() {
        let catalog = ["fox", "tree", "hats"].map { NextStoryCandidate(slug: $0, rating: "PG", isOriginal: true) }
        func next(after slug: String, hidden: Set<String>) -> String? {
            let stories = NextStory.candidates(catalog, after: slug, hidden: hidden)
            return NextStory.choose(after: slug, rating: "PG", in: stories) { _ in false }?.slug
        }
        XCTAssertEqual(next(after: "fox", hidden: []), "tree")
        XCTAssertEqual(next(after: "fox", hidden: ["tree"]), "hats")
        XCTAssertEqual(next(after: "tree", hidden: ["tree"]), "hats", "hiding the comic just read keeps its place")
        XCTAssertNil(next(after: "fox", hidden: ["tree", "hats"]))
    }
}
