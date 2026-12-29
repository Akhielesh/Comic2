import Foundation

/// Where a web view goes when its page has to load again. WebKit forgets the page's address as soon as it has said that
/// the page's process ended, and the page often comes back only later (after the camera, on the next opening), so the
/// address is kept here.
public struct StudioAddress: Sendable, Equatable {
    private let surface: StudioWebSurface
    /// Asked for, and no page has taken over yet.
    private var wanted: URL?
    /// The last place a page was at.
    private var last: URL?

    public init(surface: StudioWebSurface) {
        self.surface = surface
    }

    /// The app loads `url`.
    public mutating func asked(for url: URL) {
        wanted = url
    }

    /// A page moves on to `url` by itself; an address the app asked for stays the one to try again.
    public mutating func movesOn(to url: URL?) {
        if wanted == nil { wanted = place(url) ?? last }
    }

    /// A new page took over, or the load was stopped and the old page stays.
    public mutating func settled() {
        wanted = nil
    }

    /// The web view says where it is. Nil, once a process ended, and a sign-in address are no place to come back to.
    public mutating func isAt(_ url: URL?) {
        if let place = place(url) { last = place }
    }

    /// Where to load again; nil when no page has been anywhere yet.
    public var resume: URL? { wanted ?? last }

    /// Whether the page at `url`, the web view's own address, is `path` or on its way there. After a load that failed,
    /// that address is the last page's again, though the next try goes to the place asked for.
    public func isShowing(_ path: StudioPath, at url: URL?) -> Bool {
        path.isShown(at: url) && (wanted == nil || path.isShown(at: wanted))
    }

    private func place(_ url: URL?) -> URL? {
        guard surface == .studio else { return url }
        return url.flatMap { StudioPath(resuming: $0) }?.url
    }
}

/// The Studio's place across a launch (R27), as a window keeps it while its workspace is open.
public enum StudioRestore {
    /// The place to open at, or nil for the Studio as it is. Only a workspace the system brings back after a launch uses
    /// the kept place: one left behind when a link closed the workspace is not what anybody asks for later, and may be
    /// another person's.
    public static func path(saved: String, isRestored: Bool, remembersPlace: Bool) -> StudioPath? {
        guard isRestored, !remembersPlace, !saved.isEmpty else { return nil }
        return StudioPath(saved)
    }

    /// What the window keeps once the Studio has moved from `old` to `new`: nothing after a sign-out, and what it had
    /// (nil) while the Studio has not said yet.
    public static func saved(from old: StudioPath?, to new: StudioPath?) -> String? {
        new?.string ?? (old == nil ? nil : "")
    }
}
