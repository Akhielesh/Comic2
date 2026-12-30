import SwiftUI
import UIKit

/// EXPERIENCE § 4.2 and § 4.6.19: one of the person's comics. Its title, "Needs you" when something in it waits for them,
/// where it stands in the Studio's words and when it was edited, beside its cover; under them the next step, Read and
/// Share, as buttons of their own; and in the corner "…", with everything the comic offers. VoiceOver reads the card as
/// one button, with the rest as its actions. While the Studio works on the comic the card says only that, in the words of
/// the line over the tabs when that line follows it.
struct MyComicCard: View {
    let comic: MyComic
    /// The moment the edit time is told from.
    let now: Date
    var isOffline = false
    var place = MyComicPlace.myComics
    /// Opens it in the studio, on one of its steps when one is named.
    let onOpen: (StudioPath.Task?) -> Void
    let onRead: (ComicReading) -> Void
    @State private var asksToDelete = false
    @Environment(ShortNotice.self) private var notice: ShortNotice?
    @Environment(ComicDeletion.self) private var deletion: ComicDeletion?
    /// The list's: this card's own question is whether to delete the comic.
    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @OpenComicWindow private var openInNewWindow
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.accessibilityVoiceOverEnabled) private var hasVoiceOver
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .subheadline) private var markSize: CGFloat = 10
    @ScaledMetric(relativeTo: .headline) private var titleLine: CGFloat = 22

    private static let inset: CGFloat = 12
    private static let moreWidth: CGFloat = 44

    private var isLargeText: Bool { textSize.isAccessibilitySize }

    /// Whether the words may say what the Studio does now: never from a kept copy.
    private var isCurrent: Bool { !isOffline && MyComicsStore.shared.isCurrent }

    /// What the line over the tabs says of this comic, while it is the one being followed.
    private var work: RunLine? { StudioRunFollower.shared.workLine(of: comic) }

    /// Asked again at each tap: a copy can have come or gone since the card was drawn. With a connection nothing depends on
    /// one, and the cards are not drawn again for every file that is downloaded.
    private var moment: MyComicMoment {
        MyComicMoment(isOffline: isOffline, isKept: isOffline && isKept,
                      isBusy: StudioRunFollower.shared.isBusy(with: comic),
                      isListCurrent: MyComicsStore.shared.isCurrent, isListReading: MyComicsStore.shared.isReading,
                      place: place)
    }

    private var isKept: Bool {
        guard comic.link != nil, let slug = comic.slug else { return false }
        return OfflineLibrary.shared.state(of: slug) == .kept
    }

    /// The Studio's own words. The title is a string: it may hold anything, and is not read as Markdown.
    private var question: String { "Delete “\(comic.title)”?" }

    private var isGoing: Bool { MyComicsStore.shared.deleting.contains(comic.id) }

    private var offers: [MyComicOffer] {
        comic.offers(opensWindows: $openInNewWindow != nil, deletes: deletion != nil, isBeingDeleted: isGoing, at: moment)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            openButton
                // Beside the card's button and not in its label, where a tap on it would open the comic.
                .overlay(alignment: .topTrailing) { moreButton }
            if comic.nextStep != nil || comic.reading != nil {
                buttons
                    .padding([.horizontal, .bottom], Self.inset)
                    // The card has them as actions, so a swipe goes from comic to comic.
                    .accessibilityHidden(hasVoiceOver)
            }
        }
        // As tall as its neighbour in the row, with its words at the top.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 14))
        .contentShape([.contextMenuPreview, .hoverEffect], RoundedRectangle(cornerRadius: 14))
        .hoverEffect(.highlight)
        .contextMenu { menu }
        .confirmationDialog(Text(question), isPresented: $asksToDelete, titleVisibility: .visible) {
            Button("Delete comic", role: .destructive) {
                if let slug = comic.slug { offlineAsk?.forget(slug) }
                deletion?.delete(comic)
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(comic.deletionWarning)
        }
        .holdsLinks(while: asksToDelete, key: "myComics.delete.\(comic.id)")
        .opacity(isGoing ? 0.5 : 1)
        .allowsHitTesting(!isGoing)
        // What a new read changed fades into what was there.
        .contentTransition(.opacity)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: comic)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: isCurrent)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: work)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: isGoing)
    }

    // MARK: Opening

    private var openButton: some View {
        Button(action: tap) {
            // Beside each other; at the accessibility text sizes the words come first, with the cover under them, so what
            // the comic needs is on the first screen.
            Group {
                if isLargeText {
                    VStack(alignment: .leading, spacing: 12) {
                        words
                        MyComicCover(comic: comic, width: 96)
                    }
                } else {
                    HStack(alignment: .top, spacing: 16) {
                        MyComicCover(comic: comic, width: 84)
                        words
                    }
                }
            }
            .padding(Self.inset)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spokenLabel)
        .accessibilityValue(isGoing ? "Deleting" : comic.edited(now: now).capitalizedFirst)
        .accessibilityHint(comic.tap(at: moment).hint)
        .accessibilityInputLabels([comic.title])
        .accessibilityIdentifier("myComics.comic.\(comic.id)")
        .accessibilityActions { actions(Set(offers.filter(\.isOn).map(\.choice))) }
    }

    private var spokenLabel: String {
        guard let work else { return comic.spokenLabel(isCurrent: isCurrent) }
        return work.spoken + "." + (comic.needsYou ? " Needs you." : "")
    }

    /// What can be chosen now, in the menu's order; a double tap opens the comic. Read and the next step stay without a
    /// connection, and say what they need.
    @ViewBuilder
    private func actions(_ choices: Set<MyComicChoice>) -> some View {
        if !isGoing, let reading = comic.reading {
            Button("Read") { read(reading) }
        }
        if !isGoing, let step = comic.nextStep {
            Button(step.words) { take(step) }
        }
        if let link = comic.link {
            if choices.contains(.openInNewWindow) { Button(OpenComicWindow.title) { openWindow(link) } }
            if choices.contains(.keepOffline), let slug = comic.slug, let offlineAsk {
                let offline = KeepOfflineAction(slug: slug, ask: offlineAsk)
                Button(offline.title, action: offline.run)
            }
            if choices.contains(.shareLink) { Button("Share link") { share(link) } }
            if choices.contains(.copyLink) { Button("Copy link") { copy(link) } }
        }
        if choices.contains(.startSharing) { Button("Share…") { open(on: .share) } }
        if choices.contains(.delete) { Button("Delete") { asksToDelete = true } }
    }

    /// Without a connection a tap opens what is here, and leaves the list where it is for the rest.
    private func tap() {
        guard !isGoing else { return }
        switch comic.tap(at: moment) {
        case .studio: onOpen(nil)
        case .read(let link): read(.published(link))
        case .needsConnection: sayNeedsConnection()
        }
    }

    /// Taps do not reach a card that is being deleted. The keyboard and VoiceOver still do.
    private func open(on task: StudioPath.Task?) {
        guard !isGoing else { return }
        guard !isOffline else { return sayNeedsConnection() }
        onOpen(task)
    }

    // MARK: The next step, Read and Share

    /// In one row where they fit, otherwise with the step on its own, otherwise below one another, as always at the
    /// accessibility text sizes. Beside a next step Read and Share stand back, without the outline.
    private var buttons: some View {
        VStack(alignment: .leading, spacing: 4) {
            if isLargeText {
                VStack(alignment: .leading, spacing: 4) {
                    stepButton
                    readAndShare()
                }
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: hasStep ? 4 : 8) {
                        stepButton
                        readAndShare(readInset: hasStep ? 10 : 14, shareInset: hasStep ? 10 : 14)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        stepButton
                        HStack(spacing: hasStep ? 4 : 8) { readAndShare(shareInset: hasStep ? 10 : 14) }
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        stepButton
                        readAndShare()
                    }
                }
            }
            if isStepOff || isReadOff {
                Text(MyComicOffer.needsConnection)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private var hasStep: Bool { comic.nextStep != nil }

    @ViewBuilder
    private var stepButton: some View {
        if let step = comic.nextStep { nextButton(step) }
    }

    /// Under the step their words begin where its words do.
    @ViewBuilder
    private func readAndShare(readInset: CGFloat = 14, shareInset: CGFloat = 14) -> some View {
        if let reading = comic.reading { readButton(reading, inset: readInset) }
        if let link = comic.link { shareButton(link, inset: shareInset) }
    }

    private var isStepOff: Bool { isOffline && comic.nextStep != nil }
    private var isReadOff: Bool { comic.reading != nil && !canRead }
    private var canRead: Bool { comic.opensToRead(at: moment) }

    private func nextButton(_ step: ComicNextStep) -> some View {
        Button { take(step) } label: {
            HStack(spacing: 8) {
                Text(step.words).multilineTextAlignment(.leading)
                // At the largest sizes the words need the whole line.
                if !isLargeText { Image(systemName: "arrow.forward").imageScale(.small) }
            }
            .modifier(CardButtonLook(isOff: isOffline))
        }
        .buttonStyle(.plain)
        .disabled(isOffline)
        .accessibilityLabel(step.words)
        .accessibilityHint(isOffline ? MyComicOffer.needsConnection : step.hint)
        .accessibilityInputLabels([step.label, "Next"])
        .accessibilityIdentifier("myComics.next.\(comic.id)")
    }

    private func readButton(_ reading: ComicReading, inset: CGFloat) -> some View {
        Button { read(reading) } label: {
            HStack(spacing: 8) {
                Image(systemName: "book").imageScale(.small)
                Text("Read")
            }
            .modifier(CardButtonLook(isOff: !canRead, isOutlined: !hasStep, inset: inset))
        }
        .buttonStyle(.plain)
        .disabled(!canRead)
        .accessibilityLabel("Read \(comic.title)")
        .accessibilityHint(canRead ? "Opens the comic to read." : MyComicOffer.needsConnection)
        .accessibilityInputLabels(["Read", "Read \(comic.title)"])
        .accessibilityIdentifier("myComics.read.\(comic.id)")
    }

    private func shareButton(_ link: URL, inset: CGFloat) -> some View {
        ComicShareLink(link: link, title: comic.title, cover: MyComicsStore.shared.readyCover(of: comic)) {
            HStack(spacing: 8) {
                Image(systemName: "square.and.arrow.up").imageScale(.small)
                Text("Share")
            }
            .modifier(CardButtonLook(isOff: false, isOutlined: !hasStep, inset: inset))
        }
        .buttonStyle(.plain)
        .disabled(isGoing)
        .accessibilityLabel("Share \(comic.title)")
        .accessibilityHint("Shares a link to it.")
        .accessibilityInputLabels(["Share", "Share \(comic.title)"])
        .accessibilityIdentifier("myComics.share.\(comic.id)")
    }

    /// Only VoiceOver's action gets here offline: the button is off.
    private func take(_ step: ComicNextStep) { open(on: step.task) }

    private func read(_ reading: ComicReading) {
        guard canRead else { return sayNeedsConnection() }
        guard !isGoing else { return }
        if case .published = reading { noteOpened() }
        onRead(reading)
    }

    private func openWindow(_ link: URL) {
        noteOpened()
        $openInNewWindow?(link)
    }

    /// It comes first on Continue reading, also when they stop on the same page.
    private func noteOpened() {
        if let slug = comic.slug, let known = LibraryStore.shared.comic(slug) { LibraryStore.shared.opened(known) }
    }

    /// The notice is spoken too.
    private func sayNeedsConnection() {
        notice?.show(MyComicOffer.needsConnection)
    }

    // MARK: The menu

    /// The menu of a long press, for a tap on something that can be seen. VoiceOver has the choices as the card's actions
    /// and goes from comic to comic; Voice Control, Switch Control and the keyboard find the button.
    private var moreButton: some View {
        Menu { menu } label: {
            Image(systemName: "ellipsis")
                .font(.body.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                // In the middle of the title's first line, however large that is.
                .frame(width: Self.moreWidth, height: max(44, titleLine + 2 * Self.inset))
                .contentShape(Rectangle())
        }
        .disabled(isGoing)
        .accessibilityLabel("More for \(comic.title)")
        .accessibilityInputLabels(["More", "More for \(comic.title)"])
        .accessibilityIdentifier("myComics.more.\(comic.id)")
        .accessibilityHidden(hasVoiceOver)
    }

    private var menu: some View {
        ForEach(offers, id: \.choice) { offer in item(offer) }
    }

    /// A link that is there is shared from here. The app never makes one: that is for the Studio's own share settings.
    @ViewBuilder
    private func item(_ offer: MyComicOffer) -> some View {
        switch offer.choice {
        case .read:
            Button { if let reading = comic.reading { read(reading) } } label: { row("Read", "book", offer.reason) }
                .disabled(!offer.isOn)
        case .open:
            Button { open(on: nil) } label: { row("Open", "square.and.pencil", offer.reason) }
                .disabled(!offer.isOn)
        case .openInNewWindow:
            Button { if let link = comic.link { openWindow(link) } } label: {
                row(OpenComicWindow.title, OpenComicWindow.symbol, offer.reason)
            }
            .disabled(!offer.isOn)
            .accessibilityIdentifier("comic.openWindow")
        case .keepOffline:
            if let slug = comic.slug, let offlineAsk { KeepOfflineMenuItem(slug: slug, ask: offlineAsk) }
        case .shareLink:
            if let link = comic.link {
                ComicShareLink(link: link, title: comic.title, cover: MyComicsStore.shared.readyCover(of: comic)) {
                    Label("Share link", systemImage: "square.and.arrow.up")
                }
            }
        case .copyLink:
            Button { if let link = comic.link { copy(link) } } label: { Label("Copy link", systemImage: "link") }
        case .startSharing:
            Button { open(on: .share) } label: { row("Share…", "square.and.arrow.up", offer.reason) }
                .disabled(!offer.isOn)
        case .delete:
            Divider()
            Button(role: .destructive) { asksToDelete = true } label: { row("Delete…", "trash", offer.reason) }
                .disabled(!offer.isOn)
                .accessibilityIdentifier("myComics.delete")
        }
    }

    /// A row that is off says why under its title.
    @ViewBuilder
    private func row(_ title: String, _ symbol: String, _ reason: String?) -> some View {
        if let reason {
            Text(title)
            Text(reason)
            Image(systemName: symbol)
        } else {
            Label(title, systemImage: symbol)
        }
    }

    /// The system's share button only answers a tap, so VoiceOver's action opens the sheet itself.
    private func share(_ link: URL) {
        guard let view = presentations.window?.rootViewController?.view else { return }
        let request = StudioShareRequest(title: comic.title, url: link, text: nil)
        Task { _ = await StudioShareSheet().open(request, over: view) }
    }

    private func copy(_ link: URL) {
        UIPasteboard.general.url = link
        notice?.show("Link copied")
    }

    // MARK: Words

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(comic.title)
                .font(.system(.headline, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .lineLimit(isLargeText ? nil : 2)
                // "…" lies in this corner at every text size.
                .padding(.trailing, Self.moreWidth - Self.inset)
            if comic.needsYou {
                Text("Needs you")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(DSColor.onInk)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(DSColor.ink, in: Capsule())
                    .padding(.top, 2)
                    .padding(.bottom, 4)
            }
            if let work {
                atWork(work.words, part: work.part)
            } else if comic.isWorkingNow(isCurrent: isCurrent) {
                atWork(comic.word(isCurrent: isCurrent), progress: comic.progress,
                       part: comic.drawnPart(isCurrent: isCurrent))
            } else {
                atRest
            }
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// "Drawing page 3 of 8" and its bar, or "Drawing now" with the pages so far, for a comic the line over the tabs does
    /// not follow. Where the comic stands and when it was edited would say the same again.
    @ViewBuilder
    private func atWork(_ words: String, progress: String? = nil, part: Double?) -> some View {
        Text(words)
            .font(.subheadline.weight(.semibold))
            .monospacedDigit()
            .foregroundStyle(DSColor.ink)
        if let progress {
            Text(progress)
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
        }
        if let part { DrawnBar(part: part) }
    }

    /// The five steps with the word for where it stands, "9 of 12 pages drawn", and under it "Edited 3 minutes ago". On
    /// one line the last two fit only the widest iPhones, and there with nothing to spare.
    @ViewBuilder
    private var atRest: some View {
        HStack(spacing: 8) {
            if let marks = comic.stage?.marks, comic.set == nil, !isLargeText { stageMarks(marks) }
            Text(comic.word)
                .font(.subheadline)
                .foregroundStyle(DSColor.ink)
        }
        Group {
            if let progress = comic.progress { Text(progress) }
            Text(comic.edited(now: now).capitalizedFirst)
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

/// How much is drawn while the Studio draws; the words over it say the same. It moves only with the line over the tabs:
/// the list is read when the person comes back and not while they look. Its track stands out from the card by 3.6 to 1 in
/// light and 5.0 to 1 in dark, and the part that is done from the track by 4.9 and 3.3.
private struct DrawnBar: View {
    let part: Double

    var body: some View {
        Capsule()
            .fill(DSColor.ink.opacity(0.5))
            .frame(height: 3)
            .overlay(alignment: .leading) {
                GeometryReader { geometry in
                    Capsule().fill(DSColor.ink).frame(width: geometry.size.width * min(1, max(0, part)))
                }
            }
            .padding(.vertical, 3)
            .accessibilityHidden(true)
    }
}

/// The outlined look of a button on the card, or without the outline beside one that has it.
private struct CardButtonLook: ViewModifier {
    let isOff: Bool
    var isOutlined = true
    var inset: CGFloat = 14
    @Environment(\.dynamicTypeSize) private var textSize

    func body(content: Content) -> some View {
        let isLargeText = textSize.isAccessibilitySize
        content
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(isOff ? DSColor.muted : DSColor.ink)
            .padding(.horizontal, inset)
            .padding(.vertical, 8)
            .frame(maxWidth: isLargeText ? .infinity : nil, minHeight: 44, alignment: .leading)
            .overlay {
                if isOutlined {
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(isOff ? DSColor.controlEdge : DSColor.ink, lineWidth: 1)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

/// The cover of one of the person's comics, drawn as the Library draws covers: whole, with its own shape, at the top of
/// its column. It is private, so it comes with their session and is kept with their list.
struct MyComicCover: View {
    let comic: MyComic
    let width: CGFloat
    @State private var shown: Shown?
    /// The last try ended without a picture.
    @State private var missed = false
    @State private var tries = 0
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.redactionReasons) private var redaction

    private struct Shown {
        let path: String
        let image: UIImage
    }

    private struct Attempt: Equatable {
        let path: String?
        let number: Int
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            // The old picture stays until the new one is there; one made for a smaller place stands in for its own.
            if let picture = own ?? MyComicsStore.shared.readyCover(of: comic) ?? shown?.image {
                let size = size(of: picture)
                Image(uiImage: picture)
                    .resizable()
                    .accessibilityIgnoresInvertColors()
                    .frame(width: size.width, height: size.height)
                    .clipShape(PaperCover.shape)
                    .overlay { PaperCover.edge }
                    .transition(.opacity)
            } else {
                PaperCover(title: paperTitle)
                    .frame(width: width, height: width / 0.77)
                    .transition(.opacity)
            }
        }
        .frame(width: width, alignment: .topLeading)
        .accessibilityHidden(true)
        .task(id: Attempt(path: comic.cover, number: tries)) { await load() }
        // Only after a miss: a new round never stops a cover that is still on its way.
        .onChange(of: MyComicsStore.shared.coverRound) { _, _ in if missed { tries += 1 } }
    }

    /// The picture this place asked for.
    private var own: UIImage? { shown?.path == comic.cover ? shown?.image : nil }

    /// Plain paper while a picture is on its way, and on the card that stands in for the list's first read.
    private var paperTitle: String? {
        (comic.cover == nil || missed) && redaction.isEmpty ? comic.title : nil
    }

    /// The whole picture in the column. A strip much taller than a page is made narrower instead of longer.
    private func size(of picture: UIImage) -> CGSize {
        let ratio = picture.size.height > 0 ? picture.size.width / picture.size.height : 1
        let height = min(width / max(ratio, 0.01), width * 1.5)
        return CGSize(width: height * ratio, height: height)
    }

    private func load() async {
        guard let path = comic.cover else {
            shown = nil
            return
        }
        guard shown?.path != path else { return }
        missed = false
        let picture = await MyComicsStore.shared.cover(of: comic, longEdge: width * 1.5 * displayScale)
        guard !Task.isCancelled else { return }
        // It comes after its place was on screen; one that is in memory was drawn in the first frame.
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
            if let picture { shown = Shown(path: path, image: picture) }
            missed = picture == nil
        }
    }
}

private extension String {
    /// "edited yesterday" as "Edited yesterday", where it starts a line.
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
