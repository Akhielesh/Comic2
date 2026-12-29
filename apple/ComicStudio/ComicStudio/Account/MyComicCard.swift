import Accessibility
import SwiftUI
import UIKit

/// EXPERIENCE § 4.2 and § 4.6.19: one of the person's comics. Its cover, its title, where it stands in the Studio's words,
/// and when it was edited; "Needs you" when something in it waits for them, and the next step as a button of its own.
/// VoiceOver reads the card as one button, with the rest as its actions.
struct MyComicCard: View {
    let comic: MyComic
    /// The moment the edit time is told from.
    let now: Date
    var isOffline = false
    /// Opens it in the studio, on one of its steps when one is named.
    let onOpen: (StudioPath.Task?) -> Void
    let onRead: (URL) -> Void
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.accessibilityVoiceOverEnabled) private var hasVoiceOver
    @ScaledMetric(relativeTo: .subheadline) private var markSize: CGFloat = 10

    private static let needsConnection = "Needs a connection"

    private var isLargeText: Bool { textSize.isAccessibilitySize }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            openButton
            if let step = comic.nextStep {
                nextButton(step)
                    .padding([.horizontal, .bottom], 12)
                    // The card has the step as an action, so a swipe goes from comic to comic.
                    .accessibilityHidden(hasVoiceOver)
            }
        }
        // As tall as its neighbour in the row, with its words at the top.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14))
        .contentShape([.contextMenuPreview, .hoverEffect], RoundedRectangle(cornerRadius: 14))
        .hoverEffect(.highlight)
        .contextMenu { menu }
    }

    // MARK: Opening

    private var openButton: some View {
        Button { onOpen(nil) } label: {
            // Beside each other, or the cover above the words at the accessibility text sizes.
            let layout = isLargeText
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(alignment: .top, spacing: 16))
            layout {
                MyComicCover(comic: comic, width: isLargeText ? 140 : 84)
                words
            }
            .padding(12)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(comic.spokenLabel)
        .accessibilityValue(comic.edited(now: now).capitalizedFirst)
        .accessibilityHint("Opens it in the studio.")
        .accessibilityInputLabels([comic.title])
        .accessibilityIdentifier("myComics.comic.\(comic.id)")
        .accessibilityActions {
            if let step = comic.nextStep {
                Button(step.words) { take(step) }
            }
            if let link = comic.link {
                Button("Read") { onRead(link) }
                Button("Copy link") { copy(link) }
            } else if comic.canStartSharing, !isOffline {
                Button("Share…") { onOpen(.share) }
            }
        }
    }

    private func nextButton(_ step: ComicNextStep) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Button { take(step) } label: {
                HStack(spacing: 8) {
                    Text(step.words).multilineTextAlignment(.leading)
                    // At the largest sizes the words need the whole line.
                    if !isLargeText { Image(systemName: "arrow.forward").imageScale(.small) }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(isOffline ? DSColor.muted : DSColor.ink)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .frame(maxWidth: isLargeText ? .infinity : nil, minHeight: 44, alignment: .leading)
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isOffline ? DSColor.controlEdge : DSColor.ink, lineWidth: 1)
                }
                .contentShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
            .disabled(isOffline)
            .accessibilityLabel(step.words)
            .accessibilityHint(isOffline ? Self.needsConnection : step.hint)
            .accessibilityInputLabels([step.label, "Next"])
            .accessibilityIdentifier("myComics.next.\(comic.id)")
            if isOffline {
                Text(Self.needsConnection)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func take(_ step: ComicNextStep) {
        // Only VoiceOver's action gets here offline: the button is off.
        guard !isOffline else { return AccessibilityNotification.Announcement(Self.needsConnection).post() }
        onOpen(step.task)
    }

    // MARK: Reading and sharing

    /// A link that is there is shared from here. The app never makes one: that is for the Studio's own share settings.
    @ViewBuilder
    private var menu: some View {
        Button { onOpen(nil) } label: { Label("Open", systemImage: "square.and.pencil") }
        if let link = comic.link {
            Button { onRead(link) } label: { Label("Read", systemImage: "book") }
            ShareLink(item: link, preview: SharePreview(comic.title)) {
                Label("Share link", systemImage: "square.and.arrow.up")
            }
            Button { copy(link) } label: { Label("Copy link", systemImage: "link") }
        } else if comic.canStartSharing {
            Button { onOpen(.share) } label: { Label("Share…", systemImage: "square.and.arrow.up") }
                .disabled(isOffline)
        }
    }

    private func copy(_ link: URL) {
        UIPasteboard.general.url = link
        AccessibilityNotification.Announcement("Link copied").post()
    }

    // MARK: Words

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(comic.title)
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .lineLimit(isLargeText ? nil : 2)
            HStack(spacing: 8) {
                if let marks = comic.stage?.marks, comic.set == nil, !isLargeText { stageMarks(marks) }
                Text(comic.word)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
            }
            status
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

    /// "9 of 12 pages drawn · edited 3 minutes ago", or its two parts under each other where they do not fit.
    @ViewBuilder
    private var status: some View {
        let edited = comic.edited(now: now)
        Group {
            if let progress = comic.progress {
                ViewThatFits(in: .horizontal) {
                    Text(progress + " · " + edited).lineLimit(1)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(progress)
                        Text(edited.capitalizedFirst)
                    }
                }
            } else {
                Text(edited.capitalizedFirst)
            }
        }
        .font(.subheadline)
        .foregroundStyle(DSColor.muted)
    }

    /// The five steps at a glance: done, the one it is on, and still to come. The word beside them says the same.
    private func stageMarks(_ marks: [ComicStage.Mark]) -> some View {
        HStack(spacing: 4) {
            ForEach(marks.indices, id: \.self) { index in
                Group {
                    switch marks[index] {
                    case .done: Image(systemName: "checkmark").font(.system(size: markSize * 0.9, weight: .bold))
                    case .current: Circle().fill(DSColor.ink)
                    case .ahead: Circle().strokeBorder(DSColor.controlEdge, lineWidth: 1.5)
                    }
                }
                .frame(width: markSize, height: markSize)
            }
        }
        .foregroundStyle(DSColor.ink)
        .accessibilityHidden(true)
    }
}

/// The cover of one of the person's comics. It is private, so it comes with their session and is kept with their list.
struct MyComicCover: View {
    let comic: MyComic
    let width: CGFloat
    @State private var shown: Shown?
    /// The last try ended without a picture.
    @State private var missed = false
    @State private var tries = 0

    private struct Shown {
        let path: String
        let image: UIImage
    }

    private struct Attempt: Equatable {
        let path: String?
        let number: Int
    }

    var body: some View {
        Rectangle()
            .fill(DSColor.ink.opacity(0.08))
            .aspectRatio(0.77, contentMode: .fit)
            .frame(width: width)
            .overlay {
                // The old picture stays until the new one is there.
                if let picture = MyComicsStore.shared.readyCover(of: comic) ?? shown?.image {
                    Image(uiImage: picture).resizable().scaledToFill()
                } else {
                    Image(systemName: "book.closed")
                        .font(.title2)
                        .foregroundStyle(DSColor.muted)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(DSColor.ink.opacity(0.16), lineWidth: 1) }
            .accessibilityHidden(true)
            .task(id: Attempt(path: comic.cover, number: tries)) { await load() }
            // Only after a miss: a new round never stops a cover that is still on its way.
            .onChange(of: MyComicsStore.shared.coverRound) { _, _ in if missed { tries += 1 } }
    }

    private func load() async {
        guard let path = comic.cover else {
            shown = nil
            return
        }
        guard shown?.path != path else { return }
        missed = false
        let picture = await MyComicsStore.shared.cover(of: comic)
        guard !Task.isCancelled else { return }
        if let picture { shown = Shown(path: path, image: picture) }
        missed = picture == nil
    }
}

private extension String {
    /// "edited yesterday" as "Edited yesterday", where it starts a line.
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
