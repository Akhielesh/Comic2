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
    private enum Field: Hashable { case title, author, caption }
    @FocusState private var field: Field?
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
                if wide {
                    HStack(spacing: 0) {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 24) {
                                comicDetails
                                if let page = pageIndex { panelInspector(on: page) }
                            }
                            .padding(24)
                        }
                        .frame(width: min(390, geometry.size.width * 0.4))
                        if let page = pageIndex { pageWorkbench(at: page, wide: true) }
                    }
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 0) {
                            comicDetails.padding(.horizontal, 18).padding(.vertical, 14)
                            if let page = pageIndex {
                                pageWorkbench(at: page, wide: false)
                                panelInspector(on: page).padding(18)
                            } else {
                                Button("Add page", systemImage: "plus", action: addPage)
                                    .padding()
                            }
                        }
                        .frame(maxWidth: 660)
                        .frame(maxWidth: .infinity)
                    }
                    .scrollDismissesKeyboard(.interactively)
                }
            }
            .background(StudioTheme.paper)
            .foregroundStyle(StudioTheme.ink)
            .tint(StudioTheme.accent)
            .navigationTitle("Comic editor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(StudioTheme.paper, for: .navigationBar)
            .toolbarColorScheme(.light, for: .navigationBar)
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
                        .fontWeight(.semibold)
                        .keyboardShortcut("s", modifiers: .command)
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

    private var comicDetails: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("Comic title")
                .font(.caption.weight(.semibold))
                .foregroundStyle(StudioTheme.ink.opacity(0.7))
            TextField("Comic title", text: $draft.title)
                .font(.system(.title, design: .serif, weight: .bold))
                .textFieldStyle(.plain)
                .foregroundStyle(StudioTheme.ink)
                .focused($field, equals: .title)
                .submitLabel(.done)
                .onSubmit { field = nil }
                .accessibilityLabel("Comic title")
                .accessibilityIdentifier("localEditor.title")
                .frame(minHeight: 44)
            Rectangle().fill(StudioTheme.ink).frame(height: 1)
            let metadataLayout = dynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
                : AnyLayout(HStackLayout(spacing: 14))
            metadataLayout {
                byline
                paletteMenu
            }
        }
    }

    private var byline: some View {
        HStack(spacing: 6) {
            Text("By").italic()
            TextField("Author", text: $draft.author)
                .textFieldStyle(.plain)
                .focused($field, equals: .author)
                .submitLabel(.done)
                .onSubmit { field = nil }
                .accessibilityLabel("Comic author")
        }
        .font(.subheadline)
        .frame(minWidth: 110, minHeight: 44)
    }

    private var paletteMenu: some View {
        let names = ["Vermilion", "Blue", "Ochre"]
        let swatches = [StudioTheme.accent, Color(red: 0.21, green: 0.46, blue: 0.58),
                        Color(red: 0.81, green: 0.56, blue: 0.19)]
        let selected = names.indices.contains(draft.palette) ? draft.palette : 0
        return Menu {
            Picker("Color palette", selection: $draft.palette) {
                ForEach(names.indices, id: \.self) { index in Text(names[index]).tag(index) }
            }
        } label: {
            HStack(spacing: 6) {
                Circle().fill(swatches[selected]).frame(width: 12, height: 12)
                Text(names[selected])
                Image(systemName: "chevron.down").font(.caption2.weight(.bold))
            }
            .font(.subheadline.weight(.medium))
            .frame(minHeight: 44)
        }
        .accessibilityLabel("Color palette")
        .accessibilityValue(names[selected])
    }

    private func pageWorkbench(at page: Int, wide: Bool) -> some View {
        let item = draft.pages[page]
        let desk = Color(red: 0.13, green: 0.16, blue: 0.18)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Menu {
                    Picker("Page", selection: Binding(get: { item.id }, set: selectPage)) {
                        ForEach(Array(draft.pages.enumerated()), id: \.element.id) { index, choice in
                            Text("Page \(index + 1)").tag(choice.id)
                        }
                    }
                    if draft.pages.count > 1 {
                        Button("Delete page", systemImage: "trash", role: .destructive) { pendingAction = .deletePage }
                    }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "doc.on.doc")
                        Text("Page \(page + 1) of \(draft.pages.count)")
                        Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                    }
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)
                }
                .accessibilityLabel("Page actions")
                .accessibilityValue("Page \(page + 1) of \(draft.pages.count)")
                Spacer(minLength: 4)
                Button(action: addPage) {
                    Label("Add page", systemImage: "plus").font(.subheadline.weight(.medium))
                        .frame(minHeight: 44)
                }
                .accessibilityIdentifier("localEditor.addPage")
            }
            .foregroundStyle(.white)
            .padding(.horizontal, wide ? 22 : 16)
            if wide || item.panels.count > 2 {
                ScrollViewReader { proxy in
                    ScrollView {
                        pageProof(item, width: wide ? 500 : 235)
                    }
                    .onChange(of: selectedPanel) { _, id in
                        if let id { proxy.scrollTo(id, anchor: .center) }
                    }
                }
                .frame(height: wide ? nil : 284)
            } else {
                pageProof(item, width: item.panels.count == 1 ? 300 : 225)
            }
        }
        .background(desk)
    }

    private func pageProof(_ page: ComicPage, width: CGFloat) -> some View {
        VStack(spacing: 6) {
            ForEach(Array(page.panels.enumerated()), id: \.element.id) { offset, panel in
                Button {
                    field = nil
                    selectedPanel = panel.id
                } label: {
                    PanelView(panel: panel, palette: draft.palette)
                        .overlay(alignment: .topLeading) {
                            if selectedPanel == panel.id {
                                Image(systemName: "pencil")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.white)
                                    .padding(5)
                                    .background(StudioTheme.accent)
                                    .accessibilityHidden(true)
                            }
                        }
                        .overlay { Rectangle().strokeBorder(selectedPanel == panel.id ? StudioTheme.accent : .clear, lineWidth: 2) }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Edit panel \(offset + 1)")
                .accessibilityValue(panel.caption)
                .accessibilityAddTraits(selectedPanel == panel.id ? .isSelected : [])
                .id(panel.id)
            }
        }
        .padding(6)
        .frame(maxWidth: width)
        .background(StudioTheme.paper)
        .shadow(color: .black.opacity(0.3), radius: 4, y: 3)
        .padding(.horizontal, 18)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func panelInspector(on page: Int) -> some View {
        let pageID = draft.pages[page].id
        let panels = draft.pages[page].panels
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                if let index = panelIndex(on: page) {
                    Menu {
                        Picker("Panel", selection: Binding(get: { panels[index].id }, set: {
                            selectedPanel = $0
                            field = nil
                        })) {
                            ForEach(Array(panels.enumerated()), id: \.element.id) { offset, choice in
                                Text("Panel \(offset + 1)").tag(choice.id)
                            }
                        }
                        if panels.count > 1 {
                            Button("Delete panel", systemImage: "trash", role: .destructive) { pendingAction = .deletePanel }
                        }
                    } label: {
                        HStack(spacing: 7) {
                            Text("Panel \(index + 1)").font(.system(.title2, design: .serif, weight: .bold))
                            Image(systemName: "chevron.down").font(.caption.weight(.bold))
                        }
                        .frame(minHeight: 44)
                    }
                    .accessibilityLabel("Panel actions")
                    .accessibilityValue("Panel \(index + 1) of \(panels.count)")
                }
                Spacer(minLength: 4)
                Button { addPanel(to: page) } label: {
                    Label("Add panel", systemImage: "plus").font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
                .accessibilityIdentifier("localEditor.addPanel")
            }
            if let index = panelIndex(on: page) {
                let current = panels[index]
                VStack(alignment: .leading, spacing: 5) {
                    Text("Caption").font(.subheadline.weight(.semibold))
                    TextField("Write a caption", text: Binding(get: { current.caption }, set: { text in
                        editPanel(current.id, on: pageID) { $0.caption = text }
                    }), axis: .vertical)
                    .textFieldStyle(.plain)
                    .lineLimit(2...8)
                    .focused($field, equals: .caption)
                    .padding(10)
                    .background(.white.opacity(0.7))
                    .overlay { Rectangle().strokeBorder(StudioTheme.ink.opacity(0.45)).allowsHitTesting(false) }
                    .accessibilityLabel("Panel caption")
                    .accessibilityIdentifier("localEditor.caption")
                }
                ArtworkPicker(panel: current, palette: draft.palette) { artwork in
                    editPanel(current.id, on: pageID) { item in
                        item.artwork = artwork
                        item.imageData = nil
                    }
                } onPhoto: { data in
                    editPanel(current.id, on: pageID) { $0.imageData = data }
                } onLoading: { loading in
                    if loading { loadingPhotos.insert(current.id) } else { loadingPhotos.remove(current.id) }
                }
                .id(current.id)
            }
        }
    }

    private func selectPage(_ id: UUID) {
        field = nil
        selectedPage = id
        selectedPanel = draft.pages.first { $0.id == id }?.panels.first?.id
    }

    private func addPage() {
        field = nil
        let panel = ComicPanel()
        let page = ComicPage(panels: [panel])
        draft.pages.append(page)
        selectedPage = page.id
        selectedPanel = panel.id
    }

    private func addPanel(to page: Int) {
        field = nil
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
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("Artwork").font(.subheadline.weight(.semibold))
                Spacer()
                PhotosPicker(selection: $selection, matching: .images) {
                    if loading {
                        ProgressView().accessibilityLabel("Loading photo")
                    } else {
                        Label(panel.imageData == nil ? "Use a photo" : "Replace photo", systemImage: "photo")
                            .font(.subheadline.weight(.medium))
                    }
                }
                .frame(minHeight: 44)
                .disabled(loading)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 68, maximum: 150), spacing: 8)], spacing: 6) {
                ForEach(names.indices, id: \.self) { index in
                    let chosen = panel.imageData == nil && panel.artwork == index
                    Button { onArtwork(index) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            PanelArt(artwork: index, palette: palette)
                                .frame(height: 48)
                                .overlay { Rectangle().strokeBorder(chosen ? StudioTheme.accent : StudioTheme.ink,
                                                                     lineWidth: chosen ? 3 : 1) }
                            Text(names[index])
                                .font(.caption.weight(chosen ? .bold : .regular))
                                .foregroundStyle(chosen ? StudioTheme.accent : StudioTheme.ink)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(names[index])
                    .accessibilityAddTraits(chosen ? .isSelected : [])
                    .disabled(loading)
                }
            }
        }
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
