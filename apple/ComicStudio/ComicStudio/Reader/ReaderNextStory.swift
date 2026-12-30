import SwiftUI

/// What the End card knows about the next story while it is looked for, and after (`NextStory` in Kit decides).
enum ReaderNextStory: Equatable {
    case looking, nothing
    case story(NextStoryOffer)
    /// The next issue of the series is not out yet.
    case coming(UpcomingIssue)

    init(_ outcome: NextStory.Outcome) {
        switch outcome {
        case .story(let offer): self = .story(offer)
        case .coming(let issue): self = .coming(issue)
        case .nothing: self = .nothing
        }
    }

    var offer: NextStoryOffer? {
        if case .story(let offer) = self { return offer }
        return nil
    }

    var coming: UpcomingIssue? {
        if case .coming(let issue) = self { return issue }
        return nil
    }

    /// Whether it can still be said after the comic `slug`: not once the comic it names is hidden, or the Library's
    /// filter leaves it out, and not once the day it names has passed. Another look is taken then.
    @MainActor
    func holds(after slug: String?, at now: Date) -> Bool {
        let filter = LibraryFilterStore.shared.filter
        switch self {
        case .looking, .nothing:
            return true
        case .story(let offer):
            return !HiddenComicsStore.shared.isHidden(offer.comic.id) && filter.includes(offer.comic)
        case .coming(let next):
            // One creator made all of a series, and the blocked ones' list has no issue that is still to come.
            let blocked = BlockedCreatorsStore.shared.blocking.ids
            return !HiddenComicsStore.shared.isHidden(next.issue.slug) && !blocked.contains(next.series)
                && slug.map(blocked.contains) != true && next.issue.comic.map(filter.includes) == true
                && !next.issue.isOut(at: now)
        }
    }

    /// What one look found.
    struct Found {
        let story: ReaderNextStory
        /// The comic names its series, and the series could not be read: worth another look later.
        let missesSeries: Bool
        /// The story opens from its link alone, so it is not put on Continue reading before it is read.
        let leavesNoTrace: Bool
    }

    /// Asks the public catalog, and the series the comic names, which the catalog may not know. It may not know the
    /// `collection` either whose page the comic was opened from. When nobody answers, what the Library knows has to do;
    /// offline that is only the comics kept on this device, because no other would open, and the day the next issue
    /// arrives, while the series' page is still in memory.
    @MainActor
    static func find(after slug: String, rating: String?, isOffline: Bool, series pointer: PublishedSeriesPointer?,
                     collection: PublishedSet?, from content: PublicationContentSource) async -> Found {
        let library = LibraryStore.shared.catalog
        let transport = AppTransport.shared
        var originals = library.originals
        var members = library.members
        var sets = library.series
        var others: [LibraryComic] = []
        var named = pointer.flatMap { HeldSets.shared.held($0.slug) }
        if !isOffline {
            async let freshOriginals = try? PublicCatalog.originals(transport: transport)
            async let freshMembers = try? PublicCatalog.members(offset: 0, transport: transport)
            async let freshSets = library.series.isEmpty ? (try? PublicCatalog.series(transport: transport)) : nil
            if let pointer {
                // Something on the list has come out since: the series is asked before anything is said of it.
                if let held = named, SeriesPlan.isOutdated(held.issues, now: ReleaseClock.now) {
                    HeldSets.shared.forget(pointer.slug)
                }
                named = await HeldSets.shared.set(named: pointer.slug, from: content)
            }
            originals = await freshOriginals ?? originals
            members = await freshMembers?.books ?? members
            sets = await freshSets ?? sets
        }
        let now = ReleaseClock.now
        var untraced: Set<String> = []
        for page in [collection, named].compactMap({ $0 }) {
            let own = page.library(now: now)
            // The set's own page is newer than what the catalog says of it.
            sets.removeAll { $0.id == own.set.id }
            sets.insert(own.set, at: 0)
            others += own.comics
            if page.leavesNoTrace {
                let listed = (originals + members + library.issues).map(\.id)
                untraced.formUnion(Set(own.comics.map(\.id)).subtracting(listed))
            } else {
                untraced.subtract(own.comics.map(\.id))
            }
        }
        if isOffline {
            others += library.issues
        } else {
            // An issue may be older than the newest comics.
            let known = Set((originals + members + others).map(\.id))
            let missing = NextStory.later(than: slug, in: sets).filter { !known.contains($0) }
            if !missing.isEmpty {
                others += (try? await PublicCatalog.members(slugs: missing, transport: transport))
                    ?? (library.members + library.issues).filter { missing.contains($0.id) }
            }
        }
        let filter = LibraryFilterStore.shared.filter
        let upcoming = named.flatMap { page in
            NextStory.upcoming(after: slug, rating: rating, in: page.library(now: now).set, issues: page.issues,
                               showsUpcoming: page.showsUpcoming, hidden: HiddenComicsStore.shared.ids,
                               blocked: BlockedCreatorsStore.shared.blocking.ids, filter: filter, now: now)
        }
        var left = HiddenComicsStore.shared.ids
        if isOffline {
            left.formUnion((originals + members + others).map(\.id).filter { OfflineLibrary.shared.state(of: $0) != .kept })
        }
        let places = ReadingPlaceStore()
        let account = ReadingSyncStore.shared
        let outcome = NextStory.outcome(after: slug, rating: rating, originals: originals, members: members,
                                        others: others, sets: sets, upcoming: upcoming, hidden: left, filter: filter) {
            places.isFinished($0, account: account.place(in: $0))
        }
        return Found(story: ReaderNextStory(outcome), missesSeries: pointer != nil && named == nil,
                     leavesNoTrace: outcome.offer.map { untraced.contains($0.comic.id) } ?? false)
    }
}

/// What the End card opens for a series whose next issue is still to come. The reader shows it, as it does everything
/// that comes over its pages.
struct SeriesWaysOn {
    let openSeries: @MainActor (_ slug: String) -> Void
    let addToCalendar: @MainActor (UpcomingIssue) -> Void
}

private struct SeriesWaysOnKey: EnvironmentKey {
    static var defaultValue: SeriesWaysOn? { nil }
}

extension EnvironmentValues {
    /// Nil outside the reader of a published comic.
    var seriesWaysOn: SeriesWaysOn? {
        get { self[SeriesWaysOnKey.self] }
        set { self[SeriesWaysOnKey.self] = newValue }
    }
}
