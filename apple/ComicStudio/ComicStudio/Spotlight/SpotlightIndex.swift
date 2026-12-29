import CoreSpotlight
import Foundation
import UniformTypeIdentifiers

/// The app's entries in Spotlight. Core Spotlight keeps them on this device; nothing here is offered to the web's search.
/// Every call goes through this actor, because the index takes changes from one place at a time.
actor SpotlightIndex: SpotlightIndexing {
    private let index = CSSearchableIndex.default()
    /// The index holds its delegate weakly.
    private let listener: SpotlightListener

    /// `onLoss` is called when Spotlight has lost entries and wants them again.
    init(onLoss: @escaping @Sendable () -> Void) {
        listener = SpotlightListener(onLoss: onLoss)
        index.indexDelegate = listener
    }

    func put(_ entries: [SpotlightEntry]) async throws {
        let items = entries.map(Self.item)
        try await heard { index.indexSearchableItems(items, completionHandler: $0) }
    }

    func remove(ids: [String]) async throws {
        try await heard { index.deleteSearchableItems(withIdentifiers: ids, completionHandler: $0) }
    }

    func remove(shelves: [FindableComic.Shelf]) async throws {
        try await heard {
            index.deleteSearchableItems(withDomainIdentifiers: shelves.map(\.rawValue), completionHandler: $0)
        }
    }

    func removeEverything() async throws {
        try await heard { index.deleteAllSearchableItems(completionHandler: $0) }
    }

    /// Waits until Spotlight says that it has taken the change.
    private func heard(_ change: (@escaping @Sendable ((any Error)?) -> Void) -> Void) async throws {
        try await withCheckedThrowingContinuation { (answer: CheckedContinuation<Void, any Error>) in
            change { error in
                if let error { answer.resume(throwing: error) } else { answer.resume() }
            }
        }
    }

    private static func item(_ entry: SpotlightEntry) -> CSSearchableItem {
        let words = CSSearchableItemAttributeSet(contentType: .content)
        words.title = entry.comic.title
        words.displayName = entry.comic.title
        words.contentDescription = entry.comic.detail
        words.keywords = entry.comic.keywords
        words.thumbnailData = entry.cover
        let item = CSSearchableItem(uniqueIdentifier: entry.comic.id, domainIdentifier: entry.comic.shelf.rawValue,
                                    attributeSet: words)
        // Without a date the system drops an entry after a month.
        item.expirationDate = .distantFuture
        return item
    }
}

/// Core Spotlight calls this on a queue of its own.
private final class SpotlightListener: NSObject, CSSearchableIndexDelegate {
    private let onLoss: @Sendable () -> Void

    init(onLoss: @escaping @Sendable () -> Void) {
        self.onLoss = onLoss
    }

    // The answer may be given once the app will remember to do it, even if it is closed now.
    func searchableIndex(_ searchableIndex: CSSearchableIndex,
                         reindexAllSearchableItemsWithAcknowledgementHandler acknowledgementHandler: @escaping () -> Void) {
        onLoss()
        acknowledgementHandler()
    }

    func searchableIndex(_ searchableIndex: CSSearchableIndex, reindexSearchableItemsWithIdentifiers identifiers: [String],
                         acknowledgementHandler: @escaping () -> Void) {
        onLoss()
        acknowledgementHandler()
    }
}
