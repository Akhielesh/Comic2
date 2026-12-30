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

/// The story the End card offers (§ 5.7): the next issue of the series the comic belongs to, or the next story of its
/// collection. Without one, the next on the same shelf of the public catalog that has not been finished, then one from
/// the other shelf, then simply the next on the shelf. Never one rated above the comic just read, so a story for
/// everyone does not lead to one for teenagers.
public enum NextStory {
    private static let ratings = ["G", "PG", "PG-13"]

    private static func suits(_ story: String, after rating: String?) -> Bool {
        // An older card without a rating counts as the mildest.
        let limit = rating.flatMap { ratings.firstIndex(of: $0) } ?? 0
        return ratings.firstIndex(of: story).map { $0 <= limit } ?? false
    }

    /// What the End card offers after `slug`, from the shelves' comics and `others`, the later issues that were asked
    /// for by slug.
    public static func offer(after slug: String, rating: String?, originals: [LibraryComic], members: [LibraryComic],
                             others: [LibraryComic] = [], sets: [LibrarySeries], hidden: Set<String>,
                             isFinished: (String) -> Bool) -> NextStoryOffer? {
        let known = Dictionary((originals + members + others).map { ($0.id, $0) }) { first, _ in first }
        if let next = sequel(to: slug, rating: rating, in: sets, hidden: hidden, listed: { known[$0] }) { return next }
        // An issue after one that is hidden or rated too high does not come back from its shelf.
        let later = Set(parts(after: slug, in: sets).filter { !$0.isCollection }.flatMap { $0.issues.map(\.comic) })
        let shelves = originals.map { NextStoryCandidate(slug: $0.id, rating: $0.rating, isOriginal: true) }
            + members.map { NextStoryCandidate(slug: $0.id, rating: $0.rating, isOriginal: false) }
        let stories = candidates(shelves, after: slug, hidden: hidden.union(later))
        return choose(after: slug, rating: rating, in: stories, isFinished: isFinished)
            .flatMap { known[$0.slug] }.map { NextStoryOffer(comic: $0) }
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
