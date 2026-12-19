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

    /// Whether SwiftUI shows it with `fullScreenCover` rather than `sheet`. A layer of one kind cannot take the place of
    /// a layer of the other kind at the same level in one step: SwiftUI drops a second presentation from a view that is
    /// still presenting (app-map bug 15), so that replacement waits for the first layer to leave.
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
/// - A gate always goes on top. While a gate is shown nothing else is presented over it, and links wait.
/// - R33: a link waits (only the newest, in memory) while any shown layer holds links, and is routed as soon as none
///   does; otherwise every layer closes and the link's screen becomes the root.
/// - A full-screen layer and a sheet never swap places at one level in one step: the new one waits for the old one's
///   view to leave (`didDisappear`), or for `finishWaiting()` if no such report comes.
/// - ⌘W and Escape close only the topmost layer, and only when it allows it (never a gate; the workspace only once the
///   studio says it is at its root, R75).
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

    /// A layer that takes its level once the layer leaving that level has gone.
    public struct Waiting: Sendable, Equatable {
        public let after: ID
        public let entry: Entry
    }

    public enum Outcome: Sendable, Equatable {
        /// The layer is shown now.
        case shown
        /// The layer is shown once the layer leaving its level has gone.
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

    /// Whether a shown layer keeps arriving links waiting (R33).
    public var holdsLinks: Bool {
        entries.contains { $0.linkPolicy != .closeThenRoute }
    }

    /// The level ⌘W and Escape close, or nil when the topmost layer does not close that way (or nothing is shown).
    public var commandCloseLevel: Int? {
        guard waiting == nil, let top = entries.last, top.closesOnCommand else { return nil }
        return entries.count - 1
    }

    /// Presents `entry` over the topmost layer, as a tap inside that layer does. A gate is always shown, on top.
    /// Anything else is refused while a gate is shown or a replacement is under way; the caller decides what to keep.
    @discardableResult
    public mutating func present(_ entry: Entry) -> Outcome {
        if entry.style == .gate {
            entries.append(entry)
            return .shown
        }
        guard !isGateShown, waiting == nil else { return .refused }
        entries.append(entry)
        return .shown
    }

    /// R33: a link, or a screen restored at launch, that arrives from outside. It waits while a shown layer holds
    /// links; otherwise every layer closes and `entry` becomes the root. During a replacement the newest arrival wins.
    @discardableResult
    public mutating func route(_ entry: Entry) -> Outcome {
        if holdsLinks {
            held = entry
            return .held
        }
        if let pending = waiting {
            waiting = Waiting(after: pending.after, entry: entry)
            return .waiting
        }
        return replaceAll(with: entry)
    }

    /// The layer at `level` and every layer above it close (its Close button, a swipe, the system's dismiss, or the
    /// Close command). A link held only by the closed layers is routed now.
    public mutating func dismiss(from level: Int) {
        guard entries.indices.contains(level) else { return }
        let leaving = entries[level]
        entries.removeSubrange(level...)
        guard let link = held, !holdsLinks, waiting == nil else { return }
        held = nil
        if entries.isEmpty {
            // The closing layer is still on screen: the link's screen takes the root once it has gone.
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
    /// case the old layer's view never appeared and so never disappears). A gate shown meanwhile keeps it waiting
    /// as a held link.
    public mutating func finishWaiting() {
        guard let pending = waiting else { return }
        waiting = nil
        if holdsLinks {
            held = pending.entry
        } else {
            entries.append(pending.entry)
        }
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
