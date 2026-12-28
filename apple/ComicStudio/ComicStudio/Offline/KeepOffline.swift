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
    /// Another screen covers this one, such as the reader over the comic's page.
    @ObservationIgnored private var isCovered = false
    @ObservationIgnored private var waiting: (slug: String, fromMenu: Bool)?

    func keep(_ slug: String, fromMenu: Bool) {
        guard checking == nil else { return }
        // Whoever asks sees this screen, and no question is up: it could not be tapped then.
        isCovered = false
        isAsking = false
        waiting = nil
        checking = slug
        if fromMenu { show("Checking the size…", for: 12) }
        Task {
            let offer = await OfflineLibrary.shared.offer(slug)
            checking = nil
            if fromMenu { note = nil }
            switch offer {
            case .ready(let snapshot, bytes: 0):
                // Everything has been read already: there is nothing to download and so nothing to ask.
                await start(snapshot, fromMenu: fromMenu)
            case _ where isCovered:
                waiting = (slug, fromMenu)
            case .refused(let notice):
                ask(.notice(notice))
            case .ready(let snapshot, let bytes):
                asksFromMenu = fromMenu
                ask(.question(snapshot, bytes: bytes))
            }
        }
    }

    /// A covered screen cannot show its question. It asks again when it is back, by then perhaps with less to download.
    func screen(isShown: Bool) {
        isCovered = !isShown
        guard isShown, let waiting else { return }
        keep(waiting.slug, fromMenu: waiting.fromMenu)
    }

    func confirm(_ snapshot: OfflineSnapshot) {
        let fromMenu = asksFromMenu
        Task { await start(snapshot, fromMenu: fromMenu) }
    }

    private func start(_ snapshot: OfflineSnapshot, fromMenu: Bool) async {
        if let notice = await OfflineLibrary.shared.keep(snapshot) {
            ask(.notice(notice))
        } else if fromMenu {
            show("Keeping “\(snapshot.title)” offline", for: 3)
        }
    }

    private func ask(_ next: Prompt) {
        guard !isCovered else { return }
        prompt = next
        isAsking = true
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
    /// Lets this screen's menus offer Keep offline (`KeepOfflineAction`).
    func keepsOffline() -> some View { modifier(OfflineAsking()) }
}

private struct OfflineAsking: ViewModifier {
    @State private var ask = OfflineAsk()
    @State private var key = "offline." + UUID().uuidString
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
            .onAppear { ask.screen(isShown: true) }
            .onDisappear { ask.screen(isShown: false) }
            .holdsLinks(while: ask.isAsking, key: key)
    }
}

/// What a menu offers for a comic: to keep it, to stop, to finish or to remove the copy.
@MainActor
struct KeepOfflineAction {
    let title: String
    let systemImage: String
    let run: () -> Void

    init(slug: String, ask: OfflineAsk?) {
        let library = OfflineLibrary.shared
        let keep = { () -> Void in ask?.keep(slug, fromMenu: true) }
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

    var body: some View {
        let action = KeepOfflineAction(slug: slug, ask: ask)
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
