import Foundation

/// How pictures come from the camera when the Studio asks for them (`media.pick`, docs/ios/README.md § 3.1): one photo,
/// or the pages of a handmade book in one go, with the system's document camera (EXPERIENCE.md § 6.5).
public enum StudioCameraMode: Sendable, Equatable {
    case photo, pages

    /// The ways to offer, in order. A single one is no question: the camera opens at once, as it does when the Studio has
    /// room for one picture or the device has no document camera.
    public static func offered(room: Int, scansPages: Bool) -> [StudioCameraMode] {
        room > 1 && scansPages ? [.photo, .pages] : [.photo]
    }

    public var title: String {
        switch self {
        case .photo: return "Take a photo"
        case .pages: return "Scan pages"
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

/// A finished scan against the room the Studio has. The document camera sets no limit of its own, so a book can have more
/// pages than fit: the first ones go in, and the person is told which stay out.
public struct StudioPageScan: Sendable, Equatable {
    public let scanned: Int
    /// How many go in, from the first page on.
    public let kept: Int

    public init(scanned: Int, room: Int) {
        self.scanned = max(0, scanned)
        kept = min(self.scanned, max(1, room))
    }

    /// The Studio shows it as the picture's name.
    public static func name(at index: Int) -> String {
        "Page \(index + 1).jpg"
    }

    /// Nil when every page goes in. It never says how many the Studio takes: a message may hold pictures already.
    public var leftOut: StudioCameraNotice? {
        guard scanned > kept else { return nil }
        let left: String
        switch scanned - kept {
        case 1: left = "Page \(scanned) is left out: scan it again"
        case 2: left = "Pages \(kept + 1) and \(scanned) are left out: scan them again"
        default: left = "Pages \(kept + 1) to \(scanned) are left out: scan them again"
        }
        return StudioCameraNotice(title: kept == 1 ? "One page at a time" : "Up to \(kept) pages at a time",
                                  message: left + " when there’s more room.")
    }
}
