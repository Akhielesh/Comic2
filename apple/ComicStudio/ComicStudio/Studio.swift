import SwiftUI
import PhotosUI
import ImageIO
import UIKit

@MainActor
struct StudioView: View {
    @EnvironmentObject private var store: ComicStore
    @State private var editing: Comic?

    private var works: [Comic] {
        store.comics.filter { !$0.isImported }.sorted { $0.updatedAt > $1.updatedAt }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    Button {
                        editing = store.newComic()
                    } label: {
                        HStack {
                            Label("Create a comic", systemImage: "pencil.and.outline")
                                .font(.headline)
                            Spacer()
                            Image(systemName: "plus")
                        }
                        .foregroundStyle(.white)
                        .padding()
                        .background(StudioTheme.ink, in: RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)

                    VStack(alignment: .leading, spacing: 0) {
                        Text("Your comics")
                            .font(.title2.bold())
                            .accessibilityAddTraits(.isHeader)
                            .padding(.bottom, 10)
                        if works.isEmpty {
                            Text("The comics you create will appear here.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(works) { comic in
                            Button {
                                editing = comic
                            } label: {
                                HStack(spacing: 14) {
                                    thumbnail(for: comic)
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(comic.title)
                                            .font(.headline)
                                        Text(comic.pages.count == 1 ? "1 page" : "\(comic.pages.count) pages")
                                            .font(.subheadline)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: "pencil")
                                        .foregroundStyle(StudioTheme.accent)
                                        .accessibilityHidden(true)
                                }
                                .padding(.vertical, 12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityHint("Opens the comic in the editor")
                            Divider()
                        }
                    }
                }
                .padding()
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .background(StudioTheme.paper)
            .foregroundStyle(StudioTheme.ink)
            .navigationTitle("Studio")
            .comicEditor(item: $editing)
        }
    }

    private func thumbnail(for comic: Comic) -> some View {
        let panel = comic.pages.first?.panels.first
        return Group {
            if let data = panel?.imageData, let image = UIImage(data: data) {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                PanelArt(artwork: panel?.artwork ?? 0, palette: comic.palette)
            }
        }
        .frame(width: 66, height: 80)
        .clipped()
        .overlay(Rectangle().strokeBorder(StudioTheme.ink, lineWidth: 1))
        .accessibilityHidden(true)
    }
}

extension View {
    @MainActor @ViewBuilder
    func comicEditor(item: Binding<Comic?>, onSave: @escaping () -> Void = {}) -> some View {
        if UIDevice.current.userInterfaceIdiom == .phone {
            sheet(item: item) { comic in EditorView(comic: comic, onSave: onSave) }
        } else {
            fullScreenCover(item: item) { comic in EditorView(comic: comic, onSave: onSave) }
        }
    }
}

@MainActor
struct EditorView: View {
    @EnvironmentObject private var store: ComicStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    private let original: Comic
    private let onSave: () -> Void
    @State private var draft: Comic
    @State private var selectedPage: UUID?
    @State private var selectedPanel: UUID?
    @State private var pendingAction: EditorAction?
    @State private var saveError: String?
    @State private var loadingPhotos: Set<UUID> = []

    init(comic: Comic, onSave: @escaping () -> Void = {}) {
        original = comic
        self.onSave = onSave
        _draft = State(initialValue: comic)
        _selectedPage = State(initialValue: comic.pages.first?.id)
        _selectedPanel = State(initialValue: comic.pages.first?.panels.first?.id)
    }

    private var pageIndex: Int? {
        draft.pages.firstIndex { $0.id == selectedPage }
    }

    private func panelIndex(on page: Int) -> Int? {
        draft.pages[page].panels.firstIndex { $0.id == selectedPanel }
    }

    var body: some View {
        NavigationStack {
            GeometryReader { geometry in
                let wide = geometry.size.width >= 760
                    && horizontalSizeClass == .regular
                    && !dynamicTypeSize.isAccessibilitySize
                    && pageIndex != nil
                HStack(spacing: 0) {
                    editorForm(inlinePreview: !wide)
                        .frame(width: wide ? min(500, geometry.size.width * 0.48) : nil)
                    if wide, let page = pageIndex {
                        Divider()
                        ScrollView {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("Page \(page + 1) preview")
                                    .font(.headline)
                                    .accessibilityAddTraits(.isHeader)
                                ComicPageView(page: draft.pages[page], palette: draft.palette)
                            }
                            .frame(maxWidth: 620)
                            .padding()
                            .frame(maxWidth: .infinity)
                        }
                        .id(draft.pages[page].id)
                    }
                }
            }
            .background(StudioTheme.paper)
            .navigationTitle("Comic editor")
            .navigationBarTitleDisplayMode(.inline)
            .interactiveDismissDisabled(draft != original || !loadingPhotos.isEmpty)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") {
                        if draft != original || !loadingPhotos.isEmpty {
                            pendingAction = .discard
                        } else {
                            dismiss()
                        }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save)
                        .disabled(draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !loadingPhotos.isEmpty)
                        .accessibilityIdentifier("localEditor.save")
                }
            }
            .confirmationDialog(pendingAction?.question ?? "",
                                isPresented: Binding(get: { pendingAction != nil }, set: { if !$0 { pendingAction = nil } }),
                                titleVisibility: .visible, presenting: pendingAction) { action in
                Button(action.buttonTitle, role: .destructive) { perform(action) }
                Button("Cancel", role: .cancel) {}
            }
            .alert("Couldn’t save comic", isPresented: Binding(get: { saveError != nil }, set: { if !$0 { saveError = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(saveError ?? "")
            }
        }
    }

    private func editorForm(inlinePreview: Bool) -> some View {
        Form {
            Section("Comic details") {
                TextField("Title", text: $draft.title)
                    .accessibilityLabel("Comic title")
                    .accessibilityIdentifier("localEditor.title")
                TextField("Author", text: $draft.author)
                    .accessibilityLabel("Comic author")
                Picker("Color palette", selection: $draft.palette) {
                    Text("Vermilion").tag(0)
                    Text("Blue").tag(1)
                    Text("Ochre").tag(2)
                }
            }
            Section("Pages") {
                if let page = pageIndex {
                    pageControls(at: page)
                } else {
                    Button("Add page", systemImage: "plus", action: addPage)
                }
            }
            if let page = pageIndex {
                Section("Panels") {
                    panelControls(on: page)
                }
                if let panel = panelIndex(on: page) {
                    let pageID = draft.pages[page].id
                    let current = draft.pages[page].panels[panel]
                    Section("Panel \(panel + 1)") {
                        if inlinePreview {
                            PanelView(panel: current, palette: draft.palette)
                                .padding(.vertical, 4)
                        }
                        TextField("Caption", text: Binding(get: { current.caption }, set: { caption in
                            editPanel(current.id, on: pageID) { $0.caption = caption }
                        }), axis: .vertical)
                            .lineLimit(2...8)
                            .accessibilityLabel("Panel caption")
                            .accessibilityIdentifier("localEditor.caption")
                        ArtworkPicker(panel: current, palette: draft.palette) { artwork in
                            editPanel(current.id, on: pageID) { item in
                                item.artwork = artwork
                                item.imageData = nil
                            }
                        } onPhoto: { data in
                            editPanel(current.id, on: pageID) { $0.imageData = data }
                        } onLoading: { loading in
                            if loading {
                                loadingPhotos.insert(current.id)
                            } else {
                                loadingPhotos.remove(current.id)
                            }
                        }
                    }
                    .id(current.id)
                }
                if inlinePreview {
                    Section {
                        DisclosureGroup("Page \(page + 1) preview") {
                            ComicPageView(page: draft.pages[page], palette: draft.palette)
                        }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
    }

    private func pageControls(at page: Int) -> some View {
        let pageID = draft.pages[page].id
        return HStack {
            Picker("Page", selection: Binding(get: { pageID }, set: { id in
                selectedPage = id
                selectedPanel = draft.pages.first { $0.id == id }?.panels.first?.id
            })) {
                ForEach(Array(draft.pages.enumerated()), id: \.element.id) { index, item in
                    Text("\(index + 1) of \(draft.pages.count)").tag(item.id)
                }
            }
            .pickerStyle(.menu)
            Menu {
                Button("Add page", systemImage: "plus", action: addPage)
                if draft.pages.count > 1 {
                    Button("Delete page", systemImage: "trash", role: .destructive) { pendingAction = .deletePage }
                }
            } label: {
                Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
            }
            .accessibilityLabel("Page actions")
        }
    }

    @ViewBuilder private func panelControls(on page: Int) -> some View {
        let panels = draft.pages[page].panels
        if let index = panelIndex(on: page) {
            HStack {
                Picker("Panel", selection: Binding(get: { panels[index].id }, set: { selectedPanel = $0 })) {
                    ForEach(Array(panels.enumerated()), id: \.element.id) { offset, item in
                        Text("\(offset + 1) of \(panels.count)").tag(item.id)
                    }
                }
                .pickerStyle(.menu)
                Menu {
                    Button("Add panel", systemImage: "plus") { addPanel(to: page) }
                    if panels.count > 1 {
                        Button("Delete panel", systemImage: "trash", role: .destructive) { pendingAction = .deletePanel }
                    }
                } label: {
                    Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
                }
                .accessibilityLabel("Panel actions")
            }
        } else {
            Button("Add panel", systemImage: "plus") { addPanel(to: page) }
        }
    }

    private func addPage() {
        let panel = ComicPanel()
        let page = ComicPage(panels: [panel])
        draft.pages.append(page)
        selectedPage = page.id
        selectedPanel = panel.id
    }

    private func addPanel(to page: Int) {
        let panel = ComicPanel(artwork: draft.pages[page].panels.count % 4)
        draft.pages[page].panels.append(panel)
        selectedPanel = panel.id
    }

    private func perform(_ action: EditorAction) {
        switch action {
        case .discard:
            dismiss()
        case .deletePage:
            guard let page = pageIndex, draft.pages.count > 1 else { return }
            draft.pages.remove(at: page)
            let next = draft.pages[min(page, draft.pages.count - 1)]
            selectedPage = next.id
            selectedPanel = next.panels.first?.id
        case .deletePanel:
            guard let page = pageIndex, let panel = panelIndex(on: page), draft.pages[page].panels.count > 1 else { return }
            draft.pages[page].panels.remove(at: panel)
            let remaining = draft.pages[page].panels
            selectedPanel = remaining[min(panel, remaining.count - 1)].id
        }
    }

    private func editPanel(_ panelID: UUID, on pageID: UUID, update: (inout ComicPanel) -> Void) {
        guard let page = draft.pages.firstIndex(where: { $0.id == pageID }),
              let panel = draft.pages[page].panels.firstIndex(where: { $0.id == panelID }) else { return }
        update(&draft.pages[page].panels[panel])
    }

    private func save() {
        draft.title = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.author = draft.author.trimmingCharacters(in: .whitespacesAndNewlines)
        if store.save(draft) {
            onSave()
            dismiss()
        } else {
            saveError = store.errorMessage ?? "Please try saving again."
            store.errorMessage = nil
        }
    }
}

private enum EditorAction {
    case discard, deletePage, deletePanel

    var question: String {
        switch self {
        case .discard: "Discard your changes?"
        case .deletePage: "Delete this page and its panels?"
        case .deletePanel: "Delete this panel?"
        }
    }

    var buttonTitle: String {
        switch self {
        case .discard: "Discard changes"
        case .deletePage: "Delete page"
        case .deletePanel: "Delete panel"
        }
    }
}

private struct ArtworkPicker: View {
    let panel: ComicPanel
    let palette: Int
    let onArtwork: (Int) -> Void
    let onPhoto: (Data) -> Void
    let onLoading: (Bool) -> Void
    @State private var selection: PhotosPickerItem?
    @State private var loading = false
    @State private var photoError = false
    private let names = ["Night city", "Orbit", "Desert", "Ocean"]

    init(panel: ComicPanel, palette: Int, onArtwork: @escaping (Int) -> Void,
         onPhoto: @escaping (Data) -> Void, onLoading: @escaping (Bool) -> Void) {
        self.panel = panel
        self.palette = palette
        self.onArtwork = onArtwork
        self.onPhoto = onPhoto
        self.onLoading = onLoading
    }

    var body: some View {
        HStack(spacing: 8) {
            ForEach(names.indices, id: \.self) { index in
                Button {
                    onArtwork(index)
                } label: {
                    PanelArt(artwork: index, palette: palette)
                        .frame(maxWidth: .infinity)
                        .frame(height: 54)
                        .clipped()
                        .overlay {
                            Rectangle().strokeBorder(panel.imageData == nil && panel.artwork == index ? StudioTheme.accent : StudioTheme.ink,
                                                     lineWidth: panel.imageData == nil && panel.artwork == index ? 4 : 1)
                        }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(names[index])
                .accessibilityAddTraits(panel.imageData == nil && panel.artwork == index ? .isSelected : [])
                .disabled(loading)
            }
        }
        .padding(.vertical, 4)
        PhotosPicker(selection: $selection, matching: .images) {
            HStack {
                Label(panel.imageData == nil ? "Use a photo" : "Replace photo", systemImage: "photo")
                if loading {
                    Spacer()
                    ProgressView()
                }
            }
        }
        .disabled(loading)
        .task(id: selection) {
            guard let selection else { return }
            loading = true
            onLoading(true)
            defer {
                loading = false
                onLoading(false)
            }
            do {
                guard let source = try await selection.loadTransferable(type: Data.self) else { throw PhotoError.invalidImage }
                try Task.checkCancellation()
                let data = try await Task.detached(priority: .userInitiated) {
                    try panelPhoto(from: source)
                }.value
                try Task.checkCancellation()
                onPhoto(data)
            } catch {
                if !Task.isCancelled { photoError = true }
            }
            if !Task.isCancelled { self.selection = nil }
        }
        .alert("Couldn’t load photo", isPresented: $photoError) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Choose another image or download the photo to your device and try again.")
        }
    }
}

private enum PhotoError: Error { case invalidImage }

private func panelPhoto(from data: Data) throws -> Data {
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1600
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          let jpeg = UIImage(cgImage: thumbnail).jpegData(compressionQuality: 0.82) else {
        throw PhotoError.invalidImage
    }
    return jpeg
}
