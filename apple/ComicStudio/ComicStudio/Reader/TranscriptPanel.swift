import SwiftUI

/// The words of the page on screen in reading order (§ 5.6), each run marked with its language and selectable: a sheet
/// on iPhone, a panel beside the page where there is room. It follows the page as it turns.
struct ReaderTranscriptPanel: View {
    let pages: [PublishedBookPage]
    let language: String
    let close: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(pages.first?.readerLabel ?? "Transcript")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 12)
                Button(action: close) {
                    Text("Done")
                        .font(.body.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityHint("Closes the transcript.")
                .accessibilityIdentifier("reader.transcript.done")
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    ForEach(pages) { page in
                        if page.id != pages.first?.id {
                            Text(page.readerLabel)
                                .font(.headline)
                                .accessibilityAddTraits(.isHeader)
                        }
                        words(of: page)
                    }
                }
                .padding(20)
                .id(pages.map(\.id))
                .transition(.opacity)
            }
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: pages.map(\.id))
        }
        .foregroundStyle(DSColor.ink)
        .tint(DSColor.ink)
        .background(DSColor.paper)
    }

    @ViewBuilder
    private func words(of page: PublishedBookPage) -> some View {
        if page.isWithheld || page.transcriptRuns.isEmpty {
            Text("There are no words on this page.")
                .foregroundStyle(DSColor.muted)
        } else {
            Text(page.spokenTranscript)
                .font(.body)
                .textSelection(.enabled)
                .accessibilityIdentifier("reader.transcriptText")
                .frame(maxWidth: .infinity, alignment: .leading)
                .environment(\.layoutDirection, isRightToLeft ? .rightToLeft : .leftToRight)
        }
    }

    private var isRightToLeft: Bool {
        Locale.Language(identifier: language).characterDirection == .rightToLeft
    }
}
