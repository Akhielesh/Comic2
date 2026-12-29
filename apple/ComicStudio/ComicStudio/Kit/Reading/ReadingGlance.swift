import Foundation

/// A look at one page of a comic, from Look inside. The reader opens there as it does for any link to a page, but the
/// page does not become the person's place until they turn one. The mark is in the link's fragment, which the app never
/// takes from a link that comes from outside, and which never goes into a link that is shared or kept.
public enum ReadingGlance {
    private static let mark = "look"

    public static func link(to comic: URL, page: Int) -> URL {
        guard var parts = URLComponents(url: comic, resolvingAgainstBaseURL: false) else { return comic }
        parts.queryItems = [URLQueryItem(name: "p", value: String(page))]
        parts.fragment = mark
        return parts.url ?? comic
    }

    public static func isGlance(_ link: URL?) -> Bool {
        link?.fragment == mark
    }
}
