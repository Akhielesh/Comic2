import Foundation

/// What the End card knows about the next story while it is looked for, and after (`NextStory` in Kit decides).
enum ReaderNextStory: Equatable {
    case looking, nothing
    case story(NextStoryOffer)

    var offer: NextStoryOffer? {
        if case .story(let offer) = self { return offer }
        return nil
    }

    /// Asks the public catalog. When it does not answer, what the Library knows has to do; offline that is only the
    /// comics kept on this device, because no other would open.
    @MainActor
    static func find(after slug: String, rating: String?, isOffline: Bool) async -> NextStoryOffer? {
        let library = LibraryStore.shared.catalog
        let transport = AppTransport.shared
        var originals = library.originals
        var members = library.members
        var sets = library.series
        var others: [LibraryComic] = []
        if !isOffline {
            async let freshOriginals = try? PublicCatalog.originals(transport: transport)
            async let freshMembers = try? PublicCatalog.members(offset: 0, transport: transport)
            async let freshSets = library.series.isEmpty ? (try? PublicCatalog.series(transport: transport)) : nil
            originals = await freshOriginals ?? originals
            members = await freshMembers?.books ?? members
            sets = await freshSets ?? sets
            // An issue may be older than the newest comics.
            let known = Set((originals + members).map(\.id))
            let missing = NextStory.later(than: slug, in: sets).filter { !known.contains($0) }
            if !missing.isEmpty {
                others = (try? await PublicCatalog.members(slugs: missing, transport: transport))
                    ?? library.members.filter { missing.contains($0.id) }
            }
        }
        var left = HiddenComicsStore.shared.ids
        if isOffline {
            left.formUnion((originals + members).map(\.id).filter { OfflineLibrary.shared.state(of: $0) != .kept })
        }
        let places = ReadingPlaceStore()
        let account = ReadingSyncStore.shared
        return NextStory.offer(after: slug, rating: rating, originals: originals, members: members, others: others,
                               sets: sets, hidden: left) {
            places.isFinished($0, account: account.place(in: $0))
        }
    }
}
