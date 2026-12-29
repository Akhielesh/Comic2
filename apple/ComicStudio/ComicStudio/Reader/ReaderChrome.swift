import SwiftUI

// The reader's bars (§ 5.1): the bottom bar over the page, the More menu in the navigation bar and the page chooser.
// Close and the edition menu sit beside More in ReaderScreen's navigation bar.

/// The bottom bar: the scrubber, then Previous, the page button that opens the page chooser, Read to me, the transcript
/// and Next, in the book's reading direction. While Read to me is on, its own bar takes the scrubber's place. At
/// accessibility text sizes the reading tools move to a row of their own, except on a phone on its side, where a second
/// row would leave the page almost no height.
@MainActor
struct ReaderPageControls: View {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let position: ReaderPosition
    let leaves: ReaderLeaves
    let images: ReaderPageImages
    let palette: ReaderPalette
    let readToMe: ReadToMeContext
    let turn: (_ forward: Bool) -> Void
    let select: (Int) -> Void
    let choosePage: () -> Void
    /// nil while there is no room for the transcript.
    let showTranscript: (() -> Void)?

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.isReadingAloud) private var isReadingAloud

    var body: some View {
        VStack(spacing: 0) {
            if pages.count > 1 && !isReadingAloud {
                ReaderScrubber(pages: pages, position: position, rightToLeft: book.isRightToLeft, images: images,
                               palette: palette, select: select, turn: turn)
            }
            if typeSize.isAccessibilitySize && heightClass != .compact {
                VStack(spacing: 0) {
                    HStack(spacing: 0) {
                        previousButton
                        pageButton.frame(maxWidth: .infinity)
                        nextButton
                    }
                    HStack(spacing: 4) { readingTools }
                }
            } else {
                HStack(spacing: 2) {
                    previousButton
                    pageButton
                    Spacer(minLength: 0)
                    readingTools
                    nextButton
                }
            }
        }
        .padding(.horizontal, 8)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
        .background(palette.paper, ignoresSafeAreaEdges: [.horizontal, .bottom])
        .overlay(alignment: .top) { Divider() }
        .environment(\.layoutDirection, book.isRightToLeft ? .rightToLeft : .leftToRight)
    }

    private var previousButton: some View {
        Button { turn(false) } label: {
            Image(systemName: book.isRightToLeft ? "chevron.right" : "chevron.left")
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Previous page")
        .accessibilityInputLabels(["Previous", "Back", "Previous page"])
        .accessibilityIdentifier("reader.previousPage")
        .disabled(leaves.turning(forward: false, from: position) == nil)
    }

    private var nextButton: some View {
        Button { turn(true) } label: {
            Image(systemName: book.isRightToLeft ? "chevron.left" : "chevron.right")
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Next page")
        .accessibilityInputLabels(["Next", "Forward", "Next page"])
        .accessibilityIdentifier("reader.nextPage")
        .disabled(leaves.turning(forward: true, from: position) == nil)
    }

    private var pageButton: some View {
        let label = position.isAtEnd ? "The End" : pages[position.page].readerLabel
        let place = position.spoken(in: pages)
        return Button(action: choosePage) {
            HStack(spacing: 4) {
                ViewThatFits(in: .horizontal) {
                    if place != label { Text("Page \(place)").lineLimit(1) }
                    // At its full width, so Read to me's words give way before the page's number. At the accessibility
                    // sizes it can be too wide for the row by itself, and shrinks.
                    Text(label).lineLimit(1).minimumScaleFactor(0.5)
                        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
                }
                Image(systemName: "chevron.up").imageScale(.small).accessibilityHidden(true)
            }
            .font(.subheadline.weight(.semibold).monospacedDigit())
            // No minimum width: the row would take it as leave to press the number that small.
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
        .accessibilityValue(place == label ? "" : place)
        .accessibilityHint("Shows every page.")
    }

    @ViewBuilder
    private var readingTools: some View {
        if !position.isAtEnd {
            ReadToMeBar(context: readToMe, accent: palette.accent)
                // Its words matter more than how long the book is, where the row has no room for both.
                .layoutPriority(1)
            if let showTranscript, !pages[position.page].isWithheld, !pages[position.page].transcriptRuns.isEmpty {
                Button(action: showTranscript) {
                    Image(systemName: "text.alignleft")
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Transcript")
                .accessibilityHint("Shows the words on this page.")
            }
        }
    }
}

private extension ReaderPosition {
    func spoken(in pages: [PublishedBookPage]) -> String {
        PageCount.text(number: pages[page].number, lastNumber: pages.last?.number ?? 0, isAtEnd: isAtEnd)
    }
}

/// The book as a track to drag along, with the page under the finger shown above it. The page turns when the finger
/// lifts.
@MainActor
struct ReaderScrubber: View {
    let pages: [PublishedBookPage]
    let position: ReaderPosition
    let rightToLeft: Bool
    let images: ReaderPageImages
    let palette: ReaderPalette
    let select: (Int) -> Void
    let turn: (_ forward: Bool) -> Void

    @State private var dragged: Int?
    /// False again however the drag ends, also when the system takes the touch away and `onEnded` never comes.
    @GestureState private var isDragging = false
    @State private var chosen = 0

    private static let knob: CGFloat = 18
    private static let previewWidth: CGFloat = 104

    var body: some View {
        GeometryReader { geometry in
            let track = max(1, geometry.size.width - Self.knob)
            let shown = dragged ?? (position.isAtEnd ? pages.count - 1 : position.page)
            let share = CGFloat(PageScrubber.share(of: shown, count: pages.count, rightToLeft: rightToLeft))
            let x = share * track
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(palette.ink.opacity(0.22))
                    .frame(height: 4)
                Capsule()
                    .fill(palette.ink)
                    .frame(width: (rightToLeft ? track - x : x) + Self.knob / 2, height: 4)
                    .frame(maxWidth: .infinity, alignment: rightToLeft ? .trailing : .leading)
                Circle()
                    .fill(palette.ink)
                    .frame(width: Self.knob, height: Self.knob)
                    .scaleEffect(dragged == nil ? 0.75 : 1)
                    .offset(x: x)
            }
            .frame(width: geometry.size.width, height: geometry.size.height)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .updating($isDragging) { _, dragging, _ in dragging = true }
                    .onChanged { drag in dragged = page(under: drag.location.x, track: track) }
                    .onEnded { drag in
                        let page = page(under: drag.location.x, track: track)
                        if page != position.page || position.isAtEnd { chosen += 1 }
                        select(page)
                        dragged = nil
                    }
            )
            .overlay(alignment: .bottomLeading) {
                if let dragged, pages.indices.contains(dragged) {
                    preview(pages[dragged])
                        .offset(x: min(max(0, x + Self.knob / 2 - Self.previewWidth / 2),
                                       max(0, geometry.size.width - Self.previewWidth)),
                                y: -geometry.size.height - 8)
                        .allowsHitTesting(false)
                }
            }
        }
        .frame(height: 44)
        // The track draws its own direction, so a mirrored layout does not mirror it a second time.
        .environment(\.layoutDirection, .leftToRight)
        .padding(.horizontal, 8)
        .onChange(of: isDragging) { _, dragging in
            if !dragging { dragged = nil }
        }
        .dsHaptic(.pageChosen, trigger: chosen)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Page")
        .accessibilityValue(position.spoken(in: pages))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: turn(true)
            case .decrement: turn(false)
            @unknown default: break
            }
        }
        .accessibilityIdentifier("reader.scrubber")
    }

    private func page(under x: CGFloat, track: CGFloat) -> Int {
        PageScrubber.position(x: Double(x - Self.knob / 2), width: Double(track), count: pages.count,
                              rightToLeft: rightToLeft)
    }

    private func preview(_ page: PublishedBookPage) -> some View {
        VStack(spacing: 6) {
            ReaderThumbnail(page: page, images: images)
                .frame(width: Self.previewWidth - 16, height: (Self.previewWidth - 16) * 1.5)
            Text(page.readerLabel)
                .font(.caption.weight(.semibold).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.4)
        }
        .padding(8)
        .frame(width: Self.previewWidth)
        .background(palette.paper, in: RoundedRectangle(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.ink.opacity(0.25), lineWidth: 1) }
    }
}

/// A page's small copy, loaded when it is looked at, or its number on paper.
@MainActor
struct ReaderThumbnail: View {
    let page: PublishedBookPage
    let images: ReaderPageImages

    @Environment(\.publicationContent) private var content

    var body: some View {
        ZStack {
            if !page.isWithheld, let url = page.imageURL, let small = images.page(url).standIn {
                Image(uiImage: small).resizable().scaledToFit().accessibilityIgnoresInvertColors()
            } else {
                RoundedRectangle(cornerRadius: 3).fill(DSColor.muted.opacity(0.14))
                if page.isWithheld {
                    Image(systemName: "eye.slash")
                } else {
                    Text(page.number == 0 ? "" : "\(page.number)").font(.headline.monospacedDigit())
                }
            }
        }
        .accessibilityHidden(true)
        .task(id: page.id) {
            guard !page.isWithheld, let url = page.imageURL else { return }
            // A finger passing over a page does not load it; one that rests on it does.
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            await images.loadStandIn(url, load: content.loadArtwork)
        }
    }
}

/// The navigation bar's More menu.
struct ReaderMoreMenu: View {
    /// The comic's, over the link when it is shared.
    let title: String
    let pageURL: URL
    /// The comic's, when it can be kept offline.
    let offlineSlug: String?
    let safety: ComicSafety
    let openSettings: () -> Void
    let openWeb: () -> Void
    /// Runs what it is given once the transcript's sheet has closed: Keep offline asks its question over the pages.
    let overPages: (@escaping () -> Void) -> Void
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?

    var body: some View {
        Menu {
            ComicShareLink(published: pageURL, title: title) {
                Label("Share this page", systemImage: "square.and.arrow.up")
            }
            if let offlineSlug { KeepOfflineMenuItem(slug: offlineSlug, ask: offlineAsk, clearing: overPages) }
            Button("Reader settings", systemImage: "textformat.size", action: openSettings)
            Button("Open in browser", systemImage: "safari", action: openWeb)
            Divider()
            ComicSafetyItems(safety: safety)
        } label: {
            Label("More", systemImage: "ellipsis.circle")
        }
        .accessibilityHint("Share, keep offline, settings and more.")
        .accessibilityInputLabels(["More", "Reader options"])
        .accessibilityIdentifier("reader.more")
    }
}

/// Every page of the edition as a small picture, the current one marked.
@MainActor
struct ReaderPageChooser: View {
    let pages: [PublishedBookPage]
    let current: Int
    let images: ReaderPageImages
    let choose: (Int) -> Void
    let close: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var chosen = 0

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 150 : 92),
                                                 spacing: 16)], spacing: 18) {
                        ForEach(pages.indices, id: \.self) { index in
                            cell(index)
                                .id(index)
                        }
                    }
                    .padding(16)
                }
                .onAppear { proxy.scrollTo(current, anchor: .center) }
            }
            .background(DSColor.paper)
            .navigationTitle("Pages")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", action: close)
                }
            }
        }
        .tint(DSColor.ink)
        .dsHaptic(.pageChosen, trigger: chosen)
    }

    private func cell(_ index: Int) -> some View {
        let page = pages[index]
        let isCurrent = index == current
        return Button {
            chosen += 1
            choose(index)
            close()
        } label: {
            VStack(spacing: 6) {
                ReaderThumbnail(page: page, images: images)
                    .aspectRatio(2.0 / 3.0, contentMode: .fit)
                    .padding(4)
                    .overlay {
                        RoundedRectangle(cornerRadius: 6)
                            .strokeBorder(DSColor.ink, lineWidth: isCurrent ? 3 : 0)
                    }
                Text(page.readerLabel)
                    .font(.footnote.weight(isCurrent ? .bold : .regular).monospacedDigit())
                    .foregroundStyle(DSColor.ink)
            }
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(page.readerLabel)
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
    }
}
