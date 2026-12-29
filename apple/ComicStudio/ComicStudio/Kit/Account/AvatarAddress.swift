import Foundation

/// Where profile photos are: in DreamStream's own public storage, each in the folder of the person who put it there
/// (services/db.ts, `clientUploadPath`). The app asks for no picture that is kept anywhere else; the initials stand for it.
public enum AvatarAddress {
    static let bucket = "comic-assets"
    private static let folder = "/storage/v1/object/public/" + bucket + "/"

    /// The address as the app may ask for it, or nil when it is not one of DreamStream's own.
    public static func own(_ address: String?) -> URL? {
        guard let address = AccountUser.filled(address), let parts = URLComponents(string: address),
              parts.scheme?.lowercased() == "https", parts.host?.lowercased() == ComicCatalogAPI.origin.host,
              parts.user == nil, parts.password == nil, parts.port == nil, parts.percentEncodedPath.hasPrefix(folder),
              // As the server reads it, so a hidden step up or slash is seen too.
              let path = parts.percentEncodedPath.removingPercentEncoding else { return nil }
        let steps = path.dropFirst(folder.count).split(separator: "/", omittingEmptySubsequences: false)
        guard steps.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains("\\") }) else { return nil }
        // Only the file: what an address may carry after it changes nothing about the picture.
        var own = URLComponents(url: ComicCatalogAPI.origin, resolvingAgainstBaseURL: false)
        own?.percentEncodedPath = parts.percentEncodedPath
        return own?.url
    }

    /// Where a new photo goes, by the web's rule; nil when `person` is no account's id. The storage takes a file only in
    /// the folder of the person who sends it.
    static func path(of person: String, photo id: UUID) -> String? {
        guard UUID(uuidString: person) != nil else { return nil }
        return person + "/avatar-" + id.uuidString.lowercased() + ".jpeg"
    }

    /// The public address of a file in the storage.
    static func url(of path: String) -> URL {
        ComicCatalogAPI.origin.appendingPathComponent(String(folder.dropFirst()) + path)
    }
}
