import SwiftUI

/// Account, Downloads (EXPERIENCE § 4.6.27): what is kept on this device with its size, and the two settings about it.
struct DownloadsPage: View {
    @State private var asksToRemoveAll = false
    private var library: OfflineLibrary { .shared }
    private var device: String { OnDeviceWords.deviceName }

    var body: some View {
        let shelf = library.shelf
        List {
            settings
            if shelf.copies.isEmpty {
                Section {
                    Text("No comics kept offline.")
                        .foregroundStyle(DSColor.muted)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .accessibilityIdentifier("downloads.empty")
                }
            } else {
                comics(shelf.asked, title: "Kept offline")
                comics(shelf.automatic, title: "From reading")
                total(shelf)
            }
        }
        .navigationTitle("Downloads")
        .navigationBarTitleDisplayMode(.inline)
        .keepsOffline()
        .holdsLinks(while: asksToRemoveAll, key: "downloads.removeAll")
        .onAppear { library.start() }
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
            Text("The comics you read stay on this \(device) by themselves, up to this size. The oldest ones go first. Comics you keep offline stay until you remove them.")
        }
    }

    @ViewBuilder
    private func comics(_ copies: [OfflineCopy], title: String) -> some View {
        if !copies.isEmpty {
            Section(title) {
                ForEach(copies) { DownloadRow(copy: $0) }
            }
        }
    }

    private func total(_ shelf: OfflineShelf) -> some View {
        Section {
            LabeledContent("Total", value: OfflineWords.size(shelf.bytes))
                .frame(minHeight: 44)
                .accessibilityIdentifier("downloads.total")
            Button(role: .destructive) { asksToRemoveAll = true } label: {
                Text("Remove all")
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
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

/// One comic: its title, its size, and Remove (or Stop while it downloads).
private struct DownloadRow: View {
    let copy: OfflineCopy
    @Environment(OfflineAsk.self) private var ask
    @Environment(\.dynamicTypeSize) private var typeSize
    private var library: OfflineLibrary { .shared }

    private var state: OfflineState { library.state(of: copy.slug) }

    private var isDownloading: Bool {
        if case .downloading = state { return true }
        return false
    }

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 12))
        layout {
            VStack(alignment: .leading, spacing: 4) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(copy.title)
                        .foregroundStyle(DSColor.ink)
                    Text(OfflineWords.facts(of: copy, state: state))
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                        .monospacedDigit()
                }
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("downloads.comic." + copy.slug)
                if case .downloading(let done, let total, _) = state {
                    ProgressView(value: Double(done), total: Double(max(1, total)))
                        .tint(DSColor.ink)
                        .accessibilityHidden(true)
                }
                if state == .unfinished {
                    Button(ask.checking == copy.slug ? "Checking the size…" : "Finish downloading") {
                        ask.keep(copy.slug, fromMenu: false)
                    }
                    .buttonStyle(.borderless)
                    .tint(DSColor.ink)
                    .underline()
                    .frame(minHeight: 44)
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
                    .frame(minWidth: 44, minHeight: 44)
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

    private func end() {
        let slug = copy.slug
        let isDownloading = isDownloading
        Task {
            if isDownloading { await library.stop(slug) } else { await library.remove(slug) }
        }
    }
}

/// The Account sheet's way into Downloads, with "3 comics, 120 MB".
struct DownloadsRow: View {
    var body: some View {
        NavigationLink {
            DownloadsPage()
        } label: {
            LabeledContent("Downloads", value: OfflineLibrary.shared.summary ?? "")
                .foregroundStyle(DSColor.ink)
                .frame(minHeight: 44)
        }
        .accessibilityIdentifier("account.downloads")
        .onAppear { OfflineLibrary.shared.start() }
    }
}
