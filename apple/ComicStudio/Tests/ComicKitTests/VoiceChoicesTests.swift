import XCTest
@testable import ComicKit

/// The narrator's voice kept for each language, and where Settings has more voices.
final class VoiceChoicesTests: XCTestCase {
    func testAChoiceIsKeptForItsLanguage() {
        var choices = VoiceChoices()
        XCTAssertEqual(choices.stored, "")
        choices["en-GB"] = "ava"
        choices["hi"] = "lekha"
        XCTAssertEqual(choices.stored, #"{"en":"ava","hi":"lekha"}"#)
        let again = VoiceChoices(stored: choices.stored)
        XCTAssertEqual(again, choices)
        XCTAssertEqual(again["en"], "ava", "a language is one, whatever the region")
        XCTAssertEqual(again["en_AU"], "ava")
        XCTAssertNil(again["te"])
    }

    func testAutomaticLeavesNothingBehind() {
        var choices = VoiceChoices(stored: #"{"en":"ava"}"#)
        choices["en-US"] = nil
        XCTAssertEqual(choices.stored, "")
    }

    func testBrokenTextCountsAsEmpty() {
        for text in ["", "ava", "{", "[]", #"{"en":7}"#, #"["en","ava"]"#, "null"] {
            XCTAssertEqual(VoiceChoices(stored: text), VoiceChoices(), text)
        }
    }

    func testCantoneseHasAChoiceOfItsOwn() {
        var choices = VoiceChoices()
        choices["zh-Hans"] = "tingting"
        choices["zh-Hant-HK"] = "sinji"
        XCTAssertEqual(choices["zh-Hant"], "tingting", "Taiwan's edition is read in Mandarin too")
        XCTAssertEqual(choices["yue"], "sinji")
        XCTAssertEqual(choices["cmn"], "tingting")
    }

    func testAChoiceIsNamedAfterItsLanguage() {
        XCTAssertEqual(VoiceChoices.name(of: "en-GB"), "English")
        XCTAssertEqual(VoiceChoices.name(of: "zh-Hant-HK"), "Cantonese")
    }

    func testTheSettingsPageHasTheNameTheSystemGivesIt() {
        XCTAssertEqual(VoiceSettings.path(system: 17), "Settings › Accessibility › Spoken Content › Voices")
        XCTAssertEqual(VoiceSettings.path(system: 18), "Settings › Accessibility › Spoken Content › Voices")
        XCTAssertEqual(VoiceSettings.path(system: 26), "Settings › Accessibility › Read & Speak › Voices")
        XCTAssertEqual(VoiceSettings.path(system: 27), "Settings › Accessibility › Read & Speak › Voices")
    }
}
