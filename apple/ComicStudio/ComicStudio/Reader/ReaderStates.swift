import Accessibility
import SwiftUI
import UniformTypeIdentifiers

// The reader's states around the comic: the link form, loading, a failure, and a book with no pages. `ReaderScreen`
// decides which one shows and passes in what each button does.

/// The form for a comic's link (EXPERIENCE § 2.7). A pasted comic opens at once; one that is typed waits for Open comic
/// or Go. Of a link to the studio, to My comics or to a read-only comic it says what it opens, and its button goes there
/// (`IncomingLink`). Nothing is said to be wrong with a link that is still being typed. The app never looks at the
/// clipboard itself: the system's Paste button hands over what is on it when the person asks.
struct ReaderLinkForm: View {
    @Binding var input: String
    let open: () -> Void

    @State private var isLeft = false
    /// Counts the taps on Paste, so that of two texts on their way the later one stays.
    @State private var pastes = 0
    /// Goes up once a pasted text is in the field.
    @State private var arrivals = 0
    /// What the field held when VoiceOver was last told about it.
    @State private var told: String?
    @FocusState private var isTyping: Bool
    @AccessibilityFocusState private var isOnButton: Bool
    @Environment(\.openStudioLink) private var openStudioLink
    @Environment(StudioLinkCheck.self) private var check: StudioLinkCheck?
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let fade = Animation.easeOut(duration: 0.2)

    private var link: IncomingLink { IncomingLink(address: input) }
    private var sentence: String? { link.isSaid(of: input, isLeft: isLeft) ? link.sentence : nil }
    /// Whether a comic of the studio's is the person's own is being asked.
    private var isChecking: Bool { check?.isUnderWay ?? false }

    var body: some View {
        Form {
            Section {
                if typeSize.isAccessibilitySize {
                    field
                    pasteButton
                } else {
                    HStack(spacing: 12) {
                        field
                        pasteButton.fixedSize()
                    }
                }
            } header: {
                Text("Comic link").foregroundStyle(DSColor.muted)
            }
            Section {
                VStack(alignment: .leading, spacing: 16) {
                    if let sentence {
                        Text(sentence)
                            .foregroundStyle(DSColor.ink)
                            .fixedSize(horizontal: false, vertical: true)
                            // It has a fade of its own, for when nothing else may move.
                            .transition(.opacity.animation(Self.fade))
                            .accessibilityIdentifier("sharedLink.validation")
                    }
                    button
                }
                .animation(reduceMotion ? nil : Self.fade, value: sentence)
                // Within the row's own margins: a list cuts a row off at its round corners, also one without a background.
                .listRowBackground(Color.clear)
            }
        }
        // The reader has the new link only once the field's own change has gone through.
        .onChange(of: arrivals) { _, _ in
            if link.opensAtOnce(.pasted) { open() } else { tell() }
        }
        // A late answer opens nothing for somebody who has closed the form.
        .onDisappear { check?.stop() }
    }

    private var field: some View {
        TextField("Paste the link here", text: $input)
            .keyboardType(.URL)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .focused($isTyping)
            .accessibilityLabel("Comic link")
            .accessibilityIdentifier("sharedLink.input")
            .submitLabel(.go)
            .onSubmit {
                isLeft = true
                // What opens now needs no words before it.
                if link == .other { tell() } else { told = input }
                follow()
            }
            .onChange(of: isTyping) { _, isTyping in
                isLeft = !isTyping
                if isLeft { tell() }
            }
            .onChange(of: input) { _, input in
                // The comic asked about is no longer the one in the field.
                check?.stop()
                // In an empty field the same link is a new one, and is told again.
                if input.isEmpty { told = nil }
            }
    }

    private var button: some View {
        Button(action: follow) {
            HStack(spacing: 10) {
                if isChecking { ProgressView() }
                Text(link.button)
            }
        }
        .buttonStyle(OutlineButtonStyle(fillsWidth: true))
        .disabled(link == .other || isChecking)
        .accessibilityValue(isChecking ? "Looking for this comic" : "")
        .accessibilityFocused($isOnButton)
        .accessibilityIdentifier("sharedLink.preview")
    }

    private func follow() {
        switch link {
        case .comic:
            open()
        case .studio, .myComics:
            if !isChecking { openStudioLink?(link) }
        case .shared(let url):
            openURL(url.value)
            // Whoever has the link can read the comic, and the system keeps a picture of the screen the person leaves.
            input = ""
        case .other:
            break
        }
    }

    /// VoiceOver hears once what the form says about a link, and is then at the button that opens it.
    private func tell() {
        guard told != input else { return }
        told = input
        guard let sentence else { return }
        var spoken = AttributedString(sentence)
        // Reading the button out would cut it short.
        spoken.accessibilitySpeechAnnouncementPriority = .high
        AccessibilityNotification.Announcement(spoken).post()
        if link != .other { isOnButton = true }
    }

    /// The system draws its word in white, so it stands on the one ink that is dark enough in both appearances.
    private var pasteButton: some View {
        PasteButton(supportedContentTypes: [.url, .plainText]) { items in
            Task { @MainActor in
                pastes += 1
                let paste = pastes
                guard let text = await Self.text(of: items), paste == pastes else { return }
                input = IncomingLink.field(pasting: text)
                // Nobody is still typing: what it opens, or what is wrong with it, can be said at once.
                isTyping = false
                isLeft = true
                arrivals += 1
            }
        }
        .labelStyle(.titleOnly)
        .buttonBorderShape(.roundedRectangle(radius: 10))
        .controlSize(.large)
        // The row's own margins are room enough around it.
        .padding(.vertical, -6)
        .tint(DSColor.switchTrack)
        .accessibilityIdentifier("sharedLink.paste")
    }

    /// A copied link can be there as a link, as words, or as both. Where the link itself is none of ours, one may be among
    /// the words.
    private static func text(of items: [NSItemProvider]) async -> String? {
        var link: String?
        for item in items where link == nil && item.canLoadObject(ofClass: URL.self) {
            link = await withCheckedContinuation { loaded in
                _ = item.loadObject(ofClass: URL.self) { url, _ in loaded.resume(returning: url?.absoluteString) }
            }
        }
        if let link, IncomingLink(address: link) != .other { return link }
        for item in items where item.canLoadObject(ofClass: String.self) {
            let words = await withCheckedContinuation { loaded in
                _ = item.loadObject(ofClass: String.self) { words, _ in loaded.resume(returning: words) }
            }
            if let words { return words }
        }
        return link
    }
}

/// While the book loads: the comic's cover where its first page will be, or a sheet of paper when this device does not
/// know the comic yet. It shows progress only once that has taken a moment, and says so once it takes long.
struct ReaderLoadingState: View {
    let comic: LibraryComic?
    /// The person's own comic, whose cover My comics has.
    var own: MyComic?
    let palette: ReaderPalette
    @State private var insets = EdgeInsets()
    @State private var isSlow = false
    @State private var isLong = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.verticalSizeClass) private var heightClass

    private static let longWait = "This is taking longer than usual."

    var body: some View {
        GeometryReader { geometry in
            let aspect: CGFloat = ownShape ?? (isLandscape ? 1.5 : 2.0 / 3.0)
            let width = min(geometry.size.width, geometry.size.height * aspect)
            sheet(longEdge: max(width, width / aspect))
                .frame(width: width, height: width / aspect)
                .frame(width: geometry.size.width, height: geometry.size.height)
        }
        // As the pages are laid out: in the window's own safe area, so nothing moves when they come.
        .padding(insets)
        .ignoresSafeArea()
        .background { WindowInsetsReader(insets: $insets).allowsHitTesting(false) }
        .task {
            try? await Task.sleep(for: .seconds(QuietRetry.progressGrace))
            guard !Task.isCancelled else { return }
            isSlow = true
            // As long as the studio takes to say the same.
            try? await Task.sleep(for: .seconds(StudioWait.isLongAfter - QuietRetry.progressGrace))
            guard !Task.isCancelled, !isLong else { return }
            isLong = true
            AccessibilityNotification.Announcement(Self.longWait).post()
        }
    }

    private var ownCover: UIImage? { own.flatMap { MyComicsStore.shared.readyCover(of: $0) } }

    /// The cover's own shape, within what a page can have.
    private var ownShape: CGFloat? {
        ownCover.flatMap { $0.size.height > 0 ? min(3, max(0.5, $0.size.width / $0.size.height)) : nil }
    }

    private var isLandscape: Bool { comic.map { $0.isOriginal && $0.isLandscape } ?? false }

    private func sheet(longEdge: CGFloat) -> some View {
        ZStack {
            if let comic {
                LibraryCoverArt(comic: comic, longEdge: longEdge, alignment: .center)
            } else if let ownCover {
                Image(uiImage: ownCover).resizable().scaledToFit().accessibilityIgnoresInvertColors()
            } else {
                Rectangle().fill(DSColor.muted.opacity(0.12))
            }
            if isSlow {
                // On paper of its own, so it shows on dark and light covers alike. As much stands above it as below, so
                // it stays in the middle when the words come.
                VStack(spacing: 10) {
                    if isLong { words.hidden() }
                    ProgressView()
                        .padding(14)
                        .background(palette.paper, in: Circle())
                    if isLong { words.transition(.opacity) }
                }
                .padding(.horizontal, 16)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: isLong)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(comic?.title ?? own?.title ?? "Comic"), loading")
        .accessibilityValue(isLong ? Self.longWait : "")
    }

    /// A phone on its side has room for about three rows on either side of the ring.
    private var words: some View {
        Text(Self.longWait)
            .font(.subheadline)
            .multilineTextAlignment(.center)
            .foregroundStyle(palette.ink)
            .fixedSize(horizontal: false, vertical: true)
            .dynamicTypeSize(...(heightClass == .compact ? DynamicTypeSize.accessibility1 : .accessibility5))
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(palette.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

/// A book that could not open. One that is gone leaves one way forward, the Library. Any other failure has Try again
/// first and the browser second.
struct ReaderErrorState: View {
    let error: PublishedComicError
    let isOffline: Bool
    let link: PublishedComicLink?
    let palette: ReaderPalette
    let goToLibrary: () -> Void
    let retry: () -> Void
    let openWeb: (URL) -> Void
    /// For somebody who typed the link; nil when the comic was opened from elsewhere.
    let enterAnotherLink: (() -> Void)?

    var body: some View {
        if error == .inactive {
            ReaderMessage(symbol: "book.closed", title: "This comic isn’t available any more.", palette: palette) {
                Button(action: goToLibrary) { ReaderPrimaryLabel(title: "Go to the Library", palette: palette) }
                    .buttonStyle(.plain)
                    .keyboardShortcut(.defaultAction)
                    .accessibilityInputLabels(["Go to the Library", "Library"])
                anotherLink
            }
        } else {
            ReaderMessage(symbol: waitsForConnection ? "wifi.slash" : "book.closed",
                          title: waitsForConnection ? "You’re offline" : "Couldn’t open this comic",
                          message: waitsForConnection
                              ? "This comic isn’t saved for offline reading. It opens by itself once you’re back online."
                              : error.localizedDescription,
                          palette: palette) {
                Button(action: retry) { ReaderPrimaryLabel(title: "Try again", palette: palette) }
                    .buttonStyle(.plain)
                    .keyboardShortcut(.defaultAction)
                if !waitsForConnection, let link {
                    Button { openWeb(link.url) } label: { Text("Open in browser") }
                }
                anotherLink
            }
        }
    }

    private var waitsForConnection: Bool { isOffline && error == .temporarilyUnavailable }

    @ViewBuilder
    private var anotherLink: some View {
        if let enterAnotherLink {
            Button(action: enterAnotherLink) { Text("Enter another link") }
        }
    }
}

/// Why the person's own comic is not on screen.
enum OwnReaderStop {
    /// The studio did not answer, or not with something that can be read.
    case failed
    case offline
    /// It was deleted while it was open.
    case gone
}

/// The person's own comic, which has neither a page in the browser nor a copy to read without a connection.
struct OwnReaderStopState: View {
    let reason: OwnReaderStop
    let palette: ReaderPalette
    let retry: () -> Void
    let openStudio: (() -> Void)?
    let close: () -> Void

    var body: some View {
        ReaderMessage(symbol: reason == .offline ? "wifi.slash" : "book.closed", title: title, message: message,
                      palette: palette) {
            if reason == .gone {
                Button(action: close) { ReaderPrimaryLabel(title: "Close", palette: palette) }
                    .buttonStyle(.plain)
                    .keyboardShortcut(.defaultAction)
            } else {
                Button(action: retry) { ReaderPrimaryLabel(title: "Try again", palette: palette) }
                    .buttonStyle(.plain)
                    .keyboardShortcut(.defaultAction)
                    .accessibilityIdentifier("ownReader.retry")
                if reason == .failed, let openStudio {
                    Button(action: openStudio) { Text("Open in the studio") }
                        .accessibilityIdentifier("ownReader.studio")
                }
            }
        }
    }

    private var title: String {
        switch reason {
        case .failed: return "This comic couldn’t open"
        case .offline: return "You’re offline"
        case .gone: return "This comic isn’t here any more."
        }
    }

    private var message: String? { reason == .offline ? "This comic needs a connection." : nil }
}

/// A link to a comic in the studio that this account does not have. The server does not say whether there is one.
struct ComicNotInAccountState: View {
    let palette: ReaderPalette
    let goToLibrary: () -> Void

    var body: some View {
        ReaderMessage(symbol: "book.closed", title: "This comic isn’t in your account.",
                      message: "It may have been deleted, or belong to another account.", palette: palette) {
            Button(action: goToLibrary) { ReaderPrimaryLabel(title: "Go to the Library", palette: palette) }
                .buttonStyle(.plain)
                .keyboardShortcut(.defaultAction)
                .accessibilityInputLabels(["Go to the Library", "Library"])
                .accessibilityIdentifier("studioLink.library")
        }
    }
}

/// A book whose edition has no pages.
struct ReaderNoPagesState: View {
    let palette: ReaderPalette
    let close: () -> Void

    var body: some View {
        ReaderMessage(symbol: "book", title: "This comic has no pages yet.", palette: palette) {
            Button(action: close) { ReaderPrimaryLabel(title: "Close", palette: palette) }
                .buttonStyle(.plain)
                .keyboardShortcut(.defaultAction)
        }
    }
}

/// Words in the middle of the reader's paper and what can be done about them. VoiceOver goes to the words as they
/// appear, and the whole scrolls where the largest text sizes need more than the screen.
private struct ReaderMessage<Actions: View>: View {
    let symbol: String
    let title: String
    var message: String?
    let palette: ReaderPalette
    @ViewBuilder let actions: () -> Actions
    @AccessibilityFocusState private var isSpoken: Bool

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: 24) {
                    VStack(spacing: 10) {
                        Image(systemName: symbol)
                            .font(.largeTitle)
                            .accessibilityHidden(true)
                        Text(title)
                            .font(.title3.weight(.semibold))
                            .accessibilityAddTraits(.isHeader)
                            .accessibilityFocused($isSpoken)
                        if let message { Text(message).font(.body) }
                    }
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    VStack(spacing: 10) { actions() }
                        .buttonStyle(OutlineButtonStyle(fillsWidth: true, words: palette.ink, edge: palette.controlEdge))
                }
                .frame(maxWidth: 360)
                .padding(24)
                .frame(maxWidth: .infinity, minHeight: geometry.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
        .onAppear { isSpoken = true }
    }
}

/// The one filled button of a reader's screen: paper on the reader's ink.
struct ReaderPrimaryLabel: View {
    let title: String
    let palette: ReaderPalette

    var body: some View {
        Text(title)
            .font(.headline)
            .foregroundStyle(palette.paper)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(palette.ink, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
    }
}
