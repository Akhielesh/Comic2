import ImageIO
import SafariServices
import SwiftUI

@MainActor
struct PublishedReaderView: View {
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
                    linkForm
                case .loading:
                    ProgressView("Opening comic…")
                case .failed(let error):
                    errorView(error)
                case .ready(let book):
                    if let lookup {
                        reader(book, link: lookup.link)
                            .safeAreaInset(edge: .top, spacing: 0) {
                                if let refreshProblem { refreshNotice(refreshProblem) }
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

    private var linkForm: some View {
        Form {
            Section("Published comic link") {
                TextField("Paste a DreamStream share link", text: $input)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityLabel("Published comic link")
                    .accessibilityIdentifier("sharedLink.input")
                    .submitLabel(.go)
                    .onSubmit(openInput)
                if !input.isEmpty && PublishedComicLink(input) == nil {
                    Text("Use the /c/ link from a comic’s Share menu.")
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("sharedLink.validation")
                }
                Button("Open comic", action: openInput)
                    .disabled(PublishedComicLink(input) == nil)
                    .accessibilityIdentifier("sharedLink.preview")
            }
        }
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

    private func refreshNotice(_ problem: PublishedComicError) -> some View {
        HStack {
            Text(problem == .rateLimited ? "Refresh is busy. Try again in a minute." : "Showing the last loaded pages.")
                .font(.footnote)
            Spacer()
            Button("Retry") {
                guard let link = lookup?.link else { return }
                refreshProblem = nil
                lookup = Lookup(link: link)
            }
            .frame(minHeight: 44)
            .accessibilityLabel("Retry comic refresh")
        }
        .padding(.horizontal)
        .background(.bar)
    }

    private func errorView(_ error: PublishedComicError) -> some View {
        ContentUnavailableView {
            Label(error == .inactive ? "Comic unavailable" : "Couldn’t open comic", systemImage: "book.closed")
        } description: {
            Text(error.localizedDescription)
        } actions: {
            if error != .inactive, let link = lookup?.link {
                Button("Try again", action: reload)
                Button("Open web reader") { openBrowser(link.url) }
            }
            Button("Enter another link") {
                lookup = nil
                input = ""
                phase = .form
            }
        }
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
            PublicationPages(book: book, pages: pages, index: index, language: language,
                             isReading: browser == nil && !choosingPage,
                             select: { go(to: $0, in: book, link: link) },
                             choosePage: { choosingPage = true },
                             openOriginal: { browser = BrowserPage(url: book.webURL(page: $0.number, language: language), mode: .original) },
                             openWeb: { openBrowser(book.webURL(page: $0.number, language: language)) },
                             reload: reload)
                .toolbar {
                    ToolbarItemGroup(placement: .primaryAction) {
                        if book.languages.count > 1 {
                            Menu {
                                Picker("Edition", selection: $language) {
                                    ForEach(book.languages, id: \.self) { code in
                                        Text(Locale(identifier: "en").localizedString(forIdentifier: code) ?? code)
                                            .tag(code)
                                    }
                                }
                            } label: {
                                Label("Edition", systemImage: "character.bubble")
                            }
                            .accessibilityIdentifier("reader.editions")
                        }
                        Menu {
                            ShareLink(item: url) { Label("Share this page", systemImage: "square.and.arrow.up") }
                            Button("Open web reader", systemImage: "safari") { openBrowser(url) }
                        } label: {
                            Label("Reader options", systemImage: "ellipsis.circle")
                        }
                    }
                }
                .sheet(isPresented: $choosingPage) {
                    NavigationStack {
                        List(pages) { page in
                            Button {
                                go(to: page, in: book, link: link)
                                choosingPage = false
                            } label: {
                                HStack {
                                    Text(pageLabel(page))
                                    Spacer()
                                    if current.id == page.id { Image(systemName: "checkmark") }
                                }
                            }
                            .accessibilityAddTraits(current.id == page.id ? .isSelected : [])
                        }
                        .navigationTitle("Go to page")
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Close") { choosingPage = false }
                            }
                        }
                    }
                }
                .publishedComicActivity(book.isUnlisted || link.isEmbed || browser != nil ? nil : url)
        } else {
            ContentUnavailableView {
                Label("No pages available", systemImage: "book")
            } actions: {
                Button("Open web reader") { openBrowser(link.url) }
            }
        }
    }

    private func go(to page: PublishedBookPage, in book: PublishedBook, link: PublishedComicLink) {
        guard pageNumber != page.number else { return }
        pageNumber = page.number
        if !book.isUnlisted && !link.isEmbed {
            UserDefaults.standard.set(page.number, forKey: bookmarkKey(link))
        }
        UIAccessibility.post(notification: .pageScrolled, argument: pageLabel(page))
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

private func pageLabel(_ page: PublishedBookPage) -> String {
    page.number == 0 ? "Cover" : "Page \(page.number)"
}

@MainActor
private struct PublicationPages: View {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let index: Int
    let language: String
    let isReading: Bool
    let select: (PublishedBookPage) -> Void
    let choosePage: () -> Void
    let openOriginal: (PublishedBookPage) -> Void
    let openWeb: (PublishedBookPage) -> Void
    let reload: () -> Void

    @StateObject private var narrator = PublishedNarrator()
    @Environment(\.publicationContent) private var content
    @State private var usesSpreads = false
    @State private var readingFocus = false
    /// Pages whose transcript is open. An explicit control rather than a DisclosureGroup, so the
    /// button reads the same to VoiceOver (and to UI tests) on iOS 17 through iOS 26.
    @State private var openTranscripts: Set<String> = []
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var minimumWidth: CGFloat = 244

    private var paper: Color { colorScheme == .dark ? Color(uiColor: .systemBackground) : StudioTheme.paper }
    private var ink: Color { colorScheme == .dark ? .primary : StudioTheme.ink }
    private var accent: Color { colorScheme == .dark ? .orange : StudioTheme.accent }

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { geometry in
                let layout = ComicReadingArea(size: geometry.size, division: activeDivision(in: geometry),
                                              minimumPageWidth: minimumWidth,
                                              allowsSpreads: widthClass != .compact && !typeSize.isAccessibilitySize)
                let navigation = ComicSpreadPagination(current: index, count: pages.count, usesSpreads: layout.hasSpread)
                let visible = navigation.visible
                ZStack(alignment: .topLeading) {
                    ForEach(visible, id: \.self) { position in
                        let first = position == visible.lowerBound
                        let leading = book.isRightToLeft ? !first : first
                        let region = visible.count == 1 ? layout.single : (leading ? layout.leading : layout.trailing)
                        pageView(pages[position], paired: visible.count > 1)
                            .id(pages[position].id)
                            .frame(width: region.width, height: region.height)
                            .padding(.leading, region.minX)
                            .padding(.top, region.minY)
                    }
                }
                .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
                .contentShape(Rectangle())
                .simultaneousGesture(DragGesture(minimumDistance: 32).onEnded { drag in
                    let horizontal = drag.translation.width
                    guard abs(horizontal) >= 48, abs(horizontal) > abs(drag.translation.height) * 1.5 else { return }
                    let forward = book.isRightToLeft ? horizontal > 0 : horizontal < 0
                    if let destination = forward ? navigation.next : navigation.previous {
                        select(pages[destination])
                    }
                })
                .foldPageTurning(page: index, canAdvance: navigation.next != nil, isReading: isReading) {
                    if let next = navigation.next { select(pages[next]) }
                }
                .onChange(of: layout.hasSpread, initial: true) { _, spread in usesSpreads = spread }
            }
            pageControls(ComicSpreadPagination(current: index, count: pages.count, usesSpreads: usesSpreads))
        }
        .background(paper)
        .toolbarBackground(paper, for: .navigationBar)
        .toolbar(readingFocus ? .hidden : .visible, for: .navigationBar)
        .onChange(of: pages[index]) { narrator.stop() }
        .onChange(of: language) { narrator.stop() }
        .onChange(of: isReading) { if !isReading { narrator.stop() } }
        .onDisappear { narrator.stop() }
        .alert("Couldn’t read this page", isPresented: Binding(
            get: { narrator.playbackError != nil },
            set: { if !$0 { narrator.stop() } }
        )) {
            Button("OK", role: .cancel) { }
        } message: {
            Text(narrator.playbackError ?? "")
        }
    }

    private func pageView(_ page: PublishedBookPage, paired: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if paired {
                    Button { select(page) } label: {
                        HStack {
                            Text(pageLabel(page))
                            if pages[index].id == page.id {
                                Image(systemName: "checkmark.circle.fill").accessibilityHidden(true)
                            }
                        }
                        .frame(minHeight: 44)
                    }
                    .accessibilityAddTraits(pages[index].id == page.id ? .isSelected : [])
                    .accessibilityHint("Keep this page when the spread closes.")
                }
                if page.isWithheld {
                    Label("Artwork withheld", systemImage: "eye.slash")
                } else if page.needsWebRenderer {
                    Button("Read original layout", systemImage: "book") { openOriginal(page) }
                        .buttonStyle(.borderedProminent)
                    Text("The web reader preserves this comic’s artwork and lettering.")
                        .font(.subheadline).foregroundStyle(.secondary)
                } else if let url = page.imageURL {
                    let art = PublicationArtwork(url: url, label: pageLabel(page) + " artwork",
                                                 reload: reload, openWeb: { openWeb(page) })
                    if let plate = page.storyPlate {
                        PublishedStoryPage(plate: plate) { art }
                    } else {
                        art
                    }
                } else {
                    Label("Artwork unavailable", systemImage: "photo")
                        .foregroundStyle(.secondary)
                    Button("Open web reader") { openWeb(page) }
                }
                if !page.isWithheld && !page.transcriptRuns.isEmpty {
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
                            transcript(page)
                                .padding(.bottom, 8)
                        }
                    }
                    .tint(ink)
                    .padding(.horizontal, readingFocus ? 16 : 6)
                }
            }
            .frame(maxWidth: 700, alignment: .leading)
            .foregroundStyle(ink)
            .padding(.horizontal, readingFocus ? 0 : 8)
            .padding(.vertical, readingFocus ? 0 : 6)
            .frame(maxWidth: .infinity)
        }
    }

    private func transcript(_ page: PublishedBookPage) -> some View {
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

    private func pageControls(_ navigation: ComicSpreadPagination) -> some View {
        let page = pages[index]
        return VStack(spacing: 0) {
            if pages.count > 1 {
                ProgressView(value: Double(index + 1), total: Double(pages.count))
                    .progressViewStyle(.linear)
                    .tint(accent)
                    .accessibilityHidden(true)
            } else {
                Divider()
            }
            if typeSize.isAccessibilitySize {
                VStack(spacing: 0) {
                    pageNavigation(navigation, page: page)
                    readingTools(page)
                }
            } else {
                HStack(spacing: 2) {
                    pageNavigation(navigation, page: page)
                    Spacer(minLength: 0)
                    readingTools(page)
                }
            }
        }
        .padding(.horizontal, 8)
        .foregroundStyle(ink)
        .background(paper)
        .environment(\.layoutDirection, book.isRightToLeft ? .rightToLeft : .leftToRight)
    }

    private func pageNavigation(_ navigation: ComicSpreadPagination, page: PublishedBookPage) -> some View {
        HStack(spacing: 0) {
            Button {
                if let previous = navigation.previous { select(pages[previous]) }
            } label: {
                Image(systemName: book.isRightToLeft ? "chevron.right" : "chevron.left")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Previous page")
            .keyboardShortcut(book.isRightToLeft ? .rightArrow : .leftArrow, modifiers: [])
            .disabled(navigation.previous == nil)
            Button(action: choosePage) {
                HStack(spacing: 4) {
                    Text(pageLabel(page))
                    Image(systemName: "chevron.down").imageScale(.small)
                }
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel(pageLabel(page))
            .accessibilityValue(Text("\(index + 1) of \(pages.count)"))
            .accessibilityHint("Choose a page number.")
            Button {
                if let next = navigation.next { select(pages[next]) }
            } label: {
                Image(systemName: book.isRightToLeft ? "chevron.left" : "chevron.right")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Next page")
            .keyboardShortcut(book.isRightToLeft ? .leftArrow : .rightArrow, modifiers: [])
            .disabled(navigation.next == nil)
        }
        .tint(ink)
    }

    private func readingTools(_ page: PublishedBookPage) -> some View {
        HStack(spacing: 4) {
            if !page.isWithheld && !page.narrationLines.isEmpty {
                let title = narrator.isPlaying ? "Stop reading" : "Read to Me"
                let symbol = narrator.isPlaying ? "stop.fill" : "speaker.wave.2.fill"
                Button {
                    if narrator.isPlaying {
                        narrator.stop()
                    } else {
                        narrator.play(page.narrationLines, loadAudio: content.loadAudio)
                    }
                } label: {
                    ViewThatFits(in: .horizontal) {
                        Label(title, systemImage: symbol)
                            .font(.subheadline.weight(.semibold)).fixedSize(horizontal: true, vertical: false)
                        Image(systemName: symbol)
                    }
                    .frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(title)
                .accessibilityValue(pageLabel(page))
                .accessibilityIdentifier("reader.readToMe")
                .tint(accent)
            }
            Button {
                readingFocus.toggle()
            } label: {
                Image(systemName: readingFocus ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel(readingFocus ? "Exit reading focus" : "Enter reading focus")
            .accessibilityHint(readingFocus ? "Show the title and reader options." : "Give the artwork more room.")
            .accessibilityIdentifier("reader.focus")
            .tint(ink)
        }
    }
}

private struct PublicationArtwork: View {
    @Environment(\.publicationContent) private var content
    let url: URL
    let label: String
    let reload: () -> Void
    let openWeb: () -> Void

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFit().accessibilityLabel(label)
            } else if failed {
                VStack(alignment: .leading) {
                    Label("Artwork couldn’t load", systemImage: "photo")
                    Button("Reload comic", action: reload)
                    Button("Open web reader", action: openWeb)
                }
            } else {
                ProgressView("Loading artwork…").frame(maxWidth: .infinity, minHeight: 140)
            }
        }
        .task(id: url) {
            image = nil
            failed = false
            do {
                let bytes = try await content.loadArtwork(url)
                let picture = try await Task.detached(priority: .userInitiated) {
                    guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                            kCGImageSourceCreateThumbnailFromImageAlways: true,
                            kCGImageSourceCreateThumbnailWithTransform: true,
                            kCGImageSourceThumbnailMaxPixelSize: 2600
                          ] as CFDictionary) else { throw URLError(.cannotDecodeContentData) }
                    return UIImage(cgImage: thumbnail)
                }.value
                if !Task.isCancelled { image = picture }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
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
