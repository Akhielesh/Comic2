import SwiftUI

/// A screen the presentation stack can show (M1 plan § 3.3, critique 5). Each feature declares its layer in its own
/// file and presents it with `PresentationStack.present(_:)`; it then stacks over any other layer, because every
/// presented layer hosts the next one itself. Only the workspace and the reader have a `route`, which brings them back
/// after the system ends the app in the background (R27).
@MainActor
protocol Presentable {
    associatedtype Content: View

    var style: PresentationStyle { get }
    /// R33: what a link that arrives while this layer is shown does. Default: the layer closes, then the link routes.
    var linkPolicy: PresentationLinkPolicy { get }
    /// Whether ⌘W and Escape close this layer. Default: yes (never for a gate).
    var closesOnCommand: Bool { get }
    /// How this layer comes back after the app is ended in the background. Default: it does not.
    var route: PresentationRoute? { get }

    @ViewBuilder func makeContent() -> Content
}

extension Presentable {
    var linkPolicy: PresentationLinkPolicy { .closeThenRoute }
    var closesOnCommand: Bool { true }
    var route: PresentationRoute? { nil }
}

/// One presented layer: its rules, its route and its view, type-erased so any feature's layer stacks over any other.
/// Each presentation gets a new id, so presenting the same screen again starts it fresh.
struct PresentedLayer: Identifiable {
    let id = UUID()
    /// Which screen this is, so that one asked for again while it is up is not shown twice.
    let screen: ObjectIdentifier
    let style: PresentationStyle
    let linkPolicy: PresentationLinkPolicy
    let closesOnCommand: Bool
    let route: PresentationRoute?
    /// The person's own comic it reads. It has no route.
    let ownComic: UUID?
    let content: @MainActor () -> AnyView

    @MainActor
    init<Item: Presentable>(_ item: Item) {
        screen = ObjectIdentifier(Item.self)
        style = item.style
        linkPolicy = item.linkPolicy
        closesOnCommand = item.closesOnCommand
        route = item.route
        ownComic = (item as? OwnReaderLayer)?.source.comic.id
        content = { AnyView(item.makeContent()) }
    }

    /// The layer as the stack's ordering rules see it.
    var entry: PresentationLayers<UUID>.Entry {
        PresentationLayers<UUID>.Entry(id: id, style: style, linkPolicy: linkPolicy, closesOnCommand: closesOnCommand)
    }
}
