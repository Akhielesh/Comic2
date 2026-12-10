import SwiftUI

struct PublishedReaderView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var input = ""
    @State private var phase = Phase.idle
    @State private var request: Lookup?

    private struct Lookup: Equatable {
        let id = UUID()
        let link: PublishedComicLink
    }

    private enum Phase {
        case idle, loading, ready(PublishedComicPreview), failed(PublishedComicError)
    }

    private var link: PublishedComicLink? { PublishedComicLink(input) }

    var body: some View {
        NavigationStack {
            Form {
                Section("Published comic link") {
                    TextField("Paste a DreamStream share link", text: $input)
                        .autocorrectionDisabled()
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        #endif
                        .accessibilityLabel("Published comic link")
                        .submitLabel(.go)
                        .onSubmit(lookUp)
                    if !input.isEmpty && link == nil {
                        Text("Use the /c/ link from a comic’s Share menu.")
                            .foregroundStyle(.secondary)
                    }
                    Button("Preview comic", action: lookUp)
                        .disabled(link == nil || isLoading)
                }
                if let link, request?.link == link {
                    switch phase {
                    case .idle:
                        EmptyView()
                    case .loading:
                        ProgressView("Loading preview…")
                    case .ready(let preview):
                        Section {
                            Text(preview.title).font(.headline)
                            if !preview.synopsis.isEmpty { Text(preview.synopsis) }
                            LabeledContent("Pages", value: String(preview.pageCount))
                            if let rating = preview.rating { LabeledContent("Rated", value: rating) }
                            readerLink(link)
                        }
                    case .failed(let error):
                        Section {
                            Text(error.localizedDescription)
                            if error != .inactive { readerLink(link) }
                        }
                    }
                }
            }
            .navigationTitle("Open a shared comic")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
            .onChange(of: input) { _, _ in
                request = nil
                phase = .idle
            }
            .task(id: request) {
                guard let current = request else { return }
                do {
                    let preview = try await PublishedComicClient.load(current.link)
                    guard !Task.isCancelled, request == current else { return }
                    phase = .ready(preview)
                } catch {
                    guard !Task.isCancelled, request == current else { return }
                    phase = .failed(error as? PublishedComicError ?? .unavailable)
                }
            }
        }
    }

    private var isLoading: Bool {
        if case .loading = phase { return true }
        return false
    }

    private func lookUp() {
        guard let link, !isLoading else { return }
        phase = .loading
        request = Lookup(link: link)
    }

    private func readerLink(_ link: PublishedComicLink) -> some View {
        Link(destination: link.url) {
            Label("Read in browser", systemImage: "safari")
        }
    }
}
