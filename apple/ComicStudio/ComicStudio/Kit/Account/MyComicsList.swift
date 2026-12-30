import Foundation

/// When My comics reads its list again.
public enum MyComicsRefresh {
    /// Coming back within this long of the last read shows the kept list without a new one.
    public static let fresh: TimeInterval = 30

    public static func isDue(lastRead: Date?, now: Date) -> Bool {
        guard let lastRead else { return true }
        let age = now.timeIntervalSince(lastRead)
        return age < 0 || age > fresh
    }
}

/// The comic opened from the list, which keeps its place there while the list changes around it, so that closing the
/// Studio never moves the card out from under the thumb.
public struct HeldComic: Sendable, Equatable {
    public let id: String
    public let place: Int

    /// Nil when the comic is not on the list.
    public init?(_ id: String, in list: [MyComic]) {
        guard let place = list.firstIndex(where: { $0.id == id }) else { return nil }
        self.id = id
        self.place = place
    }

    /// `list` with the comic where it was. It stays even when the filter no longer takes it, as it does the moment what
    /// it waited for is done; `all` is the list before the filter. A comic that is gone is gone.
    public func holding(in list: [MyComic], of all: [MyComic]) -> [MyComic] {
        guard let comic = all.first(where: { $0.id == id }) else { return list }
        var list = list.filter { $0.id != id }
        list.insert(comic, at: min(place, list.count))
        return list
    }
}

/// What happened to the person's comics while they were away, in one line, with the comic that matters most by its name.
/// It says only what two reads of the list prove, so it counts pages and never names them.
public enum WhileAway {
    /// How long the line stays.
    public static let stay: TimeInterval = 10

    private enum News {
        case needsYou, finished(Int), isReady

        /// What the person has to do comes first, then what they can do.
        var rank: Int {
            switch self {
            case .needsYou: return 0
            case .isReady: return 1
            case .finished: return 2
            }
        }

        func words(for title: String) -> String {
            switch self {
            case .needsYou: return title + " needs you"
            case .finished(let pages): return "\(title) finished \(ComicStage.plural(pages, "page"))"
            case .isReady: return title + " is ready to read"
            }
        }
    }

    /// Nil when nothing the person would look for has changed. A comic that is new on the list is no news: they, or
    /// another of their devices, just made it.
    public static func line(from before: [MyComic], to after: [MyComic]) -> String? {
        let known = Dictionary(before.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let changed = after.compactMap { comic -> (MyComic, News)? in
            known[comic.id].flatMap { news(from: $0, to: comic) }.map { (comic, $0) }
        }
        // Of two that matter as much, the one that comes first in the list.
        let ranks = changed.map(\.1.rank)
        guard let first = ranks.min().flatMap(ranks.firstIndex(of:)) else { return nil }
        let others = changed.count > 1 ? ", and \(changed.count - 1) more moved on" : ""
        return "While you were away: " + changed[first].1.words(for: changed[first].0.title) + others + "."
    }

    private static func news(from before: MyComic, to after: MyComic) -> News? {
        guard after.set == nil else { return nil }
        if after.needsYou, !before.needsYou { return .needsYou }
        guard let was = before.pagesDrawn, let drawn = after.pagesDrawn, drawn > was else { return nil }
        // A handmade book on the bench is not one to read yet, however many of its pages are drawn.
        if let pages = after.pageCount, drawn >= pages, after.reading != nil { return .isReady }
        return .finished(drawn - was)
    }
}

/// Whether there is something to tell somebody who comes back: they were out of the app for a while, and the list they
/// left knew everything they had seen. After the Studio was open it does not, until it is read again: what was done
/// there was done in front of them. Kept with the list, so it also counts when the system ended the app meanwhile.
public struct MyComicsAbsence: Codable, Sendable, Equatable {
    public static let least: TimeInterval = 5 * 60

    private var left: Date?
    private var isUntold = false
    private var knowsAll = false

    public init() {}

    public mutating func leave(at moment: Date) {
        left = moment
    }

    public mutating func comeBack(at moment: Date) {
        if let left, moment.timeIntervalSince(left) >= Self.least { isUntold = true }
        left = nil
    }

    public mutating func openStudio() {
        knowsAll = false
    }

    /// A new list is here. True when what it has over the last one happened while the person was away, which is told once.
    public mutating func readList() -> Bool {
        defer {
            isUntold = false
            knowsAll = true
        }
        return isUntold && knowsAll
    }
}
