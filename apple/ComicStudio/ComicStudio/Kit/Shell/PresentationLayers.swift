import Foundation

/// How a layer of the presentation stack is shown (M1 plan § 3.3).
public enum PresentationStyle: String, Sendable, CaseIterable {
    /// The system sheet.
    case sheet
    /// A sheet that opens at full height.
    case largeSheet
    /// Full height on iPhone, the form size on iPad (Account).
    case formSheet
    /// Full screen: the workspace and the reader.
    case cover
    /// Full screen over everything, closed only by its own buttons (the welcome-back gate, the two-step code).
    case gate

    /// Whether SwiftUI shows it with `fullScreenCover` rather than `sheet`. A layer of one kind cannot take the place
    /// of a layer of the other kind at the same level in one step: SwiftUI drops a second presentation from a view that
    /// is still presenting (app-map bug 15), so that replacement waits for the first layer to leave.
    public var isFullScreen: Bool { self == .cover || self == .gate }
}

/// R33: what a shown layer does with a link (a universal link, Handoff, a notification tap) that arrives meanwhile.
public enum PresentationLinkPolicy: String, Sendable, CaseIterable {
    /// Keep the link until the layer closes: the welcome-back gate, the delete sheet, Finish your signup, Before you
    /// create, and anything holding unsaved work.
    case hold
    /// Route the link once the layer finishes: the sign-in sheet and the two-step code.
    case routeAfter
    /// Close, then route the link: everything else.
    case closeThenRoute
}

/// The order of the presentation stack (critique 5): the root layer (the workspace, the reader or Account) is presented
/// from the shell and every layer presents the next one itself, so any pairing stacks. The app's `PresentationStack`
/// keeps the views; this keeps the rules, so they are tested without a simulator:
///
/// - A gate always goes on top. While a gate is shown nothing else is presented over it, and links wait. A gate that
///   arrives during a replacement is shown once the old root has gone, and the replacement's screen becomes the held
///   link.
/// - R33: a link waits (only the newest, in memory) while any shown layer holds links, or a modal shown outside the
///   stack is up, and is routed as soon as neither is true; otherwise every layer closes and the link's screen becomes
///   the root.
/// - A screen that belongs over what is shown, such as the studio opened from a comic in the reader, waits for a layer
///   that holds links in the same way, but closes nothing (`presentWhenFree`).
/// - A full-screen layer and a sheet never swap places at one level in one step: the new one waits for the old one's
///   view to leave (`didDisappear`), or for `finishWaiting()` if no such report comes.
/// - ⌘W and Escape close only the topmost layer, and only when it allows it (never a gate; the workspace only once the
///   studio says it is at its root, R75; nothing while typed words would be lost with it).
public struct PresentationLayers<ID: Hashable & Sendable>: Sendable, Equatable {
    public struct Entry: Sendable, Equatable {
        public let id: ID
        public let style: PresentationStyle
        public let linkPolicy: PresentationLinkPolicy
        /// Whether ⌘W and Escape close it. Always false for a gate.
        public let closesOnCommand: Bool

        /// A gate never lets a link close it: asked for `closeThenRoute`, it holds the link instead.
        public init(id: ID, style: PresentationStyle, linkPolicy: PresentationLinkPolicy, closesOnCommand: Bool) {
            self.id = id
            self.style = style
            self.linkPolicy = style == .gate && linkPolicy == .closeThenRoute ? .hold : linkPolicy
            self.closesOnCommand = closesOnCommand && style != .gate
        }
    }

    /// A layer that takes its place, the root or the top, once the layer leaving that place has gone.
    public struct Waiting: Sendable, Equatable {
        /// The layer whose view must leave first; nil when there is no view to report it (a modal shown outside the
        /// stack), so only `finishWaiting()` ends the wait.
        public let after: ID?
        public let entry: Entry
        /// Gates presented while `entry` (itself a gate) waited, shown over it in order.
        public let gates: [Entry]

        init(after: ID?, entry: Entry, gates: [Entry] = []) {
            self.after = after
            self.entry = entry
            self.gates = gates
        }
    }

    public enum Outcome: Sendable, Equatable {
        /// The layer is shown now.
        case shown
        /// The layer is shown once the layer leaving the root has gone.
        case waiting
        /// A link waits until no shown layer holds links (R33).
        case held
        /// Nothing was presented: a gate is shown, or a replacement is under way.
        case refused
    }

    /// The shown layers, the root first.
    public private(set) var entries: [Entry] = []
    public private(set) var waiting: Waiting?
    /// The one link waiting for the layers that hold links to close; a newer link replaces it.
    public private(set) var held: Entry?
    /// Whether `held` goes over what is left then, rather than in the place of everything.
    private var heldGoesOver = false
    /// Modals a screen shows outside the stack that are up now, such as the Files picker from My comics. SwiftUI cannot
    /// present the stack's root from the shell while one is up (app-map bug 15), so links wait for them to close.
    public private(set) var outsideModals: Set<String> = []
    /// Screens in the shown layers with something typed and not kept yet. ⌘W and Escape do not throw it away.
    public private(set) var unsavedWork: Set<String> = []

    public init() {}

    public func entry(at level: Int) -> Entry? {
        entries.indices.contains(level) ? entries[level] : nil
    }

    public func contains(_ id: ID) -> Bool {
        entries.contains { $0.id == id }
    }

    public var isGateShown: Bool {
        entries.contains { $0.style == .gate }
    }

    /// Whether a new layer can be presented over the topmost one now: no gate, no replacement under way, and no modal
    /// shown outside the stack (the Studio's Safari sheet, say), over which SwiftUI would refuse to present it.
    public var acceptsPresentation: Bool {
        !isGateShown && waiting == nil && outsideModals.isEmpty
    }

    /// The topmost layer, while another can come up over it. An answer that was waited for in a layer is shown only when
    /// this is still the same one: the layer may have closed meanwhile, or lie under something else.
    public var front: ID? {
        acceptsPresentation ? entries.last?.id : nil
    }

    /// Whether nothing lies over this layer, not even another of its kind, as when a series' page opens over one of its
    /// comics. For a screen that is in no layer (nil), whether none is shown.
    public func isInFront(_ id: ID?) -> Bool {
        entries.last?.id == id
    }

    /// Whether a shown layer, or a modal shown outside the stack, keeps arriving links waiting (R33).
    public var holdsLinks: Bool {
        !outsideModals.isEmpty || entries.contains { $0.linkPolicy != .closeThenRoute }
    }

    /// The level ⌘W and Escape close, or nil when the topmost layer does not close that way, somebody's work would go
    /// with it, or nothing is shown.
    public var commandCloseLevel: Int? {
        guard waiting == nil, unsavedWork.isEmpty, let top = entries.last, top.closesOnCommand else { return nil }
        return entries.count - 1
    }

    /// Presents `entry` over the topmost layer, as a tap inside that layer does. A gate is always kept, on top: shown
    /// now, or, while a replacement is under way, once the old root has gone (the root's place is still being left, so
    /// SwiftUI would drop a cover put there now), with the replacement's screen held as the link until the gates close.
    /// Anything else is refused while a gate is shown or a replacement is under way; the caller decides what to keep.
    @discardableResult
    public mutating func present(_ entry: Entry) -> Outcome {
        if entry.style == .gate {
            guard let pending = waiting else {
                entries.append(entry)
                return .shown
            }
            if pending.entry.style == .gate {
                waiting = Waiting(after: pending.after, entry: pending.entry, gates: pending.gates + [entry])
            } else {
                // A link that arrived later is newer than the replacement's screen and is kept instead.
                if held == nil { hold(pending.entry, goesOver: !entries.isEmpty) }
                waiting = Waiting(after: pending.after, entry: entry)
            }
            return .waiting
        }
        guard !isGateShown, waiting == nil else { return .refused }
        entries.append(entry)
        return .shown
    }

    /// R33: a link, or a screen restored at launch, that arrives from outside. It waits while a shown layer, a gate
    /// waiting to be shown or a modal outside the stack holds links; otherwise every layer closes and `entry` becomes
    /// the root. During a replacement the newest arrival wins.
    @discardableResult
    public mutating func route(_ entry: Entry) -> Outcome {
        if holdsLinks || waiting?.entry.style == .gate {
            hold(entry, goesOver: false)
            return .held
        }
        if let pending = waiting {
            // The layers under one that is still leaving go too.
            let leaving = entries.first?.id ?? pending.after
            entries.removeAll()
            waiting = Waiting(after: leaving, entry: entry)
            return .waiting
        }
        return replaceAll(with: entry)
    }

    /// Presents `entry` over the topmost layer, now or, while a shown layer or a modal outside the stack holds links,
    /// once that has closed, over what is left then.
    @discardableResult
    public mutating func presentWhenFree(_ entry: Entry) -> Outcome {
        guard holdsLinks else { return present(entry) }
        hold(entry, goesOver: true)
        return .held
    }

    /// The held screen has nobody to open for any more.
    public mutating func forgetHeld() {
        held = nil
    }

    private mutating func hold(_ entry: Entry, goesOver: Bool) {
        held = entry
        heldGoesOver = goesOver
    }

    /// The layer at `level` and every layer above it close (its Close button, a swipe, the system's dismiss, or the
    /// Close command). A link held only by the closed layers is routed now.
    public mutating func dismiss(from level: Int) {
        guard entries.indices.contains(level) else { return }
        let leaving = entries[level]
        entries.removeSubrange(level...)
        guard let link = held, !holdsLinks, waiting == nil else { return }
        held = nil
        if entries.isEmpty || heldGoesOver {
            // The closing layer is still on screen: the held screen takes its place once it has gone.
            waiting = Waiting(after: leaving.id, entry: link)
        } else {
            replaceAll(with: link)
        }
    }

    /// A layer's view left the screen. When a replacement waits for it, the replacement is shown now. A layer that is
    /// only covered by another one (it is still shown) changes nothing.
    public mutating func didDisappear(_ id: ID) {
        guard let pending = waiting, pending.after == id, !contains(id) else { return }
        finishWaiting()
    }

    /// Shows the waiting layer without the report that the old one left (the app calls this after a short time, in
    /// case the old layer's view never appeared and so never disappears, or the old screen was a modal outside the
    /// stack). Gates are shown whatever else is up; a screen that a modal outside the stack still holds back becomes
    /// the held link, unless a newer link is held already.
    public mutating func finishWaiting() {
        guard let pending = waiting else { return }
        waiting = nil
        if pending.entry.style == .gate || !holdsLinks {
            entries.append(pending.entry)
        } else if held == nil {
            hold(pending.entry, goesOver: !entries.isEmpty)
        }
        entries.append(contentsOf: pending.gates)
    }

    /// A modal shown outside the stack (`key` names it, such as the Files picker) came up or closed. While one is up,
    /// links wait (R33). When the last one closes, the held link takes the root after a pause, while that modal is
    /// still leaving (`finishWaiting()`), unless a shown layer or a waiting gate still holds it.
    public mutating func outsideModal(_ key: String, isShown: Bool) {
        if isShown {
            outsideModals.insert(key)
            return
        }
        guard outsideModals.remove(key) != nil, !holdsLinks, let link = held else { return }
        if let pending = waiting {
            // The held link arrived after the waiting screen, so it takes that screen's place; a gate keeps it held.
            guard pending.entry.style != .gate else { return }
            held = nil
            if heldGoesOver { waiting = Waiting(after: pending.after, entry: link) } else { route(link) }
            return
        }
        held = nil
        if heldGoesOver {
            waiting = Waiting(after: nil, entry: link)
            return
        }
        let leaving = entries.first
        entries.removeAll()
        waiting = Waiting(after: leaving?.id, entry: link)
    }

    /// A screen (`key` names it) got something worth keeping, or it was kept, discarded or left.
    public mutating func setUnsavedWork(_ key: String, isThere: Bool) {
        if isThere { unsavedWork.insert(key) } else { unsavedWork.remove(key) }
    }

    @discardableResult
    private mutating func replaceAll(with entry: Entry) -> Outcome {
        let leaving = entries.first
        entries.removeAll()
        if let leaving, leaving.style.isFullScreen != entry.style.isFullScreen {
            waiting = Waiting(after: leaving.id, entry: entry)
            return .waiting
        }
        entries.append(entry)
        return .shown
    }
}
