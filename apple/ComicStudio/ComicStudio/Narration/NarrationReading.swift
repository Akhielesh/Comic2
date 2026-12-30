import UIKit

/// Everything the narrator needs to know about a book it reads: the words of the edition on screen, the page shown, how
/// to turn to another, and what the lock screen may say.
struct NarrationReading {
    /// The comic's id, where the reading may leave its line on this device.
    let comic: String?
    let title: String
    /// The byline, when the author shows it.
    let creator: String?
    /// What is heard, under the title: Read to me, or the Table read of the person's own comic.
    let album: String
    /// In its 1080-pixel copy where there is one: the lock screen shows no more.
    let coverURL: URL?
    let script: NarrationScript
    /// The position of the page shown in the script's pages.
    let page: Int
    /// Turns to a page, and says its name to VoiceOver when asked to.
    let turn: @MainActor (_ page: Int, _ isAnnounced: Bool) -> Void
    /// The book is read to its end.
    let finished: (@MainActor () -> Void)?
}

/// The person's Read to me choices on this device.
enum ReadToMePreferences {
    static let speedKey = "ComicStudio.readToMe.speed"
    static let skipsSoundEffectsKey = "ComicStudio.readToMe.skipsSoundEffects"
    /// On until it is switched off.
    static let followsPanelsKey = "ComicStudio.readToMe.followsPanels"
    /// The narrator's voice for each language, as `VoiceChoices` writes it.
    static let voicesKey = "ComicStudio.readToMe.voices"

    static var speed: NarrationSpeed {
        get { NarrationSpeed(nearest: UserDefaults.standard.double(forKey: speedKey)) }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: speedKey) }
    }

    static var skipsSoundEffects: Bool { UserDefaults.standard.bool(forKey: skipsSoundEffectsKey) }

    static var voices: VoiceChoices { VoiceChoices(stored: UserDefaults.standard.string(forKey: voicesKey) ?? "") }
}

/// What a published line may tell besides its words. `PublishedNarrationLine` answers with its own properties of these
/// names where it has them; without them the narrator reads every line in one voice and marks no panel.
protocol NarrationLineFacts {
    var key: String? { get }
    var kind: NarrationLineKind { get }
    var speaker: String? { get }
    var name: SpeakerName? { get }
    var place: NarrationPlace? { get }
}

extension NarrationLineFacts {
    var key: String? { nil }
    var kind: NarrationLineKind { .caption }
    var speaker: String? { nil }
    var name: SpeakerName? { nil }
    var place: NarrationPlace? { nil }
}

extension PublishedNarrationLine: NarrationLineFacts {}

/// The byline, answered by `PublishedBook` in the same way.
protocol NarratedBookFacts {
    var creator: String? { get }
}

extension NarratedBookFacts {
    var creator: String? { nil }
}

extension PublishedBook: NarratedBookFacts {}

extension PublishedBookPage {
    var hasWordsToRead: Bool { !isWithheld && !narrationLines.isEmpty }

    fileprivate var narrationSource: NarrationScript.SourcePage {
        NarrationScript.SourcePage(id: id, lines: isWithheld ? [] : narrationLines.map { line in
            NarrationScript.SourceLine(key: line.key, text: line.text, language: line.language, clip: line.clipURL,
                                       kind: line.kind, speaker: line.speaker, name: line.name, place: line.place)
        })
    }
}

extension ReadToMeContext {
    /// Whether this edition has anything to read; without it there is no Read to me.
    var hasWords: Bool { pages.contains(where: \.hasWordsToRead) }

    var reading: NarrationReading {
        // The lock screen is anybody's to see: of the person's own comic it says no more than that it is one.
        let isOwn = book.own != nil
        let script = NarrationScript(edition: language, pages: pages.map(\.narrationSource),
                                     skipsSoundEffects: ReadToMePreferences.skipsSoundEffects)
        return NarrationReading(
            comic: keptComic,
            title: isOwn ? "Your comic" : book.title(in: language),
            creator: isOwn ? nil : creator ?? book.creator,
            album: isOwn && script.hasRecordings ? "Table read" : "Read to me",
            coverURL: isOwn ? nil : pages.lazy.compactMap(\.picture).first?.url(of: .medium),
            script: script,
            page: index,
            turn: { position, isAnnounced in
                guard pages.indices.contains(position) else { return }
                turn(pages[position])
                if isAnnounced {
                    UIAccessibility.post(notification: .pageScrolled,
                                         argument: pages[position].spokenLabel(lastNumber: pages.last?.number ?? 0))
                }
            },
            finished: finished
        )
    }
}
