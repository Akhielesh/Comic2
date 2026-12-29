import SwiftUI

/// Reader settings (§ 4.6.7). Changes apply at once to the comic behind the sheet and stay on this device.
struct ReaderSettingsPage: View {
    /// The style that shows until the reader picks one: the creator's, else Flip.
    let creatorTurn: PageTurnStyle?

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ReaderSettingsForm(scope: .comic(creatorTurn: creatorTurn))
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
}

/// The settings themselves: in the reader's own sheet, and as a page of Account.
struct ReaderSettingsForm: View {
    enum Scope {
        /// Over a comic, whose creator may have chosen a page turn.
        case comic(creatorTurn: PageTurnStyle?)
        /// Away from any comic: until the reader picks a page turn, each comic keeps its creator's.
        case everyComic
    }

    let scope: Scope

    @AppStorage(ReaderPreferenceKey.pageTurn) private var pageTurn = ""
    @AppStorage(ReaderPreferenceKey.room) private var room = ReaderRoom.system
    @AppStorage(ReaderPreferenceKey.keepsScreenOn) private var keepsScreenOn = true
    @AppStorage(ReadToMePreferences.speedKey) private var speed = NarrationSpeed.normal.rawValue
    @AppStorage(ReadToMePreferences.skipsSoundEffectsKey) private var skipsSoundEffects = false
    @AppStorage(ReadToMePreferences.followsPanelsKey) private var followsPanels = true
    @AppStorage(FoldToTurn.optedInKey) private var foldToTurn = false
    @AppStorage(FoldToTurn.hasHingeKey) private var hasHinge = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Form {
            Section {
                Picker("Page turn", selection: shownTurn) {
                    if case .everyComic = scope {
                        Text("The creator’s choice").tag("")
                    }
                    ForEach(PageTurnStyle.allCases, id: \.self) { style in
                        Text(style.title).tag(style.rawValue)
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
                        .foregroundStyle(DSColor.muted)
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
                    .foregroundStyle(DSColor.muted)
            }
            Section {
                Picker("Read to me speed", selection: shownSpeed) {
                    ForEach(NarrationSpeed.allCases) { speed in
                        Text(speed.label).tag(speed)
                    }
                }
                .accessibilityInputLabels(["Read to me speed", "Speed"])
                .accessibilityIdentifier("reader.settings.speed")
                Toggle("Skip sound effects", isOn: $skipsSoundEffects)
                    .tint(DSColor.switchTrack)
                    .accessibilityInputLabels(["Skip sound effects", "Sound effects"])
                    .accessibilityIdentifier("reader.settings.skipSoundEffects")
                Toggle("Follow the panels", isOn: $followsPanels)
                    .tint(DSColor.switchTrack)
                    .accessibilityInputLabels(["Follow the panels", "Follow panels"])
                    .accessibilityIdentifier("reader.settings.followPanels")
            } footer: {
                Text(reduceMotion ? "Reduce Motion is on, so the page stays still while it is read to you."
                     : "The page moves to each panel as it is read to you.")
                    .foregroundStyle(DSColor.muted)
            }
        }
        .dsHaptic(.filterChosen, trigger: pageTurn + room.rawValue + String(speed))
        .navigationTitle("Reader settings")
        .navigationBarTitleDisplayMode(.inline)
    }

    /// The picked style's name, or what shows until there is one.
    private var shownTurn: Binding<String> {
        Binding(
            get: {
                let picked = PageTurnStyle(rawValue: pageTurn)
                switch scope {
                case .comic(let creatorTurn):
                    return PageTurnStyle.resolved(readerPick: picked, creator: creatorTurn).rawValue
                case .everyComic:
                    return picked?.rawValue ?? ""
                }
            },
            set: { pageTurn = $0 }
        )
    }

    private var shownSpeed: Binding<NarrationSpeed> {
        Binding(get: { NarrationSpeed(nearest: speed) }, set: { speed = $0.rawValue })
    }
}
