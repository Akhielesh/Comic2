import SwiftUI

/// Account, Downloads (EXPERIENCE § 4.6.27): what is kept on this device with its size, then the two settings about it.
struct DownloadsPage: View {
    @State private var asksToRemoveAll = false
    private var library: OfflineLibrary { .shared }
    private var device: String { OnDeviceWords.deviceName }

    var body: some View {
        let shelf = library.shelf
        List {
            if shelf.copies.isEmpty {
                empty
            } else {
                let comics = cards(of: shelf)
                section(shelf.asked, title: "Kept offline", comics: comics)
                section(shelf.automatic, title: "From reading", comics: comics)
                total(shelf)
            }
            settings
        }
        .navigationTitle("Downloads")
        .navigationBarTitleDisplayMode(.inline)
        .keepsOffline()
        .holdsLinks(while: asksToRemoveAll, key: "downloads.removeAll")
        // The question goes with the copies it is about, and with the row it hangs on.
        .onChange(of: [shelf.copies.isEmpty, library.isAccount]) { _, _ in asksToRemoveAll = false }
        .onAppear { library.start() }
    }

    /// Reached only from Account, so it also has to say how a comic gets here.
    private var empty: some View {
        Section {
            ContentUnavailableView {
                Label("No comics kept offline.", systemImage: "arrow.down.circle")
                    .accessibilityIdentifier("downloads.empty")
            } description: {
                Text("Choose Keep offline on a comic’s page and it opens without a connection.")
            }
            .listRowBackground(Color.clear)
        }
    }

    private var settings: some View {
        Section {
            Toggle("Download on Wi-Fi only", isOn: Binding(get: { library.wifiOnly }, set: { library.setWiFiOnly($0) }))
                .tint(DSColor.switchTrack)
                .accessibilityInputLabels(["Wi-Fi only", "Download on Wi-Fi only"])
                .accessibilityIdentifier("downloads.wifiOnly")
            Picker("Keep up to", selection: Binding(get: { library.limit }, set: { library.setLimit($0) })) {
                ForEach(OfflineLimit.allCases) { limit in
                    Text(limit.title).tag(limit)
                }
            }
            .accessibilityIdentifier("downloads.limit")
        } footer: {
            Text(OfflineWords.limitNote(isAccount: library.isAccount, device: device))
                .foregroundStyle(DSColor.muted)
        }
    }

    /// The comics of the copies, by slug: as the Library lists them, or as the copy knows one it does not have. A
    /// hidden comic has no entry.
    private func cards(of shelf: OfflineShelf) -> [String: LibraryComic] {
        let listed = LibraryStore.shared.searchable.filter { shelf.copies[$0.id] != nil }
        let kept = shelf.copies.values.filter { !HiddenComicsStore.shared.isHidden($0.slug) }.compactMap(\.card)
        return Dictionary((listed + kept).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    @ViewBuilder
    private func section(_ copies: [OfflineCopy], title: String, comics: [String: LibraryComic]) -> some View {
        if !copies.isEmpty {
            // One wide cover gives every row the wide place, so the titles still start on one line.
            let isWide = comics.values.contains { $0.isOriginal && $0.isLandscape }
            Section {
                ForEach(copies) { DownloadRow(copy: $0, comic: comics[$0.slug], isWide: isWide) }
            } header: {
                Text(title).foregroundStyle(DSColor.muted)
            }
        }
    }

    private func total(_ shelf: OfflineShelf) -> some View {
        Section {
            AccountRowLabel(title: "Total", value: OfflineWords.size(shelf.bytes))
                .monospacedDigit()
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("downloads.total")
            Button { asksToRemoveAll = true } label: {
                AccountRowLabel(title: "Remove all")
            }
            .accessibilityHint("Asks first.")
            .accessibilityIdentifier("downloads.removeAll")
            .confirmationDialog("Remove all downloads?", isPresented: $asksToRemoveAll, titleVisibility: .visible) {
                Button("Remove all", role: .destructive) { Task { await library.removeAll() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("\(library.summary ?? "") on this \(device). You can read them again whenever you’re online.")
            }
        }
    }
}

/// One comic: its cover, title and size, which open it, and Remove (or Stop while it downloads). For a comic that is on
/// none of the Library's shelves without a connection, this row is the way in.
private struct DownloadRow: View {
    let copy: OfflineCopy
    /// Nil for a comic the person has hidden.
    let comic: LibraryComic?
    let isWide: Bool
    @ScaledMetric(relativeTo: .body) private var textScale: CGFloat = 1
    @Environment(OfflineAsk.self) private var ask
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.dynamicTypeSize) private var typeSize
    private var library: OfflineLibrary { .shared }

    private var state: OfflineState { library.state(of: copy.slug) }

    private var isDownloading: Bool {
        if case .downloading = state { return true }
        return false
    }

    var body: some View {
        let isLarge = typeSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 0))
        layout {
            VStack(alignment: .leading, spacing: 0) {
                Group {
                    if canRead {
                        Button(action: read) { face }
                            .buttonStyle(.plain)
                            .accessibilityHint("Opens the reader.")
                            .accessibilityInputLabels([copy.title, "Read"])
                    } else {
                        face.accessibilityElement(children: .combine)
                    }
                }
                .accessibilityIdentifier("downloads.comic." + copy.slug)
                if state == .unfinished {
                    Button { ask.keep(copy.slug, fromMenu: false) } label: {
                        Text(ask.checking == copy.slug ? "Checking the size…" : "Finish downloading")
                            .underline()
                            .multilineTextAlignment(.leading)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .tint(DSColor.ink)
                    .padding(.leading, isLarge ? 0 : coverPlace + 12)
                    .disabled(ask.checking != nil)
                    .accessibilityLabel("Finish downloading “\(copy.title)”")
                    .accessibilityInputLabels(["Finish downloading"])
                    .accessibilityIdentifier("downloads.finish." + copy.slug)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: end) {
                Image(systemName: isDownloading ? "stop.circle" : "trash")
                    .foregroundStyle(DSColor.ink)
                    // The picture ends where the values of the other rows do.
                    .frame(minWidth: 44, minHeight: 44, alignment: isLarge ? .leading : .trailing)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(isDownloading ? "Stop downloading “\(copy.title)”" : "Remove “\(copy.title)”")
            .accessibilityInputLabels([isDownloading ? "Stop" : "Remove"])
            .accessibilityIdentifier("downloads.remove." + copy.slug)
        }
        .swipeActions(edge: .trailing) {
            Button("Remove", role: .destructive) { Task { await library.remove(copy.slug) } }
        }
    }

    // MARK: Cover and words

    private var coverScale: CGFloat { min(max(textScale, 1), 2) }

    /// The width every cover in the list has to stand in.
    private var coverPlace: CGFloat { (isWide ? 66 : 44) * coverScale }

    private var face: some View {
        let isLarge = typeSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            // Above the words there is nothing to line up with, so there the place is only as wide as the cover.
            cover.frame(width: isLarge ? nil : coverPlace)
            VStack(alignment: .leading, spacing: 2) {
                Text(copy.title)
                    .foregroundStyle(DSColor.ink)
                    .lineLimit(isLarge ? nil : 2)
                Text(OfflineWords.facts(of: copy, state: state))
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
                    .monospacedDigit()
                if case .downloading(let done, let total, _) = state {
                    ProgressView(value: Double(done), total: Double(max(1, total)))
                        .tint(DSColor.ink)
                        .padding(.top, 4)
                        .accessibilityHidden(true)
                }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            // A cover without a picture has its title on it, and the line under the row would start there.
            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        }
        .contentShape(Rectangle())
    }

    /// The title beside it says which comic it is, so VoiceOver passes over it.
    @ViewBuilder
    private var cover: some View {
        let isLandscape = comic.map { $0.isOriginal && $0.isLandscape } ?? false
        let width = (isLandscape ? 66 : 44) * coverScale, height = (isLandscape ? 44 : 66) * coverScale
        Group {
            if let comic {
                LibraryCoverArt(comic: comic, longEdge: max(width, height), alignment: .center)
            } else {
                let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)
                shape.fill(DSColor.paperRaised)
                    .overlay { Image(systemName: "book.closed").foregroundStyle(DSColor.muted) }
                    .overlay { shape.strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }
                    .accessibilityHidden(true)
            }
        }
        .frame(width: width, height: height)
    }

    /// Without a connection there has to be a page here to read.
    private var canRead: Bool { copy.keptPageCount > 0 || library.connection != .none }

    private func read() {
        guard let url = DreamStreamHosts.publicComicLink(copy.slug) else { return }
        if let comic { LibraryStore.shared.opened(comic) }
        presentations.present(ReaderLayer(url: url))
    }

    private func end() {
        let slug = copy.slug
        let isDownloading = isDownloading
        Task {
            if isDownloading { await library.stop(slug) } else { await library.remove(slug) }
        }
    }
}
