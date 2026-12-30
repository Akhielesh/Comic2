import Foundation

/// One run of work on a comic, as the Studio reports it (`run.state`, docs/ios/README.md § 3.4).
public struct StudioRun: Sendable, Equatable, Identifiable {
    public enum Kind: String, Sendable, CaseIterable {
        case pages, cover, translate
        case tableRead = "table_read"
    }

    public enum Phase: String, Sendable, CaseIterable {
        case started, progress, settled
    }

    public let comicID: UUID
    /// The Studio's own name for the run, the same after a reload.
    public let runID: String
    public let kind: Kind
    public let phase: Phase
    /// Pages, lines or translated lines finished, of `total`.
    public let done: Int
    public let total: Int
    /// The comic waits for the person: an approval, a question, a choice.
    public let needsYou: Bool

    public var id: String { comicID.uuidString + "/" + runID }

    public init(comicID: UUID, runID: String, kind: Kind, phase: Phase, done: Int, total: Int, needsYou: Bool) {
        self.comicID = comicID
        self.runID = runID
        self.kind = kind
        self.phase = phase
        self.done = done
        self.total = total
        self.needsYou = needsYou
    }
}

/// The runs the Studio has told the app about, newest news last. A repeated `started` is the same run as it is now.
public struct StudioRuns: Sendable, Equatable {
    /// More than one person has going; the oldest news goes first.
    static let most = 20

    public private(set) var all: [StudioRun] = []

    public init() {}

    /// The latest run still going, for the app to follow once the studio has closed.
    public var live: StudioRun? { all.last { $0.phase != .settled } }

    /// Whether this comic is being worked on, as far as the latest news of it says.
    public func isLive(in comic: UUID) -> Bool { all.contains { $0.comicID == comic && $0.phase != .settled } }

    public mutating func note(_ run: StudioRun) {
        all.removeAll { $0.id == run.id }
        // `needsYou` is the comic's, the same on each of its runs.
        all = all.map { other in
            guard other.comicID == run.comicID, other.needsYou != run.needsYou else { return other }
            return StudioRun(comicID: other.comicID, runID: other.runID, kind: other.kind, phase: other.phase,
                             done: other.done, total: other.total, needsYou: run.needsYou)
        }
        all.append(run)
        if all.count > Self.most { all.removeFirst(all.count - Self.most) }
    }

    /// Forgets a comic's runs: nothing runs there any more, or the app cannot tell.
    public mutating func clear(comic: UUID) {
        all.removeAll { $0.comicID == comic }
    }

    /// Forgets what ended in front of the person, while the studio was open.
    public mutating func clearSettled() {
        all.removeAll { $0.phase == .settled }
    }
}

/// One opening of the studio, for the line over the tabs (EXPERIENCE.md § 2.5): the drawings My comics has found, before
/// and since, and which comics the studio has spoken of itself. It speaks of a comic only once it has read it anew.
public struct StudioVisit: Sendable, Equatable {
    /// The one the app followed until the studio opened.
    private var followed: RunWatch?
    /// Those in the newest list read since then, in its order.
    private var found: [RunWatch] = []
    private var told: Set<UUID> = []

    /// `watch` is what the app followed until now. A run that was told of is the studio's to go on with.
    public init(after watch: RunWatch? = nil) {
        if let watch, !watch.isToldOf { followed = watch }
    }

    /// My comics was read while the studio is open: in another window, or as the studio closes.
    public mutating func find(_ drawings: [RunWatch]) { found = drawings }

    public mutating func hear(_ run: StudioRun) { told.insert(run.comicID) }

    /// Whether the person saw there how the work on this comic stands.
    public func hasTold(of comic: UUID) -> Bool { told.contains(comic) }

    /// The comic was deleted.
    public mutating func forget(_ comic: UUID) {
        if followed?.run.comicID == comic { followed = nil }
        found.removeAll { $0.run.comicID == comic }
    }

    /// What the app goes on with after it: nil when the studio has said what became of it, or nothing was found. What was
    /// followed comes first, because its end is still to be told.
    public var goesOn: RunWatch? {
        ([followed].compactMap { $0 } + found).first { !hasTold(of: $0.run.comicID) }
    }
}
