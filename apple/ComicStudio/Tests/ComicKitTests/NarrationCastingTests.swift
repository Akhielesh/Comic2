import Foundation
import XCTest
@testable import ComicKit

/// Which device voice reads a line.
final class NarrationCastingTests: XCTestCase {
    private func voice(_ name: String, _ language: String, _ quality: NarrationVoice.Quality = .standard,
                       identifier: String? = nil, unsuitable: Bool = false) -> NarrationVoice {
        NarrationVoice(identifier: identifier ?? "com.apple.voice.\(name)", name: name, language: language, quality: quality,
                       isUnsuitable: unsuitable)
    }

    private func line(_ language: String, kind: NarrationLineKind = .caption, speaker: String? = nil) -> NarrationLine {
        NarrationScript(edition: language, pages: [.init(id: "p", lines: [
            .init(key: "l", text: "Hello", language: language, kind: kind, speaker: speaker)
        ])]).lines[0]
    }

    private func narrator(_ casting: NarrationCasting, _ language: String) -> String? {
        casting.sound(for: line(language))?.voice.replacingOccurrences(of: "com.apple.voice.", with: "")
    }

    func testTheBestInstalledVoiceReads() {
        let casting = NarrationCasting(voices: [
            voice("Samantha", "en-US"), voice("Kate", "en-GB", .premium), voice("Daniel", "en-GB", .enhanced), voice("Lekha", "hi-IN")
        ], preferredLanguages: ["en-US"])
        XCTAssertEqual(narrator(casting, "en"), "Kate", "quality comes before the accent when the comic names none")
        XCTAssertEqual(narrator(casting, "en-US"), "Samantha", "the accent the comic names comes first")
        XCTAssertEqual(narrator(casting, "hi"), "Lekha")
        XCTAssertNil(casting.sound(for: line("te")), "never a voice of another language")
    }

    func testBetweenEqualVoicesThePersonsOwnAccentReads() {
        let voices = [voice("Karen", "en-AU"), voice("Daniel", "en-GB"), voice("Samantha", "en-US")]
        XCTAssertEqual(narrator(NarrationCasting(voices: voices, preferredLanguages: ["hi-IN", "en_GB"]), "en"), "Daniel")
        XCTAssertEqual(narrator(NarrationCasting(voices: voices), "en"), "Samantha", "else the language's most common one")
    }

    func testMechanicalVoicesReadOnlyWhereNothingElseDoes() {
        let robot = voice("Eddy", "fi-FI", .premium, identifier: "com.apple.eloquence.fi-FI.Eddy")
        XCTAssertEqual(NarrationCasting(voices: [robot]).sound(for: line("fi"))?.voice, robot.identifier)
        XCTAssertEqual(narrator(NarrationCasting(voices: [robot, voice("Satu", "fi-FI")]), "fi"), "Satu")
        XCTAssertNil(NarrationCasting(voices: [voice("Bubbles", "en-US", unsuitable: true)]).sound(for: line("en")))
    }

    func testChineseFollowsItsScriptAndCantoneseStaysApart() {
        let casting = NarrationCasting(voices: [voice("Sinji", "zh-HK", .premium), voice("Tingting", "zh-CN"), voice("Meijia", "zh-TW")])
        XCTAssertEqual(narrator(casting, "zh"), "Tingting")
        XCTAssertEqual(narrator(casting, "zh-Hant"), "Meijia")
        XCTAssertEqual(narrator(casting, "zh-Hans"), "Tingting")
        XCTAssertEqual(narrator(casting, "zh-Hant-HK"), "Sinji")
        XCTAssertEqual(narrator(casting, "yue"), "Sinji")
    }

    func testLanguagesAppleNamesDifferently() {
        let casting = NarrationCasting(voices: [voice("Nora", "nb-NO"), voice("Carmit", "he-IL")])
        XCTAssertEqual(narrator(casting, "no"), "Nora")
        XCTAssertEqual(narrator(casting, "iw"), "Carmit")
    }

    func testACharacterAlwaysSoundsTheSame() throws {
        let voices = [voice("A", "en-US"), voice("B", "en-GB"), voice("C", "en-AU"), voice("D", "en-IE")]
        let casting = NarrationCasting(voices: voices)
        let shuffled = NarrationCasting(voices: voices.reversed())
        let narrator = casting.sound(for: line("en"))?.voice
        var sounds = Set<String>()
        for id in 1...12 {
            let said = line("en", kind: .speech, speaker: "c_\(id)")
            let sound = try XCTUnwrap(casting.sound(for: said))
            XCTAssertEqual(sound, shuffled.sound(for: said), "the order the device lists its voices in does not matter")
            XCTAssertNotEqual(sound.voice, narrator, "the narrator keeps a voice of their own")
            XCTAssertTrue((0.85...1.2).contains(sound.pitch) && (0.94...1.06).contains(sound.rate))
            sounds.insert("\(sound.voice) \(sound.pitch)")
        }
        XCTAssertGreaterThan(sounds.count, 8)
    }

    func testACharacterNeverHasAWorseVoiceThanTheNarrator() throws {
        let casting = NarrationCasting(voices: [voice("Ava", "en-US", .premium), voice("Fred", "en-US")])
        let sound = try XCTUnwrap(casting.sound(for: line("en", kind: .speech, speaker: "c_1")))
        XCTAssertEqual(sound.voice, "com.apple.voice.Ava")
        XCTAssertNotEqual(sound.pitch, 1)
    }

    func testWhispersAreSofterAndShoutsQuicker() throws {
        let casting = NarrationCasting(voices: [voice("A", "en-US")])
        func sound(_ kind: NarrationLineKind) throws -> NarrationSound {
            try XCTUnwrap(casting.sound(for: line("en", kind: kind, speaker: "c_1")))
        }
        let speech = try sound(.speech), whisper = try sound(.whisper), shout = try sound(.shout)
        XCTAssertLessThan(whisper.volume, speech.volume)
        XCTAssertLessThan(whisper.rate, speech.rate)
        XCTAssertGreaterThan(shout.rate, speech.rate)
    }

    // MARK: The voice the person chose

    private func choosing(_ identifier: String, for language: String) -> VoiceChoices {
        var choices = VoiceChoices()
        choices[language] = "com.apple.voice." + identifier
        return choices
    }

    private let english: [(String, String, NarrationVoice.Quality)] = [
        ("Ava", "en-US", .premium), ("Kate", "en-GB", .premium), ("Zoe", "en-US", .premium), ("Samantha", "en-US", .standard)
    ]

    private func english(_ chosen: VoiceChoices = VoiceChoices()) -> NarrationCasting {
        NarrationCasting(voices: english.map { voice($0.0, $0.1, $0.2) }, preferredLanguages: ["en-US"], chosen: chosen)
    }

    func testTheChosenVoiceReadsCaptionsAndTitles() {
        XCTAssertEqual(narrator(english(), "en"), "Ava")
        let casting = english(choosing("Kate", for: "en"))
        XCTAssertEqual(narrator(casting, "en"), "Kate")
        XCTAssertEqual(narrator(casting, "en-US"), "Kate", "also where the comic names an accent")
        XCTAssertEqual(casting.sound(for: line("en", kind: .title))?.voice, "com.apple.voice.Kate")
    }

    func testAChoiceForAnotherLanguageChangesNothing() {
        XCTAssertEqual(narrator(english(choosing("Kate", for: "hi")), "en"), "Ava")
        let casting = NarrationCasting(voices: [voice("Ava", "en-US"), voice("Lekha", "hi-IN")],
                                       chosen: VoiceChoices(stored: #"{"hi":"com.apple.voice.Ava"}"#))
        XCTAssertEqual(narrator(casting, "hi"), "Lekha", "a voice that does not speak the language never reads it")
    }

    func testAVoiceThatWasRemovedCountsAsAutomatic() {
        XCTAssertEqual(narrator(english(choosing("Serena", for: "en")), "en"), "Ava")
    }

    func testMandarinAndCantoneseAreChosenApart() {
        let voices = [voice("Sinji", "zh-HK"), voice("Wong", "zh-HK"), voice("Tingting", "zh-CN"), voice("Lili", "zh-CN")]
        var chosen = choosing("Wong", for: "zh-HK")
        XCTAssertEqual(narrator(NarrationCasting(voices: voices, chosen: chosen), "yue"), "Wong")
        XCTAssertEqual(narrator(NarrationCasting(voices: voices, chosen: chosen), "zh"), "Lili", "Mandarin stays Automatic")
        chosen["zh"] = "com.apple.voice.Wong"
        XCTAssertEqual(narrator(NarrationCasting(voices: voices, chosen: chosen), "zh"), "Lili",
                       "a Cantonese voice does not read Mandarin")
    }

    func testCharactersKeepTheirVoicesWhoeverNarrates() throws {
        let lines = (1...12).map { line("en", kind: .speech, speaker: "c_\($0)") }
        let automatic = try lines.map { try XCTUnwrap(english().sound(for: $0)) }
        XCTAssertEqual(Set(automatic.map(\.voice)), ["com.apple.voice.Kate", "com.apple.voice.Zoe"])
        // The one who spoke with Kate's voice takes Ava's, which the narrator no longer needs.
        let withKate = try lines.map { try XCTUnwrap(english(choosing("Kate", for: "en")).sound(for: $0)) }
        for (before, after) in zip(automatic, withKate) {
            XCTAssertEqual(after.voice, before.voice == "com.apple.voice.Kate" ? "com.apple.voice.Ava" : before.voice)
            XCTAssertEqual([after.pitch, after.rate, after.volume], [before.pitch, before.rate, before.volume])
        }
        // A plainer voice was chosen: nobody else speaks worse for it.
        let withSamantha = english(choosing("Samantha", for: "en"))
        XCTAssertEqual(narrator(withSamantha, "en"), "Samantha")
        XCTAssertEqual(try lines.map { try XCTUnwrap(withSamantha.sound(for: $0)) }, automatic)
    }

    func testTheOnlyGoodVoiceSpeaksTheCharactersToo() throws {
        let casting = NarrationCasting(voices: [voice("Ava", "en-US", .premium), voice("Fred", "en-US")],
                                       chosen: choosing("Ava", for: "en"))
        XCTAssertEqual(casting.sound(for: line("en", kind: .speech, speaker: "c_1"))?.voice, "com.apple.voice.Ava")
        let plain = NarrationCasting(voices: [voice("Ava", "en-US", .premium), voice("Fred", "en-US")],
                                     chosen: choosing("Fred", for: "en"))
        XCTAssertEqual(narrator(plain, "en"), "Fred")
        XCTAssertEqual(plain.sound(for: line("en", kind: .speech, speaker: "c_1"))?.voice, "com.apple.voice.Ava")
    }

    func testTheListOfVoices() {
        let robot = voice("Eddy", "en-US", identifier: "com.apple.eloquence.en-US.Eddy")
        let voices = [
            voice("Samantha", "en-US"), voice("Kate (Enhanced)", "en-GB", .enhanced), voice("Ava (Premium)", "en-US", .premium),
            voice("Samantha", "en-US", identifier: "com.apple.voice.super-compact.Samantha"), robot,
            voice("Bubbles", "en-US", unsuitable: true), voice("Lekha", "hi-IN")
        ]
        let casting = NarrationCasting(voices: voices, preferredLanguages: ["en-US"])
        XCTAssertEqual(casting.choices(for: "en").map(\.title), ["Ava (Premium)", "Kate (Enhanced)", "Samantha"],
                       "best first, no old synthesizers, no jokes, and no two that read the same")
        XCTAssertEqual(casting.choices(for: "hi").map(\.title), ["Lekha"])
        XCTAssertEqual(casting.choices(for: "te"), [])
        XCTAssertEqual(NarrationCasting(voices: [robot]).choices(for: "en"), [robot], "unless there is nothing else")
        XCTAssertEqual(narrator(NarrationCasting(voices: voices, chosen: VoiceChoices(
            stored: #"{"en":"com.apple.eloquence.en-US.Eddy"}"#)), "en"), "Ava (Premium)", "what is not in the list is not chosen")
    }

    func testAChosenVoiceBehindAnotherOfItsNameReadsAsTheOneInTheList() {
        let old = voice("Samantha", "en-US", identifier: "com.apple.voice.super-compact.Samantha")
        var casting = NarrationCasting(voices: [old], preferredLanguages: ["en-US"],
                                       chosen: VoiceChoices(stored: #"{"en":"\#(old.identifier)"}"#))
        XCTAssertEqual(casting.chosenVoice(for: "en"), old)
        casting = NarrationCasting(voices: [old, voice("Samantha", "en-US"), voice("Ava", "en-US", .premium)],
                                   preferredLanguages: ["en-US"], chosen: casting.chosen)
        XCTAssertEqual(casting.choices(for: "en").map(\.title), ["Ava (Premium)", "Samantha"])
        XCTAssertEqual(casting.chosenVoice(for: "en"), casting.choices(for: "en").last, "still Samantha in the list")
        XCTAssertEqual(narrator(casting, "en"), "Samantha", "and that one reads")
    }

    func testTheListShowsAutomaticWhereTheAppChooses() {
        XCTAssertNil(english().chosenVoice(for: "en"))
        XCTAssertNil(english(choosing("Serena", for: "en")).chosenVoice(for: "en"), "removed")
        XCTAssertNil(english(choosing("Kate", for: "hi")).chosenVoice(for: "en"))
        XCTAssertEqual(english(choosing("Kate", for: "en")).chosenVoice(for: "en-GB")?.name, "Kate")
    }

    func testAVoicesNameSaysItsQualityOnce() {
        XCTAssertEqual(voice("Ava", "en-US", .premium).title, "Ava (Premium)")
        XCTAssertEqual(voice("Anna (Erweitert)", "de-DE", .enhanced).title, "Anna (Enhanced)")
        XCTAssertEqual(voice("Daniel", "en-GB").title, "Daniel")
    }

    // MARK: The rendered sound

    func testAWaveIsPlayable() {
        var sound = WaveSound(sampleRate: 22_050)
        sound.append([0, 1, -2] as [Int16])
        sound.append(floats: [1, -1, 3, .nan, 0.5] as [Float])
        XCTAssertEqual(sound.samples, [0, 1, -2, 32_767, -32_767, 32_767, 0, 16_383])
        let data = [UInt8](sound.data)
        XCTAssertEqual(data.count, 44 + 16)
        XCTAssertEqual(Array(data[0..<4]), Array("RIFF".utf8))
        XCTAssertEqual(Array(data[4..<8]), [52, 0, 0, 0])
        XCTAssertEqual(Array(data[8..<16]), Array("WAVEfmt ".utf8))
        XCTAssertEqual(Array(data[24..<28]), [0x22, 0x56, 0, 0], "22,050 samples a second")
        XCTAssertEqual(Array(data[36..<44]), Array("data".utf8) + [16, 0, 0, 0])
        XCTAssertEqual(Array(data[46..<50]), [1, 0, 0xfe, 0xff], "little endian")
    }

    func testSilenceHasALength() {
        let silence = WaveSound.silence(seconds: 0.5, sampleRate: 8_000)
        XCTAssertEqual(silence.samples.count, 4_000)
        XCTAssertEqual(silence.seconds, 0.5, accuracy: 0.0001)
        XCTAssertEqual(WaveSound.silence(seconds: 0).samples.count, 1)
    }

    // MARK: A recording that takes too long

    @MainActor
    func testTheFirstAnswerCounts() async {
        let quick = Task { 7 }
        let answer = await FirstAnswer<Int?>.value(of: quick, within: 5)
        XCTAssertEqual(answer, 7)
        let slow = Task { () -> Int in
            try? await Task.sleep(for: .seconds(0.3))
            return 9
        }
        let late = await FirstAnswer<Int?>.value(of: slow, within: 0.02)
        XCTAssertNil(late)
        let kept = await slow.value
        XCTAssertEqual(kept, 9, "the late answer is still there")
    }
}
