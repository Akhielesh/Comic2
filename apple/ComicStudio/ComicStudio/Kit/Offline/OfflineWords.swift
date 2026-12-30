import Foundation

/// What the app says about kept comics. `device` is "iPhone", "iPad" or "Mac".
public enum OfflineWords {
    /// "850 KB", "42 MB", "1.2 GB": always English, like the rest of the app.
    public static func size(_ bytes: Int) -> String {
        let bytes = max(0, bytes)
        if bytes < 999_500 { return "\(bytes == 0 ? 0 : max(1, (bytes + 500) / 1_000)) KB" }
        if bytes < 999_500_000 { return "\((bytes + 500_000) / 1_000_000) MB" }
        let tenths = (bytes + 50_000_000) / 100_000_000
        return tenths.isMultiple(of: 10) ? "\(tenths / 10) GB" : "\(tenths / 10).\(tenths % 10) GB"
    }

    public static func question(_ title: String) -> String { "Keep “\(title)” offline?" }

    /// For a comic with pages that only the web's layout puts together: their drawings and their words are kept.
    static let lettering = "Some pages need a connection; their words are in the transcript."

    /// Under the question. Without a size from the server it says so; it never guesses. An account's copies also go when
    /// it signs out.
    public static func questionDetail(bytes: Int?, isAccount: Bool, lettersOnline: Bool, device: String) -> String {
        let stays = "It stays on this \(device) until you remove it\(isAccount ? " or sign out" : "")."
            + (lettersOnline ? " " + lettering : "")
        guard let bytes else { return "Its size isn’t known until it has downloaded. " + stays }
        return "\(size(bytes)) to download. " + stays
    }

    /// Under the settings of the Downloads page.
    public static func limitNote(isAccount: Bool, device: String) -> String {
        "The comics you read stay on this \(device) by themselves, up to this size. The oldest ones go first. "
            + "Comics you keep offline stay until you remove them\(isAccount ? " or sign out" : "")."
    }

    /// Why a download did not start, or did not finish.
    public enum Notice: Equatable, Sendable {
        case needsConnection, needsWiFi, gone, notInLibrary, noAnswer, noRoom

        public var title: String {
            switch self {
            case .needsConnection: return "You’re offline"
            case .needsWiFi: return "Connect to Wi-Fi"
            case .gone: return "This comic isn’t available any more."
            case .notInLibrary: return "This comic can’t be kept offline"
            case .noAnswer: return "The comic couldn’t be reached"
            case .noRoom: return "There isn’t enough room"
            }
        }

        public func message(device: String) -> String {
            switch self {
            case .needsConnection: return "Connect to keep this comic offline."
            case .needsWiFi: return "Comics download on Wi-Fi only. You can change that in Account › Downloads."
            case .gone: return ""
            case .notInLibrary: return "Only comics in the Library can be kept on this \(device)."
            case .noAnswer: return "Try again in a moment."
            case .noRoom: return "Free up some storage on this \(device), then try again."
            }
        }
    }

    /// The state in words, for the Downloads page; nil where there is nothing to say.
    public static func state(_ state: OfflineState, bytes: Int) -> String? {
        switch state {
        case .notKept: return nil
        case .downloading(_, _, .needsConnection): return "Waiting for a connection"
        case .downloading(_, _, .needsWiFi): return "Waiting for Wi-Fi"
        case .downloading(let done, let total, .allowed): return "Downloading, \(percent(done, of: total))%"
        case .unfinished: return "Part of it hasn’t downloaded."
        case .kept: return "Kept offline, " + size(bytes)
        }
    }

    /// What VoiceOver adds to an issue on the page of its series, where a small mark shows it; nil without one.
    public static func spokenMark(_ state: OfflineState) -> String? {
        switch state {
        case .notKept, .unfinished: return nil
        case .downloading(_, _, .needsConnection): return "waiting for a connection"
        case .downloading(_, _, .needsWiFi): return "waiting for Wi-Fi"
        case .downloading(let done, let total, .allowed): return "downloading, \(percent(done, of: total)) percent"
        case .kept: return "kept offline"
        }
    }

    /// The one line on a comic's page while there is no connection; nil when all of it is here.
    public static func offlineLine(_ copy: OfflineCopy?, device: String) -> String? {
        guard let copy, copy.keptPageCount > 0 else { return "This comic isn’t saved for offline reading." }
        let lettering = copy.lettersOnline ? lettering : nil
        guard copy.keptPageCount < copy.pageCount else { return lettering }
        let saved = "\(copy.keptPageCount) of \(LibraryComic.pageCount(copy.pageCount)) saved on this \(device)."
        return [saved, lettering].compactMap { $0 }.joined(separator: " ")
    }

    /// "6 of 12 pages here", under its cover while there is no connection; nil when every page is.
    static func pagesHere(_ copy: OfflineCopy) -> String? {
        guard copy.keptPageCount < copy.pageCount else { return nil }
        return "\(copy.keptPageCount) of \(LibraryComic.pageCount(copy.pageCount)) here"
    }

    public static func percent(_ done: Int, of total: Int) -> Int {
        guard total > 0 else { return 0 }
        return min(100, max(0, done * 100 / total))
    }

    /// A comic's line in Downloads: its size, and how far it has come where that is not all of it.
    public static func facts(of copy: OfflineCopy, state: OfflineState) -> String {
        let size = size(copy.bytes)
        switch state {
        case .kept:
            return size
        case .downloading, .unfinished:
            return size + " · " + (Self.state(state, bytes: copy.bytes) ?? "")
        case .notKept:
            let pages = copy.pageCount
            let kept = copy.keptPageCount
            return size + " · " + (kept == pages ? LibraryComic.pageCount(pages) : "\(kept) of \(LibraryComic.pageCount(pages))")
        }
    }

    /// "3 comics, 120 MB", the Account sheet's value; nil when nothing is here.
    public static func summary(_ shelf: OfflineShelf) -> String? {
        shelf.copies.isEmpty ? nil : LibraryComic.comicCount(shelf.copies.count) + ", " + size(shelf.bytes)
    }

    /// The second sentence of "Sign out?", only when the account has asked for a comic to be kept.
    public static func signOutNote(_ shelf: OfflineShelf, device: String) -> String? {
        shelf.asked.isEmpty ? nil
            : "Comics you kept offline from your account will be removed from this \(device)."
    }
}
