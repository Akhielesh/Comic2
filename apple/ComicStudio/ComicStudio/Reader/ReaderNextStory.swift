import Foundation

/// What the End card knows about the next story while it is looked for, and after (`NextStory` in Kit decides).
enum ReaderNextStory: Equatable {
    case looking, nothing
    case story(NextStoryOffer)

    var offer: NextStoryOffer? {
        if case .story(let offer) = self { return offer }
        return nil
    }

    /// What one look found.
    struct Found {
        let offer: NextStoryOffer?
        /// The comic names its series, and the series could not be read: worth another look later.
        let missesSeries: Bool
        /// The story opens from its link alone, so it is not put on Continue reading before it is read.
        let leavesNoTrace: Bool
    }

    /// Asks the public catalog, and the series the comic names, which the catalog may not know. It may not know the
    /// `collection` either whose page the comic was opened from. When nobody answers, what the Library knows has to do;
    /// offline that is only the comics kept on this device, because no other would open.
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
            if let pointer { named = await HeldSets.shared.set(named: pointer.slug, from: content) }
            originals = await freshOriginals ?? originals
            members = await freshMembers?.books ?? members
            sets = await freshSets ?? sets
        }
        var untraced: Set<String> = []
        for page in [collection, named].compactMap({ $0 }) {
            let own = page.library(now: ReleaseClock.now)
            // The set's own page is newer than what the catalog says of it.
            sets.removeAll { $0.id == own.set.id }
            sets.insert(own.set, at: 0)
            others += own.comics
            if page.leavesNoTrace {
                untraced.formUnion(Set(own.comics.map(\.id)).subtracting((originals + members).map(\.id)))
            } else {
                untraced.subtract(own.comics.map(\.id))
            }
        }
        if !isOffline {
            // An issue may be older than the newest comics.
            let known = Set((originals + members + others).map(\.id))
            let missing = NextStory.later(than: slug, in: sets).filter { !known.contains($0) }
            if !missing.isEmpty {
                others += (try? await PublicCatalog.members(slugs: missing, transport: transport))
                    ?? library.members.filter { missing.contains($0.id) }
            }
        }
        var left = HiddenComicsStore.shared.ids
        if isOffline {
            left.formUnion((originals + members + others).map(\.id).filter { OfflineLibrary.shared.state(of: $0) != .kept })
        }
        let places = ReadingPlaceStore()
        let account = ReadingSyncStore.shared
        let offer = NextStory.offer(after: slug, rating: rating, originals: originals, members: members, others: others,
                                    sets: sets, hidden: left) {
            places.isFinished($0, account: account.place(in: $0))
        }
        return Found(offer: offer, missesSeries: pointer != nil && named == nil,
                     leavesNoTrace: offer.map { untraced.contains($0.comic.id) } ?? false)
    }
}
