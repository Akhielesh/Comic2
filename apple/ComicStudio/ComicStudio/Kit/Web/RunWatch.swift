import Foundation

/// One comic's work as the app follows it while the studio is closed (EXPERIENCE.md § 2.5): the run the studio told of
/// (`run.state`), or the drawing My comics found under way, brought up to date by the comic's own stream. Its count never says more than the app knows. When
/// something was missed, after a while in the background, there is no count until something says where the run is.
public struct RunWatch: Sendable, Equatable {
    public private(set) var run: StudioRun
    /// The comic's own number of pages, when My comics knows it. A run's total may have the cover in it as well.
    private var pagesInComic: Int?
    /// Finished, as the studio or the Table read's own counts last said.
    private var told: Int?
    /// Finished before the stream told of single pictures.
    private var before: Int?
    /// Each picture the stream has told of since then.
    private var pictures: [RunPicture: LiveWorkNews.Standing] = [:]
    /// Those it first told of as queued. A run's own pictures were queued when it began, so in a run from before these are
    /// another run's, or drawn once already.
    private var queuedHere: Set<RunPicture> = []
    /// The run's own pictures, when it began in sight of the stream.
    private var targets: Set<RunPicture>?
    /// It began after the app started to listen.
    private var beganHere = false
    /// Runs that later ones took over from: late news of them changes nothing.
    private var left: Set<String> = []
    private var revision: Int?
    private var recordingHasEnded = false
    /// Pages that were drawn when My comics found the work. Nil for a run the studio, or the stream, told of.
    private var drawnWhenFound: Int?
    /// The stream told of a picture or a line since then.
    private var hasHeardWork = false
    /// My comics does not say which run it found.
    private var hasNoName = false

    /// `isCurrent` when the studio told of the run just now. Older news says what runs, and no longer how far it is.
    public init(_ run: StudioRun, isCurrent: Bool = true) {
        self.run = run
        guard isCurrent else { return }
        told = run.done
        if run.kind.isPictures { before = run.done }
    }

    /// The drawing that My comics finds under way in `comic`: begun on another device, or before the app was started. Nil
    /// for a comic with nothing being drawn, one that waits for the person, and a series or a collection.
    public init?(foundIn comic: MyComic) {
        guard comic.isWorkingNow(isCurrent: true), let id = UUID(uuidString: comic.id), let stage = comic.stage,
              stage.waiting > 0 else { return nil }
        // Either the whole comic is being drawn, or only the pages that wait.
        let total = stage.current + stage.waiting == stage.pages ? stage.pages : stage.waiting
        self.init(StudioRun(comicID: id, runID: "", kind: .pages, phase: .progress, done: 0, total: total,
                            needsYou: false), isCurrent: false)
        drawnWhenFound = stage.current
        hasNoName = true
        read(comic)
    }

    // MARK: What is heard

    public mutating func hear(_ news: LiveWorkNews) {
        switch news {
        case .joined(let revision):
            // The first time the studio's own count is a moment old. Later, the same revision means nothing was missed.
            if let known = self.revision, known != revision { missedSome() }
            self.revision = revision
        case .changed(let revision, let changes):
            self.revision = revision
            // A change says what became of pictures and tells of a new run in any order.
            for change in changes { note(change) }
        }
    }

    /// The app left, or lost its connection. Without a revision to compare, what happens until it is back is missed.
    public mutating func stopListening() {
        if revision == nil { missedSome() }
    }

    private mutating func missedSome() {
        told = nil
        before = nil
        pictures = [:]
        queuedHere = []
    }

    private mutating func note(_ change: LiveWorkNews.Change) {
        switch change {
        case .picture(let picture, let standing):
            hasHeardWork = true
            if pictures[picture] == nil, standing == .queued { queuedHere.insert(picture) }
            pictures[picture] = standing
        case .pictureRun(let id, let drawn):
            let drawn = Set(drawn)
            // An older message sent again names a run that is over: none of its pictures is waited for.
            let waiting = drawn.filter { pictures[$0]?.isWaiting == true }
            guard !waiting.isEmpty else { return }
            if hasNoName, waiting.isDisjoint(with: queuedHere) {
                // Its pictures were waiting before the app listened: this is the run My comics found, and its name.
                hasNoName = false
                run = run.with(runID: id)
                return
            }
            if id == run.runID {
                guard beganHere, targets == nil else { return }
            } else {
                guard !left.contains(id) else { return }
                let kind: StudioRun.Kind = drawn == [.cover] ? .cover : .pages
                follow(StudioRun(comicID: run.comicID, runID: id, kind: kind, phase: .started, done: 0,
                                 total: drawn.count, needsYou: run.needsYou))
            }
            targets = drawn
            before = 0
        case .recording(let language, let done, let total):
            let id = Self.recording + language
            if id != run.runID {
                guard !isDrawing else { return }
                follow(StudioRun(comicID: run.comicID, runID: id, kind: .tableRead, phase: .started, done: 0,
                                 total: total, needsYou: run.needsYou))
            }
            told = done
            run = run.with(total: total)
            recordingHasEnded = false
        case .recordingEnded(let language, let added):
            guard Self.recording + language == run.runID else { return }
            told = told.map { min(run.total, $0 + added) }
            recordingHasEnded = true
        }
    }

    /// The studio's page may go on for a while after it has left the screen, and tells of the same runs.
    public mutating func hear(_ news: StudioRun) {
        guard news.comicID == run.comicID else { return }
        if news.runID == run.runID {
            told = max(told ?? 0, news.done)
            drawnWhenFound = nil
            run = run.with(total: targets == nil ? news.total : nil, needsYou: news.needsYou)
        } else if news.phase != .settled, !left.contains(news.runID), news.kind.isPictures || !isDrawing {
            follow(news)
            told = news.done
        } else {
            run = run.with(needsYou: news.needsYou)
        }
    }

    /// Pictures come first: a recording beside them has its turn once they are done.
    private var isDrawing: Bool { run.kind.isPictures && (done ?? 0) < run.total }

    private mutating func follow(_ next: StudioRun) {
        left.insert(run.runID)
        run = next
        told = nil
        before = nil
        targets = nil
        beganHere = true
        recordingHasEnded = false
        drawnWhenFound = nil
        hasNoName = false
    }

    /// My comics was read while the run goes on. After something was missed its counts say again where the run is; they
    /// never take back what is known.
    public mutating func read(_ comic: MyComic) {
        pagesInComic = comic.stage?.pages ?? comic.pages
        guard run.kind == .pages, before == nil, let stage = comic.stage else { return }
        let waiting = stage.waiting
        // More pages wait than this run has: another run draws too, and these counts are not this run's.
        guard waiting > 0, waiting <= run.total else { return }
        // The counts are of pages only. A cover in the run that the stream has not told of is taken as not drawn yet.
        let coverWaits = own[.cover]?.isWaiting ?? (run.total > stage.pages)
        before = max(0, run.total - waiting - (coverWaits ? 1 : 0) - finished)
    }

    // MARK: What is known

    /// The run's own pictures, of those the stream has told of. My comics counts pages only, so a cover beside the pages it
    /// found is not one of them.
    private var own: [RunPicture: LiveWorkNews.Standing] {
        pictures.filter { picture, _ in
            targets?.contains(picture) ?? !(queuedHere.contains(picture) || (picture == .cover && !isToldOf))
        }
    }

    /// The run's pictures that the stream saw finish, drawn or not.
    private var finished: Int { own.values.filter { $0 == .drawn || $0 == .failed }.count }

    private var done: Int? {
        let counted = before.map { $0 + finished }
        guard told != nil || counted != nil else { return nil }
        return min(run.total, max(told ?? 0, counted ?? 0))
    }

    /// Whether the cover is one of the run's pictures, when the stream has shown it.
    private var hasCover: Bool { targets?.contains(.cover) ?? (own[.cover] != nil) }

    /// Pages in the run, without its cover.
    private var pages: Int {
        let pages = max(1, run.total - (hasCover && run.total > 1 ? 1 : 0))
        return pagesInComic.map { $0 > 0 ? min(pages, $0) : pages } ?? pages
    }

    /// The page, or the line, that is being made now, of how many: "page 3 of 8", "34 of 120 lines".
    public struct Place: Sendable, Equatable {
        public let done: Int
        public let total: Int
    }

    public var place: Place? {
        guard var done, run.total > 0 else { return nil }
        guard run.kind == .pages else { return Place(done: done, total: run.total) }
        if hasCover, own[.cover]?.isWaiting == false { done -= 1 }
        return Place(done: min(max(0, done), pages), total: pages)
    }

    /// Whether My comics could say again how many pages are drawn.
    public var hasLostCount: Bool { run.kind == .pages && done == nil }

    /// The run with the count the app has reached, for the studio's own list when it takes over again.
    public var known: StudioRun { run.with(done: max(run.done, done ?? 0)) }

    /// The studio told of this run, or the stream did. The one My comics found is known by its comic alone.
    public var isToldOf: Bool { drawnWhenFound == nil }

    /// Whether there was work at all, for a run My comics found: its list can be older than the end of it. The stream told
    /// of some, or the comic has moved on since.
    public func hasNews(in comic: MyComic?) -> Bool {
        guard let drawnWhenFound, !hasHeardWork else { return true }
        return comic?.needsYou == true || (comic?.stage?.current ?? 0) > drawnWhenFound
    }

    // MARK: How it ended

    /// What a run made, once nothing is running any more.
    public enum Outcome: Sendable, Equatable {
        case pages(Int)
        case cover
        case lines(Int, of: Int)
        case tableRead
        case translation
        /// It is over, and the app cannot tell how much of it there is.
        case drawingEnded
        case recordingEnded
        /// It is over, and nothing came of it.
        case nothingDrawn
    }

    /// `comic` is what My comics says after the end, when it could be read.
    public func outcome(_ comic: MyComic?) -> Outcome {
        switch run.kind {
        case .pages: return pagesOutcome(comic)
        case .cover:
            switch pictures[.cover] {
            case .drawn?: return .cover
            case .failed?, .putBack?: return .nothingDrawn
            case .queued?, .drawing?, nil: return .drawingEnded
            }
        case .tableRead:
            guard let told, run.total > 0, recordingHasEnded else { return .recordingEnded }
            return told >= run.total ? .tableRead : .lines(told, of: run.total)
        case .translate: return .translation
        }
    }

    private func pagesOutcome(_ comic: MyComic?) -> Outcome {
        let drawn = comic.flatMap { $0.stage?.drawn ?? $0.drawn }
        let inComic = comic.flatMap { $0.stage?.pages ?? $0.pages } ?? pagesInComic
        let sawItBegin = beganHere && targets != nil
        // A run of the whole book: My comics says how much of the book is there. The studio's count has the pictures that
        // failed in it.
        if !sawItBegin, let drawn, let inComic, inComic > 0, pages >= inComic {
            return drawn > 0 ? .pages(min(drawn, inComic)) : .nothingDrawn
        }
        // Otherwise only what is known of every page: each of them ended, and how.
        let own = own
        let missed = own.filter { $0.key != .cover && ($0.value == .failed || $0.value == .putBack) }.count
        guard let done, done + own.values.filter({ $0 == .putBack }).count >= run.total else { return .drawingEnded }
        let made = sawItBegin ? pages - missed : min(pages - missed, drawn ?? .max)
        return made > 0 ? .pages(made) : .nothingDrawn
    }

    private static let recording = "table_read:"
}

private extension LiveWorkNews.Standing {
    var isWaiting: Bool { self == .queued || self == .drawing }
}

private extension StudioRun.Kind {
    var isPictures: Bool { self == .pages || self == .cover }
}

private extension StudioRun {
    func with(runID: String? = nil, done: Int? = nil, total: Int? = nil, needsYou: Bool? = nil) -> StudioRun {
        StudioRun(comicID: comicID, runID: runID ?? self.runID, kind: kind, phase: phase, done: done ?? self.done,
                  total: total ?? self.total, needsYou: needsYou ?? self.needsYou)
    }
}

/// When the app asks for a comic's stream again. There is no timer behind it: each answer leads to at most one next
/// request, and two that fail in a row are the end.
public struct RunAttachTries: Sendable, Equatable {
    public enum Next: Sendable, Equatable {
        case attach(after: TimeInterval)
        /// The work is over.
        case settle
        /// The line leaves without a word. My comics still says how the comic stands.
        case leave
    }

    public enum Ending: Sendable, Equatable {
        case server(LiveWorkEnd)
        case failed(RequestOutcome)
    }

    /// A stream open for this long was a good one: its end is no failed try.
    static let good: TimeInterval = 60
    /// A server that asks to be asked again this soon counts as a failed try, so the two never go round in circles.
    static let tooSoon: TimeInterval = 10
    static let most = 2

    private var failures = 0

    public init() {}

    public mutating func next(after ending: Ending, openFor seconds: TimeInterval) -> Next {
        switch ending {
        case .server(.settled):
            return .settle
        case .server(.goesOn):
            if seconds >= Self.tooSoon {
                failures = 0
                return .attach(after: 0)
            }
        case .failed(.definite):
            return .leave
        case .failed(.transient), .failed(.cancelled):
            if seconds >= Self.good { failures = -1 }
        }
        failures += 1
        guard failures < Self.most else { return .leave }
        var wait: TimeInterval = failures == 0 ? 1 : 3
        if case .failed(.transient(let asked?)) = ending { wait = min(QuietRetry.longestWait, max(wait, Double(asked))) }
        return .attach(after: wait)
    }
}
