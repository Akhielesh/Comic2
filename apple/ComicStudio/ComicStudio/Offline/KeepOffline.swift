import Accessibility
import SwiftUI

// Keep offline, wherever a comic offers it: `KeepOfflineControl` on the comic's page, `KeepOfflineAction` in a menu or
// among VoiceOver's actions. A screen with the second one needs `.keepsOffline()`, which asks its question.

/// One screen's question: the size first, then the person's yes. Nothing downloads before it.
@MainActor
@Observable
final class OfflineAsk {
    enum Prompt {
        case question(OfflineSnapshot, bytes: Int?)
        case several(Several)
        case notice(OfflineWords.Notice)

        var title: String {
            switch self {
            case .question(let snapshot, _): return OfflineWords.question(snapshot.title)
            case .several(let several): return several.title
            case .notice(let notice): return notice.title
            }
        }

        @MainActor var message: String {
            switch self {
            case .question(let snapshot, let bytes):
                return OfflineWords.questionDetail(bytes: bytes, isAccount: OfflineLibrary.shared.isAccount,
                                                   lettersOnline: snapshot.lettersOnline,
                                                   device: OnDeviceWords.deviceName)
            case .several(let several): return several.detail
            case .notice(let notice): return notice.message(device: OnDeviceWords.deviceName)
            }
        }
    }

    /// The comics of a series that one yes would keep.
    struct Several {
        let title: String
        let detail: String
        let snapshots: [OfflineSnapshot]
        let batch: OfflineBatch
    }

    /// The comic whose size is being asked for.
    private(set) var checking: String?
    /// The series all of whose sizes are.
    private(set) var checkingAll: String?
    /// It stays while the question closes, so its words do not change under it.
    private(set) var prompt: Prompt?
    var isAsking = false
    /// A short word at the bottom of the screen, for a menu that is gone by the time something happens.
    private(set) var note: String?
    @ObservationIgnored private var noteEnd: Task<Void, Never>?
    @ObservationIgnored private var asksFromMenu = false
    @ObservationIgnored private var measuring: Task<Void, Never>?
    /// The app is in front, so somebody hears what this screen says.
    @ObservationIgnored private var isActive = false
    /// The name under which links wait for the question.
    let key = "offline." + UUID().uuidString
    /// The window's layers, any of which can come over this screen before the question does.
    @ObservationIgnored weak var presentations: PresentationStack?
    @ObservationIgnored private var room = QuestionRoom()
    @ObservationIgnored private var waiting: Waiting?

    /// What of a series can be kept, as it is when it is asked: the page can change while the sizes are looked up or the
    /// question waits.
    typealias SeriesNow = @MainActor () -> OfflineSeveral

    /// What found no room, for when the screen can be seen again.
    private enum Waiting {
        case keep(slug: String, fromMenu: Bool)
        case keepAll(SeriesNow)
        case notice(OfflineWords.Notice)
    }

    func keep(_ slug: String, fromMenu: Bool) {
        guard checking != slug else { return }
        begins()
        checking = slug
        if fromMenu { show("Checking the size…", for: 12) }
        measuring = Task {
            let offer = await OfflineLibrary.shared.offer(slug)
            let hasRoom = await hasRoom()
            guard !Task.isCancelled else { return }
            // From here on it is no check any more, and what comes next does not end it.
            measuring = nil
            checking = nil
            if fromMenu { note = nil }
            switch offer {
            case .ready(let snapshot, bytes: 0):
                // Everything has been read already: there is nothing to download and so nothing to ask.
                await start(snapshot, fromMenu: fromMenu)
            case _ where !hasRoom:
                waiting = .keep(slug: slug, fromMenu: fromMenu)
            case .refused(let notice):
                ask(.notice(notice))
            case .ready(let snapshot, let bytes):
                asksFromMenu = fromMenu
                ask(.question(snapshot, bytes: bytes))
            }
        }
    }

    deinit {
        // The screen has closed for good, and nobody would see the question.
        measuring?.cancel()
    }

    /// All of a series that is not here yet, with one question. `list` must not hold on to this.
    func keepAll(_ list: @escaping SeriesNow) {
        let series = list()
        guard checkingAll == nil, !series.comics.isEmpty else { return }
        begins()
        checkingAll = series.id
        // As long as it takes: a long series is asked for a few comics at a time.
        show(OfflineSeveral.checkingTitle, for: 300)
        measuring = Task { [weak self] in
            let offers = await OfflineLibrary.shared.offers(for: series.comics)
            guard let self else { return }
            let hasRoom = await self.hasRoom()
            guard !Task.isCancelled else { return }
            self.checkingAll = nil
            self.note = nil
            self.answer(Array(zip(series.comics, offers)), about: list, hasRoom: hasRoom)
        }
    }

    private func answer(_ offers: [(slug: String, offer: OfflineLibrary.Offer)], about list: @escaping SeriesNow,
                        hasRoom: Bool) {
        let series = list()
        var snapshots: [OfflineSnapshot] = []
        var answers: [OfflineSeveral.Answer] = []
        var refusal: OfflineWords.Notice?
        // One that was hidden meanwhile, or kept by itself, is not asked about any more.
        for (slug, offer) in offers where series.comics.contains(slug) {
            switch offer {
            case .ready(let snapshot, let bytes):
                snapshots.append(snapshot)
                answers.append(.ready(bytes: bytes, lettersOnline: snapshot.lettersOnline))
            case .refused(let notice):
                refusal = refusal ?? notice
                answers.append(.refused)
            }
        }
        guard !answers.isEmpty else { return }
        let words = series.question(answers, device: OnDeviceWords.deviceName)
        let several = Several(title: words.title, detail: words.detail, snapshots: snapshots,
                              batch: OfflineBatch(id: series.id, isCollection: series.isCollection,
                                                  comics: snapshots.map(\.slug), refused: answers.count - snapshots.count))
        let hasSomeToFetch = answers.contains { $0 != .refused && !$0.isHere }
        if !snapshots.isEmpty, !hasSomeToFetch {
            // Everything has been read already. The note at the end says it.
            Task { await start(several) }
        } else if !hasRoom {
            waiting = .keepAll(list)
        } else if snapshots.isEmpty, let refusal {
            ask(.notice(refusal))
        } else {
            ask(.several(several))
        }
    }

    func confirm(_ several: Several) {
        room.moved(now: Date())
        Task {
            guard await start(several) else { return }
            show(OfflineSeveral.started(several.snapshots.count, isCollection: several.batch.isCollection), for: 3)
        }
    }

    /// True when they are on their way.
    @discardableResult
    private func start(_ several: Several) async -> Bool {
        guard let notice = await OfflineLibrary.shared.keep(several.snapshots, as: several.batch, in: presentations) else {
            return true
        }
        await say(notice)
        return false
    }

    /// Whoever asks sees this screen, and no question is up: it could not be tapped then. The newest request counts.
    private func begins() {
        room.asked(under: topLayer)
        isAsking = false
        waiting = nil
        endCheck()
    }

    private func endCheck() {
        measuring?.cancel()
        measuring = nil
        guard checking != nil || checkingAll != nil else { return }
        checking = nil
        checkingAll = nil
        note = nil
    }

    /// The person has signed out. What they asked for is not for whoever comes next.
    func forget() {
        endCheck()
        isAsking = false
        waiting = nil
        note = nil
    }

    /// The person is deleting this comic, so there is nothing more to ask about it.
    func forget(_ slug: String) {
        if case .keep(slug, _)? = waiting { waiting = nil }
        if checking == slug { endCheck() }
    }

    func app(isActive: Bool) {
        self.isActive = isActive
        tellEnd()
    }

    /// Everything of a series has ended. One screen says so, once: this one, if it can be seen. What it says already is
    /// read to its end first.
    func tellEnd() {
        let library = OfflineLibrary.shared
        guard isActive, !isAsking, note == nil, let batch = library.endedBatch, !isCovered,
              library.isTold(batch, in: presentations) else { return }
        Task {
            guard await hasRoom(), isActive, !isAsking, note == nil, let words = await library.end(batch) else { return }
            show(words, for: Self.endStay)
        }
    }

    private static var endStay: Double {
        #if DEBUG && targetEnvironment(simulator)
        // One look at the screen can take a busy CI simulator longer than the note stays.
        if DebugLaunchRoute.isUITestLaunch { return 120 }
        #endif
        return 5
    }

    func screenCame(in layer: UUID?) {
        room.stands(in: layer)
        screen(isShown: true)
    }

    func screen(isShown: Bool) {
        room.isOnScreen = isShown
        screenMoved()
    }

    func screen(showsModal: Bool) {
        room.showsModal = showsModal
        screenMoved()
    }

    /// Something came over this screen or left it. A covered screen cannot show its question: it asks again when it is
    /// back, by then perhaps with less to download.
    func screenMoved() {
        room.moved(now: Date())
        tellEnd()
        guard waiting != nil, !isCovered else { return }
        Task {
            guard await hasRoom(), let next = waiting else { return }
            waiting = nil
            switch next {
            case .keep(let slug, let fromMenu): keep(slug, fromMenu: fromMenu)
            case .keepAll(let list): keepAll(list)
            case .notice(let notice): ask(.notice(notice))
            }
        }
    }

    func confirm(_ snapshot: OfflineSnapshot) {
        // The question is closing now, and what there is to say next may be known before it has gone.
        room.moved(now: Date())
        let fromMenu = asksFromMenu
        Task { await start(snapshot, fromMenu: fromMenu) }
    }

    private func start(_ snapshot: OfflineSnapshot, fromMenu: Bool) async {
        if let notice = await OfflineLibrary.shared.keep(snapshot) {
            await say(notice)
        } else if fromMenu {
            show("Keeping “\(snapshot.title)” offline", for: 3)
        }
    }

    private func say(_ notice: OfflineWords.Notice) async {
        let hasRoom = await hasRoom()
        // Asked for again meanwhile: that answer says it.
        guard checking == nil, checkingAll == nil, !isAsking else { return }
        if hasRoom { ask(.notice(notice)) } else { waiting = .notice(notice) }
    }

    private func ask(_ next: Prompt) {
        prompt = next
        isAsking = true
    }

    /// Whether an alert can show now. What is still leaving the screen gets the time to go first.
    private func hasRoom() async -> Bool {
        while !isCovered, !Task.isCancelled {
            let pause = room.pause(now: Date())
            guard pause > 0 else { return true }
            try? await Task.sleep(for: .seconds(pause))
        }
        return false
    }

    private var isCovered: Bool {
        // Another part of the screen can have a modal up too, such as Remove all in Downloads.
        let others = presentations?.layers.outsideModals.subtracting([key]) ?? []
        return room.isCovered(under: topLayer) || !others.isEmpty
    }

    private var topLayer: UUID? {
        guard let layers = presentations?.layers else { return nil }
        return layers.waiting?.entry.id ?? layers.entries.last?.id
    }

    private func show(_ text: String, for seconds: Double) {
        note = text
        AccessibilityNotification.Announcement(text).post()
        noteEnd?.cancel()
        noteEnd = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { self?.note = nil }
        }
    }
}

extension View {
    /// Lets this screen's menus offer Keep offline (`KeepOfflineAction`). `showsModal` is true while the screen has a
    /// sheet or a question of its own up, which this one has to wait for.
    func keepsOffline(showsModal: Bool = false) -> some View {
        modifier(OfflineAsking(showsModal: showsModal, isScreen: true))
    }
}

/// Under a screen's own notes: the place of what `keepsOffline` says over the same screen, so that neither covers the
/// other.
struct OfflineNoteRoom: View {
    @Environment(OfflineAsk.self) private var ask: OfflineAsk?

    var body: some View {
        if let words = ask?.note { NoticeCapsule(words: words).hidden() }
    }
}

private struct OfflineAsking: ViewModifier {
    let showsModal: Bool
    /// False for a single control, which has no room for a note.
    let isScreen: Bool
    @State private var ask = OfflineAsk()
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.presentedLayer) private var layer
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .environment(ask)
            .overlay(alignment: .bottom) {
                if let note = ask.note { NoticeCapsule(words: note).padding(16) }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: ask.note)
            .alert(ask.prompt?.title ?? "", isPresented: $ask.isAsking, presenting: ask.prompt) { prompt in
                switch prompt {
                case .question(let snapshot, _):
                    Button("Keep offline") { ask.confirm(snapshot) }
                    Button("Cancel", role: .cancel) {}
                case .several(let several):
                    Button("Keep offline") { ask.confirm(several) }
                    Button("Cancel", role: .cancel) {}
                case .notice:
                    Button("OK", role: .cancel) {}
                }
            } message: { prompt in
                if !prompt.message.isEmpty { Text(prompt.message) }
            }
            .onAppear {
                ask.presentations = presentations
                ask.screenCame(in: layer)
            }
            .onDisappear { ask.screen(isShown: false) }
            .onChange(of: showsModal, initial: true) { _, shows in ask.screen(showsModal: shows) }
            .onChange(of: presentations.layers) { ask.screenMoved() }
            .onChange(of: scenePhase, initial: true) { _, phase in ask.app(isActive: isScreen && phase == .active) }
            .onChange(of: AccountSession.shared.user?.id) { before, _ in if before != nil { ask.forget() } }
            .onChange(of: OfflineLibrary.shared.endedBatch) { ask.tellEnd() }
            // What ended while a question or another note was up is said once that has gone.
            .onChange(of: ask.isAsking) { _, asks in if !asks { ask.screenMoved() } }
            .onChange(of: ask.note == nil) { _, isQuiet in if isQuiet { ask.tellEnd() } }
            .holdsLinks(while: ask.isAsking, key: ask.key)
    }
}

/// What a menu offers for a comic: to keep it, to stop, to finish or to remove the copy.
@MainActor
struct KeepOfflineAction {
    let title: String
    let systemImage: String
    let run: () -> Void

    /// `clearing` runs what it is given once nothing of the screen's own lies over it.
    init(slug: String, ask: OfflineAsk?, clearing: @escaping (@escaping () -> Void) -> Void = { $0() }) {
        let library = OfflineLibrary.shared
        let keep = { () -> Void in clearing { ask?.keep(slug, fromMenu: true) } }
        switch library.state(of: slug) {
        case .notKept:
            title = "Keep offline"
            systemImage = "arrow.down.circle"
            run = keep
        case .unfinished:
            title = "Finish downloading"
            systemImage = "arrow.down.circle"
            run = keep
        case .downloading:
            title = "Stop downloading"
            systemImage = "stop.circle"
            run = { Task { await library.stop(slug) } }
        case .kept:
            title = "Remove download"
            systemImage = "trash"
            run = { Task { await library.remove(slug) } }
        }
    }
}

/// `KeepOfflineAction` as a menu's button. `ask` is the screen's, read from the environment outside the menu.
struct KeepOfflineMenuItem: View {
    let slug: String
    let ask: OfflineAsk?
    var clearing: (@escaping () -> Void) -> Void = { $0() }

    var body: some View {
        let action = KeepOfflineAction(slug: slug, ask: ask, clearing: clearing)
        Button(action: action.run) { Label(action.title, systemImage: action.systemImage) }
            .accessibilityIdentifier("comic.offline")
    }
}

/// Keep offline on the comic's page: one control that keeps its place and its size, whatever the state. It asks, then
/// shows the download with Stop in it, then says quietly that the comic is kept, with the way back in its menu
/// (`OfflineControlFace`).
struct KeepOfflineControl: View {
    let comic: LibraryComic

    var body: some View {
        KeepOfflineButton(slug: comic.id)
            .modifier(OfflineAsking(showsModal: false, isScreen: false))
    }
}

/// Under the comic's controls, only without a connection: whether it can be read now.
struct KeepOfflineLine: View {
    let comic: LibraryComic

    var body: some View {
        if let line = OfflineLibrary.shared.offlineLine(of: comic.id) {
            Text(line)
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("comic.offline.state")
        }
    }
}

private struct KeepOfflineButton: View {
    let slug: String
    @Environment(OfflineAsk.self) private var ask
    private var library: OfflineLibrary { .shared }

    var body: some View {
        let state = library.state(of: slug)
        let face = library.control(for: slug, isChecking: ask.checking == slug)
        control(face)
            .buttonStyle(.plain)
            .disabled(!face.isEnabled)
            .accessibilityLabel(face.label)
            .accessibilityValue(face.value)
            .accessibilityHint(face.hint)
            .accessibilityIdentifier(Self.identifier(of: state))
            .onChange(of: state) { old, new in
                // The change is small and may be far from where VoiceOver is.
                if case .downloading = old, new == .kept {
                    AccessibilityNotification.Announcement("Kept offline").post()
                }
            }
    }

    @ViewBuilder
    private func control(_ face: OfflineControlFace) -> some View {
        switch face.tap {
        case .keep:
            Button { ask.keep(slug, fromMenu: false) } label: { label(face) }
        case .stop:
            Button { Task { await library.stop(slug) } } label: { label(face) }
        case .menu(let heading, let items):
            Menu {
                Section(heading) {
                    ForEach(items) { item in
                        Button(role: item == .remove ? .destructive : nil) { run(item) } label: {
                            Label(item.title, systemImage: Self.symbol(of: item))
                        }
                        .accessibilityIdentifier("comic.offline." + item.rawValue)
                    }
                }
            } label: {
                label(face)
            }
        }
    }

    private func label(_ face: OfflineControlFace) -> some View {
        ComicPageButtonLabel(title: face.title) {
            switch face.symbol {
            case .download: Image(systemName: "arrow.down.circle")
            case .waiting: Image(systemName: "clock")
            case .partly: Image(systemName: "circle.lefthalf.filled")
            case .kept: Image(systemName: "checkmark.circle.fill")
            case .progress(let fraction): DownloadRing(fraction: fraction)
            }
        }
    }

    private func run(_ item: OfflineControlFace.Item) {
        switch item {
        case .finish: ask.keep(slug, fromMenu: false)
        case .stop: Task { await library.stop(slug) }
        case .remove: Task { await library.remove(slug) }
        }
    }

    private static func symbol(of item: OfflineControlFace.Item) -> String {
        switch item {
        case .finish: return "arrow.down.circle"
        case .stop: return "stop.circle"
        case .remove: return "trash"
        }
    }

    private static func identifier(of state: OfflineState) -> String {
        switch state {
        case .notKept: return "comic.offline.keep"
        case .downloading: return "comic.offline.downloading"
        case .unfinished: return "comic.offline.partly"
        case .kept: return "comic.offline.kept"
        }
    }
}

/// How far a download is: a ring that fills, around the sign for Stop where a tap stops it. It grows with the words
/// beside it.
struct DownloadRing: View {
    let fraction: Double
    var showsStop = true
    @ScaledMetric(relativeTo: .subheadline) private var side: CGFloat = 16
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Circle().stroke(DSColor.controlEdge.opacity(0.5), lineWidth: 2)
            Circle()
                .trim(from: 0, to: min(1, max(0.02, fraction)))
                .stroke(DSColor.ink, lineWidth: 2)
                .rotationEffect(.degrees(-90))
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: fraction)
            if showsStop {
                RoundedRectangle(cornerRadius: 1, style: .continuous)
                    .fill(DSColor.ink)
                    .frame(width: side * 0.34, height: side * 0.34)
            }
        }
        .frame(width: side, height: side)
    }
}
