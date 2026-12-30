import SwiftUI

/// The one quiet line while this device has no connection.
struct LibraryOfflineLine: View {
    var text = "Offline — showing what you had"

    var body: some View {
        Label(text, systemImage: "wifi.slash")
            .font(.subheadline)
            .foregroundStyle(DSColor.muted)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("library.offline")
    }
}

/// Why the person is signed out, when they did not sign out themselves, and the way back in. Whatever signed them out
/// has announced it already, so nothing is announced here.
struct LibrarySignedOutNote: View {
    let message: String
    let onSignIn: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(message)
                .font(.subheadline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("library.signedOut")
            Button(action: onSignIn) {
                Text("Sign in")
                    .font(.subheadline.weight(.semibold))
                    .underline()
                    .foregroundStyle(DSColor.ink)
                    .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
                    .hoverEffect(.highlight)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("library.signedOut.signIn")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What could not be loaded, and Try again. What was there stays above it.
struct LibraryTroubleNote: View {
    let message: String
    let retry: @MainActor () async -> Void
    @State private var isTrying = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(message)
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button {
                isTrying = true
                Task {
                    await retry()
                    isTrying = false
                }
            } label: {
                LibrarySecondaryLabel(title: "Try again", systemImage: nil)
            }
            .buttonStyle(.plain)
            .disabled(isTrying)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The Library before its first comics arrive: covers at their final size in paper, still, and only after a moment, so
/// a quick answer never flashes them.
struct LibrarySkeleton: View {
    let metrics: LibraryMetrics
    @State private var isShown = false

    var body: some View {
        VStack(alignment: .leading, spacing: 36) {
            ForEach(0..<2, id: \.self) { _ in
                VStack(alignment: .leading, spacing: 14) {
                    bar(width: 170, height: 22)
                        .padding(.horizontal, metrics.margin)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(alignment: .top, spacing: 16) {
                            ForEach(0..<6, id: \.self) { _ in cover }
                        }
                    }
                    .contentMargins(.horizontal, metrics.margin, for: .scrollContent)
                    .scrollDisabled(true)
                }
            }
        }
        .opacity(isShown ? 1 : 0)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading comics…")
        .task {
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled { isShown = true }
        }
    }

    private var cover: some View {
        let width = metrics.coverHeight * 2 / 3
        return VStack(alignment: .leading, spacing: 8) {
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(DSColor.paperRaised)
                .frame(width: width, height: metrics.coverHeight)
            bar(width: width * 0.8, height: 12)
            bar(width: width * 0.5, height: 10)
        }
    }

    private func bar(width: CGFloat, height: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 3).fill(DSColor.paperRaised).frame(width: width, height: height)
    }
}
