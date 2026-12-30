import Accessibility
import SwiftUI

/// Blocking a comic's creator, wherever a comic offers it: the question first, then the account, then what came of it.
/// Each screen has its own (`.blocksCreators()`), because the menu that asked is gone by the time there is an answer.
@MainActor
@Observable
final class BlockAsk {
    enum Prompt {
        case question(slug: String, title: String)
        case problem(String)

        var title: String {
            switch self {
            case .question: return BlockWords.question
            case .problem(let words): return words
            }
        }
    }

    /// It stays while the alert closes, so its words do not change under it.
    private(set) var prompt: Prompt?
    var isAsking = false
    /// The account is being told.
    private(set) var isWorking = false
    /// A short word at the bottom of the screen.
    private(set) var note: String?
    @ObservationIgnored private var noteEnd: Task<Void, Never>?
    @ObservationIgnored private var blocked: (() -> Void)?
    /// The name under which links wait for the alert.
    let key = "block." + UUID().uuidString
    /// The window's layers, any of which can come over this screen before the answer does.
    @ObservationIgnored weak var presentations: PresentationStack?
    @ObservationIgnored private var room = QuestionRoom()

    /// Asks first. `blocked` runs once the account has said yes.
    func block(_ slug: String, title: String, blocked: @escaping () -> Void) {
        guard !isWorking else { return }
        // Whoever asks sees this screen, and no question is up: it could not be tapped then.
        room.asked(under: topLayer)
        isAsking = false
        UntoldProblem.shared.drop(in: presentations)
        Task {
            // A question that nobody can see is not asked.
            guard await hasRoom(), !isWorking else { return }
            self.blocked = blocked
            ask(.question(slug: slug, title: title))
        }
    }

    func confirm(_ slug: String, title: String) {
        // The question is closing now, and an answer without a connection comes before it has gone.
        room.moved(now: Date())
        send(.block(slug: slug, title: title), saying: "Blocking…")
    }

    func unblock(_ entry: BlockedCreators.Entry) {
        room.asked(under: topLayer)
        send(.unblock(entry), saying: "Unblocking…")
    }

    private func send(_ wish: BlockWish, saying words: String) {
        guard !isWorking else { return }
        isWorking = true
        UntoldProblem.shared.drop(in: presentations)
        show(words)
        let blocked = blocked
        self.blocked = nil
        Task {
            let outcome = await BlockedCreatorsStore.shared.change(wish)
            isWorking = false
            note = nil
            // Nobody waits for it any more.
            guard let outcome else { return }
            if let problem = BlockWords.problem(outcome, with: wish) {
                await tell(problem)
            } else if case .unblock = wish {
                show(BlockWords.unblocked, for: 3)
            } else {
                blocked?()
            }
        }
    }

    private func tell(_ problem: String) async {
        if await hasRoom() {
            ask(.problem(problem))
        } else {
            UntoldProblem.shared.keep(problem, in: presentations)
        }
    }

    /// Says what no screen could say when it happened, once this one can.
    func tellUntold() {
        guard !isAsking, !isCovered, UntoldProblem.shared.isWaiting(in: presentations) else { return }
        Task {
            guard await hasRoom(), !isAsking, let problem = UntoldProblem.shared.take(in: presentations) else { return }
            ask(.problem(problem))
        }
    }

    private func ask(_ next: Prompt) {
        prompt = next
        isAsking = true
    }

    // MARK: Room for the alert

    func screenCame(in layer: UUID?) {
        room.stands(in: layer)
        screen(isShown: true)
    }

    func screen(isShown: Bool) {
        if !isShown && isAsking {
            // A question that went with its screen does not come back with the next one, which may show another comic.
            isAsking = false
            if case .problem(let words) = prompt { UntoldProblem.shared.keep(words, in: presentations) }
        }
        room.isOnScreen = isShown
        screenMoved()
    }

    func screen(showsModal: Bool) {
        room.showsModal = showsModal
        screenMoved()
    }

    /// Something came over this screen or left it.
    func screenMoved() {
        room.moved(now: Date())
        tellUntold()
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
        let others = presentations?.layers.outsideModals.subtracting([key]) ?? []
        return room.isCovered(under: topLayer) || !others.isEmpty
    }

    private var topLayer: UUID? {
        guard let layers = presentations?.layers else { return nil }
        return layers.waiting?.entry.id ?? layers.entries.last?.id
    }

    /// Without a time the note stays until there is an answer.
    private func show(_ text: String, for seconds: Double? = nil) {
        note = text
        AccessibilityNotification.Announcement(text).post()
        noteEnd?.cancel()
        noteEnd = seconds.map { seconds in
            Task {
                try? await Task.sleep(for: .seconds(seconds))
                if !Task.isCancelled { note = nil }
            }
        }
    }
}

/// What went wrong while the screen that asked was covered or had gone: a person can leave a comic's page before the
/// account answers, and still has to hear that nothing was blocked. The first screen of that window with room for it
/// says it, and only to the person who asked.
@MainActor
@Observable
private final class UntoldProblem {
    static let shared = UntoldProblem()

    /// Another one each time something is kept.
    private(set) var mark: UUID?
    @ObservationIgnored private var words = ""
    @ObservationIgnored private var person: String?
    @ObservationIgnored private weak var window: PresentationStack?

    func keep(_ words: String, in window: PresentationStack?) {
        self.words = words
        self.window = window
        person = AccountSession.shared.user?.id
        mark = UUID()
    }

    func isWaiting(in window: PresentationStack?) -> Bool {
        mark != nil && window != nil && self.window === window && person == AccountSession.shared.user?.id
    }

    func take(in window: PresentationStack?) -> String? {
        guard isWaiting(in: window) else { return nil }
        mark = nil
        return words
    }

    func drop(in window: PresentationStack?) {
        if mark != nil, self.window === window { mark = nil }
    }
}

extension View {
    /// Lets this screen block a comic's creator, and undo it. `showsModal` is true while the screen has a sheet or a
    /// question of its own up, which this one has to wait for.
    func blocksCreators() -> some View { modifier(OwnBlockAsking()) }

    /// The same for a screen that also needs the question outside its content, such as in its toolbar.
    func blocksCreators(_ ask: BlockAsk, showsModal: Bool) -> some View {
        modifier(BlockAsking(ask: ask, showsModal: showsModal))
    }
}

private struct OwnBlockAsking: ViewModifier {
    @State private var ask = BlockAsk()

    func body(content: Content) -> some View {
        content.blocksCreators(ask, showsModal: false)
    }
}

private struct BlockAsking: ViewModifier {
    @Bindable var ask: BlockAsk
    let showsModal: Bool
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.presentedLayer) private var layer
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
                case .question(let slug, let title):
                    Button("Block", role: .destructive) { ask.confirm(slug, title: title) }
                    Button("Cancel", role: .cancel) {}
                case .problem:
                    Button("OK", role: .cancel) {}
                }
            } message: { prompt in
                if case .question(_, let title) = prompt { Text(verbatim: BlockWords.detail(title)) }
            }
            .onAppear {
                ask.presentations = presentations
                ask.screenCame(in: layer)
            }
            .onDisappear { ask.screen(isShown: false) }
            .onChange(of: showsModal, initial: true) { _, shows in ask.screen(showsModal: shows) }
            .onChange(of: presentations.layers) { ask.screenMoved() }
            .onChange(of: UntoldProblem.shared.mark) { ask.tellUntold() }
            .holdsLinks(while: ask.isAsking, key: ask.key)
    }
}

/// What a comic's menu offers about its creator, as a menu's button and among VoiceOver's actions.
@MainActor
struct BlockAction {
    let offer: BlockOffer
    let run: () -> Void

    /// Nil where nothing can be done: the server cannot block, or there is nobody to block. `clearing` runs what it is
    /// given once nothing of the screen's own lies over it.
    init?(slug: String, title: String, ask: BlockAsk?, presentations: PresentationStack,
          clearing: @escaping (@escaping () -> Void) -> Void = { $0() }, blocked: @escaping () -> Void) {
        guard let ask, let offer = BlockedCreatorsStore.shared.offer(for: slug) else { return nil }
        self.offer = offer
        switch offer {
        case .signIn:
            run = { clearing { _ = presentations.present(SignInLayer(reason: .block)) } }
        case .block:
            run = { clearing { ask.block(slug, title: title, blocked: blocked) } }
        case .unblock(let entry):
            run = { clearing { ask.unblock(entry) } }
        }
    }

    var title: String {
        switch offer {
        case .signIn: return BlockWords.signIn
        case .block: return BlockWords.block
        case .unblock: return BlockWords.unblock
        }
    }

    var isUnblock: Bool {
        if case .unblock = offer { return true }
        return false
    }
}

/// `BlockAction` as a menu's button.
struct BlockMenuItem: View {
    let action: BlockAction

    var body: some View {
        Button(role: action.offer == .block ? .destructive : nil, action: action.run) {
            Label(action.title, systemImage: action.isUnblock ? "hand.raised.slash" : "hand.raised")
        }
        .accessibilityHint(hint)
        .accessibilityIdentifier(action.isUnblock ? "comic.unblock" : "comic.block")
    }

    private var hint: String {
        switch action.offer {
        case .signIn: return "Opens the sign-in sheet."
        case .block: return "Asks first."
        case .unblock: return "Shows their comics in the Library again."
        }
    }
}
