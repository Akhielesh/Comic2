import SwiftUI

// The reader's bars (§ 5.1): the bottom bar over the page, the More menu in the navigation bar and the page chooser.
// Close and the edition menu sit beside More in ReaderScreen's navigation bar.

/// The bottom bar, one row in the same order for every book: the arrow to the left, the page control, Read to me, the
/// transcript and the arrow to the right. Only what the arrows do, the track and the finger on it follow the book's
/// reading direction. The page control opens every page when it is tapped and becomes a scrubber as wide as the row under
/// a finger that drags along it; a wide row keeps that track open. While Read to me's bar shows the row lies on it, and
/// the bar has the buttons for everything but the page and the transcript; for a person who keeps the buttons on screen the
/// arrows stay too, where the bar is too narrow for page buttons of its own. At accessibility text sizes the reading tools
/// move to a row of their own, except on a phone on its side, where a second row would leave the page almost no height.
@MainActor
struct ReaderPageControls: View {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let position: ReaderPosition
    let leaves: ReaderLeaves
    let images: ReaderPageImages
    let palette: ReaderPalette
    let readToMe: ReadToMeContext
    /// The row and Read to me's bar are one panel, with one rule on top of both.
    let joinsPlayer: Bool
    /// The person's choice in Reader settings.
    let keepsButtons: Bool
    let turn: (_ forward: Bool) -> Void
    let select: (Int) -> Void
    let choosePage: () -> Void
    /// nil while there is no room for the transcript.
    let showTranscript: (() -> Void)?
    let close: () -> Void

    @State private var rowWidth: CGFloat = 0
    /// Where the track lies in the row while nothing drags it.
    @State private var slot = CGRect.zero
    @State private var dragged: Int?
    /// False again however the drag ends, also when the system takes the touch away and `onEnded` never comes.
    @GestureState private var isDragging = false
    @State private var chosen = 0

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverIsOn
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControlIsOn
    @Environment(\.hasReadToMeBar) private var hasReadToMeBar
    @Environment(\.readToMeNarrator) private var narrator

    var body: some View {
        VStack(spacing: 0) {
            if hasReadToMeBar {
                rowOnPlayer
                    .frame(maxWidth: ReadToMePlayerBar.widest - 2 * ReadToMePlayerBar.margin)
                    .frame(maxWidth: .infinity)
            } else if typeSize.isAccessibilitySize && heightClass != .compact {
                pageRow { EmptyView() }
                HStack(spacing: 4) { readingTools }
            } else {
                pageRow { readingTools }
            }
        }
        .padding(.horizontal, ReadToMePlayerBar.margin)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
        .background(palette.paper, ignoresSafeAreaEdges: [.horizontal, .bottom])
        .overlay(alignment: .top) {
            if joinsPlayer, let narrator {
                ReadToMeProgressLine(narrator: narrator, palette: palette)
            } else {
                Divider()
            }
        }
        // The track draws its own direction, so its places are measured and drawn from the left in every book.
        .environment(\.layoutDirection, .leftToRight)
        .onChange(of: isDragging) { _, dragging in
            // Only once `onEnded` has had its turn: it needs the page the finger was on, and SwiftUI does not say
            // which of the two comes first.
            if !dragging { Task { @MainActor in dragged = nil } }
        }
        .dsHaptic(.pageChosen, trigger: chosen)
        .accessibilityElement(children: .contain)
        .accessibilityAction(.escape, close)
    }

    // MARK: The row

    /// The row while it lies on Read to me's bar. From the width where the bar has its own page buttons, on a phone on its
    /// side and at the accessibility sizes, where they are in the bar's menu, the arrows would be a second pair.
    @ViewBuilder
    private var rowOnPlayer: some View {
        if keepsButtons && heightClass != .compact && !typeSize.isAccessibilitySize {
            ViewThatFits(in: .horizontal) {
                joinedRow(hasArrows: false)
                    .frame(minWidth: ReadToMePlayerBar.widthForPages - 2 * ReadToMePlayerBar.margin)
                joinedRow(hasArrows: true)
            }
        } else {
            joinedRow(hasArrows: false)
        }
    }

    private func joinedRow(hasArrows: Bool) -> some View {
        HStack(spacing: 4) {
            if hasArrows { turnButton(forward: book.isRightToLeft) }
            pageButton
                // In line with the words in Read to me's bar.
                .padding(.leading, hasArrows ? 0 : 14)
            Spacer(minLength: 0)
            transcriptButton
            if hasArrows { turnButton(forward: !book.isRightToLeft) }
        }
    }

    private func pageRow(@ViewBuilder tools: () -> some View) -> some View {
        HStack(spacing: 2) {
            turnButton(forward: book.isRightToLeft)
            if isWide {
                pageButton.fixedSize(horizontal: true, vertical: false).padding(.horizontal, 8)
                openTrack
            } else {
                pageButton
            }
            tools().opacity(isTakenOver ? 0 : 1)
            turnButton(forward: !book.isRightToLeft)
        }
        .overlay {
            if hasTrack && slot.width > 0 { scrubber }
        }
        .coordinateSpace(.named(readerRow))
        .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: isTakenOver)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { rowWidth = $0 }
    }

    private var hasTrack: Bool { pages.count > 1 && !hasReadToMeBar }
    /// The track lies open beside the page's number.
    private var isWide: Bool { hasTrack && rowWidth >= CGFloat(PageScrubber.openFrom) }
    /// The track has grown over the whole row, and everything else in it steps aside.
    private var isTakenOver: Bool { dragged != nil && !isWide }

    private func turnButton(forward: Bool) -> some View {
        let isOn = leaves.turning(forward: forward, from: position) != nil
        return Button { turn(forward) } label: {
            Image(systemName: forward == book.isRightToLeft ? "chevron.left" : "chevron.right")
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(ReaderBarButtonStyle())
        .accessibilityLabel(forward ? "Next page" : "Previous page")
        .accessibilityInputLabels(forward ? ["Next", "Forward", "Next page"] : ["Previous", "Back", "Previous page"])
        .accessibilityIdentifier(forward ? "reader.nextPage" : "reader.previousPage")
        .disabled(!isOn)
        .opacity(isTakenOver ? 0 : 1)
    }

    // MARK: The page

    private var pageButton: some View {
        let hasTrackUnderIt = hasTrack && !isWide
        let label = position.isAtEnd ? book.endLabel : pages[position.page].readerLabel
        let count = PageCount.text(number: pages[position.page].number, lastNumber: pages.last?.number ?? 0,
                                   isAtEnd: position.isAtEnd)
        let rating = shownRating
        return Button {
            // Lifting the finger from the track is no tap.
            if dragged == nil { choosePage() }
        } label: {
            pageText(label, full: rating.map { label + " · " + $0 } ?? count.map { label + " " + $0 } ?? label)
                // No minimum width: the row would take it as leave to press the number that small.
                .frame(maxWidth: hasReadToMeBar || isWide ? nil : .infinity)
                .overlay(alignment: .bottom) {
                    // The track takes no room, so the words stand in the middle of the row, level with the arrows.
                    if hasTrackUnderIt {
                        Color.clear
                            .frame(height: ReaderPageTrack.restingHeight)
                            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(readerRow)) } action: { slot = $0 }
                            .offset(y: 8)
                    }
                }
                .padding(.horizontal, hasTrackUnderIt ? 6 : 0)
                .padding(.vertical, hasTrackUnderIt ? 8 : 0)
                .frame(minHeight: 44)
                .opacity(isTakenOver ? 0 : 1)
                .contentShape(Rectangle())
        }
        .buttonStyle(ReaderBarButtonStyle())
        .contentShape(Rectangle())
        .highPriorityGesture(scrubbing(from: CGFloat(PageScrubber.reach)), including: hasTrackUnderIt ? .all : .subviews)
        .accessibilityLabel(label)
        .accessibilityInputLabels(["Pages", label])
        .accessibilityValue(rating ?? count ?? "")
        .accessibilityHint("Shows every page.")
        .modifier(PageAdjusting(isOn: voiceOverIsOn || switchControlIsOn, turn: turn, showPages: choosePage))
    }

    /// The rating is said once, quietly, with the cover. The person's own comic has none.
    private var shownRating: String? {
        guard !position.isAtEnd, pages[position.page].isCover else { return nil }
        return book.preview.rating.map { "Rated " + $0 }
    }

    /// At its full width, so Read to me's words give way before the page's number. At the accessibility sizes it can be
    /// too wide for the row by itself, and shrinks.
    private func pageText(_ label: String, full: String) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 4) {
                Text(full).lineLimit(1)
                Image(systemName: "chevron.up").imageScale(.small).accessibilityHidden(true)
            }
            Text(full).lineLimit(1)
            Text(label).lineLimit(1).minimumScaleFactor(0.5)
                .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
        }
        .font(.subheadline.weight(.semibold).monospacedDigit())
    }

    // MARK: The track

    /// The place of the open track in a wide row, where every touch scrubs. VoiceOver has the page control beside it.
    private var openTrack: some View {
        Color.clear
            .frame(height: 44)
            .contentShape(Rectangle())
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(readerRow)) } action: { slot = $0 }
            .gesture(scrubbing(from: 0))
            .accessibilityHidden(true)
    }

    private var scrubber: some View {
        GeometryReader { geometry in
            let height = geometry.size.height
            let shown = dragged ?? (position.isAtEnd ? pages.count - 1 : position.page)
            let share = trackShare(of: shown)
            let chapters = BookChapters(pages.map(\.chapter))
            ReaderPageTrack(place: isTakenOver ? trackInUse(height: height) : slot, share: share,
                            marks: chapters.starts.map(trackShare(of:)),
                            rightToLeft: book.isRightToLeft, knobScale: dragged != nil ? 1 : isWide ? 0.75 : 0,
                            palette: palette)
                // Only when the page changes from elsewhere: under the finger the knob is where the finger is.
                .animation(reduceMotion || dragged != nil ? nil : .easeOut(duration: 0.2), value: position)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: dragged != nil)
            let knob = trackInUse(height: height)
            let middle = knob.minX + share * (knob.width - ReaderPageTrack.knob) + ReaderPageTrack.knob / 2
            let previewWidth = ReaderPagePreview.width(hasChapters: !chapters.isEmpty)
            HStack(spacing: 0) {
                // The preview grows from its own foot, so its place is not part of what grows.
                Color.clear
                    .frame(width: min(max(0, middle - previewWidth / 2), max(0, geometry.size.width - previewWidth)),
                           height: 1)
                if let dragged, pages.indices.contains(dragged) {
                    ReaderPagePreview(page: pages[dragged], images: images, palette: palette,
                                      chapter: chapters.isEmpty ? nil : ReaderChapterName(of: dragged, in: pages, chapters))
                        .transition(reduceMotion ? .opacity
                                    : .opacity.combined(with: .scale(scale: 0.92, anchor: .bottom)))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            .offset(y: -height - 8)
            .animation(.easeOut(duration: 0.15), value: dragged != nil)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    /// A page's place along the track, from the left.
    private func trackShare(of page: Int) -> CGFloat {
        CGFloat(PageScrubber.share(of: page, count: pages.count, rightToLeft: book.isRightToLeft))
    }

    /// Where a finger moves the knob: along the open track, or along the whole row.
    private func trackInUse(height: CGFloat) -> CGRect {
        isWide ? slot : CGRect(x: 0, y: 0, width: rowWidth, height: height)
    }

    private func scrubbing(from distance: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: distance, coordinateSpace: .named(readerRow))
            .updating($isDragging) { _, dragging, _ in dragging = true }
            .onChanged { drag in
                guard dragged != nil || distance == 0
                        || PageScrubber.begins(x: Double(drag.translation.width), y: Double(drag.translation.height)) else {
                    return
                }
                let page = page(under: drag.location.x)
                if dragged != page { dragged = page }
            }
            .onEnded { drag in
                guard dragged != nil else { return }
                let page = page(under: drag.location.x)
                if page != position.page || position.isAtEnd { chosen += 1 }
                select(page)
                dragged = nil
            }
    }

    private func page(under x: CGFloat) -> Int {
        let track = trackInUse(height: 0)
        return PageScrubber.position(x: Double(x - track.minX - ReaderPageTrack.knob / 2),
                                     width: Double(track.width - ReaderPageTrack.knob), count: pages.count,
                                     rightToLeft: book.isRightToLeft)
    }

    // MARK: Reading

    @ViewBuilder
    private var readingTools: some View {
        if !position.isAtEnd {
            ReadToMeBar(context: readToMe, accent: palette.accent)
                // Its words matter more than how long the book is, where the row has no room for both.
                .layoutPriority(1)
            transcriptButton
        }
    }

    @ViewBuilder
    private var transcriptButton: some View {
        if !position.isAtEnd, let showTranscript, !pages[position.page].isWithheld,
           !pages[position.page].transcriptRuns.isEmpty {
            Button(action: showTranscript) {
                Image(systemName: "text.alignleft")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(ReaderBarButtonStyle())
            .accessibilityLabel("Transcript")
            .accessibilityInputLabels(["Transcript", "Words"])
            .accessibilityHint("Shows the words on this page.")
        }
    }
}

/// The page row's own measure, for the track and the finger on it.
private let readerRow = "reader.pageRow"

/// The row's symbols and words: they dim under the finger, and stay in their place, faint, where the book ends.
struct ReaderBarButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(isEnabled ? (configuration.isPressed ? 0.5 : 1) : 0.35)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: isEnabled)
    }
}

/// With VoiceOver and Switch Control the page control is what moves through the book: swiping up or down turns, and
/// every page is an action away.
private struct PageAdjusting: ViewModifier {
    let isOn: Bool
    let turn: (_ forward: Bool) -> Void
    let showPages: () -> Void

    @ViewBuilder
    func body(content: Content) -> some View {
        if isOn {
            content
                .accessibilityAdjustableAction { direction in
                    switch direction {
                    case .increment: turn(true)
                    case .decrement: turn(false)
                    @unknown default: break
                    }
                }
                .accessibilityAction(named: "Show every page", showPages)
        } else {
            content
        }
    }
}

/// The book as a line that fills up to the page on screen, with a knob and the chapters' marks while there is something
/// to drag.
private struct ReaderPageTrack: View {
    /// In the row, which is drawn from the left in every book.
    let place: CGRect
    /// The page's place along the track, from the left.
    let share: CGFloat
    /// Where the chapters start, in the same measure.
    let marks: [CGFloat]
    let rightToLeft: Bool
    let knobScale: CGFloat
    let palette: ReaderPalette

    static let knob: CGFloat = 18
    static let restingHeight: CGFloat = 3

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let hasKnob = knobScale > 0
        let height = hasKnob ? 4 : Self.restingHeight
        let travel = max(0, place.width - Self.knob)
        let read = rightToLeft ? 1 - share : share
        let ink = palette.ink
        ZStack(alignment: .leading) {
            Capsule()
                .fill(palette.controlEdge)
                .frame(height: height)
            Capsule()
                .fill(ink)
                .frame(width: hasKnob ? read * travel + Self.knob / 2 : max(height, read * place.width), height: height)
                .frame(maxWidth: .infinity, alignment: rightToLeft ? .trailing : .leading)
            if hasKnob {
                // Each where the middle of the knob is on that page.
                ForEach(marks, id: \.self) { mark in
                    Capsule()
                        .fill(ink)
                        .frame(width: 2, height: 10)
                        .offset(x: mark * travel + Self.knob / 2 - 1)
                }
            }
            Circle()
                .fill(ink)
                .frame(width: Self.knob, height: Self.knob)
                .scaleEffect(knobScale)
                .animation(reduceMotion ? nil : .spring(duration: 0.25, bounce: 0.2), value: knobScale)
                .offset(x: share * travel)
        }
        .frame(width: place.width, height: Self.knob)
        .offset(x: place.minX, y: place.midY - Self.knob / 2)
    }
}

/// The page under the finger, above the track.
private struct ReaderPagePreview: View {
    let page: PublishedBookPage
    let images: ReaderPageImages
    let palette: ReaderPalette
    /// Nil in a book without chapters.
    let chapter: ReaderChapterName?

    private static let picture: CGFloat = 88

    /// Wider where a chapter's name goes under the page's.
    static func width(hasChapters: Bool) -> CGFloat { hasChapters ? 144 : 104 }

    var body: some View {
        VStack(spacing: 6) {
            ReaderThumbnail(page: page, images: images)
                .frame(width: Self.picture, height: Self.picture * 1.5)
            VStack(spacing: 2) {
                Text(page.readerLabel)
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                if let chapter {
                    // As tall for every page, so the picture stays where it is as the finger moves along.
                    Text(chapter.words)
                        .font(.caption2)
                        .multilineTextAlignment(.center)
                        .lineLimit(2, reservesSpace: true)
                        .environment(\.layoutDirection, chapter.direction)
                }
            }
        }
        .padding(8)
        .frame(width: Self.width(hasChapters: chapter != nil))
        .background(palette.paper, in: RoundedRectangle(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.ink.opacity(0.25), lineWidth: 1) }
    }
}

/// A chapter's name in the comic's own language, and the way it is written; empty before the first chapter.
private struct ReaderChapterName {
    let words: AttributedString
    let direction: LayoutDirection

    init(of page: Int, in pages: [PublishedBookPage], _ chapters: BookChapters) {
        guard let group = chapters.groups.first(where: { $0.pages.contains(page) }), let name = group.name else {
            words = AttributedString()
            direction = .leftToRight
            return
        }
        // The transcript has the same words, with their language.
        let line = pages[group.pages.lowerBound].script.panels.lazy.flatMap(\.lines).first { $0.kind == .chapter }
        words = line.map { AttributedString(name, in: $0.language) } ?? AttributedString(name)
        direction = line.map { LayoutDirection(language: $0.language) } ?? .leftToRight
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
            if let picture = page.picture, let small = images.page(picture).standIn {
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
        .task(id: page.picture) {
            guard let picture = page.picture else { return }
            // A finger passing over a page does not load it; one that rests on it does.
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            await images.loadStandIn(picture, from: content)
        }
    }
}

/// The navigation bar's More menu.
struct ReaderMoreMenu: View {
    /// The comic's, over the link when it is shared.
    let title: String
    /// The page on the web. Without one, as for the person's own comic, only the reader's settings are here.
    let pageURL: URL?
    /// The comic's, when it can be kept offline.
    let offlineSlug: String?
    let safety: ComicSafety?
    let openSettings: () -> Void
    let openWeb: () -> Void
    /// Runs what it is given once the transcript's sheet has closed: Keep offline asks its question over the pages.
    let overPages: (@escaping () -> Void) -> Void
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?

    var body: some View {
        Menu {
            if let pageURL {
                ComicShareLink(published: pageURL, title: title) {
                    Label("Share this page", systemImage: "square.and.arrow.up")
                }
            }
            if let offlineSlug { KeepOfflineMenuItem(slug: offlineSlug, ask: offlineAsk, clearing: overPages) }
            Button("Reader settings", systemImage: "textformat.size", action: openSettings)
            if pageURL != nil { Button("Open in browser", systemImage: "safari", action: openWeb) }
            if let safety {
                Divider()
                ComicSafetyItems(safety: safety)
            }
        } label: {
            Label("More", systemImage: DSSymbol.more)
        }
        .accessibilityHint(hint)
        .accessibilityInputLabels(["More", "Reader options"])
        .accessibilityIdentifier("reader.more")
    }

    private var hint: String {
        if pageURL == nil { return safety == nil ? "Reader settings." : "Reader settings, report a picture." }
        return offlineSlug == nil ? "Share, settings, report and more." : "Share, keep offline, settings, report."
    }
}

/// Every page of the edition as a small picture, the current one marked. In a book with chapters each has its name over
/// its pages, where VoiceOver finds it among the headings.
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
        let chapters = BookChapters(pages.map(\.chapter))
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 150 : 92),
                                                 spacing: 16, alignment: .top)], spacing: 18) {
                        ForEach(chapters.groups) { group in
                            if group.name == nil {
                                cells(group.pages)
                            } else {
                                Section {
                                    cells(group.pages)
                                } header: {
                                    heading(ReaderChapterName(of: group.pages.lowerBound, in: pages, chapters))
                                }
                            }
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

    private func heading(_ chapter: ReaderChapterName) -> some View {
        Text(chapter.words)
            .font(.headline)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .environment(\.layoutDirection, chapter.direction)
            .padding(.top, 10)
            // As far in as the frame around the pages under it.
            .padding(.horizontal, 4)
            .foregroundStyle(DSColor.ink)
            .accessibilityAddTraits(.isHeader)
    }

    private func cells(_ range: Range<Int>) -> some View {
        ForEach(range, id: \.self) { index in
            cell(index)
                .id(index)
        }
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
                    .multilineTextAlignment(.center)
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
