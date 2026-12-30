import Foundation
import XCTest
@testable import ComicKit

/// The End card's next story, chosen from the public catalog.
final class NextStoryTests: XCTestCase {
    private let catalog = [
        NextStoryCandidate(slug: "fox", rating: "PG", isOriginal: true),
        NextStoryCandidate(slug: "tree", rating: "G", isOriginal: true),
        NextStoryCandidate(slug: "night", rating: "PG-13", isOriginal: true),
        NextStoryCandidate(slug: "hats", rating: "PG", isOriginal: true),
        NextStoryCandidate(slug: "rain", rating: "PG", isOriginal: false),
        NextStoryCandidate(slug: "moon", rating: "G", isOriginal: false)
    ]

    private func next(_ slug: String, _ rating: String?, finished: Set<String> = []) -> String? {
        NextStory.choose(after: slug, rating: rating, in: catalog) { finished.contains($0) }?.slug
    }

    func testTheNextOnTheSameShelfThenRoundToItsStart() {
        XCTAssertEqual(next("fox", "PG"), "tree")
        XCTAssertEqual(next("hats", "PG"), "fox")
        XCTAssertEqual(next("rain", "PG"), "moon")
    }

    func testNeverAStoryRatedAboveTheOneJustRead() {
        XCTAssertEqual(next("tree", "PG"), "hats", "skips the PG-13 story")
        XCTAssertEqual(next("tree", "PG-13"), "night")
        XCTAssertEqual(next("tree", "G"), "moon", "no other G story on its shelf")
        XCTAssertEqual(next("fox", nil), "tree", "an unrated card counts as the mildest")
    }

    func testFinishedStoriesAreSkippedWhileAnotherIsLeft() {
        XCTAssertEqual(next("fox", "PG", finished: ["tree", "hats"]), "rain")
        XCTAssertEqual(next("fox", "PG", finished: ["tree", "hats", "rain", "moon"]), "tree")
    }

    func testAComicOutsideTheCatalogLeadsToTheOriginals() {
        XCTAssertEqual(next("shared", "PG"), "fox")
        XCTAssertNil(NextStory.choose(after: "fox", rating: "PG", in: []) { _ in false })
        XCTAssertNil(NextStory.choose(after: "fox", rating: "PG", in: [catalog[0]]) { _ in false })
    }

    // MARK: The next issue

    private let numbers = LibrarySeries(id: LibrarySamples.slug(90), title: "Moon Pirates", isCollection: false,
                                        issues: [.init(comic: LibrarySamples.slug(4), number: 5),
                                                 .init(comic: LibrarySamples.slug(1), number: 1),
                                                 .init(comic: LibrarySamples.slug(2), number: 2),
                                                 .init(comic: LibrarySamples.slug(3), number: 4)])
    private let collection = LibrarySeries(id: LibrarySamples.slug(91), title: "Quiet stories", isCollection: true,
                                           issues: [1, 6, 7, 8].enumerated().map {
                                               .init(comic: LibrarySamples.slug($1), number: $0 + 1)
                                           })

    /// The next issue after the comic with `number`, of comics that are all rated PG but for `ratings`.
    private func sequel(_ number: Int, in sets: [LibrarySeries], rating: String? = "PG", ratings: [Int: String] = [:],
                        unlisted: Set<Int> = [], hidden: Set<Int> = []) -> NextStoryOffer? {
        let listed = (1...8).filter { !unlisted.contains($0) }
            .map { LibrarySamples.comic($0, "Story \($0)", rating: ratings[$0] ?? "PG") }
        return NextStory.sequel(to: LibrarySamples.slug(number), rating: rating, in: sets,
                                hidden: Set(hidden.map(LibrarySamples.slug))) { slug in
            listed.first { $0.id == slug }
        }
    }

    func testTheNextIssueIsTheNextHigherNumberThatIsListed() {
        XCTAssertEqual(sequel(1, in: [numbers])?.issue, 2)
        XCTAssertEqual(sequel(2, in: [numbers])?.issue, 4, "no issue 3")
        XCTAssertEqual(sequel(2, in: [numbers], unlisted: [3])?.issue, 5, "issue 4 is not in the Library")
        XCTAssertNil(sequel(4, in: [numbers]), "the last issue, although it is written first")
        XCTAssertNil(sequel(6, in: [numbers]), "a comic of no series")
    }

    func testAHiddenOrTooGrownUpIssueEndsTheSeriesThere() {
        XCTAssertNil(sequel(1, in: [numbers], hidden: [2]), "issue 4 would tell what happened in issue 2")
        XCTAssertNil(sequel(1, in: [numbers], ratings: [2: "PG-13"]))
        XCTAssertEqual(sequel(1, in: [numbers], rating: "PG-13", ratings: [2: "PG-13"])?.issue, 2)
        XCTAssertNil(sequel(1, in: [numbers], rating: nil), "an unrated card counts as the mildest")
        XCTAssertEqual(sequel(1, in: [numbers], rating: nil, ratings: [2: "G"])?.issue, 2)
    }

    func testACollectionGoesOnInItsOrderToAStoryThatSuits() {
        XCTAssertEqual(sequel(1, in: [collection])?.comic.id, LibrarySamples.slug(6))
        XCTAssertNil(sequel(1, in: [collection])?.issue, "a collection has no issue numbers")
        XCTAssertEqual(sequel(1, in: [collection], hidden: [6])?.comic.id, LibrarySamples.slug(7))
        XCTAssertEqual(sequel(1, in: [collection], ratings: [6: "PG-13"], unlisted: [7])?.comic.id,
                       LibrarySamples.slug(8))
        XCTAssertNil(sequel(8, in: [collection]))
    }

    func testASeriesComesBeforeACollectionAndACollectionAfterItsLastIssue() {
        XCTAssertEqual(sequel(1, in: [collection, numbers])?.comic.id, LibrarySamples.slug(2))
        XCTAssertEqual(sequel(1, in: [collection, numbers], unlisted: [2, 3, 4])?.comic.id, LibrarySamples.slug(6))
    }

    func testTheOfferIsTheNextIssueElseTheNextOnTheShelf() {
        let originals = [LibrarySamples.comic(20, isOriginal: true), LibrarySamples.comic(21, isOriginal: true)]
        let members = [1, 2, 3, 6].map { LibrarySamples.comic($0) }
        func next(_ number: Int, others: [Int] = [], hidden: Set<Int> = [], finished: Set<Int> = []) -> NextStoryOffer? {
            NextStory.offer(after: LibrarySamples.slug(number), rating: "PG", originals: originals, members: members,
                            others: others.map { LibrarySamples.comic($0) }, sets: [numbers],
                            hidden: Set(hidden.map(LibrarySamples.slug))) {
                finished.map(LibrarySamples.slug).contains($0)
            }
        }
        XCTAssertEqual(next(1)?.issue, 2)
        XCTAssertEqual(next(1, finished: [2])?.issue, 2, "the next issue, also when it has been read")
        XCTAssertEqual(next(3)?.comic.id, LibrarySamples.slug(6), "issue 5 is not known here")
        XCTAssertEqual(next(3, others: [4])?.issue, 5)
        XCTAssertEqual(next(1, hidden: [2])?.comic.id, LibrarySamples.slug(6), "not issue 4 from the shelf")
        XCTAssertEqual(next(20)?.comic.id, LibrarySamples.slug(21))
        XCTAssertNil(next(20)?.issue)
    }

    func testTheLaterIssuesToAskFor() {
        XCTAssertEqual(NextStory.later(than: LibrarySamples.slug(1), in: [collection, numbers]),
                       [2, 3, 4, 6, 7, 8].map(LibrarySamples.slug))
        XCTAssertEqual(NextStory.later(than: LibrarySamples.slug(1), in: [collection, numbers], limit: 2),
                       [2, 3].map(LibrarySamples.slug))
        XCTAssertTrue(NextStory.later(than: LibrarySamples.slug(5), in: [collection, numbers]).isEmpty)
    }

    /// The comic names its series, and the series' own page says which issues are out.
    func testASeriesTheComicNamesItselfFollowsTheSameRules() {
        let now = Date(timeIntervalSince1970: 1_797_000_000)
        func next(_ number: Int, ratings: [Int: String] = [:], hidden: Set<Int> = [], rating: String? = "PG",
                  arrives: [Int: Date] = [:]) -> NextStoryOffer? {
            let issues = (1...4).reversed().map { number in
                SetIssue(slug: LibrarySamples.slug(number), number: number, title: "Story \(number)", pages: 9,
                         rating: ratings[number] ?? "PG", arrives: arrives[number])
            }
            let own = SeriesPlan.librarySeries(id: LibrarySamples.slug(90), title: "Moon Pirates", isCollection: false,
                                               issues: issues, now: now)
            return NextStory.offer(after: LibrarySamples.slug(number), rating: rating, originals: [],
                                   members: [LibrarySamples.comic(7)], others: own.comics, sets: [own.set],
                                   hidden: Set(hidden.map(LibrarySamples.slug))) { _ in false }
        }
        XCTAssertEqual(next(1)?.issue, 2)
        XCTAssertEqual(next(1)?.comic.title, "Story 2")
        XCTAssertEqual(next(1)?.comic.link, DreamStreamHosts.publicComicLink(LibrarySamples.slug(2)))
        XCTAssertEqual(next(1, ratings: [2: "PG-13"])?.comic.id, LibrarySamples.slug(7), "the shelf, not issue 3")
        XCTAssertEqual(next(1, hidden: [2])?.comic.id, LibrarySamples.slug(7))
        XCTAssertEqual(next(1, ratings: [2: "PG-13"], rating: "PG-13")?.issue, 2)
        XCTAssertEqual(next(3, arrives: [4: now.addingTimeInterval(60)])?.comic.id, LibrarySamples.slug(7),
                       "issue 4 is not out yet")
        XCTAssertEqual(next(3, arrives: [4: now])?.issue, 4)
        XCTAssertEqual(next(4)?.comic.id, LibrarySamples.slug(7), "the last issue")
    }

    /// A story opened from its collection's page leads to the next one there, whatever the catalog knows of it.
    func testAStoryLeadsOnInTheCollectionItWasOpenedFrom() {
        let now = Date(timeIntervalSince1970: 1_797_000_000)
        let stories = (1...4).map { number in
            SetIssue(slug: LibrarySamples.slug(number), number: number, title: "Story \(number)", pages: 9,
                     rating: number == 2 ? "PG-13" : "G", arrives: number == 4 ? now.addingTimeInterval(60) : nil)
        }
        let page = SeriesPlan.librarySeries(id: LibrarySamples.slug(91), title: "Night Shelf", isCollection: true,
                                            issues: stories, now: now)
        func next(_ number: Int) -> NextStoryOffer? {
            NextStory.offer(after: LibrarySamples.slug(number), rating: "PG", originals: [],
                            members: [LibrarySamples.comic(7)], others: page.comics, sets: [page.set], hidden: []) { _ in false }
        }
        XCTAssertEqual(next(1)?.label, "Next: Story 3", "The second is rated too high, and each stands alone.")
        XCTAssertNil(next(1)?.issue)
        XCTAssertEqual(next(3)?.comic.id, LibrarySamples.slug(7), "The fourth is not out yet.")
    }

    func testTheWordsForTheNextStory() {
        let comic = LibrarySamples.comic(2, "The Second Tide")
        XCTAssertEqual(NextStoryOffer(comic: comic).label, "Next: The Second Tide")
        XCTAssertEqual(NextStoryOffer(comic: comic).spokenLabel, "Next: The Second Tide")
        XCTAssertEqual(NextStoryOffer(comic: comic, issue: 3).label, "Next: Issue 3")
        XCTAssertEqual(NextStoryOffer(comic: comic, issue: 3).spokenLabel, "Next: Issue 3, The Second Tide")
    }
}
