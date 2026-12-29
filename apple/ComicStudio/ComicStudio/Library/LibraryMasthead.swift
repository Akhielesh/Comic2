import SwiftUI

/// The top of the Library: the studio's name, the way to a shared link and to the account, the title, Create comic, and
/// which comics the shelves show.
struct LibraryMasthead: View {
    @Binding var filter: LibraryFilter
    let onPaste: () -> Void
    let onCreate: () -> Void
    /// A window as short as an iPhone SE's.
    var isShort = false
    /// Nothing of the system's is above it, so it starts in the window's own corner.
    var isInCorner = false
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 53
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            if typeSize.isAccessibilitySize {
                // Beside two 44-point buttons the name had room for a few letters a line and broke inside its words;
                // at the accessibility sizes it takes its own line under them.
                HStack(spacing: 8) {
                    brandMark
                    Spacer(minLength: 4)
                    openSharedButton
                    AccountAvatarButton()
                }
                .dsClearOfWindowControls(isInCorner ? .leading : [], sizeToFit: true)
                brandName
            } else {
                HStack(spacing: 8) {
                    brandMark
                    brandName
                    Spacer(minLength: 4)
                    openSharedButton
                    AccountAvatarButton()
                }
                .dsClearOfWindowControls(isInCorner ? .leading : [], sizeToFit: true)
            }
            ViewThatFits(in: .horizontal) {
                // One line on every iPhone from 390 points up; the title's size is chosen for that. A little smaller, it
                // is one line at 375 points too (iPhone SE and the minis).
                titleLine(titleSize)
                titleLine(titleSize * 0.9)
                if isShort && !typeSize.isAccessibilitySize {
                    // With larger text a second row would push the featured comic's Read under the tab bar.
                    titleLine(titleSize, showsCreateWords: false)
                }
                VStack(alignment: .leading, spacing: 10) {
                    libraryTitle(titleSize)
                    createComicButton
                }
            }
            Rectangle().fill(DSColor.ink).frame(height: 2).padding(.top, 7)
            filterMenu
        }
        .foregroundStyle(DSColor.ink)
    }

    private var brandMark: some View {
        Image(systemName: "books.vertical.fill")
            .accessibilityHidden(true)
    }

    private var brandName: some View {
        Text("DreamStream Comic Studio")
            .font(.subheadline.weight(.bold))
    }

    private var openSharedButton: some View {
        // ⌘⇧O is declared once, in AppCommands (R26).
        Button(action: onPaste) {
            // A plain button takes taps only where its label draws (here the glyph); the content shape makes the whole
            // 44-point square the target, as the account button beside it does.
            Image(systemName: "link")
                .font(.headline)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open shared link")
        .accessibilityInputLabels(["Open shared link", "Open link", "Link"])
        .accessibilityIdentifier("library.toolbar.openShared")
    }

    private func titleLine(_ size: CGFloat, showsCreateWords: Bool = true) -> some View {
        HStack(spacing: 0) {
            libraryTitle(size).fixedSize(horizontal: true, vertical: false)
            Spacer(minLength: 12)
            Group {
                if showsCreateWords {
                    createComicButton
                } else {
                    createComicButton.labelStyle(.iconOnly).accessibilityLabel("Create comic")
                }
            }
            .fixedSize(horizontal: true, vertical: false)
        }
    }

    private func libraryTitle(_ size: CGFloat) -> some View {
        Text("Library")
            .font(.system(size: size, weight: .black, design: .serif))
            .tracking(-2)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
    }

    private var createComicButton: some View {
        Button(action: onCreate) {
            Label("Create comic", systemImage: "square.and.pencil")
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .overlay { RoundedRectangle(cornerRadius: 5).stroke(DSColor.controlEdge, lineWidth: 1) }
                // The outline is only a stroke: without this, only the words and the icon would take a tap.
                .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 5))
                .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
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
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Filter")
        .accessibilityValue(filter.title)
        .accessibilityHint("Changes which comics the shelves show.")
        .accessibilityIdentifier("library.filter")
        .dsHaptic(.filterChosen, trigger: filter)
    }
}
