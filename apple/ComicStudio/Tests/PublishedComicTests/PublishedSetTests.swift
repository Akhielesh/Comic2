import ComicKit
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import PublishedComicContract

/// Links that open no comic: a series, a collection, and a comic that is not out yet.
///
/// The fixtures are the web's own answers for invented sets. The snapshots came from sets/refresh.ts (seriesSnapshot and
/// collectionFront), and every answer went through publicComic.ts.
final class PublishedSetTests: XCTestCase {
    private typealias Fields = [String: Any]

    /// The answer was read as something else.
    private struct Unexpected: Error { let name: String }

    private func answer(_ name: String, _ change: (inout Fields) -> Void = { _ in }) throws -> Data {
        let file = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json"))
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? Fields)
        change(&root)
        return try JSONSerialization.data(withJSONObject: root)
    }

    /// The slug in the answer, as the link that asked for it.
    private func link(_ data: Data, _ more: String = "") throws -> PublishedComicLink {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? Fields)
        let slug = try XCTUnwrap((root["publication"] as? Fields)?["slug"] as? String)
        return try XCTUnwrap(PublishedComicLink("https://comics.dreamstreamstudio.ai/c/\(slug)\(more)"))
    }

    private func read(_ data: Data, _ more: String = "") throws -> PublishedAnswer {
        let link = try link(data, more)
        let response = try XCTUnwrap(HTTPURLResponse(url: link.endpoint, statusCode: 200, httpVersion: nil,
                                                     headerFields: ["Content-Type": "application/json"]))
        return PublishedComicClient.answer(data, response: response, for: link)
    }

    private func instead(_ name: String, link more: String = "",
                         _ change: (inout Fields) -> Void = { _ in }) throws -> PublishedInstead? {
        guard case .failure(let error) = try read(answer(name, change), more).book else { return nil }
        return error as? PublishedInstead
    }

    private func set(_ name: String, link more: String = "", _ change: (inout Fields) -> Void = { _ in }) throws -> PublishedSet {
        guard case .set(let set)? = try instead(name, link: more, change) else { throw Unexpected(name: name) }
        return set
    }

    private func teaser(_ name: String, _ change: (inout Fields) -> Void = { _ in }) throws -> PublishedTeaser {
        guard case .comingSoon(let teaser)? = try instead(name, change) else { throw Unexpected(name: name) }
        return teaser
    }

    private func problem(_ name: String, link more: String = "", _ change: (inout Fields) -> Void) throws -> PublishedComicError? {
        guard case .failure(let error) = try read(answer(name, change), more).book else { return nil }
        return error as? PublishedComicError
    }

    /// Changes one part of the answer, however deep it lies.
    private func edit(_ root: inout Fields, _ path: [String], _ change: (inout Fields) -> Void) {
        guard let first = path.first else { return change(&root) }
        var part = root[first] as? Fields ?? [:]
        edit(&part, Array(path.dropFirst()), change)
        root[first] = part
    }

    private func editMembers(_ root: inout Fields, _ change: (inout [Fields]) -> Void) {
        edit(&root, ["doc", "series"]) { series in
            var members = series["members"] as? [Fields] ?? []
            change(&members)
            series["members"] = members
        }
    }

    private let storage = "https://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/"
    private let folder = "pub/S1234567890abcdefghijk/"
    /// Friday 18 December 2026, 18:00 UTC.
    private let release = Date(timeIntervalSince1970: 1_797_616_800)

    // MARK: Series

    func testASeriesBecomesItsPageAndNeverABook() throws {
        let set = try set("set-series")
        XCTAssertEqual(set.slug, "Mp4SeriesPage0001")
        XCTAssertFalse(set.isCollection)
        XCTAssertEqual(set.title, "Moon Pirates")
        XCTAssertEqual(set.about, "A crew of three sails the night sky.")
        XCTAssertEqual(set.rating, "PG")
        XCTAssertEqual(set.cover?.absoluteString, storage + folder + "m/000000000001-a1b2c3d4e5f1.webp")
        XCTAssertFalse(set.isLandscape)
        XCTAssertFalse(set.leavesNoTrace)
        XCTAssertTrue(set.showsUpcoming)
        XCTAssertNil(set.issueLine)
        XCTAssertNil(set.note)
        XCTAssertEqual(set.issues.map(\.number), [1, 2, 3, 4])
        XCTAssertEqual(set.issues.map(\.title), ["The Lantern Tide", "Salt and Stars", "The Quiet Fleet", "Home by Moonrise"])
        XCTAssertEqual(set.issues.map(\.pages), [11, 12, 13, 14])
        XCTAssertEqual(set.issues.map(\.rating), ["PG", "G", "PG", "PG"])
        XCTAssertEqual(set.issues.map(\.arrives), [nil, nil, nil, release])
        XCTAssertEqual(set.issues[1].cover?.absoluteString, storage + folder + "m/000000000002-a1b2c3d4e5f2.webp")
    }

    func testASetIsAPublishedAnswerOfWhichNothingIsKept() throws {
        for name in ["set-series", "set-collection"] {
            let answer = try read(answer(name))
            XCTAssertEqual(answer.verdict, .listed)
            XCTAssertNil(answer.copy)
            guard case .failure(let error) = answer.book else { return XCTFail("A set is no book.") }
            XCTAssertEqual(PublishedComicError.outcome(of: error), .definite(status: nil, code: nil),
                           "The answer is certain: nobody asks for it again.")
        }
        XCTAssertEqual(try read(answer("set-collection-story-cover")).verdict, .unlisted)
    }

    func testASeriesCanKeepWhatIsStillToComeToItself() throws {
        XCTAssertFalse(try set("set-series") { edit(&$0, ["doc", "series"]) { $0["showUpcoming"] = false } }.showsUpcoming)
        XCTAssertTrue(try set("set-series") { edit(&$0, ["doc", "series"]) { $0["showUpcoming"] = "no" } }.showsUpcoming)
    }

    func testAnEmptySetIsStillAPage() throws {
        let set = try set("set-empty")
        XCTAssertEqual(set.title, "Moon Pirates")
        XCTAssertTrue(set.issues.isEmpty)
        XCTAssertNil(set.cover)
        XCTAssertNil(set.rating)
    }

    // MARK: Collections

    func testACollectionWithADrawnCoverHasItsLineAndItsNote() throws {
        let set = try set("set-collection")
        XCTAssertTrue(set.isCollection)
        XCTAssertEqual(set.title, "Small Weather")
        XCTAssertEqual(set.cover?.absoluteString, storage + folder + "cover-0a1b2c3d4e5f.webp")
        XCTAssertEqual(set.issueLine, "Spring 2027 · No. 3")
        XCTAssertEqual(set.note, .init(heading: "From the editor", text: "We made this one in the rain.\n\nThank you for reading."))
        XCTAssertEqual(set.issues.map(\.title), ["The Paper Bridge", "Rain on the Roof", "A Map of Sparrows"])
    }

    func testACollectionCanWearOneOfItsStoriesCovers() throws {
        let set = try set("set-collection-story-cover")
        XCTAssertEqual(set.cover, set.issues[1].cover)
        XCTAssertNil(set.about)
        XCTAssertEqual(set.note?.heading, "A note", "Only a magazine has an editor.")
        XCTAssertTrue(set.leavesNoTrace, "It opens from its link alone.")
    }

    func testANoteKeepsItsLinesAndNoMoreThanOneEmptyOne() throws {
        let set = try set("set-collection") {
            edit(&$0, ["doc", "series", "front"]) {
                $0["note"] = "  First\tline \n\n\n\nSecond   line\nThird\n\n" + String(repeating: "x", count: 900)
                $0["issueLine"] = "\n Spring \n 2027 "
                $0["wrapper"] = "scroll"
            }
        }
        let text = try XCTUnwrap(set.note?.text)
        XCTAssertTrue(text.hasPrefix("First line\n\nSecond line\nThird\n\nxxx"))
        XCTAssertLessThanOrEqual(text.count, 600)
        XCTAssertEqual(set.note?.heading, "From the editor", "An unknown wrapper is a magazine, as on the web.")
        XCTAssertEqual(set.issueLine, "Spring 2027")
    }

    // MARK: What is refused

    func testOnlyPicturesOfThisPublicationAreUsed() throws {
        let other = "pub/Z1234567890abcdefghijk/m/000000000002-a1b2c3d4e5f2.webp"
        let paths = [other, "projects/one/cover.webp", folder + "m/../secret.webp", folder + "n/two.webp", folder + "m/two.svg"]
        for path in paths {
            let set = try set("set-series") {
                editMembers(&$0) { $0[1]["cover"] = ["path": path, "w": 1080, "h": 1620] }
                edit(&$0, ["urls"]) { $0[path] = storage + path }
            }
            XCTAssertNil(set.issues[1].cover, path)
            XCTAssertEqual(set.issues.count, 4, "The issue stays, without its picture.")
            XCTAssertNotNil(set.issues[2].cover)
        }
    }

    func testAnAddressSomewhereElseIsNotAPicture() throws {
        let own = folder + "m/000000000001-a1b2c3d4e5f1.webp"
        for address in ["https://example.com/" + own, "http://bdjfmxfmhqhzvgrhbbzm.supabase.co/storage/v1/object/public/comic-assets/" + own, ""] {
            let set = try set("set-series") { edit(&$0, ["urls"]) { $0[own] = address } }
            XCTAssertNil(set.cover)
            XCTAssertNil(set.issues[0].cover)
        }
    }

    func testAnIssueWithoutALinkOrWithAnUnknownRatingIsLeftOut() throws {
        for (key, value) in [("slug", "short"), ("slug", "Mp4Issue-00000002"), ("slug", 7), ("n", 0), ("n", 101), ("n", "two"),
                             ("rating", "R")] as [(String, Any)] {
            let set = try set("set-series") { editMembers(&$0) { $0[1][key] = value } }
            XCTAssertEqual(set.issues.map(\.number), [1, 3, 4], "\(key) \(value)")
        }
        let twice = try set("set-series") { editMembers(&$0) { $0[1]["slug"] = $0[0]["slug"] } }
        XCTAssertEqual(twice.issues.map(\.number), [1, 3, 4])
    }

    func testAListLongerThanASetCanBeIsCut() throws {
        let set = try set("set-series") {
            editMembers(&$0) { members in
                let one = members[0]
                members = (0..<5_000).map { place in
                    var member = one
                    member["slug"] = "Mp4Many" + String(format: "%010d", place)
                    member["n"] = place % 100 + 1
                    return member
                }
            }
        }
        XCTAssertEqual(set.issues.count, 100)
        XCTAssertEqual(set.issues.last?.number, 100)
    }

    func testFieldsOfTheWrongTypeCountAsMissing() throws {
        let set = try set("set-series") {
            editMembers(&$0) {
                $0[0]["title"] = 5
                $0[0]["pageCount"] = "many"
                $0[0]["cover"] = "cover.webp"
                $0[0]["releaseAt"] = "soon"
                $0[1]["rating"] = nil
                $0[1]["releaseAt"] = 12
                $0.swapAt(0, 3)
            }
            edit(&$0, ["doc"]) { $0["brief"] = ["title": 1, "logline": false] }
        }
        XCTAssertEqual(set.title, "Moon Pirates", "The card has it too.")
        XCTAssertNil(set.about)
        XCTAssertEqual(set.issues.map(\.number), [1, 2, 3, 4], "In their order, whatever the list's is.")
        XCTAssertEqual(set.issues[0].title, "Issue 1")
        XCTAssertNil(set.issues[0].pages)
        XCTAssertNil(set.issues[0].cover)
        XCTAssertNil(set.issues[0].arrives)
        XCTAssertFalse(set.issues[0].isOut(at: release), "It has a time to come that nobody can read.")
        XCTAssertNil(set.issues[1].rating)
        XCTAssertNil(set.issues[1].arrives, "No release is that long ago.")
        XCTAssertTrue(set.issues[1].isOut(at: release))
    }

    func testASetWithARatingTheAppDoesNotShowStaysClosed() throws {
        XCTAssertEqual(try problem("set-series") { edit(&$0, ["publication"]) { $0["rating"] = "R" } }, .inactive)
        XCTAssertEqual(try problem("teaser-issue") { edit(&$0, ["publication"]) { $0["rating"] = "R" } }, .inactive)
    }

    func testAnAnswerForAnotherLinkIsRefused() throws {
        let data = try answer("set-series")
        let other = try XCTUnwrap(PublishedComicLink("https://comics.dreamstreamstudio.ai/c/Mp4SeriesPage0009"))
        XCTAssertThrowsError(try PublishedInstead(data, for: other)) {
            XCTAssertEqual($0 as? PublishedComicError, .unavailable)
        }
    }

    func testAnEmbeddedSetKeepsItsRules() throws {
        XCTAssertTrue(try set("set-series", link: "/embed").leavesNoTrace)
        XCTAssertEqual(try problem("set-series", link: "/embed") {
            edit(&$0, ["publication"]) { $0["allowEmbed"] = false }
        }, .inactive)
    }

    // MARK: Coming soon

    func testAnIssueBeforeItsTimeIsATeaser() throws {
        let teaser = try teaser("teaser-issue")
        XCTAssertEqual(teaser.slug, "Mp4Issue000000004")
        XCTAssertEqual(teaser.title, "Home by Moonrise")
        XCTAssertEqual(teaser.about, "The fleet turns for home.")
        XCTAssertEqual(teaser.releaseAt, release)
        XCTAssertEqual(teaser.cover?.absoluteString, storage + folder + "cover-0f1e2d3c4b5a-w1080.webp")
        XCTAssertEqual(teaser.series?.title, "Moon Pirates")
        XCTAssertEqual(teaser.series?.n, 4)
        XCTAssertFalse(teaser.leavesNoTrace)
        let answer = try read(answer("teaser-issue"))
        XCTAssertEqual(answer.verdict, .gone, "A kept copy of it goes.")
        XCTAssertNil(answer.copy)
    }

    /// What the reader gets in place of the comic, also when a kept copy goes with this answer.
    func testATeaserIsPassedOnAsOne() throws {
        let scheduled = try read(answer("teaser-issue"))
        guard case .comingSoon(let teaser)? = scheduled.instead else { return XCTFail("It is a teaser.") }
        XCTAssertEqual(teaser.slug, "Mp4Issue000000004")
        XCTAssertNil(try read(answer("series-issue")).instead)
        // A place that can only show a comic says that this is none, and not that it is gone.
        XCTAssertEqual(PublishedComicError(loading: PublishedInstead.comingSoon(teaser)), .unavailable)
    }

    func testATeaserThatStandsAloneHasNoSeriesAndNoCover() throws {
        let teaser = try teaser("teaser-alone")
        XCTAssertNil(teaser.series)
        XCTAssertNil(teaser.cover)
        XCTAssertTrue(teaser.leavesNoTrace)
    }

    func testATeaserSaysWhenOrIsNone() throws {
        let onCardOnly = try teaser("teaser-issue") { edit(&$0, ["publication"]) { $0["releaseAt"] = nil } }
        XCTAssertEqual(onCardOnly.releaseAt, release)
        XCTAssertEqual(try problem("teaser-issue") {
            edit(&$0, ["publication"]) { $0["releaseAt"] = "Friday" }
            edit(&$0, ["publication", "card"]) { $0["releaseAt"] = 5 }
        }, .unavailable)
    }

    func testATeasersCoverAndSeriesAreChecked() throws {
        let changed = try teaser("teaser-issue") {
            edit(&$0, ["publication", "card"]) { $0["coverUrl"] = "https://example.com/pub/S1234567890abcdefghijk/cover-1-w1080.webp" }
            edit(&$0, ["issueOf"]) { $0["slug"] = "short" }
        }
        XCTAssertNil(changed.cover)
        XCTAssertNil(changed.series)
    }

    // MARK: Ordinary comics

    func testAComicIsStillAComic() throws {
        for name in ["series-issue", "publication", "legacy-book", "bilingual-book"] {
            let data = try answer(name)
            XCTAssertNil(try PublishedInstead(data, for: link(data)), name)
        }
        // A comic with pages stays one, whatever else its document says.
        let odd = try answer("series-issue") { edit(&$0, ["doc"]) { $0["series"] = ["kind": "series", "members": []] } }
        XCTAssertNil(try PublishedInstead(odd, for: link(odd)))
        XCTAssertNil(try PublishedInstead(Data(#"{"teaser": tru"#.utf8), for: link(answer("series-issue"))))
    }
}
