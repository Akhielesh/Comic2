import Foundation

/// When the reader fetches pages before they are shown, and which (EXPERIENCE § 5.11): the next ones as soon as a page is
/// shown, and the rest of the edition that is open once the comic is being read, so it goes on in a tunnel. Never over a
/// connection that costs by the byte, and only while the comic is on the screen.
public struct ReadingAhead: Equatable, Sendable {
    /// Whether anything may be fetched ahead now.
    public struct Standing: Equatable, Sendable {
        public var connection: ReadingConnection
        public var isLowPower: Bool
        /// Reading it leaves something on this device, which only a published comic from the Library does.
        public var isKeepable: Bool
        /// Opened from Look inside, and no page turned yet.
        public var isGlance: Bool
        /// The download the person asked for brings every file by itself.
        public var isDownloading: Bool
        /// The app is open, and no other screen lies over the reader.
        public var isInFront: Bool

        public init(connection: ReadingConnection, isLowPower: Bool, isKeepable: Bool, isGlance: Bool,
                    isDownloading: Bool, isInFront: Bool) {
            self.connection = connection
            self.isLowPower = isLowPower
            self.isKeepable = isKeepable
            self.isGlance = isGlance
            self.isDownloading = isDownloading
            self.isInFront = isInFront
        }

        public var isAllowed: Bool {
            connection == .unmetered && !isLowPower && isKeepable && !isGlance && !isDownloading && isInFront
        }
    }

    /// How long the comic has to be open for the rest of it to follow, when fewer than two pages have been turned.
    public static let stay: TimeInterval = 20
    /// Pages turned quickly go first: only the place where the reader stays is prepared further.
    public static let pause: TimeInterval = 2
    private static let turnsNeeded = 2
    private static let next = 4

    /// The comic is being read, so the rest of it follows and not only the next pages.
    public private(set) var goesOn = false
    /// Another one for every new try. Files that could not come at all are asked for again when a page is turned.
    public private(set) var round = 0
    private var turns = 0
    private var waitsForATurn = false

    public init() {}

    /// Whether the reader gives up the pages that are not on the screen when the app goes to the background. Not while
    /// the voice reads on, and only what can be read again at no cost: a comic that leaves nothing on this device has to
    /// be downloaded for it, and so do the smaller files of Low Data Mode, which are never kept.
    public static func givesUpPages(isPlaying: Bool, isKeepable: Bool, connection: ReadingConnection) -> Bool {
        guard !isPlaying else { return false }
        switch connection {
        case .unmetered: return true
        case .cellular, .offline: return isKeepable
        case .lowData: return false
        }
    }

    /// Another edition or another comic: it has to be read first, like any other.
    public mutating func opened() {
        self = ReadingAhead(round: round + 1)
    }

    private init(round: Int) { self.round = round }

    /// Another page is on the screen, by hand or by the voice.
    public mutating func turned() {
        if !goesOn {
            turns += 1
            goesOn = turns >= Self.turnsNeeded
        }
        guard waitsForATurn else { return }
        waitsForATurn = false
        round += 1
    }

    public mutating func stayed() {
        if !goesOn { goesOn = true }
    }

    /// The files do not come now. Nothing more is asked for until a page is turned.
    public mutating func gaveUp() {
        if !waitsForATurn { waitsForATurn = true }
    }

    /// The pages to fetch, in this order: the ones after the screen, the nearest first, and once the comic is being read
    /// also the ones before it. `shown` are the pages on the screen; there are none on the End card, after the last one.
    public func pages(of count: Int, shown: Range<Int>) -> [Int] {
        let all = 0..<max(0, count)
        let shown = shown.isEmpty ? all.upperBound..<all.upperBound : shown.clamped(to: all)
        let after = shown.upperBound..<all.upperBound
        guard goesOn else { return Array(after.prefix(Self.next)) }
        return Array(after) + Array(shown) + Array((0..<shown.lowerBound).reversed())
    }
}

/// The files of one try, one after the other. One that does not come is passed over and asked for once more at the end;
/// then the try is over.
public struct FilesAhead: Equatable, Sendable {
    public enum Outcome: Equatable, Sendable {
        /// It is on this device, now or before.
        case here
        /// The answer was not the file. After many of them in a row it is not about the files.
        case failed
        /// There was no answer. After a few of them there is no use in asking for the others.
        case unanswered
        /// The reader wanted a file itself. This one is asked for again.
        case gaveWay
        /// The comic is not written down yet, or there is no connection.
        case notNow
        /// There is no more room for this comic.
        case full
    }

    private static let unansweredLimit = 3
    private static let failedLimit = 8

    private var settled: Set<URL> = []
    private var failed: Set<URL> = []
    /// In a row, up to now.
    private var unanswered = 0
    private var failures = 0
    /// Nothing more is asked for in this try.
    public private(set) var isOver = false
    /// Another try, once a page is turned, may do better.
    public private(set) var isWorthATurn = false

    public init() {}

    public func next(in order: [URL]) -> URL? {
        guard !isOver else { return nil }
        return order.first { !settled.contains($0) && !failed.contains($0) }
            ?? order.first { !settled.contains($0) }
    }

    public mutating func ended(_ url: URL, _ outcome: Outcome) {
        switch outcome {
        case .here:
            settled.insert(url)
            (unanswered, failures) = (0, 0)
        case .failed, .unanswered:
            if !failed.insert(url).inserted { settled.insert(url) }
            failures += 1
            unanswered = outcome == .unanswered ? unanswered + 1 : 0
            if unanswered >= Self.unansweredLimit || failures >= Self.failedLimit { stop(isWorthATurn: true) }
        case .gaveWay:
            break
        case .notNow:
            stop(isWorthATurn: true)
        case .full:
            stop(isWorthATurn: false)
        }
    }

    /// Whether the reader gets a moment before the next file: after its own one, and where something is wrong.
    public static func waits(after outcome: Outcome) -> Bool { outcome != .here }

    private mutating func stop(isWorthATurn: Bool) {
        isOver = true
        self.isWorthATurn = isWorthATurn
    }
}

/// The files the reader asks for go before the ones that are fetched ahead of it. While it waits for one, nothing is
/// fetched ahead, and what was on its way is given up: a page never shares the connection with a later one.
public actor ReaderComesFirst {
    private var asked = 0
    /// How often the reader has asked, for telling a file that gave way from one that failed.
    private var count = 0
    private var ahead: [UUID: Task<Data, any Error>] = [:]
    private var waiting: [CheckedContinuation<Void, Never>] = []

    public init() {}

    /// A file for the screen, or for the voice.
    public func now<Value: Sendable>(_ load: @Sendable () async throws -> Value) async throws -> Value {
        asked += 1
        count += 1
        for file in ahead.values { file.cancel() }
        defer {
            asked -= 1
            if asked == 0 {
                for one in waiting { one.resume() }
                waiting = []
            }
        }
        return try await load()
    }

    /// A file for later. Nil when the reader asked for one of its own meanwhile, once that has come.
    public func later(_ load: @escaping @Sendable () async throws -> Data) async throws -> Data? {
        guard asked == 0 else {
            await turn()
            return nil
        }
        let before = count
        let id = UUID()
        let file = Task(priority: .utility) { try await load() }
        ahead[id] = file
        defer { ahead[id] = nil }
        do {
            return try await withTaskCancellationHandler { try await file.value } onCancel: { file.cancel() }
        } catch {
            guard count != before, !Task.isCancelled, PageLoadProblem.isCancellation(error) else { throw error }
            await turn()
            return nil
        }
    }

    /// Until the reader has what it asked for.
    private func turn() async {
        guard asked > 0 else { return }
        await withCheckedContinuation { waiting.append($0) }
    }
}
