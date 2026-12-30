import Foundation

/// What a line is in the comic's document (shared/comic/doc.ts `LineKind`, plus the cover's two lines). The kind changes
/// how a device voice reads it, and sound effects can be left out.
public enum NarrationLineKind: String, Equatable, Sendable, CaseIterable {
    case title, tagline, speech, thought, whisper, shout, caption, sfx

    /// Titles, captions and sound effects are the narrator's, whoever the document names as the speaker.
    public var isNarrators: Bool {
        switch self {
        case .title, .tagline, .caption, .sfx: return true
        case .speech, .thought, .whisper, .shout: return false
        }
    }
}

/// Where a line's panel is on the page's artwork, as fractions of its width and height from the top left.
public struct NarrationPlace: Hashable, Sendable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double

    /// Nil for a box with no area on the page; a box that runs over the edge is cut to the page.
    public init?(x: Double, y: Double, width: Double, height: Double) {
        guard [x, y, width, height].allSatisfy(\.isFinite), width > 0, height > 0 else { return nil }
        let left = min(max(x, 0), 1), top = min(max(y, 0), 1)
        let right = min(max(x + width, 0), 1), bottom = min(max(y + height, 0), 1)
        guard right > left, bottom > top else { return nil }
        self.x = left
        self.y = top
        self.width = right - left
        self.height = bottom - top
    }

    /// A panel that is the page: a ring around it would say nothing.
    public var isWholePage: Bool { width * height >= 0.85 }
}

/// One spoken line of the book.
public struct NarrationLine: Hashable, Sendable, Identifiable {
    /// The same for the same line in every edition, and unique in the book.
    public let id: String
    /// The position of the line's page in the script's pages.
    public let page: Int
    public let text: String
    /// The language of the words: an untranslated line keeps its own.
    public let language: String
    /// The cast's recording for this edition, when the author published one.
    public let clip: URL?
    public let kind: NarrationLineKind
    /// The character's id: it picks the voice and is never shown.
    public let speaker: String?
    /// The character's name as the comic gives it, in the comic's own language. The narrator has none.
    public let name: SpeakerName?
    public let place: NarrationPlace?
}

/// Who says a line.
public struct SpeakerName: Hashable, Sendable {
    public let text: String
    public let language: String

    /// Nil for a name with nothing to read.
    public init?(_ text: String?, language: String) {
        let text = text?.split(whereSeparator: \.isWhitespace).joined(separator: " ") ?? ""
        guard !text.isEmpty else { return nil }
        self.text = text
        self.language = language
    }
}

/// The whole book as spoken lines in reading order, for one edition. Pages with no words (also withheld ones) stay in
/// the script with no lines: the reading rests on them and turns on.
public struct NarrationScript: Equatable, Sendable {
    /// One page's words, before the script numbers them.
    public struct SourcePage: Equatable, Sendable {
        public let id: String
        public let lines: [SourceLine]

        public init(id: String, lines: [SourceLine]) {
            self.id = id
            self.lines = lines
        }
    }

    public struct SourceLine: Equatable, Sendable {
        /// The document's own id for the line, when it is known.
        public let key: String?
        public let text: String
        public let language: String
        public let clip: URL?
        public let kind: NarrationLineKind
        public let speaker: String?
        public let name: SpeakerName?
        public let place: NarrationPlace?

        public init(key: String? = nil, text: String, language: String, clip: URL? = nil,
                    kind: NarrationLineKind = .caption, speaker: String? = nil, name: SpeakerName? = nil,
                    place: NarrationPlace? = nil) {
            self.key = key
            self.text = text
            self.language = language
            self.clip = clip
            self.kind = kind
            self.speaker = speaker
            self.name = name
            self.place = place
        }
    }

    public struct Page: Equatable, Sendable {
        public let id: String
        public let lines: Range<Int>
    }

    /// A place in the reading: a line, or a page that has none.
    public enum Stop: Equatable, Sendable {
        case line(Int)
        case page(Int)
    }

    public let edition: String
    public let pages: [Page]
    public let lines: [NarrationLine]
    /// Whether the edition has cast recordings. A line without one is then skipped, rather than ending the reading,
    /// when the device has no voice for its language.
    public let hasRecordings: Bool
    /// Whether the book has sound effects, also when this script leaves them out.
    public let hasSoundEffects: Bool

    public static let empty = NarrationScript(edition: "", pages: [])

    public init(edition: String, pages source: [SourcePage], skipsSoundEffects: Bool = false) {
        var pages: [Page] = []
        var lines: [NarrationLine] = []
        var hasSoundEffects = false
        for (position, page) in source.enumerated() {
            let first = lines.count
            for (ordinal, line) in page.lines.enumerated() {
                let text = line.text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
                guard !text.isEmpty else { continue }
                if line.kind == .sfx {
                    hasSoundEffects = true
                    if skipsSoundEffects { continue }
                }
                lines.append(NarrationLine(id: Self.lineID(page: page.id, key: line.key ?? "#\(ordinal)"),
                                           page: position, text: text, language: line.language, clip: line.clip,
                                           kind: line.kind, speaker: line.kind.isNarrators ? nil : line.speaker,
                                           name: line.kind.isNarrators ? nil : line.name, place: line.place))
            }
            pages.append(Page(id: page.id, lines: first..<lines.count))
        }
        self.edition = edition
        self.pages = pages
        self.lines = lines
        self.hasRecordings = lines.contains { $0.clip != nil }
        self.hasSoundEffects = hasSoundEffects
    }

    /// The id a line has here, from its page and its own name in the comic's document.
    public static func lineID(page: String, key: String) -> String {
        page + ":" + key
    }

    /// Where the line with this id is, when this script has it.
    public func position(ofLine id: String) -> Int? {
        lines.firstIndex { $0.id == id }
    }

    public func page(of stop: Stop) -> Int {
        switch stop {
        case .line(let index): return lines.indices.contains(index) ? lines[index].page : 0
        case .page(let index): return index
        }
    }

    /// Where reading a page starts: its first line, or the page itself when it has no words.
    public func start(of page: Int) -> Stop? {
        guard pages.indices.contains(page) else { return nil }
        let own = pages[page].lines
        return own.isEmpty ? .page(page) : .line(own.lowerBound)
    }

    /// The line a reading begins with when so much of the page (`above`, a part of its height) has gone off the top: the
    /// first one whose panel is not all up there. The page's first line where no panel is measured, or all of them are
    /// up there; nil on a page with no words. `place` is where a panel is on the picture that shows.
    public func line(of page: Int, above: Double,
                     place: (NarrationPlace) -> NarrationPlace? = { $0 }) -> NarrationLine? {
        guard pages.indices.contains(page), let first = lines[pages[page].lines].first else { return nil }
        let placed = lines[pages[page].lines].compactMap { line in line.place.flatMap(place).map { (line, $0) } }
        // What comes before the first panel has not been passed as long as that panel has not.
        guard let seen = placed.firstIndex(where: { $0.1.y + $0.1.height > above + 0.000_001 }), seen > 0 else { return first }
        return placed[seen].0
    }

    /// Where the voice goes next, one page at a time, so a page with no words is seen too. Nil at the end of the book.
    public func stop(after stop: Stop) -> Stop? {
        if case .line(let index) = stop, index + 1 < lines.count, lines[index + 1].page == lines[index].page {
            return .line(index + 1)
        }
        return start(of: page(of: stop) + 1)
    }

    /// The next line for a person who skips: pages with no words are passed over.
    public func line(after stop: Stop) -> Int? {
        switch stop {
        case .line(let index): return index + 1 < lines.count ? index + 1 : nil
        case .page(let page): return lines.firstIndex { $0.page > page }
        }
    }

    public func line(before stop: Stop) -> Int? {
        switch stop {
        case .line(let index): return index > 0 ? index - 1 : nil
        case .page(let page): return lines.lastIndex { $0.page < page }
        }
    }

    /// The same place in this script for a stop of `other` (another edition, or sound effects switched on or off): the
    /// same line, else the next line of that page this script still has, else the page.
    public func stop(matching stop: Stop, in other: NarrationScript) -> Stop? {
        let page = other.page(of: stop)
        guard other.pages.indices.contains(page), !pages.isEmpty else { return start(of: 0) }
        if case .line(let index) = stop {
            for later in index..<other.pages[page].lines.upperBound {
                if let same = lines.firstIndex(where: { $0.id == other.lines[later].id }) { return .line(same) }
            }
        }
        return start(of: position(ofPage: page, in: other))
    }

    /// Where page `page` of `other` is in this script: the same page, or the nearest place when it is gone.
    public func position(ofPage page: Int, in other: NarrationScript) -> Int {
        let id = other.pages.indices.contains(page) ? other.pages[page].id : nil
        return pages.firstIndex { $0.id == id } ?? min(max(page, 0), max(pages.count - 1, 0))
    }
}
