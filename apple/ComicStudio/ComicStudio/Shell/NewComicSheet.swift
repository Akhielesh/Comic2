import SwiftUI
import UIKit

/// New comic (EXPERIENCE § 2.2): what the comic is about, in the person's own words or from a starter, before the studio
/// opens with it. A link that arrives meanwhile may close it: what was typed is kept.
struct NewComicLayer: Presentable {
    /// Opens the studio, in the sheet's place.
    let openStudio: @MainActor (StudioPath) -> Void

    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        NewComicSheet(openStudio: openStudio)
    }
}

/// What is typed for a new comic, for as long as the app runs and for one account: closing the sheet, or a studio that
/// did not open, loses nothing. A sign-out forgets it. Never written to the device, and never logged.
@MainActor
@Observable
final class NewComicDrafts {
    static let shared = NewComicDrafts()

    var draft = NewComicDraft()
    @ObservationIgnored private var person: String?

    /// The sheet is about to open for `person`; somebody else starts with an empty one.
    func open(for person: String?) {
        guard self.person != person else { return }
        self.person = person
        draft = NewComicDraft()
    }

    /// The studio is on screen at `path`. With this draft in it, the next new comic starts empty.
    func studioOpened(with path: StudioPath) {
        if path.startsComic, path == draft.path { draft = NewComicDraft() }
    }

    func forget() {
        person = nil
        draft = NewComicDraft()
    }
}

struct NewComicSheet: View {
    let openStudio: @MainActor (StudioPath) -> Void
    @State private var drafts = NewComicDrafts.shared
    @State private var network = NetworkStatus.shared
    @State private var choices = 0
    @FocusState private var isWriting: Bool
    @State private var isOpen = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private enum Place: Hashable { case start }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        story
                        // Right under the field, so nobody scrolls past the starters to go on with an idea.
                        if !keepsButtonInSight { start.id(Place.start) }
                        starters(proxy)
                        otherWays
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 16)
                    .frame(maxWidth: 520, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
                .scrollDismissesKeyboard(.interactively)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if keepsButtonInSight { start.bottomBar() }
                }
            }
            .background(DSColor.paper.ignoresSafeArea())
            .navigationTitle("New comic")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .accessibilityIdentifier("newComic.cancel")
                }
            }
        }
        .tint(DSColor.ink)
        .dsHaptic(.filterChosen, trigger: choices)
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
            guard !isOpen, height > 0 else { return }
            isOpen = true
            isWriting = drafts.draft.opensWriting(sheetHeight: height,
                                                  isPhone: UIDevice.current.userInterfaceIdiom == .phone)
        }
        .onChange(of: AccountSession.shared.phase) { _, phase in
            // Signed out in another window, or by the server: there is nobody to make it for.
            if phase != .signedIn { dismiss() }
        }
        // What can be tapped has changed, and VoiceOver may be anywhere else in the sheet.
        .onChange(of: network.isOffline) { _, isOffline in
            UIAccessibility.post(notification: .announcement, argument: NewComicDraft.line(isOffline: isOffline))
        }
    }

    /// The button stays in sight over the keyboard where there is room for it: at the largest text sizes, or on an
    /// iPhone held sideways, it would leave none for the words.
    private var keepsButtonInSight: Bool { !typeSize.isAccessibilitySize && height != .compact }

    // MARK: The idea

    private var story: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What’s your story?")
                .font(.system(.title2, design: .serif, weight: .bold))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            TextField("What’s your story?", text: $drafts.draft.idea,
                      prompt: Text("A cat who runs a night train").foregroundStyle(DSColor.muted),
                      axis: .vertical)
                .lineLimit(typeSize.isAccessibilitySize || height == .compact ? 2...4 : 4...9)
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .focused($isWriting)
                .accessibilityLabel("What’s your story?")
                .accessibilityIdentifier("newComic.idea")
                .padding(12)
                .frame(minHeight: height == .compact ? 72 : 120, alignment: .top)
                .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 10))
                // The field itself takes taps on its own lines only.
                .contentShape(Rectangle())
                .onTapGesture { isWriting = true }
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isWriting ? DSColor.ink : DSColor.controlEdge, lineWidth: isWriting ? 2 : 1)
                }
                .onChange(of: drafts.draft.idea) { _, idea in
                    let kept = NewComicDraft.limited(idea)
                    if kept != idea { drafts.draft.idea = kept }
                }
                .onChange(of: drafts.draft.isFull) { _, isFull in
                    if isFull { UIAccessibility.post(notification: .announcement, argument: Self.fullLine) }
                }
            if drafts.draft.isFull {
                Text(Self.fullLine)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private static let fullLine = "That’s as much as fits here. You can add the rest in the studio."

    // MARK: Starters

    private func starters(_ proxy: ScrollViewProxy) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Or start from one of these")
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                ForEach(StoryStarter.all) { starter in
                    if starter != StoryStarter.all.first {
                        Rectangle()
                            .fill(DSColor.ink.opacity(0.12))
                            .frame(height: 1)
                            .padding(.leading, 14)
                    }
                    row(starter, proxy)
                }
            }
            .background(DSColor.paperRaised, in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private func row(_ starter: StoryStarter, _ proxy: ScrollViewProxy) -> some View {
        let isChosen = drafts.draft.starter == starter
        return Button {
            isWriting = false
            drafts.draft.choose(starter)
            choices += 1
            guard !keepsButtonInSight, drafts.draft.starter != nil else { return }
            withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(Place.start, anchor: .center) }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(starter.title)
                        .font(.body.weight(.medium))
                        .foregroundStyle(DSColor.ink)
                    Text(starter.words)
                        .font(.subheadline)
                        .foregroundStyle(DSColor.muted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "checkmark")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(DSColor.ink)
                    .opacity(isChosen ? 1 : 0)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .hoverEffect(.highlight)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
        .accessibilityInputLabels([starter.title])
        .accessibilityIdentifier("newComic.starter." + starter.id)
    }

    // MARK: Going on

    private var start: some View {
        let canContinue = drafts.draft.canContinue(isOffline: network.isOffline)
        return VStack(spacing: 8) {
            Button("Continue in the studio") {
                isWriting = false
                openStudio(drafts.draft.path)
            }
            .buttonStyle(InkButtonStyle())
            .keyboardShortcut(.return, modifiers: .command)
            .disabled(!canContinue)
            .accessibilityHint(canContinue ? "Opens the studio with your story filled in."
                                : network.isOffline ? MyComicOffer.needsConnection
                                : "Write an idea or choose a story first.")
            .accessibilityInputLabels(["Continue", "Continue in the studio"])
            .accessibilityIdentifier("newComic.continue")
            Text(NewComicDraft.line(isOffline: network.isOffline))
                .font(.footnote)
                .foregroundStyle(DSColor.muted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("newComic.line")
        }
    }

    /// Drawings, a handmade book and a whole script go into the studio itself, and need no idea first.
    private var otherWays: some View {
        Button {
            isWriting = false
            openStudio(.comics)
        } label: {
            Text("Have drawings or a script? Open the studio")
                .font(.body)
                .underline()
                .foregroundStyle(network.isOffline ? DSColor.muted : DSColor.ink)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(network.isOffline)
        .accessibilityHint(network.isOffline ? MyComicOffer.needsConnection : "")
        .accessibilityInputLabels(["Open the studio"])
        .accessibilityIdentifier("newComic.openStudio")
    }
}
