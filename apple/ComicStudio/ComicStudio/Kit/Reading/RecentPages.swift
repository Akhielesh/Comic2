import Foundation

/// Which pages of a long comic keep their small copy: the ones used last. Without a limit a comic of a few hundred
/// pages would hold them all in memory once its pages had been looked through.
public struct RecentPages<Page: Hashable & Sendable>: Equatable, Sendable {
    /// More than any screen shows at once in the page chooser, at about half a megabyte each.
    public static var limit: Int { 60 }

    /// The one used last at the end.
    private var pages: [Page] = []

    public init() {}

    public mutating func use(_ page: Page) {
        pages.removeAll { $0 == page }
        pages.append(page)
    }

    /// Lets go of the ones used longest ago until `limit` are left, and says which. The ones `needed` always stay.
    public mutating func letGo(downTo limit: Int = Self.limit, needed: Set<Page>) -> [Page] {
        var excess = pages.count - max(0, limit)
        guard excess > 0 else { return [] }
        var gone: [Page] = []
        pages.removeAll { page in
            guard excess > 0, !needed.contains(page) else { return false }
            excess -= 1
            gone.append(page)
            return true
        }
        return gone
    }
}
