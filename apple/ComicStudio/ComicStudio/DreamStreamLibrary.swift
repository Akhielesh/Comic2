import SwiftUI

@MainActor
struct DreamStreamLibrary: View {
    let onOpen: (URL) -> Void
    let onPaste: () -> Void
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var originals: [LibraryBook] = []
    @State private var members: [LibraryBook] = []
    @State private var nextOffset: Int?
    @State private var loading = true
    @State private var loadingMore = false
    @State private var originalsFailed = false
    @State private var membersFailed = false
    @State private var generation = UUID()
    @State private var wasBackgrounded = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if loading && originals.isEmpty && members.isEmpty {
                        ProgressView("Loading comics…").frame(maxWidth: .infinity)
                    } else {
                        if !originals.isEmpty { shelf("Studio Originals", books: originals) }
                        if originalsFailed { retry("Studio Originals couldn’t load.") { await refresh() } }
                        if !members.isEmpty { shelf("Community comics", books: members) }
                        if membersFailed {
                            retry("Community comics couldn’t load.") {
                                if let offset = nextOffset { await loadMembers(at: offset, generation: generation) }
                                else { await refresh() }
                            }
                        } else if let offset = nextOffset {
                            Button(loadingMore ? "Loading comics…" : "Load more comics") {
                                Task { await loadMembers(at: offset, generation: generation) }
                            }
                            .disabled(loadingMore || loading)
                            .frame(maxWidth: .infinity)
                        }
                        if originals.isEmpty && members.isEmpty && !originalsFailed && !membersFailed && nextOffset == nil {
                            ContentUnavailableView("No published comics yet", systemImage: "books.vertical")
                        }
                    }
                }
                .padding()
                .frame(maxWidth: 1200)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle("Library")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button(action: onPaste) { Label("Open shared link", systemImage: "link") }
                        .keyboardShortcut("o", modifiers: [.command, .shift])
                        .accessibilityIdentifier("library.toolbar.openShared")
                }
            }
            .refreshable { await refresh() }
            .task { await refresh() }
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { wasBackgrounded = true }
                if phase == .active && wasBackgrounded {
                    wasBackgrounded = false
                    Task { await refresh() }
                }
            }
        }
    }

    private func shelf(_ title: String, books: [LibraryBook]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: [GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 148), spacing: 16)],
                      alignment: .leading, spacing: 24) {
                ForEach(books) { book in
                    Button { onOpen(book.link) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            Color.secondary.opacity(0.1)
                                .aspectRatio(2.0 / 3.0, contentMode: .fit)
                                .overlay {
                                    AsyncImage(url: book.cover) { phase in
                                        if let image = phase.image { image.resizable().scaledToFit() }
                                        else { Image(systemName: "book.closed").font(.largeTitle).foregroundStyle(.secondary) }
                                    }
                                }
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                                .accessibilityHidden(true)
                            Text(book.title).font(.headline)
                            if !book.summary.isEmpty {
                                Text(book.summary).font(.subheadline).lineLimit(2)
                                    .foregroundStyle(.secondary)
                            }
                            Text(book.pages.map { "\($0) pages · \(book.rating)" } ?? book.rating)
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func retry(_ reason: String, action: @escaping @MainActor () async -> Void) -> some View {
        VStack(alignment: .leading) {
            Text(reason)
            Button("Try again") { Task { await action() } }.disabled(loading || loadingMore)
        }
    }

    private func refresh() async {
        let id = UUID()
        generation = id
        loading = true
        loadingMore = false
        nextOffset = nil
        async let firstPage: Void = loadMembers(at: 0, generation: id)
        do {
            let result = try await PublicCatalog.originals()
            if generation == id && !Task.isCancelled {
                originals = result
                originalsFailed = false
            }
        } catch {
            if generation == id && !Task.isCancelled {
                originals = []
                originalsFailed = true
            }
        }
        await firstPage
        if generation == id { loading = false }
    }

    private func loadMembers(at offset: Int, generation id: UUID) async {
        guard generation == id, offset == 0 || (!loading && !loadingMore && nextOffset == offset) else { return }
        if offset > 0 { loadingMore = true }
        defer { if generation == id { loadingMore = false } }
        do {
            let result = try await PublicCatalog.members(offset: offset)
            guard generation == id, !Task.isCancelled else { return }
            if offset == 0 { members = [] }
            var seen = Set(members.map(\.id))
            members.append(contentsOf: result.books.filter { seen.insert($0.id).inserted })
            nextOffset = result.nextOffset
            membersFailed = false
        } catch {
            guard generation == id, !Task.isCancelled else { return }
            if offset == 0 { members = [] }
            membersFailed = true
        }
    }
}
