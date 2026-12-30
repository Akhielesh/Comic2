import SwiftUI
import UIKit

/// Says that a comic was hidden or its creator blocked, with Undo, on the screen it was done from. It leaves by itself;
/// Account's Hidden comics and Blocked creators have them after that.
struct HiddenComicNotice: View {
    let comic: HiddenComics.Entry
    let close: () -> Void
    @Environment(BlockAsk.self) private var ask: BlockAsk?

    var body: some View {
        if let ask, let creator = BlockedCreatorsStore.shared.blocking.list?.entry(over: comic.id) {
            UndoNotice(words: BlockWords.blocked, spokenWords: "The creator of “\(comic.title)” is blocked.",
                       undoHint: "Shows their comics again.", name: "blocked", id: "blocked." + comic.id,
                       undo: { ask.unblock(creator) }, close: close)
        } else {
            hidden
        }
    }

    private var hidden: some View {
        UndoNotice(words: "Hidden on this \(OnDeviceWords.deviceName)",
                   spokenWords: "“\(comic.title)” is hidden on this \(OnDeviceWords.deviceName).",
                   undoHint: "Shows the comic again.", name: "hidden", id: comic.id,
                   undo: { HiddenComicsStore.shared.showAgain(comic) }, close: close)
    }

    static func announce(_ comic: HiddenComics.Entry) {
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is hidden. Undo is on the screen.")
    }

    static func announceBlocked() {
        UIAccessibility.post(notification: .announcement, argument: BlockWords.blocked + ". Undo is on the screen.")
    }
}

extension HiddenComicsStore {
    /// The person asked for the comic back: it returns to its places, unless its creator is blocked, and VoiceOver says
    /// which.
    func showAgain(_ comic: HiddenComics.Entry) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) { show(comic.id) }
        let words = isHidden(comic.id) ? "isn’t hidden any more, but its creator is blocked." : "is back in the Library."
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” \(words)")
    }
}
