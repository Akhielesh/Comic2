import Foundation

/// A page on its way to the account.
public struct PlaceSave: Equatable, Sendable {
    public let comic: String
    public let page: Int
    public let lastPage: Int
    /// When the person reached it, by this device's clock.
    public let readAt: Date
    public let epoch: String
    /// The place this device knows to be there; 0 for none. The account refuses a save that names another.
    public let revision: Int

    public enum Answer: Equatable, Sendable {
        case saved(revision: Int)
        /// Another device was there since, the consent has ended, or the account does not take this comic.
        case refused
        /// The answer never came. The page may have been saved all the same.
        case unknown
    }
}

/// What can be asked of the account about syncing, besides saving a page.
public enum ReadingSyncAction: String, Sendable {
    case get, enable, clear, disable

    /// Whether `answer` says that it was done. Each acts only on the consent it names, and the server otherwise answers
    /// with what is so instead: asked once more with that, it acts.
    public func isDone(in answer: SyncedReading) -> Bool {
        switch self {
        case .get: return true
        case .enable: return answer.isOn
        case .clear: return answer.places.isEmpty
        case .disable: return !answer.isOn
        }
    }
}

/// When the account's places are worth reading again. Never on a timer.
public enum ReadingSyncMoment: Sendable {
    /// The Reading page opened, or somebody has just signed in: whether it is on has to be found out.
    case readingPage, signIn
    case pull
    /// The Library, or the whole app, is back on screen.
    case comingBack
    /// The account did not take a page: another device may have been there since.
    case refused
}

/// Which pages of the comics open in the reader go to the account, and when: the rules of the web's
/// `createReadingRecorder`, for every open comic at once. It asks for nothing itself: `ReadingSyncStore` sends what is
/// handed out here and brings the answers back.
///
/// - Nothing is handed out before the person has turned syncing on, and then only pages turned to since.
/// - One save at a time for each comic; while one is out the latest page wins. No save while the account is asked
///   anything else, so its answer is never older than what was saved.
/// - A page the account did not answer about waits, in memory and while its comic is open, for the next turn, or for the
///   connection or the person to come back.
/// - After a refusal nothing of that comic goes until the account was read again. The first one asks for that at once, and
///   the page then goes with what the account has now. If that is refused as well, the account does not take this comic,
///   and it is not asked about it again before the comic is opened again.
public struct ReadingSync: Equatable, Sendable {
    /// How long a page stays on screen before it is worth saving.
    public static let rest: TimeInterval = 2
    static let staleAfter: TimeInterval = 5 * 60

    /// Nil until the account has answered once.
    public private(set) var reading: SyncedReading?
    /// When that was.
    public private(set) var readAt: Date?
    /// The comics whose page the account does not have yet.
    private var turns: [String: Turn] = [:]
    /// The comics in the reader.
    private var open: Set<String> = []
    private var saves: [String: PlaceSave] = [:]
    private var refused: Set<String> = []
    /// The refused comics whose page waits for the account to be read now.
    private var waiting: Set<String> = []
    /// Those it was read for already, and that it has not taken since.
    private var readFor: Set<String> = []
    private var isAsking = false

    fileprivate struct Turn: Equatable, Sendable {
        let page: Int
        let lastPage: Int
        let readAt: Date
        /// It has rested, or its comic was closed: it goes as soon as it can.
        var isDue = false
    }

    /// The page of a comic that has yet to go, before a turn that may be taken back.
    public struct Pending: Equatable, Sendable {
        fileprivate let turn: Turn?
        fileprivate let epoch: String?
    }

    public init(reading: SyncedReading? = nil, readAt: Date? = nil) {
        self.reading = reading
        self.readAt = readAt
    }

    public var isOn: Bool { reading?.isOn == true }

    /// Without any answer yet, as when the read after the sign-in failed, whether it is on is still to be found out.
    private var mayBeOn: Bool { reading?.isOn ?? true }

    /// Something is on its way, or goes as soon as it can.
    public var isBusy: Bool { !saves.isEmpty || !waiting.isEmpty || turns.values.contains(where: \.isDue) }

    public func isDue(_ moment: ReadingSyncMoment, now: Date) -> Bool {
        switch moment {
        case .readingPage, .signIn: return true
        case .refused: return !waiting.isEmpty
        case .pull: return mayBeOn
        case .comingBack:
            guard mayBeOn else { return false }
            guard let readAt, readAt <= now else { return true }
            return now.timeIntervalSince(readAt) >= Self.staleAfter
        }
    }

    // MARK: The pages

    /// The person is on this page of a published comic. False when there is nothing to save for it.
    public mutating func turned(to page: Int, of lastPage: Int, in comic: String, at readAt: Date) -> Bool {
        guard isOn, LibraryComic.isSlug(comic), SyncedPlace.isPage(page, of: lastPage) else { return false }
        if open.insert(comic).inserted { readFor.remove(comic) }
        turns[comic] = Turn(page: page, lastPage: lastPage, readAt: readAt)
        // With a save out, what the account has is known only once that is answered.
        guard saves[comic] == nil, accountHas(comic) else { return true }
        turns[comic] = nil
        return false
    }

    public func pending(in comic: String) -> Pending {
        Pending(turn: turns[comic], epoch: reading?.epoch)
    }

    /// The turns since `before` were none, so no page of them goes. True when one had yet to go then: it rests anew.
    public mutating func takeBack(in comic: String, to before: Pending) -> Bool {
        turns[comic] = nil
        // The account may have been read meanwhile.
        guard let turn = before.turn, before.epoch == reading?.epoch, isNewest(turn, in: comic) else { return false }
        return turned(to: turn.page, of: turn.lastPage, in: comic, at: turn.readAt)
    }

    /// The page has rested.
    public mutating func rested(in comic: String) -> PlaceSave? {
        turns[comic]?.isDue = true
        return next(for: comic)
    }

    /// The reader closed, or went on to another comic: the last chance for this one.
    public mutating func closed(_ comic: String) -> PlaceSave? {
        open.remove(comic)
        return rested(in: comic)
    }

    /// The app leaves the screen, or the person or the connection is back: every page goes without waiting any longer.
    public mutating func hurry() -> [PlaceSave] {
        turns.keys.sorted().compactMap { rested(in: $0) }
    }

    /// Hands out what is to be saved next, if anything is.
    public mutating func answered(_ save: PlaceSave, _ answer: PlaceSave.Answer) -> PlaceSave? {
        // Signed out, or somebody else, meanwhile.
        guard saves[save.comic] == save else { return nil }
        saves[save.comic] = nil
        if case .saved(let revision) = answer, revision >= max(1, save.revision),
           let place = SyncedPlace(comic: save.comic, page: save.page, lastPage: save.lastPage, readAt: save.readAt,
                                   revision: revision) {
            reading?.keep(place)
            readFor.remove(save.comic)
        } else {
            if answer != .unknown {
                refused.insert(save.comic)
                if readFor.insert(save.comic).inserted { waiting.insert(save.comic) }
            }
            if turns[save.comic] == nil {
                turns[save.comic] = Turn(page: save.page, lastPage: save.lastPage, readAt: save.readAt,
                                         isDue: waiting.contains(save.comic))
            }
        }
        return next(for: save.comic)
    }

    private mutating func next(for comic: String) -> PlaceSave? {
        guard !isAsking, saves[comic] == nil, let turn = turns[comic] else { return nil }
        let isKnown = accountHas(comic)
        if turn.isDue, !isKnown, !refused.contains(comic), let reading, reading.isOn, let epoch = reading.epoch {
            let save = PlaceSave(comic: comic, page: turn.page, lastPage: turn.lastPage, readAt: turn.readAt,
                                 epoch: epoch, revision: reading.place(in: comic)?.revision ?? 0)
            turns[comic] = nil
            saves[comic] = save
            return save
        }
        // Its page goes, or not, when the account has been read.
        guard !waiting.contains(comic) else { return nil }
        // Nothing waits for a comic that is closed. In an open one the next turn tries again.
        if isKnown || !open.contains(comic) { turns[comic] = nil } else { turns[comic]?.isDue = false }
        return nil
    }

    /// Unless the person has read on somewhere else since: that place stays.
    private func isNewest(_ turn: Turn, in comic: String) -> Bool {
        reading?.place(in: comic).map { $0.readAt <= turn.readAt } ?? true
    }

    private func accountHas(_ comic: String) -> Bool {
        guard !waiting.contains(comic), let turn = turns[comic], let known = reading?.place(in: comic) else { return false }
        return known.page == turn.page && known.lastPage == turn.lastPage
    }

    // MARK: Asking the account

    /// From here until `took` nothing new is saved. What is out already is waited for first.
    public mutating func ask() {
        isAsking = true
    }

    /// The account answered; nil when it did not. Hands out what waited meanwhile. Pages from before a new consent do not
    /// go under it: the person cleared them, or turned syncing off and on again.
    public mutating func took(_ answer: SyncedReading?, now: Date) -> [PlaceSave] {
        isAsking = false
        let waited = waiting
        waiting = []
        if let answer {
            if !answer.isOn || answer.epoch != reading?.epoch { turns = [:] }
            refused = []
            reading = answer.withTimes(after: reading, now: now)
            readAt = now
            turns = turns.filter { isNewest($0.value, in: $0.key) }
        } else {
            // Not at once again, but with the next turn.
            for comic in waited { turns[comic]?.isDue = false }
            refused.subtract(waited)
            readFor.subtract(waited)
        }
        return turns.keys.sorted().compactMap { next(for: $0) }
    }

    /// The comic was withdrawn or is no longer public: nothing of it stays on this device.
    public mutating func forget(_ comic: String) {
        reading?.forget(comic)
        turns[comic] = nil
        waiting.remove(comic)
        // The answer to one that is still out would bring its place back.
        saves[comic] = nil
    }
}
