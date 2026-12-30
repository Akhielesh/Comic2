import SwiftUI

/// The top of the Library, in two rows so that the covers start high on the screen: its name with the way to a shared
/// link and to the account, then which comics the shelves show and New comic. At the accessibility text sizes the filter
/// is in a menu beside the account.
struct LibraryMasthead: View {
    @Binding var filter: LibraryFilter
    let onPaste: () -> Void
    let onCreate: () -> Void
    /// Nothing of the system's is above it, so it starts in the window's own corner.
    var isInCorner = false
    @Environment(\.dynamicTypeSize) private var typeSize

    private var isAccessibilitySize: Bool { typeSize.isAccessibilitySize }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 6) {
                name
                Rectangle().fill(DSColor.ink).frame(height: 2)
            }
            if isAccessibilitySize {
                newComicButton
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 0) {
                        filterMenu.fixedSize()
                        Spacer(minLength: 12)
                        newComicButton.fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        filterMenu
                        newComicButton
                    }
                }
            }
        }
        .foregroundStyle(DSColor.ink)
    }

    // MARK: The name's row

    @ViewBuilder private var name: some View {
        if isAccessibilitySize {
            VStack(alignment: .leading, spacing: 0) {
                ViewThatFits(in: .horizontal) {
                    nameLine { title.fixedSize() }
                    // The name keeps its size and takes the line under the buttons.
                    VStack(alignment: .leading, spacing: 0) {
                        nameLine { EmptyView() }
                        title
                    }
                }
                if filter != .all {
                    Text(filter.title)
                        .font(.subheadline.weight(.semibold))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else {
            nameLine { title }
        }
    }

    private var title: some View {
        MastheadTitle("Library")
            .accessibilityHint("DreamStream Comic Studio")
            .accessibilityIdentifier("library.title")
    }

    private func nameLine(@ViewBuilder _ title: () -> some View) -> some View {
        HStack(spacing: isAccessibilitySize ? 0 : 4) {
            title()
            Spacer(minLength: 8)
            openSharedButton
            if isAccessibilitySize { moreMenu }
            accountButton
        }
        .dsClearOfWindowControls(isInCorner ? .leading : [], sizeToFit: true)
    }

    /// These stay the size a system bar gives its buttons, and like those show large on a long press.
    private var glyphSize: CGFloat { isAccessibilitySize ? 48 : 44 }

    private var openSharedButton: some View {
        // ⌘⇧O is declared once, in AppCommands (R26).
        Button(action: onPaste) {
            // A plain button takes taps only where its label draws (here the glyph); the content shape makes the whole
            // square the target, as the account button beside it does.
            Image(systemName: "link")
                .font(.headline)
                .frame(width: glyphSize, height: glyphSize)
                .contentShape(Rectangle())
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .accessibilityShowsLargeContentViewer { Label("Open shared link", systemImage: "link") }
        .accessibilityLabel("Open shared link")
        .accessibilityInputLabels(["Open shared link", "Open link", "Link"])
        .accessibilityIdentifier("library.toolbar.openShared")
    }

    private var moreMenu: some View {
        Menu {
            Toggle(LibraryFilter.kidsFriendly.title, isOn: Binding(
                get: { filter == .kidsFriendly }, set: { filter = $0 ? .kidsFriendly : .all }
            ))
            .accessibilityIdentifier("library.filter")
        } label: {
            Image(systemName: "ellipsis.circle")
                .font(.title3)
                .frame(width: glyphSize, height: glyphSize)
                .contentShape(Rectangle())
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .accessibilityShowsLargeContentViewer { Label("Filter", systemImage: "ellipsis.circle") }
        .accessibilityLabel("Filter")
        .accessibilityValue(filter.title)
        .accessibilityHint("Changes which comics the shelves show.")
        .accessibilityInputLabels(["Filter", "More"])
        .accessibilityIdentifier("library.more")
    }

    private var accountButton: some View {
        AccountAvatarButton()
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .frame(minWidth: glyphSize, minHeight: glyphSize)
            .accessibilityShowsLargeContentViewer { Label("Account", systemImage: "person.crop.circle") }
    }

    // MARK: The row under it

    private var newComicButton: some View {
        Button(action: onCreate) { LibrarySecondaryLabel(title: "New comic", systemImage: "square.and.pencil") }
            .buttonStyle(.plain)
            .accessibilityInputLabels(["New comic", "Create comic"])
            .accessibilityIdentifier("library.create")
    }

    private var filterMenu: some View {
        Menu {
            Picker("Filter", selection: $filter) {
                ForEach(LibraryFilter.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }
        } label: {
            HStack(spacing: 6) {
                Text(filter.title)
                Image(systemName: "chevron.down").imageScale(.small)
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(DSColor.ink)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Filter")
        .accessibilityValue(filter.title)
        .accessibilityHint("Changes which comics the shelves show.")
        .accessibilityIdentifier("library.filter")
    }
}
