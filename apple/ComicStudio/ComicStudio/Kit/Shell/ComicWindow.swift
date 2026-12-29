import Foundation

/// A window asked for with a cover's Open in New Window (EXPERIENCE § 2.10): it starts on that comic, and from then on
/// it is a window like any other, with its own tabs and its own place.
public struct ComicWindow: Codable, Hashable, Sendable {
    /// Each request is a window of its own. For a value that some window already has, the system only brings that window
    /// forward, whatever it has moved on to since.
    public let id: UUID
    private let link: URL

    /// Nil for anything but a public comic's link.
    public init?(comic url: URL, id: UUID = UUID()) {
        guard case .reader(let link)? = PresentationRoute.readerRoute(for: url) else { return nil }
        self.id = id
        self.link = link
    }

    /// The comic in the reader. The system keeps the value with the window, so its link is checked again.
    public var route: PresentationRoute? { PresentationRoute.readerRoute(for: link) }

    /// What a window shows over its tabs as it opens: its comic the first time, and after that what it was left with,
    /// which is nothing once the comic was closed.
    public static func opening(of window: ComicWindow?, hasOpenedBefore: Bool,
                               saved: PresentationRoute?) -> PresentationRoute? {
        guard let window, !hasOpenedBefore else { return saved }
        return window.route
    }
}
