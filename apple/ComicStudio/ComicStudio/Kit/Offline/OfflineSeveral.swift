import Foundation

/// The issues of a series, or the stories of a collection, that one yes keeps offline: which ones it is about, what the
/// person is asked and what is said at the end.
public struct OfflineSeveral: Equatable, Sendable {
    /// The series' own slug.
    public let id: String
    public let isCollection: Bool
    /// The ones that are not on this device and not on their way, in the order of the series.
    public let comics: [String]
    /// How many are here already, and how many there are.
    public let kept: Int
    public let total: Int

    /// `issues` are the ones the page lists, so none that is hidden or whose creator is blocked. One that is still to come
    /// does not count, nor does one that `filter` leaves out.
    public init(id: String, isCollection: Bool, issues: [SetIssue], filter: LibraryFilter, now: Date,
                state: (String) -> OfflineState) {
        let open = issues.filter { issue in
            issue.isOut(at: now) && (filter == .all || issue.comic.map(filter.includes) == true)
        }
        var missing: [String] = []
        var kept = 0
        for issue in open {
            switch state(issue.slug) {
            case .notKept, .unfinished: missing.append(issue.slug)
            case .kept: kept += 1
            case .downloading: break
            }
        }
        self.id = id
        self.isCollection = isCollection
        comics = missing
        self.kept = kept
        total = open.count
    }

    /// What the server said about one of them.
    public enum Answer: Equatable, Sendable {
        /// `bytes` is what is still to download, nil when nobody could say.
        case ready(bytes: Int?, lettersOnline: Bool)
        case refused

        /// All of it has been read already, so there is nothing to download.
        public var isHere: Bool {
            if case .ready(bytes: 0, _) = self { return true }
            return false
        }
    }

    /// The question before anything downloads.
    public func question(_ answers: [Answer], device: String) -> (title: String, detail: String) {
        var sizes: [Int?] = []
        var lettersOnline = false
        for case .ready(let bytes, let letters) in answers {
            sizes.append(bytes)
            lettersOnline = lettersOnline || letters
        }
        let refused = answers.count - sizes.count
        let words = [size(sizes),
                     kept == 0 ? nil : "\(kept) of \(total) \(kept == 1 ? "is" : "are") already on this \(device).",
                     refused == 0 ? nil : "\(count(refused)) can’t be kept offline right now.",
                     lettersOnline ? OfflineWords.lettering : nil]
        return ("Keep \(count(sizes.count)) offline?", words.compactMap { $0 }.joined(separator: " "))
    }

    /// Never invented: what is not known is said.
    private func size(_ sizes: [Int?]) -> String {
        let known = sizes.compactMap { $0 }
        let bytes = known.reduce(0, +)
        let unknown = sizes.count - known.count
        if unknown == 0 { return "About \(OfflineWords.size(bytes))." }
        if known.isEmpty {
            return unknown == 1 ? "Its size isn’t known until it has downloaded."
                : "Their size isn’t known until they have downloaded."
        }
        return (bytes > 0 ? "At least \(OfflineWords.size(bytes)). " : "") + "The size of \(count(unknown)) isn’t known."
    }

    private func count(_ number: Int) -> String { Self.count(number, isCollection: isCollection) }

    static func count(_ number: Int, isCollection: Bool) -> String {
        let one = isCollection ? "story" : "issue", many = isCollection ? "stories" : "issues"
        return number == 1 ? "1 \(one)" : "\(number) \(many)"
    }

    /// After the yes.
    public static func started(_ number: Int, isCollection: Bool) -> String {
        "Keeping \(count(number, isCollection: isCollection)) offline"
    }

    // The choices in the page's menu.

    public static func keepTitle(isCollection: Bool) -> String {
        "Keep all \(isCollection ? "stories" : "issues") offline"
    }
    public static let checkingTitle = "Checking the sizes…"
    public static let stopTitle = "Stop keeping"
    public static let needsConnection = "Needs a connection"
}

/// The comics one yes has asked for, written down until the person has heard how it ended: they go on downloading while
/// the app is closed.
public struct OfflineBatch: Codable, Equatable, Identifiable, Sendable {
    /// The series' own slug.
    public let id: String
    public let isCollection: Bool
    public fileprivate(set) var comics: [String]
    /// The ones that could not be kept from the start. They count too.
    public let refused: Int

    public init(id: String, isCollection: Bool, comics: [String], refused: Int) {
        self.id = id
        self.isCollection = isCollection
        self.comics = comics
        self.refused = max(0, refused)
    }

    var isSound: Bool { ([id] + comics).allSatisfy(LibraryComic.isSlug) && !comics.isEmpty && refused >= 0 }

    /// The person took one back. It is not missing at the end then.
    mutating func leave(_ slug: String) { comics.removeAll { $0 == slug } }

    /// How it ended.
    public struct Result: Equatable, Sendable {
        public let isCollection: Bool
        public let kept: Int
        public let total: Int

        public init(isCollection: Bool, kept: Int, total: Int) {
            self.isCollection = isCollection
            self.kept = kept
            self.total = total
        }

        /// "4 issues kept offline", or "3 of 4 issues kept offline".
        public func note(isOutOfRoom: Bool, device: String) -> String {
            let all = OfflineSeveral.count(total, isCollection: isCollection)
            let words: String
            if kept >= total {
                words = all + " kept offline"
            } else if kept > 0 {
                words = "\(kept) of \(all) kept offline"
            } else if total == 1 {
                words = "The \(isCollection ? "story" : "issue") couldn’t be kept offline"
            } else {
                words = "None of the \(all) could be kept offline"
            }
            return isOutOfRoom ? words + ". There isn’t enough room on this \(device)." : words
        }
    }
}
