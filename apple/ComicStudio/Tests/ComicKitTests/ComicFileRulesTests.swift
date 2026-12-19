import Foundation
import XCTest
@testable import ComicKit

final class ComicFileRulesTests: XCTestCase {
    private let id = UUID(uuidString: "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60")!

    private struct Item: Equatable {
        let id: UUID
        let updatedAt: Date
        var title = ""
    }

    private func item(_ number: Int, at seconds: TimeInterval, _ title: String = "") -> Item {
        Item(id: UUID(uuidString: String(format: "00000000-0000-0000-0000-%012ld", number))!,
             updatedAt: Date(timeIntervalSinceReferenceDate: seconds), title: title)
    }

    // R70: local ids and saved places are kept, so the names earlier builds wrote never change.
    func testFileNamesAndTheSavedPlaceKeyAreTheOnesEarlierBuildsWrote() {
        XCTAssertEqual(ComicFileRules.folderName, "ComicStudio")
        XCTAssertEqual(ComicFileRules.pdfFolderName, "PDFs")
        XCTAssertEqual(ComicFileRules.documentName(for: id), "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.json")
        XCTAssertEqual(ComicFileRules.pdfName(for: id), "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.pdf")
        XCTAssertEqual(ComicFileRules.progressKey(for: id), "ComicStudio.lastRead.0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60")
    }

    func testOnlyAnUpperCaseUUIDRecordNamesAComic() {
        XCTAssertEqual(ComicFileRules.documentID(fromFileName: ComicFileRules.documentName(for: id)), id)
        for name in ["0f6a2c1e-4b7d-4e59-9a3b-2d8c7e1f5a60.json", "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.JSON",
                     "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.pdf", "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60",
                     "0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.json.tmp", ".json", "notes.json",
                     " 0F6A2C1E-4B7D-4E59-9A3B-2D8C7E1F5A60.json"] {
            XCTAssertNil(ComicFileRules.documentID(fromFileName: name), name)
        }
    }

    func testTheSavedPlaceStaysWithinThePages() {
        XCTAssertEqual(ComicFileRules.clampedPage(2, pageCount: 3), 2)
        XCTAssertEqual(ComicFileRules.clampedPage(3, pageCount: 3), 2)
        XCTAssertEqual(ComicFileRules.clampedPage(99, pageCount: 3), 2)
        XCTAssertEqual(ComicFileRules.clampedPage(-1, pageCount: 3), 0)
        XCTAssertEqual(ComicFileRules.clampedPage(0, pageCount: 1), 0)
        XCTAssertEqual(ComicFileRules.clampedPage(4, pageCount: 0), 0, "a comic with no pages opens at 0")
        XCTAssertEqual(ComicFileRules.clampedPage(Int.max, pageCount: Int.max), Int.max - 1)
        XCTAssertEqual(ComicFileRules.clampedPage(Int.min, pageCount: 5), 0)
        XCTAssertEqual(ComicFileRules.clampedPage(3, pageCount: -4), 0, "a damaged page count")
        XCTAssertEqual(ComicFileRules.clampedPage(3, pageCount: Int.min), 0, "a damaged page count")
    }

    func testTheShelfIsNewestFirstWithOneOrderForTies() {
        let older = item(3, at: 10), newer = item(1, at: 20), tieA = item(2, at: 15), tieB = item(4, at: 15)
        let sorted = ComicFileRules.newestFirst([older, tieB, newer, tieA], updatedAt: \.updatedAt, id: \.id)
        XCTAssertEqual(sorted, [newer, tieA, tieB, older])
        XCTAssertEqual(ComicFileRules.newestFirst([tieA, tieB], updatedAt: \.updatedAt, id: \.id),
                       ComicFileRules.newestFirst([tieB, tieA], updatedAt: \.updatedAt, id: \.id))
        XCTAssertEqual(ComicFileRules.newestFirst([Item](), updatedAt: \.updatedAt, id: \.id), [])
    }

    // Bug 9: the shelf is read off the main actor; a save or a removal made while it reads must survive the read.
    func testTheFirstReadKeepsWhatWasSavedOrRemovedWhileItRan() {
        let first = item(1, at: 10, "first"), second = item(2, at: 20, "second"), third = item(3, at: 30, "third")
        let editedSecond = Item(id: second.id, updatedAt: Date(timeIntervalSinceReferenceDate: 40), title: "edited")
        let brandNew = item(9, at: 50, "new")
        let shelf = ComicFileRules.shelfAfterLoad(
            read: [first, second, third], savedMeanwhile: [editedSecond, brandNew], removedMeanwhile: [third.id],
            updatedAt: \.updatedAt, id: \.id)
        XCTAssertEqual(shelf, [brandNew, editedSecond, first])

        let nothingMeanwhile = ComicFileRules.shelfAfterLoad(
            read: [first, third, second], savedMeanwhile: [], removedMeanwhile: [], updatedAt: \.updatedAt, id: \.id)
        XCTAssertEqual(nothingMeanwhile, [third, second, first])

        let savedThenRemoved = ComicFileRules.shelfAfterLoad(
            read: [first], savedMeanwhile: [brandNew], removedMeanwhile: [brandNew.id], updatedAt: \.updatedAt, id: \.id)
        XCTAssertEqual(savedThenRemoved, [first])
    }

    func testExportNamesAreSafeForFilesAndKeepTheTitle() {
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "After the Last Light"), "After the Last Light")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "Cats/Dogs: \"Round*2\"?"), "Cats Dogs   Round 2")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "a\\b<c>d|e"), "a b c d e")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "line\nbreak\ttab\u{7F}del\u{85}next\u{2028}end"),
                       "line break tab del next end")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "Rain 🌧️ and 👩‍🎨"), "Rain 🌧️ and 👩‍🎨",
                       "joiners and variation selectors stay")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "  ..hidden..  "), "hidden")
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: "Café — été"), "Café — été")
        for empty in ["", "   ", "...", "///", "\n\u{0}"] {
            XCTAssertEqual(ComicFileRules.exportFilename(forTitle: empty), "Untitled comic", empty.debugDescription)
        }
    }

    func testExportNamesStayUnder200BytesWithoutSplittingACharacter() {
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: String(repeating: "a", count: 300)),
                       String(repeating: "a", count: 199))
        XCTAssertEqual(ComicFileRules.exportFilename(forTitle: String(repeating: "é", count: 150)),
                       String(repeating: "é", count: 99))
        let family = "👨‍👩‍👧"
        let families = ComicFileRules.exportFilename(forTitle: String(repeating: family, count: 20))
        XCTAssertLessThan(families.utf8.count, 200)
        XCTAssertEqual(families, String(repeating: family, count: 199 / family.utf8.count))
        // A cut that would end on a space or a dot drops it, so the name never ends that way.
        let cutAtSpace = ComicFileRules.exportFilename(forTitle: String(repeating: "a", count: 198) + " bc")
        XCTAssertEqual(cutAtSpace, String(repeating: "a", count: 198))
        let cutAtDot = ComicFileRules.exportFilename(forTitle: String(repeating: "a", count: 198) + ".bc")
        XCTAssertEqual(cutAtDot, String(repeating: "a", count: 198))
    }
}
