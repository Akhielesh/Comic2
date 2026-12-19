import SwiftUI

/// The edition picker in the reader's navigation bar (R57), naming each edition in English. `ReaderScreen` shows it
/// only when the book has more than one edition.
struct ReaderEditionMenu: View {
    let languages: [String]
    @Binding var selection: String

    var body: some View {
        Menu {
            Picker("Edition", selection: $selection) {
                ForEach(languages, id: \.self) { code in
                    Text(Locale(identifier: "en").localizedString(forIdentifier: code) ?? code)
                        .tag(code)
                }
            }
        } label: {
            Label("Edition", systemImage: "character.bubble")
        }
        .accessibilityIdentifier("reader.editions")
    }
}
