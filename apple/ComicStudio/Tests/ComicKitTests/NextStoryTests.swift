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
}
