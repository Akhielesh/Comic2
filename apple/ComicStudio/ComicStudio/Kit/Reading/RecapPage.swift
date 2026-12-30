import Foundation

/// The page with the story so far, which an issue of a series can have after its cover, before the one about its cast.
/// Like that one it has no number. Its words are for the eye: the web does not read them aloud, and neither does the app.
public struct RecapPage: Equatable, Sendable {
    /// What the web calls the page.
    public static let id = "previously"
    public static let title = "Previously…"
    /// Its place among the pages (`CastPage.place`).
    public static let place = -2

    /// The author's words, in the comic's own language in every edition.
    public let text: String

    /// nil where the author has it off or wrote nothing: the book has no such page then.
    public init?(isOn: Bool?, text: String?) {
        let words = (text ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard isOn == true, !words.isEmpty else { return nil }
        self.text = words
    }
}
