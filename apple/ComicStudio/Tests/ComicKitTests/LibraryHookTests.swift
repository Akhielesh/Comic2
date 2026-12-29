import ComicKit
import XCTest

final class LibraryHookTests: XCTestCase {
    private func hook(_ summary: String) -> String { LibrarySamples.comic(1, summary: summary).hook }

    func testEveryOriginalOpensWithOneWholeSentence() {
        for comic in StudioOriginals.firstLaunch {
            XCTAssertTrue(comic.summary.hasPrefix(comic.hook), comic.title)
            XCTAssertTrue(comic.hook.hasSuffix("."), comic.hook)
            XCTAssertTrue((40...145).contains(comic.hook.count), "\(comic.title): \(comic.hook.count)")
            XCTAssertFalse(comic.hook.dropLast().contains(". "), comic.hook)
        }
        XCTAssertEqual(StudioOriginals.firstLaunch[1].hook, "Kamali has one day to mend a festival hanging.")
    }

    func testAShortFormDoesNotEndASentence() {
        XCTAssertEqual(hook("Dr. Vale opens the lighthouse at dawn. Then the sea answers."),
                       "Dr. Vale opens the lighthouse at dawn.")
        XCTAssertEqual(hook("The last tram, No. 5, never came. Then No. 9 did."), "The last tram, No. 5, never came.")
        XCTAssertEqual(hook("Everyone in the town says no. Kamali goes anyway."), "Everyone in the town says no.")
        XCTAssertEqual(hook("The ferry leaves at 9 a.m. sharp. Nobody told the ferry."), "The ferry leaves at 9 a.m. sharp.")
        XCTAssertEqual(hook("Every hat is sold by J. R. Finch and his cat. The cat decides."),
                       "Every hat is sold by J. R. Finch and his cat.")
        XCTAssertEqual(hook("At 9 a.m. Mrs. Ode unlocks the museum. Room four is gone."),
                       "At 9 a.m. Mrs. Ode unlocks the museum.")
    }

    func testAVeryShortSentenceBringsTheNextOne() {
        XCTAssertEqual(hook("Rain. Mira opens the umbrella shop anyway. No one comes."),
                       "Rain. Mira opens the umbrella shop anyway.")
        XCTAssertEqual(hook("“Stop!” cries the baker’s youngest. The bread keeps walking."),
                       "“Stop!” cries the baker’s youngest.")
        XCTAssertEqual(hook("Rain."), "Rain.")
        XCTAssertEqual(hook(""), "")
    }

    func testWithoutAFullStopItIsAllOfItOrCutAtAWord() {
        XCTAssertEqual(hook("A tortoise,\n a train   and a very late letter"), "A tortoise, a train and a very late letter")
        let long = hook(String(repeating: "one lantern, ", count: 30))
        XCTAssertLessThanOrEqual(long.count, 160)
        XCTAssertTrue(long.hasSuffix(" lantern, one…"), long)
        let joined = hook(String(repeating: "灯", count: 200))
        XCTAssertEqual(joined.count, 160, "Where words have no spaces it ends anywhere.")
        XCTAssertTrue(joined.hasSuffix("灯…"))
    }

    func testOtherLanguages() {
        XCTAssertEqual(hook("雨の夜、少女は駅前の小さな本屋に黄色い傘を忘れてしまった。翌朝、傘は家に届いていた。"),
                       "雨の夜、少女は駅前の小さな本屋に黄色い傘を忘れてしまった。")
        XCTAssertEqual(hook("कमली के पास त्योहार की चादर ठीक करने के लिए एक दिन है। छह तोते वहीं हैं।"),
                       "कमली के पास त्योहार की चादर ठीक करने के लिए एक दिन है।")
        XCTAssertEqual(hook("هل يعود القطار الأخير إلى المدينة القديمة؟ لا أحد يعرف."),
                       "هل يعود القطار الأخير إلى المدينة القديمة؟")
    }
}
