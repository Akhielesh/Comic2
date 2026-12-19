import SwiftUI

/// The presentation stack (M1 plan § 3.3, critique 5, R33, R73): every full-screen task, sheet and gate the app
/// presents, the root first. The shell presents the root layer (the workspace, the reader or Account) and every
/// presented layer presents the next one itself, so any pairing stacks: sign-in over the workspace, Account over the
/// workspace, the reader over the workspace, a sheet over the reader or Account, a gate over a sheet. Nothing is ever
/// presented twice from one view, which is how SwiftUI used to drop a link's reader under an open editor (app-map bug
/// 15). The ordering rules (gates on top, links held under layers that hold them, no cover-for-sheet swap in one step)
/// live in `Kit/Shell/PresentationLayers.swift`, tested on Linux; this class keeps the layers' views.
@MainActor
@Observable
final class PresentationStack {
    private(set) var layers = PresentationLayers<UUID>()
    private var views: [UUID: PresentedLayer] = [:]
    @ObservationIgnored private var waitFallback: Task<Void, Never>?

    /// The shown layer at `level` (0 is the root), if any.
    func layer(at level: Int) -> PresentedLayer? {
        layers.entry(at: level).flatMap { views[$0.id] }
    }

    /// The topmost shown layer.
    var top: PresentedLayer? {
        layer(at: layers.entries.count - 1)
    }

    /// Whether anything is shown over the tabs, or about to be.
    var isPresenting: Bool {
        !layers.entries.isEmpty || layers.waiting != nil
    }

    /// Whether a new layer can be presented over the topmost one now (no gate, no replacement under way).
    var acceptsPresentation: Bool {
        !layers.isGateShown && layers.waiting == nil
    }

    /// Whether ⌘W and Escape have something to close.
    var canCloseTopmost: Bool {
        layers.commandCloseLevel != nil
    }

    /// The root layer's restorable route, kept in scene storage by the shell (R27).
    var rootRoute: PresentationRoute? {
        layer(at: 0)?.route
    }

    /// Presents `item` over the topmost layer, as a tap inside that layer does. Returns false, and shows nothing, while
    /// a gate is shown or a replacement is under way; a gate itself is always shown.
    @discardableResult
    func present(_ item: some Presentable) -> Bool {
        let layer = PresentedLayer(item)
        views[layer.id] = layer
        let shown = layers.present(layer.entry) == .shown
        forgetHiddenViews()
        return shown
    }

    /// R33: shows `item` for something that arrived from outside (a link, Handoff, a screen restored at launch). It
    /// waits while a shown layer holds links; otherwise every layer closes and `item` becomes the root.
    @discardableResult
    func route(_ item: some Presentable) -> PresentationLayers<UUID>.Outcome {
        let layer = PresentedLayer(item)
        views[layer.id] = layer
        let outcome = layers.route(layer.entry)
        afterChange()
        return outcome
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

    private func afterChange() {
        forgetHiddenViews()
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
            self.forgetHiddenViews()
        }
    }

    private func forgetHiddenViews() {
        var kept = Set(layers.entries.map(\.id))
        if let waiting = layers.waiting { kept.insert(waiting.entry.id) }
        if let held = layers.held { kept.insert(held.id) }
        if kept.count != views.count {
            views = views.filter { kept.contains($0.key) }
        }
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
            // The shell's commands (⌘W, Escape, ⌘⇧O) stay available while this layer has the keyboard focus.
            .focusedSceneValue(\.shellCommands, commands)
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
