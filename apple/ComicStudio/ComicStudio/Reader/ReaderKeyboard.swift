import SwiftUI

/// The reader's keys on iPad and Mac (§ 5.2): arrows, Space and Shift-Space, Page Up and Page Down, Home and End. They
/// are buttons nobody sees, so they work while the bars are hidden. While Read to me is on, playing or paused, the arrows
/// and Space belong to its bar. Escape, which goes back from a panel to its page, is a command (`AppCommands`).
@MainActor
struct ReaderKeyboard: View {
    let rightToLeft: Bool
    /// The pages are one column: Space and the Page keys scroll it, and so do the arrows up and down.
    var scrolls = false
    /// `byPanel`: while a panel is close, the key goes to the next one and not to the next page.
    let perform: (_ move: ReaderMove, _ byPanel: Bool) -> Void

    @Environment(\.readToMeNarrator) private var narrator
    @Environment(\.isReadingAloud) private var isReadingAloud

    var body: some View {
        ZStack {
            if !isReadingAloud {
                key("Previous page", .leftArrow, .leftArrow)
                key("Next page", .rightArrow, .rightArrow)
            }
            if scrolls {
                Button("Scroll up") { perform(.scroll(.lineBack), false) }
                    .keyboardShortcut(.upArrow, modifiers: [])
                Button("Scroll down") { perform(.scroll(.line), false) }
                    .keyboardShortcut(.downArrow, modifiers: [])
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
        perform(ReaderMove(key: key, rightToLeft: rightToLeft, scrolls: scrolls), key.stepsPanels)
    }
}

@MainActor
private struct ReaderSpaceKeys: View {
    @ObservedObject var narrator: PublishedNarrator
    let move: (ReaderKey) -> Void

    var body: some View {
        if !narrator.queue.hasBegun {
            Button("Next page") { move(.space) }
                .keyboardShortcut(.space, modifiers: [])
            Button("Previous page") { move(.shiftSpace) }
                .keyboardShortcut(.space, modifiers: .shift)
        }
    }
}
