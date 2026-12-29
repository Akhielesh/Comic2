import SwiftUI

/// R21, R27, EXPERIENCE § 2.1–2.2: the app's shell. Three tabs, Library, My comics and Search, built once from
/// `AppSection`: on iOS 18 and later with `Tab` (sidebar-adaptable, Search in the system's search role), on iOS 17
/// with `tabItem`. Each tab keeps its own navigation stack, kept in scene storage; tapping the shown tab pops it to its
/// root, and tapping it again at the root scrolls to the top. On iOS 26 the tab bar minimises while the Library
/// scrolls down, and only there (R21). The shell presents the presentation stack's root layer, takes what arrives from
/// outside (universal links, Handoff, quick actions, App Shortcuts), offers the keyboard commands that act on it, and
/// tells the Library when the connection is back.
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
    @State private var restored = false
    /// A tab asked for from outside the app while a screen that has to finish first is up.
    @State private var waitingTab: AppSection?
    /// New comic was asked for from outside the app, and the sign-in sheet it needs, or a screen that has to finish
    /// first, is up. It starts once that has closed, if somebody is signed in then.
    @State private var startsComicOnceSignedIn = false
    @Namespace private var readerZoom

    var body: some View {
        let commands = commandActions
        openToOutside
            .environment(\.shellCommandActions, commands)
            .focusedSceneValue(\.shellCommands, commands)
            .task {
                OfflineLibrary.shared.start()
                restoreOnce()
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
            .environment(\.openStudioPath, { path in openWorkspace(from: selection, destination: .path(path)) })
            // Tab content reads the stack from here; each presented layer passes it on to what it presents.
            .environment(presentations)
    }

    /// The tabs and what is presented over them, with every way in from outside the app.
    private var openToOutside: some View {
        tabs
            // The app's tint is ink: no colour in the navigation.
            .tint(DSColor.ink)
            .dsMinimizeTabBarOnScroll(selection == .library)
            .presentsLayers(of: presentations, from: 0)
            .readerZoomNamespace(readerZoom)
            .onOpenURL(perform: openLink)
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                if let url = activity.webpageURL { openLink(url) }
            }
            .onContinueUserActivity(publishedComicActivityType) { activity in
                if let url = activity.webpageURL { openLink(url) }
            }
            .answersWaysIn { ask in answer(ask) }
            .onChange(of: AccountSession.shared.phase) { startComicOnceSignedIn() }
            .onChange(of: presentations.letsAllClose) { _, isFree in
                guard isFree else { return }
                startComicOnceSignedIn()
                // The sheet closed without a sign-in: a later one, from elsewhere, opens no Studio.
                startsComicOnceSignedIn = false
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
                    onCreate: { startComic(from: .library) }
                )
            case .myComics:
                MyComicsView(onNewComic: { startComic(from: .myComics) })
            case .search:
                SearchTab(focusRequested: $searchFocusRequested, onBrowseLibrary: { show(.library) })
            }
        }
        .environment(\.shellScrollToTopRequests, scrollToTopRequests[section, default: 0])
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

    /// New comic starts at the Studio's own beginning; the Studio otherwise opens as it was left.
    private func startComic(from section: AppSection) {
        openWorkspace(from: section, destination: .path(StudioPath.newComic().string))
    }

    private func openSharedLinkForm() {
        presentations.present(ReaderLayer(url: nil))
    }

    /// A link from outside the app (R32 for public comics): the reader, under R33's rules for what is already open.
    /// Links the app does not handle yet are ignored. A link can arrive before the shell's first `task` runs, so the
    /// saved screens come back first; otherwise a restored workspace would take the place of the comic just asked for.
    private func openLink(_ url: URL) {
        restoreOnce()
        guard let link = PublishedComicLink(url.absoluteString) else { return }
        // The newest of what was asked for wins.
        waitingTab = nil
        startsComicOnceSignedIn = false
        if presentations.route(ReaderLayer(url: link.url)) != .held {
            show(.library)
        }
    }

    // MARK: Quick actions and App Shortcuts (EXPERIENCE § 2.9)

    /// Opens what was asked for. Continue reading goes by the places this device keeps, and by nothing else.
    private func answer(_ ask: WaysIn.Ask) {
        restoreOnce()
        waitingTab = nil
        startsComicOnceSignedIn = false
        let store = LibraryStore.shared
        store.noteReading()
        let destination = ask.way.destination(
            isSignedIn: AccountSession.shared.phase == .signedIn,
            openComic: presentations.openComic.flatMap { PublishedComicLink($0.absoluteString)?.slug },
            unfinished: store.reading.unfinished(in: store.catalog, now: Date()).first?.comic,
            namesComic: ask.namesComic
        )
        switch destination {
        case .stay:
            break
        case .comic(let comic, let aloud):
            store.opened(comic)
            if presentations.route(ReaderLayer(url: comic.link)) != .held { show(.library) }
            if aloud { ReadToMeRequest.shared.ask(for: comic.id, in: presentations) }
        case .readOpenComicAloud(let slug):
            ReadToMeRequest.shared.ask(for: slug, in: presentations)
        case .library:
            goTo(.library)
        case .search:
            goTo(.search)
        case .studio:
            // Not held as a link is: after Delete my account the Studio would only ask to sign in.
            if presentations.letsAllClose { openStudioStart() } else { startsComicOnceSignedIn = true }
        case .signInThenStudio:
            startsComicOnceSignedIn = true
            // A sign-in that still owes its code comes back by itself as the app opens, and is the one to finish.
            if AccountSession.shared.phase == .owesCode { AccountSession.shared.windowIsActive(presentations) }
            // A sign-in sheet that is up already serves; a second one would come up when that one closes.
            if !presentations.showsSignIn { presentations.route(SignInLayer(reason: .studio)) }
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

    /// New comic, asked for from outside. There is one Studio, so while it is on screen it goes to its start in place.
    private func openStudioStart() {
        let start = StudioPath.newComic()
        guard presentations.letsAllClose, let level = presentations.workspaceLevel else {
            presentations.route(WorkspaceLayer(origin: selection, destination: .path(start.string)))
            return
        }
        presentations.dismiss(from: level + 1)
        if !StudioSession.shared.web.isShowing(start) { StudioSession.shared.web.open(start.url) }
    }

    /// While the sign-in sheet is still up, the Studio is kept and opens once it has closed (R33).
    private func startComicOnceSignedIn() {
        guard startsComicOnceSignedIn, AccountSession.shared.phase == .signedIn else { return }
        startsComicOnceSignedIn = false
        openStudioStart()
    }

    private var commandActions: ShellCommandActions {
        let overTabs = !presentations.isPresenting
        let overWorkspace = presentations.top?.route == .workspace
        let canOpenLinkForm = presentations.acceptsPresentation && (overTabs || overWorkspace)
        return ShellCommandActions(
            select: overTabs ? { section in show(section) } : nil,
            find: overTabs ? { focusSearch() } : nil,
            newComic: overTabs ? { startComic(from: selection) } : nil,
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
