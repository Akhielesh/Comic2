import SwiftUI

/// The edition picker in the reader's navigation bar (§ 5.6), naming each edition in English. `ReaderScreen` shows it
/// only when the book has more than one edition. Choosing one changes the lettering and keeps the page.
struct ReaderEditionMenu: View {
    let languages: [String]
    let selection: String
    let choose: (String) -> Void

    @State private var chosen = 0

    var body: some View {
        Menu {
            Picker("Edition", selection: Binding(get: { selection }, set: { code in
                guard code != selection else { return }
                chosen += 1
                choose(code)
            })) {
                ForEach(languages, id: \.self) { code in
                    Text(Self.name(of: code)).tag(code)
                }
            }
        } label: {
            Label("Edition", systemImage: "character.bubble")
        }
        // iOS 27 leaves out the value of a menu in a bar, so its name says the choice.
        .accessibilityLabel("Edition, \(Self.name(of: selection))")
        .accessibilityHint("Changes the language of the lettering.")
        .accessibilityInputLabels(["Edition", "Language"])
        .accessibilityIdentifier("reader.editions")
        .dsHaptic(.editionChosen, trigger: chosen)
    }

    static func name(of code: String) -> String {
        Locale(identifier: "en").localizedString(forIdentifier: code) ?? code
    }
}
