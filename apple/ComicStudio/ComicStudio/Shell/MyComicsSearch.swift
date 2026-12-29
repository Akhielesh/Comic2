import Accessibility
import SwiftUI

/// Where Search looks. Signed out there is only the Library, and no choice is shown.
enum SearchPlace: CaseIterable, Identifiable {
    case library, myComics

    var id: Self { self }

    var title: String {
        switch self {
        case .library: return "Library"
        case .myComics: return "My comics"
        }
    }
}

/// "Search in", under the field: both places side by side, or a menu at the accessibility text sizes, where the
/// system's segments would not grow (EXPERIENCE § 4.6.2). It is not the search field's own scope bar, which has no such
/// form and goes away with the keyboard while its results stay.
struct SearchPlacePicker: View {
    @Binding var place: SearchPlace
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            Menu {
                picker
            } label: {
                HStack(spacing: 6) {
                    Text(place.title)
                    Image(systemName: "chevron.down").imageScale(.small)
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .accessibilityLabel("Search in")
            .accessibilityValue(place.title)
            .accessibilityInputLabels(["Search in", place.title])
            .accessibilityIdentifier("search.place")
        } else {
            picker
                .pickerStyle(.segmented)
                .frame(maxWidth: 480)
                .accessibilityIdentifier("search.place")
        }
    }

    private var picker: some View {
        Picker("Search in", selection: $place) {
            ForEach(SearchPlace.allCases) { choice in
                Text(choice.title).tag(choice)
            }
        }
    }
}

/// Search among the person's own comics, by title. The kept list answers at once, also with no connection; the server is
/// asked for a newer one when the person chooses My comics here, as on opening the My comics tab.
struct MyComicsSearch: View {
    let words: String
    let onClear: () -> Void
    @State private var session = AccountSession.shared
    @State private var store = MyComicsStore.shared
    @State private var network = NetworkStatus.shared
    /// When the edit times were last worked out.
    @State private var now = Date()
    @State private var announced = ""
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(PresentationStack.self) private var presentations

    /// What is spoken once the typing pauses: the count for these words, when there is a list to count in.
    private struct Count: Equatable {
        let words: String
        let hasList: Bool
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if network.isOffline {
                LibraryOfflineLine(text: store.comics == nil ? "You’re offline. Your comics show here once you connect."
                                       : "Offline — searching the comics you had")
            } else if store.hasFailed {
                LibraryTroubleNote(message: "Couldn’t load your comics. They’re safe.") {
                    await store.refresh(asked: true)
                }
            }
            if words.isEmpty {
                ContentUnavailableView {
                    Label("Search your comics", systemImage: "magnifyingglass")
                } description: {
                    Text("Type a comic’s title.")
                }
            } else if let comics = store.comics {
                results(LibrarySearch.titles(for: words, in: comics))
            } else if !network.isOffline && !store.hasFailed {
                SearchingLine()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // On choosing My comics, and once more when the connection is back.
        .task(id: network.isOffline) { await readList() }
        .task(id: Count(words: words, hasList: store.comics != nil)) { await announceCount() }
    }

    private func readList() async {
        guard let person = session.user else { return }
        store.open(for: person)
        now = Date()
        guard !network.isOffline else { return }
        await store.refresh()
        now = Date()
    }

    private func announceCount() async {
        guard !words.isEmpty, words != announced else { return }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled, let comics = store.comics else { return }
        announced = words
        let count = LibrarySearch.titles(for: words, in: comics).count
        AccessibilityNotification.Announcement(count == 0 ? noMatch : LibraryComic.comicCount(count)).post()
    }

    private var noMatch: String { "No comics match “\(words)”." }

    @ViewBuilder
    private func results(_ comics: [MyComic]) -> some View {
        if comics.isEmpty {
            ContentUnavailableView {
                Label(noMatch, systemImage: "magnifyingglass")
            } description: {
                Text("Try another word from its title.")
            } actions: {
                Button(action: onClear) { LibrarySecondaryLabel(title: "Clear search", systemImage: nil) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("search.clear")
            }
        } else {
            Text(LibraryComic.comicCount(comics.count))
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .accessibilityIdentifier("search.count")
            LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
                ForEach(comics) { comic in
                    MyComicCard(comic: comic, now: now, isOffline: network.isOffline,
                                onOpen: { openStudioPath?(comic.studioPath(on: $0)) },
                                onRead: { presentations.present(ReaderLayer(url: $0)) })
                }
            }
        }
    }

    /// As on My comics: one card to a row on iPhone, as many as fit on a wider screen.
    private var columns: [GridItem] {
        typeSize.isAccessibilitySize
            ? [GridItem(.flexible(), alignment: .top)]
            : [GridItem(.adaptive(minimum: 300), spacing: 16, alignment: .top)]
    }
}
