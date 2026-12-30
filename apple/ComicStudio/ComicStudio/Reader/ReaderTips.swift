import SwiftUI
import TipKit
import UIKit

/// The reader's tips (`ReaderHints`): one in a visit, once the page has been still for a moment, on top of the bottom
/// bar. A popover would lie over the page like a sheet and take the next tap for itself, so the tip is part of the
/// controls instead and goes with them.
@MainActor
@Observable
final class ReaderTips {
    private(set) var shown: ReaderHint?

    @ObservationIgnored private var hadOne = false
    /// One memory for every window's reader, so a tip shown in one never comes again in another.
    private static var hints = ReaderHints(
        stored: UserDefaults.standard.string(forKey: ReaderPreferenceKey.knownHints) ?? "")

    private static var isAllowed: Bool {
        #if DEBUG && targetEnvironment(simulator)
        return !DebugLaunchRoute.isUITestLaunch
        #else
        return true
        #endif
    }

    /// Whether there is anything left to point out in this visit.
    var isDue: Bool { !hadOne && Self.hints.next != nil && Self.isAllowed }
    /// The one that shows, or would be next.
    var current: ReaderHint? { shown ?? Self.hints.next }

    func offer() {
        guard isDue, let next = Self.hints.next else { return }
        hadOne = true
        know(next)
        // Not at launch: most launches have no tip to show.
        try? Tips.configure()
        show(next)
    }

    /// The person made the gesture, so there is nothing to tell about it.
    func learned(_ hint: ReaderHint) {
        know(hint)
        if shown == hint { show(nil) }
    }

    func putAway() {
        if shown != nil { show(nil) }
    }

    private func show(_ hint: ReaderHint?) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .easeInOut(duration: 0.25)) { shown = hint }
    }

    private func know(_ hint: ReaderHint) {
        guard Self.hints.know(hint) else { return }
        UserDefaults.standard.set(Self.hints.stored, forKey: ReaderPreferenceKey.knownHints)
    }
}

/// The tip's place above the bottom bar; nothing while there is none.
struct ReaderTipPlace: View {
    let tips: ReaderTips
    /// The pages are one column, where a double tap comes closer to the place under the finger.
    var isColumn = false
    let palette: ReaderPalette

    var body: some View {
        if let hint = tips.shown {
            TipView(ReaderGestureTip(hint: hint, isColumn: isColumn))
                .tipViewStyle(ReaderTipStyle(palette: palette) { tips.putAway() })
                .padding(12)
                .frame(maxWidth: 444)
                .transition(.opacity)
        }
    }
}

private struct ReaderGestureTip: Tip {
    let hint: ReaderHint
    let isColumn: Bool

    var id: String { "reader." + hint.rawValue }

    var title: Text {
        switch hint {
        case .middleTap: return Text("Tap the middle to hide the controls")
        case .doubleTap: return Text(isColumn ? "Double-tap to see it closer" : "Double-tap a panel to see it closer")
        }
    }

    var message: Text? {
        switch hint {
        case .middleTap: return Text("Tap again to bring them back.")
        case .doubleTap:
            return Text(isColumn ? "Double-tap again for the whole width."
                        : "Tap the side for the next panel. Double-tap again for the whole page.")
        }
    }

    var image: Image? {
        switch hint {
        case .middleTap: return Image(systemName: "hand.tap")
        case .doubleTap: return Image(systemName: "plus.magnifyingglass")
        }
    }
}

/// The tip on the reader's own paper, in the light of its room.
private struct ReaderTipStyle: TipViewStyle {
    let palette: ReaderPalette
    let close: () -> Void

    func makeBody(configuration: Configuration) -> some View {
        ReaderTipCard(title: configuration.title, message: configuration.message, image: configuration.image,
                      palette: palette) {
            configuration.tip.invalidate(reason: .tipClosed)
            close()
        }
    }
}

private struct ReaderTipCard: View {
    let title: Text?
    let message: Text?
    let image: Image?
    let palette: ReaderPalette
    let close: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At the accessibility sizes the page keeps its room: the title says what the gesture does.
        let isLarge = typeSize.isAccessibilitySize
        HStack(alignment: .top, spacing: 12) {
            if let image, !isLarge {
                image
                    .font(.title3)
                    .padding(.top, 12)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                if let title { title.font(.subheadline.weight(.semibold)) }
                if let message, !isLarge { message.font(.subheadline) }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 12)
            .accessibilityElement(children: .combine)
            Button(action: close) {
                Image(systemName: "xmark")
                    .font(.subheadline.weight(.semibold))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close tip")
            .accessibilityIdentifier("reader.tip.close")
        }
        .padding(.leading, 14)
        .foregroundStyle(palette.ink)
        .background(palette.paper, in: RoundedRectangle(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(palette.ink.opacity(0.25), lineWidth: 1) }
    }
}
