import Foundation

/// The way on after the last page of one of the person's own comics (EXPERIENCE § 5.7): what the End card's filled
/// button says, where it leads, and whether it can now. It only ever leads to a place in the Studio, so nothing starts
/// with it and nothing is spent.
public struct OwnComicWayOn: Sendable, Equatable {
    /// What the button says: the step, in the words of the comic's card in My comics, where one is known.
    public let words: String
    /// What the tap does, for VoiceOver.
    public let hint: String
    /// The place in the Studio it opens. Nil where the Studio lies under the reader, which then only closes and leaves
    /// it as it was.
    public let path: StudioPath?
    /// Only the way back needs no connection.
    public let isOn: Bool

    /// What stands under the button while it is off.
    public static let needsConnection = "Needs a connection"

    /// What Voice Control knows it by.
    public var names: [String] { [words, "Studio", "Next"] }

    /// `comics` is what My comics has. A step in a list that is not `isCurrent` may be done by now, so it is not named.
    /// Without a connection the words stay as they are, as they do on the comic's card.
    public init(after comic: UUID, in comics: [MyComic]?, isCurrent: Bool, isOffline: Bool, isOverStudio: Bool) {
        guard !isOverStudio else {
            words = "Back to the studio"
            hint = "The studio is as you left it."
            path = nil
            isOn = true
            return
        }
        let id = comic.uuidString.lowercased()
        let step = isCurrent ? comics?.first { $0.id == id }?.nextStep : nil
        words = step?.words ?? "Open in the studio"
        hint = step?.hint ?? "Opens the comic in the studio."
        path = .comic(comic, task: step?.task)
        isOn = !isOffline
    }
}
