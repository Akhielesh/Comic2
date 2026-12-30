import Foundation

public struct NextStoryCandidate: Equatable, Sendable {
    public let slug: String
    public let rating: String
    public let isOriginal: Bool

    public init(slug: String, rating: String, isOriginal: Bool) {
        self.slug = slug
        self.rating = rating
        self.isOriginal = isOriginal
    }
}

/// What the End card offers: a comic, and which issue it is when it goes on with the series just read.
public struct NextStoryOffer: Equatable, Sendable {
    public let comic: LibraryComic
    public let issue: Int?

    public init(comic: LibraryComic, issue: Int? = nil) {
        self.comic = comic
        self.issue = issue
    }

    /// The button's words. An issue's own title stands under its cover.
    public var label: String { issue.map { "Next: Issue \($0)" } ?? "Next: \(comic.title)" }

    public var spokenLabel: String { issue == nil ? label : "\(label), \(comic.title)" }
}

/// The issue after the last one that is out, as its series' own page lists it: what the End card says is still to come.
public struct UpcomingIssue: Equatable, Sendable {
    public let issue: SetIssue
    /// The slug and the title of the series.
    public let series: String
    public let seriesTitle: String
    /// Whether to lead to the series' page: it lists every issue, also one the Library's filter leaves out.
    public let opensSeries: Bool

    public init(issue: SetIssue, series: String, seriesTitle: String, opensSeries: Bool = true) {
        self.issue = issue
        self.series = series
        self.seriesTitle = seriesTitle
        self.opensSeries = opensSeries
    }

    /// Nil when the series does not say when.
    public var release: Date? { issue.arrives }

    /// "Issue 4 arrives Fri, Dec 18", or that it is still to come.
    public func words(in zone: TimeZone = .autoupdatingCurrent) -> String {
        release.map { ReleaseWords($0, in: zone).arrival(ofIssue: issue.number) } ?? undated
    }

    /// The same for VoiceOver, with the day in full and the time.
    public func spoken(in zone: TimeZone = .autoupdatingCurrent, locale: Locale = .autoupdatingCurrent) -> String {
        release.map { ReleaseWords($0, in: zone, locale: locale).spokenArrival(ofIssue: issue.number) } ?? undated
    }

    private var undated: String { "Issue \(issue.number) is still to come" }

    /// What the calendar calls it: its own title, or its series' and its number when it has none.
    public var eventTitle: String {
        issue.title == "Issue \(issue.number)" ? "\(seriesTitle), \(issue.title)" : issue.title
    }
}

/// The story the End card offers (§ 5.7): the next issue of the series the comic belongs to, or the next story of its
/// collection. While the next issue is still to come, that is said instead. Without either, the next on the same shelf
/// of the public catalog that has not been finished, then one from the other shelf, then simply the next on the shelf.
/// Never one rated above the comic just read, so a story for everyone does not lead to one for teenagers, and never one
/// the Library's own filter leaves out.
public enum NextStory {
    /// What there is to say after a comic.
    public enum Outcome: Equatable, Sendable {
        case story(NextStoryOffer)
        case coming(UpcomingIssue)
        case nothing

        public var offer: NextStoryOffer? {
            if case .story(let offer) = self { return offer }
            return nil
        }
    }

    private static let ratings = ["G", "PG", "PG-13"]

    private static func suits(_ story: String, after rating: String?) -> Bool {
        // An older card without a rating counts as the mildest.
        let limit = rating.flatMap { ratings.firstIndex(of: $0) } ?? 0
        return ratings.firstIndex(of: story).map { $0 <= limit } ?? false
    }

    /// What the End card says after `slug`, from the shelves' comics and `others`, the later issues that were asked for
    /// by slug. `upcoming` is the next issue while it is still to come. `filter` is the Library's own: a comic it leaves
    /// out counts as hidden, so one that is not kids-friendly ends its series here too.
    public static func outcome(after slug: String, rating: String?, originals: [LibraryComic], members: [LibraryComic],
                               others: [LibraryComic] = [], sets: [LibrarySeries], upcoming: UpcomingIssue? = nil,
                               hidden: Set<String>, filter: LibraryFilter = .all,
                               isFinished: (String) -> Bool) -> Outcome {
        let known = Dictionary((originals + members + others).map { ($0.id, $0) }) { first, _ in first }
        let hidden = hidden.union(known.values.filter { !filter.includes($0) }.map(\.id))
        if let next = sequel(to: slug, rating: rating, in: sets, hidden: hidden, listed: { known[$0] }) {
            return .story(next)
        }
        if let upcoming { return .coming(upcoming) }
        // An issue after one that is hidden or rated too high does not come back from its shelf.
        let later = Set(parts(after: slug, in: sets).filter { !$0.isCollection }.flatMap { $0.issues.map(\.comic) })
        let shelves = originals.map { NextStoryCandidate(slug: $0.id, rating: $0.rating, isOriginal: true) }
            + members.map { NextStoryCandidate(slug: $0.id, rating: $0.rating, isOriginal: false) }
        let stories = candidates(shelves, after: slug, hidden: hidden.union(later))
        return choose(after: slug, rating: rating, in: stories, isFinished: isFinished)
            .flatMap { known[$0.slug] }.map { .story(NextStoryOffer(comic: $0)) } ?? .nothing
    }

    /// The issue right after `slug` on the page of its series, while it is not out. Nil when the creator keeps what is
    /// to come off that page, and for an issue the person hid, that is rated above the one just read or that the
    /// Library's filter leaves out. Without a rating nobody knows whom it is for, so it is not named. `blocked` are the
    /// comics of blocked creators: all of a series is of one creator, and no list has an issue that is not out.
    public static func upcoming(after slug: String, rating: String?, in series: LibrarySeries, issues: [SetIssue],
                                showsUpcoming: Bool, hidden: Set<String>, blocked: Set<String> = [],
                                filter: LibraryFilter = .all, now: Date) -> UpcomingIssue? {
        guard showsUpcoming, !series.isCollection, blocked.isDisjoint(with: [series.id] + issues.map(\.slug)),
              let read = issues.first(where: { $0.slug == slug }),
              let next = issues.filter({ $0.number > read.number }).min(by: { $0.number < $1.number }),
              !next.isOut(at: now), !hidden.contains(next.slug), let grade = next.rating, suits(grade, after: rating),
              let comic = next.comic, filter.includes(comic) else { return nil }
        return UpcomingIssue(issue: next, series: series.id, seriesTitle: series.title,
                             opensSeries: filter == .all || issues.allSatisfy { $0.comic.map(filter.includes) == true })
    }

    /// The comics after `slug` in every set that has it, the nearest first and a series before a collection. They may
    /// be older than the newest comics, so their cards can be asked for by slug.
    public static func later(than slug: String, in sets: [LibrarySeries], limit: Int = 12) -> [String] {
        var seen: Set<String> = [slug]
        let later = parts(after: slug, in: sets).flatMap { $0.issues.map(\.comic) }
        return Array(later.filter { seen.insert($0).inserted }.prefix(limit))
    }

    /// The next issue of the comic's series, or the next story of its collection, also when it has been read before. An
    /// issue that is not listed is passed over. One that is hidden or rated too high ends the series here: the issue
    /// after it would tell what happened in it. A collection's stories stand alone, so there the next that suits comes.
    public static func sequel(to slug: String, rating: String?, in sets: [LibrarySeries], hidden: Set<String>,
                              listed: (String) -> LibraryComic?) -> NextStoryOffer? {
        for part in parts(after: slug, in: sets) {
            let offers = part.issues.compactMap { issue in
                listed(issue.comic).map { NextStoryOffer(comic: $0, issue: part.isCollection ? nil : issue.number) }
            }
            let next = (part.isCollection ? offers : Array(offers.prefix(1))).first {
                !hidden.contains($0.comic.id) && suits($0.comic.rating, after: rating)
            }
            if let next { return next }
        }
        return nil
    }

    /// What comes after `slug` in each set that has it, series first.
    private static func parts(after slug: String,
                              in sets: [LibrarySeries]) -> [(isCollection: Bool, issues: [LibrarySeries.Issue])] {
        let mine = sets.filter { set in set.issues.contains { $0.comic == slug } }
        return (mine.filter { !$0.isCollection } + mine.filter(\.isCollection)).compactMap { set in
            guard let place = set.issues.firstIndex(where: { $0.comic == slug }) else { return nil }
            let number = set.issues[place].number
            let later = set.isCollection ? Array(set.issues[(place + 1)...])
                : set.issues.filter { $0.number > number }.sorted { $0.number < $1.number }
            return (set.isCollection, later.filter { $0.comic != slug })
        }
    }

    public static func choose(after slug: String, rating: String?, in catalog: [NextStoryCandidate],
                              isFinished: (String) -> Bool) -> NextStoryCandidate? {
        let isOriginal = catalog.first { $0.slug == slug }?.isOriginal ?? true
        let shelf = catalog.filter { $0.isOriginal == isOriginal }
        let place = shelf.firstIndex { $0.slug == slug }
        // From the comic just read onwards, then round to the start of the shelf.
        let onwards = place.map { shelf[($0 + 1)...] + shelf[..<$0] } ?? shelf[...]
        let others = catalog.filter { $0.isOriginal != isOriginal }
        let suitable = (Array(onwards) + others).filter { $0.slug != slug && suits($0.rating, after: rating) }
        return suitable.first { !isFinished($0.slug) } ?? suitable.first
    }
}
