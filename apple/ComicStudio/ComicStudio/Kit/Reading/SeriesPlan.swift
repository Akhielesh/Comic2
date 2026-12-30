import Foundation

/// An issue of a series, or a story of a collection, as the set's own page lists it.
public struct SetIssue: Equatable, Hashable, Identifiable, Sendable {
    public let slug: String
    public let number: Int
    public let title: String
    /// Nil when the answer does not say.
    public let pages: Int?
    public let rating: String?
    public let cover: URL?
    public let isLandscape: Bool
    /// When it comes out, for one that was still to come when the list was written.
    public let arrives: Date?
    /// It is still to come, and the list does not say when in a way that can be read.
    public let isUndated: Bool

    public init(slug: String, number: Int, title: String, pages: Int? = nil, rating: String? = nil, cover: URL? = nil,
                isLandscape: Bool = false, arrives: Date? = nil, isUndated: Bool = false) {
        self.slug = slug
        self.number = number
        self.title = title
        self.pages = pages.flatMap { $0 > 0 ? $0 : nil }
        self.rating = rating
        self.cover = cover
        self.isLandscape = isLandscape
        self.arrives = arrives
        self.isUndated = isUndated && arrives == nil
    }

    public var id: String { slug }

    public func isOut(at now: Date) -> Bool { arrives.map { $0 <= now } ?? !isUndated }

    /// "12 pages · Rated PG", as far as either is known.
    public var facts: String? {
        let facts = [pages.map(LibraryComic.pageCount), rating.map { "Rated " + $0 }].compactMap { $0 }
        return facts.isEmpty ? nil : facts.joined(separator: " · ")
    }

    /// The issue as the Library and the End card draw a comic.
    public var comic: LibraryComic? {
        DreamStreamHosts.publicComicLink(slug).map {
            LibraryComic(id: slug, link: $0, title: title, rating: rating ?? "", pages: pages, cover: cover,
                         isLandscape: isLandscape)
        }
    }
}

/// How far the person is in one comic: this device's place or their account's, whichever is newer.
public struct ReadingMark: Equatable, Sendable {
    public let page: Int
    public let isFinished: Bool
    /// Nil for a place from before the times were kept.
    public let readAt: Date?

    public init(page: Int, isFinished: Bool = false, readAt: Date?) {
        self.page = page
        self.isFinished = isFinished
        self.readAt = readAt
    }

    /// Nil for a comic nobody has read in: one that was only opened has no page of its own yet. `earlierPage` is the page
    /// under the key earlier builds used, and `lastPage` tells whether that is the end.
    public init?(record: ReadingRecord?, earlierPage: Int?, account: SyncedPlace?, lastPage: Int?) {
        if let account, account.isNewer(than: record) {
            self.init(page: account.page, isFinished: account.isAtTheEnd, readAt: account.readAt)
            return
        }
        let isRead = (record ?? ReadingRecord()).isRead(number: earlierPage, lastPage: lastPage)
        let page = record?.place ?? earlierPage ?? 0
        guard isRead || page > 1 || record?.readAt != nil else { return nil }
        self.init(page: page, isFinished: isRead, readAt: record?.readAt)
    }
}

/// What the page of a series or a collection offers: its button, and its issues with how far the person is in each.
public struct SeriesPlan: Equatable, Sendable {
    /// The filled button.
    public struct Start: Equatable, Sendable {
        public let issue: SetIssue
        public let title: String
    }

    public struct Row: Equatable, Identifiable, Sendable {
        public enum State: Equatable, Sendable {
            case unread, read
            /// "Page 5 of 12".
            case begun(String)
            /// When, or nil when nobody can say.
            case upcoming(Date?)
        }

        public let issue: SetIssue
        /// "Issue 3", or "Story 3" in a collection.
        public let label: String
        public let state: State
        public var id: String { issue.slug }
        public var isUpcoming: Bool {
            if case .upcoming = state { return true }
            return false
        }
    }

    public let start: Start?
    public let rows: [Row]
    /// How many are out, also those that are hidden on this device.
    public let count: Int
    /// In the button's place when there is nothing to open.
    public let nothingToRead: String?

    /// `hidden` are the comics the person does not want to see here, and `mark` how far they are in the others. An
    /// unlisted set has no marks: nothing of it is remembered. A collection lists only the stories that are out.
    /// `isBlocked` says that its creator is blocked: nothing is listed then, nor what is still to come, which no list of
    /// blocked comics has yet.
    public init(_ issues: [SetIssue], isCollection: Bool, showsUpcoming: Bool = true, hidden: Set<String> = [],
                isBlocked: Bool = false, now: Date, mark: (SetIssue) -> ReadingMark?) {
        let all = issues.sorted { $0.number < $1.number }
        let out = all.filter { $0.isOut(at: now) }
        let listed = isBlocked ? [] : (isCollection || !showsUpcoming ? out : all).filter { !hidden.contains($0.slug) }
        var marks: [String: ReadingMark] = [:]
        for issue in listed where issue.isOut(at: now) { marks[issue.slug] = mark(issue) }
        count = out.count
        rows = listed.map { issue in
            Row(issue: issue, label: "\(isCollection ? "Story" : "Issue") \(issue.number)",
                state: issue.isOut(at: now) ? Self.state(of: issue, marks[issue.slug])
                    : .upcoming(issue.arrives))
        }
        let open = listed.filter { $0.isOut(at: now) }
        start = isCollection ? open.first.map { Start(issue: $0, title: "Start reading") } : Self.start(open, marks)
        let word = isCollection ? "stories" : "issues"
        nothingToRead = isBlocked ? "You’ve blocked the creator of this \(isCollection ? "collection" : "series")."
            : start != nil ? nil : out.isEmpty ? "No \(word) are out yet." : "You’ve hidden the \(word) that are out."
    }

    /// Where the person read last, or, when they finished that issue, the next one that is out.
    private static func start(_ open: [SetIssue], _ marks: [String: ReadingMark]) -> Start? {
        guard let first = open.first else { return nil }
        let begin = Start(issue: first, title: "Start with Issue \(first.number)")
        let read = open.filter { marks[$0.slug] != nil }
        guard let latest = read.max(by: { a, b in
            (marks[a.slug]?.readAt ?? .distantPast) < (marks[b.slug]?.readAt ?? .distantPast)
        }), let mark = marks[latest.slug] else { return begin }
        if !mark.isFinished { return going(on: latest, at: mark.page) }
        guard let next = open.first(where: { $0.number > latest.number }) else { return begin }
        // The reader opens a comic that was begun at its place, so the button says so.
        if let place = marks[next.slug], !place.isFinished { return going(on: next, at: place.page) }
        return Start(issue: next, title: "Read Issue \(next.number)")
    }

    private static func going(on issue: SetIssue, at page: Int) -> Start {
        Start(issue: issue, title: "Continue Issue \(issue.number)" + (page > 1 ? ", page \(page)" : ""))
    }

    private static func state(of issue: SetIssue, _ mark: ReadingMark?) -> Row.State {
        guard let mark else { return .unread }
        if mark.isFinished { return .read }
        guard mark.page > 1 else { return .unread }
        // The list can still count the pages from before the comic grew.
        let pages = issue.pages.flatMap { $0 > mark.page ? $0 : nil }
        return .begun(pages.map { "Page \(mark.page) of \($0)" } ?? "Page \(mark.page)")
    }

    /// Whether the list was written before something on it came out: it is asked for again before it says what is next.
    public static func isOutdated(_ issues: [SetIssue], now: Date) -> Bool {
        issues.contains { $0.arrives.map { $0 <= now } ?? false }
    }

    /// "Issue 2 of 4", under the comic's title. An issue can be known before the count is written again.
    public static func position(_ issue: Int, of count: Int) -> String {
        issue <= count ? "Issue \(issue) of \(count)" : "Issue \(issue)"
    }

    /// "Series · 4 issues · Rated PG", or "Collection · 4 stories · Rated PG". Nothing is counted while nothing is out.
    public static func facts(isCollection: Bool, count: Int, rating: String?) -> String {
        let one = isCollection ? "story" : "issue", many = isCollection ? "stories" : "issues"
        return [isCollection ? "Collection" : "Series", count == 0 ? nil : count == 1 ? "1 \(one)" : "\(count) \(many)",
                rating.map { "Rated " + $0 }].compactMap { $0 }.joined(separator: " · ")
    }

    /// The set as the End card's rules read one (`NextStory`): only what is out, so nothing leads to a comic that cannot
    /// be read yet.
    public static func librarySeries(id: String, title: String, isCollection: Bool, issues: [SetIssue],
                                     now: Date) -> (set: LibrarySeries, comics: [LibraryComic]) {
        let out = issues.filter { $0.isOut(at: now) }.sorted { $0.number < $1.number }
        return (LibrarySeries(id: id, title: title, isCollection: isCollection,
                              issues: out.map { LibrarySeries.Issue(comic: $0.slug, number: $0.number) }),
                out.compactMap(\.comic))
    }
}
