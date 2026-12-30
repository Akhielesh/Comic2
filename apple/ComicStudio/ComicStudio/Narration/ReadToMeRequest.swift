import SwiftUI

/// Read to me asked for outside the reader: on a comic's page, or through the App Shortcut. Whoever asks opens the comic;
/// its reader starts the voice once the pages are there, exactly as its own button does, so it is the same reading with
/// the same bar. It plays the comic's published recordings and the device's voices, and makes nothing new.
@MainActor
@Observable
final class ReadToMeRequest {
    static let shared = ReadToMeRequest()

    private var waiting: ReadAloudAsk?
    /// The window it was asked for in, by its screens: with two windows on an iPad, the voice starts where the tap was.
    private var window: ObjectIdentifier?

    func ask(for comic: String, in screens: PresentationStack) {
        window = ObjectIdentifier(screens)
        waiting = ReadAloudAsk(comic: comic, now: Date())
    }

    func isWaiting(for comic: String?, in screens: PresentationStack) -> Bool {
        waiting != nil && waiting?.comic == comic && window == ObjectIdentifier(screens)
    }

    /// The reader for `comic` answers the request, once. False when there is none for it, or it has lapsed.
    func take(for comic: String, in screens: PresentationStack) -> Bool {
        guard let asked = waiting, isWaiting(for: comic, in: screens) else { return false }
        waiting = nil
        return asked.isFor(comic, now: Date())
    }

    /// The comic was closed before it could be read.
    func withdraw(for comic: String, in screens: PresentationStack) {
        if isWaiting(for: comic, in: screens) { waiting = nil }
    }
}

extension View {
    /// Starts the reading that was asked for before this reader opened. Applied by `readToMeLifecycle`, which owns the
    /// player.
    @MainActor
    func readToMeOnRequest(_ context: ReadToMeContext, narrator: PublishedNarrator) -> some View {
        modifier(ReadToMeOnRequest(context: context, narrator: narrator))
    }

    /// Closed before its pages came: opened again to read, the comic stays quiet.
    func withdrawsReadToMe(for comic: String?) -> some View {
        modifier(ReadToMeWithdrawal(comic: comic))
    }
}

extension ReadToMeContext {
    /// What tells the comic apart while the app runs, also one that leaves no place on this device.
    var comicID: String? {
        if let own = book.own { return ReaderComic.readAloudID(of: own.id) }
        return book.webURL(page: 0, language: language).flatMap { PublishedComicLink($0.absoluteString)?.slug }
    }
}

private struct ReadToMeWithdrawal: ViewModifier {
    let comic: String?
    @Environment(PresentationStack.self) private var screens

    func body(content: Content) -> some View {
        content.onDisappear {
            // Asked for by its name from this one's End card, the comic is in a new reader by now, which answers.
            let open = screens.openComic.flatMap { PublishedComicLink($0.absoluteString)?.slug }
            if let comic, comic != open { ReadToMeRequest.shared.withdraw(for: comic, in: screens) }
        }
    }
}

@MainActor
private struct ReadToMeOnRequest: ViewModifier {
    let context: ReadToMeContext
    let narrator: PublishedNarrator

    @State private var request = ReadToMeRequest.shared
    @Environment(\.publicationContent) private var source
    @Environment(PresentationStack.self) private var screens

    private var comic: String? { context.comicID }

    /// The request can be answered: these are its pages, nothing covers them and they have words.
    private var isDue: Bool {
        context.isReading && context.hasWords && request.isWaiting(for: comic, in: screens)
    }

    func body(content: Content) -> some View {
        content.onChange(of: isDue, initial: true) { _, isDue in
            guard isDue, let comic, request.take(for: comic, in: screens) else { return }
            if !narrator.queue.isActive {
                narrator.start(context.reading, source: source)
            } else if !narrator.isPlaying {
                narrator.play()
            }
        }
    }
}
