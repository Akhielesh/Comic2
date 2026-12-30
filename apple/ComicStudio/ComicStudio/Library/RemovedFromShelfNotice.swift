import SwiftUI
import UIKit

/// Says that a comic was taken off Continue reading, with Undo. Its page is kept, so after this it comes back by being
/// read on, and an issue that was only offered there once another of its series is finished.
struct RemovedFromShelfNotice: View {
    let comic: LibraryComic
    let close: () -> Void

    var body: some View {
        UndoNotice(words: "Removed from Continue reading",
                   spokenWords: "“\(comic.title)” was removed from Continue reading.",
                   undoHint: "Puts the comic back.", name: "removed", id: comic.id, undo: putBack, close: close)
    }

    private func putBack() {
        withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : .default) {
            LibraryStore.shared.putBackOnContinueReading(comic.id)
        }
        UIAccessibility.post(notification: .announcement, argument: "“\(comic.title)” is back on Continue reading.")
    }

    static func announce(_ comic: LibraryComic) {
        UIAccessibility.post(notification: .announcement,
                             argument: "“\(comic.title)” was removed from Continue reading. Undo is on the screen.")
    }
}
