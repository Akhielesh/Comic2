import Foundation
import XCTest
@testable import ComicKit

/// The words of the New comic sheet, held to the web's own files, and what the studio opens with.
final class NewComicDraftTests: XCTestCase {
    /// The web app beside this one. The two are one repository, so the test reads its source as it is now.
    private func web(_ path: String) throws -> String {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../../dreamstreamcomicstudio").standardizedFileURL
        return try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    }

    func testTheStartersAreTheWebs() throws {
        let paths = try web("services/studioPaths.ts")
        let known = try XCTUnwrap(paths.range(of: "STUDIO_PATH_STARTERS: readonly string[] = ["))
        let end = try XCTUnwrap(paths.range(of: "]", range: known.upperBound..<paths.endIndex))
        let ids = paths[known.upperBound..<end.lowerBound].components(separatedBy: ", ")
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "'")) }
        XCTAssertEqual(StoryStarter.all.map(\.id), ids)

        let words = try web("components/comicstudio/ComicCreationWorkspace.tsx")
            + web("components/comicstudio/start/StorySeeds.tsx")
        for starter in StoryStarter.all {
            XCTAssertTrue(words.contains("'" + starter.words + "'"), starter.id)
        }
        XCTAssertEqual(Set(StoryStarter.all.map(\.title)).count, ids.count, "No two rows read the same.")
    }

    func testTheLongestIdeaIsTheWebs() throws {
        XCTAssertTrue(try web("services/studioPaths.ts").contains("STUDIO_PATH_IDEA_MAX = \(NewComicDraft.longestIdea);"))
    }

    func testTheKeyboardLeavesTheStoriesInSight() {
        var draft = NewComicDraft()
        XCTAssertTrue(draft.opensWriting(sheetHeight: 748, isPhone: true))
        XCTAssertFalse(draft.opensWriting(sheetHeight: 647, isPhone: true), "An iPhone SE.")
        XCTAssertFalse(draft.opensWriting(sheetHeight: 372, isPhone: true), "Held sideways.")
        XCTAssertTrue(draft.opensWriting(sheetHeight: 620, isPhone: false), "A form sheet on an iPad.")
        draft.choose(StoryStarter.all[0])
        XCTAssertFalse(draft.opensWriting(sheetHeight: 748, isPhone: true))
    }

    func testThereIsNothingToOpenWithUntilThereIsAnIdeaOrAStarter() {
        var draft = NewComicDraft()
        XCTAssertFalse(draft.canContinue)
        draft.idea = " \n "
        XCTAssertFalse(draft.canContinue)
        draft.idea = "A fox who keeps a lighthouse"
        XCTAssertTrue(draft.canContinue)
        XCTAssertEqual(draft.path, .newComic(idea: "A fox who keeps a lighthouse"))
        draft.choose(StoryStarter.all[4])
        XCTAssertEqual(draft.path.string,
                       "/?view=dashboard&starter=paper-boat#idea=A%20fox%20who%20keeps%20a%20lighthouse")
        draft.idea = ""
        XCTAssertTrue(draft.canContinue)
        XCTAssertEqual(draft.path, .newComic(starter: "paper-boat"))
    }

    func testWithoutAConnectionTheStoryWaits() {
        var draft = NewComicDraft()
        draft.idea = "A fox who keeps a lighthouse"
        XCTAssertFalse(draft.canContinue(isOffline: true))
        XCTAssertEqual(NewComicDraft.line(isOffline: true), "You’re offline. Your story stays here until you’re back.")
        XCTAssertTrue(draft.canContinue(isOffline: false))
        XCTAssertEqual(NewComicDraft.line(isOffline: false), "Nothing is drawn until you say so.")
        XCTAssertFalse(NewComicDraft().canContinue(isOffline: false))
        XCTAssertEqual(draft.idea, "A fox who keeps a lighthouse")
    }

    /// Where each way into the studio leaves the person when it closes: true over My comics, false over the tab it was
    /// opened from.
    func testANewComicAndAComicLieOverMyComics() throws {
        let comic = try XCTUnwrap(UUID(uuidString: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"))
        let new: [StudioPath] = [
            .comics, .newComic(), .newComic(idea: "a fox"), .newComic(starter: "paper-boat"),
            .newComic(look: "DSOriginalWest001"), .newComic(preset: "noir")
        ]
        for path in new {
            XCTAssertTrue(path.beginsComic, path.string)
            XCTAssertTrue(path.isOverMyComics, path.string)
        }
        for path in [StudioPath.comic(comic), .comic(comic, task: .share)] {
            XCTAssertFalse(path.beginsComic, path.string)
            XCTAssertTrue(path.isOverMyComics, path.string)
        }
        for path in [StudioPath.home, try XCTUnwrap(StudioPath("/?view=settings"))] {
            XCTAssertFalse(path.beginsComic, path.string)
            XCTAssertFalse(path.isOverMyComics, path.string)
        }
    }

    func testAStarterIsLetGoOfByChoosingItAgain() {
        var draft = NewComicDraft()
        draft.choose(StoryStarter.all[0])
        draft.choose(StoryStarter.all[1])
        XCTAssertEqual(draft.starter, StoryStarter.all[1])
        draft.choose(StoryStarter.all[1])
        XCTAssertNil(draft.starter)
        XCTAssertFalse(draft.canContinue)
    }

    func testALongIdeaKeepsItsBeginningAndItsCharactersWhole() {
        let short = "A fox who keeps a lighthouse"
        XCTAssertEqual(NewComicDraft.limited(short), short)
        XCTAssertEqual(NewComicDraft.limited(String(repeating: "a", count: 9_000)).count, 4_000)
        // Eleven units each: the last one that would not fit whole is left out.
        let family = NewComicDraft.limited(String(repeating: "👨‍👩‍👧‍👦", count: 500))
        XCTAssertEqual(family, String(repeating: "👨‍👩‍👧‍👦", count: 363))

        var draft = NewComicDraft()
        draft.idea = NewComicDraft.limited(String(repeating: "字", count: 5_000))
        XCTAssertTrue(draft.isFull)
        XCTAssertTrue(draft.path.string.contains("#idea="), "What fits here is never dropped on the way.")
    }
}
