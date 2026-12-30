import Foundation
import UIKit

/// The comics whose pages were opened last, held for a moment, so the reader opens with what the page has just read
/// instead of asking for it again. Only in memory, only published comics, two at most and two minutes at most.
@MainActor
final class HeldComics {
    static let shared = HeldComics()

    private struct Held {
        let slug: String
        let book: PublishedBook
        /// Files the reader may want next, and the small copies Look inside draws.
        var pictures: [URL: Data] = [:]
        var looks: [LookInside.Page: UIImage] = [:]
    }

    private var hold = BriefHold<String, Held>(limit: 2, lifetime: 120)
    /// The pictures on their way: a reader that opens meanwhile waits for the same download.
    private var fetching: [URL: Task<Data, any Error>] = [:]
    private var ending: Task<Void, Never>?
    /// Until when the lettering engine that Look inside started may stay.
    private var lettersEnd: Date?
    /// A page's picture is far smaller; a larger file is fetched again when it is read.
    private static let largestPicture = 8 * 1_024 * 1_024

    private init() {
        _ = NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification,
                                                   object: nil, queue: .main) { _ in
            Task { @MainActor in HeldComics.shared.forgetAll() }
        }
        _ = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification,
                                                   object: nil, queue: .main) { _ in
            Task { @MainActor in
                // Elsewhere reading them again would cost, or not work at all. They end by themselves soon.
                if ReadingConnection.now == .unmetered { HeldComics.shared.forgetAll() }
            }
        }
    }

    // MARK: The book

    func keep(_ book: PublishedBook, for link: PublishedComicLink) {
        guard !book.isUnlisted, !link.isEmbed, !HiddenComicsStore.shared.isHidden(link.slug) else { return }
        let now = Date()
        var held = Held(slug: link.slug, book: book)
        if let before = hold.value(for: link.slug, now: now) {
            // A page may have been taken out since.
            let shown = Set(book.pictures)
            held.pictures = before.pictures.filter { shown.contains($0.key) }
            held.looks = before.looks.filter { $0.key.files.allSatisfy(shown.contains) }
        }
        hold.keep(held, for: link.slug, now: now)
        letGoInTime()
    }

    /// The comic as `link` opens it; nil when it is not held.
    func book(for link: PublishedComicLink) -> PublishedBook? {
        link.isEmbed ? nil : hold.value(for: link.slug, now: Date())?.book.opened(by: link)
    }

    /// The pictures of the page the reader would open at now: the one the person is on, otherwise the comic's first.
    func openingPictures(of link: PublishedComicLink) -> [URL] {
        guard let book = book(for: link) else { return [] }
        let places = ReadingPlaceStore()
        let start = ReadingStart(linkPage: nil, linkEdition: nil, record: places.record(for: link.slug),
                                 earlierPage: places.plainPage(for: link.slug),
                                 account: ReadingSyncStore.shared.place(in: link.slug), editions: book.languages,
                                 defaultEdition: book.selectedLanguage,
                                 lastPage: { book.pages(in: $0).last?.number })
        let pages = book.pages(in: start.edition)
        let index = start.page.map { book.index(for: $0, in: pages) } ?? book.initialPage(in: pages)
        return pages.indices.contains(index) ? pages[index].files : []
    }

    // MARK: Its pictures

    func picture(at url: URL) -> Data? {
        hold.values(now: Date()).lazy.compactMap { $0.pictures[url] }.first
    }

    /// The picture, if it is held or on its way.
    func pictureOnItsWay(at url: URL) async -> Data? {
        if let held = picture(at: url) { return held }
        guard let running = fetching[url] else { return nil }
        return try? await running.value
    }

    /// Fetches a picture and holds it together with its comic. Asked for twice at once, it is fetched once.
    func fetch(_ url: URL, with load: @escaping @Sendable () async throws -> Data) async throws -> Data {
        if let running = fetching[url] { return try await running.value }
        let task = Task { try await load() }
        fetching[url] = task
        defer { fetching[url] = nil }
        let picture = try await task.value
        if picture.count <= Self.largestPicture { change(url) { $0.pictures[url] = picture } }
        return picture
    }

    func look(of page: LookInside.Page) -> UIImage? {
        hold.values(now: Date()).lazy.compactMap { $0.looks[page] }.first
    }

    func keep(_ look: UIImage, of page: LookInside.Page) {
        guard let picture = page.files.first else { return }
        change(picture) { $0.looks[page] = look }
    }

    /// Look inside is about to have a page lettered.
    func startsLetters() {
        lettersEnd = Date().addingTimeInterval(120)
        letGoInTime()
    }

    private func change(_ url: URL, _ change: (inout Held) -> Void) {
        let now = Date()
        for held in hold.values(now: now) where held.book.pictures.contains(url) {
            hold.change(held.slug, now: now, change)
        }
    }

    // MARK: Letting go

    /// It was hidden, or it is gone.
    func forget(_ slug: String) {
        hold.forget(slug)
    }

    /// Memory is short, the app has gone to the background, or somebody signed in or out.
    func forgetAll() {
        hold.forgetAll()
        // Its time still ends later: a page that was waiting may start it again. So may a reader that is open.
        if lettersEnd != nil { Task { await LetterEngine.shared.letGo() } }
    }

    private func letGoInTime() {
        guard ending == nil else { return }
        ending = Task {
            while let end = [hold.nextEnd, lettersEnd].compactMap({ $0 }).min() {
                try? await Task.sleep(for: .seconds(max(1, end.timeIntervalSinceNow)))
                hold.expire(now: Date())
                if let end = lettersEnd, end <= Date() {
                    lettersEnd = nil
                    await LetterEngine.shared.letGo()
                }
            }
            ending = nil
        }
    }
}

extension ReadingConnection {
    /// The connection as the screens outside the reader know it.
    @MainActor static var now: Self {
        if NetworkStatus.shared.isOffline || OfflineLibrary.shared.connection == .none { return .offline }
        if NetworkStatus.shared.isLowData { return .lowData }
        return OfflineLibrary.shared.connection == .metered ? .cellular : .unmetered
    }
}
