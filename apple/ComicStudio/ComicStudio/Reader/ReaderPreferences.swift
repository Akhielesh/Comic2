import Combine
import SwiftUI
import UIKit

/// The reader's own choices on this device (§ 4.6.7), kept in the app's defaults.
enum ReaderPreferenceKey {
    /// A `PageTurnStyle`; empty until the reader picks one, so the creator's style shows until then.
    static let pageTurn = "ComicStudio.reader.pageTurn"
    static let room = "ComicStudio.reader.room"
    static let keepsScreenOn = "ComicStudio.reader.keepsScreenOn"
    /// The bars stay over a comic that is read by hand.
    static let keepsButtons: String = {
        let key = "ComicStudio.reader.keepsButtons"
        #if DEBUG && targetEnvironment(simulator)
        // Most UI tests wait for the bars to go, so none begins with what an earlier one chose.
        if DebugLaunchRoute.isUITestLaunch { UserDefaults.standard.removeObject(forKey: key) }
        #endif
        return key
    }()
    /// The tips that need no more showing (`ReaderHints`).
    static let knownHints = "ComicStudio.reader.knownHints"
}

/// The light around the page: Background in Reader settings.
enum ReaderRoom: String, CaseIterable, Identifiable {
    case system, night, day

    var id: Self { self }

    @MainActor var title: String {
        switch self {
        case .system: return "Same as \(OnDeviceWords.deviceName)"
        case .night: return "Night"
        case .day: return "Day"
        }
    }

    func colorScheme(following system: ColorScheme) -> ColorScheme {
        switch self {
        case .system: return system
        case .night: return .dark
        case .day: return .light
        }
    }
}

/// The reader's paper and ink in its room (K8). `DSColor.ink` resolves for the room because the reader sets the colour
/// scheme with it.
struct ReaderPalette {
    let paper: Color
    let ink: Color
    let surround: UIColor

    /// The reader's controls are ink, like the rest of the app.
    var accent: Color { ink }

    /// The edge of an outlined button. The app's own is too faint on the reader's paper.
    var controlEdge: Color { ink.opacity(0.6) }

    @MainActor
    init(colorScheme: ColorScheme) {
        let isNight = colorScheme == .dark
        paper = isNight ? DSColor.readerNight : DSColor.readerPaper
        ink = isNight ? DSColor.ink : DSColor.readerInk
        surround = isNight ? .dsReaderNight : .dsReaderPaper
    }
}

/// What the reader shows of a publication beyond its pages: the name of whoever made it, when it is shown publicly,
/// the page turn they chose, and what the End card says of the comic.
struct ReaderBookFacts {
    let creator: String?
    let creatorTurn: PageTurnStyle?
    /// The author's own line for the end of the comic.
    let credits: String?
    let starring: StarringLine?
    /// The comic's own language, which the credits and the names of the cast are in.
    let language: String

    init(_ book: PublishedBook, slug: String?) {
        creator = book.creator ?? (slug?.hasPrefix("DSOriginal") == true ? "DreamStream Studio Originals" : nil)
        creatorTurn = PageTurnStyle.creatorChoice(turn: book.storedTurn, chosen: book.isTurnChosen)
        credits = book.credits
        starring = StarringLine(book.leads)
        language = book.languages.first ?? book.defaultLanguage
    }
}

extension AttributedString {
    /// Words in a language of their own, which VoiceOver says them in.
    init(_ words: String, in language: String) {
        self.init(words)
        self.languageIdentifier = language
    }
}

extension LayoutDirection {
    /// The way a language is written.
    init(language: String) {
        self = Locale.Language(identifier: language).characterDirection == .rightToLeft ? .rightToLeft : .leftToRight
    }
}

extension PublishedBookPage {
    var isCover: Bool { number == 0 && !isRecap && !isCast }

    /// The page's name in the reader's English chrome: "Page n", and its own for a page without a number.
    var readerLabel: String {
        if isRecap { return RecapPage.title }
        if isCast { return CastPage.title }
        return number == 0 ? "Cover" : "Page \(number)"
    }
}

/// `ScreenRest` over one open reader: it hears of the person and of the voice, and keeps the screen on through a claim of
/// its own. One local wait at most, which looks again when it ends and goes with the reader. Not observed: nothing that is
/// drawn depends on it.
@MainActor
final class ReaderScreenLight {
    private var rest = ScreenRest(now: 0)
    private var wait: Task<Void, Never>?
    private var isHeld = false
    private let claim = UUID()
    private let start = ContinuousClock.now

    private var now: Double { start.duration(to: .now) / .seconds(1) }

    /// A touch or a key.
    func sign() {
        let now = now
        rest.sign(at: now)
        settle(at: now)
    }

    func turned(by source: ReaderTurnSource) {
        let now = now
        rest.turned(by: source, at: now)
        settle(at: now)
    }

    func focusMoved() {
        let now = now
        rest.focusMoved(at: now)
        settle(at: now)
    }

    /// `isStoppedByHand`: with a key or a headset nothing on the screen was touched.
    func reads(_ isPlaying: Bool, isStoppedByHand: Bool = false) {
        let now = now
        if isStoppedByHand { rest.sign(at: now) }
        rest.reads(isPlaying)
        settle(at: now)
    }

    func isWanted(_ isOn: Bool) {
        let now = now
        rest.isWanted(isOn, at: now)
        settle(at: now)
    }

    private func settle(at now: Double) {
        let holds = rest.holds(at: now)
        if holds != isHeld {
            isHeld = holds
            ScreenAwake.keep(holds, for: claim)
        }
        guard let seconds = rest.wait(from: now) else {
            wait?.cancel()
            wait = nil
            return
        }
        // A sign only moves the end, which the wait under way finds out by itself.
        guard wait == nil else { return }
        wait = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self else { return }
            self.wait = nil
            self.settle(at: self.now)
        }
    }
}

private struct ReaderScreenLightKey: EnvironmentKey {
    static let defaultValue: ReaderScreenLight? = nil
}

extension EnvironmentValues {
    /// Hears of keys and of the voice; nil outside a reader.
    var readerScreenLight: ReaderScreenLight? {
        get { self[ReaderScreenLightKey.self] }
        set { self[ReaderScreenLightKey.self] = newValue }
    }
}

extension View {
    /// Keeps the screen on while `isWanted`, for as long as `light` finds somebody reading or listening, and hands it back
    /// to the system when the view goes.
    func readerKeepsScreenOn(_ isWanted: Bool, light: ReaderScreenLight) -> some View {
        modifier(ReaderScreenOn(isWanted: isWanted, light: light))
    }
}

private struct ReaderScreenOn: ViewModifier {
    let isWanted: Bool
    let light: ReaderScreenLight

    func body(content: Content) -> some View {
        content
            .environment(\.readerScreenLight, light)
            .background { ReaderTouches { light.sign() }.allowsHitTesting(false).accessibilityHidden(true) }
            .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.elementFocusedNotification)
                .receive(on: DispatchQueue.main)) { _ in light.focusMoved() }
            .onChange(of: isWanted, initial: true) { _, isWanted in light.isWanted(isWanted) }
            .onDisappear { light.isWanted(false) }
    }
}

/// Hears of every touch in the reader's window, also of one on a sheet over it, and takes none.
private struct ReaderTouches: UIViewRepresentable {
    let heard: () -> Void

    func makeUIView(context: Context) -> ReaderTouchesView {
        let view = ReaderTouchesView()
        view.heard = heard
        return view
    }

    func updateUIView(_ view: ReaderTouchesView, context: Context) {
        view.heard = heard
    }
}

private final class ReaderTouchesView: UIView, UIGestureRecognizerDelegate {
    var heard: (() -> Void)?
    private let listener = UITapGestureRecognizer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        listener.cancelsTouchesInView = false
        listener.delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    /// The listener belongs to the window for as long as the reader is in it.
    override func didMoveToWindow() {
        super.didMoveToWindow()
        listener.view?.removeGestureRecognizer(listener)
        window?.addGestureRecognizer(listener)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        heard?()
        return false
    }
}

/// Who wants the screen to stay on: a reader in each window, and a take of dictation. One that ends leaves it on for the
/// others.
@MainActor
enum ScreenAwake {
    private static var wanting: Set<UUID> = []

    static func keep(_ isOn: Bool, for id: UUID) {
        if isOn { wanting.insert(id) } else { wanting.remove(id) }
        UIApplication.shared.isIdleTimerDisabled = !wanting.isEmpty
    }
}

/// The window's own safe area (the camera housing and the home indicator), without the bars the reader puts over the
/// page. The page is laid out inside it, so it stays still when the bars come and go.
struct WindowInsetsReader: UIViewRepresentable {
    @Binding var insets: EdgeInsets

    func makeUIView(context: Context) -> WindowInsetsView {
        WindowInsetsView()
    }

    func updateUIView(_ view: WindowInsetsView, context: Context) {
        let insets = $insets
        view.onChange = { new in
            if insets.wrappedValue != new { insets.wrappedValue = new }
        }
    }
}

final class WindowInsetsView: UIView {
    var onChange: ((EdgeInsets) -> Void)?
    private var measuredSize = CGSize.zero
    private var measured = UIEdgeInsets.zero

    override func didMoveToWindow() {
        super.didMoveToWindow()
        measure()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        measure()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        measure()
    }

    private func measure() {
        guard let window else { return }
        var insets = window.safeAreaInsets
        if window.bounds.size == measuredSize, insets.left == measured.left, insets.right == measured.right {
            // Hiding the status bar shrinks the top inset on an iPhone with a Home button; the page stays put.
            insets.top = max(insets.top, measured.top)
            insets.bottom = max(insets.bottom, measured.bottom)
        }
        guard insets != measured || window.bounds.size != measuredSize else { return }
        measuredSize = window.bounds.size
        measured = insets
        let edges = EdgeInsets(top: insets.top, leading: insets.left, bottom: insets.bottom, trailing: insets.right)
        // Measured during layout, when SwiftUI's state may not change.
        DispatchQueue.main.async { [weak self] in self?.onChange?(edges) }
    }
}
