import Foundation

/// A place in the Studio the app may open it at (docs/ios/README.md § 3.5; services/studioPaths.ts). A part that is
/// unknown or malformed is left out, as on the web, so a path always opens something: at worst the plain Studio. Nothing
/// in a path spends, publishes, shares or sends. Holds a person's own words (`idea`): never log one.
public struct StudioPath: Sendable, Hashable {
    /// The step of a comic the Studio opens on.
    public enum Task: String, Sendable, CaseIterable {
        case conversation, pages, cast, style, story, languages, read, share, bench, premiere
    }

    /// The path, query and fragment, as they go in the address.
    public let string: String

    /// The Studio's own start.
    public static let home = StudioPath(checked: "/")

    /// A comic, on a step when one is named.
    public static func comic(_ id: UUID, task: Task? = nil) -> StudioPath {
        StudioPath(checked: "/?view=studio&id=" + id.uuidString.lowercased() + (task.map { "&task=" + $0.rawValue } ?? ""))
    }

    /// The person's comics on the web: their list, or New comic for somebody with none yet. No address opens New comic
    /// for everybody without something to start it with.
    public static let comics = StudioPath(checked: "/?view=dashboard")

    /// New comic, started from a Studio Original's look or page design, a style preset, a story starter or an idea. With
    /// none of them it is only `comics`.
    public static func newComic(look: String? = nil, design: String? = nil, preset: String? = nil,
                                starter: String? = nil, idea: String? = nil) -> StudioPath {
        var string = comics.string
        for (name, value) in [("look", look), ("design", design), ("preset", preset)] {
            // A Studio Original's look and page design go by its slug, which has capitals; no preset does.
            if let value, value.isWhole("[a-z0-9][a-z0-9-]{0,79}")
                || (name != "preset" && StudioOriginals.edition(value) != nil) {
                string += "&" + name + "=" + value
            }
        }
        if let starter, StoryStarter.all.contains(where: { $0.id == starter }) { string += "&starter=" + starter }
        if let idea = idea?.trimmingCharacters(in: .whitespacesAndNewlines), !idea.isEmpty,
           idea.utf16.count <= NewComicDraft.longestIdea,
           let encoded = idea.addingPercentEncoding(withAllowedCharacters: unreserved) {
            // Only in the fragment, so it never reaches a server.
            string += "#idea=" + encoded
        }
        return StudioPath(checked: string)
    }

    /// Reads a path such as `/?view=studio&id=<uuid>&task=pages`; nil when it names no place of the Studio's.
    public init?(_ raw: String) {
        // The longest idea in a script outside Latin takes nine characters for each letter.
        guard raw.utf8.count <= 40_000, raw.hasPrefix("/"), !raw.hasPrefix("//"), let parts = URLComponents(string: raw),
              parts.scheme == nil, parts.host == nil, parts.percentEncodedPath == "/" else { return nil }
        var values: [String: String] = [:]
        for item in parts.queryItems ?? [] {
            // A name given twice has no one meaning.
            guard values.updateValue(item.value ?? "", forKey: item.name) == nil else { return nil }
        }
        switch values["view"] {
        case nil:
            self = .home
        case "dashboard":
            var idea: String?
            if let fragment = parts.percentEncodedFragment, fragment.hasPrefix("idea=") {
                let encoded = fragment.dropFirst("idea=".count).prefix { $0 != "&" }
                idea = encoded.replacingOccurrences(of: "+", with: " ").removingPercentEncoding
            }
            self = .newComic(look: values["look"], design: values["design"], preset: values["preset"],
                             starter: values["starter"], idea: idea)
        case "studio":
            guard let id = values["id"].flatMap(UUID.init(uuidString:)) else { return nil }
            self = .comic(id, task: values["task"].flatMap(Task.init(rawValue:)))
        case "settings":
            self = StudioPath(checked: "/?view=settings")
        default:
            return nil
        }
    }

    /// The place the app asked a page for at `url`, with what it starts with.
    public init?(asked url: URL) {
        guard WebLink.isComicsSite(url), var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return nil
        }
        parts.scheme = nil
        parts.host = nil
        parts.port = nil
        self.init(parts.string ?? "")
    }

    /// Where to come back to after the page or the app ended at `url`: the same view and comic, without the parts that
    /// act once (a step, a starter, an idea) and never a sign-in address.
    public init?(resuming url: URL) {
        guard WebLink.isComicsSite(url), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.percentEncodedPath == "/" || parts.percentEncodedPath.isEmpty else { return nil }
        let items = parts.queryItems ?? []
        guard let view = items.first(where: { $0.name == "view" })?.value else {
            self = .home
            return
        }
        switch view {
        case "dashboard", "gallery", "settings":
            self.init(checked: "/?view=" + view)
        case "studio", "comicstudio":
            guard let id = items.first(where: { $0.name == "id" })?.value.flatMap(UUID.init(uuidString:)) else {
                return nil
            }
            self = .comic(id)
        default:
            self = .home
        }
    }

    public var url: URL {
        URL(string: "https://" + DreamStreamHosts.comicsHost + string) ?? DreamStreamHosts.comics
    }

    /// The comic it opens, in lower case as My comics keeps it; nil for a place that is no comic.
    public var comicID: String? {
        URLComponents(string: string)?.queryItems?.first { $0.name == "id" }?.value
    }

    /// Whether opening it again does something again: a step, or words for New comic. A plain place is only a place,
    /// and a Studio already there stays as it is.
    public var actsOnce: Bool {
        guard let parts = URLComponents(string: string) else { return false }
        if parts.fragment != nil { return true }
        return (parts.queryItems ?? []).contains { $0.name != "view" && $0.name != "id" }
    }

    /// Whether it opens New comic with something in it: a look, a page design, a preset, a starter or an idea.
    public var startsComic: Bool { string.hasPrefix(Self.comics.string) && string != Self.comics.string }

    /// Whether the person goes there to begin a new comic: New comic with something in it, or the plain start of it, where
    /// drawings and a whole script go in.
    public var beginsComic: Bool { self == .comics || startsComic }

    /// Whether the studio lies over My comics there, so that closing it shows the comic, or the new one, among the others.
    /// Any other place comes back to the tab it was opened from.
    public var isOverMyComics: Bool { comicID != nil || beginsComic }

    /// Whether a page at `url` already shows this place.
    public func isShown(at url: URL?) -> Bool {
        guard !actsOnce, let url else { return false }
        return StudioPath(resuming: url) == self
    }

    private init(checked string: String) {
        self.string = string
    }

    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    )
}
