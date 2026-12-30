import SwiftUI
import UIKit

/// Reading, in Account (EXPERIENCE § 4.6.25): whether the person's places go along to their other devices, forgetting
/// where they stopped in every published comic, and the reader's settings away from any comic. The drafts and PDFs kept
/// on this device have places of their own, which stay.
struct AccountReadingPage: View {
    @State private var hasHere = false
    @State private var hasCleared = false
    @State private var asksToClear = false
    /// The last clearing did not reach the account.
    @State private var accountKeepsCopy = false
    /// What the switch shows while its question, its sign-in or its request is under way.
    @State private var wish: Bool?
    @State private var asksToTurnOff = false
    @State private var isChanging = false
    @State private var waitsForSignIn = false
    @State private var couldNotSave = false
    /// What the account was asked to forget when the person turned out to be signed out.
    @State private var endedDuring: ReadingSyncAction?
    @State private var hasLooked = false
    @Environment(PresentationStack.self) private var presentations

    private static let ended = "You were signed out, so your account’s copy may still be there."
    private static let consent = "Privately sync your place in up to 24 public comics across your DreamStream devices for 30 days."

    private var store: LibraryStore { .shared }
    private var sync: ReadingSyncStore { .shared }
    private var session: AccountSession { .shared }
    private var device: String { OnDeviceWords.deviceName }
    private var isOffline: Bool { NetworkStatus.shared.isOffline }
    /// Turning syncing off deletes it as well.
    private var copyStays: Bool { accountKeepsCopy && sync.isOn }
    private var canClear: Bool { hasHere || !sync.places.isEmpty || copyStays }

    var body: some View {
        List {
            Section {
                syncSwitch
            } footer: {
                VStack(alignment: .leading, spacing: 8) {
                    Text(Self.consent)
                    if let syncLine {
                        Text(syncLine)
                            .foregroundStyle(DSColor.ink)
                            .accessibilityIdentifier("account.reading.syncLine")
                    }
                }
                .foregroundStyle(DSColor.muted)
            }
            Section {
                clear
            } footer: {
                Text(note)
                    .foregroundStyle(DSColor.muted)
                    .accessibilityIdentifier("account.reading.note")
            }
            Section {
                AccountPageRow(title: "Reader settings", id: "account.reading.settings") {
                    ReaderSettingsForm(scope: .everyComic)
                }
            }
        }
        .navigationTitle("Reading")
        .navigationBarTitleDisplayMode(.inline)
        .holdsLinks(while: asksToClear || asksToTurnOff, key: "account.reading")
        .onAppear {
            lookHere()
            guard !hasLooked else { return }
            hasLooked = true
            sync.refresh(.readingPage)
        }
        // Reader settings, one tap away, lists the voices.
        .task { await InstalledVoices.shared.lookAhead() }
        .onChange(of: isOffline) { _, isOffline in
            if !isOffline { sync.refresh(.readingPage) }
        }
        .onChange(of: presentations.showsSignIn) { _, isUp in
            if !isUp { signInClosed() }
        }
        .onChange(of: session.phase) { _, phase in
            if phase == .signedIn { endedDuring = nil }
            // The question and the line are about somebody who has gone.
            guard phase != .signedIn, !waitsForSignIn else { return }
            asksToTurnOff = false
            couldNotSave = false
            accountKeepsCopy = false
            wish = nil
        }
    }

    // MARK: The switch

    private var showsOn: Bool { wish ?? sync.isOn }

    private var syncSwitch: some View {
        Toggle("Sync my reading progress", isOn: Binding(get: { showsOn }, set: { switched(on: $0) }))
            .tint(DSColor.switchTrack)
            .disabled(isOffline || isChanging || sync.isAsking)
            .accessibilityHint(sync.isOn ? "Asks first." : Self.consent)
            .accessibilityInputLabels(["Sync my reading progress", "Sync"])
            .accessibilityIdentifier("account.reading.sync")
            .confirmationDialog("Turn off sync?", isPresented: $asksToTurnOff, titleVisibility: .visible) {
                Button("Turn off", role: .destructive) { change(.disable) }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Your synced places are deleted from your account. This \(device) keeps its own.")
            }
            .onChange(of: asksToTurnOff) { _, asks in
                // Whatever closed the question without a yes: syncing is still on, and the switch says so.
                if !asks && !isChanging { wish = nil }
            }
    }

    private var syncLine: String? {
        if endedDuring == .disable { return Self.ended }
        if isOffline { return "Needs a connection." }
        return couldNotSave ? "Couldn’t save. Try again." : nil
    }

    private func switched(on: Bool) {
        couldNotSave = false
        endedDuring = nil
        wish = on
        if !on {
            asksToTurnOff = true
        } else if session.phase == .signedIn {
            change(.enable)
        } else {
            waitsForSignIn = presentations.present(SignInLayer(reason: .readingSync))
            if !waitsForSignIn { wish = nil }
        }
    }

    /// Goes on with what the sign-in was for, or takes the switch back.
    private func signInClosed() {
        guard waitsForSignIn else { return }
        waitsForSignIn = false
        if session.phase == .signedIn { change(.enable) } else { wish = nil }
    }

    private func change(_ action: ReadingSyncAction) {
        isChanging = true
        // The question has closed by now, and the switch keeps showing what was chosen.
        wish = action == .enable
        Task {
            let isDone = await sync.change(action)
            isChanging = false
            wish = nil
            guard !isDone else { return }
            if session.phase == .signedIn {
                couldNotSave = true
                UIAccessibility.post(notification: .announcement, argument: "Couldn’t save. Try again.")
            } else if action == .disable {
                endedDuring = action
                UIAccessibility.post(notification: .announcement, argument: Self.ended)
            }
        }
    }

    // MARK: Clear reading history

    private var clear: some View {
        Button { asksToClear = true } label: {
            AccountRowLabel(title: "Clear reading history")
        }
        .disabled(!canClear || isChanging)
        .accessibilityHint("Asks first.")
        .accessibilityInputLabels(["Clear reading history", "Clear history"])
        .accessibilityIdentifier("account.reading.clear")
        .confirmationDialog("Clear your reading history?", isPresented: $asksToClear, titleVisibility: .visible) {
            Button("Clear reading history", role: .destructive) { clearHistory() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(sync.isOn ? "Every published comic opens at its beginning again. This clears your places on this \(device) and in your account."
                 : "Every published comic opens at its beginning again on this \(device).")
        }
    }

    private var note: String {
        if endedDuring == .clear { return "Cleared on this \(device). " + Self.ended }
        if copyStays {
            return "Cleared on this \(device), but your account’s copy is still there. "
                + (isOffline ? "Connect, then try again." : "Try again.")
        }
        if canClear {
            return sync.isOn
                ? "Forgets the page you stopped at in every published comic, on this \(device) and in your account."
                : "Forgets the page you stopped at in every published comic. On this \(device) only."
        }
        return hasCleared ? "Your reading history is clear." : "There is nothing to clear on this \(device) yet."
    }

    private func lookHere() {
        hasHere = store.keepsReading
    }

    private func clearHistory() {
        let isSynced = sync.isOn
        store.forgetReading()
        hasHere = false
        accountKeepsCopy = false
        endedDuring = nil
        guard isSynced else { return cleared() }
        isChanging = true
        Task {
            let isDone = await sync.change(.clear)
            isChanging = false
            guard !isDone else { return cleared() }
            if session.phase == .signedIn { accountKeepsCopy = true } else { endedDuring = .clear }
            HomeScreenActions.refresh()
            UIAccessibility.post(notification: .announcement, argument: note)
        }
    }

    private func cleared() {
        // The app's icon may still offer the comic read last.
        HomeScreenActions.refresh()
        hasCleared = true
        UIAccessibility.post(notification: .announcement, argument: "Reading history cleared")
    }
}
