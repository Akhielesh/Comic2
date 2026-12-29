import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// A comic from this device pushed on My comics' stack. Codable, so the stack comes back after the app is ended (R27).
struct OnDeviceComicRoute: Codable, Hashable {
    let id: UUID
}

/// R70 and the COORD agreement of 2026-12-11: the drafts and imported PDFs already on this device, under My comics'
/// Sign in, with their local ids and saved places, each as its on-device cover (`ShelfCover`, which also offers
/// "Remove from this iPhone" from a long press or the VoiceOver action, R97). Opening one pushes the on-device reader
/// at its saved page. Every build shows, opens and removes them; only Debug builds (the prototype, R1) add New draft
/// and Import PDF. With nothing on the device a Release build shows no section at all, unless the device's comics could
/// not be read: then the section says so.
struct OnThisDeviceSection: View {
    @EnvironmentObject private var store: ComicStore
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(PresentationStack.self) private var presentations
    @State private var isOnScreen = false
    #if COMIC_STUDIO_PROTOTYPE
    @State private var choosingPDF = false
    @State private var importingPDF = false
    #endif

    var body: some View {
        if showsSection {
            VStack(alignment: .leading, spacing: 12) {
                Text(title)
                    .font(.system(.title2, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.ink)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("myComics.onThisDevice")
                #if COMIC_STUDIO_PROTOTYPE
                prototypeActions
                #endif
                LazyVGrid(columns: columns, alignment: .leading, spacing: 28) {
                    ForEach(store.comics) { comic in
                        NavigationLink(value: OnDeviceComicRoute(id: comic.id)) {
                            ShelfCover(comic: comic, pdfURL: store.pdfURL(for: comic))
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("localLibrary.comic.\(comic.id.uuidString)")
                    }
                }
            }
            .alert(title, isPresented: errorShown) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(store.errorMessage ?? "")
            }
            .holdsLinks(while: showsError, key: "myComics.error")
            .onAppear { isOnScreen = true }
            .onDisappear { isOnScreen = false }
            #if COMIC_STUDIO_PROTOTYPE
            .fileImporter(isPresented: $choosingPDF, allowedContentTypes: [.pdf]) { result in importPDF(result) }
            // The Files picker is presented from the tabs, where the shell would present a link's reader; a link that
            // arrives meanwhile opens once the picker has closed.
            .holdsLinks(while: choosingPDF, key: "myComics.importPDF")
            #endif
        }
    }

    /// Covers side by side, as many as fit; one to a row at the accessibility text sizes, so each cover and its title
    /// stay readable (R97).
    private var columns: [GridItem] {
        textSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.adaptive(minimum: 145), spacing: 20)]
    }

    /// "On this iPhone", "On this iPad" or "On this Mac".
    private var title: String {
        #if targetEnvironment(macCatalyst)
        return "On this Mac"
        #else
        return UIDevice.current.userInterfaceIdiom == .pad ? "On this iPad" : "On this iPhone"
        #endif
    }

    /// Release shows the section for the comics on the device, and also when none could be read, so the shelf's error
    /// (`ComicStore.errorMessage`) has somewhere to show instead of the comics vanishing without a word.
    private var showsSection: Bool {
        #if COMIC_STUDIO_PROTOTYPE
        return true
        #else
        return !store.comics.isEmpty || store.errorMessage != nil
        #endif
    }

    /// The shelf's error shows only while the section is on screen and no layer of the stack covers the tabs: a read
    /// that fails at launch under a restored workspace or reader, or while another tab is shown, waits until My comics
    /// is in front again, since SwiftUI would drop an alert presented meanwhile. It is a modal outside the stack, so a
    /// link that arrives while it is up opens once it has closed (R33).
    private var showsError: Bool {
        store.errorMessage != nil && isOnScreen && !presentations.showsLayers
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { showsError }, set: { if !$0 { store.errorMessage = nil } })
    }

    #if COMIC_STUDIO_PROTOTYPE
    private var prototypeActions: some View {
        VStack(alignment: .leading, spacing: 8) {
            // Side by side, each half the row, so the shelf stays near the top; stacked at the accessibility sizes.
            // Either way each label wraps in its own width instead of being cut short.
            if textSize.isAccessibilitySize {
                newDraftButton
                importButton
            } else {
                HStack(alignment: .top, spacing: 8) {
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
        Button {
            presentations.present(OnDeviceEditorLayer(comic: store.newComic()))
        } label: {
            actionLabel("New draft", systemImage: "square.and.pencil")
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("myComics.newDraft")
    }

    private var importButton: some View {
        Button { choosingPDF = true } label: { actionLabel("Import PDF", systemImage: "square.and.arrow.down") }
            .buttonStyle(.plain)
            .disabled(importingPDF)
            .accessibilityIdentifier("myComics.importPDF")
    }

    /// A plain button drawn here rather than the system's large bordered one, whose words stop growing before the
    /// largest text sizes: the words use the body style at every size and wrap within the row.
    private func actionLabel(_ title: LocalizedStringKey, systemImage: String) -> some View {
        Label {
            Text(title)
                .lineLimit(nil)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
        } icon: {
            Image(systemName: systemImage)
        }
        .font(.body.weight(.semibold))
        .foregroundStyle(DSColor.ink)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(DSColor.ink.opacity(0.08), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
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
