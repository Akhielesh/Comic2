import SwiftUI

/// What a long press on a cover lifts (EXPERIENCE § 4.4): the cover, and beside it what the comic is and how its story
/// begins; the cover alone at the accessibility text sizes. The covers are of sizes the shelves already have in memory.
struct LibraryCoverPreview: View {
    let comic: LibraryComic
    /// Read where the menu is attached: a preview is drawn outside the page.
    let showsCoverOnly: Bool

    private var isLandscape: Bool { comic.isOriginal && comic.isLandscape }
    private var coverWidth: CGFloat { isLandscape ? 288 : (showsCoverOnly ? 160 : 112) }

    var body: some View {
        // Beside a landscape cover there is no room for words.
        let layout = isLandscape
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 16))
        layout {
            LibraryCoverArt(comic: comic, longEdge: isLandscape ? coverWidth : coverWidth * 1.5, alignment: .topLeading)
                .frame(width: coverWidth, height: isLandscape ? coverWidth * 2 / 3 : coverWidth * 1.5)
            if !showsCoverOnly { words }
        }
        .padding(16)
        .frame(width: showsCoverOnly ? nil : 320, alignment: .leading)
        .background(DSColor.paper)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(comic.title)
                .font(.system(.headline, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
            LibraryFacts(comic: comic)
                .font(.caption)
                .foregroundStyle(DSColor.muted)
            if !comic.summary.isEmpty {
                Text(comic.summary)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .lineLimit(isLandscape ? 3 : 5)
                    .padding(.top, 4)
            }
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
