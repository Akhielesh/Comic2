import Foundation

/// The issue a series goes on with after one that was read to its end: what Continue reading offers, and the page of the
/// issue that was read. It is worked out beside the log of what is being read and never becomes part of it: the quick
/// action, the shortcut, Spotlight and the reading glance show only what was begun.
public enum NextIssue {
    /// When each comic was read to its end, here or on another of the person's devices, and not started again since. The
    /// newer place decides, as everywhere (`ReadingLog.read`). The log's own times are not these: they also change when a
    /// comic is only opened. One from before times were kept has the earliest there is, and so is never the last read.
    public static func finishes(account: [SyncedPlace], records: [String: ReadingRecord]) -> [String: Date] {
        var finishes = records.filter { $0.value.isRead }.mapValues { $0.readAt ?? .distantPast }
        for place in account where place.isNewer(than: records[place.comic]) {
            finishes[place.comic] = place.isAtTheEnd ? place.readAt : nil
        }
        return finishes
    }

    /// What the series of `comic` goes on with, whoever has read what. Nil in a collection, whose stories stand alone, and
    /// wherever the very next issue is not here to be read: it is still to come, hidden, not known, left out by the
    /// Library's filter, or rated above the one before it. An issue after that one would tell what happened in it.
    public static func following(_ comic: LibraryComic, in catalog: LibraryCatalog,
                                 filter: LibraryFilter) -> NextStoryOffer? {
        for series in catalog.series where !series.isCollection {
            guard let issue = series.issues.first(where: { $0.comic == comic.id }) else { continue }
            return following(issue, rating: comic.rating, in: series, of: catalog, filter: filter)
        }
        return nil
    }

    private static func following(_ issue: LibrarySeries.Issue, rating: String, in series: LibrarySeries,
                                  of catalog: LibraryCatalog, filter: LibraryFilter) -> NextStoryOffer? {
        // The numbers have no gaps of their own, so one that is missing is an issue nobody can read yet.
        guard let next = series.issues.first(where: { $0.number == issue.number + 1 }),
              let comic = catalog.comic(next.comic), filter.includes(comic),
              NextStory.suits(comic.rating, after: rating) else { return nil }
        return NextStoryOffer(comic: comic, issue: next.number)
    }

    /// Whether the person has neither begun nor finished it. Begun, it is a comic like any other they are reading.
    public static func isNew(_ comic: LibraryComic, reading: ReadingLog, finishedAt: [String: Date]) -> Bool {
        finishedAt[comic.id] == nil && !reading.isAtTheEnd(of: comic) && reading.unfinishedPage(of: comic) == nil
    }

    /// One on Continue reading.
    struct Offer {
        let story: NextStoryOffer
        /// When the issue before it was read to its end.
        let date: Date
    }

    /// At most one for each series, after the issue of it that was finished last; the newest first. `catalog` and
    /// `reading` are without the hidden comics. One that was taken off the shelf stays away until an issue of its series
    /// is finished later than that.
    static func offers(in catalog: LibraryCatalog, reading: ReadingLog, finishedAt: [String: Date],
                       filter: LibraryFilter, now: Date) -> [Offer] {
        var seen = Set<String>()
        return catalog.series.filter { !$0.isCollection }.compactMap { series -> Offer? in
            let finished = series.issues.compactMap { issue in finishedAt[issue.comic].map { (issue: issue, date: $0) } }
            guard let last = finished.max(by: { ($0.date, $0.issue.number) < ($1.date, $1.issue.number) }),
                  now.timeIntervalSince(last.date) < ReadingLog.shownFor,
                  // Without its card nobody knows whom it was for.
                  let read = catalog.comic(last.issue.comic) ?? reading.cards.first(where: { $0.id == last.issue.comic }),
                  let story = following(last.issue, rating: read.rating, in: series, of: catalog, filter: filter),
                  isNew(story.comic, reading: reading, finishedAt: finishedAt),
                  !wasTakenOff(series, since: last.date, reading: reading),
                  seen.insert(story.comic.id).inserted else { return nil }
            return Offer(story: story, date: last.date)
        }
        .sorted { ($0.date, $1.story.comic.id) > ($1.date, $0.story.comic.id) }
    }

    /// An issue that was begun and then taken off the shelf says nothing about what the series goes on with.
    private static func wasTakenOff(_ series: LibrarySeries, since date: Date, reading: ReadingLog) -> Bool {
        series.issues.contains { issue in
            guard let removed = reading.removed[issue.comic], removed >= date else { return false }
            return !reading.places.contains { $0.comic == issue.comic && $0.page > 1 }
        }
    }
}
