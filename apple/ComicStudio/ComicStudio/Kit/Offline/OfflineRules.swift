import Foundation

/// Whose copies these are. Each account has its own, and so has a signed-out reader; none of them ever sees another's.
public enum OfflineOwner: Hashable, Sendable {
    case reader
    case account(String)

    static let readerFolder = "reader"

    /// The name of its folder; nil for an account id that is not one, whose copies are then not kept at all.
    public var folder: String? {
        switch self {
        case .reader:
            return Self.readerFolder
        case .account(let id):
            let id = id.lowercased()
            guard (8...64).contains(id.utf8.count), id.utf8.allSatisfy({ byte in
                (48...57).contains(byte) || (97...122).contains(byte) || byte == 45
            }) else { return nil }
            return "account-" + id
        }
    }

    /// Which of `folders` have to go while this is the owner: everything but the signed-out reader's and its own. An
    /// account that signed out is in here, also when the app was closed before its copies were deleted.
    public func strangers(among folders: [String]) -> [String] {
        folders.filter { $0 != Self.readerFolder && $0 != folder }
    }
}

/// The connection, as far as a download cares.
public enum OfflineConnection: Sendable, Equatable {
    case none
    /// Cellular, or another connection that costs the person by the byte.
    case metered
    case free
}

/// Whether a download the person asked for may run now, or what it waits for.
public enum OfflinePermission: Sendable, Equatable {
    case allowed, needsConnection, needsWiFi

    public init(connection: OfflineConnection, wifiOnly: Bool) {
        switch connection {
        case .none: self = .needsConnection
        case .metered: self = wifiOnly ? .needsWiFi : .allowed
        case .free: self = .allowed
        }
    }
}

/// How much room the comics that keep themselves may take. A comic the person asked to keep stays whatever its size.
public enum OfflineLimit: Int, CaseIterable, Identifiable, Sendable {
    case small = 250, medium = 500, large = 1_000, largest = 2_000

    public static let standard = OfflineLimit.large

    public var id: Int { rawValue }
    public var bytes: Int { rawValue * 1_000_000 }
    public var title: String { OfflineWords.size(bytes) }

    public init(stored: Int) { self = OfflineLimit(rawValue: stored) ?? .standard }
}

/// What the server's answer about a published comic means for its copy on this device.
public enum OfflineVerdict: Sendable, Equatable {
    /// It is still published, in the Library, with a rating the app may show: the copy stays and is renewed.
    case listed
    /// It opens from its link, but it is not in the Library (any more): it is read online and no copy is kept.
    case unlisted
    /// The server said that it is not published now, or not with a rating the app may show.
    case gone
    /// Nothing certain was said. A copy is never removed for that.
    case unknown

    public var keepsCopy: Bool { self == .listed || self == .unknown }

    /// `body` is read only as far as this question goes. `isJSON` and `isSameAddress` say that the comics service
    /// itself answered: a page some network put in its place is no answer about the comic.
    public init(status: Int, isJSON: Bool, isSameAddress: Bool, body: Data) {
        guard isJSON, isSameAddress else {
            self = .unknown
            return
        }
        switch status {
        case 404, 410:
            self = (try? JSONDecoder().decode(Refusal.self, from: body)) == nil ? .unknown : .gone
        case 200:
            guard let answer = try? JSONDecoder().decode(Answer.self, from: body) else {
                self = .unknown
                return
            }
            let publication = answer.publication
            if answer.teaser == true || publication.visibility == "private" {
                self = .gone
            } else if let rating = publication.rating, !LibraryComic.ratings.contains(rating) {
                self = .gone
            } else {
                self = publication.visibility == "public" && publication.rating != nil ? .listed : .unlisted
            }
        default:
            self = .unknown
        }
    }

    private struct Refusal: Decodable {
        struct Reason: Decodable { let code: String }
        let error: Reason
    }

    private struct Answer: Decodable {
        struct Publication: Decodable { let visibility: String; let rating: String? }
        let publication: Publication
        /// A comic waiting for its release date answers with its card alone.
        let teaser: Bool?
    }
}

/// A published file on this device. Its name comes from its public address and leads back to it, so nothing else has to
/// be kept to download a missing one; a published address stands for one file for good, so a kept file is never stale.
public enum OfflineFile {
    /// The most a file of a comic may weigh; a larger one is not one.
    public static let largestPicture = 32 * 1_024 * 1_024
    public static let largestRecording = 128 * 1_024 * 1_024

    private static let storage = ComicCatalogAPI.origin.absoluteString + "/storage/v1/object/public/comic-assets/pub/"

    /// nil for an address that is not a published picture or recording.
    public static func name(of url: URL) -> String? {
        let address = url.absoluteString
        guard address.hasPrefix(storage) else { return nil }
        let parts = address.dropFirst(storage.count).split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        let name = String(parts[0]) + "_" + String(parts[1])
        return isName(name) ? name : nil
    }

    public static func url(of name: String) -> URL? {
        guard isName(name) else { return nil }
        return URL(string: storage + name.prefix(22) + "/" + name.dropFirst(23))
    }

    /// The picture that `url` is a smaller copy of ("cover-….webp" for "cover-…-w1080.webp"): a comic is kept with the
    /// pictures its reader shows. Any other address is its own.
    public static func fullSize(of url: URL) -> URL {
        let address = url.absoluteString
        guard let width = address.range(of: #"-w(?:480|1080)(?=\.webp\z)"#, options: .regularExpression) else { return url }
        return URL(string: address.replacingCharacters(in: width, with: "")) ?? url
    }

    /// True for a file's own name and for nothing that could lead out of the comic's folder.
    static func isName(_ text: String) -> Bool {
        text.range(of: #"^[A-Za-z0-9]{22}_[A-Za-z0-9_-]{1,120}\.(?:webp|png|jpg|jpeg|wav)\z"#,
                   options: .regularExpression) != nil
    }

    static func isRecording(_ name: String) -> Bool { name.hasSuffix(".wav") }

    /// The cover, which the server names "cover-….webp". It is not one of the comic's pages.
    static func isCover(_ name: String) -> Bool { name.dropFirst(23).hasPrefix("cover-") }

    /// Whether a file that starts with `head` is what its name says, so an error page is never kept as a page.
    static func matches(_ name: String, head: Data, bytes: Int) -> Bool {
        let head = [UInt8](head.prefix(12))
        func has(_ text: String, at start: Int) -> Bool {
            let wanted = Array(text.utf8)
            return head.count >= start + wanted.count && Array(head[start..<(start + wanted.count)]) == wanted
        }
        if isRecording(name) {
            return bytes <= largestRecording && has("RIFF", at: 0) && has("WAVE", at: 8)
        }
        let isPicture = (has("RIFF", at: 0) && has("WEBP", at: 8)) || has("PNG", at: 1)
            || head.starts(with: [0xFF, 0xD8, 0xFF])
        return isPicture && bytes <= largestPicture
    }
}
