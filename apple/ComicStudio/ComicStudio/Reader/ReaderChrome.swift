import SwiftUI

// The reader's chrome (R53): the bottom bar under the pages, the reader options menu in the navigation bar and the
// page chooser. The Close button and the edition menu sit beside them in ReaderScreen's navigation bar.

/// The bottom bar in the book's reading direction: progress, Previous, the page button that opens the page chooser,
/// Next, Read to Me and reading focus. At accessibility text sizes the reading tools move under the page buttons.
@MainActor
struct ReaderPageControls: View {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let index: Int
    let navigation: ComicSpreadPagination
    let palette: ReaderPalette
    @Binding var readingFocus: Bool
    let narrator: PublishedNarrator
    let select: (PublishedBookPage) -> Void
    let choosePage: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let page = pages[index]
        VStack(spacing: 0) {
            if pages.count > 1 {
                ProgressView(value: Double(index + 1), total: Double(pages.count))
                    .progressViewStyle(.linear)
                    .tint(palette.accent)
                    .accessibilityHidden(true)
            } else {
                Divider()
            }
            if typeSize.isAccessibilitySize {
                VStack(spacing: 0) {
                    pageNavigation(page)
                    readingTools(page)
                }
            } else {
                HStack(spacing: 2) {
                    pageNavigation(page)
                    Spacer(minLength: 0)
                    readingTools(page)
                }
            }
        }
        .padding(.horizontal, 8)
        .foregroundStyle(palette.ink)
        .background(palette.paper)
        .environment(\.layoutDirection, book.isRightToLeft ? .rightToLeft : .leftToRight)
    }

    private func pageNavigation(_ page: PublishedBookPage) -> some View {
        HStack(spacing: 0) {
            Button {
                if let previous = navigation.previous { select(pages[previous]) }
            } label: {
                Image(systemName: book.isRightToLeft ? "chevron.right" : "chevron.left")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Previous page")
            .keyboardShortcut(book.isRightToLeft ? .rightArrow : .leftArrow, modifiers: [])
            .disabled(navigation.previous == nil)
            Button(action: choosePage) {
                HStack(spacing: 4) {
                    Text(page.readerLabel)
                    Image(systemName: "chevron.down").imageScale(.small)
                }
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel(page.readerLabel)
            .accessibilityValue(Text("\(index + 1) of \(pages.count)"))
            .accessibilityHint("Choose a page number.")
            Button {
                if let next = navigation.next { select(pages[next]) }
            } label: {
                Image(systemName: book.isRightToLeft ? "chevron.left" : "chevron.right")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Next page")
            .keyboardShortcut(book.isRightToLeft ? .leftArrow : .rightArrow, modifiers: [])
            .disabled(navigation.next == nil)
        }
        .tint(palette.ink)
    }

    private func readingTools(_ page: PublishedBookPage) -> some View {
        HStack(spacing: 4) {
            ReadToMeBar(narrator: narrator, page: page, accent: palette.accent)
            Button {
                readingFocus.toggle()
            } label: {
                Image(systemName: readingFocus ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel(readingFocus ? "Exit reading focus" : "Enter reading focus")
            .accessibilityHint(readingFocus ? "Show the title and reader options." : "Give the artwork more room.")
            .accessibilityIdentifier("reader.focus")
            .tint(palette.ink)
        }
    }
}

/// The navigation bar's reader options: share the page on screen, or open it in the web reader.
struct ReaderOptionsMenu: View {
    let pageURL: URL
    let openWeb: () -> Void

    var body: some View {
        Menu {
            ShareLink(item: pageURL) { Label("Share this page", systemImage: "square.and.arrow.up") }
            Button("Open web reader", systemImage: "safari", action: openWeb)
        } label: {
            Label("Reader options", systemImage: "ellipsis.circle")
        }
    }
}

/// The page chooser sheet: every page of the edition, the current one checked.
struct ReaderPageChooser: View {
    let pages: [PublishedBookPage]
    let current: PublishedBookPage
    let choose: (PublishedBookPage) -> Void
    let close: () -> Void

    var body: some View {
        NavigationStack {
            List(pages) { page in
                Button {
                    choose(page)
                    close()
                } label: {
                    HStack {
                        Text(page.readerLabel)
                        Spacer()
                        if current.id == page.id { Image(systemName: "checkmark") }
                    }
                }
                .accessibilityAddTraits(current.id == page.id ? .isSelected : [])
            }
            .navigationTitle("Go to page")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", action: close)
                }
            }
        }
    }
}
