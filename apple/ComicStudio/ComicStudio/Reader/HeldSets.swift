import Foundation

/// The pages of series and collections that were read last, held for a few minutes. An issue's title, its last page and
/// the page of the series itself then share one read. Only in memory, so what opens from its link alone may be here.
@MainActor
final class HeldSets {
    static let shared = HeldSets()

    private var hold = BriefHold<String, PublishedSet>(limit: 4, lifetime: 300)
    private var asking: [String: Task<PublishedSet?, Never>] = [:]

    private init() {}

    func keep(_ set: PublishedSet, for link: PublishedComicLink) {
        guard !link.isEmbed else { return }
        hold.keep(set, for: link.slug, now: Date())
    }

    /// The set as `link` opens it; nil when it is not held.
    func set(for link: PublishedComicLink) -> PublishedSet? {
        link.isEmbed ? nil : held(link.slug)
    }

    func held(_ slug: String) -> PublishedSet? {
        // Without a connection there is nothing newer to have, so what was read before does not go out of date.
        hold.value(for: slug, now: ReadingConnection.now == .offline ? .distantPast : Date())
    }

    func forget(_ slug: String) {
        hold.forget(slug)
    }

    /// The series a comic names: the one that is held, or one request for it. Nil when there was no answer, or another
    /// kind of answer than a set.
    func set(named slug: String, from content: PublicationContentSource) async -> PublishedSet? {
        if let held = held(slug) { return held }
        guard let link = DreamStreamHosts.publicComicLink(slug).flatMap({ PublishedComicLink($0.absoluteString) }) else {
            return nil
        }
        if let running = asking[slug] { return await running.value }
        let task = Task { () -> PublishedSet? in
            do {
                _ = try await content.loadBook(link)
                return nil
            } catch {
                guard case .set(let set)? = error as? PublishedInstead else { return nil }
                return set
            }
        }
        asking[slug] = task
        let set = await task.value
        asking[slug] = nil
        if let set {
            set.keepsItsCoversPrivate()
            keep(set, for: link)
        }
        return set
    }
}

extension PublishedSet {
    /// Before its covers are asked for: nothing of a set that opens from its link alone stays on this device.
    @MainActor
    func keepsItsCoversPrivate() {
        guard leavesNoTrace else { return }
        CoverImageLoader.shared.keepsNoFile(of: ([cover] + issues.map(\.cover)).compactMap { $0 })
    }

    /// The set as the End card's rules read one.
    func library(now: Date) -> (set: LibrarySeries, comics: [LibraryComic]) {
        SeriesPlan.librarySeries(id: slug, title: title, isCollection: isCollection, issues: issues, now: now)
    }
}
