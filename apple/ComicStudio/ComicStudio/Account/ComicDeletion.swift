import Accessibility
import SwiftUI

/// Deleting one of the person's own comics (EXPERIENCE § 4.2), for the cards of one screen. A card asks its question and
/// says yes; this says how it ended, also when the card has scrolled away meanwhile.
@MainActor
@Observable
final class ComicDeletion {
    /// The last one is still there, and the person has not been told yet.
    fileprivate(set) var hasFailed = false

    /// Only ever from the person's own yes to the card's question.
    func delete(_ comic: MyComic) {
        Task {
            switch await MyComicsStore.shared.delete(comic) {
            case .gone:
                if let id = UUID(uuidString: comic.id) { OwnReaderMemory.shared.wasDeleted(id) }
                var spoken = AttributedString("Comic deleted")
                // The card that had VoiceOver's place goes at the same moment, and what is read next would cut this short.
                spoken.accessibilitySpeechAnnouncementPriority = .high
                AccessibilityNotification.Announcement(spoken).post()
            case .stillThere:
                hasFailed = true
            case .nobodyWaits:
                break
            }
        }
    }
}

extension View {
    /// Lets the comics' cards on this screen offer Delete. Without it they do not.
    func deletesComics() -> some View { modifier(DeletesComics()) }
}

private struct DeletesComics: ViewModifier {
    @State private var deletion = ComicDeletion()
    @State private var isOnScreen = false
    @State private var failuresShown = 0
    /// What lay over the comics has had the time to leave.
    @State private var hasRoom = true
    @Environment(PresentationStack.self) private var presentations

    func body(content: Content) -> some View {
        content
            .environment(deletion)
            .onAppear { isOnScreen = true }
            .onDisappear { isOnScreen = false }
            .alert("Couldn’t delete that comic.", isPresented: failureShown) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("It’s still here. Try again.")
            }
            // It is shown outside the presentation stack: a link that arrives meanwhile opens once it has closed.
            .holdsLinks(while: showsFailure, key: Self.linksKey)
            .task(id: isInFront) {
                guard isInFront else { return hasRoom = false }
                guard !hasRoom else { return }
                try? await Task.sleep(for: .seconds(QuestionRoom.leaving))
                hasRoom = !Task.isCancelled
            }
            // Whose comic it was has left.
            .onChange(of: AccountSession.shared.user?.id) { _, _ in deletion.hasFailed = false }
            .onChange(of: showsFailure) { _, shows in if shows { failuresShown += 1 } }
            .dsHaptic(.failureShown, trigger: failuresShown)
    }

    private static let linksKey = "myComics.delete.failed"

    /// Under the studio, another tab or another question SwiftUI would drop it, so it waits until the comics are in front
    /// again.
    private var showsFailure: Bool { deletion.hasFailed && isInFront && hasRoom }

    private var isInFront: Bool {
        isOnScreen && !presentations.showsLayers
            && presentations.layers.outsideModals.subtracting([Self.linksKey]).isEmpty
    }

    private var failureShown: Binding<Bool> {
        Binding(get: { showsFailure }, set: { if !$0 { deletion.hasFailed = false } })
    }
}
