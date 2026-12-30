import Accessibility
import Observation
import UIKit

/// EXPERIENCE § 2.5: the work that goes on in a comic after the studio has closed, for the one line over the tabs.
///
/// While the studio is open it says itself what runs (`StudioSession.runs`), and this is still. Once it has closed with a
/// run alive, or My comics was read and has a comic that is being drawn, the app listens to that comic's stream until the
/// server ends it: one long request, closed in the background and opened once more when the app comes back. It starts
/// nothing, asks on no clock, and leaves without a word when the stream cannot be had twice in a row; My comics still says
/// how the comic stands.
@MainActor
@Observable
final class StudioRunFollower {
    static let shared = StudioRunFollower()

    private var line: RunLine?
    /// The end the person has closed over the reader. It may still wait for them over the tabs.
    private var closedOverReader: RunLine?
    private var isStudioOpen = false
    /// The comic being followed.
    @ObservationIgnored private var watch: RunWatch?
    @ObservationIgnored private var following: Task<Void, Never>?
    @ObservationIgnored private var isInBackground = false
    /// It gave up, and waits for a new reason to listen: the studio closes, the app comes back, or the connection does.
    @ObservationIgnored private var hasGivenUp = false
    /// The end that VoiceOver has been told of.
    @ObservationIgnored private var announced: RunLine?
    /// What My comics said of a comic that turned out to have nothing going on. Read again word for word, it is not
    /// tried again.
    @ObservationIgnored private var quiet: MyComic?
    /// When the list came that was looked through last. Each is looked through once.
    @ObservationIgnored private var lookedThrough: Date?
    /// The studio since it opened.
    @ObservationIgnored private var visit = StudioVisit()
    /// The comic the studio was at when it closed, when it had told what goes on there.
    @ObservationIgnored private var justLeft: (comic: String, at: ContinuousClock.Instant)?

    /// The server saves a comic a moment after its last change. Read sooner, My comics would still say "drawing".
    private static let saving: Duration = .milliseconds(1_500)
    /// For this long after the studio has closed, what it showed is newer than what My comics reads.
    private static let seen: Duration = .seconds(10)

    private init() {
        observe(UIApplication.didEnterBackgroundNotification) { follower in
            follower.isInBackground = true
            follower.stopListening()
        }
        observe(UIApplication.willEnterForegroundNotification) { follower in
            follower.isInBackground = false
            follower.hasGivenUp = false
            follower.listen()
        }
    }

    // MARK: The line

    /// What the tabs show now; nil for nothing.
    var shownLine: RunLine? {
        guard !isStudioOpen, !NetworkStatus.shared.isOffline, AccountSession.shared.phase == .signedIn else { return nil }
        return line
    }

    /// The end that a reader has to tell, in the line's place; nil while the work goes on and once it was closed there.
    var newsForReader: RunLine? {
        guard let line = shownLine, line.standing != .working, line != closedOverReader else { return nil }
        return line
    }

    /// The line of this comic while it is being worked on, so that its card and the line over the tabs say the same.
    func workLine(of comic: MyComic) -> RunLine? {
        guard let line = shownLine, line.standing == .working,
              line.comicID.uuidString.lowercased() == comic.id else { return nil }
        return line
    }

    /// The comic is being worked on, as far as the app has heard, or is open in the studio, perhaps in another window.
    func isBusy(with comic: MyComic) -> Bool {
        // The studio may have gone on to another comic since it told of this one.
        if let id = UUID(uuidString: comic.id), StudioSession.shared.runs.isLive(in: id) { return true }
        if isStudioOpen { return StudioSession.shared.place?.comicID == comic.id }
        return workLine(of: comic) != nil
    }

    func comic(_ id: UUID) -> MyComic? {
        let id = id.uuidString.lowercased()
        return MyComicsStore.shared.comics?.first { $0.id == id }
    }

    /// The comic whose end the line tells, or will.
    var toldComic: String? {
        hasGivenUp ? nil : (watch?.run.comicID ?? line?.comicID)?.uuidString.lowercased()
    }

    /// Where the line leads.
    func path(for line: RunLine) -> String {
        line.path(studioIsAt: StudioSession.shared.place, comic: comic(line.comicID))
    }

    /// The end came into sight: VoiceOver says it once, after what it is saying.
    func announce(_ line: RunLine) {
        guard line.standing != .working, line != announced else { return }
        announced = line
        var spoken = AttributedString(line.spoken)
        spoken.accessibilitySpeechAnnouncementPriority = .low
        AccessibilityNotification.Announcement(spoken).post()
    }

    /// An end that waits for nobody was there long enough. Another comic may still be at work.
    func wasSeen(_ line: RunLine) {
        guard line == self.line, line.standing == .settled else { return }
        self.line = nil
        listen()
    }

    /// The person closed the notice over the reader, or went where it leads. What needs them stays over the tabs.
    func closedOverReader(_ line: RunLine) {
        guard line == self.line else { return }
        if line.standing == .settled { wasSeen(line) } else { closedOverReader = line }
    }

    /// My comics has a new list. A comic that no longer waits was seen to elsewhere, or is gone.
    func comicsChanged() {
        guard let line, line.standing == .needsYou, comic(line.comicID)?.needsYou != true else { return }
        self.line = nil
        listen()
    }

    /// The person came to My comics, and its list is as new as it gets: read for them just now, or a moment ago for
    /// another screen. After a launch, and for a run begun on another device, it is the first to know of a comic being
    /// drawn: the first in the list is followed, when nothing else is. Found while the studio is open, it waits for the
    /// studio to close. The reads this follower asks for itself do not come here, or one end could lead to the next
    /// beginning.
    func look(through comics: [MyComic], readAt moment: Date?) {
        guard isStudioOpen || line == nil, following == nil, !isInBackground, moment != lookedThrough else { return }
        lookedThrough = moment
        let drawings = comics.filter { $0 != quiet && !wasJustSeen($0) }.compactMap(RunWatch.init(foundIn:))
        guard !isStudioOpen else { return visit.find(drawings) }
        guard let found = drawings.first else { return }
        hasGivenUp = false
        listen(orTo: found)
    }

    private func wasJustSeen(_ comic: MyComic) -> Bool {
        guard let justLeft, justLeft.comic == comic.id else { return false }
        return justLeft.at.duration(to: .now) < Self.seen
    }

    /// The comic was deleted: nothing more is said of it.
    func forget(_ comic: UUID) {
        visit.forget(comic)
        guard (watch?.run.comicID ?? line?.comicID) == comic else { return }
        stop()
        line = nil
        listen()
    }

    // MARK: The studio

    /// From here on the studio itself says what goes on, starting from as far as the app has heard.
    func studioOpened() {
        guard !isStudioOpen else { return }
        isStudioOpen = true
        // A run that only My comics has told of is not the studio's to go on with: it finds it by itself.
        if let watch, watch.isToldOf { StudioSession.shared.note(watch.known) }
        stopListening()
        visit = StudioVisit(after: watch)
        watch = nil
        // The person has come back to it.
        if line?.standing != .needsYou { line = nil }
    }

    /// The workspace left the screen: what still runs is followed from here.
    func studioClosed() {
        isStudioOpen = false
        hasGivenUp = false
        // What waited for the person before is behind them: they were there, or they have something new under way.
        let place = StudioSession.shared.place?.comicID
        if StudioSession.shared.runs.live != nil || place == line?.comicID.uuidString.lowercased() { line = nil }
        let hasTold = place.flatMap(UUID.init(uuidString:)).map(visit.hasTold) ?? false
        justLeft = hasTold ? place.map { ($0, .now) } : nil
        // What My comics had found goes on, unless the studio has told more of it, or of other work.
        if line == nil, StudioSession.shared.runs.live == nil {
            watch = visit.goesOn
            // Found in a list from a while ago, its count is no longer known.
            if MyComicsRefresh.isDue(lastRead: lookedThrough, now: Date()) { watch?.stopListening() }
        }
        visit = StudioVisit()
        listen(newsFrom: place)
    }

    /// The studio tells of a run. Its page goes on for a while after it has left the screen.
    func hear(_ run: StudioRun) {
        guard !isStudioOpen else { return visit.hear(run) }
        if var watch, watch.run.comicID == run.comicID {
            watch.hear(run)
            self.watch = watch
            show()
        } else if run.phase != .settled {
            listen(newsFrom: run.comicID.uuidString.lowercased())
        }
    }

    // MARK: The app

    func connectionChanged() {
        if NetworkStatus.shared.isOffline {
            stopListening()
        } else {
            hasGivenUp = false
            listen()
        }
    }

    /// Signed out: nothing of the last person's work stays.
    func forget() {
        stop()
        line = nil
        closedOverReader = nil
        announced = nil
        quiet = nil
        lookedThrough = nil
        visit = StudioVisit()
        justLeft = nil
        hasGivenUp = false
    }

    // MARK: Listening

    /// Listens to the comic it follows, or else to the latest one with a run alive, or else to the one `found` in My
    /// comics. Nothing happens while it already does, or while the end of another comic still shows. `newsFrom` is the
    /// comic the studio has just told of.
    private func listen(newsFrom current: String? = nil, orTo found: RunWatch? = nil) {
        guard following == nil, !isStudioOpen, !isInBackground, !hasGivenUp, !NetworkStatus.shared.isOffline,
              let person = AccountSession.shared.user, AccountSession.shared.phase == .signedIn else { return }
        if watch == nil {
            guard line == nil else { return }
            watch = StudioSession.shared.runs.live.map {
                RunWatch($0, isCurrent: $0.comicID.uuidString.lowercased() == current)
            } ?? found
            guard watch != nil else { return }
        }
        MyComicsStore.shared.open(for: person)
        show()
        following = Task { await follow() }
    }

    /// Closes the stream and keeps the comic, for when the app or the connection comes back.
    private func stopListening() {
        following?.cancel()
        following = nil
        watch?.stopListening()
    }

    private func stop() {
        stopListening()
        watch = nil
    }

    private func follow() async {
        var tries = RunAttachTries()
        let clock = ContinuousClock()
        while !Task.isCancelled, let comic = watch?.run.comicID {
            let opened = clock.now
            let ending: RunAttachTries.Ending
            do {
                ending = .server(try await AccountSession.shared.api.hearWork(on: comic, over: AppTransport.streams) { news in
                    await self.hear(news)
                })
            } catch is AccountKeeper.Ending {
                guard !Task.isCancelled else { return }
                leave(for: comic)
                return await AccountSession.shared.sessionMayHaveEnded()
            } catch {
                ending = .failed(RequestOutcome.classify(error))
            }
            guard !Task.isCancelled else { return }
            switch tries.next(after: ending, openFor: TimeInterval(opened.duration(to: clock.now).components.seconds)) {
            case .settle: return await settle()
            case .attach(let wait): try? await Task.sleep(for: .seconds(wait))
            case .leave:
                if case .failed(.definite) = ending { return leave(for: comic) }
                return giveUp()
            }
        }
    }

    private func hear(_ news: LiveWorkNews) {
        // The stream was closed while this was on its way.
        guard !Task.isCancelled, var watch else { return }
        watch.hear(news)
        self.watch = watch
        guard case .joined = news else { return show() }
        // After a while away, what was there stays until My comics says where the run is now.
        if watch.hasLostCount { return readComics() }
        guard let comic = comic(watch.run.comicID) else {
            show()
            return readComics()
        }
        self.watch?.read(comic)
        show()
    }

    /// My comics knows the comic's title and cover, how many pages it has and how many are drawn. A comic it has in its
    /// list already, with a count that is known, needs no read.
    private func readComics() {
        guard let id = watch?.run.comicID else { return }
        Task {
            await MyComicsStore.shared.refresh(asked: true)
            guard watch?.run.comicID == id else { return }
            if !MyComicsStore.shared.hasFailed, let comic = comic(id) { watch?.read(comic) }
            show()
        }
    }

    private func show() {
        guard let watch, !hasGivenUp else { return }
        let new = RunLine.working(watch, title: comic(watch.run.comicID)?.title)
        guard new != line else { return }
        line = new
        announced = nil
        closedOverReader = nil
    }

    /// Nothing runs in the comic any more. One read of My comics says what came of it, and whether it needs the person.
    private func settle() async {
        try? await Task.sleep(for: Self.saving)
        // A read that is already on its way may have been answered before the end.
        if MyComicsStore.shared.isReading { await MyComicsStore.shared.refresh() }
        if !Task.isCancelled { await MyComicsStore.shared.refresh(asked: true) }
        guard !Task.isCancelled, let watch else { return }
        let id = watch.run.comicID
        let now = MyComicsStore.shared.hasFailed ? nil : comic(id)
        StudioSession.shared.clearRuns(of: id)
        self.watch = nil
        following = nil
        // The stream knows better than a list that still says it goes on.
        quiet = now
        guard watch.hasNews(in: now) else {
            // It was over before the app came: there is no end to tell of.
            line = nil
            return listen()
        }
        line = .ended(watch, comic: now, title: comic(id)?.title)
    }

    /// The server says there is nothing to hear.
    private func leave(for comic: UUID) {
        quiet = self.comic(comic)
        giveUp()
        watch = nil
        StudioSession.shared.clearRuns(of: comic)
    }

    /// The line goes quietly. The comic is kept for the next time there is a reason to listen.
    private func giveUp() {
        hasGivenUp = true
        following = nil
        watch?.stopListening()
        // What My comics found it finds again, with counts of that moment.
        if watch?.isToldOf == false { watch = nil }
        line = nil
    }

    private func observe(_ name: Notification.Name, _ act: @escaping @MainActor @Sendable (StudioRunFollower) -> Void) {
        _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                if let self { act(self) }
            }
        }
    }
}
