import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// A comic from this device pushed on My comics' stack. Codable, so the stack comes back after the app is ended (R27).
struct OnDeviceComicRoute: Codable, Hashable {
    let id: UUID
}

/// R70 and the COORD agreement of 2026-12-11: the drafts and imported PDFs already on this device, under My comics'
/// Sign in, with their local ids and saved places. Opening one pushes the on-device reader at its saved page. Every
/// build shows and opens them; only Debug builds (the prototype, R1) add New draft and Import PDF. With nothing on the
/// device a Release build shows no section at all.
struct OnThisDeviceSection: View {
    @EnvironmentObject private var store: ComicStore
    #if COMIC_STUDIO_PROTOTYPE
    @Environment(PresentationStack.self) private var presentations
    @State private var choosingPDF = false
    @State private var importingPDF = false
    #endif

    var body: some View {
        if showsSection {
            VStack(alignment: .leading, spacing: 12) {
                Text(title)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(DSColor.ink)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("myComics.onThisDevice")
                #if COMIC_STUDIO_PROTOTYPE
                prototypeActions
                #endif
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(store.comics) { comic in
                        NavigationLink(value: OnDeviceComicRoute(id: comic.id)) {
                            OnDeviceRow(comic: comic)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("localLibrary.comic.\(comic.id.uuidString)")
                        Divider()
                    }
                }
            }
            .alert(title, isPresented: errorShown) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(store.errorMessage ?? "")
            }
            #if COMIC_STUDIO_PROTOTYPE
            .fileImporter(isPresented: $choosingPDF, allowedContentTypes: [.pdf]) { result in importPDF(result) }
            #endif
        }
    }

    /// "On this iPhone", "On this iPad" or "On this Mac".
    private var title: String {
        #if targetEnvironment(macCatalyst)
        return "On this Mac"
        #else
        return UIDevice.current.userInterfaceIdiom == .pad ? "On this iPad" : "On this iPhone"
        #endif
    }

    private var showsSection: Bool {
        #if COMIC_STUDIO_PROTOTYPE
        return true
        #else
        return !store.comics.isEmpty
        #endif
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.errorMessage != nil }, set: { if !$0 { store.errorMessage = nil } })
    }

    #if COMIC_STUDIO_PROTOTYPE
    private var prototypeActions: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    newDraftButton
                    importButton
                }
                VStack(alignment: .leading, spacing: 8) {
                    newDraftButton
                    importButton
                }
            }
            if importingPDF {
                ProgressView("Adding the PDF…")
            }
        }
    }

    private var newDraftButton: some View {
        Button("New draft", systemImage: "square.and.pencil") {
            presentations.present(OnDeviceEditorLayer(comic: store.newComic()))
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .tint(DSColor.ink)
        .accessibilityIdentifier("myComics.newDraft")
    }

    private var importButton: some View {
        Button("Import PDF", systemImage: "square.and.arrow.down") { choosingPDF = true }
            .buttonStyle(.bordered)
            .controlSize(.large)
            .tint(DSColor.ink)
            .disabled(importingPDF)
            .accessibilityIdentifier("myComics.importPDF")
    }

    private func importPDF(_ result: Result<URL, Error>) {
        switch result {
        case .success(let url):
            guard !importingPDF else { return }
            importingPDF = true
            Task {
                _ = await store.importPDF(from: url)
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
}

/// One comic on this device: a symbol for a draft or a PDF, the title, and the author and page count. VoiceOver reads
/// it as one element ("Paper Harbor, Me, 3 pages").
private struct OnDeviceRow: View {
    let comic: Comic

    private var pages: String {
        comic.pageCount == 1 ? "1 page" : "\(comic.pageCount) pages"
    }

    private var facts: String {
        [comic.author, pages].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: comic.isImported ? "doc.richtext" : "book.closed")
                .font(.title3)
                .foregroundStyle(DSColor.ink)
                .frame(width: 44, height: 44)
                .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                Text(comic.title)
                    .font(.headline)
                    .foregroundStyle(DSColor.ink)
                Text(facts)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.forward")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(DSColor.muted)
        }
        .padding(.vertical, 10)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([comic.title, comic.author, pages].filter { !$0.isEmpty }.joined(separator: ", "))
    }
}

#if COMIC_STUDIO_PROTOTYPE
/// A new on-device draft in the editor (Debug only), presented through the stack, so a link that arrives meanwhile
/// waits instead of colliding with it (app-map bug 15) and never discards unsaved work. The editor asks before it
/// discards changes from its own Close, so ⌘W and Escape leave it alone.
struct OnDeviceEditorLayer: Presentable {
    let comic: Comic

    var style: PresentationStyle { UIDevice.current.userInterfaceIdiom == .phone ? .largeSheet : .cover }
    var linkPolicy: PresentationLinkPolicy { .hold }
    var closesOnCommand: Bool { false }

    func makeContent() -> some View {
        EditorView(comic: comic)
    }
}
#endif
