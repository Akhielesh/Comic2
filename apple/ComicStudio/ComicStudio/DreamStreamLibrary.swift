import SwiftUI
import UIKit

@MainActor
struct DreamStreamLibrary: View {
    let onOpen: (URL) -> Void
    let onPaste: () -> Void
    let onCreate: () -> Void
    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .largeTitle) private var mastheadSize: CGFloat = 58
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.shellScrollToTopRequests) private var scrollToTopRequests
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var originals: [LibraryBook] = []
    @State private var members: [LibraryBook] = []
    @State private var nextOffset: Int?
    @State private var loading = true
    @State private var loadingMore = false
    @State private var originalsFailed = false
    @State private var membersFailed = false
    @State private var generation = UUID()
    @State private var wasBackgrounded = false

    private var paper: Color {
        colorScheme == .dark ? Color(red: 0.10, green: 0.11, blue: 0.10) : Color(red: 0.98, green: 0.97, blue: 0.94)
    }

    private var ink: Color {
        colorScheme == .dark ? Color(red: 0.97, green: 0.95, blue: 0.88) : Color(red: 0.12, green: 0.13, blue: 0.11)
    }

    private var accent: Color {
        colorScheme == .dark ? Color(red: 0.99, green: 0.69, blue: 0.51) : Color(red: 0.59, green: 0.22, blue: 0.12)
    }

    /// The Library is the root of the shell's Library stack, which owns the navigation stack and keeps its path.
    var body: some View {
        GeometryReader { geometry in
            let margin: CGFloat = geometry.size.width >= 650 ? 32 : 18
            let width = max(0, min(960, geometry.size.width - 2 * margin))
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        masthead
                            .id(Self.top)
                        catalog(width: width)
                    }
                    .frame(width: width, alignment: .leading)
                    .padding(.bottom, 24)
                    .frame(maxWidth: .infinity)
                }
                .refreshable { await refresh() }
                // R21: tapping the Library tab while it shows its root scrolls back to the masthead.
                .onChange(of: scrollToTopRequests) { _, _ in
                    withAnimation(reduceMotion ? nil : .default) {
                        proxy.scrollTo(Self.top, anchor: .top)
                    }
                }
            }
        }
        .background(paper.ignoresSafeArea())
        .foregroundStyle(ink)
        .tint(accent)
        .navigationTitle("Library")
        .toolbar(.hidden, for: .navigationBar)
        .task { await refresh() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { wasBackgrounded = true }
            if phase == .active && wasBackgrounded {
                wasBackgrounded = false
                Task { await refresh() }
            }
        }
    }

    private static let top = "library.top"

    private var masthead: some View {
        VStack(alignment: .leading, spacing: 3) {
            if typeSize.isAccessibilitySize {
                // Beside two 44-point buttons the name had room for a few letters a line and broke inside its words;
                // at the accessibility sizes it takes its own line under them.
                HStack(spacing: 8) {
                    brandMark
                    Spacer(minLength: 4)
                    openSharedButton
                    AccountAvatarButton()
                }
                brandName
            } else {
                HStack(spacing: 8) {
                    brandMark
                    brandName
                    Spacer(minLength: 4)
                    openSharedButton
                    AccountAvatarButton()
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    libraryTitle.fixedSize(horizontal: true, vertical: false)
                    Spacer(minLength: 0)
                    createComicButton.fixedSize(horizontal: true, vertical: false)
                }
                VStack(alignment: .leading, spacing: 4) {
                    libraryTitle
                    createComicButton
                }
            }
            Rectangle().fill(ink).frame(height: 2).padding(.top, 7)
        }
    }

    private var brandMark: some View {
        Image(systemName: "books.vertical.fill")
            .foregroundStyle(accent)
            .accessibilityHidden(true)
    }

    private var brandName: some View {
        Text("DreamStream Comic Studio")
            .font(.subheadline.weight(.bold))
    }

    private var openSharedButton: some View {
        // ⌘⇧O is declared once, in AppCommands (R26).
        Button(action: onPaste) {
            // A plain button takes taps only where its label draws (here the glyph); the content shape makes the whole
            // 44-point square the target, as the account button beside it does.
            Image(systemName: "link")
                .font(.headline)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open shared link")
        .accessibilityInputLabels(["Open shared link", "Open link", "Link"])
        .accessibilityIdentifier("library.toolbar.openShared")
    }

    private var libraryTitle: some View {
        Text("Library")
            .font(.system(size: mastheadSize, weight: .black, design: .serif))
            .tracking(-2)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
    }

    private var createComicButton: some View {
        Button(action: onCreate) {
            Label("Create comic", systemImage: "square.and.pencil")
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .overlay { RoundedRectangle(cornerRadius: 5).stroke(ink.opacity(0.42), lineWidth: 1) }
                // The outline is only a stroke: without this, only the words and the icon would take a tap.
                .contentShape(RoundedRectangle(cornerRadius: 5))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("library.create")
    }

    @ViewBuilder private func catalog(width: CGFloat) -> some View {
        if loading && originals.isEmpty && members.isEmpty {
            ProgressView("Loading comics…")
                .frame(maxWidth: .infinity, minHeight: 120)
        } else {
            if let first = originals.first {
                featured(first, width: width)
                if originals.count > 1 {
                    shelf("Studio Originals", books: originals.dropFirst(), width: width)
                }
            }
            if originalsFailed { retry("Studio Originals couldn’t load.") { await refresh() } }
            if !members.isEmpty { shelf("Community comics", books: members[...], width: width) }
            if membersFailed {
                retry("Community comics couldn’t load.") {
                    if let offset = nextOffset { await loadMembers(at: offset, generation: generation) }
                    else { await refresh() }
                }
            } else if let offset = nextOffset {
                Button(loadingMore ? "Loading comics…" : "Load more comics") {
                    Task { await loadMembers(at: offset, generation: generation) }
                }
                .buttonStyle(.bordered)
                .disabled(loadingMore || loading)
                .frame(maxWidth: .infinity)
            }
            if originals.isEmpty && members.isEmpty && !originalsFailed && !membersFailed && nextOffset == nil {
                ContentUnavailableView("No published comics yet", systemImage: "books.vertical")
            }
        }
    }

    private func featured(_ book: LibraryBook, width: CGFloat) -> some View {
        let vertical = typeSize >= .xxxLarge || width < 290
        let coverWidth = min(vertical ? 220 : 250, width * (vertical ? 0.66 : 0.37))
        let layout = vertical
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 18))
            : AnyLayout(HStackLayout(alignment: .center, spacing: width >= 600 ? 32 : 16))

        return layout {
            LibraryJacket(book: book)
                .frame(width: coverWidth)
                .shadow(color: .black.opacity(0.30), radius: 5, x: 0, y: 4)
            VStack(alignment: .leading, spacing: 8) {
                Text("Featured original")
                    .font(.caption.weight(.bold)).textCase(.uppercase).tracking(1.2)
                    .foregroundStyle(Color(red: 0.89, green: 0.76, blue: 0.56))
                Text(book.title)
                    .font(.system(width >= 650 ? .largeTitle : .title2, design: .serif, weight: .bold))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(metadata(book)).font(.caption.weight(.semibold))
                    .fixedSize(horizontal: false, vertical: true)
                if !book.summary.isEmpty {
                    Text(book.summary)
                        .font(.subheadline)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : (width >= 600 ? 5 : 2))
                        .foregroundStyle(.white.opacity(0.84))
                }
                Button { onOpen(book.link) } label: {
                    HStack(spacing: 8) {
                        Text("Read comic")
                        Image(systemName: "arrow.right").accessibilityHidden(true)
                    }
                    .font(.subheadline.bold()).padding(.horizontal, 12).frame(minHeight: 44)
                    .foregroundStyle(Color(red: 0.12, green: 0.15, blue: 0.13))
                    .background(Color(red: 0.98, green: 0.94, blue: 0.83), in: RoundedRectangle(cornerRadius: 4))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Read \(book.title)")
                .accessibilityIdentifier("library.featured")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(width >= 650 ? 24 : 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(.white)
        .background(Color(red: 0.13, green: 0.20, blue: 0.18), in: RoundedRectangle(cornerRadius: 7))
    }

    private func shelf(_ title: String, books: ArraySlice<LibraryBook>, width: CGFloat) -> some View {
        let gap: CGFloat = 16
        let minimum: CGFloat = width < 500 ? 130 : 165
        let count = typeSize.isAccessibilitySize ? 1 : max(1, Int((width + gap) / (minimum + gap)))
        let columns = Array(repeating: GridItem(.flexible(), spacing: gap, alignment: .topLeading), count: count)

        return VStack(alignment: .leading, spacing: 14) {
            Text(title)
                .font(.system(.title2, design: .serif, weight: .bold))
                .accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: columns, alignment: .leading, spacing: 22) {
                ForEach(books) { book in
                    Button { onOpen(book.link) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            LibraryJacket(book: book).padding(.bottom, 3)
                            Text(book.title)
                                .font(.system(.headline, design: .serif, weight: .bold))
                                .fixedSize(horizontal: false, vertical: true)
                            Text(metadata(book)).font(.caption.weight(.semibold)).foregroundStyle(accent)
                                .fixedSize(horizontal: false, vertical: true)
                            if !book.summary.isEmpty {
                                Text(book.summary).font(.subheadline)
                                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                                    .foregroundStyle(ink.opacity(0.76))
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func metadata(_ book: LibraryBook) -> String {
        let rating = "Rated " + book.rating
        guard let count = book.pages else { return rating }
        return "\(count) \(count == 1 ? "page" : "pages") · " + rating
    }

    private func retry(_ reason: String, action: @escaping @MainActor () async -> Void) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(reason).font(.headline)
            Button("Try again") { Task { await action() } }
                .frame(minHeight: 44)
                .disabled(loading || loadingMore)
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
            let result = try await PublicCatalog.originals(transport: AppTransport.shared)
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
            let result = try await PublicCatalog.members(offset: offset, transport: AppTransport.shared)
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

/// Keep the artist’s full cover visible, including lettering on landscape jackets.
private struct LibraryJacket: View {
    let book: LibraryBook

    private var cloth: Color {
        let colors: [Color] = [
            Color(red: 0.28, green: 0.20, blue: 0.31),
            Color(red: 0.16, green: 0.30, blue: 0.32),
            Color(red: 0.49, green: 0.23, blue: 0.15),
            Color(red: 0.19, green: 0.26, blue: 0.40),
            Color(red: 0.34, green: 0.31, blue: 0.17)
        ]
        let index = book.id.utf8.reduce(0) { ($0 + Int($1)) % colors.count }
        return colors[index]
    }

    var body: some View {
        Rectangle().fill(cloth)
            .aspectRatio(4.0 / 5.0, contentMode: .fit)
            .overlay {
                if book.id.hasPrefix("DSOriginal"), let art = UIImage(named: "Cover-" + book.id) {
                    Image(uiImage: art).resizable().scaledToFit()
                } else if let url = book.cover {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFit() }
                        else { typeJacket }
                    }
                } else {
                    typeJacket
                }
            }
            .clipped()
            .overlay { Rectangle().strokeBorder(.black.opacity(0.24), lineWidth: 1) }
            .accessibilityHidden(true)
    }

    private var typeJacket: some View {
        GeometryReader { geometry in
            let width = geometry.size.width
            ZStack(alignment: .topLeading) {
                Circle()
                    .stroke(.white.opacity(0.20), lineWidth: width * 0.13)
                    .frame(width: width * 0.86)
                    .position(x: width * 0.90, y: geometry.size.height * 0.82)
                VStack(alignment: .leading, spacing: width * 0.05) {
                    Rectangle().fill(.white.opacity(0.70)).frame(height: 2)
                    Text(book.title)
                        .font(.system(size: width * 0.16, weight: .black, design: .serif))
                        .foregroundStyle(.white)
                        .minimumScaleFactor(0.5)
                        .lineLimit(7)
                    Spacer(minLength: 0)
                }
                .padding(width * 0.09)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }
}
