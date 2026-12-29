import SwiftUI

/// The Library's shelves under the tabs, where the tab bar is open as a sidebar (EXPERIENCE § 2.10, iPadOS 18 and
/// later). They are the shelves the Library shows, with its filter, and each opens the page its See all opens: a
/// shorter way to places that exist, not places of their own.
struct SidebarShelves: View {
    let open: (LibraryRoute) -> Void
    /// The Library's own choice in this window (`DreamStreamLibrary`).
    @SceneStorage("library.filter") private var filter: LibraryFilter = .all

    var body: some View {
        let shelves = LibraryShelves.sidebar(LibraryStore.shared.catalog, reading: LibraryStore.shared.reading,
                                             filter: filter, now: Date())
        if !shelves.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text("Shelves")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(DSColor.muted)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 4)
                ForEach(shelves) { shelf in row(shelf) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 12)
        }
    }

    private func row(_ shelf: LibraryShelf) -> some View {
        Button { open(.shelf(shelf.kind, filter)) } label: {
            Text(shelf.title)
                .foregroundStyle(DSColor.ink)
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Shows every comic on this shelf.")
        .accessibilityIdentifier("sidebar.shelf." + shelf.kind.name)
    }
}
