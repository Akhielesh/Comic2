import Foundation
import XCTest
@testable import ComicKit

/// Which comics the system may find, what it shows of them, and where choosing one leads.
final class FindableComicsTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let first = "11111111-2222-4333-8444-555555555555"
    private let second = "99999999-2222-4333-8444-555555555555"

    private func findable(originals: [LibraryComic] = [], members: [LibraryComic] = [], reading: ReadingLog = ReadingLog(),
                          readHere: Set<String> = [], own: [MyComic]? = nil) -> FindableComics {
        FindableComics(catalog: LibraryCatalog(originals: originals, members: members), reading: reading,
                       readHere: readHere, own: own, now: now)
    }

    private func reading(_ comics: [LibraryComic], page: Int = 4, cards: Bool = false) -> ReadingLog {
        var log = ReadingLog()
        for comic in comics where cards { log.opened(comic, now: now) }
        log.note(Dictionary(uniqueKeysWithValues: comics.map { ($0.id, page) }), now: now)
        return log
    }

    private func mine(_ id: String, _ name: String = "Night Market", isPublic: Bool = false, slug: String? = nil,
                      cover: String? = nil) -> MyComic {
        MyComic(id: id, name: name, updatedAt: now, isPublic: isPublic, slug: slug, cover: cover)
    }

    // MARK: Names

    func testAnIdComesBackAsTheSameComicAndNothingElseIsTaken() {
        for comic in [FoundComic.published("DSOriginalBird001"), .own(first)] {
            XCTAssertEqual(FoundComic(id: comic.id), comic)
        }
        XCTAssertEqual(FoundComic(id: "own." + first.uppercased()), .own(first), "Ids are kept in lower case.")
        for stranger in ["", "DSOriginalBird001", "published.", "published.../../x", "published.DSOriginalBird0011",
                         "own.", "own.market", "originals.DSOriginalBird001", "https://example.com/c/DSOriginalBird001"] {
            XCTAssertNil(FoundComic(id: stranger), stranger)
        }
    }

    // MARK: What can be found

    func testTheOriginalsCanBeFoundFromTheFirstLaunch() {
        let all = findable(originals: StudioOriginals.firstLaunch).all
        XCTAssertEqual(all.count, StudioOriginals.firstLaunch.count)
        XCTAssertTrue(all.allSatisfy { $0.shelf == .originals && $0.detail.hasPrefix("Studio Original · ") })
        XCTAssertEqual(all.first?.cover, .original(StudioOriginals.firstLaunch[0].id, StudioOriginals.firstLaunch[0].cover))
    }

    func testAMembersComicIsFoundOnlyOnceItWasReadHere() {
        let read = LibrarySamples.comic(1, "Glass Hills"), other = LibrarySamples.comic(2, "Paper Moons")
        XCTAssertEqual(findable(members: [read, other]).all, [])
        XCTAssertEqual(findable(members: [read, other], reading: reading([read])).all.map(\.title), ["Glass Hills"])
        // Finished, it has no place any more, only its record.
        let finished = findable(members: [read, other], readHere: [read.id]).all
        XCTAssertEqual(finished.map(\.shelf), [.read])
        XCTAssertEqual(finished.map(\.detail), ["12 pages · Rated PG"])
    }

    func testAComicTheAppCannotVouchForIsNotFound() {
        let withdrawn = LibrarySamples.comic(1), refused = LibrarySamples.comic(2, rating: "R")
        XCTAssertEqual(findable(members: [refused], readHere: [withdrawn.id, refused.id]).all, [])
        // On Continue reading, which asks whether its comics are still listed.
        XCTAssertEqual(findable(reading: reading([withdrawn], cards: true)).all.map(\.id), ["published." + withdrawn.id])
        // An Original that is no longer on their list was withdrawn, whatever card is left of it.
        let original = LibrarySamples.comic(3, isOriginal: true)
        XCTAssertEqual(findable(reading: reading([original], cards: true), readHere: [original.id]).all, [])
    }

    func testAHiddenComicIsNotFound() {
        let hidden = LibrarySamples.comic(1), kept = LibrarySamples.comic(2), original = LibrarySamples.comic(3, isOriginal: true)
        let log = reading([hidden, kept], cards: true)
        let catalog = LibraryCatalog(originals: [original], members: [hidden, kept])
        let ids: Set<String> = [hidden.id, original.id]
        let left = FindableComics(catalog: catalog.without(ids), reading: log.without(ids),
                                  readHere: [hidden.id, kept.id, original.id], own: nil, now: now)
        XCTAssertEqual(left.all.map(\.id), ["published." + kept.id])
    }

    func testAnOwnComicSaysItsTitleAndStageAndNothingElse() throws {
        let json = #"{"v":1,"stage":"draw","done":["story","style","plan"],"pages":4,"planned":4,"drawn":2,"current":2,"#
            + #""outOfDate":0,"drawing":0,"withheld":0,"failed":0,"looks":0,"paused":false,"next":"draw_rest"}"#
        var comic = mine(first, cover: "covers/a.webp")
        comic.stage = try JSONDecoder().decode(ComicStage.self, from: Data(json.utf8))
        comic.needsYou = true
        let found = try XCTUnwrap(findable(own: [comic]).all.first)
        XCTAssertEqual([found.id, found.title, found.detail], ["own." + first, "Night Market", "Your comic · Drawing"])
        XCTAssertEqual(found.shelf, .own)
        XCTAssertEqual(found.keywords, [])
        XCTAssertEqual(found.cover, .own("covers/a.webp"))
        XCTAssertEqual(findable(own: [mine(first)]).all.map(\.detail), ["Your comic"], "Its stage is not known.")
        var series = mine(second, "Lanterns")
        series.set = try JSONDecoder().decode(ComicSet.self, from: Data(#"{"kind":"series","count":3}"#.utf8))
        XCTAssertEqual(findable(own: [series]).all.map(\.detail), ["Series · 3 issues"])
    }

    func testAnOwnPublishedComicHasOneEntry() {
        let page = LibrarySamples.comic(1, "Night Market")
        let own = mine(first, isPublic: true, slug: page.id)
        let read = findable(members: [page], readHere: [page.id], own: [own]).all
        XCTAssertEqual(read.map(\.id), ["own." + first])
        // Private again, the name of the link it had belongs to nothing.
        let hidden = findable(members: [page], readHere: [page.id], own: [mine(first, slug: page.id)]).all
        XCTAssertEqual(hidden.map(\.id), ["own." + first, "published." + page.id])
        XCTAssertEqual(findable(members: [page], readHere: [page.id]).all.map(\.id), ["published." + page.id],
                       "Signed out, it is a comic read here like any other.")
    }

    // MARK: By name

    func testAComicIsFoundByItsNameWithoutAccentsOrCase() {
        let list = findable(originals: [LibrarySamples.comic(1, "The Café of Glass", isOriginal: true),
                                        LibrarySamples.comic(2, "Glass", isOriginal: true)],
                            own: [mine(first, "My Glass Garden")])
        XCTAssertEqual(list.named("glass").map(\.title), ["Glass", "My Glass Garden", "The Café of Glass"])
        XCTAssertEqual(list.named("cafe").map(\.title), ["The Café of Glass"])
        XCTAssertEqual(list.named("glass market"), [], "Every word has to match.")
        XCTAssertEqual(list.named("  "), [])
    }

    func testTheComicInProgressIsSuggestedFirst() {
        let started = LibrarySamples.comic(1, "Started"), finished = LibrarySamples.comic(2, "Finished")
        let original = LibrarySamples.comic(3, "Original", isOriginal: true)
        let list = findable(originals: [original], members: [finished, started], reading: reading([started]),
                            readHere: [finished.id], own: [mine(first)])
        XCTAssertEqual(list.suggested().map(\.title), ["Started", "Night Market", "Finished", "Original"])
        XCTAssertEqual(list.suggested(limit: 2).map(\.title), ["Started", "Night Market"])
        XCTAssertEqual(list.comics(for: ["published." + original.id, "own." + second, "own." + first]).map(\.title),
                       ["Original", "Night Market"], "A comic that is gone is left out.")
    }

    // MARK: Where it leads

    func testAPublishedComicOpensItsPage() {
        let slug = LibrarySamples.slug(1), other = LibrarySamples.slug(2)
        let comic = FoundComic.published(slug)
        func lead(aloud: Bool, open: String? = nil) -> FoundComic.Destination {
            comic.destination(aloud: aloud, openComic: open, isSignedIn: false, own: nil)
        }
        XCTAssertEqual(lead(aloud: false), .page(slug))
        XCTAssertEqual(lead(aloud: false, open: slug), .page(slug))
        XCTAssertEqual(lead(aloud: true, open: other), .page(slug))
        XCTAssertEqual(lead(aloud: true, open: slug), .readOpenComicAloud(slug))
    }

    func testAnOwnComicOpensInTheStudioForItsOwnerOnly() throws {
        let slug = LibrarySamples.slug(1)
        let id = try XCTUnwrap(UUID(uuidString: first))
        let comic = FoundComic.own(first)
        func lead(aloud: Bool = false, isSignedIn: Bool = true, own: [MyComic]?) -> FoundComic.Destination {
            comic.destination(aloud: aloud, openComic: nil, isSignedIn: isSignedIn, own: own)
        }
        let known = mine(first)
        XCTAssertEqual(lead(own: [known]), .studio(.comic(id)))
        XCTAssertEqual(StudioPath.comic(id).string, known.studioPath, "The way My comics opens it.")
        XCTAssertEqual(lead(own: nil), .studio(.comic(id)), "The list is not here yet; the Studio checks.")
        XCTAssertEqual(lead(own: [mine(second)]), .myComics, "Somebody else's, or deleted.")
        XCTAssertEqual(lead(isSignedIn: false, own: [known]), .myComics)
        XCTAssertEqual(lead(aloud: true, own: [known]), .studio(.comic(id, task: .read)))
        XCTAssertEqual(lead(aloud: true, own: [mine(first, isPublic: true, slug: slug)]), .page(slug))
    }
}
