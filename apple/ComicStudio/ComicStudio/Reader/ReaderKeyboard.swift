import SwiftUI

/// The reader's keys on iPad and Mac (§ 5.2): arrows, Space and Shift-Space, Page Up and Page Down, Home and End. They
/// are buttons nobody sees, so they work while the bars are hidden. While Read to me is on, playing or paused, the arrows
/// and Space belong to its bar.
@MainActor
struct ReaderKeyboard: View {
    let rightToLeft: Bool
    let perform: (ReaderMove) -> Void

    @Environment(\.readToMeNarrator) private var narrator
    @Environment(\.isReadingAloud) private var isReadingAloud

    var body: some View {
        ZStack {
            if !isReadingAloud {
                key("Previous page", .leftArrow, .leftArrow)
                key("Next page", .rightArrow, .rightArrow)
            }
            key("Next page", .pageDown, .pageDown)
            key("Previous page", .pageUp, .pageUp)
            key("First page", .home, .home)
            key("Last page", .end, .end)
            if let narrator {
                ReaderSpaceKeys(narrator: narrator) { move($0) }
            } else {
                key("Next page", .space, .space)
                key("Previous page", .shiftSpace, .space, modifiers: .shift)
            }
        }
        .frame(width: 0, height: 0)
        .opacity(0)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func key(_ title: String, _ key: ReaderKey, _ equivalent: KeyEquivalent,
                     modifiers: EventModifiers = []) -> some View {
        Button(title) { move(key) }
            .keyboardShortcut(equivalent, modifiers: modifiers)
    }

    private func move(_ key: ReaderKey) {
        perform(ReaderMove(key: key, rightToLeft: rightToLeft))
    }
}

@MainActor
private struct ReaderSpaceKeys: View {
    @ObservedObject var narrator: PublishedNarrator
    let move: (ReaderKey) -> Void

    var body: some View {
        if !narrator.queue.isActive {
            Button("Next page") { move(.space) }
                .keyboardShortcut(.space, modifiers: [])
            Button("Previous page") { move(.shiftSpace) }
                .keyboardShortcut(.space, modifiers: .shift)
        }
    }
}
