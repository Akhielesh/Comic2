import XCTest
@testable import ComicKit

final class DictationTests: XCTestCase {
    private let start = Date(timeIntervalSinceReferenceDate: 0)

    private func at(_ seconds: Double) -> Date { start.addingTimeInterval(seconds) }

    private func listening(_ words: String? = nil) -> DictationTake {
        var take = DictationTake(asked: start)
        take.microphoneOpened(at: at(1))
        if let words { XCTAssertEqual(take.heard(words, at: at(2)), .goOn) }
        return take
    }

    /// The answer once the recogniser had its time for the last words.
    private func answer(_ take: DictationTake, to ending: DictationTake.Ending) -> DictationAnswer? {
        var take = take
        var step = take.end(ending)
        if step == .awaitLastWords { step = take.lastWordsCame() }
        guard case .answer(let answer) = step else { return nil }
        XCTAssertEqual(take.end(.done), .goOn, "A take answers once.")
        XCTAssertEqual(take.lastWordsCame(), .goOn)
        return answer
    }

    // MARK: What ends a take

    func testWhatWasHeardIsHandedOverUnlessThePersonOrThePageLetGoOfIt() {
        let take = listening("A fox paints the moon")
        for ending in DictationTake.Ending.allCases {
            let expected: DictationAnswer
            switch ending {
            case .cancelled, .abandoned: expected = .cancelled
            case .refused: expected = .denied
            case .unsupported, .noMicrophone: expected = .unavailable
            default: expected = .words("A fox paints the moon")
            }
            XCTAssertEqual(answer(take, to: ending), expected, "\(ending)")
        }
    }

    func testWithNothingHeardOnlyWhatThePersonDidIsAnsweredAloud() {
        let take = listening()
        for ending in [DictationTake.Ending.done, .quiet, .timeUp] {
            XCTAssertEqual(answer(take, to: ending), .nothingHeard, "\(ending)")
        }
        for ending in [DictationTake.Ending.closed, .background, .interrupted, .inputLost, .cancelled, .abandoned] {
            XCTAssertEqual(answer(take, to: ending), .cancelled, "\(ending) is never shown as an error.")
            XCTAssertNil(ending.notice)
        }
        for ending in [DictationTake.Ending.microphoneBusy, .turnedOff] {
            XCTAssertEqual(answer(take, to: ending), .cancelled, "\(ending) is said by the app, and the mic stays.")
            XCTAssertNotNil(ending.notice)
        }
        XCTAssertEqual(answer(take, to: .recognitionFailed), .unavailable)
    }

    func testTheEarSaysHowLongQuietMayLast() {
        var take = DictationTake(asked: start, longestQuiet: 600)
        take.microphoneOpened(at: start)
        XCTAssertNil(take.timesUp(at: at(284)))
        XCTAssertEqual(take.timesUp(at: at(285)), .timeUp, "The whole take keeps its own limit.")
    }

    func testBeforeTheMicrophoneIsOpenThereIsNothingToWaitFor() {
        var take = DictationTake(asked: start)
        XCTAssertEqual(take.end(.closed), .answer(.cancelled))
        take = DictationTake(asked: start)
        XCTAssertEqual(take.end(.refused), .answer(.denied))
        take.microphoneOpened(at: at(1))
        XCTAssertFalse(take.isListening, "A take that is over does not begin again.")
    }

    func testTheLastWordsStillCount() {
        var take = listening("A fox paints")
        XCTAssertEqual(take.end(.done), .awaitLastWords)
        XCTAssertFalse(take.isListening)
        XCTAssertEqual(take.end(.done), .goOn, "A second tap changes nothing.")
        XCTAssertEqual(take.heard("A fox paints the moon.", at: at(3)), .goOn)
        XCTAssertEqual(take.recognitionEnded(at: at(3)), .answer(.words("A fox paints the moon.")))
    }

    func testTheBackgroundDoesNotWaitForTheLastWords() {
        var take = listening("A fox paints")
        XCTAssertEqual(take.end(.background), .answer(.words("A fox paints")))
        take = listening("A fox paints")
        XCTAssertEqual(take.end(.done), .awaitLastWords)
        XCTAssertEqual(take.end(.background), .answer(.words("A fox paints")))
        take = listening("A fox paints")
        XCTAssertEqual(take.end(.done), .awaitLastWords)
        XCTAssertEqual(take.end(.abandoned), .answer(.cancelled), "The page is gone.")
    }

    // MARK: Time

    func testATakeEndsBeforeThePageGivesUp() {
        var take = listening()
        for second in stride(from: 2.0, through: 280, by: 10) { _ = take.heard("Word \(second)", at: at(second)) }
        XCTAssertNil(take.timesUp(at: at(284)))
        XCTAssertEqual(take.timesUp(at: at(285)), .timeUp)
        XCTAssertLessThan(DictationTake.longest + DictationTake.patience, 300)
        XCTAssertEqual(take.wait(from: at(280)), 5, accuracy: 0.001)
        _ = take.end(.timeUp)
        XCTAssertNil(take.timesUp(at: at(286)), "It is ending already.")
    }

    func testTheTimeForPermissionCounts() {
        let take = DictationTake(asked: start)
        XCTAssertNil(take.timesUp(at: at(60)), "The system's questions may take a while.")
        XCTAssertEqual(take.timesUp(at: at(290)), .timeUp)
    }

    func testALongSilenceEndsATake() {
        var take = listening()
        XCTAssertNil(take.timesUp(at: at(30)))
        XCTAssertEqual(take.timesUp(at: at(31)), .quiet)
        _ = take.heard("A fox", at: at(20))
        XCTAssertNil(take.timesUp(at: at(49)))
        XCTAssertEqual(take.wait(from: at(20)), 30, accuracy: 0.001)
        _ = take.heard("A fox", at: at(40))
        XCTAssertEqual(take.timesUp(at: at(50)), .quiet, "The same words again are not new ones.")
    }

    func testATakeEndsWithAsMuchAsThePageTakes() {
        var take = listening()
        let long = String(repeating: "moon ", count: 900)
        XCTAssertEqual(take.heard(long, at: at(2)), .awaitLastWords)
        guard case .answer(.words(let words)) = take.lastWordsCame() else { return XCTFail("The words are handed over.") }
        XCTAssertLessThanOrEqual(words.utf16.count, DictationWords.most)
        XCTAssertTrue(words.hasSuffix("moon"))
    }

    // MARK: The recogniser

    func testARecogniserThatEndsByItselfIsStartedAgain() {
        var take = listening("A fox paints the moon")
        XCTAssertEqual(take.recognitionEnded(at: at(2.1)), .goOn)
        XCTAssertEqual(take.heard("Then it sleeps", at: at(4)), .goOn)
        XCTAssertEqual(take.words.text, "A fox paints the moon Then it sleeps")
        XCTAssertEqual(take.recognitionEnded(at: at(9)), .goOn, "It went on for a while, so it runs.")
        XCTAssertEqual(take.recognitionEnded(at: at(15)), .goOn)
    }

    func testARecogniserThatNeverRunsIsGivenUp() {
        var take = listening()
        XCTAssertEqual(take.recognitionEnded(at: at(1.2)), .goOn)
        XCTAssertEqual(take.recognitionEnded(at: at(1.4)), .answer(.unavailable))
        take = listening("A fox")
        XCTAssertEqual(take.recognitionEnded(at: at(5)), .goOn)
        XCTAssertEqual(take.recognitionEnded(at: at(5.1)), .goOn)
        XCTAssertEqual(take.recognitionEnded(at: at(5.2)), .answer(.words("A fox")))
    }

    func testAnotherLanguageKeepsTheWords() {
        var take = listening("A fox")
        take.recognitionChanged(at: at(3))
        XCTAssertEqual(take.heard("Un zorro", at: at(3.2)), .goOn)
        XCTAssertEqual(take.words.text, "A fox Un zorro")
    }

    // MARK: The words

    private func heard(_ results: [(String, Double)], endsUtterance: Set<Int> = []) -> String {
        var words = DictationWords()
        for (index, result) in results.enumerated() {
            words.hear(result.0, at: at(result.1), endsUtterance: endsUtterance.contains(index))
        }
        return words.text
    }

    func testAResultReplacesTheOneBefore() {
        XCTAssertEqual(heard([("a", 0), ("A fox", 0.2), ("A fax pains", 0.4), ("A fox paints the moon.", 0.7)]),
                       "A fox paints the moon.")
        XCTAssertEqual(heard([("A fox paints", 0), ("A fox paints. Then it sleeps", 6)]), "A fox paints. Then it sleeps",
                       "A recogniser that keeps all of it is not doubled.")
        XCTAssertEqual(heard([("A fox", 0), ("", 1)]), "A fox", "An empty result takes nothing back.")
        XCTAssertEqual(heard([("Sheep", 0), ("Ship.", 1.5)]), "Ship.", "One word heard anew is a correction.")
    }

    func testAResultThatStartsOverKeepsWhatCameBefore() {
        XCTAssertEqual(heard([("A fox paints the moon", 0), ("Then", 2), ("Then it sleeps", 2.3)]),
                       "A fox paints the moon Then it sleeps")
        XCTAssertEqual(heard([("A fox paints the moon", 0), ("Then", 0.2)]), "A fox paints the moon Then",
                       "Also at once, when far fewer words are left.")
        XCTAssertEqual(heard([("A fox paints the moon", 0), ("Then it sleeps", 2),
                              ("A fox paints the moon. Then it sleeps.", 3)]),
                       "A fox paints the moon. Then it sleeps.", "Whole again at the end, it is not there twice.")
        XCTAssertEqual(heard([("Yes", 0), ("No", 0.3)], endsUtterance: [0]), "Yes No")
        XCTAssertEqual(heard([("Yes", 0), ("No", 0.3)]), "No", "In the middle of speaking it is a correction.")
        XCTAssertEqual(heard([("The fox", 0), ("The", 0.4), ("The dog", 0.6)], endsUtterance: [0]), "The fox The dog",
                       "Two short sentences may begin alike.")
        XCTAssertEqual(heard([("The fox", 0), ("The", 2), ("The dog", 2.2)]), "The fox The dog")
        XCTAssertEqual(heard([("The fox", 0), ("The", 0.3), ("The dog", 0.5)]), "The dog")
        XCTAssertEqual(heard([("Ice cream", 0), ("Icecream.", 2)]), "Icecream.", "Two words heard anew as one.")
    }

    func testScriptsWithoutSpaces() {
        XCTAssertEqual(heard([("きつね", 0), ("きつねが月を", 0.3), ("きつねが月を描く。", 2)]), "きつねが月を描く。")
        XCTAssertEqual(heard([("きつねが月を描く。", 0), ("そして眠る", 2)]), "きつねが月を描く。そして眠る")
        XCTAssertEqual(DictationWords.joined("狐狸画月亮", "Moon"), "狐狸画月亮 Moon")
    }

    func testTheWordsAreCutAtTheEndOfAWord() {
        XCTAssertEqual(DictationWords.cut("A fox paints", to: 12), "A fox paints")
        XCTAssertEqual(DictationWords.cut("A fox paints", to: 11), "A fox")
        XCTAssertEqual(DictationWords.cut("A fox paints", to: 5), "A fox", "The word that just fits stays.")
        XCTAssertEqual(DictationWords.cut("A fox paints", to: 6), "A fox")
        let japanese = String(repeating: "月", count: 5_000)
        XCTAssertEqual(DictationWords.cut(japanese, to: 4_000).count, 4_000, "Without spaces, at any character.")
        let emoji = String(repeating: "🦊", count: 3)
        XCTAssertEqual(DictationWords.cut(emoji, to: 5), "🦊🦊", "Counted as the page counts, and no character is split.")
        var words = DictationWords()
        words.hear("  A fox\n paints\u{00A0}the  moon ", at: start)
        XCTAssertEqual(words.handedOver(), "A fox paints the moon")
    }

    // MARK: The language

    private let supported = ["ar-SA", "de-DE", "en-AU", "en-GB", "en-US", "es-419", "es-ES", "es-MX", "fr-CA", "fr-FR",
                             "nb-NO", "pt-BR", "pt-PT", "yue-CN", "zh-CN", "zh-HK", "zh-TW"]

    func testThePersonsOwnLanguagesInTheirOrder() {
        func candidates(_ preferred: [String], asked: String? = nil) -> [String] {
            DictationLanguage.candidates(asked: asked, preferred: preferred, supported: supported)
        }
        XCTAssertEqual(candidates(["en-GB", "fr-FR", "en-US"]), ["en-GB", "fr-FR", "en-US"])
        XCTAssertEqual(candidates(["en", "pt", "es"]), ["en-US", "pt-BR", "es-ES"])
        XCTAssertEqual(candidates(["en-DE", "de-DE"]), ["en-GB", "de-DE"])
        XCTAssertEqual(candidates(["es-AR", "es-MX", "pt-AO"]), ["es-419", "es-MX", "pt-PT"])
        XCTAssertEqual(candidates(["zh-Hant-TW", "zh-Hans-US", "zh-Hant-HK"]), ["zh-TW", "zh-CN", "zh-HK"])
        XCTAssertEqual(candidates(["yue-Hant-HK", "ar", "no", "fr-BE"]), ["yue-CN", "ar-SA", "nb-NO", "fr-FR"])
        XCTAssertEqual(candidates(["en-GB@rg=dezzzz", "is-IS", ""]), ["en-GB"])
        XCTAssertEqual(candidates(["en-GB"], asked: "fr"), ["fr-FR", "en-GB"])
        XCTAssertEqual(DictationLanguage.match(for: "en-US", in: ["en_GB", "en_US"]), "en_US", "In the system's spelling.")
    }

    func testTheLanguageATakeStartsWith() {
        func first(asked: String? = nil, last: String? = nil, _ running: [String]) -> String? {
            DictationLanguage.first(asked: asked, last: last, running: running, supported: supported)
        }
        XCTAssertEqual(first(["en-GB", "fr-FR"]), "en-GB")
        XCTAssertEqual(first(last: "fr-FR", ["en-GB", "fr-FR"]), "fr-FR")
        XCTAssertEqual(first(last: "es-ES", ["en-GB", "fr-FR"]), "en-GB", "No longer one of the person's.")
        XCTAssertEqual(first(asked: "fr", last: "en-GB", ["fr-FR", "en-GB"]), "fr-FR")
        XCTAssertNil(first(asked: "fr", last: "en-GB", ["en-GB"]), "Another language would write down nonsense.")
        XCTAssertNil(first([]))
    }

    func testALanguageIsNamedAsShortAsItIsClear() {
        let languages = ["en-GB", "fr-FR", "fr-CA", "yue-CN"]
        XCTAssertEqual(languages.map { DictationLanguage.name(of: $0, among: languages) },
                       ["English", "French (France)", "French (Canada)", "Cantonese"])
    }

    // MARK: The level

    func testTheLevelGoesFromAQuietRoomToAClearVoice() {
        XCTAssertEqual(DictationLevel.level(power: 0), 0)
        XCTAssertEqual(DictationLevel.level(power: .nan), 0)
        XCTAssertEqual(DictationLevel.level(power: 1e-7), 0)
        XCTAssertEqual(DictationLevel.level(power: 1), 1)
        XCTAssertEqual(DictationLevel.level(power: pow(10, -3.7)), 0.5, accuracy: 0.001)
        XCTAssertEqual(DictationLevel.shown(0.2, after: 1), 0.7, accuracy: 0.001)
        XCTAssertEqual(DictationLevel.shown(0.9, after: 0.5), 0.9)
    }
}
