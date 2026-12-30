import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The words of the page on screen as a script (§ 5.6): panel by panel in reading order, each line with who says it, in
/// its own language. A sheet on iPhone, a panel beside the page where there is room. It follows the page as it turns and
/// marks the line Read to me is reading, which goes on from any other line that is tapped. Its head turns the pages and
/// plays, so a comic can be read here from beginning to end.
struct ReaderTranscriptPanel: View {
    let pages: [PublishedBookPage]
    let language: String
    let turns: TranscriptTurns
    let close: () -> Void

    @Environment(\.readToMeNarrator) private var narrator
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var pageIDs: [String] { pages.map(\.id) }

    var body: some View {
        VStack(spacing: 0) {
            TranscriptHead(name: pages.first?.readerLabel ?? "Transcript", turns: turns, close: close)
            Divider()
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        ForEach(pages) { page in
                            if page.id != pages.first?.id {
                                Text(page.readerLabel)
                                    .font(.headline)
                                    .accessibilityAddTraits(.isHeader)
                                    .padding(.leading, TranscriptScript.margin)
                            }
                            words(of: page)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 20)
                    // The mark of the line being read stands in the margin.
                    .padding(.leading, 20 - TranscriptScript.margin)
                    .padding(.trailing, 20)
                    .id(pageIDs)
                    .transition(.opacity)
                }
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: pageIDs)
                .background {
                    if let narrator { TranscriptFollower(narrator: narrator, pages: pageIDs, scroll: scroll) }
                }
            }
        }
        .foregroundStyle(DSColor.ink)
        .tint(DSColor.ink)
        .background(DSColor.paper)
    }

    @ViewBuilder
    private func words(of page: PublishedBookPage) -> some View {
        if page.isWithheld || page.script.isEmpty {
            Text("No words on this page.")
                .foregroundStyle(DSColor.muted)
                .padding(.leading, TranscriptScript.margin)
        } else {
            TranscriptScript(script: page.script)
                .environment(\.layoutDirection, isRightToLeft ? .rightToLeft : .leftToRight)
        }
    }

    private var isRightToLeft: Bool {
        Locale.Language(identifier: language).characterDirection == .rightToLeft
    }
}

/// Where the transcript's head can turn to; nil where there is no page to turn to.
struct TranscriptTurns {
    let previous: (() -> Void)?
    let next: (() -> Void)?
    /// The arrows point where the pages go.
    let isRightToLeft: Bool
}

/// The page's name and everything the transcript needs of the reader. At the accessibility sizes the name has a row of its
/// own over the buttons.
private struct TranscriptHead: View {
    let name: String
    let turns: TranscriptTurns
    let close: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.readToMeNarrator) private var narrator
    @Environment(\.readToMeActions) private var readToMe

    private var isLarge: Bool { typeSize.isAccessibilitySize }
    private var target: CGFloat { isLarge ? 48 : 44 }

    var body: some View {
        let layout = isLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(spacing: 8))
        layout {
            Text(name)
                .font(.headline)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: 0) {
                HStack(spacing: 0) {
                    turnButton(forward: false, action: turns.previous)
                    turnButton(forward: true, action: turns.next)
                }
                // Both the arrows and their order go the way of the pages.
                .environment(\.layoutDirection, turns.isRightToLeft ? .rightToLeft : .leftToRight)
                if let narrator, let readToMe {
                    TranscriptPlayButton(narrator: narrator, start: readToMe.toggle, target: target)
                }
                if isLarge { Spacer(minLength: 8) }
                Button(action: close) {
                    Text("Done")
                        .font(.body.weight(.semibold))
                        .lineLimit(1)
                        .frame(minWidth: target, minHeight: target)
                        .contentShape(Rectangle())
                }
                .padding(.leading, isLarge ? 0 : 4)
                .accessibilityHint("Closes the transcript.")
                .accessibilityIdentifier("reader.transcript.done")
            }
            .fixedSize(horizontal: !isLarge, vertical: true)
        }
        // A phone has little height left for the words under the page.
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        .padding(.horizontal, 20)
        .padding(.top, 8)
    }

    private func turnButton(forward: Bool, action: (() -> Void)?) -> some View {
        Button { action?() } label: {
            Image(systemName: forward == turns.isRightToLeft ? "chevron.left" : "chevron.right")
                .frame(minWidth: target, minHeight: target)
                .contentShape(Rectangle())
        }
        .disabled(action == nil)
        .accessibilityLabel(forward ? "Next page" : "Previous page")
        .accessibilityInputLabels(forward ? ["Next page", "Next"] : ["Previous page", "Previous"])
        .accessibilityIdentifier(forward ? "reader.transcript.next" : "reader.transcript.previous")
    }
}

/// Another page starts at its top. Within it the words go along with the reading, and no further than they have to: a
/// line that is on screen stays where it is.
@MainActor
private struct TranscriptFollower: View {
    @ObservedObject var narrator: PublishedNarrator
    let pages: [String]
    let scroll: ScrollViewProxy

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // A reading that only waits for Play has not moved on from the top of the page.
        let line = narrator.queue.hasBegun ? narrator.queue.line?.id : nil
        Color.clear
            .onChange(of: pages) {
                scroll.scrollTo(pages, anchor: .top)
                if let line { scroll.scrollTo(line) }
            }
            .onChange(of: line, initial: true) {
                guard let line else { return }
                withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.3)) { scroll.scrollTo(line) }
            }
    }
}

@MainActor
private struct TranscriptPlayButton: View {
    @ObservedObject var narrator: PublishedNarrator
    /// Begins a reading with the page shown.
    let start: () -> Void
    let target: CGFloat

    var body: some View {
        let isPlaying = narrator.isPlaying
        let isOn = narrator.queue.hasBegun
        Button { narrator.queue.isActive ? narrator.togglePlay() : start() } label: {
            // Both as wide, so the button beside it stays under the finger.
            ZStack {
                Image(systemName: "pause.fill").opacity(isPlaying ? 1 : 0)
                Image(systemName: "play.fill").opacity(isPlaying ? 0 : 1)
            }
            .frame(minWidth: target, minHeight: target)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(isPlaying ? "Pause" : "Play")
        .accessibilityHint(isPlaying ? "Pauses Read to me." : isOn ? "Goes on with Read to me."
                           : "Reads this comic aloud from this page.")
        .accessibilityAddTraits(isPlaying ? [] : .startsMediaSession)
        .accessibilityIdentifier("reader.transcript.play")
    }
}

/// Brings the transcript's sheet back once what it gave way to has gone (`TranscriptGivesWay`).
@MainActor
struct TranscriptReturns: ViewModifier {
    @Binding var givesWay: TranscriptGivesWay
    /// A sheet of the reader's own, or a layer over it.
    let isCovered: Bool

    @Environment(OfflineAsk.self) private var offlineAsk: OfflineAsk?
    @Environment(BlockAsk.self) private var blockAsk: BlockAsk?

    private struct Wait: Equatable {
        let givesWay: TranscriptGivesWay
        let isCovered: Bool
        /// A question looks something up before it is asked, and over a sheet it could not be.
        let isLookingUp: Bool
    }

    func body(content: Content) -> some View {
        let wait = Wait(givesWay: givesWay,
                        isCovered: isCovered || offlineAsk?.isAsking == true || blockAsk?.isAsking == true,
                        isLookingUp: offlineAsk?.checking != nil || blockAsk?.isWorking == true)
        content.task(id: wait) {
            givesWay.hears(isCovered: wait.isCovered)
            guard givesWay != .no, !wait.isCovered, !wait.isLookingUp,
                  (try? await Task.sleep(for: .seconds(givesWay.patience))) != nil else { return }
            givesWay = .no
        }
    }
}

/// One page's script.
private struct TranscriptScript: View {
    let script: PageTranscript

    /// Between the mark of the line being read and its words.
    static let margin: CGFloat = 12
    /// Between two lines. Half of it, on either side of a line, belongs to that line under a finger.
    static let spacing: CGFloat = 12

    @Environment(\.readToMeNarrator) private var narrator

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            ForEach(script.panels) { panel in
                VStack(alignment: .leading, spacing: Self.spacing) {
                    ForEach(panel.lines) { line in
                        if let narrator, let id = line.narrationID {
                            TranscriptReadLine(narrator: narrator, line: line).id(id)
                        } else {
                            TranscriptLine(line: line, isBeingRead: false, isReadingOn: false)
                        }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(panel.number.map { "Panel \($0)" } ?? "This page")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("reader.transcriptText")
    }
}

/// A line Read to me can read, marked while it does.
@MainActor
private struct TranscriptReadLine: View {
    @ObservedObject var narrator: PublishedNarrator
    let line: PageTranscript.Line

    var body: some View {
        let isOn = narrator.queue.hasBegun
        TranscriptLine(line: line, isBeingRead: isOn && narrator.queue.line?.id == line.narrationID, isReadingOn: isOn)
    }
}

private struct TranscriptLine: View {
    let line: PageTranscript.Line
    let isBeingRead: Bool
    /// Read to me is on, playing or paused: a tap on the line reads from there. While it is off a tap does nothing, so
    /// nothing starts to speak by accident.
    let isReadingOn: Bool

    @AppStorage(ReadToMePreferences.skipsSoundEffectsKey) private var skipsSoundEffects = false
    @Environment(\.readToMeActions) private var readToMe
    @Environment(\.readsOwnComic) private var isOwn

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if line.name != nil || line.manner != nil {
                Text(label)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(DSColor.muted)
            }
            words
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, minHeight: 44 - TranscriptScript.spacing, alignment: .leading)
        .padding(.leading, TranscriptScript.margin)
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(DSColor.ink)
                .frame(width: 3)
                .opacity(isBeingRead ? 1 : 0)
        }
        .contentShape(Rectangle().inset(by: -TranscriptScript.spacing / 2))
        .gesture(TapGesture().onEnded { tapped?() }, including: tapped == nil ? .subviews : .all)
        .contextMenu {
            Button("Copy", systemImage: "doc.on.doc", action: copy)
            if let readFromHere { Button("Read from here", systemImage: "speaker.wave.2", action: readFromHere) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(spoken))
        .accessibilityHint(tapped == nil ? "" : "Reads from here.")
        .accessibilityAddTraits(tapped == nil ? .isStaticText : .isButton)
        .accessibilityAddTraits(line.kind == .chapter ? .isHeader : [])
        .accessibilityAction { tapped?() }
        .accessibilityActions {
            if let readFromHere { Button("Read from here", action: readFromHere) }
        }
    }

    @ViewBuilder
    private var words: some View {
        let text = Text(tagged(line.text, line.language))
        switch line.kind {
        case .chapter, .spoken(.title): selectable(text.font(.headline))
        case .picture: selectable(text.font(.subheadline)).foregroundStyle(DSColor.muted)
        case .spoken(.caption), .spoken(.tagline): selectable(text.font(.body.italic()))
        case .spoken: selectable(text.font(.body))
        }
    }

    /// With a pointer the words can be selected, but not while a click reads from there: the click that ends a selection
    /// would move the reading. Under a finger the system's selection takes the long press for a menu with nothing but
    /// Copy in it, so there the line's own menu copies. The system's own copy goes to the person's other devices too, so
    /// it is not offered for their own comic.
    @ViewBuilder
    private func selectable(_ text: Text) -> some View {
        #if targetEnvironment(macCatalyst)
        if tapped == nil, !isOwn { text.textSelection(.enabled) } else { text }
        #else
        text
        #endif
    }

    private func copy() {
        guard isOwn else { return UIPasteboard.general.string = line.text }
        UIPasteboard.general.setItems([[UTType.plainText.identifier: line.text]], options: [.localOnly: true])
    }

    /// The names are in the comic's own language, how a line is said is in the app's.
    private var label: AttributedString {
        var parts = AttributedString()
        if let name = line.name { parts = tagged(name.text, name.language) }
        if let manner = line.manner { parts += AttributedString(line.name == nil ? manner : " " + manner) }
        return parts
    }

    private var spoken: AttributedString {
        var passage = line.name.map { tagged($0.text, $0.language) + AttributedString(" ") } ?? AttributedString()
        if let manner = line.spokenManner { passage += AttributedString(manner + ": ") }
        return passage + tagged(line.text, line.language)
    }

    private func tagged(_ text: String, _ language: String) -> AttributedString {
        var words = AttributedString(text)
        words.languageIdentifier = language
        return words
    }

    /// What a tap does, when it does anything.
    private var tapped: (() -> Void)? { isReadingOn ? readFromHere : nil }

    private var readFromHere: (() -> Void)? {
        guard let readToMe, let id = line.narrationID,
              !(skipsSoundEffects && line.kind == .spoken(.sfx)) else { return nil }
        return { readToMe.read(id) }
    }
}
