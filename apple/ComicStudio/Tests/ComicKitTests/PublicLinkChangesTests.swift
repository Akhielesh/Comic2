import ComicKit
import XCTest

final class PublicLinkChangesTests: XCTestCase {
    private let nobody = PublicLinkChanges.Memory()

    private func comic(_ id: String, _ slug: Int?, isPublic: Bool = true, isSeries: Bool = false) -> MyComic {
        MyComic(id: id, name: "Night Market", updatedAt: Date(timeIntervalSince1970: 1_800_000_000), isPublic: isPublic,
                slug: slug.map(LibrarySamples.slug),
                set: isSeries ? try? JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":2}"#.utf8)) : nil)
    }

    private func slugs(_ numbers: Int...) -> [String] { numbers.map(LibrarySamples.slug) }

    /// What a read of `after` says when the last one was `before`.
    private func changes(from before: [MyComic], to after: [MyComic]) -> PublicLinkChanges {
        var memory = nobody
        memory.open(for: "ada", kept: before)
        return memory.read(after, of: "ada")
    }

    func testAComicGetsALink() {
        let found = changes(from: [comic("a", nil, isPublic: false), comic("b", 2)], to: [comic("a", 1), comic("b", 2)])
        XCTAssertEqual(found.new, slugs(1))
        XCTAssertTrue(found.gone.isEmpty)
        XCTAssertTrue(found.areAny)
        XCTAssertEqual(changes(from: [comic("a", 1, isPublic: false)], to: [comic("a", 1)]).new, slugs(1),
                       "A private comic can still carry the name of the link it had.")
        XCTAssertEqual(changes(from: [], to: [comic("c", 3), comic("a", 1)]).new, slugs(3, 1), "As My comics lists them.")
    }

    func testAComicLosesItsLink() {
        for after in [[comic("a", 1, isPublic: false)], [comic("a", nil, isPublic: false)], []] {
            let found = changes(from: [comic("a", 1)], to: after)
            XCTAssertEqual(found.gone, Set(slugs(1)), "Private again, or deleted.")
            XCTAssertTrue(found.new.isEmpty)
            XCTAssertTrue(found.areAny)
        }
    }

    func testAComicGetsAnotherLink() {
        let found = changes(from: [comic("a", 1)], to: [comic("a", 7)])
        XCTAssertEqual(found.new, slugs(7))
        XCTAssertEqual(found.gone, Set(slugs(1)))
    }

    func testOtherChangesAreNone() {
        let before = [comic("a", 1), comic("b", nil, isPublic: false)]
        let found = changes(from: before, to: [comic("b", 5, isPublic: false), comic("a", 1), comic("c", nil, isPublic: false)])
        XCTAssertFalse(found.areAny)
        XCTAssertTrue(found.new.isEmpty)
        XCTAssertFalse(changes(from: [], to: [MyComic(id: "a", name: "Odd", updatedAt: Date(), isPublic: true, slug: "odd")]).areAny,
                       "Not a link the Library knows.")
    }

    func testASeriesChangesTheCatalogButIsNotLookedFor() {
        let found = changes(from: [comic("s", nil, isPublic: false, isSeries: true)], to: [comic("s", 9, isSeries: true)])
        XCTAssertTrue(found.areAny)
        XCTAssertTrue(found.new.isEmpty)
        XCTAssertNotNil(comic("s", 9, isSeries: true).set)
    }

    func testAFirstReadHasNothingToCompareWith() {
        var memory = nobody
        memory.open(for: "ada", kept: nil)
        XCTAssertFalse(memory.read([comic("a", 1)], of: "ada").areAny, "Just signed in, without a kept list.")
        XCTAssertEqual(memory.read([comic("a", 1), comic("b", 2)], of: "ada").new, slugs(2))

        memory.open(for: "ada", kept: [comic("a", 1)])
        XCTAssertEqual(memory.read([comic("b", 2)], of: "ada"),
                       changes(from: [comic("a", 1)], to: [comic("b", 2)]), "After a launch it is the list that was kept.")
    }

    /// The kept list of an earlier version knows that a comic is public, and not its link. None of them was published now.
    func testAKeptListWithoutTheNamesOfItsLinksTellsOfNoNewOnes() {
        let kept = [comic("a", nil), comic("b", nil), comic("c", nil, isPublic: false)]
        XCTAssertFalse(changes(from: kept, to: [comic("a", 1), comic("b", 2), comic("c", nil, isPublic: false)]).areAny)

        var memory = nobody
        memory.open(for: "ada", kept: kept)
        let found = memory.read([comic("a", 1), comic("b", 2, isPublic: false), comic("c", 3)], of: "ada")
        XCTAssertEqual(found.new, slugs(3), "This one is.")
        XCTAssertEqual(found.gone, Set(slugs(2)), "Private since then.")
        XCTAssertEqual(memory.read([comic("a", 4), comic("c", 3)], of: "ada").new, slugs(4), "From now on the names are known.")
    }

    func testSomebodyElsesListIsNeverCompared() {
        var memory = nobody
        memory.open(for: "ada", kept: [comic("a", 1)])
        XCTAssertFalse(memory.read([comic("x", 8)], of: "ben").areAny)
        XCTAssertEqual(memory.read([comic("x", 8), comic("y", 9)], of: "ben").new, slugs(9))
        XCTAssertFalse(memory.read([comic("a", 1)], of: "ada").areAny)
    }

    func testAFailedReadSaysNothingAndIsNotRemembered() {
        var memory = nobody
        memory.open(for: "ada", kept: [comic("a", 1)])
        XCTAssertFalse(memory.read(nil, of: "ada").areAny)
        XCTAssertEqual(memory.read([], of: "ada").gone, Set(slugs(1)))
    }

    /// Published, but rated higher, held or unlisted: the catalog is asked once, not at every visit.
    func testAChangeIsToldOnce() {
        var memory = nobody
        memory.open(for: "ada", kept: [comic("a", nil, isPublic: false)])
        XCTAssertEqual(memory.read([comic("a", 1)], of: "ada").new, slugs(1))
        XCTAssertFalse(memory.read([comic("a", 1)], of: "ada").areAny)
        XCTAssertEqual(memory.read([comic("a", 2)], of: "ada").new, slugs(2), "Until its link is another one.")
    }

    /// The new link of a comic begun long ago: no page holds it, so its address is asked for, and the answer is final.
    func testANewLinkIsLookedForOnlyWhereNoPageHoldsIt() {
        let new = changes(from: [], to: [comic("a", 1), comic("b", 2), comic("c", 3)]).new
        var catalog = LibraryCatalog(members: [LibrarySamples.comic(2), LibrarySamples.comic(9)], nextOffset: 48)
        let asked = new.filter { !catalog.isListed($0) }
        XCTAssertEqual(asked, slugs(1, 3))
        catalog.takePublished([LibrarySamples.comic(3)], asked: asked)
        XCTAssertEqual(catalog.community.map(\.id), slugs(3, 2, 9))
        XCTAssertNil(catalog.comic(LibrarySamples.slug(1)), "The catalog does not list it.")
    }
}
