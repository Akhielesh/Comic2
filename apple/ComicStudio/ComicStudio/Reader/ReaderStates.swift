import SwiftUI

// The reader's states around the comic: the link form, loading, a failure, a refresh that kept the last pages, and a
// book with no pages. `ReaderScreen` decides which one shows and passes in what each button does.

/// The form for a pasted share link. Open comic stays disabled until the text is a `/c/` link.
struct ReaderLinkForm: View {
    @Binding var input: String
    let open: () -> Void

    var body: some View {
        Form {
            Section("Published comic link") {
                TextField("Paste a DreamStream share link", text: $input)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityLabel("Published comic link")
                    .accessibilityIdentifier("sharedLink.input")
                    .submitLabel(.go)
                    .onSubmit(open)
                if !input.isEmpty && PublishedComicLink(input) == nil {
                    Text("Use the /c/ link from a comic’s Share menu.")
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("sharedLink.validation")
                }
                Button("Open comic", action: open)
                    .disabled(PublishedComicLink(input) == nil)
                    .accessibilityIdentifier("sharedLink.preview")
            }
        }
    }
}

/// While the book loads: the sheet of paper the first page will take the place of.
struct ReaderLoadingState: View {
    var body: some View {
        ReaderPagePlaceholder(label: "Comic")
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.vertical, 24)
    }
}

/// A book that could not open. A comic that is no longer available offers only another link; any other failure also
/// offers Try again and the web reader.
struct ReaderErrorState: View {
    let error: PublishedComicError
    let isOffline: Bool
    let link: PublishedComicLink?
    let retry: () -> Void
    let openWeb: (URL) -> Void
    let enterAnotherLink: () -> Void

    var body: some View {
        ContentUnavailableView {
            if waitsForConnection {
                Label("You’re offline", systemImage: "wifi.slash")
            } else {
                Label(error == .inactive ? "Comic unavailable" : "Couldn’t open comic", systemImage: "book.closed")
            }
        } description: {
            Text(waitsForConnection ? "This comic isn’t saved for offline reading. It opens by itself once you’re back online."
                 : error.localizedDescription)
        } actions: {
            if error != .inactive, let link {
                Button("Try again", action: retry)
                if !waitsForConnection {
                    Button("Open web reader") { openWeb(link.url) }
                }
            }
            Button("Enter another link", action: enterAnotherLink)
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
    }

    private var waitsForConnection: Bool { isOffline && error == .temporarilyUnavailable }
}

/// Above the pages when a refresh failed but the last loaded pages are still on screen.
struct ReaderRefreshNotice: View {
    let problem: PublishedComicError
    let retry: () -> Void

    var body: some View {
        HStack {
            Text(problem == .rateLimited ? "Refresh is busy. Try again in a minute." : "Showing the last loaded pages.")
                .font(.footnote)
            Spacer()
            Button("Retry", action: retry)
                .frame(minHeight: 44)
                .accessibilityLabel("Retry comic refresh")
        }
        .padding(.horizontal)
        .background(.bar)
    }
}

/// A book whose edition has no pages to show natively.
struct ReaderNoPagesState: View {
    let openWeb: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("No pages available", systemImage: "book")
        } actions: {
            Button("Open web reader", action: openWeb)
        }
    }
}
