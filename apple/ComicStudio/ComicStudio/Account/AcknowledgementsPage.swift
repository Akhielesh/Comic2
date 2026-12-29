import SwiftUI

/// Whose work the app brings along: the typefaces of the balloons, each with its makers, and the licenses in full. Their
/// licenses ask for it.
struct AcknowledgementsPage: View {
    @State private var credits: LetterCredits?

    var body: some View {
        List {
            if let credits {
                Section {
                    ForEach(credits.licences) { licence in
                        AccountPageRow(title: licence.name, id: "acknowledgements." + licence.id) {
                            LicencePage(licence: licence)
                        }
                    }
                } header: {
                    Text("Licenses").foregroundStyle(DSColor.muted)
                }
                Section {
                    ForEach(credits.typefaces) { typeface in
                        row(typeface, licence: credits.licences.first { $0.id == typeface.licence }?.name)
                    }
                } header: {
                    Text("Typefaces").foregroundStyle(DSColor.muted)
                } footer: {
                    Text("The words in balloons are set in these typefaces.")
                        .foregroundStyle(DSColor.muted)
                }
            }
        }
        .navigationTitle("Acknowledgements")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if credits == nil { credits = await Self.read() }
        }
    }

    private func row(_ typeface: LetterCredits.Typeface, licence: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: typeface.name)
                .foregroundStyle(DSColor.ink)
            Text(verbatim: typeface.copyright)
                .font(.footnote)
                .foregroundStyle(DSColor.muted)
            if let licence {
                Text(verbatim: licence)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    private nonisolated static func read() async -> LetterCredits? {
        guard let file = try? Data(contentsOf: LetterFiles.shipped.credits) else { return nil }
        return try? JSONDecoder().decode(LetterCredits.self, from: file)
    }
}

/// A license in full, a paragraph at a time, so VoiceOver can move through it.
private struct LicencePage: View {
    let licence: LetterCredits.Licence

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, paragraph in
                    Text(verbatim: paragraph)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .font(.footnote)
            .foregroundStyle(DSColor.ink)
            .textSelection(.enabled)
            .padding(20)
            .frame(maxWidth: 700)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle(licence.name)
        .navigationBarTitleDisplayMode(.inline)
    }

    private var paragraphs: [String] {
        licence.text.split(separator: "\n").map(String.init)
    }
}
