import Accessibility
import SwiftUI

/// The usage in the Account sheet: how much is left, in the payer's words, and the way to its page. An admin's row has no
/// figure and opens the Studio's Settings, where the figures are.
struct AccountUsageRow: View {
    @State private var store = UsageStore.shared
    /// When the age of the value was last worked out: with the value, not on a clock of its own.
    @State private var now = Date()
    /// Who pays can become known while the page is open; the row it was opened from has to stay until it closes.
    @State private var isPageOpen = false
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        let words = UsageWords(store.standing)
        Group {
            if store.standing == .onTheWeb && !isPageOpen {
                UsageOnTheWebButton(title: words.title, id: "account.usage")
            } else {
                AccountPageRow(title: words.title, value: words.rowValue(readAt: store.readAt, now: now),
                               id: "account.usage") {
                    AccountUsagePage()
                        .onAppear { isPageOpen = true }
                        .onDisappear { isPageOpen = false }
                }
                .accessibilityInputLabels([words.title, "Usage"])
            }
        }
        .onAppear { look(.opened) }
        .onChange(of: scenePhase) { _, phase in if phase == .active { look(.cameBack) } }
    }

    private func look(_ moment: UsageMoment) {
        now = Date()
        Task {
            await store.refresh(moment)
            now = Date()
        }
    }
}

/// Usage, in Account (EXPERIENCE § 4.6.24): a share and the web's words, never an amount and never a way to buy.
struct AccountUsagePage: View {
    @State private var store = UsageStore.shared
    @State private var network = NetworkStatus.shared
    @State private var now = Date()
    @State private var isOnScreen = false
    @Environment(\.scenePhase) private var scenePhase

    private var words: UsageWords { UsageWords(store.standing) }

    private var problem: String {
        UsageWords.problem(hasValue: store.standing != nil, isOffline: network.isOffline)
    }

    var body: some View {
        AccountPersonPage { _ in
            List {
                if store.standing != nil {
                    standing
                } else if !store.hasFailed {
                    Section {
                        line("Checking…", color: DSColor.muted)
                            .accessibilityIdentifier("usage.checking")
                    }
                }
                if store.hasFailed { failure }
            }
            .refreshable { await read(.asked) }
            .onAppear {
                isOnScreen = true
                Task { await read(.opened) }
            }
            .onDisappear { isOnScreen = false }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Task { await read(.cameBack) } }
            }
        }
        .navigationTitle(words.pageTitle)
        .navigationBarTitleDisplayMode(.inline)
    }

    private var standing: some View {
        Section {
            if let fill = words.fill, let readAt = store.readAt {
                UsageFigure(words: words, fill: fill, readAt: readAt, now: now)
            }
            if store.standing == .onTheWeb {
                UsageOnTheWebButton(title: words.title, id: "usage.web")
            }
            ForEach(words.lines, id: \.self) { text in
                line(text, color: DSColor.ink)
                    .accessibilityIdentifier("usage.line")
            }
        } footer: {
            if let note = words.note {
                Text(note).foregroundStyle(DSColor.muted)
            }
        }
    }

    private func line(_ text: String, color: Color) -> some View {
        Text(text)
            .foregroundStyle(color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }

    private var failure: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text(problem)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("usage.problem")
                Button("Try again") { Task { await read(.asked) } }
                    .buttonStyle(.bordered)
                    .tint(DSColor.ink)
                    .controlSize(.large)
                    .disabled(store.isReading)
                    .accessibilityIdentifier("usage.retry")
            }
            .padding(.vertical, 4)
        }
    }

    // MARK: Reading

    private func read(_ moment: UsageMoment) async {
        now = Date()
        let before = words
        await store.refresh(moment)
        now = Date()
        guard isOnScreen else { return }
        if store.hasFailed {
            if moment == .asked { announce(problem) }
        } else if store.standing != nil, moment == .asked || words != before {
            announce(words.announcement)
        }
    }

    /// Waits for VoiceOver to finish what it is saying.
    private func announce(_ text: String) {
        var spoken = AttributedString(text)
        spoken.accessibilitySpeechAnnouncementPriority = .low
        AccessibilityNotification.Announcement(spoken).post()
    }
}

/// The share left, large, with its gauge: one element that says it all.
private struct UsageFigure: View {
    let words: UsageWords
    let fill: Double
    let readAt: Date
    let now: Date
    @ScaledMetric(relativeTo: .largeTitle) private var figureSize: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 16))
            : AnyLayout(HStackLayout(spacing: 16))
        layout {
            VStack(alignment: .leading, spacing: 4) {
                Text(words.title)
                    .font(words.figure == nil ? .title2.weight(.semibold) : .headline)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let figure = words.figure {
                    Text(verbatim: figure)
                        .font(.system(size: figureSize, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(DSColor.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                        .contentTransition(reduceMotion ? .identity : .numericText(value: fill))
                }
                Text(UsageWords.updated(readAt, now: now))
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            UsageGauge(fill: fill)
        }
        .padding(.vertical, 8)
        .animation(reduceMotion ? nil : .default, value: words)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(words.title)
        .accessibilityValue(words.spokenValue(readAt: readAt, now: now))
        .accessibilityAddTraits(.isStaticText)
        .accessibilityIdentifier("usage.figure")
    }
}

/// A thick ink arc over a thin ring: how much is left shows in the shape, not only in the tone. The ring is the control
/// edge, 3:1 or better on a row in light and dark.
private struct UsageGauge: View {
    let fill: Double
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 76

    var body: some View {
        let width = size * 0.15
        ZStack {
            Circle()
                .inset(by: width / 2)
                .stroke(DSColor.controlEdge, lineWidth: 2)
            Circle()
                .inset(by: width / 2)
                .trim(from: 0, to: CGFloat(fill))
                .stroke(DSColor.ink, lineWidth: width)
                .rotationEffect(.degrees(-90))
        }
        .frame(width: size, height: size)
    }
}

/// Opens the Studio's Settings, as the sheet's own Studio row does.
private struct UsageOnTheWebButton: View {
    let title: String
    let id: String
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(PresentationStack.self) private var presentations

    var body: some View {
        Button {
            if let openStudioPath {
                openStudioPath(HandoffPath.settings)
            } else {
                presentations.present(WorkspaceLayer(origin: .myComics))
            }
        } label: {
            Text(title)
                .foregroundStyle(DSColor.ink)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .accessibilityHint("Opens Settings in the studio.")
        .accessibilityInputLabels([title, "Usage"])
        .accessibilityIdentifier(id)
    }
}
