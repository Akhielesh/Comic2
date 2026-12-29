import SwiftUI
import UIKit

/// Shares a comic's link under its title and its cover. Only a cover that is in memory is shown: the sheet never waits
/// for a picture.
struct ComicShareLink<Label: View>: View {
    let link: URL
    let title: String
    let cover: UIImage?
    @ViewBuilder let label: () -> Label

    var body: some View {
        if let cover {
            ShareLink(item: link, preview: SharePreview(title, image: Image(uiImage: cover)), label: label)
        } else {
            ShareLink(item: link, preview: SharePreview(title), label: label)
        }
    }
}

extension ComicShareLink {
    /// For a published comic, at any page of it: its cover is the one the Library has drawn.
    init(published link: URL, title: String, @ViewBuilder label: @escaping () -> Label) {
        self.init(link: link, title: title, cover: Self.cover(at: link), label: label)
    }

    private static func cover(at link: URL) -> UIImage? {
        guard let slug = PublishedComicLink(link.absoluteString)?.slug, !HiddenComicsStore.shared.isHidden(slug),
              let comic = LibraryStore.shared.comic(slug) else { return nil }
        // Every Original's cover is in the app.
        return comic.isOriginal ? UIImage(named: "Cover-" + slug) : CoverImageLoader.shared.inMemory(comic)
    }
}
