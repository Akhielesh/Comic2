import Foundation
import XCTest
@testable import ComicKit

final class NarrationScriptTests: XCTestCase {
    private func words(_ text: String, key: String? = nil, kind: NarrationLineKind = .speech, speaker: String? = nil,
                       language: String = "en") -> NarrationScript.SourceLine {
        NarrationScript.SourceLine(key: key, text: text, language: language, kind: kind, speaker: speaker)
    }

    func testLinesKeepTheirPageAndAnIdOfTheirOwn() {
        let script = NarrationScript(edition: "en", pages: [
            .init(id: "cover", lines: [words("  The\n Lantern ", key: "title", kind: .title), words("   ")]),
            .init(id: "p1", lines: []),
            .init(id: "p2", lines: [words("One."), words("Two.")])
        ])
        XCTAssertEqual(script.lines.map(\.text), ["The Lantern", "One.", "Two."])
        XCTAssertEqual(script.lines.map(\.id), ["cover:title", "p2:#0", "p2:#1"])
        XCTAssertEqual(script.lines.map(\.page), [0, 2, 2])
        XCTAssertEqual(script.pages.map(\.lines), [0..<1, 1..<1, 1..<3])
        XCTAssertFalse(script.hasRecordings)
        XCTAssertFalse(script.hasSoundEffects)
    }

    func testSoundEffectsCanBeLeftOutAndAreStillKnown() {
        let pages: [NarrationScript.SourcePage] = [.init(id: "p", lines: [words("Go!"), words("KRAK", kind: .sfx), words("Now.")])]
        let all = NarrationScript(edition: "en", pages: pages)
        let quiet = NarrationScript(edition: "en", pages: pages, skipsSoundEffects: true)
        XCTAssertEqual(quiet.lines.map(\.text), ["Go!", "Now."])
        XCTAssertTrue(all.hasSoundEffects && quiet.hasSoundEffects)
        XCTAssertEqual(quiet.lines.map(\.id), ["p:#0", "p:#2"], "a line keeps its id when its neighbour is left out")
    }

    func testTheNarratorReadsWhatNobodySays() {
        let script = NarrationScript(edition: "en", pages: [.init(id: "p", lines: [
            words("Meanwhile…", kind: .caption, speaker: "c_1"), words("Hush.", kind: .whisper, speaker: "c_1")
        ])])
        XCTAssertEqual(script.lines.map(\.speaker), [nil, "c_1"])
    }

    func testAPlaceStaysOnThePage() throws {
        let place = try XCTUnwrap(NarrationPlace(x: -0.1, y: 0.5, width: 0.6, height: 0.9))
        XCTAssertEqual(place.x, 0)
        XCTAssertEqual(place.width, 0.5, accuracy: 0.0001)
        XCTAssertEqual(place.height, 0.5, accuracy: 0.0001)
        XCTAssertFalse(place.isWholePage)
        XCTAssertNil(NarrationPlace(x: 0, y: 0, width: 0, height: 1))
        XCTAssertNil(NarrationPlace(x: 1.2, y: 0, width: 0.4, height: 1))
        XCTAssertNil(NarrationPlace(x: .nan, y: 0, width: 0.4, height: 1))
        XCTAssertEqual(NarrationPlace(x: 0.02, y: 0.02, width: 0.96, height: 0.96)?.isWholePage, true)
    }

    // MARK: Where a reading begins

    /// A page of four panels under one another, and what is said in them.
    private func column(_ panels: [(y: Double, height: Double)?]) -> NarrationScript {
        NarrationScript(edition: "en", pages: [
            .init(id: "cover", lines: [words("Dawn", key: "title", kind: .title)]),
            .init(id: "p", lines: panels.enumerated().map { index, panel in
                .init(key: "l\(index)", text: "Go.", language: "en",
                      place: panel.flatMap { NarrationPlace(x: 0, y: $0.y, width: 1, height: $0.height) })
            }),
            .init(id: "quiet", lines: [])
        ])
    }

    func testAReadingBeginsWithTheFirstPanelThatIsNotAllOffTheTop() {
        let script = column([(0, 0.2), (0.2, 0.2), (0.4, 0.3), (0.7, 0.3)])
        func line(_ above: Double) -> String? { script.line(of: 1, above: above)?.id }
        XCTAssertEqual(line(0), "p:l0")
        XCTAssertEqual(line(0.1), "p:l0", "half of it is still there")
        XCTAssertEqual(line(0.2), "p:l1", "all of the first has gone")
        XCTAssertEqual(line(0.55), "p:l2")
        XCTAssertEqual(line(0.99), "p:l3")
        XCTAssertEqual(line(1), "p:l3", "all of them have gone, and the last one is the nearest")
        // On a picture drawn for this screen the panels lie elsewhere.
        let place = script.line(of: 1, above: 0.3) { line in
            line.place.flatMap { NarrationPlace(x: 0, y: $0.y / 2, width: 1, height: $0.height / 2) }
        }
        XCTAssertEqual(place?.id, "p:l2")
    }

    func testAReadingBeginsWithThePageWhereNothingIsMeasured() {
        XCTAssertEqual(column([nil, nil]).line(of: 1, above: 0.6)?.id, "p:l0")
        XCTAssertEqual(column([(0, 0.4), (0.4, 0.4)]).line(of: 1, above: 0.6) { _ in nil }?.id, "p:l0", "not on this picture")
        XCTAssertNil(column([nil]).line(of: 2, above: 0.6), "a page without words")
        XCTAssertNil(column([nil]).line(of: 9, above: 0))
        // Words that belong to no panel stand before the first one, which has not gone.
        let caption = column([nil, (0, 0.4), nil, (0.4, 0.4)])
        XCTAssertEqual(caption.line(of: 1, above: 0.2)?.id, "p:l0")
        XCTAssertEqual(caption.line(of: 1, above: 0.5)?.id, "p:l3")
    }

    // MARK: The timeline

    func testThePositionCountsWhatWasHeard() {
        let script = NarrationScript(edition: "en", pages: [
            .init(id: "a", lines: [words(String(repeating: "a", count: 28)), words("Hi.")]),
            .init(id: "b", lines: []),
            .init(id: "c", lines: [words(String(repeating: "字", count: 10), language: "ja")])
        ])
        var timeline = NarrationTimeline(script)
        XCTAssertEqual(timeline.total, 2 + 0.8 + 2, accuracy: 0.0001)
        timeline.measured(3, line: 0)
        timeline.measured(.nan, line: 1)
        timeline.measured(1, line: 9)
        XCTAssertEqual(timeline.total, 3 + 0.8 + 2, accuracy: 0.0001)
        XCTAssertEqual(timeline.position(at: .line(1), in: script, elapsed: 0.5), 3.5, accuracy: 0.0001)
        XCTAssertEqual(timeline.position(at: .line(1), in: script, elapsed: 60), 3.8, accuracy: 0.0001)
        XCTAssertEqual(timeline.position(at: .page(1), in: script, elapsed: 0), 3.8, accuracy: 0.0001)
        XCTAssertEqual(NarrationTimeline(script, keeping: timeline).start(of: 1), 3, accuracy: 0.0001)
    }

    // MARK: Options and words

    func testSpeeds() {
        XCTAssertEqual(NarrationSpeed.allCases.map(\.label), ["0.75×", "1×", "1.25×"])
        XCTAssertEqual(NarrationSpeed(nearest: 0), .normal, "nothing stored yet")
        XCTAssertEqual(NarrationSpeed(nearest: 2), .faster)
        XCTAssertEqual(NarrationSpeed(nearest: 0.8), .slower)
        XCTAssertEqual([NarrationSpeed.slower, .normal, .faster].map(\.quicker), [.normal, .faster, .faster])
        XCTAssertEqual([NarrationSpeed.slower, .normal, .faster].map(\.calmer), [.slower, .slower, .normal])
    }

    func testAMissingVoiceIsNamedInEnglish() {
        let problem = NarrationProblem.noVoice(language: "te")
        XCTAssertEqual(problem.title, "No voice for Telugu")
        XCTAssertEqual(problem.message(settings: VoiceSettings.path(system: 18)),
                       "This device has no voice for Telugu. Add a Telugu voice in "
                           + "Settings › Accessibility › Spoken Content › Voices.")
        XCTAssertEqual(problem.message, problem.message(settings: VoiceSettings.path()))
        XCTAssertFalse(NarrationProblem.noAudio.message.isEmpty)
    }
}
