import SwiftUI

/// Read to me asked for outside the reader: on a comic's page, or through the App Shortcut. Whoever asks opens the comic;
/// its reader starts the voice once the pages are there, exactly as its own button does, so it is the same reading with
/// the same bar. It plays the comic's published recordings and the device's voices, and makes nothing new.
@MainActor
@Observable
final class ReadToMeRequest {
    static let shared = ReadToMeRequest()

    private(set) var waiting: ReadAloudAsk?

    func ask(for comic: String) {
        waiting = ReadAloudAsk(comic: comic, now: Date())
    }

    /// The reader for `comic` answers the request, once. False when there is none for it, or it has lapsed.
    func take(for comic: String) -> Bool {
        guard let asked = waiting, asked.comic == comic else { return false }
        waiting = nil
        return asked.isFor(comic, now: Date())
    }

    /// The comic was closed before it could be read.
    func withdraw(for comic: String) {
        if waiting?.comic == comic { waiting = nil }
    }
}

extension View {
    /// Starts the reading that was asked for before this reader opened. Applied by `readToMeLifecycle`, which owns the
    /// player.
    @MainActor
    func readToMeOnRequest(_ context: ReadToMeContext, narrator: PublishedNarrator) -> some View {
        modifier(ReadToMeOnRequest(context: context, narrator: narrator))
    }
}

@MainActor
private struct ReadToMeOnRequest: ViewModifier {
    let context: ReadToMeContext
    let narrator: PublishedNarrator

    @State private var request = ReadToMeRequest.shared
    @Environment(\.publicationContent) private var source

    private var comic: String? {
        PublishedComicLink(context.book.webURL(page: 0, language: context.language).absoluteString)?.slug
    }

    /// The request can be answered: these are its pages, nothing covers them and they have words.
    private var isDue: Bool {
        guard let asked = request.waiting, context.isReading, context.hasWords else { return false }
        return asked.comic == comic
    }

    func body(content: Content) -> some View {
        content.onChange(of: isDue, initial: true) { _, isDue in
            guard isDue, let comic, request.take(for: comic) else { return }
            if !narrator.queue.isActive {
                narrator.start(context.reading, source: source)
            } else if !narrator.isPlaying {
                narrator.play()
            }
        }
    }
}
