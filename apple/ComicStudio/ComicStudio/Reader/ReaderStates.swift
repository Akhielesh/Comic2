import SwiftUI

// The reader's states around the comic: the link form, loading, a failure, and a book with no pages. `ReaderScreen`
// decides which one shows and passes in what each button does.

/// The form for a pasted share link. Open comic stays disabled until the text is a `/c/` link. Nothing is said about a
/// link that is still being typed: only once it is longer than any link's beginning, or the field is left.
struct ReaderLinkForm: View {
    @Binding var input: String
    let open: () -> Void

    @State private var isLeft = false
    @FocusState private var isTyping: Bool

    var body: some View {
        Form {
            Section("Comic link") {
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
                        open()
                    }
                    .onChange(of: isTyping) { _, isTyping in isLeft = !isTyping }
                if saysWhatIsWrong {
                    Text("That isn’t a DreamStream comic link. Copy it again from the comic’s Share button.")
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("sharedLink.validation")
                }
                Button("Open comic", action: open)
                    .disabled(PublishedComicLink(input) == nil)
                    .accessibilityIdentifier("sharedLink.preview")
            }
        }
    }

    private var saysWhatIsWrong: Bool {
        !input.isEmpty && PublishedComicLink(input) == nil && (isLeft || input.count >= "https://".count)
    }
}

/// While the book loads: the comic's cover where its first page will be, or a sheet of paper when this device does not
/// know the comic yet. It shows progress only once that has taken a moment.
struct ReaderLoadingState: View {
    let comic: LibraryComic?
    let palette: ReaderPalette
    @State private var insets = EdgeInsets()
    @State private var isSlow = false

    var body: some View {
        GeometryReader { geometry in
            let aspect: CGFloat = isLandscape ? 1.5 : 2.0 / 3.0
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
            if !Task.isCancelled { isSlow = true }
        }
    }

    private var isLandscape: Bool { comic.map { $0.isOriginal && $0.isLandscape } ?? false }

    private func sheet(longEdge: CGFloat) -> some View {
        ZStack {
            if let comic {
                LibraryCoverArt(comic: comic, longEdge: longEdge, alignment: .center)
            } else {
                Rectangle().fill(DSColor.muted.opacity(0.12))
            }
            if isSlow {
                // On paper of its own, so it shows on dark and light covers alike.
                ProgressView()
                    .padding(14)
                    .background(palette.paper, in: Circle())
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(comic?.title ?? "Comic"), loading")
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
                    Button { openWeb(link.url) } label: { Text("Open in browser").frame(maxWidth: .infinity) }
                }
                anotherLink
            }
        }
    }

    private var waitsForConnection: Bool { isOffline && error == .temporarilyUnavailable }

    @ViewBuilder
    private var anotherLink: some View {
        if let enterAnotherLink {
            Button(action: enterAnotherLink) { Text("Enter another link").frame(maxWidth: .infinity) }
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
                        .buttonStyle(.bordered)
                        .controlSize(.large)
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
