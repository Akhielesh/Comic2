import XCTest
@testable import ComicKit

/// The names of files that come out of the Studio.
final class StudioFileNameTests: XCTestCase {
    private func clean(_ name: String, _ mimeType: String? = nil) -> String {
        StudioFileName.clean(name, mimeType: mimeType)
    }

    func testAnOrdinaryNameStaysAsItIs() {
        XCTAssertEqual(clean("the-lantern-thief-te.pdf", "application/pdf"), "the-lantern-thief-te.pdf")
        XCTAssertEqual(clean("The Fox Who Borrowed Tomorrow.PDF"), "The Fox Who Borrowed Tomorrow.PDF")
        XCTAssertEqual(clean("Zoë’s café, page 2 🦊.png", "image/png"), "Zoë’s café, page 2 🦊.png")
        XCTAssertEqual(clean("Mr. Fox.pdf", "application/pdf"), "Mr. Fox.pdf")
        XCTAssertEqual(clean("table.csv", "text/csv"), "table.csv", "An extension of its own stays.")
    }

    func testLettersMadeOfSeveralPartsStayWhole() {
        // A family joined by zero-width joiners, and a conjunct held apart by a non-joiner.
        XCTAssertEqual(clean("👩‍👩‍👧 book.pdf"), "👩‍👩‍👧 book.pdf")
        XCTAssertEqual(clean("क्‌ष कहानी.pdf"), "क्‌ष कहानी.pdf")
    }

    func testWhatAPathCannotHoldGoes() {
        XCTAssertEqual(clean("Day/Night\\Dawn: a story.pdf"), "DayNightDawn a story.pdf")
        XCTAssertEqual(clean("../../Library/Preferences.pdf"), "LibraryPreferences.pdf")
        XCTAssertEqual(clean("...hidden.zip"), "hidden.zip")
        XCTAssertEqual(clean(" . .hidden.zip "), "hidden.zip")
        XCTAssertEqual(clean("one\ntwo\u{0}\u{7}\tthree\u{2028}.txt"), "onetwothree.txt")
        XCTAssertEqual(clean("  a book  .pdf"), "a book.pdf")
        XCTAssertEqual(clean("To be continued...", "application/pdf"), "To be continued.pdf")
    }

    /// U+202E would show "bookgnp.html" as "booklmth.png".
    func testANameCannotShowAnotherExtensionThanItHas() {
        XCTAssertEqual(clean("book\u{202E}gnp.html"), "bookgnp.html")
        XCTAssertEqual(clean("book\u{2066}\u{2069}.html"), "book.html")
    }

    func testAMissingExtensionComesFromTheKind() {
        XCTAssertEqual(clean("My comic", "application/pdf"), "My comic.pdf")
        XCTAssertEqual(clean("My comic", "TEXT/HTML; charset=utf-8"), "My comic.html")
        XCTAssertEqual(clean("My comic", "image/jpeg"), "My comic.jpg")
        XCTAssertEqual(clean("My comic", "video/webm;codecs=vp9"), "My comic.webm")
        XCTAssertEqual(clean("Reminder", "text/calendar"), "Reminder.ics")
        XCTAssertEqual(clean("My comic", "application/octet-stream"), "My comic")
        XCTAssertEqual(clean("My comic"), "My comic")
        XCTAssertEqual(clean("The Harbour, Vol.2", "application/pdf"), "The Harbour, Vol.2.pdf",
                       "A number is no extension.")
        XCTAssertEqual(clean("Chapter 1. The Harbour", "application/zip"), "Chapter 1. The Harbour.zip")
    }

    func testAFileWithoutANameIsAComic() {
        XCTAssertEqual(clean("", "application/pdf"), "comic.pdf")
        XCTAssertEqual(clean("Unknown", "image/gif"), "comic.gif")
        XCTAssertEqual(clean("unknown.pdf", "application/pdf"), "comic.pdf")
        XCTAssertEqual(clean(".pdf", "application/pdf"), "comic.pdf", "A comic without a title gives only an extension.")
        XCTAssertEqual(clean(" / ", nil), "comic")
        XCTAssertEqual(clean("The Unknown.pdf"), "The Unknown.pdf")
    }

    func testALongNameIsCutAndKeepsItsExtension() {
        let long = clean(String(repeating: "a", count: 300) + ".pdf", "application/pdf")
        XCTAssertEqual(long, String(repeating: "a", count: 80) + ".pdf")
        XCTAssertEqual(clean(String(repeating: "a", count: 79) + "  tail.pdf"), String(repeating: "a", count: 79) + ".pdf",
                       "No space is left where it was cut.")
    }

    /// 80 letters can be over the 255 bytes a file system gives a name, and the file could then not be saved.
    func testALongNameInAnyScriptFitsTheFileSystem() {
        for letter in ["क्षि", "각", "é", "👩‍👩‍👧‍👦", "漢"] {
            let name = clean(String(repeating: letter, count: 300) + ".webm")
            XCTAssertLessThanOrEqual(name.decomposedStringWithCanonicalMapping.utf8.count, 255, letter)
            XCTAssertTrue(name.hasSuffix(".webm"), letter)
            let stem = String(name.dropLast(5))
            XCTAssertFalse(stem.isEmpty, letter)
            XCTAssertTrue(stem.allSatisfy { String($0) == letter }, "\(letter) is never cut in two.")
        }
    }
}
