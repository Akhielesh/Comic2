import SwiftUI

/// Reader settings (§ 4.6.7). Changes apply at once to the comic behind the sheet and stay on this device.
struct ReaderSettingsPage: View {
    /// The style that shows until the reader picks one: the creator's, else Flip.
    let creatorTurn: PageTurnStyle?

    @AppStorage(ReaderPreferenceKey.pageTurn) private var pageTurn = ""
    @AppStorage(ReaderPreferenceKey.room) private var room = ReaderRoom.system
    @AppStorage(ReaderPreferenceKey.keepsScreenOn) private var keepsScreenOn = true
    @AppStorage(FoldToTurn.optedInKey) private var foldToTurn = false
    @AppStorage(FoldToTurn.hasHingeKey) private var hasHinge = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Page turn", selection: style) {
                        ForEach(PageTurnStyle.allCases, id: \.self) { style in
                            Text(style.title).tag(style)
                        }
                    }
                    .accessibilityIdentifier("reader.settings.pageTurn")
                    if hasHinge {
                        Toggle("Fold to turn", isOn: $foldToTurn)
                            .tint(DSColor.switchTrack)
                            .accessibilityHint("Turns one page each time you fold and open.")
                    }
                } footer: {
                    if reduceMotion {
                        Text("Reduce Motion is on, so pages change at once in every style.")
                    }
                }
                Section {
                    Picker("Room", selection: $room) {
                        ForEach(ReaderRoom.allCases) { room in
                            Text(room.title).tag(room)
                        }
                    }
                    .accessibilityIdentifier("reader.settings.room")
                    Toggle("Keep the screen on", isOn: $keepsScreenOn)
                        .tint(DSColor.switchTrack)
                        .accessibilityIdentifier("reader.settings.keepScreenOn")
                } footer: {
                    Text("The room is the light around the page. The screen stays on only while a comic is open.")
                }
            }
            .dsHaptic(.filterChosen, trigger: pageTurn + room.rawValue)
            .navigationTitle("Reader settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("reader.settings.done")
                }
            }
        }
        .tint(DSColor.ink)
        .presentationDetents([.medium, .large])
    }

    private var style: Binding<PageTurnStyle> {
        Binding(
            get: { PageTurnStyle.resolved(readerPick: PageTurnStyle(rawValue: pageTurn), creator: creatorTurn) },
            set: { pageTurn = $0.rawValue }
        )
    }
}
