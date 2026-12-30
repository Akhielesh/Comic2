import SwiftUI

/// The presentation stack (M1 plan § 3.3, critique 5, R33, R73): every full-screen task, sheet and gate the app
/// presents, the root first. The shell presents the root layer (the workspace, the reader or Account) and every
/// presented layer presents the next one itself, so any pairing stacks: sign-in over the workspace, Account over the
/// workspace, the reader over the workspace, a sheet over the reader or Account, a gate over a sheet. Nothing is ever
/// presented twice from one view, which is how SwiftUI used to drop a link's reader under an open editor (app-map bug
/// 15). The ordering rules (gates on top, links held under layers that hold them, no cover-for-sheet swap in one step)
/// live in `Kit/Shell/PresentationLayers.swift`, tested on Linux; this class keeps the layers' views and checks that
/// each one reached the screen.
@MainActor
@Observable
final class PresentationStack {
    private(set) var layers = PresentationLayers<UUID>()
    private var views: [UUID: PresentedLayer] = [:]
    /// What a reader layer shows now, which its own link no longer says after another edition or the next story.
    private var shownRoutes: [UUID: PresentationRoute] = [:]
    /// The readers with nothing left to read.
    private var doneReaders: Set<UUID> = []
    @ObservationIgnored private var waitFallback: Task<Void, Never>?
    /// When each shown layer joined the stack, and which of them have appeared on screen.
    @ObservationIgnored private var shownAt: [UUID: ContinuousClock.Instant] = [:]
    @ObservationIgnored private var appeared: Set<UUID> = []
    /// The window these layers are in, for what UIKit has to show.
    @ObservationIgnored weak var window: UIWindow?

    /// The shown layer at `level` (0 is the root), if any.
    func layer(at level: Int) -> PresentedLayer? {
        layers.entry(at: level).flatMap { views[$0.id] }
    }

    /// The topmost shown layer.
    var top: PresentedLayer? {
        layer(at: layers.entries.count - 1)
    }

    /// Whether anything is shown over the tabs, or about to be, including a modal a tab shows outside the stack.
    var isPresenting: Bool {
        showsLayers || !layers.outsideModals.isEmpty
    }

    /// Whether a layer of the stack is shown over the tabs, or about to be. A screen in the tabs cannot show a modal of
    /// its own meanwhile: SwiftUI drops a presentation from a view that is already presenting (app-map bug 15).
    var showsLayers: Bool {
        !layers.entries.isEmpty || layers.waiting != nil
    }

    /// Whether a new layer can be presented over the topmost one now.
    var acceptsPresentation: Bool { layers.acceptsPresentation }

    /// Whether ⌘W and Escape have something to close.
    var canCloseTopmost: Bool {
        layers.commandCloseLevel != nil
    }

    /// The root layer's restorable route, kept in scene storage by the shell (R27).
    var rootRoute: PresentationRoute? {
        layer(at: 0).flatMap(route(of:))
    }

    /// The published comic being read in the topmost reader, wherever its link has moved to since; nil on its End card,
    /// for a comic that will not open, and while the person reads one of their own over it.
    var openComic: URL? {
        guard let openReader, case .reader(let url)? = route(of: openReader) else { return nil }
        return url
    }

    /// The person's own comic being read in the topmost reader; nil on its End card and when it will not open.
    var openOwnComic: UUID? { openReader?.ownComic }

    /// The topmost reader, unless nothing is left to read there.
    private var openReader: PresentedLayer? {
        let readers = layers.entries.compactMap { views[$0.id] }.filter { layer in
            if case .reader? = route(of: layer) { return true }
            return layer.ownComic != nil
        }
        return readers.last.flatMap { doneReaders.contains($0.id) ? nil : $0 }
    }

    /// Closes the reader on top when the one right under it shows this comic, or this series' page, so that a comic and
    /// its series never pile up. `isReading` leaves out one that is at its end. False when nothing closed.
    func closeReader(backTo slug: String, isReading: Bool = false) -> Bool {
        let level = layers.entries.count - 1
        guard let under = layer(at: level - 1), case .reader(let url)? = route(of: under),
              PublishedComicLink(url.absoluteString)?.slug == slug,
              !(isReading && doneReaders.contains(under.id)) else { return false }
        dismiss(from: level)
        return true
    }

    private func route(of layer: PresentedLayer) -> PresentationRoute? { shownRoutes[layer.id] ?? layer.route }

    /// Where the workspace sits in the stack, once it has reached the screen. One restored a moment ago has not opened
    /// its Studio yet.
    var workspaceLevel: Int? {
        layers.entries.firstIndex { views[$0.id]?.route == .workspace && appeared.contains($0.id) }
    }

    /// Whether somebody is signing in: only the sign-in sheet has a link wait until it is done (R33).
    var showsSignIn: Bool {
        layers.entries.contains { $0.linkPolicy == .routeAfter }
    }

    /// Whether this screen is in the stack already.
    func shows(_ screen: any Presentable.Type) -> Bool {
        shows(screen, above: -1)
    }

    /// Whether this screen lies somewhere over the layer at `level`.
    func shows(_ screen: any Presentable.Type, above level: Int) -> Bool {
        layers.entries.dropFirst(level + 1).contains { views[$0.id]?.screen == ObjectIdentifier(screen) }
    }

    /// Whether the layer at `level` shows this screen.
    func shows(_ screen: any Presentable.Type, at level: Int) -> Bool {
        layer(at: level)?.screen == ObjectIdentifier(screen)
    }

    /// Whether `closeAll` would close what is shown now.
    var letsAllClose: Bool {
        !layers.holdsLinks && layers.waiting == nil
    }

    /// Back to the tabs, for a quick action or an App Shortcut that asks for one: every layer closes, under the same
    /// rule as a link (R33). Call it only while `letsAllClose`.
    func closeAll() {
        guard letsAllClose, !layers.entries.isEmpty else { return }
        dismiss(from: 0)
    }

    /// The reader in layer `id` shows the comic at `url`, so a relaunch brings back that comic in that edition (R27).
    func reader(in id: UUID, shows url: URL) {
        guard views[id] != nil, let route = PresentationRoute.readerRoute(for: url),
              shownRoutes[id] != route else { return }
        shownRoutes[id] = route
    }

    func reader(in id: UUID, isDone: Bool) {
        guard views[id] != nil, doneReaders.contains(id) != isDone else { return }
        if isDone { doneReaders.insert(id) } else { doneReaders.remove(id) }
    }

    /// Presents `item` over the topmost layer, as a tap inside that layer does. Returns false, and shows nothing, while
    /// a gate is shown or a replacement is under way; a gate itself is always kept (shown now, or once a replacement
    /// under way has finished).
    @discardableResult
    func present(_ item: some Presentable) -> Bool {
        dropLayersThatNeverAppeared()
        let layer = PresentedLayer(item)
        views[layer.id] = layer
        let kept = layers.present(layer.entry) != .refused
        syncViews()
        return kept
    }

    /// R33: shows `item` for something that arrived from outside (a link, Handoff, a screen restored at launch). It
    /// waits while a shown layer holds links; otherwise every layer closes and `item` becomes the root.
    @discardableResult
    func route(_ item: some Presentable) -> PresentationLayers<UUID>.Outcome {
        dropLayersThatNeverAppeared()
        let layer = PresentedLayer(item)
        views[layer.id] = layer
        let outcome = layers.route(layer.entry)
        afterChange()
        return outcome
    }

    /// Presents `item` over what is shown, as `present` does, but waits for a sheet that has to finish first, such as the
    /// one for signing in. What is under that sheet stays.
    @discardableResult
    func presentWhenFree(_ item: some Presentable) -> Bool {
        dropLayersThatNeverAppeared()
        let layer = PresentedLayer(item)
        views[layer.id] = layer
        let kept = layers.presentWhenFree(layer.entry) != .refused
        syncViews()
        return kept
    }

    /// A modal a screen shows outside the stack (`key` names it, such as the Files picker) came up or closed: links
    /// wait while it is up and are routed once it has gone (R33). Use `holdsLinks(while:key:)` rather than calling
    /// this directly.
    func setOutsideModal(_ key: String, isShown: Bool) {
        guard layers.outsideModals.contains(key) != isShown else { return }
        layers.outsideModal(key, isShown: isShown)
        afterChange()
    }

    /// Words typed in a shown layer are not kept yet, or are now. Use `holdsUnsavedWork(while:key:)` rather than calling
    /// this directly.
    func setUnsavedWork(_ key: String, isThere: Bool) {
        guard layers.unsavedWork.contains(key) != isThere else { return }
        layers.setUnsavedWork(key, isThere: isThere)
    }

    /// Nobody is signed in any more: a Studio, or a new comic, that waits for the sheets to close would only ask to sign
    /// in again.
    func forgetHeldWorkspace() {
        guard let held = layers.held, let layer = views[held.id],
              layer.route == .workspace || layer.screen == ObjectIdentifier(NewComicLayer.self) else { return }
        layers.forgetHeld()
        syncViews()
    }

    /// Closes the layer at `level` and every layer above it.
    func dismiss(from level: Int) {
        layers.dismiss(from: level)
        afterChange()
    }

    /// ⌘W and Escape (R26): the topmost layer, when it allows it.
    func closeTopmost() {
        if let level = layers.commandCloseLevel { dismiss(from: level) }
    }

    /// A presented layer's view left the screen (reported by its host).
    func layerDidDisappear(_ id: UUID) {
        layers.didDisappear(id)
        afterChange()
    }

    /// A presented layer's view reached the screen (reported by its host).
    func layerDidAppear(_ id: UUID) {
        if layers.contains(id) { appeared.insert(id) }
    }

    /// SwiftUI drops a presentation from a view that is already presenting something the stack does not manage (an
    /// alert or the Files picker from a tab, a web view's own sheet in the workspace; app-map bug 15). Such a layer
    /// never appears, and nothing presented over it would either. So before anything new is shown, a layer that joined
    /// the stack over a second ago and never appeared leaves it, with every layer above it, and the stack matches the
    /// screen again. A layer still on its way in is left alone.
    private func dropLayersThatNeverAppeared() {
        let now = ContinuousClock.now
        let level = layers.entries.firstIndex { entry in
            guard !appeared.contains(entry.id), let since = shownAt[entry.id] else { return false }
            return since.duration(to: now) > .seconds(1)
        }
        guard let level else { return }
        layers.dismiss(from: level)
        afterChange()
    }

    private func afterChange() {
        syncViews()
        guard layers.waiting != nil else {
            waitFallback?.cancel()
            waitFallback = nil
            return
        }
        // The new layer normally takes its level when the old one reports leaving; if that report never comes (the
        // old layer was closed before it appeared), it takes it after this pause instead.
        waitFallback?.cancel()
        waitFallback = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(900))
            guard !Task.isCancelled, let self else { return }
            self.layers.finishWaiting()
            self.syncViews()
        }
    }

    /// Keeps the views of the layers that are shown, waiting or held, and notes when each shown layer joined.
    private func syncViews() {
        let shown = Set(layers.entries.map(\.id))
        let now = ContinuousClock.now
        for id in shown where shownAt[id] == nil {
            shownAt[id] = now
        }
        shownAt = shownAt.filter { shown.contains($0.key) }
        appeared.formIntersection(shown)

        var kept = shown
        if let waiting = layers.waiting {
            kept.insert(waiting.entry.id)
            kept.formUnion(waiting.gates.map(\.id))
        }
        if let held = layers.held { kept.insert(held.id) }
        if kept.count != views.count {
            views = views.filter { kept.contains($0.key) }
            shownRoutes = shownRoutes.filter { kept.contains($0.key) }
            doneReaders.formIntersection(kept)
        }
    }
}

extension View {
    /// Tells this window's presentation stack that the view shows a modal of its own outside the stack (the Files
    /// picker) while `isShown` is true. A link that arrives meanwhile waits for it to close, then opens (R33), instead
    /// of being presented where SwiftUI would drop it (app-map bug 15). Use it only while the modal can be shown, so it
    /// is always shown and closed: one the person opens from a screen they can see, or one that comes up by itself and
    /// waits until no layer is shown (`showsLayers`).
    func holdsLinks(while isShown: Bool, key: String) -> some View {
        modifier(OutsideModalHold(isShown: isShown, key: key))
    }

    /// For a page with something typed and not kept yet: a link waits, and a swipe down, ⌘W and Escape leave the page
    /// open. Its own Back has to ask.
    func holdsUnsavedWork(while isThere: Bool, key: String) -> some View {
        modifier(UnsavedWorkHold(isThere: isThere, key: key))
    }
}

private struct UnsavedWorkHold: ViewModifier {
    let isThere: Bool
    let key: String
    @Environment(PresentationStack.self) private var presentations

    func body(content: Content) -> some View {
        content
            .holdsLinks(while: isThere, key: key)
            .interactiveDismissDisabled(isThere)
            .onChange(of: isThere, initial: true) { _, isThere in
                presentations.setUnsavedWork(key, isThere: isThere)
            }
            .onDisappear { presentations.setUnsavedWork(key, isThere: false) }
    }
}

private struct OutsideModalHold: ViewModifier {
    let isShown: Bool
    let key: String
    @Environment(PresentationStack.self) private var presentations

    func body(content: Content) -> some View {
        content
            .onChange(of: isShown, initial: true) { _, shown in
                presentations.setOutsideModal(key, isShown: shown)
            }
            .onDisappear { presentations.setOutsideModal(key, isShown: false) }
    }
}

extension View {
    /// Presents the stack's layer at `level` from this view, as a sheet or a full-screen cover by its style. The shell
    /// does this for level 0; every presented layer does it for the level above its own.
    func presentsLayers(of stack: PresentationStack, from level: Int) -> some View {
        PresentationHost(content: self, stack: stack, level: level)
    }
}

/// A view rather than a view modifier, so its body is where SwiftUI tracks the stack it reads.
private struct PresentationHost<Content: View>: View {
    let content: Content
    let stack: PresentationStack
    let level: Int

    var body: some View {
        // Read here, inside body, so a change to the stack updates this host.
        let current = stack.layer(at: level)
        return content
            .sheet(item: binding(current, fullScreen: false)) { layer in
                PresentedLayerView(layer: layer, level: level, stack: stack)
            }
            .fullScreenCover(item: binding(current, fullScreen: true)) { layer in
                PresentedLayerView(layer: layer, level: level, stack: stack)
            }
    }

    /// The layer this host shows in one of its two presentations. When the system closes it (a swipe, the layer's
    /// own `dismiss`), the stack closes that level, but only if the same layer is still there: a layer that already
    /// took its place stays.
    private func binding(_ current: PresentedLayer?, fullScreen: Bool) -> Binding<PresentedLayer?> {
        let shown = current.flatMap { $0.style.isFullScreen == fullScreen ? $0 : nil }
        return Binding(
            get: { shown },
            set: { newValue in
                guard newValue == nil, let shown, stack.layer(at: level)?.id == shown.id else { return }
                stack.dismiss(from: level)
            }
        )
    }
}

/// A presented layer's view: its content in the style's sizing, hosting the next level, and reporting when it leaves.
private struct PresentedLayerView: View {
    let layer: PresentedLayer
    let level: Int
    let stack: PresentationStack
    @Environment(\.shellCommandActions) private var commands

    var body: some View {
        styled(layer.content())
            .presentsLayers(of: stack, from: level + 1)
            .environment(stack)
            .environment(\.presentedLayer, layer.id)
            .environment(\.readerLinkChanged, { url in stack.reader(in: layer.id, shows: url) })
            .environment(\.readerDoneChanged, { isDone in stack.reader(in: layer.id, isDone: isDone) })
            // The shell's commands (⌘W, Escape, ⌘⇧O) stay available while this layer has the keyboard focus.
            .focusedSceneValue(\.shellCommands, commands)
            .onAppear { stack.layerDidAppear(layer.id) }
            .onDisappear { stack.layerDidDisappear(layer.id) }
    }

    /// The style never changes while a layer is shown, so this branch never rebuilds its content.
    @ViewBuilder
    private func styled(_ content: AnyView) -> some View {
        switch layer.style {
        case .sheet, .cover:
            content
        case .largeSheet:
            content.presentationDetents([.large])
        case .formSheet:
            content.presentationDetents([.large]).dsFormSheetSizing()
        case .gate:
            content.interactiveDismissDisabled()
        }
    }
}

private struct PresentedLayerKey: EnvironmentKey {
    static let defaultValue: UUID? = nil
}

extension EnvironmentValues {
    /// The layer of the presentation stack a view is in; nil in the tabs.
    var presentedLayer: UUID? {
        get { self[PresentedLayerKey.self] }
        set { self[PresentedLayerKey.self] = newValue }
    }
}

/// Tells which window it is in.
struct WindowFinder: UIViewRepresentable {
    let found: (UIWindow?) -> Void

    func makeUIView(context: Context) -> Finder { Finder() }

    func updateUIView(_ view: Finder, context: Context) { view.found = found }

    final class Finder: UIView {
        var found: ((UIWindow?) -> Void)? {
            didSet { found?(window) }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            found?(window)
        }
    }
}
