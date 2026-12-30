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

/// Search among the person's own comics, by title: before anything is typed the latest ones, those that need the person
/// first. The kept list answers at once, also with no connection; the server is asked for a newer one when the person
/// chooses My comics here and when they come back, as on the My comics tab.
struct MyComicsSearch: View {
    let words: String
    let onClear: () -> Void
    @State private var session = AccountSession.shared
    @State private var store = MyComicsStore.shared
    @State private var network = NetworkStatus.shared
    /// When the edit times were last worked out.
    @State private var now = Date()
    @State private var isOnScreen = false
    /// What was spoken last, so coming back to the same answer says nothing.
    @State private var announced: News?
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    /// What is spoken once the typing pauses: how many comics match these words, nil while that is not known.
    private struct News: Equatable {
        let words: String
        let spoken: String?
    }

    /// Neither under another tab nor under the studio or the reader: nothing is read or spoken for it there.
    private var isInFront: Bool { isOnScreen && !presentations.showsLayers }

    /// A newer list is on its way.
    private var isReading: Bool { store.isReading && !network.isOffline }

    var body: some View {
        let answer = OwnComicsAnswer(words: words, in: store.comics, isReading: isReading)
        let news = News(words: words, spoken: isInFront ? answer.spoken(for: words) : nil)
        VStack(alignment: .leading, spacing: 18) {
            if network.isOffline {
                LibraryOfflineLine(text: store.comics == nil ? "You’re offline. Your comics show here once you connect."
                                       : "Offline — searching the comics you had")
            } else if store.hasFailed {
                LibraryTroubleNote(message: "Couldn’t load your comics. They’re safe.") {
                    await refresh(asked: true)
                }
            }
            switch answer {
            case .latest, .matches:
                results(answer.comics)
            case .noMatch:
                nothingFound
            case .noComics:
                noComics
            case .unknown:
                if isReading || (!network.isOffline && !store.hasFailed) {
                    SearchingLine(words: words.isEmpty ? "Loading your comics…" : "Searching…")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear {
            isOnScreen = true
            cameBack()
        }
        .onDisappear { isOnScreen = false }
        .onChange(of: scenePhase) { _, phase in if phase == .active { cameBack() } }
        .onChange(of: network.isOffline) { _, offline in
            guard !offline else { return }
            store.retryCovers()
            cameBack()
        }
        // Back from the studio or the reader: what changed there shows here.
        .onChange(of: presentations.showsLayers) { _, shows in if !shows { cameBack() } }
        .task(id: news) { await announce(news) }
        .deletesComics()
    }

    /// The kept list at once, then a read if the last one is old.
    private func cameBack() {
        guard isInFront, scenePhase != .background, let person = session.user else { return }
        store.open(for: person)
        now = Date()
        Task { await refresh(asked: false) }
    }

    private func refresh(asked: Bool) async {
        guard !network.isOffline else { return }
        await store.refresh(asked: asked)
        now = Date()
    }

    private func announce(_ news: News) async {
        guard !news.words.isEmpty else {
            announced = nil
            return
        }
        guard let spoken = news.spoken, news != announced else { return }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        announced = news
        AccessibilityNotification.Announcement(spoken).post()
    }

    @ViewBuilder
    private func results(_ comics: [MyComic]) -> some View {
        if words.isEmpty {
            SearchHeading(title: "Your latest comics")
        } else {
            Text(LibraryComic.comicCount(comics.count))
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .accessibilityIdentifier("search.count")
        }
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            ForEach(comics) { comic in
                MyComicCard(comic: comic, now: now, isOffline: network.isOffline, place: .search,
                            onOpen: { openStudioPath?(comic.studioPath(on: $0)) },
                            onRead: { read(comic, as: $0) })
            }
        }
    }

    private var nothingFound: some View {
        ContentUnavailableView {
            Label(LibrarySearch.noMatch(for: words), systemImage: "magnifyingglass")
        } description: {
            Text("Try another word from its title.").foregroundStyle(DSColor.muted)
        } actions: {
            Button(action: onClear) { LibrarySecondaryLabel(title: "Clear search", systemImage: nil) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("search.clear")
        }
    }

    /// Nothing to search yet.
    private var noComics: some View {
        ContentUnavailableView {
            Label("You have no comics yet.", systemImage: AppSection.myComics.systemImage)
        } actions: {
            StartComicButton()
        }
    }

    private func read(_ comic: MyComic, as reading: ComicReading) {
        switch reading {
        case .published(let link):
            presentations.present(ReaderLayer(url: link))
        case .own:
            presentations.read(own: comic, from: .search) { openStudioPath?(comic.studioPath(on: .read)) }
        }
    }

    /// As on My comics: one card to a row on iPhone, as many as fit on a wider screen.
    private var columns: [GridItem] {
        typeSize.isAccessibilitySize
            ? [GridItem(.flexible(), alignment: .top)]
            : [GridItem(.adaptive(minimum: 300), spacing: 16, alignment: .top)]
    }
}

/// New comic, as in the Library and My comics. A view of its own: the shell's commands change more often than the list.
private struct StartComicButton: View {
    @Environment(\.shellCommandActions) private var commands

    var body: some View {
        Button("New comic") { commands.newComic?() }
            .buttonStyle(OutlineButtonStyle())
            .accessibilityHint("Asks what your story is about.")
            .accessibilityIdentifier("search.newComic")
    }
}
