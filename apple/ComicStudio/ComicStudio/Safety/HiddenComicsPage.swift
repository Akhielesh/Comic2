import SwiftUI

/// The comics hidden on this device, by title, each with the way back. The Account sheet pushes it on its own
/// navigation stack, for signed-in and signed-out people alike.
struct HiddenComicsPage: View {
    private var store: HiddenComicsStore { .shared }

    var body: some View {
        let comics = store.list.entries
        Group {
            if comics.isEmpty {
                ContentUnavailableView {
                    Label("You haven’t hidden any comics.", systemImage: "eye.slash")
                } description: {
                    Text("You can hide one from its cover’s menu, or from More while you read it.")
                }
                .accessibilityIdentifier("hidden.empty")
            } else {
                List {
                    Section {
                        ForEach(comics) { comic in HiddenComicRow(comic: comic) }
                    } footer: {
                        Text("They’re hidden on this \(OnDeviceWords.deviceName) only. A link to one still opens it.")
                            .foregroundStyle(DSColor.muted)
                    }
                }
            }
        }
        .navigationTitle("Hidden comics")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct HiddenComicRow: View {
    let comic: HiddenComics.Entry
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(spacing: 12))
        layout {
            Text(comic.title)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button { HiddenComicsStore.shared.showAgain(comic) } label: {
                LibrarySecondaryLabel(title: "Show again", systemImage: nil)
            }
            // A plain button keeps its own touch area in a list's row.
            .buttonStyle(.plain)
            .accessibilityLabel("Show \(comic.title) again")
            .accessibilityHint("Puts it back in the Library.")
            .accessibilityInputLabels(["Show again", "Show \(comic.title) again"])
            .accessibilityIdentifier("hidden.show." + comic.id)
        }
        .padding(.vertical, 4)
    }
}
