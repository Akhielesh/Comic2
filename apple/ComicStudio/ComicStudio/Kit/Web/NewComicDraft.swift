import Foundation

/// One of the studio's story starters: an idea to begin with, for somebody who has none yet. The words are the web's own
/// (`STORY_STARTERS` and `STORY_SEEDS`), which New comic there fills in by the starter's id.
public struct StoryStarter: Sendable, Hashable, Identifiable {
    public let id: String
    public let title: String
    public let words: String

    /// The web gives two of them the title "The smallest rescuer". One goes by its story's own name here, so that no two
    /// rows of one list read the same.
    public static let all: [StoryStarter] = [
        StoryStarter(id: "last-tram", title: "The night tram",
                     words: "A night tram stops at a platform missing from every map. One passenger recognizes it."),
        StoryStarter(id: "hello-europa", title: "A signal from the ice",
                     words: "An astronaut hears a familiar voice beneath the ice of Europa. "
                        + "The nearest station has been empty for years."),
        StoryStarter(id: "a-small-giant", title: "A small giant",
                     words: "When a storm washes away the forest bridge, a mouse finds a way across "
                        + "that the larger animals overlooked."),
        StoryStarter(id: "smallest-rescuer", title: "The smallest rescuer",
                     words: "A tiny mouse finds a hedgehog shivering in the rain, "
                        + "and with a little help from an owl keeps them both warm."),
        StoryStarter(id: "paper-boat", title: "The paper boat",
                     words: "Two friends race along the canal at dusk to catch a paper boat before the rain comes."),
        StoryStarter(id: "robot-friend", title: "A robot friend in space",
                     words: "An astronaut on an icy moon frees a little robot rover from the ice, "
                        + "and the two become friends under Jupiter.")
    ]
}

/// What somebody has written or chosen for a new comic, before the studio opens with it. Holds a person's own words:
/// never log one.
public struct NewComicDraft: Sendable, Equatable {
    /// The longest idea a studio address carries, counted as the web counts it.
    public static let longestIdea = 4_000

    public var idea = ""
    public private(set) var starter: StoryStarter?

    public init() {}

    /// The idea as far as it fits, never ending inside a character.
    public static func limited(_ idea: String) -> String {
        guard idea.utf16.count > longestIdea else { return idea }
        var end = idea.startIndex
        var length = 0
        while end < idea.endIndex {
            length += idea[end].utf16.count
            guard length <= longestIdea else { break }
            end = idea.index(after: end)
        }
        return String(idea[..<end])
    }

    /// Nothing more fits.
    public var isFull: Bool { idea.utf16.count >= Self.longestIdea }

    /// Chooses a starter, or lets go of it when it is the one chosen.
    public mutating func choose(_ starter: StoryStarter) {
        self.starter = self.starter == starter ? nil : starter
    }

    /// Whether there is something to open the studio with.
    public var canContinue: Bool {
        starter != nil || !idea.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Whether Continue leads anywhere now: without a connection the studio would only be empty.
    public func canContinue(isOffline: Bool) -> Bool { canContinue && !isOffline }

    /// The line under Continue.
    public static func line(isOffline: Bool) -> String {
        isOffline ? "You’re offline. Your story stays here until you’re back." : "Nothing is drawn until you say so."
    }

    /// Whether the keyboard comes up with the sheet. Not over a story that is chosen already, and not on a small iPhone,
    /// where nothing of the stories would be left in sight.
    public func opensWriting(sheetHeight: Double, isPhone: Bool) -> Bool {
        starter == nil && (!isPhone || sheetHeight >= 700)
    }

    /// New comic in the studio with these words in it. They wait there: nothing is sent, drawn or spent by opening it.
    public var path: StudioPath { .newComic(starter: starter?.id, idea: idea) }
}
