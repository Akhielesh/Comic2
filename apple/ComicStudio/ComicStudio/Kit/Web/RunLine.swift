import Foundation

/// The one line over the tabs while a comic is being worked on and the studio is closed (EXPERIENCE.md § 2.5 and
/// § 4.6.22). No price and nothing to press but the line itself.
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
    public let words: String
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

    /// After the end, with what My comics then says of the comic, when it could be read.
    public static func ended(_ watch: RunWatch, comic: MyComic?, title: String?) -> RunLine {
        if comic?.needsYou ?? watch.run.needsYou {
            return RunLine(watch, .needsYou, words: "Your comic needs you", shortWords: "Your comic needs you",
                           spoken: (title ?? "Your comic") + " needs you")
        }
        return RunLine(watch, .settled, title, words(for: watch.outcome(comic)))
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
        case .nothingDrawn: return "Drawing stopped"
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
