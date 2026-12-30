import SwiftUI

/// Reader settings (§ 4.6.7). Changes apply at once to the comic behind the sheet and stay on this device.
struct ReaderSettingsPage: View {
    /// The style that shows until the reader picks one: the creator's, else Flip.
    let creatorTurn: PageTurnStyle?
    /// The edition being read: the narrator's voice is chosen for its language.
    let language: String
    let manner: ReadingManner

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ReaderSettingsForm(scope: .comic(creatorTurn: creatorTurn, language: language, manner: manner))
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

/// The settings themselves: in the reader's own sheet, and as a page of Account. `ReaderSettingRows` says which there are.
struct ReaderSettingsForm: View {
    enum Scope {
        /// Over a comic, whose creator may have chosen a page turn.
        case comic(creatorTurn: PageTurnStyle?, language: String, manner: ReadingManner)
        /// Away from any comic: until the reader picks a page turn, each comic keeps its creator's.
        case everyComic
    }

    let scope: Scope

    @AppStorage(ReaderPreferenceKey.pageTurn) private var pageTurn = ""
    @AppStorage(ReaderPreferenceKey.room) private var room = ReaderRoom.system
    @AppStorage(ReaderPreferenceKey.keepsScreenOn) private var keepsScreenOn = true
    @AppStorage(ReaderPreferenceKey.keepsButtons) private var keepsButtons = false
    @AppStorage(ReadToMePreferences.speedKey) private var speed = NarrationSpeed.normal.rawValue
    @AppStorage(ReadToMePreferences.voicesKey) private var voices = ""
    @AppStorage(ReadToMePreferences.skipsSoundEffectsKey) private var skipsSoundEffects = false
    @AppStorage(ReadToMePreferences.followsPanelsKey) private var followsPanels = true
    @AppStorage(FoldToTurn.optedInKey) private var foldToTurn = false
    @AppStorage(FoldToTurn.hasHingeKey) private var hasHinge = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        let narrators = casting?.choices(for: voiceLanguage) ?? []
        // One voice alone is no choice.
        let rows = ReaderSettingRows(manner, hasHinge: hasHinge, hasVoices: narrators.count > 1)
        Form {
            Section {
                ForEach(rows.page) { row($0, narrators: narrators) }
            } header: {
                heading("Page")
            } footer: {
                VStack(alignment: .leading, spacing: 8) {
                    if let noTurns = rows.noTurns {
                        Text(noTurns)
                    } else if reduceMotion {
                        Text("Reduce Motion is on, so pages change at once in every style.")
                    }
                    Text(ScreenRest.words)
                }
                .foregroundStyle(DSColor.muted)
            }
            Section {
                ForEach(rows.readToMe) { row($0, narrators: narrators) }
            } header: {
                heading("Read to me")
            } footer: {
                voiceNotes(narrators)
            }
            Section {
                ForEach(rows.whileItReads) { row($0, narrators: narrators) }
            } header: {
                heading("While it reads")
            } footer: {
                Text(reduceMotion ? "Reduce Motion is on, so the page stays still while it is read to you."
                     : "The page moves to each panel as it is read to you.")
                    .foregroundStyle(DSColor.muted)
            }
            Section {
                AccountPageRow(title: "How to turn and zoom", id: "reader.settings.gestures") {
                    ReaderGesturesPage(manner: manner)
                }
            }
        }
        .dsHaptic(.filterChosen, trigger: pageTurn + room.rawValue + String(speed) + voices)
        // Also on the way back from Settings, where there are more voices to get.
        .task(id: scenePhase == .background) {
            if scenePhase != .background { await InstalledVoices.shared.look() }
        }
        .navigationTitle("Reader settings")
        .navigationBarTitleDisplayMode(.inline)
    }

    // MARK: The rows

    private func heading(_ words: String) -> some View {
        Text(words).foregroundStyle(DSColor.muted)
    }

    @ViewBuilder
    private func voiceNotes(_ narrators: [NarrationVoice]) -> some View {
        if !narrators.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                if narrators.count > 1 { Text("Comics with a recorded cast keep their own voices.") }
                if narrators.allSatisfy({ $0.quality == .standard }) {
                    Text("Better voices are free in \(VoiceSettings.path()).")
                }
            }
            .foregroundStyle(DSColor.muted)
        }
    }

    @ViewBuilder
    private func row(_ row: ReaderSettingRows.Row, narrators: [NarrationVoice]) -> some View {
        switch row {
        case .pageTurn: turnPicker
        case .foldToTurn:
            Toggle("Fold to turn", isOn: $foldToTurn)
                .tint(DSColor.switchTrack)
                .accessibilityHint("Turns one page each time you fold and open.")
        case .background:
            Picker("Background", selection: $room) {
                ForEach(ReaderRoom.allCases) { room in
                    Text(room.title).tag(room)
                }
            }
            .accessibilityInputLabels(["Background", "Room"])
            .accessibilityIdentifier("reader.settings.room")
        case .keepsScreenOn:
            Toggle("Keep the screen on", isOn: $keepsScreenOn)
                .tint(DSColor.switchTrack)
                .accessibilityIdentifier("reader.settings.keepScreenOn")
        case .keepsButtons:
            Toggle("Keep the buttons on screen", isOn: $keepsButtons)
                .tint(DSColor.switchTrack)
                .accessibilityInputLabels(["Keep the buttons on screen", "Buttons"])
                .accessibilityIdentifier("reader.settings.keepsButtons")
        case .speed:
            Picker("Speed", selection: shownSpeed) {
                ForEach(NarrationSpeed.allCases) { speed in
                    Text(speed.label).tag(speed)
                }
            }
            .accessibilityInputLabels(["Speed", "Read to me speed"])
            .accessibilityIdentifier("reader.settings.speed")
        case .voice: voicePicker(narrators)
        case .skipsSoundEffects:
            Toggle("Skip sound effects", isOn: $skipsSoundEffects)
                .tint(DSColor.switchTrack)
                .accessibilityInputLabels(["Skip sound effects", "Sound effects"])
                .accessibilityIdentifier("reader.settings.skipSoundEffects")
        case .followsPanels:
            Toggle("Follow the panels", isOn: $followsPanels)
                .tint(DSColor.switchTrack)
                .accessibilityInputLabels(["Follow the panels", "Follow panels"])
                .accessibilityIdentifier("reader.settings.followPanels")
        }
    }

    private var turnPicker: some View {
        Picker("Page turn", selection: shownTurn) {
            if case .everyComic = scope {
                Text("The creator’s choice").tag("")
            }
            ForEach(PageTurnStyle.allCases, id: \.self) { style in
                Text(style.title).tag(style.rawValue)
            }
        }
        .accessibilityIdentifier("reader.settings.pageTurn")
    }

    private func voicePicker(_ narrators: [NarrationVoice]) -> some View {
        Picker(voiceTitle, selection: shownVoice) {
            Text("Automatic").tag("")
            ForEach(narrators, id: \.identifier) { voice in
                Text(voice.title).tag(voice.identifier)
            }
        }
        .accessibilityInputLabels(["Narrator’s voice", "Voice"])
        .accessibilityIdentifier("reader.settings.voice")
    }

    private var manner: ReadingManner {
        switch scope {
        case .comic(_, _, let manner): return manner
        case .everyComic: return .everyComic
        }
    }

    /// The picked style's name, or what shows until there is one.
    private var shownTurn: Binding<String> {
        Binding(
            get: {
                let picked = PageTurnStyle(rawValue: pageTurn)
                switch scope {
                case .comic(let creatorTurn, _, _):
                    return PageTurnStyle.resolved(readerPick: picked, creator: creatorTurn).rawValue
                case .everyComic:
                    return picked?.rawValue ?? ""
                }
            },
            set: { pageTurn = $0 }
        )
    }

    /// Away from any comic it is the person's own language, which the row then names.
    private var voiceLanguage: String {
        switch scope {
        case .comic(_, let language, _): return language
        case .everyComic: return DeviceLanguages.preferred.first ?? "en"
        }
    }

    private var voiceTitle: String {
        switch scope {
        case .comic: return "Narrator’s voice"
        case .everyComic: return "Narrator’s voice (\(VoiceChoices.name(of: voiceLanguage)))"
        }
    }

    /// The voices this device has, with the person's choices.
    private var casting: NarrationCasting? {
        var casting = InstalledVoices.shared.casting
        casting?.chosen = VoiceChoices(stored: voices)
        return casting
    }

    /// The voice that reads: one that has been removed since it was chosen shows as Automatic.
    private var shownVoice: Binding<String> {
        Binding(
            get: { casting?.chosenVoice(for: voiceLanguage)?.identifier ?? "" },
            set: { chosen in
                var choices = VoiceChoices(stored: voices)
                choices[voiceLanguage] = chosen.isEmpty ? nil : chosen
                voices = choices.stored
            }
        )
    }

    private var shownSpeed: Binding<NarrationSpeed> {
        Binding(get: { NarrationSpeed(nearest: speed) }, set: { speed = $0.rawValue })
    }
}
