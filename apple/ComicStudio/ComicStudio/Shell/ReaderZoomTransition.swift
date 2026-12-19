import SwiftUI

/// D3, R52: the zoom from a cover into the reader. The shell declares one namespace for the whole scene and hands it
/// down in the environment (presented layers inherit it). A cover marks itself with `readerZoomSource(id:)` (P5) and the
/// reader marks its destination with `readerZoomDestination(id:)` (P4b), with the same id. Both go through the
/// `Design/Availability.swift` wrappers, so iOS 17 and Reduce Motion keep the system's own transition. Without the
/// shell's namespace (a preview, a test host) both do nothing.
extension View {
    /// Puts the scene's zoom namespace in the environment. Only the shell calls this.
    func readerZoomNamespace(_ namespace: Namespace.ID) -> some View {
        environment(\.readerZoomNamespace, namespace)
    }

    /// Marks a cover the reader can zoom out of.
    func readerZoomSource(id: some Hashable) -> some View {
        modifier(ReaderZoomSource(id: AnyHashable(id)))
    }

    /// Marks the reader as the destination of the zoom from the cover with the same id.
    func readerZoomDestination(id: some Hashable) -> some View {
        modifier(ReaderZoomDestination(id: AnyHashable(id)))
    }
}

private struct ReaderZoomNamespaceKey: EnvironmentKey {
    static var defaultValue: Namespace.ID? { nil }
}

extension EnvironmentValues {
    var readerZoomNamespace: Namespace.ID? {
        get { self[ReaderZoomNamespaceKey.self] }
        set { self[ReaderZoomNamespaceKey.self] = newValue }
    }
}

/// The namespace is set once by the shell and never changes, so neither branch below flips while a view is shown.
private struct ReaderZoomSource: ViewModifier {
    let id: AnyHashable
    @Environment(\.readerZoomNamespace) private var namespace

    @ViewBuilder
    func body(content: Content) -> some View {
        if let namespace {
            content.dsZoomSource(id: id, in: namespace)
        } else {
            content
        }
    }
}

private struct ReaderZoomDestination: ViewModifier {
    let id: AnyHashable
    @Environment(\.readerZoomNamespace) private var namespace

    @ViewBuilder
    func body(content: Content) -> some View {
        if let namespace {
            content.dsZoomTransition(sourceID: id, in: namespace)
        } else {
            content
        }
    }
}
