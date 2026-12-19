import PDFKit
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The comics on this device (R70): drafts and imported PDFs, opened at their saved place and removable in every build.
/// Creating a draft and importing a PDF are Debug-only (`COMIC_STUDIO_PROTOTYPE`, R1).
@MainActor
struct LibraryView: View {
    @EnvironmentObject private var store: ComicStore
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var search = ""
    @State private var filter = ShelfFilter.all
    #if COMIC_STUDIO_PROTOTYPE
    @State private var newDraft: Comic?
    @State private var choosingPDF = false
    @State private var importingPDF = false
    #endif

    private var visibleComics: [Comic] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return store.comics.filter { comic in
            filter.includes(comic) && (query.isEmpty
                || comic.title.localizedCaseInsensitiveContains(query)
                || comic.author.localizedCaseInsensitiveContains(query))
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    Picker("Show comics", selection: $filter) {
                        ForEach(ShelfFilter.allCases, id: \.self) { option in
                            Text(option.rawValue).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)

                    #if COMIC_STUDIO_PROTOTYPE
                    if importingPDF {
                        ProgressView("Adding PDF to the library…")
                    }
                    #endif

                    if !store.isLoaded {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .accessibilityLabel("Opening comics on this \(OnDeviceWords.deviceName)")
                    } else if visibleComics.isEmpty {
                        emptyShelf
                    } else {
                        LazyVGrid(
                            columns: [GridItem(.adaptive(minimum: textSize.isAccessibilitySize ? 260 : 145), spacing: 20)],
                            alignment: .leading,
                            spacing: 28
                        ) {
                            ForEach(visibleComics) { comic in
                                NavigationLink(value: comic.id) {
                                    ShelfCover(comic: comic, pdfURL: store.pdfURL(for: comic))
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("localLibrary.comic.\(comic.id.uuidString)")
                            }
                        }
                    }
                }
                .padding(20)
            }
            .background(StudioTheme.paper)
            .navigationTitle("On this device")
            .searchable(text: $search, prompt: "Search titles or authors")
            #if COMIC_STUDIO_PROTOTYPE
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Create comic", systemImage: "square.and.pencil") { newDraft = store.newComic() }
                        .labelStyle(.titleAndIcon)
                        .keyboardShortcut("n")
                        .accessibilityIdentifier("localLibrary.create")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { choosingPDF = true } label: {
                        Label("Import PDF", systemImage: "square.and.arrow.down")
                    }
                    .disabled(importingPDF)
                }
            }
            .comicEditor(item: $newDraft) {
                search = ""
                if filter == .pdfs { filter = .studio }
            }
            .fileImporter(isPresented: $choosingPDF, allowedContentTypes: [.pdf]) { result in
                switch result {
                case .success(let url):
                    guard !importingPDF else { return }
                    importingPDF = true
                    Task {
                        let imported = await store.importPDF(from: url)
                        if imported {
                            search = ""
                            if filter == .studio { filter = .all }
                        }
                        importingPDF = false
                    }
                case .failure(let error):
                    let nsError = error as NSError
                    if !(nsError.domain == NSCocoaErrorDomain && nsError.code == NSUserCancelledError) {
                        store.errorMessage = error.localizedDescription
                    }
                }
            }
            #endif
            .navigationDestination(for: UUID.self) { id in
                ReaderView(comicID: id)
            }
            .alert("On-device library", isPresented: Binding(
                get: { store.errorMessage != nil },
                set: { if !$0 { store.errorMessage = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(store.errorMessage ?? "")
            }
        }
    }

    @ViewBuilder private var emptyShelf: some View {
        if !search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            ContentUnavailableView.search(text: search)
        } else {
            #if COMIC_STUDIO_PROTOTYPE
            if filter == .studio {
                ContentUnavailableView(
                    "No drafts yet", systemImage: "pencil.and.outline",
                    description: Text("Choose Create comic to start your first draft.")
                )
            } else {
                ContentUnavailableView {
                    Label(filter == .pdfs ? "No imported PDFs" : "Your shelf is empty", systemImage: "books.vertical")
                } actions: {
                    Button("Import a PDF") { choosingPDF = true }
                        .buttonStyle(.bordered)
                        .disabled(importingPDF)
                }
            }
            #else
            ContentUnavailableView(
                filter.emptyTitle(on: OnDeviceWords.deviceName), systemImage: "books.vertical"
            )
            #endif
        }
    }
}

private enum ShelfFilter: String, CaseIterable {
    case all = "All"
    case studio = "Drafts"
    case pdfs = "PDFs"

    func includes(_ comic: Comic) -> Bool {
        switch self {
        case .all: true
        case .studio: !comic.isImported
        case .pdfs: comic.isImported
        }
    }

    func emptyTitle(on device: String) -> String {
        switch self {
        case .all: "No comics on this \(device)"
        case .studio: "No drafts on this \(device)"
        case .pdfs: "No PDFs on this \(device)"
        }
    }
}

/// Words that name this device in the on-device screens: "iPhone", "iPad" or "Mac", as in "Remove from this iPhone".
enum OnDeviceWords {
    @MainActor static var deviceName: String {
        let process = ProcessInfo.processInfo
        if process.isMacCatalystApp || process.isiOSAppOnMac { return "Mac" }
        return UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"
    }
}

/// A comic's cover on an on-device shelf, with its title, author and page count. A long press, or the VoiceOver
/// action, offers "Remove from this iPhone"; a destructive confirmation comes first, because nothing else holds a copy
/// (bug 10). Every build has it, wherever the cover is shown; the store comes from the environment.
@MainActor
struct ShelfCover: View {
    let comic: Comic
    let pdfURL: URL?
    @EnvironmentObject private var store: ComicStore
    @State private var thumbnail: UIImage?
    @State private var confirmingRemoval = false
    @State private var removalFailure: String?

    init(comic: Comic, pdfURL: URL?) {
        self.comic = comic
        self.pdfURL = pdfURL
    }

    private var coverPanel: ComicPanel? { comic.pages.first?.panels.first }
    private var pageDescription: String {
        comic.pageCount == 1 ? "1 page" : "\(comic.pageCount) pages"
    }
    private var removeTitle: String { "Remove from this \(OnDeviceWords.deviceName)" }
    private var removeQuestion: String { "Remove “\(comic.title)” from this \(OnDeviceWords.deviceName)?" }
    private var removeMessage: String {
        comic.isImported
            ? "This deletes the app’s copy of the PDF. The file you imported it from isn’t changed."
            : "This draft is kept only on this \(OnDeviceWords.deviceName), so it can’t be brought back."
    }
    private var spokenLabel: String {
        [comic.title, comic.author, pageDescription].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    var body: some View {
        card
            .contentShape(Rectangle())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(spokenLabel))
            .accessibilityAction(named: Text(removeTitle)) { confirmingRemoval = true }
            .contextMenu {
                Button(role: .destructive) {
                    confirmingRemoval = true
                } label: {
                    Label(removeTitle, systemImage: "trash")
                }
            }
            .confirmationDialog(Text(removeQuestion), isPresented: $confirmingRemoval, titleVisibility: .visible) {
                Button("Remove", role: .destructive) { remove() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(removeMessage)
            }
            .alert(Text("Couldn’t remove this comic"), isPresented: failureShown) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(removalFailure ?? "")
            }
            .task(id: pdfURL) { await loadThumbnail() }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 8) {
            Rectangle()
                .fill(StudioTheme.ink.opacity(0.08))
                .aspectRatio(0.77, contentMode: .fit)
                .overlay {
                    GeometryReader { bounds in
                        coverImage
                            .frame(width: bounds.size.width, height: bounds.size.height)
                            .clipped()
                    }
                }
                .overlay(alignment: .bottomLeading) {
                    if !comic.isImported || thumbnail == nil {
                        Text(comic.title)
                            .font(.system(.title2, design: .serif, weight: .black))
                            .foregroundStyle(StudioTheme.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .lineLimit(3)
                            .padding(10)
                            .background(StudioTheme.paper)
                            .overlay(alignment: .top) { Rectangle().fill(StudioTheme.ink).frame(height: 2) }
                    }
                }
                .overlay { Rectangle().strokeBorder(StudioTheme.ink, lineWidth: 2) }
                .shadow(color: StudioTheme.ink.opacity(0.18), radius: 0, x: 3, y: 3)

            if comic.isImported && thumbnail != nil {
                Text(comic.title).font(.headline).lineLimit(2)
            }
            if !comic.author.isEmpty {
                Text(comic.author).font(.subheadline.weight(.semibold)).lineLimit(2)
            }
            Text(pageDescription)
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
        }
        .foregroundStyle(StudioTheme.ink)
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private var failureShown: Binding<Bool> {
        Binding(get: { removalFailure != nil }, set: { if !$0 { removalFailure = nil } })
    }

    private func remove() {
        do {
            try store.remove(comic.id)
        } catch {
            removalFailure = error.localizedDescription
        }
    }

    private func loadThumbnail() async {
        guard let pdfURL else {
            thumbnail = nil
            return
        }
        let cover = await Task.detached(priority: .utility) {
            PDFDocument(url: pdfURL)?.page(at: 0)?.thumbnail(of: CGSize(width: 420, height: 560), for: .cropBox)
        }.value
        if !Task.isCancelled { thumbnail = cover }
    }

    @ViewBuilder private var coverImage: some View {
        if comic.isImported {
            if let thumbnail {
                Image(uiImage: thumbnail).resizable().scaledToFit()
            } else {
                Image(systemName: "doc.richtext").font(.largeTitle)
            }
        } else if let data = coverPanel?.imageData, let image = UIImage(data: data) {
            Image(uiImage: image).resizable().scaledToFill()
        } else {
            PanelArt(artwork: coverPanel?.artwork ?? 0, palette: comic.palette)
        }
    }
}

/// A comic from this device, opened at its saved place. Every build reads drafts and imported PDFs; Debug builds also
/// offer Export PDF and Edit for drafts (R1).
@MainActor
struct ReaderView: View {
    let comicID: UUID
    @EnvironmentObject private var store: ComicStore
    #if COMIC_STUDIO_PROTOTYPE
    @State private var editing: Comic?
    #endif
    @State private var usesSpreads = false
    @State private var jumping = false
    @State private var pageNumber = ""
    @State private var pdf: PDFDocument?
    @State private var checkedPDF = false

    init(comicID: UUID) {
        self.comicID = comicID
    }

    private var isEditing: Bool {
        #if COMIC_STUDIO_PROTOTYPE
        return editing != nil
        #else
        return false
        #endif
    }

    var body: some View {
        if let comic = store.comics.first(where: { $0.id == comicID }) {
            let count = comic.pageCount
            let current = comic.clampedPage(comic.lastReadPage)
            let navigation = ComicSpreadPagination(current: current, count: count,
                                                   usesSpreads: usesSpreads && !comic.isImported)
            Group {
                if comic.isImported {
                    if let pdf {
                        PDFReader(document: pdf, index: current) { page in
                            if page != current { store.markRead(comicID, page: page) }
                        }
                    } else if checkedPDF {
                        ContentUnavailableView("PDF unavailable", systemImage: "doc",
                                               description: Text(pdfUnavailableDescription))
                    } else {
                        ProgressView("Opening PDF")
                    }
                } else if comic.pages.indices.contains(current) {
                    AdaptiveComicPage(pages: comic.pages, palette: comic.palette, current: current,
                                      onSelectPage: { store.markRead(comicID, page: $0) },
                                      onSpreadModeChange: { usesSpreads = $0 })
                        .simultaneousGesture(DragGesture(minimumDistance: 32).onEnded { drag in
                            let dx = drag.translation.width
                            guard abs(dx) >= 48, abs(dx) > abs(drag.translation.height) * 1.5 else { return }
                            go(to: dx < 0 ? navigation.next : navigation.previous)
                        })
                } else {
                    ContentUnavailableView("No pages yet", systemImage: "book",
                                           description: Text(noPagesDescription))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(StudioTheme.paper)
            .foldPageTurning(page: current, canAdvance: navigation.next != nil,
                             isReading: !isEditing && !jumping && (!comic.isImported || pdf != nil)) {
                go(to: navigation.next)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if count > 0 && (!comic.isImported || pdf != nil) {
                    pageControls(current: current, count: count, navigation: navigation)
                }
            }
            .navigationTitle(comic.title)
            .navigationBarTitleDisplayMode(.inline)
            #if COMIC_STUDIO_PROTOTYPE
            .toolbar {
                if !comic.isImported {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        ComicExportButton(comic: comic)
                        Button("Edit", systemImage: "pencil") { editing = comic }
                            .accessibilityIdentifier("localReader.edit")
                    }
                }
            }
            .comicEditor(item: $editing)
            #endif
            .task(id: comic.pdfFilename) {
                guard comic.isImported, let url = store.pdfURL(for: comic) else {
                    checkedPDF = true
                    return
                }
                pdf = PDFDocument(url: url)
                checkedPDF = true
            }
            .alert("Go to page", isPresented: $jumping) {
                TextField("Page number", text: $pageNumber).keyboardType(.numberPad)
                Button("Cancel", role: .cancel) {}
                Button("Go") {
                    if let number = Int(pageNumber), (1...max(1, count)).contains(number) {
                        store.markRead(comicID, page: number - 1)
                    }
                }
                .disabled(!((1...max(1, count)).contains(Int(pageNumber) ?? 0)))
            } message: {
                Text("Enter a page from 1 to \(count).")
            }
        } else {
            ContentUnavailableView("Comic unavailable", systemImage: "books.vertical")
        }
    }

    private var pdfUnavailableDescription: String {
        #if COMIC_STUDIO_PROTOTYPE
        return "Import the original PDF from Files to read it again."
        #else
        return "This PDF is no longer on this \(OnDeviceWords.deviceName)."
        #endif
    }

    private var noPagesDescription: String {
        #if COMIC_STUDIO_PROTOTYPE
        return "Open the Studio editor to add the first page."
        #else
        return "This draft has no pages to read."
        #endif
    }

    private func go(to destination: Int?) {
        if let destination { store.markRead(comicID, page: destination) }
    }

    private func pageControls(current: Int, count: Int, navigation: ComicSpreadPagination) -> some View {
        HStack {
            Button { go(to: navigation.previous) } label: {
                Image(systemName: "chevron.left").frame(minWidth: 44, minHeight: 44)
            }
            .keyboardShortcut(.leftArrow, modifiers: [])
            .disabled(navigation.previous == nil)
            .accessibilityLabel("Previous page")
            Spacer()
            Button {
                pageNumber = String(current + 1)
                jumping = true
            } label: {
                Text("Page \(current + 1) of \(count)")
                    .font(.subheadline.weight(.semibold).monospacedDigit())
                    .frame(minHeight: 44)
            }
            .accessibilityHint("Choose a page number")
            Spacer()
            Button { go(to: navigation.next) } label: {
                Image(systemName: "chevron.right").frame(minWidth: 44, minHeight: 44)
            }
            .keyboardShortcut(.rightArrow, modifiers: [])
            .disabled(navigation.next == nil)
            .accessibilityLabel("Next page")
        }
        .padding(.horizontal)
        .background(.bar)
    }
}

private struct PDFReader: UIViewRepresentable {
    let document: PDFDocument
    let index: Int
    let onPageChange: (Int) -> Void

    @MainActor
    final class Coordinator: NSObject {
        var onPageChange: (Int) -> Void
        var updating = false

        init(onPageChange: @escaping (Int) -> Void) {
            self.onPageChange = onPageChange
        }

        @objc func changed(_ notification: Notification) {
            guard !updating, let view = notification.object as? PDFView,
                  let document = view.document, let page = view.currentPage else { return }
            let index = document.index(for: page)
            if index >= 0 && index < document.pageCount { onPageChange(index) }
        }

        deinit { NotificationCenter.default.removeObserver(self) }
    }

    func makeCoordinator() -> Coordinator { Coordinator(onPageChange: onPageChange) }

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.displayMode = .singlePage
        view.displayDirection = .horizontal
        view.autoScales = true
        view.usePageViewController(true, withViewOptions: nil)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.changed(_:)),
                                               name: .PDFViewPageChanged, object: view)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        context.coordinator.onPageChange = onPageChange
        context.coordinator.updating = true
        defer { context.coordinator.updating = false }
        if view.document !== document {
            view.document = document
            view.autoScales = true
        }
        if let page = document.page(at: index), view.currentPage !== page { view.go(to: page) }
    }
}
