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

/// The story the End card offers (§ 5.7): the next one on the same shelf of the public catalog that has not been
/// finished, then one from the other shelf, then simply the next on the shelf. Never one rated above the comic just
/// read, so a story for everyone does not lead to one for teenagers.
public enum NextStory {
    private static let ratings = ["G", "PG", "PG-13"]

    public static func choose(after slug: String, rating: String?, in catalog: [NextStoryCandidate],
                              isFinished: (String) -> Bool) -> NextStoryCandidate? {
        // An older card without a rating counts as the mildest.
        let limit = rating.flatMap { ratings.firstIndex(of: $0) } ?? 0
        let isOriginal = catalog.first { $0.slug == slug }?.isOriginal ?? true
        let shelf = catalog.filter { $0.isOriginal == isOriginal }
        let place = shelf.firstIndex { $0.slug == slug }
        // From the comic just read onwards, then round to the start of the shelf.
        let onwards = place.map { shelf[($0 + 1)...] + shelf[..<$0] } ?? shelf[...]
        let others = catalog.filter { $0.isOriginal != isOriginal }
        let suitable = (Array(onwards) + others).filter { story in
            guard story.slug != slug, let level = ratings.firstIndex(of: story.rating) else { return false }
            return level <= limit
        }
        return suitable.first { !isFinished($0.slug) } ?? suitable.first
    }
}
