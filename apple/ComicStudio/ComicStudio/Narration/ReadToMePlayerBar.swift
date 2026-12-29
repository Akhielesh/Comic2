import AVKit
import SwiftUI

/// Read to me's bar while it is on (EXPERIENCE § 4.6.9): how far the book is read, the line being read and who says it,
/// play and pause, by line and by page, the speed, the sleep timer, AirPlay and Stop reading. It is drawn in the reader's
/// own paper and ink. The player's controls keep their left-to-right order in every book, as the system's do. The bar is
/// as tall whatever it shows, because the page takes its room from it.
@MainActor
struct ReadToMePlayerBar: View {
    @ObservedObject var narrator: PublishedNarrator
    @Binding var skipsSoundEffects: Bool
    let isRightToLeft: Bool
    let palette: ReaderPalette
    /// False while the reader's row lies on the bar: the line is on top of both then.
    let showsProgress: Bool

    /// The controls stay together in the middle of a wide window.
    static let widest: CGFloat = 700
    static let margin: CGFloat = 8

    /// The speed can also be chosen in Reader settings, before or during the reading.
    @AppStorage(ReadToMePreferences.speedKey) private var chosenSpeed = NarrationSpeed.normal.rawValue
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var heightClass

    private var queue: NarrationQueue { narrator.queue }

    var body: some View {
        VStack(spacing: 0) {
            ReadToMeProgressLine(narrator: narrator, palette: palette)
                .opacity(showsProgress ? 1 : 0)
            layout
                .padding(.horizontal, Self.margin)
                .padding(.vertical, 6)
                .frame(maxWidth: Self.widest)
        }
        .frame(maxWidth: .infinity)
        .foregroundStyle(palette.ink)
        .tint(palette.ink)
        .background(palette.paper, ignoresSafeAreaEdges: [.bottom, .horizontal])
        .environment(\.layoutDirection, .leftToRight)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Read to me")
        .accessibilityAction(.magicTap) { narrator.togglePlay() }
        .accessibilityIdentifier("readToMe.bar")
        .onChange(of: chosenSpeed, initial: true) { _, chosen in
            let speed = NarrationSpeed(nearest: chosen)
            if speed != queue.speed { narrator.setSpeed(speed) }
        }
    }

    @ViewBuilder
    private var layout: some View {
        if typeSize.isAccessibilitySize && heightClass == .compact {
            // One row and one line: the full stack would leave a phone on its side no room for the comic.
            HStack(spacing: 4) {
                caption(lines: 1)
                previousLineButton
                playButton
                nextLineButton
                routeButton
                moreMenu
                closeButton
            }
        } else if typeSize.isAccessibilitySize {
            VStack(spacing: 4) {
                caption(lines: 2)
                playButton
                HStack(spacing: 0) {
                    previousLineButton
                    Spacer(minLength: 0)
                    nextLineButton
                    Spacer(minLength: 0)
                    routeButton
                    Spacer(minLength: 0)
                    moreMenu
                    Spacer(minLength: 0)
                    closeButton
                }
            }
        } else if heightClass == .compact {
            HStack(spacing: 4) {
                caption(lines: 2)
                transportRow(hasPageButtons: true).fixedSize(horizontal: true, vertical: false)
                routeButton
                closeButton
            }
        } else {
            VStack(spacing: 4) {
                HStack(alignment: .top, spacing: 0) {
                    caption(lines: 2)
                    routeButton
                    closeButton
                }
                transport
            }
        }
    }

    /// Without the page buttons where they do not fit: a swipe turns the page too, and the reading goes along.
    private var transport: some View {
        ViewThatFits(in: .horizontal) {
            transportRow(hasPageButtons: true)
            transportRow(hasPageButtons: false)
        }
    }

    private func transportRow(hasPageButtons: Bool) -> some View {
        HStack(spacing: 0) {
            speedMenu
            Spacer(minLength: 0)
            if hasPageButtons {
                previousPageButton
                Spacer(minLength: 0)
            }
            previousLineButton
            Spacer(minLength: 0)
            playButton
            Spacer(minLength: 0)
            nextLineButton
            Spacer(minLength: 0)
            if hasPageButtons {
                nextPageButton
                Spacer(minLength: 0)
            }
            sleepMenu
        }
    }

    // MARK: The line

    /// As tall whatever it says, so the page above never moves while the book is read. A short line stands in the middle
    /// of its place, beside the buttons; a longer one scrolls.
    private func caption(lines: Int) -> some View {
        Text(verbatim: " ")
            .font(.callout)
            .lineLimit(lines, reservesSpace: true)
            .frame(maxWidth: .infinity)
            .hidden()
            .overlay {
                GeometryReader { place in
                    ScrollViewReader { scroll in
                        ScrollView {
                            words(height: place.size.height).font(.callout).id(Self.words)
                        }
                        .scrollBounceBehavior(.basedOnSize)
                        .onChange(of: queue.line?.id) { scroll.scrollTo(Self.words, anchor: .top) }
                    }
                }
            }
            .padding(.leading, 14)
            .padding(.vertical, 2)
    }

    private static let words = "words"

    /// One text for the whole reading, so VoiceOver stays on it from line to line. A new one for each line would move
    /// VoiceOver, which reads as the person moving it and pauses the voice.
    private func words(height: CGFloat) -> some View {
        let line = queue.line
        return Text(line.map(tagged) ?? AttributedString("No words on this page."))
            .accessibilityIdentifier("readToMe.line")
            .frame(maxWidth: .infinity, minHeight: height, alignment: .leading)
            .environment(\.layoutDirection, isRightToLeftText(line?.language ?? "en") ? .rightToLeft : .leftToRight)
    }

    /// The words, after the name of whoever says them. A narrator's line has no name.
    private func tagged(_ line: NarrationLine) -> AttributedString {
        var text = AttributedString(line.text)
        text.languageIdentifier = line.language
        guard let name = line.name else { return text }
        var speaker = AttributedString(name.text)
        speaker.languageIdentifier = name.language
        speaker.font = Font.callout.weight(.semibold)
        return speaker + AttributedString("  ") + text
    }

    private func isRightToLeftText(_ language: String) -> Bool {
        Locale.Language(identifier: language).characterDirection == .rightToLeft
    }

    // MARK: Playing

    private var playButton: some View {
        let isPlaying = queue.isPlaying
        let progress = queue.progress
        return Button {
            narrator.togglePlay()
        } label: {
            Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                .font(.title2)
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .foregroundStyle(palette.paper)
                .frame(width: 56, height: 56)
                .background(palette.ink, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .keyboardShortcut(.space, modifiers: [])
        .accessibilityLabel(isPlaying ? "Pause" : "Play")
        .accessibilityValue("Line \(progress.line) of \(progress.count)")
        .accessibilityAddTraits(isPlaying ? [] : .startsMediaSession)
        .accessibilityAction(named: "Next line") { narrator.nextLine() }
        .accessibilityAction(named: "Previous line") { narrator.previousLine() }
        .accessibilityAction(named: "Stop reading") { narrator.stop() }
        .accessibilityIdentifier("readToMe.playPause")
    }

    private var previousLineButton: some View {
        control("Previous line", symbol: "backward.fill", id: "previousLine") { narrator.previousLine() }
            .keyboardShortcut(isRightToLeft ? .rightArrow : .leftArrow, modifiers: [])
    }

    private var nextLineButton: some View {
        control("Next line", symbol: "forward.fill", id: "nextLine") { narrator.nextLine() }
            .keyboardShortcut(isRightToLeft ? .leftArrow : .rightArrow, modifiers: [])
    }

    // Named apart from the reader's own Previous page and Next page, which can be on screen with them.
    private var previousPageButton: some View {
        control("Read the previous page", symbol: "backward.end.fill", id: "previousPage") { narrator.previousPage() }
            .disabled(!queue.canGoToPreviousPage)
    }

    private var nextPageButton: some View {
        control("Read the next page", symbol: "forward.end.fill", id: "nextPage") { narrator.nextPage() }
            .disabled(!queue.canGoToNextPage)
    }

    private var closeButton: some View {
        control("Stop reading", symbol: "xmark", id: "close") { narrator.stop() }
            .accessibilityInputLabels(["Stop reading", "Stop", "Close"])
    }

    private var routeButton: some View {
        RoutePicker(tint: palette.ink).frame(width: 44, height: 44)
    }

    private func control(_ title: String, symbol: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            icon(symbol)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityIdentifier("readToMe." + id)
    }

    private func icon(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.body.weight(.semibold))
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
    }

    // MARK: Speed, sleep timer and sound effects

    private var speedMenu: some View {
        Menu {
            speedPicker
            soundEffectsToggle
        } label: {
            Text(queue.speed.label)
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Speed")
        .accessibilityValue(queue.speed.label)
        .accessibilityAdjustableAction { adjustSpeed($0) }
        .accessibilityIdentifier("readToMe.speed")
    }

    private var sleepMenu: some View {
        Menu {
            sleepPicker
        } label: {
            icon(queue.sleep.isOn ? "moon.zzz.fill" : "moon.zzz")
        }
        .accessibilityLabel("Sleep timer")
        .accessibilityValue(queue.sleep.choice.label)
        .accessibilityIdentifier("readToMe.sleepTimer")
    }

    /// At accessibility text sizes: everything the row has no room for.
    private var moreMenu: some View {
        Menu {
            Button("Read the next page", systemImage: "forward.end.fill") { narrator.nextPage() }
                .disabled(!queue.canGoToNextPage)
            Button("Read the previous page", systemImage: "backward.end.fill") { narrator.previousPage() }
                .disabled(!queue.canGoToPreviousPage)
            speedPicker
            sleepPicker
            soundEffectsToggle
        } label: {
            icon("ellipsis.circle")
        }
        .accessibilityLabel("More")
        .accessibilityIdentifier("readToMe.more")
    }

    private var speedPicker: some View {
        Picker("Speed", selection: Binding(get: { queue.speed }, set: { narrator.setSpeed($0) })) {
            ForEach(NarrationSpeed.allCases) { speed in
                Text(speed.label).tag(speed)
            }
        }
        .pickerStyle(.inline)
    }

    private var sleepPicker: some View {
        Picker("Sleep timer", selection: Binding(get: { queue.sleep.choice }, set: { narrator.setSleep($0) })) {
            ForEach(NarrationSleepTimer.Choice.all) { choice in
                Text(choice.label).tag(choice)
            }
        }
        .pickerStyle(.inline)
    }

    @ViewBuilder
    private var soundEffectsToggle: some View {
        if queue.script.hasSoundEffects {
            Toggle("Skip sound effects", isOn: $skipsSoundEffects)
        }
    }

    private func adjustSpeed(_ direction: AccessibilityAdjustmentDirection) {
        switch direction {
        case .increment: narrator.setSpeed(queue.speed.quicker)
        case .decrement: narrator.setSpeed(queue.speed.calmer)
        @unknown default: break
        }
    }
}

/// How much of the book has been read, as the rule on top of the player. It fills from the left in every book, like the
/// player's own controls.
@MainActor
struct ReadToMeProgressLine: View {
    @ObservedObject var narrator: PublishedNarrator
    let palette: ReaderPalette

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let progress = narrator.queue.progress
        let share = progress.count > 0 ? CGFloat(progress.line) / CGFloat(progress.count) : 0
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                palette.ink.opacity(0.22)
                palette.ink.frame(width: geometry.size.width * share)
            }
        }
        .frame(height: 2)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: share)
        .environment(\.layoutDirection, .leftToRight)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The system's AirPlay button, which names itself.
private struct RoutePicker: UIViewRepresentable {
    let tint: Color

    func makeUIView(context: Context) -> AVRoutePickerView {
        let picker = AVRoutePickerView()
        picker.prioritizesVideoDevices = false
        return picker
    }

    func updateUIView(_ picker: AVRoutePickerView, context: Context) {
        // The reader's room can differ from the system's appearance, which a UIKit view would follow.
        picker.overrideUserInterfaceStyle = context.environment.colorScheme == .dark ? .dark : .light
        picker.tintColor = UIColor(tint)
        picker.activeTintColor = UIColor(tint)
    }
}
