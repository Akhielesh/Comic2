import SafariServices
import SwiftUI
import UIKit

/// The shell opens the reader under this name (`PublishedReaderView(initialURL:)`).
typealias PublishedReaderView = ReaderScreen

/// The published reader. The screen owns the link, the loaded book, the edition, the page and its bookmark, and the
/// web sheets; the rest of `Reader/` draws it: `ReaderStates` (the link form, loading, failure, refresh and no-pages
/// states), `ReaderPages` (the page or spread, R56), `ReaderChrome` (the bottom bar, the reader options menu and the
/// page chooser, R53), `EditionMenu` and `TranscriptPanel` (R57), `ReadToMeBar` and `NarrationHighlight` (R60) and
/// `ReaderSettingsPage` (R88).
@MainActor
struct ReaderScreen: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @Environment(\.publicationContent) private var content
    @State private var input: String
    @State private var lookup: Lookup?
    @State private var phase: Phase
    @State private var language = ""
    @State private var pageNumber: Int?
    @State private var browser: BrowserPage?
    @State private var choosingPage = false
    @State private var hasChosenInitialLayout = false
    @State private var refreshProblem: PublishedComicError?

    private struct Lookup: Equatable {
        let id = UUID()
        let link: PublishedComicLink
    }

    private enum Phase {
        case form, loading, ready(PublishedBook), failed(PublishedComicError)
    }

    init(initialURL: URL? = nil) {
        let text = initialURL?.absoluteString ?? ""
        let initial = PublishedComicLink(text).map { Lookup(link: $0) }
        _input = State(initialValue: text)
        _lookup = State(initialValue: initial)
        _phase = State(initialValue: initial == nil ? .form : .loading)
    }

    var body: some View {
        let activeLookup = scenePhase == .active ? lookup : nil
        NavigationStack {
            Group {
                switch phase {
                case .form:
                    ReaderLinkForm(input: $input, open: openInput)
                case .loading:
                    ReaderLoadingState()
                case .failed(let error):
                    ReaderErrorState(error: error, link: lookup?.link, retry: reload, openWeb: openBrowser,
                                     enterAnotherLink: enterAnotherLink)
                case .ready(let book):
                    if let lookup {
                        reader(book, link: lookup.link)
                            .safeAreaInset(edge: .top, spacing: 0) {
                                if let refreshProblem { ReaderRefreshNotice(problem: refreshProblem, retry: retryRefresh) }
                            }
                    }
                }
            }
            .navigationTitle(navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .accessibilityIdentifier("sharedLink.close")
                }
            }
        }
        .environment(\.locale, Locale(identifier: "en"))
        .environment(\.layoutDirection, .leftToRight)
        .sheet(item: $browser) { page in
            switch page.mode {
            case .browser:
                PublicationBrowser(url: page.url, close: { browser = nil }).ignoresSafeArea()
            case .original:
                NavigationStack {
                    WebStudioView(destination: .publication(page.url))
                        .navigationTitle("Original layout")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Done") { browser = nil }
                            }
                        }
                }
            }
        }
        .task(id: activeLookup) {
            guard let activeLookup else { return }
            if case .failed(let problem) = phase, problem == .inactive || problem == .denied { return }
            await load(activeLookup)
        }
    }

    private var navigationTitle: String {
        if case .ready(let book) = phase { return book.title(in: language) }
        return "Open a shared comic"
    }

    private func openInput() {
        guard let link = PublishedComicLink(input) else { return }
        language = ""
        pageNumber = nil
        hasChosenInitialLayout = false
        refreshProblem = nil
        phase = .loading
        lookup = Lookup(link: link)
    }

    private func load(_ target: Lookup) async {
        do {
            let book = try await content.loadBook(target.link)
            guard !Task.isCancelled, lookup == target else { return }
            let edition = book.languages.contains(language) ? language : book.selectedLanguage
            let pages = book.pages(in: edition)
            let key = bookmarkKey(target.link)
            if book.isUnlisted { UserDefaults.standard.removeObject(forKey: key) }
            let saved = book.isUnlisted || target.link.isEmbed ? nil : UserDefaults.standard.object(forKey: key) as? Int
            let number = pageNumber ?? target.link.page ?? saved
            let index = number.map { book.index(for: $0, in: pages) } ?? book.initialPage(in: pages)
            language = edition
            pageNumber = pages.indices.contains(index) ? pages[index].number : nil
            if !book.isUnlisted && !target.link.isEmbed, let pageNumber {
                UserDefaults.standard.set(pageNumber, forKey: key)
            }
            refreshProblem = nil
            phase = .ready(book)
            if !hasChosenInitialLayout {
                hasChosenInitialLayout = true
                if pages.indices.contains(index), !pages[index].isWithheld, pages[index].needsWebRenderer, browser == nil {
                    let url = book.webURL(page: pages[index].number, language: edition)
                    browser = BrowserPage(url: url, mode: .original)
                }
            }
        } catch {
            guard !Task.isCancelled, lookup == target,
                  !(error is CancellationError), (error as? URLError)?.code != .cancelled else { return }
            let problem = publicationError(error)
            if case .ready = phase, problem == .temporarilyUnavailable || problem == .rateLimited {
                refreshProblem = problem
                return
            }
            if problem == .inactive || problem == .denied {
                UserDefaults.standard.removeObject(forKey: bookmarkKey(target.link))
                pageNumber = nil
            }
            refreshProblem = nil
            choosingPage = false
            browser = nil
            phase = .failed(problem)
        }
    }

    private func publicationError(_ error: Error) -> PublishedComicError {
        if let known = error as? PublishedComicError { return known }
        if let network = error as? URLError {
            switch network.code {
            case .notConnectedToInternet, .timedOut, .networkConnectionLost, .cannotConnectToHost,
                 .cannotFindHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff:
                return .temporarilyUnavailable
            default: break
            }
        }
        return .unavailable
    }

    private func retryRefresh() {
        guard let link = lookup?.link else { return }
        refreshProblem = nil
        lookup = Lookup(link: link)
    }

    private func enterAnotherLink() {
        lookup = nil
        input = ""
        phase = .form
    }

    private func reload() {
        guard let link = lookup?.link else { return }
        phase = .loading
        lookup = Lookup(link: link)
    }

    @ViewBuilder
    private func reader(_ book: PublishedBook, link: PublishedComicLink) -> some View {
        let pages = book.pages(in: language)
        if !pages.isEmpty {
            let index = book.index(for: pageNumber ?? pages[0].number, in: pages)
            let current = pages[index]
            let url = book.webURL(page: current.number, language: language)
            ReaderPages(book: book, pages: pages, index: index, language: language,
                        isReading: browser == nil && !choosingPage,
                        select: { go(to: $0, in: book, link: link) },
                        choosePage: { choosingPage = true },
                        openOriginal: { browser = BrowserPage(url: book.webURL(page: $0.number, language: language), mode: .original) },
                        openWeb: { openBrowser(book.webURL(page: $0.number, language: language)) },
                        reload: reload)
                .toolbar {
                    ToolbarItemGroup(placement: .primaryAction) {
                        if book.languages.count > 1 {
                            ReaderEditionMenu(languages: book.languages, selection: $language)
                        }
                        ReaderOptionsMenu(pageURL: url, openWeb: { openBrowser(url) })
                    }
                }
                .sheet(isPresented: $choosingPage) {
                    ReaderPageChooser(pages: pages, current: current,
                                      choose: { go(to: $0, in: book, link: link) },
                                      close: { choosingPage = false })
                }
                .publishedComicActivity(book.isUnlisted || link.isEmbed || browser != nil ? nil : url)
        } else {
            ReaderNoPagesState(openWeb: { openBrowser(link.url) })
        }
    }

    private func go(to page: PublishedBookPage, in book: PublishedBook, link: PublishedComicLink) {
        guard pageNumber != page.number else { return }
        pageNumber = page.number
        if !book.isUnlisted && !link.isEmbed {
            UserDefaults.standard.set(page.number, forKey: bookmarkKey(link))
        }
        UIAccessibility.post(notification: .pageScrolled, argument: page.readerLabel)
    }

    private func bookmarkKey(_ link: PublishedComicLink) -> String {
        "ComicStudio.publication.page." + link.slug
    }

    private func openBrowser(_ url: URL) {
        #if targetEnvironment(macCatalyst)
        openURL(url)
        #else
        browser = BrowserPage(url: url, mode: .browser)
        #endif
    }
}

private struct BrowserPage: Identifiable {
    enum Mode { case browser, original }
    let id = UUID()
    let url: URL
    let mode: Mode
}

private struct PublicationBrowser: UIViewControllerRepresentable {
    let url: URL
    let close: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(close: close) }
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.delegate = context.coordinator
        return controller
    }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}

    final class Coordinator: NSObject, SFSafariViewControllerDelegate {
        let close: () -> Void
        init(close: @escaping () -> Void) { self.close = close }
        func safariViewControllerDidFinish(_ controller: SFSafariViewController) { close() }
    }
}
