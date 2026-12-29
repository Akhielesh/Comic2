import SwiftUI

/// R26, EXPERIENCE § 2.10: every keyboard command, declared once with SwiftUI `commands`, so each shows in the iPad
/// menu bar, in the ⌘-hold list and later on the Mac. A command is disabled while nothing offers it. The shell offers
/// its own through `shellCommands`; a screen offers its commands (Read to me, Edition, Transcript) by publishing them
/// with `.focusedSceneValue` from its own view while it is shown. Every command is also reachable without a keyboard.
struct AppCommands: Commands {
    @FocusedValue(\.shellCommands) private var shell
    @FocusedValue(\.readToMeCommand) private var readToMe
    @FocusedValue(\.editionCommand) private var edition
    @FocusedValue(\.transcriptCommand) private var transcript
    @FocusedValue(\.wholePageCommand) private var wholePage

    var body: some Commands {
        // File: New comic, Open shared link, Close. They replace the system's New Window item, which also takes ⌘N
        // where several windows are allowed (the Mac, iPad) and would answer it before New comic did. People still open
        // another window from the system (Stage Manager, Split View, the Dock).
        CommandGroup(replacing: .newItem) {
            Button("New comic") { shell?.newComic?() }
                .keyboardShortcut("n", modifiers: .command)
                .disabled(shell?.newComic == nil)
            Button("Open shared link") { shell?.openSharedLink?() }
                .keyboardShortcut("o", modifiers: [.command, .shift])
                .disabled(shell?.openSharedLink == nil)
            Divider()
            // The topmost thing shown: a sheet, then the reader. The workspace closes this way only while the Studio is
            // at its start or still opening (R75), and a gate never does.
            Button("Close") { shell?.close?() }
                .keyboardShortcut("w", modifiers: .command)
                .disabled(shell?.close == nil)
            // Escape goes one step back: from a panel to its page, and then out of the comic.
            Button(wholePage == nil ? "Dismiss" : "Whole page") {
                if let wholePage { wholePage.perform() } else { shell?.close?() }
            }
            .keyboardShortcut(.escape, modifiers: [])
            .disabled(shell?.close == nil && wholePage == nil)
        }
        // View: the tabs, Search, then the reader's commands.
        CommandGroup(before: .toolbar) {
            ForEach(AppSection.allCases) { section in
                Button(section.title) { shell?.select?(section) }
                    .keyboardShortcut(section.shortcut, modifiers: .command)
                    .disabled(shell?.select == nil)
            }
            Button("Search comics") { shell?.find?() }
                .keyboardShortcut("f", modifiers: .command)
                .disabled(shell?.find == nil)
            Divider()
            Button("Read to me") { readToMe?.perform() }
                .keyboardShortcut("r", modifiers: .command)
                .disabled(readToMe == nil)
            Button("Edition") { edition?.perform() }
                .keyboardShortcut("e", modifiers: .command)
                .disabled(edition == nil)
            Button("Transcript") { transcript?.perform() }
                .keyboardShortcut("t", modifiers: .command)
                .disabled(transcript == nil)
        }
    }
}

/// What the shell's commands do right now; a nil action disables its command.
struct ShellCommandActions {
    /// ⌘1–⌘3: show a tab (only while nothing is presented over the tabs).
    var select: ((AppSection) -> Void)?
    /// ⌘F: the Search tab with its field focused.
    var find: (() -> Void)?
    /// ⌘N: New comic, which leads to the studio.
    var newComic: (() -> Void)?
    /// ⌘⇧O: the reader's link form.
    var openSharedLink: (() -> Void)?
    /// ⌘W and Escape: the topmost layer that closes that way.
    var close: (() -> Void)?
}

/// A command a shown screen offers (Read to me, Edition, Transcript).
struct ScreenCommand {
    let perform: () -> Void
}

private struct ShellCommandsKey: FocusedValueKey {
    typealias Value = ShellCommandActions
}

private struct ReadToMeCommandKey: FocusedValueKey {
    typealias Value = ScreenCommand
}

private struct EditionCommandKey: FocusedValueKey {
    typealias Value = ScreenCommand
}

private struct TranscriptCommandKey: FocusedValueKey {
    typealias Value = ScreenCommand
}

private struct WholePageCommandKey: FocusedValueKey {
    typealias Value = ScreenCommand
}

extension FocusedValues {
    /// Published by the shell and by every presented layer.
    var shellCommands: ShellCommandActions? {
        get { self[ShellCommandsKey.self] }
        set { self[ShellCommandsKey.self] = newValue }
    }

    /// ⌘R, published by the reader while it can read aloud.
    var readToMeCommand: ScreenCommand? {
        get { self[ReadToMeCommandKey.self] }
        set { self[ReadToMeCommandKey.self] = newValue }
    }

    /// ⌘E, published by the reader while it has more than one edition.
    var editionCommand: ScreenCommand? {
        get { self[EditionCommandKey.self] }
        set { self[EditionCommandKey.self] = newValue }
    }

    /// ⌘T, published by the reader.
    var transcriptCommand: ScreenCommand? {
        get { self[TranscriptCommandKey.self] }
        set { self[TranscriptCommandKey.self] = newValue }
    }

    /// Escape, published by the reader while a panel fills the screen.
    var wholePageCommand: ScreenCommand? {
        get { self[WholePageCommandKey.self] }
        set { self[WholePageCommandKey.self] = newValue }
    }
}

private struct ShellCommandActionsKey: EnvironmentKey {
    static var defaultValue: ShellCommandActions { ShellCommandActions() }
}

extension EnvironmentValues {
    /// The shell's commands, handed down so each presented layer publishes them too.
    var shellCommandActions: ShellCommandActions {
        get { self[ShellCommandActionsKey.self] }
        set { self[ShellCommandActionsKey.self] = newValue }
    }
}
