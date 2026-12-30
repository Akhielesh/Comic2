import XCTest
@testable import ComicKit

/// A page's words set as a script (§ 5.6): what the label above a line says.
final class PageTranscriptTests: XCTestCase {
    private func line(_ kind: PageTranscript.Line.Kind, name: String? = nil) -> PageTranscript.Line {
        PageTranscript.Line(id: "l", kind: kind, text: "Look out!", language: "en", name: SpeakerName(name, language: "en"))
    }

    func testTheLabelSaysHowALineIsSaid() {
        XCTAssertNil(line(.spoken(.speech), name: "Maya").manner, "her name is enough")
        XCTAssertEqual(line(.spoken(.whisper), name: "Maya").manner, "whispers")
        XCTAssertEqual(line(.spoken(.thought), name: "Maya").manner, "thinks")
        XCTAssertEqual(line(.spoken(.shout), name: "Maya").manner, "shouts")
        XCTAssertEqual(line(.spoken(.speech)).manner, "Someone")
        XCTAssertEqual(line(.spoken(.shout)).manner, "Someone shouts")
        XCTAssertEqual(line(.spoken(.sfx)).manner, "Sound effect")
        XCTAssertEqual(line(.spoken(.speech), name: "Maya").spokenManner, "says", "VoiceOver has no quotes to see")
        XCTAssertEqual(line(.spoken(.speech)).spokenManner, "Someone says")
        XCTAssertEqual(line(.spoken(.caption)).spokenManner, "Caption")
        XCTAssertNil(line(.picture).spokenManner)
        for kind in [PageTranscript.Line.Kind.spoken(.caption), .spoken(.title), .picture, .chapter] {
            XCTAssertNil(line(kind).manner)
        }
    }

    func testAPanelWithoutWordsIsLeftOutAndStillCounts() {
        let script = PageTranscript(page: [line(.picture)], panels: [[line(.spoken(.speech))], [], [line(.spoken(.caption))]])
        XCTAssertEqual(script.panels.map(\.number), [nil, 1, 3])
        XCTAssertTrue(PageTranscript(page: [], panels: [[], []]).isEmpty)
    }

    func testAnEmptyNameIsNoName() {
        XCTAssertNil(SpeakerName(" \n", language: "en"))
        XCTAssertEqual(SpeakerName(" Asha  Rao ", language: "hi")?.text, "Asha Rao")
    }
}
