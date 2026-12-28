import SwiftUI
import UIKit

/// EXPERIENCE § 4.6.19: one of the person's comics. Its cover, its title, where it stands in the Studio's words, and when
/// it was edited; "Needs you" when something in it waits for them. VoiceOver reads the card as one button.
struct MyComicCard: View {
    let comic: MyComic
    /// The moment the edit time is told from.
    let now: Date
    let onOpen: () -> Void
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var picture: UIImage?

    var body: some View {
        Button(action: onOpen) {
            // Beside each other, or the cover above the words at the accessibility text sizes.
            let layout = textSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(alignment: .top, spacing: 16))
            layout {
                cover
                words
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14))
            .contentShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(comic.spokenLabel)
        .accessibilityValue(edited)
        .accessibilityHint("Opens it in the studio.")
        .accessibilityInputLabels([comic.title])
        .accessibilityIdentifier("myComics.comic.\(comic.id)")
        .task(id: comic.cover) {
            // The old picture stays until the new one is there.
            if let found = await MyComicsStore.shared.cover(of: comic) { picture = found }
        }
    }

    private var edited: String {
        let words = comic.edited(now: now)
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    private var cover: some View {
        Rectangle()
            .fill(DSColor.ink.opacity(0.08))
            .aspectRatio(0.77, contentMode: .fit)
            .frame(width: textSize.isAccessibilitySize ? 140 : 84)
            .overlay {
                if let picture {
                    Image(uiImage: picture).resizable().scaledToFill()
                } else {
                    Image(systemName: "book.closed")
                        .font(.title2)
                        .foregroundStyle(DSColor.muted)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(comic.title)
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .lineLimit(textSize.isAccessibilitySize ? nil : 2)
            Text(comic.word)
                .font(.subheadline)
                .foregroundStyle(DSColor.ink)
            if let progress = comic.progress {
                Text(progress)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
            }
            Text(edited)
                .font(.footnote)
                .foregroundStyle(DSColor.muted)
            if comic.needsYou {
                Text("Needs you")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(DSColor.onInk)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(DSColor.ink, in: Capsule())
                    .padding(.top, 2)
            }
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
