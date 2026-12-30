import SwiftUI

/// After the last page (§ 5.7), in three levels: the next story, or the day the next issue arrives; the same one again
/// and sharing it; then, as plain rows, a new comic in an Original's style, the way to the Library, and last reporting or
/// hiding it. One button is filled, the first there is. Nothing on it spends. The author's credits stand in the place of
/// the byline, with the cast under them. The person's own comic says how much of it is drawn, what comes next in the
/// Studio, and can be read again.
struct ReaderEndCard: View {
    let title: String
    let facts: ReaderBookFacts
    /// Nil for the person's own comic, which has no page to share.
    let shareURL: URL?
    /// "The End", or how far the person's own comic is drawn.
    let words: String
    let isOwn: Bool
    let next: ReaderNextStory
    /// The voice read the comic to its end, so the next one can be read aloud too.
    let endedByVoice: Bool
    let layout: ReaderLeafLayout
    /// What the note about a hidden comic takes above the bottom bar; 0 while there is none.
    let noteHeight: CGFloat
    let palette: ReaderPalette
    /// Opens the next story, and reads it aloud when asked.
    let openNext: (LibraryComic, _ aloud: Bool) -> Void
    let readAgain: () -> Void
    let goToLibrary: () -> Void
    /// Starts a comic in this one's art style; nil when that is not offered.
    let startLikeThis: (() -> Void)?
    let close: () -> Void

    /// Once a note has stood here its place stays free, so nothing moves back under a finger when it goes.
    @State private var keptForNote: CGFloat = 0
    /// So does the line under the way on, once there was no connection.
    @State private var keepsOfflineLine = false
    /// What the line about the next issue takes from its cover.
    @ScaledMetric(relativeTo: .headline) private var comingLine: CGFloat = 30
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.comicSafety) private var safety
    @Environment(\.seriesWaysOn) private var seriesWaysOn
    @Environment(\.ownComicOnward) private var onward
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var top: CGFloat { layout.covered.top + 8 }
    private var bottom: CGFloat { layout.covered.bottom + 12 + max(keptForNote, noteHeight) }
    /// What the bars, and a note above them, leave of the screen.
    private var room: CGFloat { max(0, layout.surface.height - top - bottom) }

    /// A phone on its side: the story beside the buttons.
    private var isShort: Bool {
        !typeSize.isAccessibilitySize && layout.surface.height < 500 && layout.area.width >= 560
    }

    var body: some View {
        OfferedHeight(height: room) {
            if let starring = facts.starring, !typeSize.isAccessibilitySize {
                // The cover gives way to the cast's names, and they to the rest of the card.
                ViewThatFits(in: .vertical) {
                    card(starring: starring)
                    card(starring: nil)
                }
            } else {
                card(starring: facts.starring)
            }
        }
        .padding(.horizontal, 24)
        .padding(.leading, layout.area.minX)
        .padding(.trailing, max(0, layout.surface.width - layout.area.maxX))
        // Clear of the bars, which always show here.
        .padding(.top, top)
        .padding(.bottom, bottom)
        .frame(width: layout.surface.width)
        .frame(minHeight: layout.surface.height)
        // As tall as it needs to be. Else it gives way to the height it is offered, which is the one its host knew before,
        // and a card taller than the screen runs over both ends of its place.
        .fixedSize(horizontal: false, vertical: true)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
        .buttonStyle(EndCardButtonStyle())
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: next)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: noteHeight)
        .onChange(of: noteHeight, initial: true) { _, height in keptForNote = max(keptForNote, height) }
    }

    private func card(starring: StarringLine?) -> some View {
        let columns = isShort ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: 20))
        return columns {
            VStack(spacing: 20) {
                heading(starring: starring)
                if !isOwn { story }
            }
            .frame(maxWidth: 360)
            .accessibilityElement(children: .contain)
            Group {
                if isOwn { ownActions } else { actions }
            }
            .frame(maxWidth: 360)
            .accessibilityElement(children: .contain)
        }
    }

    private func heading(starring: StarringLine?) -> some View {
        VStack(spacing: 4) {
            Text(words)
                .font(.system(.largeTitle, design: .serif, weight: .bold))
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("reader.end")
            Text(title)
                .font(.system(.headline, design: .serif, weight: .bold))
            Group {
                if let credits = facts.credits {
                    Text(AttributedString(credits, in: facts.language))
                        .environment(\.layoutDirection, LayoutDirection(language: facts.language))
                        .accessibilityIdentifier("reader.end.credits")
                } else if !isOwn {
                    Text(facts.creator.map { "By \($0)" } ?? "Made in Comic Studio")
                }
                if let starring {
                    Text(spoken(starring))
                        .accessibilityIdentifier("reader.end.starring")
                }
            }
            .font(.subheadline)
        }
        .multilineTextAlignment(.center)
        // The navigation bar has the title too.
        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// The names in the comic's own language, the words around them in the app's.
    private func spoken(_ starring: StarringLine) -> AttributedString {
        starring.parts.reduce(into: AttributedString()) { line, part in
            switch part {
            case .words(let words): line += AttributedString(words)
            case .name(let name): line += AttributedString(name, in: facts.language)
            }
        }
    }

    // MARK: The next story

    @ViewBuilder
    private var story: some View {
        switch next {
        case .looking:
            storyPlace.transition(.opacity)
        case .nothing:
            libraryButton.transition(.opacity)
        case .story(let offer):
            VStack(spacing: 10) {
                nextButton(offer)
                if endedByVoice, LibraryStore.shared.details[offer.comic.id]?.readsAloud != false {
                    Button { openNext(offer.comic, true) } label: {
                        label("Read the next one to me", symbol: "speaker.wave.2.fill")
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityHint("Opens the next story and reads it aloud.")
                    .accessibilityInputLabels(["Read the next one to me", "Read to me"])
                    .accessibilityIdentifier("reader.end.readNext")
                }
            }
            .transition(.opacity)
        case .coming(let issue):
            coming(issue).transition(.opacity)
        }
    }

    /// The next issue and its day, with the way into the person's calendar and to the series. It takes the room that was
    /// held while the series was asked, its cover giving way to the words, so the buttons below stay where they are.
    private func coming(_ next: UpcomingIssue) -> some View {
        ZStack {
            if !typeSize.isAccessibilitySize { storyPlace.hidden() }
            if typeSize.isAccessibilitySize {
                comingWords(next, showsCover: showsCover)
            } else {
                ViewThatFits(in: .vertical) {
                    comingWords(next, showsCover: true)
                    comingWords(next, showsCover: false)
                }
            }
        }
    }

    private func comingWords(_ next: UpcomingIssue, showsCover: Bool) -> some View {
        let isBeside = !typeSize.isAccessibilitySize
        let pair = isBeside ? AnyLayout(HStackLayout(spacing: 10)) : AnyLayout(VStackLayout(spacing: 10))
        return VStack(spacing: 10) {
            if showsCover, let comic = next.issue.comic {
                let tallest = Self.coverHeight(on: layout.surface)
                // The words under the title name it, and the button below leads to the same page.
                Button { seriesWaysOn?.openSeries(next.series) } label: {
                    LibraryCoverArt(comic: comic, longEdge: Self.longEdge(of: comic, on: layout.surface), alignment: .center)
                        .aspectRatio(Self.shape(of: comic), contentMode: .fit)
                        .frame(minHeight: isBeside ? 44 : tallest, idealHeight: isBeside ? 64 : tallest,
                               maxHeight: isBeside ? tallest - comingLine : tallest)
                }
                .disabled(!next.opensSeries)
                .accessibilityHidden(true)
            }
            Text(next.words())
                .font(.headline)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(next.spoken())
                .accessibilityIdentifier("reader.end.arrives")
            pair {
                if next.release != nil {
                    Button { seriesWaysOn?.addToCalendar(next) } label: {
                        filledLabel("Add to Calendar", fillsHeight: isBeside)
                    }
                    .accessibilityHint("Opens a new event for you to save.")
                    .accessibilityInputLabels(["Add to Calendar", "Calendar"])
                    .accessibilityIdentifier("reader.end.calendar")
                }
                if next.opensSeries {
                    Button { seriesWaysOn?.openSeries(next.series) } label: {
                        // The filled button of the card, when there is no day for the calendar.
                        if next.release == nil {
                            ReaderPrimaryLabel(title: "See the series", palette: palette)
                        } else {
                            label("See the series", symbol: "rectangle.stack", fillsHeight: isBeside)
                        }
                    }
                    .accessibilityHint("Shows all issues.")
                    .accessibilityInputLabels(["See the series", "Series", "All issues"])
                    .accessibilityIdentifier("reader.end.series")
                }
                if !next.hasButton { libraryButton }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The cover and the button's words are one button, so a tap on the cover opens the story too.
    private func nextButton(_ offer: NextStoryOffer) -> some View {
        Button { openNext(offer.comic, false) } label: {
            VStack(spacing: 0) {
                VStack(spacing: 6) {
                    if showsCover {
                        let longEdge = Self.longEdge(of: offer.comic, on: layout.surface)
                        inCoverPlace(LibraryCoverArt(comic: offer.comic, longEdge: longEdge, alignment: .center),
                                     of: offer.comic)
                    }
                    if offer.issue != nil {
                        Text(offer.comic.title)
                            .font(.system(.subheadline, design: .serif, weight: .bold))
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.bottom, showsCover || offer.issue != nil ? 12 : 0)
                // The gap belongs to the button, but not the paper beside the cover, where a tap turns back.
                .contentShape(Rectangle())
                ReaderPrimaryLabel(title: offer.label, palette: palette)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
        }
        .accessibilityLabel(offer.spokenLabel)
        .accessibilityHint("Opens the next story.")
        .accessibilityInputLabels(["Next", "Next story", offer.comic.title])
        .accessibilityIdentifier("reader.end.next")
    }

    /// The same place while the story is looked for, so the buttons stay where they are when it comes.
    private var storyPlace: some View {
        VStack(spacing: 12) {
            if showsCover {
                let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)
                inCoverPlace(shape.fill(DSColor.paperRaised)
                    .overlay { shape.strokeBorder(palette.ink.opacity(0.16), lineWidth: 1) }, of: nil)
            }
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(palette.ink.opacity(0.08))
                .frame(height: 48)
        }
        .accessibilityHidden(true)
    }

    /// At the largest text sizes the words need the room.
    private var showsCover: Bool { typeSize <= .accessibility3 }

    /// The cover takes what the words and the buttons leave, so the whole card fits a common iPhone. It gets no smaller
    /// than its ideal height for the cast's names. At the accessibility sizes the card scrolls anyway, and the cover
    /// keeps its size.
    private func inCoverPlace(_ cover: some View, of comic: LibraryComic?) -> some View {
        let tallest = Self.coverHeight(on: layout.surface)
        return cover
            .aspectRatio(Self.shape(of: comic), contentMode: .fit)
            .frame(minHeight: typeSize.isAccessibilitySize ? tallest : 56,
                   idealHeight: typeSize.isAccessibilitySize ? tallest : 96, maxHeight: tallest)
    }

    private static func shape(of comic: LibraryComic?) -> CGFloat { comic?.isLandscape == true ? 3 / 2 : 3 / 4 }

    private static func coverHeight(on surface: CGSize) -> CGFloat {
        min(surface.width, surface.height) >= 700 ? 240 : 176
    }

    /// The size the cover is decoded for, also when it is asked for before the card shows.
    static func longEdge(of comic: LibraryComic, on surface: CGSize) -> CGFloat {
        coverHeight(on: surface) * max(1, shape(of: comic))
    }

    /// The card's filled button where nothing about a next story is it.
    private var libraryButton: some View {
        Button(action: goToLibrary) { ReaderPrimaryLabel(title: Self.libraryTitle, palette: palette) }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("reader.end.library")
    }

    private static let libraryTitle = "More from the Library"

    // MARK: The other ways on

    /// Whether the next story, or what is said of the next issue, has the card's filled button.
    private var hasPrimaryAbove: Bool {
        switch next {
        case .looking, .story: return true
        case .coming(let issue): return issue.hasButton
        case .nothing: return false
        }
    }

    private var actions: some View {
        let isBeside = !typeSize.isAccessibilitySize
        let pair = isBeside ? AnyLayout(HStackLayout(spacing: 10)) : AnyLayout(VStackLayout(spacing: 10))
        return VStack(spacing: 10) {
            pair {
                readAgainButton(fillsHeight: isBeside)
                if let shareURL {
                    ComicShareLink(published: shareURL, title: title) {
                        label("Share", symbol: "square.and.arrow.up", fillsHeight: isBeside)
                    }
                    .accessibilityHint("Shares a link to \(title).")
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 0) {
                rows.buttonStyle(EndCardRowStyle(ink: palette.ink))
                if let safety { reportOrHide(safety) }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    /// Without an outline, so that they stand back behind the buttons above.
    @ViewBuilder
    private var rows: some View {
        if let startLikeThis {
            Button(action: startLikeThis) { rowLabel("Start a comic like this", symbol: "paintbrush") }
                .accessibilityHint("Makes a new comic in this art style.")
                .accessibilityInputLabels(["Start a comic", "Start a comic like this"])
                .accessibilityIdentifier("reader.end.startLikeThis")
        }
        if hasPrimaryAbove {
            Button(action: goToLibrary) { rowLabel(Self.libraryTitle, symbol: "books.vertical") }
                .accessibilityIdentifier("reader.end.library")
                // It moves up into the filled button's place, and is never seen in both.
                .transition(.identity)
        }
    }

    private func readAgainButton(fillsHeight: Bool = false) -> some View {
        Button(action: readAgain) { label("Read again", symbol: "arrow.counterclockwise", fillsHeight: fillsHeight) }
            .accessibilityIdentifier("reader.end.readAgain")
    }

    // MARK: The person's own comic

    private var ownActions: some View {
        VStack(spacing: 10) {
            if let onward {
                wayOn(onward)
                readAgainButton()
            } else {
                readAgainButton()
                Button(action: close) { ReaderPrimaryLabel(title: "Close", palette: palette) }
                    .accessibilityHint("Back to where you were.")
                    .accessibilityInputLabels(["Close", "Done"])
                    .accessibilityIdentifier("reader.end.close")
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    /// What comes next in the Studio, as the comic's card in My comics says it, or the way back to a Studio that lies
    /// under the reader. The cross in the bar closes.
    private func wayOn(_ onward: OwnComicOnward) -> some View {
        let way = onward.way
        return VStack(spacing: 6) {
            Button { onward.open(way.path) } label: {
                if way.isOn {
                    ReaderPrimaryLabel(title: way.words, palette: palette)
                } else {
                    offLabel(way.words)
                }
            }
            .disabled(!way.isOn)
            // While it is off a tap on it does nothing. The paper behind it would take the tap and turn back.
            .gesture(TapGesture(), including: way.isOn ? .subviews : .all)
            .accessibilityHint(way.isOn ? way.hint : OwnComicWayOn.needsConnection)
            .accessibilityInputLabels(way.names)
            .accessibilityIdentifier("reader.end.onward")
            if !way.isOn || keepsOfflineLine {
                Text(OwnComicWayOn.needsConnection)
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                    .opacity(way.isOn ? 0 : 1)
                    .accessibilityHidden(way.isOn)
            }
        }
        .onChange(of: way.isOn, initial: true) { _, isOn in
            if !isOn { keepsOfflineLine = true }
        }
    }

    @ViewBuilder
    private func reportOrHide(_ safety: ComicSafety) -> some View {
        if safety.canHide {
            Menu {
                ComicSafetyItems(safety: safety)
            } label: {
                quietLabel("Report or hide")
            }
            .menuStyle(.button)
            .accessibilityHint("Report this comic, or hide it on this \(OnDeviceWords.deviceName).")
            .accessibilityInputLabels(["Report or hide", "Report", "Hide", "More"])
            .accessibilityIdentifier("reader.end.more")
        } else {
            // One thing to do needs no menu.
            Button(action: safety.report) { quietLabel(ComicSafetyItems.reportTitle) }
                .accessibilityHint("Tells DreamStream what’s wrong with it.")
                .accessibilityInputLabels([ComicSafetyItems.reportTitle, "Report"])
                .accessibilityIdentifier("comic.report")
        }
    }

    private func quietLabel(_ title: String) -> some View {
        Text(title)
            .font(.footnote.weight(.semibold))
            .underline()
            .multilineTextAlignment(.center)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
    }

    /// A row across the card, under the buttons: a glyph and words in ink, and nothing around them until it is touched.
    private func rowLabel(_ title: String, symbol: String) -> some View {
        titled(title, symbol: symbol)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape([.interaction, .hoverEffect], RoundedRectangle(cornerRadius: 10, style: .continuous))
            .hoverEffect(.highlight)
    }

    /// `ReaderPrimaryLabel` while there is nothing to open: in the same place, and as tall.
    private func offLabel(_ title: String) -> some View {
        Text(title)
            .font(.headline)
            .foregroundStyle(palette.ink.opacity(0.75))
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(palette.ink.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    /// `ReaderPrimaryLabel` beside an outlined button: in that one's size, and as tall as it.
    private func filledLabel(_ title: String, fillsHeight: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        return Text(title)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(palette.paper)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48, maxHeight: fillsHeight ? .infinity : nil)
            .background(palette.ink, in: shape)
            .contentShape([.interaction, .hoverEffect], shape)
            .hoverEffect(.highlight)
    }

    /// An outlined button, as wide as its place and, beside another, as tall as that one.
    private func label(_ title: String, symbol: String, fillsHeight: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        return titled(title, symbol: symbol)
            .frame(maxWidth: .infinity, minHeight: 48, maxHeight: fillsHeight ? .infinity : nil)
            .overlay { shape.strokeBorder(palette.controlEdge, lineWidth: 1) }
            .contentShape([.interaction, .hoverEffect], shape)
            .hoverEffect(.highlight)
    }

    private func titled(_ title: String, symbol: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: symbol).accessibilityHidden(true)
            Text(title).multilineTextAlignment(.leading)
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(palette.ink)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }
}

extension UpcomingIssue {
    /// Whether the End card has a button of its own for it.
    fileprivate var hasButton: Bool { release != nil || opensSeries }
}

extension PublishedBook {
    private var isWhole: Bool { progress.map { $0.drawn >= $0.planned } ?? true }

    /// What the leaf after the last page says. The person's own comic can be read before all of it is drawn.
    var endWords: String {
        guard !isWhole, let progress else { return "The End" }
        return "\(progress.drawn) of \(progress.planned) pages \(progress.drawn == 1 ? "is" : "are") drawn"
    }

    /// Its name in the reader's bar.
    var endLabel: String { isWhole ? "The End" : "End" }
}

private struct EndCardButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// A plain row has no edge to show that it is touched, so the whole of it is tinted.
private struct EndCardRowStyle: ButtonStyle {
    let ink: Color

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(ink.opacity(configuration.isPressed ? 0.12 : 0),
                        in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

/// Offers its content one height, whatever the scroll view around it would allow, so what can shrink in it does. It is
/// as tall as the content then turns out, which may be more.
private struct OfferedHeight: Layout {
    let height: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(ProposedViewSize(width: proposal.width, height: height)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: proposal.width, height: height))
    }
}
