import SwiftUI
import UIKit

/// The reader's own choices on this device (§ 4.6.7), kept in the app's defaults.
enum ReaderPreferenceKey {
    /// A `PageTurnStyle`; empty until the reader picks one, so the creator's style shows until then.
    static let pageTurn = "ComicStudio.reader.pageTurn"
    static let room = "ComicStudio.reader.room"
    static let keepsScreenOn = "ComicStudio.reader.keepsScreenOn"
    /// The tips that need no more showing (`ReaderHints`).
    static let knownHints = "ComicStudio.reader.knownHints"
}

/// The light around the page.
enum ReaderRoom: String, CaseIterable, Identifiable {
    case system, night, day

    var id: Self { self }

    var title: String {
        switch self {
        case .system: return "Follow appearance"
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

extension View {
    /// Keeps the screen on while `isOn`, and hands it back to the system when the view goes.
    func readerKeepsScreenOn(_ isOn: Bool) -> some View {
        modifier(ReaderScreenOn(isOn: isOn))
    }
}

private struct ReaderScreenOn: ViewModifier {
    let isOn: Bool
    @State private var reader = UUID()

    func body(content: Content) -> some View {
        content
            .onChange(of: isOn, initial: true) { _, isOn in keep(isOn) }
            .onDisappear { keep(false) }
    }

    private func keep(_ isOn: Bool) {
        ScreenAwake.keep(isOn, for: reader)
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
