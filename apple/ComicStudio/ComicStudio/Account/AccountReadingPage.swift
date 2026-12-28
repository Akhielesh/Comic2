import SwiftUI
import UIKit

/// Reading, in Account (EXPERIENCE § 4.6.25): forget where the person stopped in every published comic, and the reader's
/// settings away from any comic. The drafts and PDFs kept on this device have places of their own, which stay.
struct AccountReadingPage: View {
    @State private var canClear = false
    @State private var hasCleared = false
    @State private var asksToClear = false

    private var store: LibraryStore { .shared }

    var body: some View {
        List {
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
        .holdsLinks(while: asksToClear, key: "account.reading")
        .onAppear {
            canClear = !ReadingHistory().isEmpty || !store.reading.places.isEmpty || !store.reading.cards.isEmpty
        }
    }

    private var clear: some View {
        Button { asksToClear = true } label: {
            Text("Clear reading history")
                .foregroundStyle(canClear ? DSColor.ink : DSColor.muted)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .disabled(!canClear)
        .accessibilityHint("Asks first.")
        .accessibilityInputLabels(["Clear reading history", "Clear history"])
        .accessibilityIdentifier("account.reading.clear")
        .confirmationDialog("Clear your reading history?", isPresented: $asksToClear, titleVisibility: .visible) {
            Button("Clear reading history", role: .destructive) { clearHistory() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Every published comic opens at its beginning again on this device.")
        }
    }

    private var note: String {
        if canClear { return "Forgets the page you stopped at in every published comic. This device only." }
        return hasCleared ? "Your reading history is clear." : "There is nothing to clear on this device yet."
    }

    private func clearHistory() {
        store.forgetReading()
        // The app's icon may still offer the comic read last.
        HomeScreenActions.refresh()
        canClear = false
        hasCleared = true
        UIAccessibility.post(notification: .announcement, argument: "Reading history cleared")
    }
}

/// Forgets every comic read on this device. `LibraryStore` answers with a method of its own where it has one, which also
/// drops the cards it holds in memory; without it they go when the app next starts.
@MainActor
protocol ReadingHistoryKeeping: AnyObject {
    func forgetReading()
}

extension ReadingHistoryKeeping where Self == LibraryStore {
    func forgetReading() {
        ReadingHistory().clear()
        self.noteReading()
        LibraryFiles().write(ReadingLog(), as: .reading)
    }
}

extension LibraryStore: ReadingHistoryKeeping {}
