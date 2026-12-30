import Foundation

/// The one line over the tabs while a comic is being worked on and the studio is closed (EXPERIENCE.md § 2.5 and
/// § 4.6.22). No price and nothing to press but the line itself. Its end is told over the reader instead while the person
/// reads (`RunNoticeTiming`).
public struct RunLine: Sendable, Equatable {
    public enum Standing: Sendable, Equatable {
        case working
        /// Over: it stays for ten seconds.
        case settled
        /// Over, and the comic waits for the person: it stays until they come.
        case needsYou
    }

    public let comicID: UUID
    public let kind: StudioRun.Kind
    public let standing: Standing
    /// "Drawing page 3 of 8".
    public private(set) var words: String
    /// Fewer words, for a line without the room; the same when there are none.
    public let shortWords: String
    /// "Night Market, drawing page 3 of 8".
    public let spoken: String
    /// How much of the work is done, from 0 to 1, while it goes on and its count is known. A cover and a translation
    /// have words only.
    public let part: Double?

    /// How long a line that waits for nobody stays after the end.
    public static let settledStay: TimeInterval = 10

    /// While the work goes on. `title` is nil for a comic My comics has not read yet.
    public static func working(_ watch: RunWatch, title: String?) -> RunLine {
        let place = watch.place
        switch watch.run.kind {
        case .pages:
            let words = place.map { "Drawing page \(min($0.done + 1, $0.total)) of \($0.total)" } ?? "Drawing…"
            return RunLine(watch, .working, title, words, part: part(place))
        case .cover:
            return RunLine(watch, .working, title, "Drawing the cover")
        case .tableRead:
            let short = "Recording the table read"
            guard let place else { return RunLine(watch, .working, title, short) }
            return RunLine(watch, .working, title, short + " — \(place.done) of \(lines(place.total))", short: short,
                           part: part(place))
        case .translate:
            return RunLine(watch, .working, title, "Translating…")
        }
    }

    /// After the end, with what My comics then says of the comic, when it could be read. A comic that waits says what for
    /// in its card's own words, which never name a price.
    public static func ended(_ watch: RunWatch, comic: MyComic?, title: String?) -> RunLine {
        let name = title ?? "Your comic"
        if comic?.needsYou ?? watch.run.needsYou {
            let waits = "Your comic needs you"
            return RunLine(watch, .needsYou, words: waits, shortWords: waits, spoken: name + " needs you")
                .current(for: comic)
        }
        let outcome = watch.outcome(comic)
        let words = words(for: outcome)
        guard outcome == .nothingDrawn else { return RunLine(watch, .settled, title, words) }
        return RunLine(watch, .settled, words: words, shortWords: "Nothing was drawn", spoken: name + ", drawing stopped")
    }

    /// The line as it is shown with `comic`, which My comics may have read again since the end: what a waiting comic waits
    /// for is always what its card says now, and where a tap leads.
    public func current(for comic: MyComic?) -> RunLine {
        guard standing == .needsYou, let comic, comic.needsYou else { return self }
        var line = self
        line.words = comic.nextStep?.words ?? shortWords
        return line
    }

    /// Where the line leads in the studio. A studio that is still at the comic stays as it was left; otherwise the comic
    /// opens at the step it waits at, or where the work shows. Opening a place never starts anything.
    public func path(studioIsAt place: StudioPath?, comic: MyComic?) -> String {
        if place?.comicID == comicID.uuidString.lowercased() { return StudioPath.comic(comicID).string }
        if standing == .needsYou, let comic { return comic.studioPath(on: comic.nextStep?.task) }
        switch kind {
        case .pages, .cover: return StudioPath.comic(comicID, task: .pages).string
        case .translate: return StudioPath.comic(comicID, task: .languages).string
        case .tableRead: return StudioPath.comic(comicID).string
        }
    }

    private static func words(for outcome: RunWatch.Outcome) -> String {
        switch outcome {
        case .pages(let count): return ComicStage.plural(count, "page") + " drawn"
        case .cover: return "Cover drawn"
        case .lines(let done, let total): return "\(done) of \(lines(total)) recorded"
        case .tableRead: return "Table read recorded"
        case .translation: return "Translation finished"
        case .drawingEnded: return "Drawing finished"
        case .recordingEnded: return "Recording finished"
        case .nothingDrawn: return "Nothing was drawn. Open it to see why."
        }
    }

    private static func lines(_ count: Int) -> String { ComicStage.plural(count, "line") }

    private static func part(_ place: RunWatch.Place?) -> Double? {
        place.map { min(1, max(0, Double($0.done) / Double(max(1, $0.total)))) }
    }

    private init(_ watch: RunWatch, _ standing: Standing, words: String, shortWords: String, spoken: String,
                 part: Double? = nil) {
        comicID = watch.run.comicID
        kind = watch.run.kind
        self.standing = standing
        self.words = words
        self.shortWords = shortWords
        self.spoken = spoken
        self.part = part
    }

    private init(_ watch: RunWatch, _ standing: Standing, _ title: String?, _ words: String, short: String? = nil,
                 part: Double? = nil) {
        // Read aloud, the dash and the dots are pauses.
        let read = words.replacingOccurrences(of: " — ", with: ", ").replacingOccurrences(of: "…", with: "")
        self.init(watch, standing, words: words, shortWords: short ?? words,
                  spoken: (title ?? "Your comic") + ", " + read.prefix(1).lowercased() + read.dropFirst(), part: part)
    }
}

/// When an end is told over the reader (EXPERIENCE.md § 2.5). Whoever reads hears of it there, once: it waits for a moment
/// at rest, a finished one goes after ten seconds in sight, and one that needs the person stays until they close it. The
/// view asks at every short step what to show; this holds what has happened so far.
public struct RunNoticeTiming: Sendable, Equatable {
    /// How the reader is now.
    public struct Moment: Sendable, Equatable {
        /// The reader is in the window in front, with nothing over it.
        public let isInSight: Bool
        /// The person has brought the page closer.
        public let isZoomed: Bool
        /// A finger moves the page, or it still moves on.
        public let isMoving: Bool
        /// Read to me speaks.
        public let isReadAloud: Bool
        /// With VoiceOver or Switch Control, reaching a button takes as long as it takes.
        public let staysUntilClosed: Bool

        public init(isInSight: Bool, isZoomed: Bool = false, isMoving: Bool = false, isReadAloud: Bool = false,
                    staysUntilClosed: Bool = false) {
            self.isInSight = isInSight
            self.isZoomed = isZoomed
            self.isMoving = isMoving
            self.isReadAloud = isReadAloud
            self.staysUntilClosed = staysUntilClosed
        }
    }

    public enum Event: Sendable, Equatable {
        /// VoiceOver may say it now: nobody else is speaking.
        case announce(RunLine)
        /// It was in sight for long enough and is not told again.
        case seen(RunLine)
    }

    /// What the reader shows now.
    public private(set) var shown: RunLine?
    private var news: RunLine?
    private var hasComeUp = false
    private var isAnnounced = false
    private var timeInSight: TimeInterval = 0
    private let stay: TimeInterval

    public init(stay: TimeInterval = RunLine.settledStay) {
        self.stay = stay
    }

    /// `seconds` have passed since the last step. `line` is what there is to tell; work that goes on is no news.
    public mutating func pass(_ seconds: TimeInterval, line: RunLine?, at moment: Moment) -> [Event] {
        let line = line?.standing == .working ? nil : line
        if line != news { self = RunNoticeTiming(stay: stay) }
        news = line
        guard let line else { return [] }
        if shown != nil { timeInSight += seconds }
        // It does not come up under a moving finger. Once there, it stays while pages turn, and steps aside for a closer
        // look or a sheet.
        guard moment.isInSight, !moment.isZoomed, hasComeUp || !moment.isMoving else {
            shown = nil
            return []
        }
        if line.standing == .settled, !moment.staysUntilClosed, timeInSight >= stay {
            shown = nil
            return [.seen(line)]
        }
        shown = line
        hasComeUp = true
        guard !isAnnounced, !moment.isReadAloud else { return [] }
        isAnnounced = true
        return [.announce(line)]
    }
}
