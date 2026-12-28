import SwiftUI
import UIKit

/// After the last page (§ 5.7): the next story, the same one again, sharing it, the way back to the Library, and under
/// More, reporting or hiding it.
/// Nothing on it spends.
struct ReaderEndCard: View {
    let title: String
    let creator: String?
    let shareURL: URL
    let next: LibraryComic?
    let layout: ReaderLeafLayout
    let palette: ReaderPalette
    let openNext: (LibraryComic) -> Void
    let readAgain: () -> Void
    let close: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.comicSafety) private var safety

    var body: some View {
        VStack(spacing: 24) {
            VStack(spacing: 8) {
                Text("The End")
                    .font(.system(.largeTitle, design: .serif, weight: .bold))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("reader.end")
                Text(title)
                    .font(.headline)
                if let creator {
                    Text("By \(creator)").font(.subheadline)
                }
            }
            .multilineTextAlignment(.center)
            if let next { nextStory(next) }
            VStack(spacing: 10) {
                Button(action: readAgain) { label("Read again", symbol: "arrow.counterclockwise") }
                    .accessibilityIdentifier("reader.end.readAgain")
                ShareLink(item: shareURL) { label("Share", symbol: "square.and.arrow.up") }
                    .accessibilityHint("Shares a link to \(title).")
                Button(action: close) { label("More from the Library", symbol: "books.vertical") }
                if let safety {
                    Menu {
                        ComicSafetyItems(safety: safety)
                    } label: {
                        label("More", symbol: "ellipsis.circle")
                    }
                    .menuStyle(.button)
                    .accessibilityHint(safety.canHide ? "Report or hide this comic." : "Report this comic.")
                    .accessibilityIdentifier("reader.end.more")
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 360)
        .padding(.horizontal, 24)
        // Clear of the bars, which always show here.
        .padding(.top, layout.area.minY + layout.roomAbove + 8)
        .padding(.bottom, max(0, layout.surface.height - layout.area.maxY) + layout.roomBelow + 8)
        .frame(width: layout.surface.width)
        .frame(minHeight: layout.surface.height)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
    }

    private func nextStory(_ book: LibraryComic) -> some View {
        VStack(spacing: 14) {
            if typeSize <= .accessibility3 {
                ReaderStoryCover(book: book)
                    .frame(width: 132, height: 176)
                    .accessibilityHidden(true)
            }
            Button { openNext(book) } label: {
                Text("Next: \(book.title)")
                    .font(.headline)
                    .foregroundStyle(palette.paper)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(palette.ink, in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens the next story.")
            .accessibilityInputLabels(["Next", "Next story", book.title])
            .accessibilityIdentifier("reader.end.next")
        }
    }

    private func label(_ title: String, symbol: String) -> some View {
        Label(title, systemImage: symbol)
            .frame(maxWidth: .infinity)
    }
}

/// The next story's cover: an Original's comes with the app, any other from the public catalog.
private struct ReaderStoryCover: View {
    let book: LibraryComic

    var body: some View {
        if let bundled = UIImage(named: "Cover-" + book.id) {
            Image(uiImage: bundled).resizable().scaledToFit().accessibilityIgnoresInvertColors()
        } else {
            AsyncImage(url: book.cover) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFit().accessibilityIgnoresInvertColors()
                } else {
                    RoundedRectangle(cornerRadius: 4).fill(DSColor.muted.opacity(0.12))
                }
            }
        }
    }
}
