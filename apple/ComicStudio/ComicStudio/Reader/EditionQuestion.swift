import SwiftUI

/// The languages the device is set to, the first one first.
enum DeviceLanguages {
    static var preferred: [String] {
        #if DEBUG && targetEnvironment(simulator)
        // A UI test does not depend on how its simulator is set up: COMIC_UI_TEST_LANGUAGES names them ("hi,en"), and
        // without it there is only English.
        if DebugLaunchRoute.isUITestLaunch {
            return (ProcessInfo.processInfo.environment["COMIC_UI_TEST_LANGUAGES"] ?? "en")
                .split(separator: ",").map(String.init)
        }
        #endif
        return Locale.preferredLanguages
    }
}

extension View {
    /// Asks once which edition to read, when a comic opens from a link that names no language and has an edition in the
    /// person's own (EXPERIENCE § 4.6). `isCovered` while something else is over the pages: it waits for that.
    func asksForEdition(_ offer: Binding<EditionOffer?>, isCovered: Bool,
                        choose: @escaping (String) -> Void) -> some View {
        modifier(EditionQuestion(offer: offer, isCovered: isCovered, choose: choose))
    }
}

private struct EditionQuestion: ViewModifier {
    @Binding var offer: EditionOffer?
    let isCovered: Bool
    let choose: (String) -> Void
    /// What the question on screen is about. It keeps its words while it closes.
    @State private var asked: EditionOffer?
    @State private var isAsking = false
    @State private var key = "reader.edition." + UUID().uuidString

    private var isDue: Bool { offer != nil && !isCovered }

    func body(content: Content) -> some View {
        content
            .alert(asked.map { title($0.edition) + "?" } ?? "", isPresented: $isAsking, presenting: asked) { asked in
                Button(title(asked.edition)) { answer(asked.edition) }
                Button(title(asked.original)) { answer(asked.original) }
            } message: { _ in
                Text("You can change the language at any time while you read.")
            }
            .task(id: isDue) {
                guard isDue else { return }
                // The reader may still be coming up, and a question from a screen on its way would be dropped.
                try? await Task.sleep(for: .milliseconds(600))
                guard !Task.isCancelled, let offer else { return }
                asked = offer
                isAsking = true
            }
            .onChange(of: offer) { _, offer in
                // The comic went away meanwhile, or another one opened.
                if offer == nil { isAsking = false }
            }
            .holdsLinks(while: isAsking, key: key)
    }

    private func title(_ edition: String) -> String { "Read in " + ReaderEditionMenu.name(of: edition) }

    private func answer(_ edition: String) {
        offer = nil
        choose(edition)
    }
}
