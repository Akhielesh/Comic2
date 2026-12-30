import Foundation
import XCTest
@testable import ComicKit

/// Read to me as a state machine (EXPERIENCE § 5.9). The book: a cover with two lines, page 1 with two, page 2 with no
/// words, page 3 with one, so the lines are 0–1, 2–3, none, 4.
final class NarrationQueueTests: XCTestCase {
    private typealias Script = NarrationScript
    private typealias Command = NarrationQueue.Command

    private let noon = Date(timeIntervalSince1970: 1_000_000)
    private let breath = NarrationQueue.breath, rest = NarrationQueue.rest, settle = NarrationQueue.settle

    private func words(_ key: String, _ text: String, language: String = "en", clip: String? = nil,
                       kind: NarrationLineKind = .speech) -> Script.SourceLine {
        Script.SourceLine(key: key, text: text, language: language, clip: clip.flatMap { URL(string: "https://example.com/\($0)") },
                          kind: kind)
    }

    private func book(edition: String = "en", skipsSoundEffects: Bool = false, clips: Bool = false) -> Script {
        let hindi = edition == "hi"
        return Script(edition: edition, pages: [
            .init(id: "cover", lines: [words("title", hindi ? "लालटेन" : "The Lantern", language: edition, clip: clips ? "a.wav" : nil, kind: .title),
                                       words("tagline", "A light in the rain.", kind: .tagline)]),
            .init(id: "p1", lines: [words("l1", hindi ? "रुको" : "Wait.", language: edition),
                                    words("l2", "KRAK", kind: .sfx)]),
            .init(id: "p2", lines: []),
            .init(id: "p3", lines: [words("l3", hindi ? "घर" : "Home.", language: edition)])
        ], skipsSoundEffects: skipsSoundEffects)
    }

    /// The token of the last command that waits for an answer.
    private func token(_ commands: [Command], file: StaticString = #filePath, line: UInt = #line) -> Int {
        for command in commands.reversed() {
            switch command {
            case .speak(_, let token), .wait(_, let token): return token
            default: continue
            }
        }
        XCTFail("Nothing to answer in \(commands)", file: file, line: line)
        return -1
    }

    /// What a person hears and sees: tokens left out.
    private func summary(_ commands: [Command]) -> [String] {
        commands.compactMap { command in
            switch command {
            case .turn(let page): return "turn \(page)"
            case .prepare: return nil
            case .speak(let line, _): return "speak \(line)"
            case .wait(let seconds, _): return "wait \(seconds)"
            case .hold: return "hold"
            case .resume: return "resume"
            case .silence: return "silence"
            case .rate(let speed): return "rate \(speed.rawValue)"
            case .report(let problem): return "report \(problem.title)"
            case .finish: return "finish"
            case .stop: return "stop"
            }
        }
    }

    /// Answers every command until the queue asks for nothing more; the whole reading as a person would hear it.
    private func read(_ queue: inout NarrationQueue, from first: [Command], now: Date? = nil) -> [String] {
        var heard = summary(first)
        var commands = first
        for _ in 0..<100 {
            guard queue.isPlaying, commands.contains(where: {
                switch $0 { case .speak, .wait: return true; default: return false }
            }) else { break }
            let answer = token(commands)
            if case .speak = commands.last {
                commands = queue.lineFinished(answer, now: now ?? noon)
            } else {
                commands = queue.waitFinished(answer, now: now ?? noon)
            }
            heard += summary(commands)
        }
        return heard
    }

    // MARK: The whole book

    func testTheWholeBookPlaysAndTurnsItsOwnPages() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        XCTAssertEqual(first, [.prepare([0, 1, 2]), .speak(line: 0, token: 1)])
        XCTAssertEqual(read(&queue, from: first), [
            "speak 0", "speak 1", "wait \(breath)", "turn 1", "wait \(settle)", "speak 2", "speak 3",
            "wait \(breath)", "turn 2", "wait \(rest)", "turn 3", "wait \(settle)", "speak 4",
            "wait \(breath)", "finish"
        ])
        XCTAssertEqual(queue.status, .idle)
        XCTAssertNil(queue.line)
    }

    func testItStartsOnThePageShown() {
        var queue = NarrationQueue()
        XCTAssertEqual(summary(queue.start(book(), page: 1)), ["speak 2"])
        XCTAssertEqual(queue.line?.text, "Wait.")
        XCTAssertEqual(queue.progress.line, 3)
        XCTAssertEqual(queue.progress.count, 5)
    }

    func testAPageWithNoWordsRestsAndThenTurns() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 2)
        XCTAssertEqual(summary(first), ["wait \(rest)"])
        XCTAssertNil(queue.line)
        XCTAssertEqual(queue.progress.line, 4, "the lines before the page are read")
        XCTAssertEqual(first.first, .prepare([4]), "its next line is made ready while the page rests")
        XCTAssertEqual(summary(queue.waitFinished(token(first), now: noon)), ["turn 3", "wait \(settle)"])
    }

    func testWhenNothingIsLeftToReadItStartsFromTheBeginning() {
        let script = Script(edition: "en", pages: [.init(id: "a", lines: []), .init(id: "b", lines: [words("l", "Hello.")]),
                                                   .init(id: "c", lines: [])])
        var queue = NarrationQueue()
        XCTAssertEqual(summary(queue.start(script, page: 2)), ["turn 1", "wait \(settle)"])
        XCTAssertEqual(queue.line?.text, "Hello.")
    }

    func testABookWithNoWordsDoesNotStart() {
        var queue = NarrationQueue()
        XCTAssertEqual(queue.start(Script(edition: "en", pages: [.init(id: "a", lines: [])]), page: 0), [])
        XCTAssertEqual(queue.start(book(), page: 9), [])
        XCTAssertEqual(queue.status, .idle)
    }

    func testPagesWithNoWordsAtTheEndAreShownBeforeItFinishes() {
        let script = Script(edition: "en", pages: [.init(id: "a", lines: [words("l", "The end.")]), .init(id: "b", lines: [])])
        var queue = NarrationQueue()
        let first = queue.start(script, page: 0)
        XCTAssertEqual(read(&queue, from: first), ["speak 0", "wait \(breath)", "turn 1", "wait \(rest)", "finish"])
    }

    // MARK: Pausing

    func testPlayGoesOnWithTheLineThatWasPaused() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        XCTAssertEqual(queue.pause(), [.hold])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.pause(), [], "pausing twice does nothing more")
        XCTAssertEqual(queue.lineFinished(token(first), now: noon), [], "a finish that crosses the pause changes nothing")
        XCTAssertEqual(queue.play(), [.resume])
        XCTAssertEqual(queue.play(), [])
        XCTAssertEqual(summary(queue.lineFinished(token(first), now: noon)), ["speak 1"])
    }

    func testPausingInTheBreathGoesOnWithTheNextPage() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.nextLine()
        let speak = queue.previousLine() + queue.nextLine()
        let wait = queue.lineFinished(token(speak), now: noon)
        XCTAssertEqual(summary(wait), ["wait \(breath)"])
        XCTAssertEqual(summary(queue.pause()), ["silence"])
        XCTAssertEqual(queue.waitFinished(token(wait), now: noon), [], "the wait it cancelled is not answered")
        XCTAssertEqual(summary(queue.play()), ["turn 1", "wait \(settle)"])
    }

    func testPausingOnAPageWithNoWordsRestsThereAgain() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 2)
        XCTAssertEqual(summary(queue.pause()), ["silence"])
        XCTAssertEqual(summary(queue.play()), ["wait \(rest)"])
    }

    // MARK: Interruptions, headphones and sheets

    func testACallPausesAndTheSystemSaysWhetherToGoOn() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        XCTAssertEqual(queue.pause(.interruption), [.hold])
        XCTAssertEqual(queue.release(.interruption, goesOn: true), [.resume])

        XCTAssertEqual(queue.pause(.interruption), [.hold])
        XCTAssertEqual(queue.release(.interruption, goesOn: false), [])
        XCTAssertEqual(queue.status, .paused, "it waits for the person")
        XCTAssertEqual(queue.play(), [.resume])
    }

    func testACallDoesNotStartAReadingThePersonPaused() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause()
        XCTAssertEqual(queue.pause(.interruption), [])
        XCTAssertEqual(queue.release(.interruption, goesOn: true), [])
        XCTAssertEqual(queue.status, .paused)
    }

    func testHeadphonesPulledOutDuringACallKeepItQuiet() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause(.interruption)
        XCTAssertEqual(queue.pause(.outputLost), [])
        XCTAssertEqual(queue.release(.interruption, goesOn: true), [], "never out loud after the headphones are gone")
        XCTAssertEqual(queue.play(), [.resume])
    }

    func testASheetOverThePagesPausesUntilItCloses() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        XCTAssertEqual(queue.pause(.covered), [.hold])
        XCTAssertEqual(queue.release(.covered), [.resume])
        XCTAssertEqual(queue.release(.covered), [], "a hold ends once")
    }

    func testAPageChosenInASheetIsReadWhenTheSheetCloses() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause(.covered)
        XCTAssertEqual(summary(queue.pageShown(3)), ["silence"])
        XCTAssertEqual(summary(queue.release(.covered)), ["speak 4"])
    }

    func testTheAudioServiceRestartingWaitsOnTheLine() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        XCTAssertEqual(queue.audioLost(), [.silence])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(summary(queue.play()), ["speak 2"], "the line is read again from its start")
    }

    // MARK: Moving

    func testNextAndPreviousLineCrossPages() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        XCTAssertEqual(summary(queue.nextLine()), ["silence", "speak 3"])
        XCTAssertEqual(summary(queue.nextLine()), ["silence", "turn 3", "wait \(settle)"], "the page with no words is passed over")
        XCTAssertEqual(summary(queue.previousLine()), ["silence", "turn 1", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p1:l2")
    }

    func testPreviousOnTheFirstLineReadsItAgain() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        XCTAssertEqual(summary(queue.previousLine()), ["silence", "speak 0"])
    }

    func testNextOnTheLastLineEndsTheBookOnlyWhileItPlays() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 3)
        _ = queue.pause()
        XCTAssertEqual(queue.nextLine(), [])
        XCTAssertEqual(queue.status, .paused)
        _ = queue.play()
        XCTAssertEqual(queue.nextLine(), [.finish])
        XCTAssertEqual(queue.status, .idle)
    }

    func testMovingWhilePausedStaysPaused() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause()
        XCTAssertEqual(summary(queue.nextLine()), ["silence"])
        XCTAssertEqual(summary(queue.nextLine()), ["silence", "turn 1"])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(summary(queue.play()), ["speak 2"], "the line starts from its beginning, on the page already shown")
    }

    func testNextAndPreviousPageStopAtEveryPage() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        XCTAssertFalse(queue.canGoToPreviousPage)
        XCTAssertEqual(summary(queue.nextPage()), ["silence", "turn 1", "wait \(settle)"])
        XCTAssertEqual(summary(queue.nextPage()), ["silence", "turn 2", "wait \(rest)"])
        XCTAssertEqual(summary(queue.nextPage()), ["silence", "turn 3", "wait \(settle)"])
        XCTAssertFalse(queue.canGoToNextPage)
        XCTAssertEqual(summary(queue.previousPage()), ["silence", "turn 2", "wait \(rest)"])
        XCTAssertTrue(queue.canGoToPreviousPage && queue.canGoToNextPage)
    }

    func testPageSkipsCountFromThePageShownWhileTheReadingWaitsAtItsEnd() {
        // Both wait on page 1's first line while page 0 still shows.
        var asleep = NarrationQueue()
        let first = asleep.start(book(), page: 0)
        asleep.setSleep(.endOfPage, now: noon)
        _ = read(&asleep, from: first)
        var paused = NarrationQueue()
        let line = paused.start(book(), page: 0)
        let last = paused.lineFinished(token(line), now: noon)
        XCTAssertEqual(summary(paused.lineFinished(token(last), now: noon)), ["wait \(breath)"])
        _ = paused.pause()
        for var queue in [asleep, paused] {
            XCTAssertEqual(queue.line?.id, "p1:l1")
            XCTAssertFalse(queue.canGoToPreviousPage)
            XCTAssertEqual(summary(queue.nextPage()), ["silence", "turn 1"], "no page is passed over")
        }
    }

    func testTheLastPageCanBeReachedWhileTheReadingWaitsAtTheEndOfThePageBeforeIt() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 2)
        queue.setSleep(.endOfPage, now: noon)
        _ = queue.waitFinished(token(first), now: noon)
        XCTAssertTrue(queue.canGoToNextPage)
        XCTAssertEqual(summary(queue.nextPage()), ["silence", "turn 3"])
        XCTAssertFalse(queue.canGoToNextPage)
    }

    func testASkipReadsOnAfterVoiceOverPausedTheReading() {
        let skips: [(String, (inout NarrationQueue) -> [Command], [String])] = [
            ("next line", { $0.nextLine() }, ["silence", "speak 3"]),
            ("previous line", { $0.previousLine() }, ["silence", "turn 0", "wait \(settle)"]),
            ("next page", { $0.nextPage() }, ["silence", "turn 2", "wait \(rest)"]),
            ("previous page", { $0.previousPage() }, ["silence", "turn 0", "wait \(settle)"])
        ]
        for (name, skip, heard) in skips {
            var queue = NarrationQueue()
            _ = queue.start(book(), page: 1)
            _ = queue.pause(.voiceOver)
            XCTAssertEqual(summary(skip(&queue)), heard, name)
            XCTAssertTrue(queue.isPlaying, name)

            var paused = NarrationQueue()
            _ = paused.start(book(), page: 1)
            _ = paused.pause(.voiceOver)
            _ = paused.pause()
            _ = skip(&paused)
            XCTAssertEqual(paused.status, .paused, "\(name): the person's own pause stays")
        }
        var last = NarrationQueue()
        _ = last.start(book(), page: 3)
        _ = last.pause(.voiceOver)
        XCTAssertEqual(last.nextLine(), [.finish], "past the last line, as while it plays")
    }

    func testAPageThePersonTurnsToWaitsAfterVoiceOverPausedTheReading() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause(.voiceOver)
        XCTAssertEqual(summary(queue.pageShown(1)), ["silence"])
        XCTAssertEqual(queue.status, .paused)
    }

    func testAPageThePersonTurnsToTakesOver() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        let turned = queue.pageShown(1)
        XCTAssertEqual(summary(turned), ["silence", "wait \(settle)"], "it settles first, so flipping on does not start each page")
        XCTAssertEqual(queue.lineFinished(token(first), now: noon), [], "the line it left has nothing more to say")
        XCTAssertEqual(summary(queue.pageShown(3)), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.waitFinished(token(turned), now: noon), [])
        XCTAssertEqual(queue.line?.id, "p3:l3")
    }

    func testTheReadingsOwnTurnChangesNothingWhenTheReaderReportsIt() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        let turned = queue.nextPage()
        XCTAssertEqual(queue.pageShown(1), [])
        XCTAssertEqual(summary(queue.waitFinished(token(turned), now: noon)), ["speak 2"])
        XCTAssertEqual(queue.pageShown(1), [])
    }

    func testAPageTurnedWhilePausedIsWherePlayPicksUp() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause()
        XCTAssertEqual(summary(queue.pageShown(3)), ["silence"])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(summary(queue.play()), ["speak 4"])
    }

    // MARK: Scrolling a column while it reads

    func testAScrolledPageLeavesTheVoiceOnItsLineWhileItsOwnIsInSight() {
        for isPaused in [false, true] {
            var queue = NarrationQueue()
            let first = queue.start(book(), page: 1)
            if isPaused { _ = queue.pause() }
            XCTAssertEqual(queue.pageShown(2, scrolled: true), [])
            XCTAssertEqual(queue.settled(on: 2, inSight: 1..<3), [], "at rest, with the end of page 1 still there")
            XCTAssertEqual(queue.line?.id, "p1:l1")
            XCTAssertEqual(queue.pageShown(2), [], "told again, as with every other thing that changes")
            if isPaused {
                XCTAssertEqual(summary(queue.play()), ["resume"])
            } else {
                XCTAssertEqual(summary(queue.lineFinished(token(first), now: noon)), ["speak 3"], "its page is not brought back")
            }
            XCTAssertEqual(queue.pageShown(1, scrolled: true), [], "and back up")
            XCTAssertEqual(queue.settled(on: 1, inSight: 1..<2), [])
            XCTAssertEqual(queue.status, .playing)
        }
    }

    func testTheReadingGoesAlongOnceItsPageIsOutOfSightAndTheColumnAtRest() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        // A fling over two pages. What is out of sight on the way there changes nothing.
        XCTAssertEqual(queue.pageShown(1, scrolled: true) + queue.pageShown(3, scrolled: true), [])
        XCTAssertEqual(queue.line?.id, "cover:title")
        XCTAssertEqual(summary(queue.settled(on: 3, inSight: 2..<4)), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p3:l3")
        XCTAssertEqual(queue.lineFinished(token(first), now: noon), [])
        XCTAssertEqual(queue.settled(on: 3, inSight: 3..<4), [], "it is there")

        // Paused, it waits on the new line.
        var paused = NarrationQueue()
        _ = paused.start(book(), page: 3)
        _ = paused.pause()
        _ = paused.pageShown(1, scrolled: true)
        XCTAssertEqual(summary(paused.settled(on: 1, inSight: 0..<2, line: "p1:l2")), ["silence"])
        XCTAssertEqual(paused.line?.id, "p1:l2", "where the person looks, and not above it")
        XCTAssertEqual(summary(paused.play()), ["speak 3"])

        // Told of the rest before it hears of the page.
        var late = NarrationQueue()
        _ = late.start(book(), page: 0)
        XCTAssertEqual(summary(late.settled(on: 1, inSight: 1..<2, line: "p3:l3")), ["silence", "wait \(settle)"])
        XCTAssertEqual(late.line?.id, "p1:l1", "a line of another page is no place on this one")
        XCTAssertEqual(late.pageShown(1, scrolled: true), [])
    }

    func testATapAKeyOrThePageControlTakesTheReadingAlongAtOnce() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pageShown(1, scrolled: true)
        XCTAssertEqual(summary(queue.pageShown(3)), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p3:l3")
        // Back to the exact place a jump was made from.
        XCTAssertEqual(summary(queue.pageShown(1, line: "p1:l2")), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p1:l2")
        // The skip buttons count from the page being read.
        _ = queue.pageShown(2, scrolled: true)
        XCTAssertEqual(summary(queue.previousPage()), ["silence", "turn 0", "wait \(settle)"])
        _ = queue.pageShown(1, scrolled: true)
        XCTAssertFalse(queue.canGoToPreviousPage)
        XCTAssertEqual(summary(queue.nextPage()), ["silence", "speak 2"], "that page is there already")
    }

    func testATapOrAKeyBackOntoTheVoicesOwnPageKeepsItsLine() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1, line: "p1:l2")
        _ = queue.pageShown(0, scrolled: true)
        XCTAssertEqual(queue.settled(on: 0, inSight: 0..<2), [], "its page is still in sight")
        XCTAssertEqual(queue.pageShown(1, goesOn: true), [], "the sentence is not cut")
        XCTAssertEqual(queue.line?.id, "p1:l2")
        XCTAssertEqual(queue.settled(on: 1, inSight: 1..<2), [])
        // A page that is asked for by name begins again, and so does one the voice is not on.
        _ = queue.pageShown(0, scrolled: true)
        XCTAssertEqual(summary(queue.pageShown(1)), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p1:l1")
        XCTAssertEqual(summary(queue.pageShown(3, goesOn: true)), ["silence", "wait \(settle)"])
        XCTAssertEqual(queue.line?.id, "p3:l3")
    }

    func testTheVoicesOwnNextPageStaysWhereThePersonHasItAlready() {
        var queue = NarrationQueue()
        let first = queue.start(book(skipsSoundEffects: true), page: 0, line: "cover:tagline")
        _ = queue.pageShown(1, scrolled: true)
        let over = queue.lineFinished(token(first), now: noon)
        XCTAssertEqual(summary(over), ["wait \(breath)"])
        let second = queue.waitFinished(token(over), now: noon)
        XCTAssertEqual(summary(second), ["speak 2"], "no turn")
        // Now the person looks at the page before. The voice asks for its own next one.
        _ = queue.pageShown(0, scrolled: true)
        XCTAssertEqual(queue.settled(on: 0, inSight: 0..<2), [])
        let end = queue.lineFinished(token(second), now: noon)
        XCTAssertEqual(summary(queue.waitFinished(token(end), now: noon)), ["turn 2", "wait \(rest)"])
    }

    /// Its own next turn would take the column out of the hand that is scrolling it, back to where the person comes from.
    func testTheVoiceTurnsNoPageWhileThePersonIsScrollingAway() {
        for (page, inSight, then) in [(3, 2..<4, ["silence", "wait \(settle)"]), (0, 0..<2, [])] {
            var queue = NarrationQueue()
            let line = queue.start(book(skipsSoundEffects: true), page: 1)
            _ = queue.pageShown(page, scrolled: true)
            var waits = queue.lineFinished(token(line), now: noon)
            for _ in 0..<3 {
                waits = queue.waitFinished(token(waits), now: noon)
                XCTAssertEqual(summary(waits), ["wait \(breath)"], "to page \(page)")
            }
            XCTAssertEqual(queue.line?.id, "p1:l1")
            XCTAssertEqual(summary(queue.settled(on: page, inSight: inSight)), then)
            if page == 3 {
                XCTAssertEqual(queue.line?.id, "p3:l3", "they have come to rest there")
                XCTAssertEqual(queue.waitFinished(token(waits), now: noon), [])
            } else {
                XCTAssertEqual(summary(queue.waitFinished(token(waits), now: noon)), ["turn 2", "wait \(rest)"],
                               "page 1 is still in sight, so the voice goes on from it")
            }
        }
        // On a page without words too, and not for ever: a finger can hold the column as long as it likes.
        var queue = NarrationQueue()
        var waits = queue.start(book(), page: 2)
        _ = queue.pageShown(0, scrolled: true)
        var count = 0
        while count < 50, !waits.contains(where: { if case .turn = $0 { true } else { false } }) {
            waits = queue.waitFinished(token(waits), now: noon)
            count += 1
        }
        XCTAssertEqual(count, NarrationQueue.mostWaits + 1)
        XCTAssertEqual(queue.line?.id, "p3:l3")
    }

    /// The column came to rest in the moment in which the voice turned to its next page, and is on its way there.
    func testARestFromBeforeTheVoicesOwnTurnTakesNothingBack() {
        var queue = NarrationQueue()
        let first = queue.start(book(skipsSoundEffects: true), page: 0, line: "cover:tagline")
        let over = queue.lineFinished(token(first), now: noon)
        XCTAssertEqual(summary(queue.waitFinished(token(over), now: noon)), ["turn 1", "wait \(settle)"])
        XCTAssertEqual(queue.settled(on: 0, inSight: 0..<1, reader: 1), [])
        XCTAssertEqual(queue.line?.id, "p1:l1")
    }

    /// Paused in the breath before a turn, the reading waits on the next page's line.
    func testAReadingThatWaitsForTheNextPageStaysWithItsLine() {
        var queue = NarrationQueue()
        let first = queue.start(book(skipsSoundEffects: true), page: 1)
        _ = queue.lineFinished(token(first), now: noon)
        _ = queue.pause()
        XCTAssertNil(queue.line, "page 2 has no words")
        XCTAssertEqual(queue.pageShown(2, scrolled: true) + queue.settled(on: 2, inSight: 1..<3), [])
        XCTAssertEqual(summary(queue.play()), ["wait \(rest)"])
    }

    func testNewWordsKeepTheLineWhateverPageIsAtTheReadingLine() {
        for new in [book(skipsSoundEffects: true), book(clips: true)] {
            var queue = NarrationQueue()
            _ = queue.start(book(), page: 1)
            _ = queue.pageShown(2, scrolled: true)
            XCTAssertFalse((queue.replace(new) + queue.pageShown(2)).contains { if case .turn = $0 { true } else { false } })
            XCTAssertEqual(queue.line?.id, "p1:l1")
            XCTAssertEqual(queue.status, .playing)
            XCTAssertEqual(queue.settled(on: 2, inSight: 1..<3), [], "and it is still where the person left it")
        }
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        _ = queue.pageShown(2, scrolled: true)
        XCTAssertEqual(summary(queue.replace(book(edition: "hi")) + queue.pageShown(2)), ["silence"])
        XCTAssertEqual(queue.line?.text, "रुको")
        XCTAssertEqual(summary(queue.play()), ["speak 2"], "the page is in sight")
        // An edition without that page: the voice needs the one it is on now.
        let other = Script(edition: "te", pages: [.init(id: "cover", lines: [words("title", "లాంతరు", language: "te")]),
                                                  .init(id: "p2", lines: []),
                                                  .init(id: "p3", lines: [words("l3", "ఇల్లు", language: "te")])])
        _ = queue.replace(other)
        XCTAssertEqual(queue.status, .paused)
        XCTAssertFalse(queue.settled(on: 1, inSight: 1..<3).contains { if case .speak = $0 { true } else { false } })
    }

    func testAReadingComesBackOnItsLineAlsoWhenAnotherPageWasKept() {
        var queue = NarrationQueue()
        queue.comeBack(to: "p1:l2", in: book(), page: 3, fromAnyPage: true)
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.line?.id, "p1:l2")
        // The comic opened from what was held of it, and is read anew. A nudge at the page changes nothing either.
        XCTAssertEqual(summary(queue.replace(book(clips: true))), ["silence"])
        XCTAssertEqual(queue.settled(on: 3, inSight: 3..<4), [])
        XCTAssertEqual(queue.line?.id, "p1:l2")
        XCTAssertEqual(summary(queue.play()), ["turn 1", "wait \(settle)"], "Play brings its page into sight")
        // Somebody who scrolls on first is somewhere else.
        var other = NarrationQueue()
        other.comeBack(to: "p1:l2", in: book(), page: 2, fromAnyPage: true)
        XCTAssertEqual(other.pageShown(3, scrolled: true), [])
        XCTAssertEqual(summary(other.settled(on: 3, inSight: 3..<4)), ["silence"])
        XCTAssertEqual(other.line?.id, "p3:l3")
    }

    func testAReadyReadingMovesAlongWithTheScrollAndSaysNothing() {
        var queue = NarrationQueue()
        queue.makeReady(book(), page: 0)
        XCTAssertEqual(summary(queue.settled(on: 0, inSight: 0..<2, line: "cover:tagline")), ["silence"])
        XCTAssertEqual(queue.line?.id, "cover:tagline", "on the page itself")
        XCTAssertEqual(queue.settled(on: 0, inSight: 0..<2, line: "cover:tagline"), [])
        XCTAssertEqual(summary(queue.pageShown(1, scrolled: true)), ["silence"])
        XCTAssertEqual(summary(queue.settled(on: 1, inSight: 0..<2, line: "p1:l2")), ["silence"])
        XCTAssertTrue(queue.isReady)
        XCTAssertEqual(summary(queue.play()), ["speak 3"], "the first Play begins where the person looks")
    }

    // MARK: Another edition

    func testChangingTheEditionPausesOnTheSameLine() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        XCTAssertEqual(summary(queue.replace(book(edition: "hi"))), ["silence"])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.line?.text, "रुको")
        XCTAssertEqual(queue.pageShown(1), [])
        XCTAssertEqual(summary(queue.play()), ["speak 2"])
    }

    func testTheWordsAreOthersInAnotherEditionAndTheSameAfterARefresh() {
        var queue = NarrationQueue()
        XCTAssertNil(queue.passage)
        _ = queue.start(book(), page: 0)
        let title = queue.passage
        XCTAssertNotNil(title)
        _ = queue.replace(book(clips: true))
        XCTAssertEqual(queue.passage, title, "a recording was added; the words are read on")
        _ = queue.pause()
        XCTAssertEqual(queue.passage, title)
        _ = queue.play()
        _ = queue.nextLine()
        let tagline = queue.passage, line = queue.line
        XCTAssertNotEqual(tagline, title)
        _ = queue.replace(book(edition: "hi"))
        XCTAssertEqual(queue.line, line, "a line this edition does not translate")
        XCTAssertNotEqual(queue.passage, tagline, "it is read from its start again all the same")
        _ = queue.previousLine()
        XCTAssertEqual(queue.line?.id, "cover:title")
        XCTAssertNotEqual(queue.passage, title)
    }

    /// What a recording is fetched for: the lines still to be heard, and none that nobody may come to.
    func testRecordingsAreWantedOnlyWhileTheVoiceReads() {
        func book(_ edition: String, clips: [String?]) -> Script {
            Script(edition: edition, pages: clips.enumerated().map { index, clip in
                .init(id: "p\(index)", lines: clip == "" ? [] : [words("l\(index)", "Go.", language: edition, clip: clip)])
            })
        }
        func ahead(_ queue: NarrationQueue) -> [String] { queue.recordingsAhead.map(\.lastPathComponent) }

        var queue = NarrationQueue()
        XCTAssertEqual(ahead(queue), [])
        // A line without a recording, and a page with no words.
        let english = book("en", clips: ["a.wav", nil, "", "c.wav"])
        _ = queue.start(english, page: 0)
        XCTAssertEqual(ahead(queue), ["a.wav", "c.wav"], "The line under way is the first.")
        XCTAssertEqual(queue.pause(), [.hold])
        XCTAssertEqual(ahead(queue), [], "A pause may last.")
        XCTAssertEqual(queue.play(), [.resume])
        XCTAssertEqual(ahead(queue), ["a.wav", "c.wav"])
        _ = queue.pause(.covered)
        XCTAssertEqual(ahead(queue), [])
        _ = queue.release(.covered)
        _ = queue.pageShown(2)
        XCTAssertEqual(ahead(queue), ["c.wav"])

        // Nobody has recorded this edition: what is left of the other one is not wanted any more.
        _ = queue.replace(book("hi", clips: [nil, nil, "", nil]))
        XCTAssertEqual(ahead(queue), [])
        _ = queue.play()
        XCTAssertTrue(queue.isPlaying)
        XCTAssertEqual(ahead(queue), [])
        _ = queue.replace(english)
        _ = queue.play()
        XCTAssertEqual(ahead(queue), ["c.wav"])
        _ = queue.close()
        XCTAssertEqual(ahead(queue), [])
    }

    func testAnEditionWithoutTheLineGoesToTheNextOneItHas() {
        let other = Script(edition: "hi", pages: [.init(id: "p1", lines: [words("l2", "धम्म", language: "hi", kind: .sfx)]),
                                                  .init(id: "p3", lines: [words("l3", "घर", language: "hi")])])
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        XCTAssertEqual(summary(queue.replace(other)), ["silence"])
        XCTAssertEqual(queue.line?.id, "p1:l2")
        XCTAssertEqual(queue.pageShown(0), [], "page 1 is now the first page, and it is the one shown")
    }

    func testAnEditionWithNoWordsEndsTheReading() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        XCTAssertEqual(queue.replace(Script(edition: "hi", pages: [.init(id: "p1", lines: [])])), [.stop])
        XCTAssertEqual(queue.status, .idle)
    }

    func testARefreshThatKeepsTheLineDoesNotInterruptIt() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 1)
        XCTAssertEqual(queue.replace(book()), [], "the same book")
        XCTAssertEqual(queue.replace(book(skipsSoundEffects: true)), [.prepare([2, 3])])
        XCTAssertEqual(summary(queue.lineFinished(token(first), now: noon)), ["wait \(breath)"], "the sound effect is gone")
    }

    func testSkippingSoundEffectsWhileOneIsReadGoesOnWithTheNextWords() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 1)
        _ = queue.nextLine()
        XCTAssertEqual(queue.line?.kind, .sfx)
        XCTAssertEqual(summary(queue.replace(book(skipsSoundEffects: true))), ["silence", "speak 2"])
        XCTAssertEqual(queue.status, .playing)
    }

    // MARK: Speed and the sleep timer

    func testSpeedIsKeptForTheNextReading() {
        var queue = NarrationQueue()
        XCTAssertEqual(queue.setSpeed(.faster), [], "nothing is being read")
        _ = queue.start(book(), page: 0)
        XCTAssertEqual(queue.setSpeed(.faster), [])
        XCTAssertEqual(queue.setSpeed(.slower), [.rate(.slower)])
        XCTAssertEqual(queue.close(), [.stop])
        XCTAssertEqual(queue.speed, .slower)
    }

    func testStopAfterThisPage() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        queue.setSleep(.endOfPage, now: noon)
        let heard = read(&queue, from: first)
        XCTAssertEqual(heard, ["speak 0", "speak 1", "silence"], "the page stays as it was")
        XCTAssertEqual(queue.status, .paused)
        XCTAssertFalse(queue.sleep.isOn, "it works once")
        XCTAssertEqual(summary(queue.play()), ["turn 1", "wait \(settle)"], "Play goes on with the next page")
    }

    func testStopAfterThisPageOnAPageWithNoWords() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 2)
        queue.setSleep(.endOfPage, now: noon)
        XCTAssertEqual(summary(queue.waitFinished(token(first), now: noon)), ["silence"])
        XCTAssertEqual(queue.status, .paused)
    }

    func testATimedSleepLetsTheLineFinish() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        queue.setSleep(.minutes(5), now: noon)
        let second = queue.lineFinished(token(first), now: noon.addingTimeInterval(299))
        XCTAssertEqual(summary(second), ["speak 1"])
        XCTAssertEqual(summary(queue.lineFinished(token(second), now: noon.addingTimeInterval(300))), ["silence"])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.line?.id, "p1:l1")
    }

    func testANewReadingHasNoSleepTimer() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        queue.setSleep(.minutes(10), now: noon)
        XCTAssertTrue(queue.sleep.isOn)
        _ = queue.close()
        XCTAssertFalse(queue.sleep.isOn)
        queue.setSleep(.endOfPage, now: noon)
        XCTAssertFalse(queue.sleep.isOn, "nothing is being read")
    }

    // MARK: What the view follows

    private func framed(_ kind: NarrationLineKind = .speech, place: NarrationPlace?) -> Script.SourceLine {
        Script.SourceLine(key: nil, text: "Wait.", language: "en", clip: nil, kind: kind, speaker: nil, place: place)
    }

    func testTheViewFollowsTheLinesPanelAndIsBackOnTheWholePageBeforeTheTurn() throws {
        let first = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 0.5, height: 0.5))
        let second = try XCTUnwrap(NarrationPlace(x: 0.5, y: 0.5, width: 0.5, height: 0.5))
        let script = Script(edition: "en", pages: [
            .init(id: "a", lines: [framed(place: first), framed(place: second), framed(place: nil)]),
            .init(id: "b", lines: []),
            .init(id: "c", lines: [framed(place: first)])
        ])
        var queue = NarrationQueue()
        XCTAssertEqual(queue.following(page: "a"), .nothing, "nothing is being read")

        var commands = queue.start(script, page: 0)
        XCTAssertEqual(queue.following(page: "a"), .panel(first))
        XCTAssertEqual(queue.following(page: "b"), .nothing)
        XCTAssertEqual(queue.following(page: "elsewhere"), .nothing)
        commands = queue.lineFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "a"), .panel(second))
        commands = queue.lineFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "a"), .wholePage, "the comic does not say where this line is")

        commands = queue.previousLine()
        XCTAssertEqual(queue.following(page: "a"), .panel(second))
        commands = queue.nextLine()
        commands = queue.lineFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "a"), .wholePage, "in the breath before the turn")
        commands = queue.waitFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "a"), .nothing)
        XCTAssertEqual(queue.following(page: "b"), .wholePage, "a page with no words")

        commands = queue.waitFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "c"), .panel(first), "already while the turn settles")
        commands = queue.waitFinished(token(commands), now: noon)
        commands = queue.lineFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "c"), .wholePage, "and before the end")
        _ = queue.waitFinished(token(commands), now: noon)
        XCTAssertEqual(queue.following(page: "c"), .nothing)
    }

    func testTheViewStaysOnThePanelOnlyInAPauseThatEndsByItself() throws {
        let place = try XCTUnwrap(NarrationPlace(x: 0, y: 0, width: 0.5, height: 0.5))
        let script = Script(edition: "en", pages: [.init(id: "a", lines: [framed(place: place)])])
        for hold in [NarrationQueue.Hold.interruption, .covered] {
            var queue = NarrationQueue()
            _ = queue.start(script, page: 0)
            _ = queue.pause(hold)
            XCTAssertEqual(queue.following(page: "a"), .panel(place), "\(hold)")
        }
        for hold in [NarrationQueue.Hold.person, .edition, .sleepTimer, .outputLost, .voiceOver] {
            var queue = NarrationQueue()
            _ = queue.start(script, page: 0)
            _ = queue.pause(hold)
            _ = queue.pause(.covered)
            XCTAssertEqual(queue.following(page: "a"), .wholePage, "\(hold)")
            _ = queue.play()
            XCTAssertEqual(queue.following(page: "a"), .panel(place), "\(hold), then Play")
        }
    }

    // MARK: Voices and sound that are missing

    func testNoVoiceForTheLanguageEndsTheReadingAndSaysSo() {
        var queue = NarrationQueue()
        let first = queue.start(book(edition: "te"), page: 0)
        XCTAssertEqual(queue.voiceMissing(token(first), now: noon), [.stop, .report(.noVoice(language: "te"))])
        XCTAssertEqual(queue.status, .idle)
    }

    func testABookTheCastReadsSkipsALineNoVoiceCanRead() {
        var queue = NarrationQueue()
        _ = queue.start(book(edition: "te", clips: true), page: 0)
        let second = queue.nextLine()
        XCTAssertEqual(summary(queue.voiceMissing(token(second), now: noon)), ["wait \(breath)"])
        XCTAssertEqual(queue.voiceMissing(token(second), now: noon), [], "one answer for each line")
    }

    func testSoundThatCannotPlayWaitsOnItsLine() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        XCTAssertEqual(queue.audioFailed(token(first)), [.silence, .report(.noAudio)])
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(summary(queue.play()), ["speak 0"])
    }

    func testNothingAnswersAClosedReading() {
        var queue = NarrationQueue()
        let first = queue.start(book(), page: 0)
        XCTAssertEqual(queue.close(), [.stop])
        XCTAssertEqual(queue.close(), [])
        XCTAssertEqual(queue.lineFinished(token(first), now: noon), [])
        XCTAssertEqual(queue.audioFailed(token(first)), [])
        XCTAssertEqual(queue.play() + queue.pause() + queue.nextLine() + queue.previousPage() + queue.pageShown(2), [])
        // A new reading does not answer to the old one's tokens.
        _ = queue.start(book(), page: 0)
        XCTAssertEqual(queue.lineFinished(token(first), now: noon), [])
    }

    // MARK: Starting on a line

    func testReadingStartsOnTheLineThatWasChosen() {
        var queue = NarrationQueue()
        XCTAssertEqual(summary(queue.start(book(), page: 1, line: "p1:l2")), ["speak 3"])
        XCTAssertEqual(queue.line?.id, "p1:l2")
        // The other page of a spread: the reading turns to it as it would by itself.
        var spread = NarrationQueue()
        XCTAssertEqual(summary(spread.start(book(), page: 1, line: "p3:l3")), ["turn 3", "wait \(settle)"])
        // Sound effects are left out, so the line is not in the script: from the page, as ever.
        var quiet = NarrationQueue()
        XCTAssertEqual(summary(quiet.start(book(skipsSoundEffects: true), page: 1, line: "p1:l2")), ["speak 2"])
    }

    func testAChosenLineIsReadAtOnceAlsoOutOfAPause() {
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        _ = queue.pause()
        XCTAssertEqual(summary(queue.read(from: "cover:tagline")), ["silence", "speak 1"])
        XCTAssertTrue(queue.isPlaying)
        XCTAssertEqual(queue.read(from: "gone"), [])
        XCTAssertEqual(queue.line?.id, "cover:tagline")
        var idle = NarrationQueue()
        XCTAssertEqual(idle.read(from: "p1:l1"), [])
    }

    // MARK: Coming back after a launch

    func testAReadyReadingWaitsOnThePagesFirstLineAndSaysNothing() {
        var queue = NarrationQueue()
        queue.makeReady(book(clips: true), page: 0)
        XCTAssertTrue(queue.isActive)
        XCTAssertTrue(queue.isReady)
        XCTAssertFalse(queue.hasBegun)
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.line?.id, "cover:title")
        XCTAssertEqual(queue.recordingsAhead, [], "nothing is fetched")
        XCTAssertEqual(queue.following(page: "cover"), .nothing, "the page is the person's")
        XCTAssertEqual(summary(queue.pause(.covered)), [])
        XCTAssertEqual(summary(queue.release(.covered)), [], "a sheet that closes starts nothing")

        XCTAssertEqual(summary(queue.play()), ["speak 0"])
        XCTAssertFalse(queue.isReady)
        XCTAssertTrue(queue.hasBegun)
        XCTAssertEqual(queue.status, .playing)
        _ = queue.pause()
        XCTAssertTrue(queue.hasBegun, "a pause is not a new beginning")
    }

    func testAReadyReadingGoesAlongWithThePagesTurnedMeanwhile() {
        var queue = NarrationQueue()
        queue.makeReady(book(), page: 0)
        XCTAssertEqual(summary(queue.pageShown(1)), ["silence"])
        XCTAssertTrue(queue.isReady)
        XCTAssertEqual(queue.line?.id, "p1:l1")
        XCTAssertEqual(summary(queue.nextLine()), ["silence"], "the person looks for a line, and hears nothing")
        XCTAssertTrue(queue.isReady)
        XCTAssertEqual(summary(queue.pageShown(2)), ["silence"])
        XCTAssertNil(queue.line, "a page without words")
        XCTAssertEqual(summary(queue.play()), ["wait \(rest)"], "as when it is started there")

        var other = NarrationQueue()
        other.makeReady(book(), page: 0)
        XCTAssertEqual(summary(other.replace(book(edition: "hi"))), ["silence"])
        XCTAssertTrue(other.isReady, "another edition")
        XCTAssertEqual(summary(other.read(from: "p3:l3")), ["silence", "turn 3", "wait \(settle)"])
        XCTAssertFalse(other.isReady, "a line chosen in the transcript")
    }

    func testNothingIsReadyWhereNoWordsFollow() {
        let silent = Script(edition: "en", pages: [.init(id: "cover", lines: [words("title", "Dawn", kind: .title)]),
                                                   .init(id: "p1", lines: [])], skipsSoundEffects: false)
        var queue = NarrationQueue()
        queue.makeReady(silent, page: 1)
        XCTAssertFalse(queue.isActive)
        queue.makeReady(silent, page: 7)
        XCTAssertFalse(queue.isActive)
        queue.makeReady(.empty, page: 0)
        XCTAssertFalse(queue.isActive)
        queue.makeReady(silent, page: 0)
        XCTAssertTrue(queue.isReady)
        XCTAssertEqual(summary(queue.close()), ["stop"])
        XCTAssertFalse(queue.isReady)

        _ = queue.start(silent, page: 0)
        queue.makeReady(silent, page: 0)
        XCTAssertTrue(queue.hasBegun, "a reading that is on stays as it is")
    }

    func testAReadingComesBackPausedOnItsLineAndStaysQuiet() {
        var queue = NarrationQueue()
        queue.comeBack(to: "p1:l2", in: book(), page: 1)
        XCTAssertEqual(queue.status, .paused)
        XCTAssertEqual(queue.line?.id, "p1:l2")
        XCTAssertEqual(queue.progress.line, 4)
        XCTAssertEqual(queue.waitFinished(1, now: noon), [], "nothing is under way")
        XCTAssertEqual(summary(queue.play()), ["speak 3"])
    }

    func testAReadingEndedInTheBreathBeforeATurnComesBackOnTheNextPagesLine() {
        let twoPages = Script(edition: "en", pages: [.init(id: "p1", lines: [words("l1", "One.")]),
                                                     .init(id: "p2", lines: [words("l2", "Two.")])])
        var queue = NarrationQueue()
        queue.comeBack(to: "p2:l2", in: twoPages, page: 0)
        XCTAssertEqual(queue.status, .paused)
        XCTAssertTrue(queue.canGoToNextPage, "the page has not turned yet")
        XCTAssertEqual(summary(queue.play()), ["turn 1", "wait \(settle)"])
    }

    func testNothingComesBackToAnotherPageOrALineThatIsGone() {
        for (line, page) in [("p3:l3", 0), ("cover:title", 3), ("p1:gone", 1), ("p1:l1", 9)] {
            var queue = NarrationQueue()
            queue.comeBack(to: line, in: book(), page: page)
            XCTAssertFalse(queue.isActive, "\(line) on page \(page)")
        }
        var queue = NarrationQueue()
        _ = queue.start(book(), page: 0)
        let before = queue
        queue.comeBack(to: "p1:l1", in: book(), page: 1)
        XCTAssertEqual(queue, before, "a reading that is on goes on")
    }
}
