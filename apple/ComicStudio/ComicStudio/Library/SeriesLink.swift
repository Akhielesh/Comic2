import SwiftUI

/// The way to a series or a collection from the Library: its own page while that can be shown, otherwise the Library's
/// grid of the issues it has (`LibraryShelves.way`). Where neither can be, the words stay words.
struct SeriesLink<Label: View>: View {
    let series: String
    let filter: LibraryFilter
    /// What VoiceOver reads for it, and whether it is one of stories without numbers.
    let spoken: String
    let isCollection: Bool
    /// Before the series' own page comes up over the screen, which stays where it is.
    var onOpen: () -> Void = {}
    /// Told whether it leads anywhere.
    @ViewBuilder let label: (_ leads: Bool) -> Label
    @Environment(PresentationStack.self) private var presentations

    var body: some View {
        switch SeriesWays.way(to: series, filter: filter, over: presentations) {
        case .page:
            named(Button {
                onOpen()
                presentations.showSeries(series)
            } label: { target })
        case .grid:
            named(NavigationLink(value: LibraryRoute.shelf(.series(series), filter)) { target })
        case nil:
            label(false)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(spoken)
        }
    }

    private var target: some View {
        label(true)
            .contentShape(Rectangle())
            .hoverEffect(.highlight)
    }

    private func named(_ control: some View) -> some View {
        control
            .buttonStyle(.plain)
            .accessibilityLabel(spoken)
            .accessibilityHint(isCollection ? "Shows all stories." : "Shows all issues.")
    }
}

@MainActor
enum SeriesWays {
    static func way(to series: String, filter: LibraryFilter, over presentations: PresentationStack) -> LibraryShelves.SeriesWay? {
        // Its page may have been read, or come to know another issue, while a reader was over this screen.
        _ = presentations.showsLayers
        return LibraryShelves.way(toSeries: series, in: LibraryStore.shared.catalog, filter: filter,
                                  isOffline: ReadingConnection.now == .offline,
                                  listed: HeldSets.shared.held(series)?.issues)
    }
}
