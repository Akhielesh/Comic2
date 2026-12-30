import SwiftUI
import UIKit

/// Where a leaf's pages go on the screen: the whole surface, the area clear of the camera housing and the home
/// indicator (and of the bars, when they never hide), and the spread or single page inside it.
struct ReaderLeafLayout: Equatable {
    let surface: CGSize
    let area: CGRect
    let regions: ComicReadingArea
    /// What the bars cover of the area while they show. A whole page goes under them, a tap away from full view; words
    /// and buttons keep clear of them.
    let roomAbove: CGFloat
    let roomBelow: CGFloat
    /// What covers the top and the bottom of the surface while the bars show.
    let covered: EdgeInsets
    /// The room of a page that stands alone, without what Read to me's bar or a transcript under it takes from it.
    let alone: PageRoom
    /// The room a page's letters are drawn for: one side of a spread where the book has them. Read to me's bar takes
    /// nothing from it, so no page is drawn again when the bar comes or goes.
    let letterRoom: CGSize

    /// How a page of this shape lies: every view asks here. Read to me's bar coming or going never changes it.
    func fit(aspect: Double) -> PageFit { alone.fit(aspect: aspect) }

    /// The page's place on the surface.
    func region(for position: Int, in visible: Range<Int>, rightToLeft: Bool) -> CGRect {
        regions.region(for: position, in: visible, rightToLeft: rightToLeft)
            .offsetBy(dx: area.minX, dy: area.minY)
    }
}

/// A panel the reader has been asked to show closer.
struct ReaderPanelPlace: Equatable {
    let page: String
    let index: Int
    let place: NarrationPlace
}

/// What a page can ask of the reader.
struct ReaderPageActions {
    let turn: (_ forward: Bool) -> Void
    let tap: (ReaderTapZone) -> Void
    let showTranscript: () -> Void
    let openOriginal: (PublishedBookPage) -> Void
    let openWeb: (PublishedBookPage) -> Void
    /// The Studio, for the person's own comic; nil for a published one, whose page can open on the web instead.
    let openStudio: (() -> Void)?
    let retry: (ReaderPicture) -> Void
    /// The panel that shows closer now, on this page or another.
    let panel: ReaderPanelPlace?
    let zoomToPanel: (PublishedBookPage) -> Void
    let showWholePage: () -> Void
}

/// One page or a spread, laid out on the whole surface. It is as wide as the surface and at least as tall; a page
/// longer than the screen makes it taller, and the pager scrolls it.
struct ReaderLeafView: View {
    let pages: [PublishedBookPage]
    let visible: Range<Int>
    let layout: ReaderLeafLayout
    let rightToLeft: Bool
    let images: ReaderPageImages
    let palette: ReaderPalette
    let lastNumber: Int
    let actions: ReaderPageActions

    var body: some View {
        // From left to right on the screen, whichever way the book reads.
        let positions = visible.sorted { region($0).minX < region($1).minX }
        let hasControls = positions.contains { pages[$0].hasReaderControls(images: images) }
        let left = positions.first.map { region($0) } ?? .zero
        let right = positions.last.map { region($0) } ?? .zero
        HStack(alignment: .top, spacing: positions.count > 1 ? max(0, right.minX - left.maxX) : 0) {
            ForEach(positions, id: \.self) { position in
                let place = region(position)
                ReaderPageView(page: pages[position], size: place.size, layout: layout,
                               spine: positions.count > 1 ? (position == positions.first ? .trailing : .leading) : .center,
                               lastNumber: lastNumber, images: images, palette: palette, actions: actions)
                    .frame(width: place.width)
                    .frame(minHeight: place.height)
            }
        }
        .padding(.leading, left.minX)
        .padding(.top, left.minY)
        .padding(.bottom, max(0, layout.surface.height - left.maxY))
        .frame(width: layout.surface.width, alignment: .topLeading)
        .fixedSize(horizontal: false, vertical: true)
        // The pager leaves the taps on a page with buttons to the page: its buttons first, then the zones around them.
        .contentShape(Rectangle())
        .onTapGesture { point in
            actions.tap(ReaderTapZone(x: Double(point.x), width: Double(layout.surface.width),
                                      rightToLeft: rightToLeft))
        }
        // On any other page every touch is the pager's: turning, zooming and showing the bars.
        .allowsHitTesting(hasControls)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
    }

    private func region(_ position: Int) -> CGRect {
        layout.region(for: position, in: visible, rightToLeft: rightToLeft)
    }
}

/// One page of a column (`ReaderColumn`), in the place the column has for it: its picture fills the place, and words that
/// stand there instead are in the middle of it and say how much room they need.
struct ReaderColumnPage: View {
    let page: PublishedBookPage
    let layout: ReaderLeafLayout
    /// The column's own place across the screen.
    let left: CGFloat
    let width: CGFloat
    let images: ReaderPageImages
    let palette: ReaderPalette
    let lastNumber: Int
    let actions: ReaderPageActions
    /// How tall the words are; nil where there are none.
    let needs: (CGFloat?) -> Void

    var body: some View {
        let hasControls = page.hasReaderControls(images: images)
        Group {
            if hasControls || page.isWithheld {
                content
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { needs($0) }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    .onTapGesture { point in
                        actions.tap(ReaderTapZone(x: Double(left + point.x), width: Double(layout.surface.width),
                                                  rightToLeft: false))
                    }
            } else {
                content.onAppear { needs(nil) }
            }
        }
        // As on a leaf: what is not a button belongs to the column.
        .allowsHitTesting(hasControls)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
    }

    private var content: some View {
        ReaderPageView(page: page, size: CGSize(width: width, height: layout.area.height), layout: layout, spine: .center,
                       lastNumber: lastNumber, images: images, palette: palette, actions: actions)
    }
}

extension PublishedBookPage {
    /// Whether the page shows buttons: an original layout to open, or a picture to try again.
    @MainActor
    func hasReaderControls(images: ReaderPageImages) -> Bool {
        if isWithheld { return false }
        guard !images.needsOriginal(self), let picture else { return true }
        return images.page(picture).problem != nil && images.page(picture).picture == nil
    }
}

/// One page in its place: the art, or why there is none.
private struct ReaderPageView: View {
    let page: PublishedBookPage
    let size: CGSize
    let layout: ReaderLeafLayout
    /// The side the page meets its neighbour on, in a spread.
    let spine: HorizontalAlignment
    let lastNumber: Int
    let images: ReaderPageImages
    let palette: ReaderPalette
    let actions: ReaderPageActions

    /// What the bars cover, so a page's words and buttons stay between them.
    private var room: EdgeInsets {
        EdgeInsets(top: layout.roomAbove, leading: 0, bottom: layout.roomBelow, trailing: 0)
    }

    /// A column gives every page its place; on a leaf the page is at least as tall as the screen.
    private var isInColumn: Bool { layout.alone.isColumn }

    var body: some View {
        content
            .frame(maxWidth: .infinity, minHeight: isInColumn ? 0 : size.height, maxHeight: isInColumn ? .infinity : nil,
                   alignment: Alignment(horizontal: spine, vertical: .center))
    }

    @ViewBuilder
    private var content: some View {
        if page.isWithheld {
            ReaderPageNote(title: "This page is not shown", symbol: "eye.slash", page: page, palette: palette)
                .padding(room)
        } else if images.needsOriginal(page) {
            composed
        } else if let picture = page.picture {
            let fit = layout.fit(aspect: aspect(picture))
            ReaderPageArt(page: page, image: images.page(picture), places: images.places(of: page), fit: fit, limit: size,
                          lastNumber: lastNumber, palette: palette, actions: actions, covered: layout.covered,
                          canZoom: fit == .whole, isInColumn: isInColumn, noteRoom: room)
        } else {
            ReaderPageNote(title: "This page has no picture", symbol: "photo", page: page, palette: palette) {
                ReaderElsewhereButton(page: page, actions: actions)
            }
            .padding(room)
        }
    }

    /// The original layout is a web page, so without a connection the words are the transcript's.
    private var isOffline: Bool { OfflineLibrary.shared.connection == .none }
    private var hasTranscriptButton: Bool { isOffline || actions.openStudio != nil }

    /// A page only the web's layout can put together, or that could not be drawn here: its art, and the way to the
    /// original.
    private var composed: some View {
        VStack(spacing: 14) {
            if let picture = page.picture, picture.art != nil {
                ReaderPageArt(page: page, image: images.page(picture), places: images.places(of: page), fit: .whole,
                              limit: CGSize(width: size.width,
                                            height: max(120, size.height - (actions.openStudio == nil ? 190 : 252)
                                                        - layout.roomAbove - layout.roomBelow)),
                              lastNumber: lastNumber, palette: palette, actions: actions, covered: layout.covered, canZoom: false,
                              offersTranscript: !hasTranscriptButton)
            }
            Group {
                if hasTranscriptButton {
                    Button("Show transcript", systemImage: "text.alignleft") { actions.showTranscript() }
                } else {
                    Button("Read original layout", systemImage: "book") { actions.openOriginal(page) }
                }
                if let openStudio = actions.openStudio { Button("Open in the studio", action: openStudio) }
            }
            .buttonStyle(OutlineButtonStyle(words: palette.ink, edge: palette.controlEdge))
            Text(wholePageNote)
                .font(.subheadline)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 20)
        // The bars often show here, so the button and the note stay between them.
        .padding(room)
    }

    private var wholePageNote: String {
        if isOffline { return "The whole page needs a connection. Its words are in the transcript." }
        return actions.openStudio == nil ? "The whole page shows in its original layout." : "The whole page shows in the studio."
    }

    private func aspect(_ picture: ReaderPicture) -> Double {
        let image = images.page(picture)
        guard let size = (image.picture ?? image.standIn)?.size, size.height > 0 else {
            // A page of a vertical comic is as wide as the others while it is on its way.
            return layout.alone.manner.isVertical ? images.pageAspect ?? 0 : 0
        }
        return Double(size.width / size.height)
    }
}

/// A page's artwork in its frame, from the first moment: its small copy or a sheet of paper while it loads, and a
/// retry of its own when it could not.
private struct ReaderPageArt: View {
    let page: PublishedBookPage
    let image: ReaderPageImage
    /// Where the page's panels and balloons are on it.
    let places: SheetPlaces
    let fit: PageFit
    let limit: CGSize
    let lastNumber: Int
    let palette: ReaderPalette
    let actions: ReaderPageActions
    let covered: EdgeInsets
    /// Whether the page may come closer to a panel. One that is longer than the screen scrolls instead.
    let canZoom: Bool
    /// The page fills the place it has in a column.
    var isInColumn = false
    /// What the bars cover of the whole page. A page with buttons under its art keeps that room itself.
    var noteRoom = EdgeInsets()
    /// Not where such a button stands under the art already.
    var offersTranscript = true
    /// The page's place was empty for a moment, so its picture fades in.
    @State private var wasEmpty = false

    private var panel: NarrationPlace? { actions.panel?.page == page.id ? actions.panel?.place : nil }

    var body: some View {
        // The small copy only stands in while the page is on its way; once that failed, the page says so.
        let picture = image.picture ?? (image.problem == nil ? image.standIn : nil)
        if picture == nil, let problem = image.problem {
            note(on: problem)
        } else {
            // One element around the paper and the picture, so VoiceOver stays on the page when its picture comes.
            ZStack {
                if let picture {
                    art(picture)
                } else {
                    ReaderPagePlaceholder(fillsPlace: isInColumn).onAppear { wasEmpty = true }
                }
            }
            .modifier(ReaderArtFrame(fit: fit, limit: limit,
                                     aspect: picture.map { $0.size.width / max(1, $0.size.height) } ?? 2.0 / 3.0))
            .modifier(ReaderPageAccessibility(page: page, lastNumber: lastNumber, actions: actions, isWaiting: picture == nil,
                                              hasPanels: canZoom && !places.places(of: page.panels).allSatisfy(\.isWholePage),
                                              isCloser: panel != nil))
        }
    }

    private func art(_ picture: UIImage) -> some View {
        Image(uiImage: picture)
            .resizable()
            // Its place in a column is on whole pixels, which its own shape is not.
            .modifier(ReaderShape(isFree: isInColumn))
            .accessibilityIgnoresInvertColors()
            .narrationHighlight(page: page, places: places, covered: covered, canZoom: canZoom, askedFor: panel)
            .modifier(ReaderArtArrival(isLate: wasEmpty))
    }

    private func note(on problem: PageLoadProblem) -> some View {
        ReaderPageNote(title: problem == .offline ? "You’re offline" : "This page couldn’t load",
                       symbol: problem == .offline ? "wifi.slash" : "photo",
                       message: problem == .offline ? offlineNote : nil,
                       page: page, palette: palette) {
            Button("Try again") { if let picture = page.picture { actions.retry(picture) } }
                .accessibilityIdentifier("reader.page.retry")
            // Its words came with the comic.
            if offersTranscript, !page.transcriptRuns.isEmpty {
                Button("Show transcript") { actions.showTranscript() }
            }
            if problem == .failed { ReaderElsewhereButton(page: page, actions: actions) }
        }
        .padding(noteRoom)
    }

    private var offlineNote: String {
        actions.openStudio == nil
            ? "This page isn’t saved for offline reading. It shows by itself once you’re back online."
            : "This page needs a connection."
    }
}

/// Keeps the art in its own shape or in `aspect`, unless the place it has in a column gives it one.
private struct ReaderShape: ViewModifier {
    let isFree: Bool
    var aspect: CGFloat?

    func body(content: Content) -> some View {
        if isFree { content } else { content.aspectRatio(aspect, contentMode: .fit) }
    }
}

/// Where else the page can be seen: its own page on the web or, for the person's own comic, the Studio.
private struct ReaderElsewhereButton: View {
    let page: PublishedBookPage
    let actions: ReaderPageActions

    var body: some View {
        if let openStudio = actions.openStudio {
            Button("Open in the studio", action: openStudio)
        } else {
            Button("Open in browser") { actions.openWeb(page) }
        }
    }
}

/// A picture that comes after its place was on the screen fades in. One that is ready is there at once.
private struct ReaderArtArrival: ViewModifier {
    let isLate: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hasArrived = false

    func body(content: Content) -> some View {
        content
            .opacity(isLate && !hasArrived && !reduceMotion ? 0 : 1)
            .onAppear { withAnimation(.easeOut(duration: 0.2)) { hasArrived = true } }
    }
}

/// The art's size on the screen. A whole page gets its exact size, because the leaf around it is as tall as it wants to
/// be and would otherwise let the art grow past the screen.
private struct ReaderArtFrame: ViewModifier {
    let fit: PageFit
    let limit: CGSize
    let aspect: CGFloat

    func body(content: Content) -> some View {
        let width = min(limit.width, limit.height * aspect)
        content
            .frame(width: fit == .whole ? width : nil, height: fit == .whole ? width / max(0.01, aspect) : nil)
            .frame(maxWidth: fit == .whole ? nil : CGFloat(PageFit.widest))
    }
}

/// How VoiceOver reads a page: one element with the page's number, its words in reading order, each in its own
/// language, and what can be done with it as actions, the turns first. The pager adds the Pages rotor.
private struct ReaderPageAccessibility: ViewModifier {
    let page: PublishedBookPage
    let lastNumber: Int
    let actions: ReaderPageActions
    /// Nothing of the picture shows yet.
    let isWaiting: Bool
    /// The page has panels to go through.
    let hasPanels: Bool
    /// One of them fills the screen.
    let isCloser: Bool

    @Environment(\.readToMeActions) private var readToMe
    @Environment(\.isReadingAloud) private var isReadingAloud

    func body(content: Content) -> some View {
        content
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isImage)
            .accessibilityLabel(page.spokenLabel(lastNumber: lastNumber))
            .accessibilityValue(Text(isWaiting ? page.spokenWhileLoading : page.spokenTranscript))
            .accessibilityHint("Swipe up or down to turn.")
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: actions.turn(true)
                case .decrement: actions.turn(false)
                @unknown default: break
                }
            }
            .accessibilityActions {
                Button("Next page") { actions.turn(true) }
                Button("Previous page") { actions.turn(false) }
                if let readToMe {
                    Button(isReadingAloud ? "Stop reading" : "Read to me", action: readToMe.toggle)
                }
                Button("Show transcript", action: actions.showTranscript)
                if hasPanels, !isWaiting {
                    Button("Zoom to panel") { actions.zoomToPanel(page) }
                    if isCloser { Button("Whole page", action: actions.showWholePage) }
                }
            }
            .accessibilityIdentifier(isWaiting ? PublishedBookPage.waitingIdentifier(of: page.artworkIdentifier)
                                                : page.artworkIdentifier)
    }
}

extension PublishedBookPage {
    private static let artworkEnding = " artwork"

    /// The picture's name for VoiceOver's rotor and the UI tests.
    var artworkIdentifier: String { readerLabel + Self.artworkEnding }

    /// The name the same page has as long as nothing of its picture shows.
    static func waitingIdentifier(of artwork: String) -> String {
        String(artwork.dropLast(artworkEnding.count)) + " waiting"
    }

    /// "Page 5 of 12", or "Cover".
    func spokenLabel(lastNumber: Int) -> String {
        number == 0 ? readerLabel : "\(readerLabel) of \(max(number, lastNumber))"
    }

    /// The page's words can be heard before its picture is there.
    var spokenWhileLoading: AttributedString {
        AttributedString(transcriptRuns.isEmpty ? "The picture is still loading." : "The picture is still loading. ") + spokenTranscript
    }

    /// The page's words, each run marked with its language so it is pronounced in it.
    var spokenTranscript: AttributedString {
        var passage = AttributedString()
        for run in transcriptRuns {
            var part = AttributedString(run.text)
            part.languageIdentifier = run.language
            passage.append(part)
        }
        return passage
    }
}

/// A sheet of paper the size a page usually is, or its place in a column. It shows that it is loading only once that has
/// taken a moment.
private struct ReaderPagePlaceholder: View {
    let fillsPlace: Bool
    @State private var isSlow = false

    var body: some View {
        Rectangle()
            .fill(DSColor.muted.opacity(0.12))
            .modifier(ReaderShape(isFree: fillsPlace, aspect: 2.0 / 3.0))
            .overlay {
                if isSlow { ProgressView() }
            }
            .task {
                try? await Task.sleep(for: .seconds(2))
                if !Task.isCancelled { isSlow = true }
            }
    }
}

/// Words in the page's place, with what can be done about it.
private struct ReaderPageNote<Actions: View>: View {
    let title: String
    let symbol: String
    var message: String?
    let page: PublishedBookPage
    let palette: ReaderPalette
    @ViewBuilder let actions: () -> Actions
    @Environment(\.dynamicTypeSize) private var typeSize

    init(title: String, symbol: String, message: String? = nil, page: PublishedBookPage, palette: ReaderPalette,
         @ViewBuilder actions: @escaping () -> Actions) {
        self.title = title
        self.symbol = symbol
        self.message = message
        self.page = page
        self.palette = palette
        self.actions = actions
    }

    var body: some View {
        VStack(spacing: 14) {
            // The largest text needs the room for the words and the buttons.
            if !typeSize.isAccessibilitySize {
                Image(systemName: symbol)
                    .font(.largeTitle)
                    .accessibilityHidden(true)
            }
            VStack(spacing: 6) {
                Text(page.readerLabel).font(.subheadline)
                Text(title).font(.headline)
                if let message { Text(message).font(.subheadline) }
            }
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            VStack(spacing: 10) { actions() }
                .buttonStyle(OutlineButtonStyle(words: palette.ink, edge: palette.controlEdge))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(24)
        .frame(maxWidth: 420)
    }
}

extension ReaderPageNote where Actions == EmptyView {
    init(title: String, symbol: String, page: PublishedBookPage, palette: ReaderPalette) {
        self.init(title: title, symbol: symbol, page: page, palette: palette) { EmptyView() }
    }
}
