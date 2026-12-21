import SwiftUI

/// A page's transcript under its artwork (R57): a Transcript button that shows or hides the page's words, each run
/// marked with its language and selectable. `ReaderPages` shows it for pages that are not withheld and have words.
struct ReaderTranscriptPanel: View {
    let page: PublishedBookPage
    let language: String
    let ink: Color
    let readingFocus: Bool
    /// The pages whose transcript is open, kept by `ReaderPages` across page turns.
    @Binding var openTranscripts: Set<String>

    var body: some View {
        let open = openTranscripts.contains(page.id)
        VStack(alignment: .leading, spacing: 0) {
            Button {
                if open { openTranscripts.remove(page.id) } else { openTranscripts.insert(page.id) }
            } label: {
                HStack(spacing: 8) {
                    Label("Transcript", systemImage: "text.alignleft")
                        .font(.subheadline.weight(.semibold))
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .rotationEffect(.degrees(open ? 90 : 0))
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Transcript")
            .accessibilityValue(open ? "Shown" : "Hidden")
            .accessibilityHint(open ? "Hides the words on this page." : "Shows the words on this page.")
            if open {
                words
                    .padding(.bottom, 8)
            }
        }
        .tint(ink)
        .padding(.horizontal, readingFocus ? 16 : 6)
    }

    private var words: some View {
        var passage = AttributedString()
        for run in page.transcriptRuns {
            var part = AttributedString(run.text)
            part.languageIdentifier = run.language
            passage.append(part)
        }
        return Text(passage)
            .textSelection(.enabled)
            .accessibilityIdentifier("reader.transcriptText")
            .frame(maxWidth: .infinity, alignment: .leading)
            .environment(\.layoutDirection, Locale.Language(identifier: language).characterDirection == .rightToLeft ? .rightToLeft : .leftToRight)
    }
}
