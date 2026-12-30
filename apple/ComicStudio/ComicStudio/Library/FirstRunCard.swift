import Observation
import SwiftUI

/// Whether the first-run card still has something to say. Every window reads the same one, so it leaves them together.
@MainActor
@Observable
final class FirstRunCardStore {
    static let shared = FirstRunCardStore()

    private var invitation: FirstRunInvitation
    /// Nil in a UI test that did not ask for the card: it never shows, and nothing is left behind.
    @ObservationIgnored private let defaults: UserDefaults?
    @ObservationIgnored private let key: String

    private init() {
        var defaults: UserDefaults? = .standard
        var key = "ComicStudio.firstRunCard.isOver"
        #if DEBUG && targetEnvironment(simulator)
        // COMIC_UI_TEST_FIRST_RUN shows the card in a UI test: `fresh` as on a first launch, `keep` as the launch before
        // left it. The answer has a key of its own, apart from what the simulator's own person did.
        if DebugLaunchRoute.isUITestLaunch {
            key += ".uiTest"
            switch ProcessInfo.processInfo.environment["COMIC_UI_TEST_FIRST_RUN"] {
            case "fresh": UserDefaults.standard.removeObject(forKey: key)
            case "keep": break
            default: defaults = nil
            }
        }
        #endif
        self.defaults = defaults
        self.key = key
        invitation = FirstRunInvitation(isOver: defaults?.bool(forKey: key) ?? true)
    }

    /// The session is read from the Keychain before the first frame, so the card is there from the start or not at all.
    var isShown: Bool {
        let session = AccountSession.shared
        return invitation.shows(to: session.isRead ? Self.person(session.phase) : .unsettled)
    }

    func end() {
        invitation.end()
        keep()
    }

    func meet(_ phase: AccountSession.Phase) {
        guard !invitation.isOver else { return }
        invitation.meet(Self.person(phase))
        keep()
    }

    private func keep() {
        if invitation.isOver { defaults?.set(true, forKey: key) }
    }

    private static func person(_ phase: AccountSession.Phase) -> FirstRunInvitation.Person {
        switch phase {
        case .signedOut: return .signedOut
        case .owesCode: return .unsettled
        case .signedIn: return .signedIn
        }
    }
}

/// Make your own comic: one quiet card on the first runs, for a person who is not signed in (EXPERIENCE § 3.1 and
/// 4.6.34). It stands under the comic of the day (`FirstRunPlace`), whose Read is the one filled button on the screen.
struct FirstRunCard: View {
    let metrics: LibraryMetrics
    let onStart: () -> Void
    let onDismiss: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    private static let inset: CGFloat = 16

    private var isInOneLine: Bool { metrics.isWide && !typeSize.isAccessibilitySize }

    var body: some View {
        Group {
            if isInOneLine {
                HStack(spacing: 16) {
                    words
                    startButton.fixedSize()
                    dismissButton
                }
                .padding(.leading, 20)
                .padding(.trailing, 8)
                .padding(.vertical, 16)
            } else {
                ZStack(alignment: .topTrailing) {
                    VStack(alignment: .leading, spacing: 14) {
                        words
                        startButton
                    }
                    .padding(Self.inset)
                    // At the large sizes the cross is as large as the words, so it keeps the same room around it.
                    dismissButton.padding(typeSize.isAccessibilitySize ? Self.inset : 0)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        // Read in the order of the words, wherever the cross is drawn.
        .accessibilityElement(children: .contain)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Make your own comic")
                .font(.system(.title3, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                // Beside the cross, not under it.
                .padding(.trailing, isInOneLine ? 0 : typeSize.isAccessibilitySize ? 48 : 32)
                .accessibilityAddTraits(.isHeader)
                .accessibilityAction(named: "Dismiss", onDismiss)
                .accessibilitySortPriority(4)
                .accessibilityIdentifier("library.firstRun.title")
            Text("Turn an idea into a comic in a few minutes.")
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilitySortPriority(3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var startButton: some View {
        Button("Get started", action: onStart)
            .buttonStyle(OutlineButtonStyle(fillsWidth: typeSize.isAccessibilitySize))
            .accessibilityHint("Asks you to sign in.")
            .accessibilityAction(named: "Dismiss", onDismiss)
            .accessibilitySortPriority(2)
            .accessibilityIdentifier("library.firstRun.start")
    }

    private var dismissButton: some View {
        Button(action: onDismiss) {
            Image(systemName: "xmark")
                .font(.footnote.weight(.bold))
                .foregroundStyle(DSColor.muted)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Dismiss")
        .accessibilityHint("Hides this card.")
        .accessibilityInputLabels(["Dismiss", "Close"])
        .accessibilitySortPriority(1)
        .accessibilityIdentifier("library.firstRun.dismiss")
    }
}
