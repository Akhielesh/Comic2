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

/// Keep offline on the comic's page: the button, then the download's progress with Stop, then the size it takes and
/// Remove download. Without a connection it says whether the comic can be read.
struct KeepOfflineControl: View {
    let comic: LibraryComic

    var body: some View {
        KeepOfflineControls(slug: comic.id)
            .keepsOffline()
    }
}

private struct KeepOfflineControls: View {
    let slug: String
    @Environment(OfflineAsk.self) private var ask
    private var library: OfflineLibrary { .shared }

    var body: some View {
        let state = library.state(of: slug)
        VStack(alignment: .leading, spacing: 10) {
            if case .downloading(let done, let total, _) = state {
                ProgressView(value: Double(done), total: Double(max(1, total)))
                    .tint(DSColor.ink)
                    .frame(maxWidth: 320)
                    // The line under it says the same in words.
                    .accessibilityHidden(true)
            }
            if let line = line(for: state) {
                Text(line)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .monospacedDigit()
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("comic.offline.state")
            }
            controls(for: state)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func line(for state: OfflineState) -> String? {
        if state == .notKept, library.connection == .none {
            return OfflineWords.offlineLine(library.shelf[slug], device: OnDeviceWords.deviceName)
        }
        return library.line(of: slug)
    }

    @ViewBuilder
    private func controls(for state: OfflineState) -> some View {
        switch state {
        case .notKept:
            // Without a connection there is nothing it could do.
            if library.connection != .none { keepButton("Keep offline") }
        case .downloading:
            button("Stop", systemImage: "stop.circle", id: "comic.offline.stop") { await library.stop(slug) }
                .accessibilityHint("Stops the download.")
        case .unfinished:
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) { unfinishedButtons }
                VStack(alignment: .leading, spacing: 10) { unfinishedButtons }
            }
        case .kept:
            removeButton
        }
    }

    @ViewBuilder
    private var unfinishedButtons: some View {
        keepButton("Finish downloading")
        removeButton
    }

    private func keepButton(_ title: String) -> some View {
        let isChecking = ask.checking == slug
        return Button { ask.keep(slug, fromMenu: false) } label: {
            LibrarySecondaryLabel(title: isChecking ? "Checking the size…" : title, systemImage: "arrow.down.circle")
        }
        .buttonStyle(.plain)
        .disabled(ask.checking != nil)
        .accessibilityHint(isChecking ? "" : "Shows the size before anything downloads.")
        .accessibilityIdentifier("comic.offline.keep")
    }

    private var removeButton: some View {
        button("Remove download", systemImage: "trash", id: "comic.offline.remove") { await library.remove(slug) }
    }

    private func button(_ title: String, systemImage: String, id: String,
                        action: @escaping @MainActor () async -> Void) -> some View {
        Button { Task { await action() } } label: { LibrarySecondaryLabel(title: title, systemImage: systemImage) }
            .buttonStyle(.plain)
            .accessibilityIdentifier(id)
    }
}
