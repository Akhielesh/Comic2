import Foundation

/// How pictures come from the camera when the Studio asks for them (`media.pick`, docs/ios/README.md § 3.1): one photo,
/// the pages of a handmade book in one go, with the system's document camera, or the pages of the last scan there was no
/// room for (EXPERIENCE.md § 6.5).
public enum StudioCameraMode: Sendable, Equatable {
    case photo, pages
    /// The pages that wait on this device: how many of them fit now. It needs no camera.
    case rest(adds: Int, of: Int)

    /// The ways to offer, in order. A single one is no question: the camera opens at once, as it does when the Studio has
    /// room for one picture or the device has no document camera. Pages that wait come first, and always ask.
    public static func offered(room: Int, scansPages: Bool, waiting: Int = 0) -> [StudioCameraMode] {
        let camera: [StudioCameraMode] = room > 1 && scansPages ? [.photo, .pages] : [.photo]
        return waiting > 0 ? [.rest(adds: min(waiting, max(1, room)), of: waiting)] + camera : camera
    }

    public var title: String {
        switch self {
        case .photo: return "Take a photo"
        case .pages: return "Scan pages"
        case .rest(1, of: 1): return "Add the page you scanned"
        case .rest(let adds, let all) where adds < all: return "Add \(adds) of the \(all) pages you scanned"
        case .rest(_, let all): return "Add the \(all) pages you scanned"
        }
    }

    /// Said before a book is scanned: the document camera sets no limit of its own.
    public static func limit(for modes: [StudioCameraMode], room: Int) -> String? {
        modes.contains(.pages) ? "Up to \(room) pages at a time." : nil
    }

    /// What the person reads when they have turned the camera off.
    public static func cameraIsOff(for modes: [StudioCameraMode]) -> StudioCameraNotice {
        StudioCameraNotice(title: "The camera is off for DreamStream",
                           message: modes.contains(.pages)
                               ? "To take a photo or scan pages, turn on the camera in Settings."
                               : "To take a photo, turn on the camera in Settings.")
    }
}

/// A few words of the app's own about the camera, shown as an alert.
public struct StudioCameraNotice: Sendable, Equatable {
    public let title: String
    public let message: String

    public init(title: String, message: String) {
        self.title = title
        self.message = message
    }

    public static let scanFailed = StudioCameraNotice(title: "The scan didn’t work",
                                                      message: "Scan the pages again, or take a photo of each one.")
}

/// One scan's rest waits at a time. When a new scan has one too, the person says which stays; the earlier pages go only
/// when they say so.
public struct StudioRestQuestion: Sendable, Equatable {
    public let title: String
    public let message: String
    public let keepsNew: String
    public let keepsEarlier: String

    public init(earlier: Int, new: Int) {
        title = "Keep the new pages instead?"
        message = (earlier == 1 ? "The page you scanned earlier is" : "The \(earlier) pages you scanned earlier are")
            + " still kept on this device. Keeping the new \(new == 1 ? "page" : "pages") removes "
            + (earlier == 1 ? "it." : "them.")
        keepsNew = new == 1 ? "Keep the new page" : "Keep the new pages"
        keepsEarlier = earlier == 1 ? "Keep the earlier page" : "Keep the earlier pages"
    }
}

/// A finished scan against the room the Studio has. The document camera sets no limit of its own, so a book can have more
/// pages than fit: the first ones go in, the rest is kept for next time, and the person is told which pages those are.
public struct StudioPageScan: Sendable, Equatable {
    public let scanned: Int
    /// How many go in, from the first page on.
    public let fits: Int

    public init(scanned: Int, room: Int) {
        self.scanned = max(0, scanned)
        fits = min(self.scanned, max(1, room))
    }

    /// The pages to keep for next time, by their index; empty when every page goes in.
    public var rest: Range<Int> {
        fits..<min(scanned, fits + StudioMediaLedger.most)
    }

    /// The Studio shows it as the picture's name.
    public static func name(at index: Int) -> String {
        "Page \(index + 1).jpg"
    }

    /// What the person reads about the pages that do not go in, and nil when every page does. Where the rest is not kept,
    /// it has to be scanned again. It never says how many the Studio takes: a message may hold pictures already.
    public func notice(restIsKept: Bool) -> StudioCameraNotice? {
        guard scanned > fits else { return nil }
        let kept = restIsKept ? rest : fits..<fits
        var words: [String] = []
        if !kept.isEmpty {
            words.append(Self.pages(kept) + " kept on this device for a day. Next time you add pages, choose "
                + (kept.count == 1 ? "it" : "them") + " first.")
        }
        let out = kept.upperBound..<scanned
        if !out.isEmpty {
            words.append(Self.pages(out) + " left out: scan \(out.count == 1 ? "it" : "them") again when there’s more room.")
        }
        return StudioCameraNotice(title: fits == 1 ? "One page at a time" : "Up to \(fits) pages at a time",
                                  message: words.joined(separator: " "))
    }

    /// "Page 11 is", "Pages 11 and 12 are", "Pages 11 to 16 are".
    private static func pages(_ range: Range<Int>) -> String {
        switch range.count {
        case 1: return "Page \(range.upperBound) is"
        case 2: return "Pages \(range.lowerBound + 1) and \(range.upperBound) are"
        default: return "Pages \(range.lowerBound + 1) to \(range.upperBound) are"
        }
    }
}
