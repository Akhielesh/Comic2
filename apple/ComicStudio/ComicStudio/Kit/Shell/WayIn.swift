import Foundation

/// A way into the app from outside it (EXPERIENCE § 2.9): a Home Screen quick action or an App Shortcut. Each one opens
/// something and does nothing else: none spends, approves or publishes.
public enum WayIn: String, Sendable, CaseIterable {
    case continueReading, newComic, search, library, readToMe

    private static let quickActionPrefix = "ai.dreamstreamstudio.comicstudio."

    /// The name the Home Screen gives back when its quick action is chosen.
    public var quickAction: String { Self.quickActionPrefix + rawValue }

    public init?(quickAction: String) {
        guard quickAction.hasPrefix(Self.quickActionPrefix) else { return nil }
        self.init(rawValue: String(quickAction.dropFirst(Self.quickActionPrefix.count)))
    }

    /// The quick actions in their order. Continue reading is there only while there is something to continue.
    public static func quickActions(hasUnfinished: Bool) -> [WayIn] {
        hasUnfinished ? [.continueReading, .newComic, .search] : [.newComic, .search]
    }

    public enum Destination: Equatable, Sendable {
        /// What was asked for is what is open.
        case stay
        /// The reader, at the comic's kept place.
        case comic(LibraryComic, aloud: Bool)
        /// The comic in the open reader, by its slug or the name one of the person's own is asked for by.
        case readOpenComicAloud(String)
        case library, search
        /// The sheet that asks what the comic is about.
        case newComic
        /// Making a comic needs an account; the sheet follows once somebody is signed in.
        case signInThenNewComic
    }

    /// Where this leads. `openComic` is the comic in the reader now, also one of the person's own, and `unfinished` the
    /// newest one this device keeps a place in; without either, reading starts in the Library. The Home Screen shows the
    /// title of `unfinished` (`namesComic`), so that comic opens, also over another one; a shortcut names none, and the
    /// comic being read stays.
    public func destination(isSignedIn: Bool, openComic: String?, unfinished: LibraryComic?,
                            namesComic: Bool) -> Destination {
        switch self {
        case .continueReading:
            if let openComic, !namesComic || unfinished == nil || unfinished?.id == openComic { return .stay }
            return unfinished.map { .comic($0, aloud: false) } ?? .library
        case .readToMe:
            if let openComic { return .readOpenComicAloud(openComic) }
            return unfinished.map { .comic($0, aloud: true) } ?? .library
        case .newComic:
            return isSignedIn ? .newComic : .signInThenNewComic
        case .search:
            return .search
        case .library:
            return .library
        }
    }
}
