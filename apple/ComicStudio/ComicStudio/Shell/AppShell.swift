import SwiftUI

/// R21, R27, EXPERIENCE § 2.1–2.2: the app's shell. Three tabs, Library, My comics and Search, built once from
/// `AppSection`: on iOS 18 and later with `Tab` (sidebar-adaptable, Search in the system's search role), on iOS 17
/// with `tabItem`. Each tab keeps its own navigation stack, kept in scene storage; tapping the shown tab pops it to its
/// root, and tapping it again at the root scrolls to the top. On iOS 26 the tab bar minimises while the Library
/// scrolls down, and only there (R21). The shell presents the presentation stack's root layer, takes what arrives from
/// outside (universal links, Handoff, Spotlight, quick actions, App Shortcuts), offers the keyboard commands that act on
/// it, and tells the Library when the connection is back.
struct AppShell: View {
    /// The comic this window was opened for (`ComicWindow`); nil for every other window.
    var startsOn: ComicWindow?
    /// This window's own stack: what one window presents never shows in another, and each window restores its own.
    @State private var presentations = PresentationStack()
    @Environment(TabBadges.self) private var badges
    @SceneStorage("shell.section") private var selection: AppSection = .library
    @SceneStorage("shell.paths") private var savedPaths = Data()
    @SceneStorage("shell.presented") private var savedRoute = Data()
    /// This window has shown the comic it was opened for. From then on it comes back as it was left.
    @SceneStorage("shell.startedOnComic") private var startedOnComic = false
    @State private var paths: [AppSection: NavigationPath] = [:]
    @State private var scrollToTopRequests: [AppSection: Int] = [:]
    @State private var searchFocusRequested = false
    /// How many new comics were begun in this window, for My comics, which has each in sight once the studio closes.
    @State private var newComics = 0
    @State private var restored = false
    /// A tab asked for from outside the app while a screen that has to finish first is up.
    @State private var waitingTab: AppSection?
    /// Asked for while the sign-in sheet it needs, or a screen that has to finish first, is up. It opens once that has
    /// closed, if somebody is signed in then.
    @State private var making: Making?
    /// Finds out whether a comic that a link names is the person's own.
    @State private var linkCheck = StudioLinkCheck()
    @Namespace private var readerZoom

    private enum Making: Equatable {
        /// The sheet that asks what the comic is about.
        case newComic
        /// A place in the Studio, in the place of what is shown; or over it, for a comic like the one being read.
        case studio(StudioPath, staysOver: Bool)
        /// A comic in the studio that a link names, which may be somebody else's.
        case link(StudioPath)

        var isLink: Bool {
            if case .link = self { return true }
            return false
        }
    }

    var body: some View {
        let commands = commandActions
        openToOutside
            .environment(\.shellCommandActions, commands)
            .focusedSceneValue(\.shellCommands, commands)
            .task {
                OfflineLibrary.shared.start()
                restoreOnce()
                ComicFinder.shared.start()
                // Somebody signed in is likely to open the Studio: its web view is made once the first screen has settled.
                guard AccountSession.shared.phase == .signedIn, (try? await Task.sleep(for: .seconds(2))) != nil else { return }
                StudioSession.shared.warmUp()
            }
            .onChange(of: paths) { _, newPaths in save(newPaths) }
            .onChange(of: presentations.rootRoute) { _, route in
                savedRoute = route?.encoded() ?? Data()
            }
            // Here rather than in the Library, which may be under another tab or a comic's page.
            .onChange(of: NetworkStatus.shared.isOffline) { _, isOffline in
                if !isOffline { LibraryStore.shared.connectionReturned() }
            }
            .accountWindow()
            .environment(\.openStudioPath, { path in openStudioPath(path) })
            .environment(\.openStudioLink, { link in follow(link) })
            .environment(linkCheck)
            .environment(\.startComicLike, { slug in startComic(like: slug) })
            // Tab content reads the stack from here; each presented layer passes it on to what it presents.
            .environment(presentations)
            .background { WindowFinder { presentations.window = $0 }.accessibilityHidden(true) }
    }

    /// The tabs and what is presented over them, with every way in from outside the app.
    private var openToOutside: some View {
        tabs
            // The app's tint is ink: no colour in the navigation.
            .tint(DSColor.ink)
            .dsMinimizeTabBarOnScroll(selection == .library)
            .runAccessory(isReading: isReadingOnDevice(selection))
            .presentsLayers(of: presentations, from: 0)
            .readerZoomNamespace(readerZoom)
            .onOpenURL(perform: openLink)
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                if let url = activity.webpageURL { openLink(url) }
            }
            .onContinueUserActivity(publishedComicActivityType) { activity in
                if let url = activity.webpageURL { openLink(url) }
            }
            .onOpenFoundComic { comic in open(comic) }
            .answersWaysIn(isShowing: isShowing) { ask in answer(ask) }
            .onChange(of: AccountSession.shared.phase) { _, phase in
                if phase == .signedOut {
                    presentations.forgetHeldWorkspace()
                    linkCheck.stop()
                }
                goOnMaking()
            }
            .onChange(of: presentations.letsAllClose) { _, isFree in
                guard isFree else { return }
                goOnMaking()
                // The sheet closed without a sign-in: a later one, from elsewhere, opens no Studio.
                making = nil
                if let tab = waitingTab {
                    waitingTab = nil
                    goTo(tab, isUncovering: true)
                }
            }
    }

    // MARK: Tabs

    @ViewBuilder
    private var tabs: some View {
        if #available(iOS 18.0, macCatalyst 18.0, *) {
            TabView(selection: tabSelection) {
                Tab(LocalizedStringKey(AppSection.library.title), systemImage: AppSection.library.systemImage,
                    value: AppSection.library) {
                    root(.library)
                }
                Tab(LocalizedStringKey(AppSection.myComics.title), systemImage: AppSection.myComics.systemImage,
                    value: AppSection.myComics) {
                    root(.myComics)
                }
                .badge(badges.count(for: .myComics))
                Tab(value: AppSection.search, role: .search) {
                    root(.search)
                }
            }
            .tabViewStyle(.sidebarAdaptable)
            .tabViewSidebarFooter { SidebarShelves(open: showShelf) }
        } else {
            TabView(selection: tabSelection) {
                ForEach(AppSection.allCases) { section in
                    root(section)
                        .tabItem { Label(section.title, systemImage: section.systemImage) }
                        .tag(section)
                        .badge(badges.count(for: section))
                }
            }
        }
    }

    /// Each tab's root in its own navigation stack, whose path the shell keeps.
    private func root(_ section: AppSection) -> some View {
        NavigationStack(path: path(for: section)) {
            switch section {
            case .library:
                DreamStreamLibrary(
                    onOpen: { url in _ = presentations.present(ReaderLayer(url: url)) },
                    onPaste: { openSharedLinkForm() },
                    onCreate: { startComic() },
                    onGetStarted: { startComic() }
                )
            case .myComics:
                MyComicsView(onNewComic: { startComic() }, newComics: newComics)
            case .search:
                SearchTab(focusRequested: $searchFocusRequested, onBrowseLibrary: { show(.library) })
            }
        }
        .environment(\.shellScrollToTopRequests, scrollToTopRequests[section, default: 0])
        .runAccessoryBar(isReading: isReadingOnDevice(section))
    }

    /// My comics pushes one page, the reader of a comic kept on the device.
    private func isReadingOnDevice(_ section: AppSection) -> Bool {
        section == .myComics && paths[.myComics]?.isEmpty == false
    }

    /// The tab bar's selection. A tap on the shown tab arrives here too, which is how reselecting pops to the root and
    /// then scrolls to the top (R21).
    private var tabSelection: Binding<AppSection> {
        Binding(get: { selection }, set: { tapped in tap(tapped) })
    }

    private func tap(_ tapped: AppSection) {
        switch TabReselect.action(tapped: tapped, selected: selection, depth: paths[tapped]?.count ?? 0) {
        case .select(let section):
            selection = section
        case .popToRoot(let section):
            paths[section] = NavigationPath()
        case .scrollToTop(let section):
            scrollToTopRequests[section, default: 0] += 1
            // As in the system's own apps, the second tap on Search is ready to type.
            if section == .search { searchFocusRequested = true }
        }
    }

    /// Shows a tab as it was left (⌘1–⌘3, links between tabs); never a reselect.
    private func show(_ section: AppSection) {
        selection = section
    }

    /// A shelf from the sidebar: the Library's own See all page, one step from its root.
    private func showShelf(_ shelf: LibraryRoute) {
        var path = NavigationPath()
        path.append(shelf)
        paths[.library] = path
        show(.library)
    }

    private func path(for section: AppSection) -> Binding<NavigationPath> {
        Binding(get: { paths[section] ?? NavigationPath() }, set: { paths[section] = $0 })
    }

    // MARK: Presenting

    private func openWorkspace(from section: AppSection, destination: WebStudioDestination = .studio) {
        presentations.present(WorkspaceLayer(origin: section, destination: destination))
    }

    /// A page of the Studio that a row in Account opens. With the Studio under that sheet, the one that is there goes to
    /// it, and what lies over it closes.
    private func openStudioPath(_ path: String) {
        if presentations.workspaceLevel != nil, let place = StudioPath(path) {
            openStudio(at: place, staysOver: true)
        } else {
            openWorkspace(from: selection, destination: .path(path))
        }
    }

    /// New comic asks what it is about before the Studio opens, and the quick action does the same.
    private func startComic() {
        answer(.newComic, namesComic: false)
    }

    /// "Start a comic like this": the Studio with an Original's look filled in. Closing it, or the sign-in before it,
    /// comes back to the comic.
    private func startComic(like slug: String) {
        guard StudioOriginals.edition(slug) != nil else { return }
        let path = StudioPath.newComic(look: slug)
        guard isSignedIn else {
            signIn(then: .studio(path, staysOver: true))
            return
        }
        openStudio(at: path, staysOver: true)
    }

    /// Whether somebody is signed in, once the session on this device has been read.
    private var isSignedIn: Bool {
        let session = AccountSession.shared
        if !session.isRead { session.start() }
        return session.phase == .signedIn
    }

    private func signIn(then next: Making) {
        making = next
        // A sign-in that still owes its code comes back by itself as the app opens, and is the one to finish.
        if AccountSession.shared.phase == .owesCode { AccountSession.shared.windowIsActive(presentations) }
        // A sign-in sheet that is up already serves; a second one would come up when that one closes.
        guard !presentations.showsSignIn else { return }
        switch next {
        // What is there stays under it, so not signing in leads back to it.
        case .link: presentations.presentWhenFree(SignInLayer(reason: .studioComic))
        case .studio(_, staysOver: true): presentations.present(SignInLayer(reason: .studio))
        case .studio, .newComic: presentations.route(SignInLayer(reason: .studio))
        }
    }

    /// The sheet for a new comic: over the Studio while that is on screen, otherwise in the place of what is shown.
    private func showNewComic() {
        guard !presentations.shows(NewComicLayer.self) else { return }
        NewComicDrafts.shared.open(for: AccountSession.shared.user?.id)
        let sheet = NewComicLayer { path in openStudio(at: path) }
        if presentations.workspaceLevel == nil {
            presentations.route(sheet)
        } else {
            presentations.presentWhenFree(sheet)
        }
    }

    // MARK: Links (EXPERIENCE § 2.7)

    /// On iPhone the form is the reader's own screen, which the comic takes over. On iPad it is a sheet: the comic comes
    /// in its place, or over it while the studio lies under it and has to stay.
    private func openSharedLinkForm() {
        guard UIDevice.current.userInterfaceIdiom != .phone else {
            presentations.present(ReaderLayer(url: nil))
            return
        }
        presentations.present(LinkFormLayer { url in
            let reader = ReaderLayer(url: url)
            if presentations.workspaceLevel == nil { presentations.route(reader) } else { presentations.present(reader) }
        })
    }

    /// A link from outside the app: a published comic opens in the reader, under R33's rules for what is already open,
    /// and one to the studio or to My comics leads there. A read-only link and any other is not taken. A link can arrive
    /// before the shell's first `task` runs, so the saved screens come back first; otherwise a restored workspace would
    /// take the place of the comic just asked for.
    private func openLink(_ url: URL) {
        restoreOnce()
        let address = url.absoluteString
        guard let link = PublishedComicLink(address) else {
            follow(IncomingLink(address: address))
            return
        }
        forgetWhatWaits()
        if presentations.route(ReaderLayer(url: link.url)) != .held {
            show(.library)
        }
    }

    /// The newest of what was asked for wins.
    private func forgetWhatWaits() {
        waitingTab = nil
        making = nil
        linkCheck.stop()
    }

    /// A link to the studio or to My comics, from the form or from outside.
    private func follow(_ link: IncomingLink) {
        switch link {
        case .studio(let path):
            forgetWhatWaits()
            openLinked(path)
        case .myComics:
            forgetWhatWaits()
            goTo(.myComics)
        case .comic, .shared, .other:
            break
        }
    }

    /// The comic in the studio that a link names, on its step. A comic that My comics does not have is asked about once,
    /// so the studio never opens on somebody else's.
    private func openLinked(_ path: StudioPath, answer: OwnComicOutcome? = nil) {
        guard let id = path.comicID, let comic = UUID(uuidString: id) else { return }
        let person = isSignedIn ? AccountSession.shared.user : nil
        if let person { MyComicsStore.shared.open(for: person) }
        let isInMyComics = MyComicsStore.shared.comics?.contains { $0.id == id } ?? false
        switch StudioLinkStep(isSignedIn: person != nil, isInMyComics: isInMyComics, answer: answer) {
        case .signIn:
            signIn(then: .link(path))
        case .ask:
            guard let person else { return }
            let shown = Set(presentations.layers.entries.map(\.id))
            linkCheck.ask(about: comic, of: person.id) { answer in
                // Something else was opened meanwhile, and it stays.
                guard presentations.layers.entries.allSatisfy({ shown.contains($0.id) }) else { return }
                openLinked(path, answer: answer)
            }
        case .openStudio:
            // As one that the system found: held as a link, the Studio could open after Delete my account.
            if presentations.letsAllClose { openStudio(at: path) } else { making = .studio(path, staysOver: false) }
        case .sayNotInAccount:
            presentations.presentWhenFree(ComicNotInAccountLayer { goTo(.library) })
        }
    }

    // MARK: Spotlight, quick actions and App Shortcuts (EXPERIENCE § 2.9)

    private func answer(_ ask: WaysIn.Ask) {
        switch ask {
        case .way(let way, let namesComic): answer(way, namesComic: namesComic)
        case .comic(let comic, let aloud): open(comic, aloud: aloud)
        }
    }

    /// Whether what is asked for is about the comic in this window's reader.
    private func isShowing(_ ask: WaysIn.Ask) -> Bool {
        switch ask {
        case .way(.readToMe, _), .way(.continueReading, namesComic: false): return openReading != nil
        case .comic(.published(let slug), _): return openSlug == slug
        case .way, .comic: return false
        }
    }

    /// The comic in the reader now, by the name Read to me knows it by: a published one or one of the person's own.
    private var openReading: String? {
        openSlug ?? presentations.openOwnComic.map { ReaderComic.readAloudID(of: $0.uuidString) }
    }

    /// The published comic in the reader now, by its slug.
    private var openSlug: String? {
        presentations.openComic.flatMap { PublishedComicLink($0.absoluteString)?.slug }
    }

    /// Opens what was asked for. Continue reading goes by the places this device has, and asks nobody first.
    private func answer(_ way: WayIn, namesComic: Bool) {
        restoreOnce()
        forgetWhatWaits()
        let store = LibraryStore.shared
        store.noteReading()
        let destination = way.destination(
            isSignedIn: isSignedIn,
            openComic: openReading,
            unfinished: store.reading.unfinished(in: store.catalog, now: Date()).first?.comic,
            namesComic: namesComic
        )
        switch destination {
        case .stay:
            break
        case .comic(let comic, let aloud):
            store.opened(comic)
            if presentations.route(ReaderLayer(url: comic.link)) != .held { show(.library) }
            if aloud { ReadToMeRequest.shared.ask(for: comic.id, in: presentations) }
        case .readOpenComicAloud(let comic):
            ReadToMeRequest.shared.ask(for: comic, in: presentations)
        case .library:
            goTo(.library)
        case .search:
            goTo(.search)
        case .newComic:
            if presentations.letsAllClose { showNewComic() } else { making = .newComic }
        case .signInThenNewComic:
            signIn(then: .newComic)
        }
    }

    /// A comic the system found: a published one opens as any other link to it does, one of the person's own as My comics
    /// opens it.
    private func open(_ comic: FoundComic, aloud: Bool = false) {
        restoreOnce()
        forgetWhatWaits()
        let session = AccountSession.shared
        let person = session.phase == .signedIn ? session.user : nil
        if let person { MyComicsStore.shared.open(for: person) }
        let destination = comic.destination(aloud: aloud, openComic: openSlug, isSignedIn: person != nil,
                                            own: MyComicsStore.shared.comics)
        switch destination {
        case .page(let slug):
            guard let link = DreamStreamHosts.publicComicLink(slug) else { return }
            if let known = LibraryStore.shared.comic(slug) { LibraryStore.shared.opened(known) }
            openLink(link)
            if aloud { ReadToMeRequest.shared.ask(for: slug, in: presentations) }
        case .readOpenComicAloud(let slug):
            ReadToMeRequest.shared.ask(for: slug, in: presentations)
        case .studio(let path):
            // Not held as a link is: after Delete my account the Studio would only ask to sign in.
            if presentations.letsAllClose { openStudio(at: path) } else { making = .studio(path, staysOver: false) }
        case .myComics:
            goTo(.myComics)
        }
    }

    /// A tab at its root, with nothing over it. It waits for a screen that has to finish first, as a link does (R33).
    private func goTo(_ section: AppSection, isUncovering: Bool = false) {
        guard presentations.letsAllClose else {
            waitingTab = section
            return
        }
        let wasCovered = isUncovering || presentations.showsLayers
        presentations.closeAll()
        paths[section] = NavigationPath()
        show(section)
        guard section == .search else { return }
        guard wasCovered else {
            focusSearch()
            return
        }
        Task {
            // The keyboard would not come up under a screen that is still leaving.
            try? await Task.sleep(for: .milliseconds(700))
            if selection == .search, !presentations.showsLayers { focusSearch() }
        }
    }

    /// The Studio at `path`: in the place of what is shown, or over it. There is one Studio, so while it is on screen it
    /// goes there in place, and closing it comes back to where it was opened. Otherwise closing one of their own comics, or
    /// a new one, comes back to My comics, where it is.
    private func openStudio(at path: StudioPath, staysOver: Bool = false) {
        guard let level = presentations.workspaceLevel else {
            if staysOver {
                let section = path.comicID == nil ? selection : .myComics
                presentations.presentWhenFree(WorkspaceLayer(origin: section, destination: .path(path.string)))
            } else {
                let section = path.isOverMyComics ? .myComics : selection
                presentations.route(WorkspaceLayer(origin: section, destination: .path(path.string),
                                                   changesTab: section != selection))
                show(section)
                if path.beginsComic { makeRoomForNewComic() }
            }
            return
        }
        if path.beginsComic, level == 0, selection == .myComics { makeRoomForNewComic() }
        presentations.dismiss(from: level + 1)
        if !StudioSession.shared.web.isShowing(path) { StudioSession.shared.web.open(path.url) }
    }

    /// My comics at its root, where a new comic shows among the others as soon as it is there.
    private func makeRoomForNewComic() {
        if paths[.myComics]?.isEmpty == false { paths[.myComics] = NavigationPath() }
        newComics += 1
    }

    /// Goes on with what waited for a sign-in. While that sheet is still up, a new layer is kept and opens once it has
    /// closed (R33); the Studio on screen under it cannot go anywhere before that, nor can a link, which looks at what is
    /// shown.
    private func goOnMaking() {
        guard let next = making, AccountSession.shared.phase == .signedIn else { return }
        guard presentations.letsAllClose || (presentations.workspaceLevel == nil && !next.isLink) else { return }
        making = nil
        switch next {
        case .newComic: showNewComic()
        case .studio(let path, let staysOver): openStudio(at: path, staysOver: staysOver)
        // The sheet has only begun to leave: another one, or the Studio, cannot come up in its place yet.
        case .link(let path): linkCheck.afterSheet { openLinked(path) }
        }
    }

    private var commandActions: ShellCommandActions {
        let overTabs = !presentations.isPresenting
        let overWorkspace = presentations.top?.route == .workspace
        let canOpenLinkForm = presentations.acceptsPresentation && (overTabs || overWorkspace)
        return ShellCommandActions(
            select: overTabs ? { section in show(section) } : nil,
            find: overTabs ? { focusSearch() } : nil,
            newComic: overTabs ? { startComic() } : nil,
            openSharedLink: canOpenLinkForm ? { openSharedLinkForm() } : nil,
            close: closeAction(overWorkspace: overWorkspace)
        )
    }

    /// ⌘W and Escape: the topmost layer that closes on its own, or the workspace once the Studio is at its start.
    private func closeAction(overWorkspace: Bool) -> (() -> Void)? {
        if presentations.canCloseTopmost {
            return { presentations.closeTopmost() }
        }
        if overWorkspace, presentations.acceptsPresentation, StudioSession.shared.closesOnCommand {
            return { StudioSession.shared.closeWorkspace() }
        }
        return nil
    }

    private func focusSearch() {
        // The field is on Search's root, so a comic's page or a list over it goes first.
        paths[.search] = NavigationPath()
        show(.search)
        searchFocusRequested = true
    }

    // MARK: Restoration (R27)

    /// Once per scene: each tab's stack and the presented workspace or reader come back from scene storage, or a window
    /// opened for a comic shows it; then, in a Debug simulator build, a UI test's launch route runs.
    private func restoreOnce() {
        guard !restored else { return }
        restored = true
        #if DEBUG && targetEnvironment(simulator)
        // A window opened for a comic is the test's own, never one that an earlier test left.
        let restores = !DebugLaunchRoute.isUITestLaunch || startsOn != nil
        #else
        let restores = true
        #endif
        if restores {
            // The stacks and the presented workspace or reader come back as they were left, without pushing each
            // screen again or sliding the cover up in front of the person.
            var quietly = Transaction()
            quietly.disablesAnimations = true
            withTransaction(quietly) {
                for (section, data) in SectionPathCodec.decode(savedPaths, as: AppSection.self) {
                    if let stored = try? JSONDecoder().decode(NavigationPath.CodableRepresentation.self, from: data) {
                        paths[section] = NavigationPath(stored)
                    }
                }
                let route = ComicWindow.opening(of: startsOn, hasOpenedBefore: startedOnComic,
                                                saved: PresentationRoute(restoring: savedRoute))
                startedOnComic = startsOn != nil
                switch route {
                case .workspace?:
                    presentations.route(WorkspaceLayer(origin: selection, isRestored: true))
                case .reader(let url)?:
                    presentations.route(ReaderLayer(url: url))
                case nil:
                    break
                }
            }
        }
        #if DEBUG && targetEnvironment(simulator)
        if let kind = DebugLaunchRoute.presentationDemo {
            presentations.route(PresentationDemoLayer(kind: kind, level: 0))
        } else if let url = DebugLaunchRoute.openURL {
            openLink(url)
        }
        if let way = DebugLaunchRoute.wayIn {
            Task {
                // A test's Library starts empty; a person's starts from the copy on their device.
                await LibraryStore.shared.refresh()
                WaysIn.shared.ask(way)
            }
        } else if let comic = DebugLaunchRoute.foundComic {
            Task {
                await LibraryStore.shared.refresh()
                if let person = AccountSession.shared.user {
                    // The test's own list, not one an earlier test left on the device.
                    MyComicsStore.shared.open(for: person)
                    await MyComicsStore.shared.refresh(asked: true)
                }
                WaysIn.shared.ask(for: comic, aloud: false)
            }
        }
        #endif
    }

    private func save(_ newPaths: [AppSection: NavigationPath]) {
        guard restored else { return }
        var encoded: [AppSection: Data] = [:]
        for (section, path) in newPaths {
            if let codable = path.codable, let data = try? JSONEncoder().encode(codable) {
                encoded[section] = data
            }
        }
        savedPaths = SectionPathCodec.encode(encoded)
    }
}

private struct ShellScrollToTopRequestsKey: EnvironmentKey {
    static var defaultValue: Int { 0 }
}

extension EnvironmentValues {
    /// Counts the times the person tapped this tab while it was shown at its root; a tab's root scrolls to the top
    /// each time it changes (R21).
    var shellScrollToTopRequests: Int {
        get { self[ShellScrollToTopRequestsKey.self] }
        set { self[ShellScrollToTopRequestsKey.self] = newValue }
    }
}
