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
        case notice(OfflineWords.Notice)

        var title: String {
            switch self {
            case .question(let snapshot, _): return OfflineWords.question(snapshot.title)
            case .notice(let notice): return notice.title
            }
        }

        @MainActor var message: String {
            switch self {
            case .question(let snapshot, let bytes):
                return OfflineWords.questionDetail(bytes: bytes, isAccount: OfflineLibrary.shared.isAccount,
                                                   lettersOnline: snapshot.lettersOnline,
                                                   device: OnDeviceWords.deviceName)
            case .notice(let notice): return notice.message(device: OnDeviceWords.deviceName)
            }
        }
    }

    /// The comic whose size is being asked for.
    private(set) var checking: String?
    /// It stays while the question closes, so its words do not change under it.
    private(set) var prompt: Prompt?
    var isAsking = false
    /// A short word at the bottom of the screen, for a menu that is gone by the time something happens.
    private(set) var note: String?
    @ObservationIgnored private var noteEnd: Task<Void, Never>?
    @ObservationIgnored private var asksFromMenu = false
    /// The name under which links wait for the question.
    let key = "offline." + UUID().uuidString
    /// The window's layers, any of which can come over this screen before the question does.
    @ObservationIgnored weak var presentations: PresentationStack?
    @ObservationIgnored private var room = QuestionRoom()
    @ObservationIgnored private var waiting: Waiting?

    /// What found no room, for when the screen can be seen again.
    private enum Waiting {
        case keep(slug: String, fromMenu: Bool)
        case notice(OfflineWords.Notice)
    }

    func keep(_ slug: String, fromMenu: Bool) {
        guard checking == nil else { return }
        // Whoever asks sees this screen, and no question is up: it could not be tapped then.
        room.asked(under: topLayer)
        isAsking = false
        waiting = nil
        checking = slug
        if fromMenu { show("Checking the size…", for: 12) }
        Task {
            let offer = await OfflineLibrary.shared.offer(slug)
            let hasRoom = await hasRoom()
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
        guard waiting != nil, !isCovered else { return }
        Task {
            guard await hasRoom(), let next = waiting else { return }
            waiting = nil
            switch next {
            case .keep(let slug, let fromMenu): keep(slug, fromMenu: fromMenu)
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
            let hasRoom = await hasRoom()
            // Asked for again meanwhile: that answer says it.
            guard checking == nil, !isAsking else { return }
            if hasRoom { ask(.notice(notice)) } else { waiting = .notice(notice) }
        } else if fromMenu {
            show("Keeping “\(snapshot.title)” offline", for: 3)
        }
    }

    private func ask(_ next: Prompt) {
        prompt = next
        isAsking = true
    }

    /// Whether an alert can show now. What is still leaving the screen gets the time to go first.
    private func hasRoom() async -> Bool {
        while !isCovered {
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
        noteEnd = Task {
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { note = nil }
        }
    }
}

extension View {
    /// Lets this screen's menus offer Keep offline (`KeepOfflineAction`). `showsModal` is true while the screen has a
    /// sheet or a question of its own up, which this one has to wait for.
    func keepsOffline(showsModal: Bool = false) -> some View { modifier(OfflineAsking(showsModal: showsModal)) }
}

private struct OfflineAsking: ViewModifier {
    let showsModal: Bool
    @State private var ask = OfflineAsk()
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .environment(ask)
            .overlay(alignment: .bottom) {
                if let note = ask.note {
                    Text(note)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(DSColor.onInk)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(DSColor.ink, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .padding(16)
                        .allowsHitTesting(false)
                        // It has been announced.
                        .accessibilityHidden(true)
                        .transition(.opacity)
                }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: ask.note)
            .alert(ask.prompt?.title ?? "", isPresented: $ask.isAsking, presenting: ask.prompt) { prompt in
                switch prompt {
                case .question(let snapshot, _):
                    Button("Keep offline") { ask.confirm(snapshot) }
                    Button("Cancel", role: .cancel) {}
                case .notice:
                    Button("OK", role: .cancel) {}
                }
            } message: { prompt in
                if !prompt.message.isEmpty { Text(prompt.message) }
            }
            .onAppear {
                ask.presentations = presentations
                ask.screen(isShown: true)
            }
            .onDisappear { ask.screen(isShown: false) }
            .onChange(of: showsModal, initial: true) { _, shows in ask.screen(showsModal: shows) }
            .onChange(of: presentations.layers) { ask.screenMoved() }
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
            .keepsOffline()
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

/// How far a download is: a ring that fills around the sign for Stop. It grows with the words beside it.
private struct DownloadRing: View {
    let fraction: Double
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
            RoundedRectangle(cornerRadius: 1, style: .continuous)
                .fill(DSColor.ink)
                .frame(width: side * 0.34, height: side * 0.34)
        }
        .frame(width: side, height: side)
    }
}
