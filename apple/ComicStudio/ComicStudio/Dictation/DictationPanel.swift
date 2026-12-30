import SwiftUI

/// The panel of a take: that it listens, the words as they come, Cancel and Done.
struct DictationPanel: View {
    let run: DictationRun
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: 0) {
            // At the largest sizes the header would leave the words no room: it scrolls with them.
            if !typeSize.isAccessibilitySize { header.padding(.horizontal, 24) }
            words
            buttons
        }
        .padding(.top, 24)
        .background(DSColor.paper)
        .dsHaptic(.dictationBegan, trigger: run.beginnings)
        .accessibilityElement(children: .contain)
        .accessibilityAction(.magicTap) { run.done() }
        .accessibilityAction(.escape) { run.cancel() }
    }

    // MARK: Listening

    private var header: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                title
                Spacer(minLength: 12)
                languageMenu
            }
            VStack(alignment: .leading, spacing: 4) {
                title
                languageMenu
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 44)
    }

    private var title: some View {
        HStack(spacing: 10) {
            DictationLevelSign(run: run)
            Text(run.isListening ? "Listening" : "Getting ready")
                .font(.headline)
                .foregroundStyle(DSColor.ink)
        }
        // One name throughout: VoiceOver would say a new one into the microphone.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Dictation")
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("dictation.title")
    }

    @ViewBuilder
    private var languageMenu: some View {
        let name = DictationLanguage.name(of: run.language, among: run.languages)
        if run.languages.count == 1 {
            // It may not be the person's first one, which this device may not know: they see what it listens for.
            Text(name)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(DSColor.muted)
                .accessibilityLabel("Language")
                .accessibilityValue(name)
                .accessibilityIdentifier("dictation.language")
        } else if run.languages.count > 1 {
            Menu {
                Picker("Language", selection: Binding(get: { run.language }, set: { run.choose($0) })) {
                    ForEach(run.languages, id: \.self) { language in
                        Text(DictationLanguage.name(of: language, among: run.languages)).tag(language)
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(name).multilineTextAlignment(.leading)
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                }
                .font(.subheadline.weight(.medium))
                .foregroundStyle(DSColor.ink)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .accessibilityLabel("Language")
            .accessibilityValue(name)
            .accessibilityIdentifier("dictation.language")
        }
    }

    // MARK: The words

    private var words: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if typeSize.isAccessibilitySize { header }
                    Text(run.words.isEmpty ? Self.invitation : run.words)
                        .font(.body)
                        .foregroundStyle(run.words.isEmpty ? DSColor.muted : DSColor.ink)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityIdentifier("dictation.words")
                    Color.clear.frame(height: 1).id(Self.end)
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 12)
            }
            .onChange(of: run.words) {
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { proxy.scrollTo(Self.end, anchor: .bottom) }
            }
        }
        .frame(maxHeight: .infinity)
    }

    private static let end = "end"

    private static var invitation: String {
        "Your words appear here. Your voice stays on this \(OnDeviceWords.deviceName)."
    }

    // MARK: The end

    private var buttons: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                cancel
                done
            }
            VStack(spacing: 8) {
                done
                cancel
            }
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 16)
    }

    private var cancel: some View {
        Button { run.cancel() } label: {
            Text("Cancel")
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .fixedSize()
                .padding(.horizontal, 18)
                .frame(maxWidth: .infinity, minHeight: 50)
                .overlay {
                    RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DSColor.controlEdge)
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .keyboardShortcut(.cancelAction)
        .accessibilityIdentifier("dictation.cancel")
    }

    private var done: some View {
        Button { run.done() } label: { Text("Done").fixedSize() }
            .buttonStyle(InkButtonStyle())
            .keyboardShortcut(.defaultAction)
            .accessibilityHint("Adds your words to the studio.")
            .accessibilityIdentifier("dictation.done")
    }
}

/// A few bars that rise with the voice. With Reduce Motion they stay where they are and darken instead.
private struct DictationLevelSign: View {
    let run: DictationRun
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .headline) private var height = 22.0

    private static let reach = [0.45, 0.8, 1, 0.7, 0.5]

    var body: some View {
        let level = run.isListening ? run.level : 0
        HStack(spacing: height / 8) {
            ForEach(Self.reach.indices, id: \.self) { index in
                Capsule()
                    .fill(DSColor.ink)
                    .frame(width: height / 7, height: height * share(of: index, level: level))
            }
        }
        .frame(height: height)
        .opacity(reduceMotion ? 0.35 + 0.65 * level : (run.isListening ? 1 : 0.35))
        .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: level)
        .accessibilityHidden(true)
    }

    private func share(of index: Int, level: Double) -> Double {
        let reach = Self.reach[index]
        return reduceMotion ? reach : 0.2 + 0.8 * reach * level
    }
}
