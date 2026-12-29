import SwiftUI

/// EXPERIENCE § 3.10 and § 4.6.31: Delete my account, over the Account sheet.
struct DeleteAccountLayer: Presentable {
    var style: PresentationStyle { .formSheet }
    /// A link that arrives meanwhile opens once the sheet has closed.
    var linkPolicy: PresentationLinkPolicy { .hold }
    /// Escape is Cancel, which waits while the request is under way, so the sheet handles it itself.
    var closesOnCommand: Bool { false }

    func makeContent() -> some View {
        DeleteAccountSheet()
    }
}

/// What goes, what is kept, the 30 days, and then the word that confirms it. Nothing here shows an amount.
struct DeleteAccountSheet: View {
    @State private var model = DeleteAccountModel()
    @State private var session = AccountSession.shared
    @State private var network = NetworkStatus.shared
    @FocusState private var isTyping: Bool
    @AccessibilityFocusState private var isProblemSpoken: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let problemPlace = "problem"

    var body: some View {
        NavigationStack {
            content
                .background(DSColor.paper.ignoresSafeArea())
                .navigationTitle(DeletionWords.confirm)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                            .keyboardShortcut(.cancelAction)
                            .disabled(model.isWorking)
                            .accessibilityIdentifier("deleteAccount.cancel")
                    }
                }
        }
        .tint(DSColor.ink)
        .interactiveDismissDisabled(model.isWorking)
        .task { await model.opened() }
        // Deleted, signed out or somebody else: the sheet was about the account that was here.
        .onChange(of: session.user?.id) { _, _ in dismiss() }
        .onChange(of: network.isOffline) { _, isOffline in
            if !isOffline { model.cameBack() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { model.typed = "" }
            if phase == .active { model.cameBack() }
        }
        .onDisappear { model.closed() }
    }

    @ViewBuilder
    private var content: some View {
        if let words = model.words {
            form(words)
        } else {
            Color.clear
        }
    }

    private func form(_ words: DeletionWords) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    whatHappens(words)
                    confirmation
                    if typeSize.isAccessibilitySize {
                        problemLine
                            .id(Self.problemPlace)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 16)
                .frame(maxWidth: 520, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) { deleteBar }
            .onChange(of: model.failures) { _, _ in
                withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(Self.problemPlace, anchor: .bottom) }
                isProblemSpoken = true
            }
        }
    }

    // MARK: The words

    private func whatHappens(_ words: DeletionWords) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            if let askFirst = words.askFirst {
                Text(askFirst)
                    .font(.headline)
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityIdentifier("deleteAccount.askFirst")
            }
            Text(words.atOnce)
            VStack(alignment: .leading, spacing: 8) {
                Text(words.goesLead)
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                ForEach(words.goes, id: \.self) { line in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(verbatim: "•")
                        Text(line)
                    }
                    // One element that covers its bullet and says only the line.
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(line)
                    .accessibilityAddTraits(.isStaticText)
                }
            }
            Text(words.grace)
            Text(words.kept)
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
        }
        .foregroundStyle(DSColor.ink)
        .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: The word that confirms it

    private var confirmation: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(DeletionWords.confirmLabel)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityHidden(true)
            TextField(DeletionWords.confirmLabel, text: $model.typed, prompt: Text(verbatim: ""))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .submitLabel(.done)
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .focused($isTyping)
                .padding(.horizontal, 12)
                .frame(minHeight: 48)
                // The field itself takes taps on its own line only.
                .contentShape(Rectangle())
                .onTapGesture { isTyping = true }
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isTyping ? DSColor.ink : DSColor.controlEdge, lineWidth: isTyping ? 2 : 1)
                }
                // The words above are only seen. Without a prompt, iOS 27 leaves a field with no name of its own.
                .accessibilityLabel(DeletionWords.confirmLabel)
                .accessibilityInputLabels(["Confirm", DeletionWords.confirmLabel])
                .accessibilityIdentifier("deleteAccount.word")
        }
        .disabled(model.isWorking)
    }

    // MARK: Deleting

    /// The button stays in sight above the keyboard, with what went wrong right over it. At the largest text sizes the
    /// line would fill the sheet from there, so it goes at the end of the words.
    private var deleteBar: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !typeSize.isAccessibilitySize { problemLine }
            Button(role: .destructive) {
                isTyping = false
                model.delete()
            } label: {
                HStack(spacing: 10) {
                    if model.isWorking {
                        ProgressView()
                            .tint(DSColor.muted)
                            .accessibilityHidden(true)
                    } else if !typeSize.isAccessibilitySize {
                        Image(systemName: "trash")
                            .accessibilityHidden(true)
                    }
                    Text(DeletionWords.confirm)
                        .multilineTextAlignment(.center)
                }
            }
            .buttonStyle(InkDestructiveButtonStyle())
            .disabled(!model.isConfirmed || model.isWorking || model.isLooking || network.isOffline)
            .accessibilityValue(model.isWorking ? "Working" : "")
            .accessibilityHint(whyNot)
            .accessibilityInputLabels(["Delete my account", "Delete"])
            .accessibilityIdentifier("deleteAccount.delete")
        }
        .frame(maxWidth: 472)
        .padding(.horizontal, 24)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(DSColor.paper)
        .overlay(alignment: .top) { Divider() }
    }

    /// What VoiceOver says of a button that is off.
    private var whyNot: String {
        if model.isWorking { return "" }
        if model.isLooking { return "Finding out if your account is set to be deleted." }
        if network.isOffline { return DeletionWords.needsConnection }
        return model.isConfirmed ? "" : "Type \(DeletionWords.confirmWord) first."
    }

    private var message: String? {
        // Beside a request that is out, or whose answer was lost, this would read as if nothing had been asked.
        if network.isOffline && !model.isWorking && model.problem != .unknown { return DeletionWords.needsConnection }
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
                .accessibilityFocused($isProblemSpoken)
                .accessibilityIdentifier("deleteAccount.problem")
        }
    }
}

/// The sheet's one filled button, in the destructive role. Drawn here, because the system's filled style has a red of
/// its own for that role and the app's chrome is ink and paper.
private struct InkDestructiveButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        Filled(configuration: configuration)
    }

    private struct Filled: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .font(.headline)
                .foregroundStyle(isEnabled ? DSColor.onInk : DSColor.muted)
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 50)
                .background(isEnabled ? DSColor.ink : DSColor.paperRaised,
                            in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .opacity(configuration.isPressed ? 0.8 : 1)
        }
    }
}
