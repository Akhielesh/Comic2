import SwiftUI
import UIKit

/// EXPERIENCE § 4.6.10: reporting a published comic, over the reader or over the tabs, or one picture of the person's own
/// comic, over the reader.
struct ReportLayer: Presentable {
    let subject: ReportSubject
    /// What the button said that opened it.
    var title = ComicSafetyItems.reportTitle

    var style: PresentationStyle { .formSheet }
    /// A link that arrives meanwhile opens once the sheet has closed, so it never takes away what was typed.
    var linkPolicy: PresentationLinkPolicy { .hold }

    func makeContent() -> some View {
        ReportSheet(subject: subject, title: title)
    }
}

/// What is wrong, which page, a few words if the person has them, and Send: the web's report dialog as a sheet.
struct ReportSheet: View {
    private let title: String
    @State private var model: ReportModel
    @State private var network = NetworkStatus.shared
    @FocusState private var isWriting: Bool
    /// What the keyboard and the Send bar leave of the form.
    @State private var space: CGFloat = 0
    @State private var noteHeight: CGFloat = 0
    @AccessibilityFocusState private var spoken: Place?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private enum Place: Hashable {
        case note, check, problem, thanks
    }

    init(subject: ReportSubject, title: String = ComicSafetyItems.reportTitle) {
        self.title = title
        _model = State(initialValue: ReportModel(subject: subject))
    }

    var body: some View {
        NavigationStack {
            Group {
                if model.step == .sent {
                    thanks
                } else {
                    form
                }
            }
            .background(DSColor.paper.ignoresSafeArea())
            .navigationTitle(model.subject.picture == nil ? title : ComicSafetyItems.reportPictureTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if model.step != .sent {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                            .accessibilityIdentifier("report.cancel")
                    }
                }
            }
        }
        .tint(DSColor.ink)
        .interactiveDismissDisabled(model.holdsWork)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: model.step == .sent)
        .onChange(of: network.isOffline) { _, isOffline in
            if !isOffline { model.cameBackOnline() }
        }
        .onDisappear { model.closed() }
    }

    // MARK: The form

    private var form: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(model.subject.title)
                            .font(.system(.title3, design: .serif, weight: .bold))
                            .foregroundStyle(DSColor.ink)
                        if let picture = model.subject.picture {
                            Text(verbatim: picture.name)
                                .foregroundStyle(DSColor.muted)
                                .accessibilityIdentifier("report.picture")
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    Group {
                        reasons
                        if let page = model.subject.page {
                            Toggle("About page \(page)", isOn: $model.isAboutPage)
                                .tint(DSColor.switchTrack)
                                .foregroundStyle(DSColor.ink)
                                .frame(minHeight: 44)
                                .accessibilityIdentifier("report.page")
                        }
                        note
                            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { noteHeight = $0 }
                            // The room between the note and the Send bar when the form scrolls to it.
                            .padding(.bottom, 16)
                            .id(Place.note)
                            .padding(.bottom, -16)
                    }
                    .disabled(model.step == .sending)
                    // Offline the check has no page to load, and the line about that says enough.
                    if model.subject.needsPersonCheck && !network.isOffline {
                        PersonCheckArea(check: model.check)
                            .id(Place.check)
                    }
                    if typeSize.isAccessibilitySize {
                        problemLine
                            .id(Place.problem)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 16)
                .frame(maxWidth: 520, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .onGeometryChange(for: CGFloat.self) { $0.size.height - $0.safeAreaInsets.bottom } action: { space = $0 }
            .safeAreaInset(edge: .bottom, spacing: 0) { sendBar }
            // The note stays in sight above the Send bar: when writing starts, when the keyboard comes, and as it grows.
            .onChange(of: isWriting) { _, _ in showNote(proxy) }
            .onChange(of: space) { old, new in
                if new < old { showNote(proxy) }
            }
            .onChange(of: noteHeight) { old, new in
                if new > old { showNote(proxy) }
            }
            .dsHaptic(.failureShown, trigger: model.failures)
            .onChange(of: model.failures) { _, _ in tellProblem(proxy) }
            .onChange(of: waitsForPerson) { _, waits in
                if waits { withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(Place.check, anchor: .bottom) } }
            }
        }
    }

    private func showNote(_ proxy: ScrollViewProxy) {
        guard isWriting else { return }
        withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(Place.note, anchor: .bottom) }
    }

    /// Send was tapped and the check still needs the person, whose page may be out of sight below the words.
    private var waitsForPerson: Bool { model.step == .sending && model.check.state == .needsPerson }

    private var reasons: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("What’s wrong with it?")
                .font(.headline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 4)
                .accessibilityAddTraits(.isHeader)
            ForEach(ReportReason.allCases) { reason in reasonRow(reason) }
        }
    }

    private func reasonRow(_ reason: ReportReason) -> some View {
        let isChosen = model.reason == reason
        return Button { model.choose(reason) } label: {
            HStack(spacing: 12) {
                Image(systemName: isChosen ? "largecircle.fill.circle" : "circle")
                    .imageScale(.large)
                    .foregroundStyle(isChosen ? DSColor.ink : DSColor.muted)
                    .accessibilityHidden(true)
                Text(reason.title)
                    .foregroundStyle(DSColor.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 6)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
        .accessibilityIdentifier("report.reason." + reason.rawValue)
    }

    @ViewBuilder
    private var noteLabel: some View {
        Text("Anything else?").foregroundStyle(DSColor.ink)
        Text("(optional)").foregroundStyle(DSColor.muted)
    }

    private var note: some View {
        let count = ComicReport.length(of: model.note)
        return VStack(alignment: .leading, spacing: 6) {
            // Side by side they broke inside their words at the largest text sizes.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { noteLabel }
                VStack(alignment: .leading, spacing: 0) { noteLabel }
            }
            .font(.subheadline.weight(.medium))
            .accessibilityHidden(true)
            TextField("Anything else?", text: $model.note,
                      prompt: Text("A few words help us find it faster").foregroundStyle(DSColor.muted),
                      axis: .vertical)
                .lineLimit(3...8)
                .foregroundStyle(DSColor.ink)
                .focused($isWriting)
                .accessibilityLabel("Anything else? Optional.")
                .accessibilityIdentifier("report.note")
                .padding(12)
                // The field itself takes taps on its own lines only.
                .contentShape(Rectangle())
                .onTapGesture { isWriting = true }
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isWriting ? DSColor.ink : DSColor.controlEdge, lineWidth: isWriting ? 2 : 1)
                }
                .onChange(of: model.note) { _, note in
                    let kept = ComicReport.limited(note)
                    if kept != note { model.note = kept }
                }
            Text(verbatim: "\(count)/\(ComicReport.noteLimit)")
                .font(.caption.monospacedDigit())
                .foregroundStyle(DSColor.muted)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .accessibilityLabel("\(count) of \(ComicReport.noteLimit) characters")
        }
    }

    // MARK: Sending

    /// Send stays in sight above the keyboard, with what went wrong right over it. At the largest text sizes the line
    /// would fill the sheet from there, so it goes at the end of the form.
    private var sendBar: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !typeSize.isAccessibilitySize { problemLine }
            SignInPrimaryButton(title: "Send report", isWorking: model.step == .sending) {
                isWriting = false
                model.send()
            }
            .keyboardShortcut(.return, modifiers: .command)
            .disabled(model.reason == nil || model.step == .sending || network.isOffline)
            .accessibilityHint(model.reason == nil ? "Choose what’s wrong first." : "Sends your report to DreamStream.")
            .accessibilityInputLabels(["Send", "Send report"])
            .accessibilityIdentifier("report.send")
        }
        .bottomBar()
    }

    private var message: String? {
        if network.isOffline { return ReportProblem.offline.message }
        // The check says itself that it could not run, beside its own Try again.
        if model.problem == .checkFailed && model.check.state == .failed { return nil }
        return model.problem?.message
    }

    @ViewBuilder
    private var problemLine: some View {
        if let message {
            Label(message, systemImage: "exclamationmark.circle")
                .font(.subheadline)
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                // One element that says the message, as on the sign-in sheet.
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(message)
                .accessibilityAddTraits(.isStaticText)
                .accessibilityFocused($spoken, equals: .problem)
                .accessibilityIdentifier("report.problem")
        }
    }

    private func tellProblem(_ proxy: ScrollViewProxy) {
        let place = message == nil ? Place.check : .problem
        withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(place, anchor: .bottom) }
        if place == .problem {
            spoken = .problem
        } else {
            UIAccessibility.post(notification: .announcement, argument: PersonCheckArea.failedLine)
        }
    }

    // MARK: Sent

    private var privacy: String {
        if model.subject.picture != nil { return "Your comic stays as it is." }
        return model.subject.isOriginal ? "Reports are private."
            : "Reports are private. The creator isn’t told who sent them."
    }

    private var thanks: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "checkmark.circle")
                    .font(.largeTitle)
                    .foregroundStyle(DSColor.ink)
                    .accessibilityHidden(true)
                Text(model.subject.picture == nil ? "Thanks — we’ll take a look." : "Thanks. We’ll look at it.")
                    .font(.system(.title2, design: .serif, weight: .bold))
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityFocused($spoken, equals: .thanks)
                    .accessibilityIdentifier("report.thanks")
                Text(privacy)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .multilineTextAlignment(.center)
            .padding(.horizontal, 24)
            .padding(.vertical, 48)
            .frame(maxWidth: .infinity)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            SignInPrimaryButton(title: "Done", isWorking: false) { dismiss() }
                .keyboardShortcut(.defaultAction)
                .accessibilityIdentifier("report.done")
                .bottomBar()
        }
        .onAppear { spoken = .thanks }
    }
}

extension View {
    /// The sheet's one filled button, clear of the words that scroll under it.
    func bottomBar() -> some View {
        frame(maxWidth: 472)
            .padding(.horizontal, 24)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity)
            .background(DSColor.paper)
            .overlay(alignment: .top) { Divider() }
    }
}
