import SwiftUI

/// The top of the Library's page, as My comics has it: the name, a heavy rule and, while the filter is on, what the
/// shelves show. Like the system's own large titles the name stops growing before the text under it does, and leaves the
/// first screen to the comics.
struct LibraryMasthead: View {
    static let title = "Library"

    let filter: LibraryFilter
    /// The lower edge of the bar, in the window: above it the name has gone.
    let edge: CGFloat
    @Binding var isOutOfSight: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 7) {
                MastheadTitle(Self.title)
                    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                    .accessibilityHint("DreamStream Comic Studio")
                    .accessibilityIdentifier("library.title")
                Rectangle().fill(DSColor.ink).frame(height: 2)
            }
            .onGeometryChange(for: Bool.self) { $0.frame(in: .global).maxY < edge } action: { isOutOfSight = $0 }
            // Under the rule, so that neither the name nor the rule moves when the filter changes.
            if filter != .all {
                Text(filter.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("library.filter.shown")
            }
        }
    }
}

/// The Library's bar: its name once the masthead has gone under it, then the filter, New comic and the account, in the
/// same corner as in My comics. A link somebody has is opened from Search, or with ⌘⇧O.
struct LibraryBar: ViewModifier {
    @Binding var filter: LibraryFilter
    let showsTitle: Bool
    let onCreate: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .navigationTitle(LibraryMasthead.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text(LibraryMasthead.title)
                        .font(.headline)
                        .foregroundStyle(DSColor.ink)
                        .opacity(showsTitle ? 1 : 0)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: showsTitle)
                        .accessibilityHidden(true)
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    filterMenu
                    newComicButton
                    // Last, so it stays in the corner whatever stands beside it.
                    AccountAvatarButton()
                        .accessibilityShowsLargeContentViewer { Label("Account", systemImage: "person.crop.circle") }
                }
            }
    }

    private var filterMenu: some View {
        let symbol = filter == .all ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill"
        // iOS 27 leaves out the value of a menu in a bar, so its name says the choice.
        let name = "Filter, \(filter.title)"
        return Menu {
            Picker("Filter", selection: $filter) {
                ForEach(LibraryFilter.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }
        } label: {
            Label(name, systemImage: symbol)
                .labelStyle(.iconOnly)
                .imageScale(.large)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        // The bar's symbols keep their size at the largest text, so a long press shows what they are.
        .accessibilityShowsLargeContentViewer { Label("Filter", systemImage: symbol) }
        .accessibilityLabel(name)
        .accessibilityInputLabels(["Filter"])
        .accessibilityHint("Changes which comics the shelves show.")
        .accessibilityIdentifier("library.filter")
    }

    private var newComicButton: some View {
        // An image in the plain style, like the account's: a Label in a bar is drawn by the system, 36 points high.
        Button(action: onCreate) {
            Image(systemName: "plus")
                .imageScale(.large)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .foregroundStyle(DSColor.ink)
        .accessibilityShowsLargeContentViewer { Label("New comic", systemImage: "plus") }
        .accessibilityLabel("New comic")
        .accessibilityInputLabels(["New comic", "Create comic", "Plus"])
        .accessibilityIdentifier("library.create")
    }
}
