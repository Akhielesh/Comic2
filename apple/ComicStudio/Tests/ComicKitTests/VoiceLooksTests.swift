import XCTest
@testable import ComicKit

/// When the installed voices are looked at again.
@MainActor
final class VoiceLooksTests: XCTestCase {
    /// How long each look waited, and how many there were.
    private var pauses: [Double] = []
    private var count = 0

    /// Looks that take no time. `during` runs in the middle of each, with its number, and says whether it found something.
    private func looks(_ during: @escaping @MainActor (VoiceLooks, Int) -> Bool) -> VoiceLooks {
        var looks: VoiceLooks!
        looks = VoiceLooks(wait: { self.pauses.append($0) }, look: {
            self.count += 1
            await Task.yield()
            return during(looks, self.count)
        })
        return looks
    }

    private func settle() async {
        for _ in 0..<200 { await Task.yield() }
    }

    func testWordThatComesBeforeTheLookIsAnsweredByIt() async {
        let looks = looks { _, _ in true }
        for _ in 0..<3 { looks.word() }
        await settle()
        XCTAssertEqual(count, 1)
        XCTAssertEqual(pauses, [1])
    }

    func testWordThatComesDuringALookLeadsToAnother() async {
        let looks = looks { looks, number in
            if number == 1 { looks.word() }
            return true
        }
        looks.word()
        await settle()
        XCTAssertEqual(count, 2, "the second voice came too late for the first look")
    }

    func testWordThatComesRightAfterALookLeadsToAnother() async {
        let looks = looks { _, _ in true }
        looks.word()
        await settle()
        looks.word()
        await settle()
        XCTAssertEqual(count, 2)
        XCTAssertEqual(pauses, [1, 1])
    }

    func testLooksThatFindNothingNewComeLessAndLessOften() async {
        // Looking itself brings the word, until the seventh look finds a voice.
        let looks = looks { looks, number in
            if number < 8 { looks.word() }
            return number == 7
        }
        looks.word()
        await settle()
        XCTAssertEqual(pauses, [1, 2, 4, 8, 8, 8, 8, 1])
    }
}
