import Foundation

/// A page the app draws whole, from the pictures the comic names for it: its frames, its overlays, its letters and the
/// paper, words and page numbers of the book's design.
public struct PageSheet: Hashable, Sendable {
    public struct Picture: Hashable, Sendable {
        /// Its name in the document, which is what the drawing calls it.
        public let name: String
        public let url: URL

        public init(name: String, url: URL) {
            self.name = name
            self.url = url
        }
    }

    /// Whose page it is, in which language.
    public let letters: LetterSource
    /// Every picture it may show, each once. Which of them it does show is the engine's to say.
    public let pictures: [Picture]

    public init(letters: LetterSource, pictures: [Picture]) {
        self.letters = letters
        var seen: Set<String> = []
        self.pictures = pictures.filter { seen.insert($0.name).inserted }
    }

    public func url(of name: String) -> URL? {
        pictures.first { $0.name == name }?.url
    }

    /// The book's answer names the same pictures wherever the page is made of it.
    public static func == (one: Self, other: Self) -> Bool { one.letters == other.letters }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(letters)
    }
}

/// Who puts a page together.
public enum PageMaker: Equatable, Sendable {
    /// It is one finished picture, with letters over it where the comic keeps them apart.
    case drawing
    /// The app draws the whole of it.
    case sheet
    /// Only the web does. The app shows its drawing with the way there.
    case web

    /// What a page has that a finished picture has not.
    public struct Parts: Sendable {
        /// Pictures in panel frames.
        public var isFramed = false
        /// The book's own page design. A handmade book and a webtoon have none.
        public var isDesigned = false
        /// Pictures, shapes or effects printed over the page. A guide line does not count.
        public var hasOverlays = false
        /// One of them is a sticker from the web's library, which the app does not have.
        public var hasStickers = false
        public var isMoving = false
        /// More words over the art than the engine takes.
        public var hasTooManyWords = false

        public init(isFramed: Bool = false, isDesigned: Bool = false, hasOverlays: Bool = false, hasStickers: Bool = false,
                    isMoving: Bool = false, hasTooManyWords: Bool = false) {
            self.isFramed = isFramed
            self.isDesigned = isDesigned
            self.hasOverlays = hasOverlays
            self.hasStickers = hasStickers
            self.isMoving = isMoving
            self.hasTooManyWords = hasTooManyWords
        }
    }

    public init(of page: Parts) {
        if page.isMoving || page.hasStickers || page.hasTooManyWords {
            self = .web
        } else {
            self = page.isFramed || page.isDesigned || page.hasOverlays ? .sheet : .drawing
        }
    }
}

/// Where a page's panels are on the picture the reader shows. The document measures them on the page's drawing; a page
/// design puts that drawing on a larger sheet, and sets a panel's words under it.
public struct SheetPlaces: Equatable, Sendable {
    /// By the document's own place. nil where the picture is the drawing itself.
    private let onSheet: [NarrationPlace: NarrationPlace]?

    private init(onSheet: [NarrationPlace: NarrationPlace]?) {
        self.onSheet = onSheet
    }

    /// The picture is the drawing, so everything is where the document says.
    public static let measured = SheetPlaces(onSheet: nil)
    /// Nothing is known of the picture yet, so no panel is offered.
    public static let none = SheetPlaces(onSheet: [:])

    /// The panels of a drawn sheet. `panels` are the document's, by their names.
    public init(_ panels: [String: NarrationPlace], on sheet: [SheetDrawing.Panel]) {
        onSheet = sheet.reduce(into: [:]) { known, panel in
            guard let place = panels[panel.id] else { return }
            known[place] = NarrationPlace(x: panel.frame.x, y: panel.frame.y, width: panel.frame.width, height: panel.frame.height)
        }
    }

    public func place(of panel: NarrationPlace) -> NarrationPlace? {
        guard let onSheet else { return panel }
        return onSheet[panel]
    }

    public func places(of panels: [NarrationPlace]) -> [NarrationPlace] { panels.compactMap(place) }

    /// What the reading asks of the view, on this picture.
    public func wish(_ wish: PanelFollowing.Wish) -> PanelFollowing.Wish {
        switch wish {
        case .panel(let panel): return place(of: panel).map { .panel($0) } ?? .wholePage
        // A panel somebody asked for was found on this picture.
        case .asked, .nothing, .wholePage: return wish
        }
    }
}
