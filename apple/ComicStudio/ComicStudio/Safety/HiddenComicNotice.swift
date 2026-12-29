import SwiftUI
import UIKit

/// Says that a comic was hidden, with Undo, on the screen it was hidden from. It leaves by itself; the Hidden comics
/// page has the comic after that.
struct HiddenComicNotice: View {
    let comic: HiddenComics.Entry
    let close: () -> Void

    var body: some View {
        UndoNotice(words: "Hidden on this \(OnDeviceWords.deviceName)",
                   spokenWords: "“\(comic.title)” is hidden on this \(OnDeviceWords.deviceName).",
                   undoHint: "Shows the comic again.", name: "hidden", id: comic.id,
                   undo: { HiddenComicsStore.shared.showAgain(comic) }, close: close)
    }

    static func announce(_ comic: HiddenComics.Entry) {
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is hidden. Undo is on the screen.")
    }
}

extension HiddenComicsStore {
    /// The person asked for the comic back: it returns to its places, and VoiceOver says so.
    func showAgain(_ comic: HiddenComics.Entry) {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) { show(comic.id) }
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is back in the Library.")
    }
}
