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

/// Where a page's panels and the balloons of its lines are on the picture the reader shows. The document measures panels
/// on the page's drawing; a page design puts that drawing on a larger sheet, and sets a panel's words under it. Where a
/// balloon stands is known only once the app has drawn it.
public struct SheetPlaces: Equatable, Sendable {
    /// By the document's own place. nil where the picture is the drawing itself.
    private let onSheet: [NarrationPlace: NarrationPlace]?
    /// By the lines' names in the reading, which carry the page's: two pages may use the same name for a line.
    private var balloons: [String: NarrationPlace] = [:]
    /// The language the balloons were lettered in. In another one they stand elsewhere.
    private var edition: String?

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

    /// The same picture with the balloons the app has lettered on it.
    public func with(_ lines: [LetterDrawing.Line], of page: String, in edition: String) -> SheetPlaces {
        guard !lines.isEmpty else { return self }
        var places = self
        places.balloons = Dictionary(lines.map { (NarrationScript.lineID(page: page, key: $0.id), $0.place) }) { first, _ in first }
        places.edition = edition
        return places
    }

    public func place(of panel: NarrationPlace) -> NarrationPlace? {
        guard let onSheet else { return panel }
        return onSheet[panel]
    }

    public func places(of panels: [NarrationPlace]) -> [NarrationPlace] { panels.compactMap(place) }

    /// The line's own balloon or caption; nil where the picture has none the app knows of.
    public func balloon(of line: NarrationLine, in script: NarrationScript) -> NarrationPlace? {
        edition == script.edition ? balloons[line.id] : nil
    }

    // MARK: Read to me

    /// Where a line counts as passed once it has gone off the top: its panel, so that one is read as a whole. On a page
    /// that is one panel, or has none that are measured, that would be the whole page, so there its balloon counts.
    public func start(of line: NarrationLine, in script: NarrationScript) -> NarrationPlace? {
        let panel = line.place.flatMap(place)
        return panel?.isWholePage == false ? panel : balloon(of: line, in: script) ?? panel
    }

    /// What the ring goes round.
    public enum Mark: Equatable, Sendable {
        case balloon(NarrationPlace)
        /// A line whose balloon is not known. A panel that is the page has no ring: it would say nothing.
        case panel(NarrationPlace)
    }

    /// The ring for the line being read or waiting, when it is on `page`.
    public func mark(of queue: NarrationQueue, on page: String) -> Mark? {
        guard queue.hasBegun, let line = queue.line, queue.script.pages[line.page].id == page else { return nil }
        if let balloon = balloon(of: line, in: queue.script) { return .balloon(balloon) }
        guard let panel = line.place.flatMap(place), !panel.isWholePage else { return nil }
        return .panel(panel)
    }

    /// What the reading asks of the view, on this picture. Between two pages, and while it waits for Play, that is the
    /// whole page.
    public func wish(of queue: NarrationQueue, on page: String) -> PanelFollowing.Wish {
        let wish = queue.following(page: page)
        guard wish != .nothing, wish != .wholePage || queue.isReadingAWordWithoutAPanel, let line = queue.line else { return wish }
        let panel = line.place.flatMap(place)
        let others = queue.script.pages[line.page].lines.map { queue.script.lines[$0] }
        // In a panel larger than the screen the lines of that panel count, and on a page that is one panel all of them.
        let isOnePanel = panel?.isWholePage != false
        let group = isOnePanel ? others : others.filter { $0.place == line.place }
        let position = group.firstIndex { $0.id == line.id } ?? 0
        let known = group.map { balloon(of: $0, in: queue.script) }
        return .line(ReadingPlace(
            panel: panel,
            reach: panel.map { known.compactMap { $0 }.reduce($0) { $0.joined($1) } },
            // A line without a place, among others that have one, is somewhere near the one before it.
            balloon: known.prefix(position + 1).last { $0 != nil } ?? known.first { $0 != nil } ?? nil,
            isInSecondHalf: 2 * position >= group.count
        ))
    }
}

private extension NarrationQueue {
    /// `following` has nothing to tell of a line whose panel nobody measured.
    var isReadingAWordWithoutAPanel: Bool {
        line != nil && line?.place == nil && holds.isSubset(of: [.interruption, .covered])
    }
}
