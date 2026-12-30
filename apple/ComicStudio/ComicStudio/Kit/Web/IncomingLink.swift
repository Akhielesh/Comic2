import Foundation

/// What a link somebody gives the app leads to (EXPERIENCE § 2.7), decided here for the form that takes a link and for
/// links from outside alike. `WebLink` is about the pages a web view meets, which have rules of their own.
///
/// An address can be a key to a comic (`/c/<slug>`, `/share/<token>`), so nothing of one is printed.
public enum IncomingLink: Equatable, Sendable {
    /// A published comic, series or collection. `PublishedComicLink` reads its page and its language.
    case comic
    /// A comic in the studio, on a step when the link names one.
    case studio(StudioPath)
    case myComics
    /// A read-only share link, which only the browser opens. Never keep it, hand it on or show it anywhere else.
    case shared(Redacted<URL>)
    /// Anything else, among them the front page and the other pages of ours.
    case other

    /// The hosts a comic's link has. The site sends each of these addresses on to the one that shows it.
    fileprivate static let hosts: Set<String> = [
        DreamStreamHosts.comicsHost, "comic.dreamstreamstudio.ai", "dreamstreamstudio.ai", "www.dreamstreamstudio.ai"
    ]

    /// What one address leads to, with no words around it.
    public init(address: String) {
        let address = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard address.utf8.count <= Self.longest, let parts = URLComponents(string: address),
              parts.scheme?.lowercased() == "https", let host = parts.host?.lowercased(), Self.hosts.contains(host),
              parts.user == nil, parts.password == nil, parts.port == nil || parts.port == 443 else {
            self = .other
            return
        }
        if WebLink.isReaderRoute(parts.percentEncodedPath) {
            // As much as `PublishedComicLink` takes.
            self = address.utf8.count <= 600 ? .comic : .other
        } else if let url = Self.sharedAddress(parts) {
            self = .shared(Redacted(url))
        } else {
            self = Self.studioPlace(parts) ?? .other
        }
    }

    /// `/share/<token>`, without anything else the address may carry.
    private static func sharedAddress(_ parts: URLComponents) -> URL? {
        let path = parts.percentEncodedPath
        guard path.hasPrefix("/share/") else { return nil }
        var token = path.dropFirst("/share/".count)
        if token.last == "/" { token = token.dropLast() }
        guard !token.isEmpty, !token.contains("/") else { return nil }
        var address = URLComponents()
        address.scheme = "https"
        address.host = parts.host?.lowercased()
        address.percentEncodedPath = "/share/" + token
        return address.url
    }

    /// A comic in the studio, or My comics. What else My comics' address may say, such as an idea for a new comic, is
    /// for the person who wrote it.
    private static func studioPlace(_ parts: URLComponents) -> IncomingLink? {
        guard ["", "/"].contains(parts.percentEncodedPath) else { return nil }
        func only(_ name: String) -> String? {
            let values = (parts.queryItems ?? []).filter { $0.name == name }
            return values.count == 1 ? values[0].value : nil
        }
        switch only("view") {
        case "dashboard":
            return .myComics
        // The web reads both.
        case "studio", "comicstudio":
            guard let id = only("id").flatMap(UUID.init(uuidString:)) else { return nil }
            return .studio(.comic(id, task: only("task").flatMap(StudioPath.Task.init(rawValue:))))
        default:
            return nil
        }
    }

    // MARK: Pasted words

    /// As much of a pasted text as is looked through.
    private static let longest = 4_000

    /// What a pasted text puts in the form's field: the link among its words, as a message or a note may have one, else
    /// the text itself, for the form to say what is wrong with it. A comic's link comes before any other.
    public static func field(pasting text: String) -> String {
        let words = text.prefix(longest).split(whereSeparator: \.isWhitespace)
        let around = CharacterSet(charactersIn: "<>()[]{}\"'“”‘’«».,;:!?")
        var found: String?
        for word in words.lazy.map({ $0.trimmingCharacters(in: around) }) {
            switch IncomingLink(address: word) {
            case .comic: return word
            case .studio, .myComics, .shared: found = found ?? word
            case .other: break
            }
        }
        return found ?? String(words.joined(separator: " ").prefix(600))
    }

    /// How a link came into the form.
    public enum Entry: Sendable {
        case pasted, typed
    }

    /// Whether it opens without another tap. Only a comic does, and only from the Paste button: that tap says already
    /// what the person wants. Leaving for the studio or for the browser is a choice of its own.
    public func opensAtOnce(_ entry: Entry) -> Bool { self == .comic && entry == .pasted }

    // MARK: What the form says

    /// The line under the field; nil for a comic, which needs none.
    public var sentence: String? {
        switch self {
        case .comic: return nil
        case .studio: return "This link opens a comic in the studio."
        case .myComics: return "This link opens My comics."
        case .shared: return "This is a read-only link. It opens in your browser."
        case .other: return "That isn’t a DreamStream comic link. Copy it again from the comic’s Share button."
        }
    }

    /// The form's one button.
    public var button: String {
        switch self {
        case .comic, .other: return "Open comic"
        case .studio: return "Open in the studio"
        case .myComics: return "Open My comics"
        case .shared: return "Open in browser"
        }
    }

    /// Whether the line shows yet. What a link opens is said as soon as it is one; what is wrong with a text only once
    /// that is longer than any link's beginning, or the person has left the field.
    public func isSaid(of input: String, isLeft: Bool) -> Bool {
        switch self {
        case .comic: return false
        case .studio, .myComics, .shared: return true
        case .other: return !input.isEmpty && (isLeft || input.count >= "https://".count)
        }
    }
}

extension IncomingLink: CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    /// The kind alone.
    public var description: String {
        switch self {
        case .comic: return "a comic"
        case .studio: return "a comic in the studio"
        case .myComics: return "My comics"
        case .shared: return "a read-only link"
        case .other: return "no link of ours"
        }
    }

    public var debugDescription: String { description }
    public var customMirror: Mirror { Mirror(self, children: [], displayStyle: .enum) }
}

/// What stands in the search field: words to look for, or an address. An address is never looked for, sent, remembered or
/// kept, also while it is still being typed or when it is wrong, so there are no `words` then and nothing of it is
/// printed.
public struct SearchEntry: Equatable, Sendable {
    /// The words as they are searched and kept; empty for an address.
    public let words: String
    /// What the address leads to; nil for words.
    public let link: IncomingLink?
    /// The link itself, taken out of the words around it; nil while there is none that leads anywhere.
    public let address: Redacted<String>?
    /// What the rule about a link still being typed goes by.
    private let text: Redacted<String>

    public init(_ text: String) {
        self.text = Redacted(text.trimmingCharacters(in: .whitespacesAndNewlines))
        guard Self.holdsAddress(text) else {
            (words, link, address) = (LibrarySearch.tidy(text), nil, nil)
            return
        }
        let found = IncomingLink.field(pasting: text)
        let link = IncomingLink(address: found)
        (words, self.link, address) = ("", link, link == .other ? nil : Redacted(found))
    }

    /// Whether that is a comic in the studio, which may have to be asked about first.
    public var leadsToStudio: Bool {
        if case .studio = link { return true }
        return false
    }

    /// No title begins like one or names one of our hosts, whatever else stands around it.
    private static func holdsAddress(_ text: String) -> Bool {
        let text = LibrarySearch.fold(text)
        return ["https://", "http://"].contains { text.contains($0) } || IncomingLink.hosts.contains { text.contains($0) }
    }

    /// The one row that stands in the place of results.
    public struct Row: Equatable, Sendable {
        public let title: String
        public let facts: String?
    }

    /// Nil for words, and for an address that leads nowhere. My comics opens without a connection too.
    public func row(isOffline: Bool, isKept: Bool) -> Row? {
        let isOutOfReach = isOffline && !isKept && link != .myComics
        switch link {
        case .comic:
            return Row(title: "Open this comic", facts: isOutOfReach ? OfflineSeveral.needsConnection : nil)
        case .studio, .myComics, .shared:
            guard let link else { return nil }
            return Row(title: link.button, facts: isOutOfReach ? OfflineSeveral.needsConnection : link.sentence)
        case .other, nil:
            return nil
        }
    }

    /// The line under the field about an address that leads nowhere, as the form for a link has it.
    public func trouble(isLeft: Bool) -> String? {
        guard link == .other, IncomingLink.other.isSaid(of: text.value, isLeft: isLeft) else { return nil }
        return IncomingLink.other.sentence
    }
}

extension SearchEntry: CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    /// The kind alone, also of words: what somebody looks for is not for a log either.
    public var description: String { link?.description ?? "words" }
    public var debugDescription: String { description }
    public var customMirror: Mirror { Mirror(self, children: [], displayStyle: .struct) }
}

/// What a link to a comic in the studio does next.
public enum StudioLinkStep: Equatable, Sendable {
    /// Nobody is signed in: the sign-in sheet comes first, and the link goes on after it.
    case signIn
    /// My comics does not have this one, which may be new or somebody else's: the server is asked once.
    case ask
    case openStudio
    case sayNotInAccount

    /// Only a clear no keeps the studio closed. Without a connection, or without an answer that can be read, it opens and
    /// says so itself.
    public init(isSignedIn: Bool, isInMyComics: Bool, answer: OwnComicOutcome? = nil) {
        if !isSignedIn {
            self = .signIn
        } else if isInMyComics {
            self = .openStudio
        } else if let answer {
            self = answer == .notFound ? .sayNotInAccount : .openStudio
        } else {
            self = .ask
        }
    }
}
