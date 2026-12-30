import Foundation

/// A comic as the server sent it, for the lettering engine, which reads the document itself.
public final class LetterBook: Hashable, Sendable {
    public let answer: Data
    /// Made once: a page's picture is looked up by its book many times while it is read, and an answer can be large.
    private let digest: Int
    /// The server's own name for what is in it; nil where only the bytes tell.
    private let version: String?

    /// Far more than a comic of 500 pages takes. Beyond it nothing is planned.
    public static let largest = 24 * 1024 * 1024

    public init(answer: Data) {
        self.answer = answer
        var hasher = Hasher()
        // All of it. The hash of a Data looks only at how it begins.
        answer.withUnsafeBytes { hasher.combine(bytes: $0) }
        digest = hasher.finalize()
        version = nil
    }

    /// An answer whose links are new each time, though the comic in it is the same: its version says which it is.
    public init(answer: Data, version: String) {
        self.answer = answer
        self.version = version
        digest = version.hashValue
    }

    /// The same comic asked for again is the same book, as long as nothing in it changed.
    public static func == (one: LetterBook, other: LetterBook) -> Bool {
        if one === other { return true }
        guard one.version == other.version, one.digest == other.digest else { return false }
        return one.version != nil || one.answer.count == other.answer.count
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(digest)
    }
}

/// Whose letters lie over a page's art, in which language.
public struct LetterSource: Hashable, Sendable {
    public let book: LetterBook
    /// The page's name in the document, or `cover`.
    public let page: String
    public let language: String

    public static let cover = "cover"
    /// The engine's own limits (lettering/entry.ts): it refuses a page with more lines or more letters.
    public static let mostLines = 24
    public static let mostLetters = 3_000

    /// Whether the engine takes a page with these lines, blank ones too.
    public static func isLettered(_ lines: [String]) -> Bool {
        lines.count <= mostLines && lines.reduce(0) { $0 + $1.utf16.count } <= mostLetters
    }

    public init(book: LetterBook, page: String, language: String) {
        self.book = book
        self.page = page
        self.language = language
    }
}

/// Where a page with letters over its art is shown, which decides how large it is drawn and how thin its lines may get.
public struct LetterPlace: Equatable, Sendable {
    /// The room the page has on the screen, in points, and how many pixels a point has.
    public let width, height, scale: Double
    /// Somebody looks at it from close by: it is zoomed, or Read to me goes from panel to panel.
    public let isClose: Bool
    /// The pages on the screen together, which share the memory.
    public let pages: Int
    /// What decides whether a page scrolls here (`PageFit`); nil where all of it always shows.
    public let alone: PageRoom?

    public init(width: Double, height: Double, scale: Double, isClose: Bool = false, pages: Int = 1,
                alone: PageRoom? = nil) {
        self.width = width
        self.height = height
        self.scale = scale
        self.isClose = isClose
        self.pages = pages
        self.alone = alone
    }

    /// A page's own size here from close by, or not.
    public func looking(close: Bool) -> LetterPlace {
        LetterPlace(width: width, height: height, scale: scale, isClose: close, pages: pages, alone: alone)
    }

    /// The room for a page whose shape is not known yet: a phone's width where nothing has been laid out.
    public var room: (width: Double, height: Double) {
        width > 0 && height > 0 ? (width, height) : (390, 100_000)
    }

    /// The room for a page of this shape. One that scrolls is as tall as it wants to be, and no wider than it is shown.
    public func room(aspect: Double) -> (width: Double, height: Double) {
        guard aspect > 0, aspect.isFinite, width > 0, height > 0, alone?.fit(aspect: aspect) == .width else { return room }
        return (min(width, PageFit.widest), 100_000)
    }

    /// The width in points of a whole page of this shape.
    public func shownWidth(aspect: Double) -> Int {
        guard aspect > 0, aspect.isFinite, width > 0, height > 0 else { return 390 }
        let room = room(aspect: aspect)
        return max(1, Int(min(room.width, room.height * aspect).rounded()))
    }

    /// 36 MB for what is on screen from close by, and 24 MB for any other page. A phone's page takes 9.
    static let mostPixelsClose = 9_000_000.0
    static let mostPixels = 6_000_000.0
    /// How much closer the letters stay sharp.
    static let closer = 2.4

    /// The size to draw a page of this shape at.
    public func pixels(aspect: Double) -> (width: Int, height: Int) {
        guard aspect > 0, aspect.isFinite else { return (1, 1) }
        let wanted = Double(shownWidth(aspect: aspect)) * max(1, scale) * (isClose ? Self.closer : 1)
        let most = isClose ? Self.mostPixelsClose / Double(max(1, pages)) : Self.mostPixels
        // Never coarser than a small phone, so a page opened on half of an iPad can still be zoomed.
        let width = min(max(wanted, 900), (most * aspect).squareRoot())
        return (max(1, Int(width.rounded())), max(1, Int((width / aspect).rounded())))
    }

    /// Whether a picture drawn for `other` does here as well. One that is on screen may be sharper than it needs to be:
    /// the person may zoom in again. Any other is let go for a smaller one.
    public func isServed(by other: LetterPlace, aspect: Double, isOnScreen: Bool) -> Bool {
        let (wanted, has) = (Double(pixels(aspect: aspect).width), Double(other.pixels(aspect: aspect).width))
        let (shown, was) = (Double(shownWidth(aspect: aspect)), Double(other.shownWidth(aspect: aspect)))
        return has >= wanted * 0.95 && (isOnScreen || has <= wanted * 1.5) && (0.9...1.1).contains(shown / was)
    }
}
