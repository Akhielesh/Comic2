import Foundation

/// What to paint of one page: balloons, tails, caption boxes and words, or the whole page, as the lettering engine wrote it
/// down (lettering/recorder.ts says what each field is). The sheet is `width` by `height` in its own unit, y down, and the
/// commands are painted in order.
///
/// The engine ran a document that came from the network. So everything is checked before anything is painted, and a
/// drawing with one thing wrong is not painted at all: a page never shows half of its words.
public struct LetterDrawing: Equatable, Sendable {
    /// Where the balloon, the caption or the drawn words of a line stand, without the tail.
    public struct Line: Equatable, Sendable {
        /// The line's name in the document, which is its own on this page.
        public let id: String
        public let place: NarrationPlace
    }

    public let width: Double
    public let height: Double
    public let commands: [LetterCommand]
    /// Only Read to me's ring goes by these, so a place that is wrong is left out and the page painted all the same.
    public let lines: [Line]

    public init(width: Double, height: Double, commands: [LetterCommand], lines: [Line] = []) {
        self.width = width
        self.height = height
        self.commands = commands
        self.lines = lines
    }

    public enum Refusal: Error, Equatable { case tooMuch, notUnderstood }

    /// Far more than any page needs: the fullest one so far is 47 KB with 580 commands.
    public enum Limits {
        public static let bytes = 4 * 1024 * 1024
        public static let commands = 20_000
        public static let pathNumbers = 400_000
        public static let textLength = 4_000
        public static let layers = 4
        /// The pictures of one page: its drawing, what its frames show, and one for each overlay.
        public static let pictures = 64
        /// The engine letters no page with more lines. A longer list is not its own.
        public static let lines = LetterSource.mostLines
        static let clips = 8
        static let stops = 16
        static let dashes = 16
        /// A sheet is 1000 wide. Beyond this a number is a mistake, and Core Graphics loses its precision.
        static let distance = 100_000.0
    }

    /// Letters alone. A picture has no place among them.
    public init(_ data: Data) throws {
        try self.init(Sheet(data), pictures: [])
    }

    fileprivate init(_ sheet: Sheet, pictures: Set<String>) throws {
        guard let width = sheet.w, let height = sheet.h, let list = sheet.list,
              (1...10_000).contains(width), (1...100_000).contains(height) else { throw Refusal.notUnderstood }
        var reader = Reader(pictures: pictures)
        self.width = width
        self.height = height
        commands = try reader.commands(list.items)
        lines = Self.lines(sheet.lines?.items ?? [])
    }

    /// The places that can be trusted: on the page, with an area, and the only one of their line.
    private static func lines(_ items: [Sheet.Lines.Item]) -> [Line] {
        guard items.count <= Limits.lines else { return [] }
        let count = Dictionary(items.compactMap(\.id).map { ($0, 1) }, uniquingKeysWith: +)
        return items.compactMap { item in
            guard let id = item.id, !id.isEmpty, count[id] == 1, item.box.count == 4,
                  let place = NarrationPlace(x: item.box[0], y: item.box[1], width: item.box[2], height: item.box[3]) else { return nil }
            return Line(id: id, place: place)
        }
    }
}

/// A page the app draws whole: paper, pictures in their frames, overlays, letters, the running head and the page number,
/// as the engine's `page` wrote it down (lettering/entry.ts).
public struct SheetDrawing: Equatable, Sendable {
    /// Why the app does not draw a page. The engine's own words for it; what else goes wrong is `drawing`.
    public enum Cannot: String, Error, Sendable {
        /// A sticker from the web's library, which the app does not have.
        case sticker
        /// An effect this version of the app does not know.
        case effect
        /// More words than can be placed while somebody waits.
        case words
        /// One of its pictures has no file.
        case picture
        case drawing
    }

    /// A picture the page needs, and the widest and tallest the whole of it is drawn at, in units of the sheet.
    public struct Picture: Equatable, Sendable {
        public let name: String
        public let across, down: Double

        static let longest = 4_096.0
        static let mostPixels = 8_000_000.0

        /// How long the longer side of its file is worth reading, for a sheet with `scale` pixels to a unit. `aspect` is
        /// the file's width over its height. A frame that shows a corner of a drawing would ask for a very large one.
        public func pixels(aspect: Double, scale: Double) -> Int {
            let wanted = max(across, down) * scale
            let slim = aspect > 0 && aspect.isFinite ? min(aspect, 1 / aspect) : 1
            return max(1, Int(min(wanted, Self.longest, (Self.mostPixels / slim).squareRoot()).rounded(.up)))
        }
    }

    /// The page's own drawing, where all of it lies on the page, and the shape the page was planned for.
    public struct Drawn: Equatable, Sendable {
        public let name: String
        public let aspect: Double

        /// Whether a file of this shape would be pulled out of its own.
        public func isAnother(than aspect: Double) -> Bool {
            aspect > 0 && abs(self.aspect / aspect - 1) > 0.01
        }
    }

    /// Where a panel of the script stands, the words set under the drawing included, as fractions of the sheet.
    public struct Panel: Equatable, Sendable {
        public let id: String
        public let frame: LetterFrame
    }

    public let drawing: LetterDrawing
    public let pictures: [Picture]
    public let drawn: Drawn?
    public let panels: [Panel]

    public init(_ data: Data) throws {
        let sheet: Sheet
        do { sheet = try Sheet(data) } catch { throw Cannot.drawing }
        if let reason = sheet.cannot { throw Cannot(rawValue: reason) ?? .drawing }
        do { try self.init(sheet) } catch { throw Cannot.drawing }
    }

    private init(_ sheet: Sheet) throws {
        let refusal = LetterDrawing.Refusal.notUnderstood
        guard let pictures = sheet.pictures, let panels = sheet.panels else { throw refusal }
        guard pictures.count <= LetterDrawing.Limits.pictures else { throw LetterDrawing.Refusal.tooMuch }
        let names = Set(pictures.map(\.name))
        guard names.count == pictures.count, pictures.allSatisfy({ !$0.name.isEmpty && $0.across > 0 && $0.down > 0 }) else {
            throw refusal
        }
        if let drawn = sheet.drawn {
            guard names.contains(drawn.name), (0.01...100).contains(drawn.aspect) else { throw refusal }
        }
        drawing = try LetterDrawing(sheet, pictures: names)
        self.pictures = pictures.map { Picture(name: $0.name, across: $0.across, down: $0.down) }
        drawn = sheet.drawn.map { Drawn(name: $0.name, aspect: $0.aspect) }
        // A frame may reach a little over the edge. One that is not on the page at all is no place to look at.
        self.panels = panels.compactMap { panel in
            let (left, top) = (max(0, panel.x), max(0, panel.y))
            let (width, height) = (min(1, panel.x + panel.w) - left, min(1, panel.y + panel.h) - top)
            guard width > 0, height > 0 else { return nil }
            return Panel(id: panel.id, frame: LetterFrame(x: left, y: top, width: width, height: height))
        }
    }
}

/// One thing to paint, from a clean state: `matrix` leads from its own space to the sheet's, nothing outside any of
/// `clips` is touched, and `blend` says how it mixes with what is there.
public struct LetterCommand: Equatable, Sendable {
    public enum Blend: String, Sendable { case normal, multiply, screen, overlay }

    public indirect enum Action: Equatable, Sendable {
        case fill(LetterPath, LetterPaint)
        case picture(LetterPicture)
        case stroke(LetterPath, LetterPaint, LetterPen)
        case text(LetterText, LetterPaint)
        case outline(LetterText, LetterPaint, LetterPen)
        /// Cuts the path out of the layer it is in.
        case cut(LetterPath)
        /// Painted on a clear sheet of its own, then laid down once with this opacity, as far as the frame goes.
        case layer(LetterFrame, opacity: Double, [LetterCommand])
    }

    public let action: Action
    public let matrix: LetterMatrix
    public let clips: [LetterClip]
    public var blend = Blend.normal
}

/// Part of a picture, laid onto a rectangle.
public struct LetterPicture: Equatable, Sendable {
    /// What the comic's document calls it.
    public let name: String
    /// The part that is shown, as fractions of the whole.
    public let part: LetterFrame
    public let frame: LetterFrame
    public let opacity: Double

    public var isWhole: Bool { part == LetterFrame(x: 0, y: 0, width: 1, height: 1) }
}

/// x′ = ax + cy + tx, y′ = bx + dy + ty, as Core Graphics has it.
public struct LetterMatrix: Equatable, Sendable {
    public let a, b, c, d, tx, ty: Double
    public static let identity = LetterMatrix(a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0)
}

public struct LetterFrame: Equatable, Sendable {
    public let x, y, width, height: Double
}

public struct LetterPoint: Equatable, Sendable {
    public let x, y: Double

    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
}

public struct LetterPath: Equatable, Sendable {
    public enum Step: Equatable, Sendable {
        case move(LetterPoint)
        case line(LetterPoint)
        case quad(LetterPoint, to: LetterPoint)
        case curve(LetterPoint, LetterPoint, to: LetterPoint)
        case close
    }

    public let steps: [Step]
    /// Where two shapes of the path lie over each other is outside.
    public var isEvenOdd = false
}

public struct LetterClip: Equatable, Sendable {
    public let path: LetterPath
    public let matrix: LetterMatrix
}

/// sRGB, each from 0 to 1.
public struct LetterColour: Equatable, Sendable {
    public let red, green, blue, opacity: Double
}

public enum LetterPaint: Equatable, Sendable {
    case colour(LetterColour)
    /// Along the line from one point to the other; the first and the last colour go on beyond its ends.
    case gradient(from: LetterPoint, to: LetterPoint, stops: [Stop], opacity: Double)

    public struct Stop: Equatable, Sendable {
        /// From 0 to 1, never before the stop in front of it.
        public let place: Double
        public let colour: LetterColour
    }
}

public struct LetterPen: Equatable, Sendable {
    public enum Join: String, Sendable { case round, miter, bevel }
    public enum Cap: String, Sendable { case butt, round, square }
    public let width: Double
    public var join = Join.miter
    public var cap = Cap.butt
    /// Empty for a solid line.
    public var dash: [Double] = []
}

public struct LetterText: Equatable, Sendable {
    public let words: String
    /// The typeface's name in the document's list ("DSL Bangers"), with the weight and the slant to look for.
    public let family: String
    public let weight: Int
    public let isItalic: Bool
    public let size: Double
    /// On the baseline, with this part of the words' width before it: 0, a half or 1.
    public let origin: LetterPoint
    public let anchor: Double
    public let isRightToLeft: Bool
    /// Room added after every letter.
    public let gap: Double

    public init(words: String, family: String, weight: Int, isItalic: Bool, size: Double,
                origin: LetterPoint = LetterPoint(x: 0, y: 0), anchor: Double = 0, isRightToLeft: Bool = false, gap: Double = 0) {
        self.words = words
        self.family = family
        self.weight = weight
        self.isItalic = isItalic
        self.size = size
        self.origin = origin
        self.anchor = anchor
        self.isRightToLeft = isRightToLeft
        self.gap = gap
    }
}

// What the engine writes, before it is checked.

private struct Sheet: Decodable {
    /// Written as a list each: its name first, then its numbers.
    struct Picture: Decodable {
        let name: String
        let across, down: Double

        init(from decoder: Decoder) throws {
            var list = try decoder.unkeyedContainer()
            name = try list.decode(String.self)
            across = try list.decode(Double.self)
            down = try list.decode(Double.self)
        }
    }
    struct Drawn: Decodable {
        let name: String
        let aspect: Double

        init(from decoder: Decoder) throws {
            var list = try decoder.unkeyedContainer()
            name = try list.decode(String.self)
            aspect = try list.decode(Double.self)
        }
    }
    struct Panel: Decodable {
        let id: String
        let x, y, w, h: Double

        init(from decoder: Decoder) throws {
            var list = try decoder.unkeyedContainer()
            id = try list.decode(String.self)
            x = try list.decode(Double.self)
            y = try list.decode(Double.self)
            w = try list.decode(Double.self)
            h = try list.decode(Double.self)
        }
    }

    /// Read one by one and without a word of protest: they are no part of the picture.
    struct Lines: Decodable {
        struct Item: Decodable {
            let id: String?
            let box: [Double]

            init(from decoder: Decoder) {
                guard var list = try? decoder.unkeyedContainer(), let id = try? list.decode(String.self) else {
                    (id, box) = (nil, [])
                    return
                }
                var box: [Double] = []
                while !list.isAtEnd, box.count < 5, let number = try? list.decode(Double.self) { box.append(number) }
                (self.id, self.box) = (id, list.isAtEnd ? box : [])
            }
        }

        let items: [Item]

        init(from decoder: Decoder) {
            items = (try? [Item](from: decoder)) ?? []
        }
    }

    let v: Int
    let w, h: Double?
    let list: RawList?
    let lines: Lines?
    // Of a whole page only.
    let cannot: String?
    let pictures: [Picture]?
    let drawn: Drawn?
    let panels: [Panel]?

    init(_ data: Data) throws {
        guard data.count <= LetterDrawing.Limits.bytes else { throw LetterDrawing.Refusal.tooMuch }
        do {
            self = try JSONDecoder().decode(Sheet.self, from: data)
        } catch {
            throw error as? LetterDrawing.Refusal ?? LetterDrawing.Refusal.notUnderstood
        }
        guard v == 1 else { throw LetterDrawing.Refusal.notUnderstood }
    }
}

/// Counts how deep it is before reading on: a sheet inside a sheet inside a sheet must not use up the stack.
private struct RawList: Decodable {
    let items: [Raw]

    init(from decoder: Decoder) throws {
        // Each layer adds two names to the way here: "list" and its place in the list around it.
        guard decoder.codingPath.count <= 1 + 2 * LetterDrawing.Limits.layers else { throw LetterDrawing.Refusal.tooMuch }
        items = try [Raw](from: decoder)
    }
}

private struct Raw: Decodable {
    struct Clip: Decodable {
        let m: [Double]?
        let p: [Double]
    }
    struct Gradient: Decodable {
        let x1, y1, x2, y2: Double
        let stops: [[Double]]
    }

    let k: String
    let m: [Double]?
    let clip: [Clip]?
    let c: [Double]?
    let g: Gradient?
    let a: Double?
    let p: [Double]?
    let w: Double?
    let h: Double?
    let join, cap: String?
    let dash: [Double]?
    let t, font: String?
    let size: Double?
    let weight: Int?
    let italic, rtl: Bool?
    let x, y, at, gap: Double?
    let n: String?
    let s: [Double]?
    let even: Bool?
    let b: String?
    let list: RawList?
}

/// Turns what the engine wrote into commands, counting as it goes.
private struct Reader {
    private typealias Limits = LetterDrawing.Limits
    /// The names a picture may have here.
    let pictures: Set<String>
    private var commandCount = 0
    private var numberCount = 0

    init(pictures: Set<String>) {
        self.pictures = pictures
    }

    mutating func commands(_ list: [Raw]) throws -> [LetterCommand] {
        commandCount += list.count
        guard commandCount <= Limits.commands else { throw LetterDrawing.Refusal.tooMuch }
        return try list.compactMap { raw in
            guard let action = try action(raw) else { return nil }
            guard (raw.clip ?? []).count <= Limits.clips else { throw LetterDrawing.Refusal.tooMuch }
            let clips = try (raw.clip ?? []).map { LetterClip(path: try path($0.p), matrix: try matrix($0.m)) }
            return LetterCommand(action: action, matrix: try matrix(raw.m), clips: clips, blend: try blend(raw))
        }
    }

    /// nil for a line without width, which a canvas leaves out and Core Graphics would draw.
    private mutating func action(_ raw: Raw) throws -> LetterCommand.Action? {
        switch raw.k {
        case "fill":
            var path = try path(raw.p)
            path.isEvenOdd = raw.even ?? false
            return .fill(path, try paint(raw))
        case "picture": return .picture(try picture(raw))
        case "stroke":
            guard let pen = try pen(raw) else { return nil }
            return .stroke(try path(raw.p), try paint(raw), pen)
        case "text": return .text(try text(raw), try paint(raw))
        case "outline":
            guard let pen = try pen(raw) else { return nil }
            return .outline(try text(raw), try paint(raw), pen)
        case "cut": return .cut(try path(raw.p))
        case "layer":
            let frame = LetterFrame(x: try distance(raw.x), y: try distance(raw.y),
                                    width: try distance(raw.w), height: try distance(raw.h))
            guard frame.width >= 0, frame.height >= 0, raw.m == nil, let list = raw.list else { throw notUnderstood }
            return .layer(frame, opacity: try part(raw.a), try commands(list.items))
        default: throw notUnderstood
        }
    }

    private var notUnderstood: LetterDrawing.Refusal { .notUnderstood }

    /// Words and cuts are never mixed with what is under them, so one that asks for it is a mistake.
    private func blend(_ raw: Raw) throws -> LetterCommand.Blend {
        guard let name = raw.b else { return .normal }
        guard ["fill", "stroke", "picture", "layer"].contains(raw.k), let blend = LetterCommand.Blend(rawValue: name),
              blend != .normal else { throw notUnderstood }
        return blend
    }

    private func picture(_ raw: Raw) throws -> LetterPicture {
        let frame = LetterFrame(x: try distance(raw.x), y: try distance(raw.y),
                                width: try distance(raw.w), height: try distance(raw.h))
        // The engine rounds, so a part that ends at the edge may end a hair beyond it.
        guard let name = raw.n, pictures.contains(name), frame.width > 0, frame.height > 0,
              let part = raw.s, part.count == 4, part[0] >= 0, part[1] >= 0, part[2] > 0, part[3] > 0,
              part[0] + part[2] <= 1.00001, part[1] + part[3] <= 1.00001 else { throw notUnderstood }
        return LetterPicture(name: name, part: LetterFrame(x: part[0], y: part[1], width: part[2], height: part[3]),
                             frame: frame, opacity: try self.part(raw.a ?? 1))
    }

    private func distance(_ value: Double?) throws -> Double {
        guard let value, value.magnitude <= Limits.distance else { throw notUnderstood }
        return value
    }

    private func part(_ value: Double?) throws -> Double {
        guard let value, (0...1).contains(value) else { throw notUnderstood }
        return value
    }

    private func matrix(_ values: [Double]?) throws -> LetterMatrix {
        guard let values else { return .identity }
        guard values.count == 6, values.allSatisfy({ $0.magnitude <= Limits.distance }) else { throw notUnderstood }
        return LetterMatrix(a: values[0], b: values[1], c: values[2], d: values[3], tx: values[4], ty: values[5])
    }

    private mutating func path(_ numbers: [Double]?) throws -> LetterPath {
        guard let numbers else { throw notUnderstood }
        numberCount += numbers.count
        guard numberCount <= Limits.pathNumbers else { throw LetterDrawing.Refusal.tooMuch }
        guard numbers.allSatisfy({ $0.magnitude <= Limits.distance }) else { throw notUnderstood }
        var steps: [LetterPath.Step] = []
        var index = 0
        while index < numbers.count {
            // A path starts by going somewhere.
            guard let length = Self.length(ofStep: numbers[index]), index + length <= numbers.count,
                  index > 0 || numbers[index] == 0 else { throw notUnderstood }
            let points = stride(from: index + 1, to: index + length, by: 2).map {
                LetterPoint(x: numbers[$0], y: numbers[$0 + 1])
            }
            switch numbers[index] {
            case 0: steps.append(.move(points[0]))
            case 1: steps.append(.line(points[0]))
            case 2: steps.append(.quad(points[0], to: points[1]))
            case 3: steps.append(.curve(points[0], points[1], to: points[2]))
            default: steps.append(.close)
            }
            index += length
        }
        return LetterPath(steps: steps)
    }

    /// How many numbers a step takes, its own among them.
    private static func length(ofStep kind: Double) -> Int? {
        switch kind {
        case 0, 1: return 3
        case 2: return 5
        case 3: return 7
        case 4: return 1
        default: return nil
        }
    }

    private func colour(_ values: some Collection<Double>) throws -> LetterColour {
        let values = Array(values)
        guard values.count == 4, values.prefix(3).allSatisfy({ (0...255).contains($0) }) else { throw notUnderstood }
        return LetterColour(red: values[0] / 255, green: values[1] / 255, blue: values[2] / 255, opacity: try part(values[3]))
    }

    private func paint(_ raw: Raw) throws -> LetterPaint {
        if let values = raw.c, raw.g == nil { return .colour(try colour(values)) }
        guard let gradient = raw.g, raw.c == nil, !gradient.stops.isEmpty else { throw notUnderstood }
        guard gradient.stops.count <= Limits.stops else { throw LetterDrawing.Refusal.tooMuch }
        let stops = try gradient.stops.map { LetterPaint.Stop(place: try part($0.first), colour: try colour($0.dropFirst())) }
        // A canvas puts them in order, and keeps two at one place as they came.
        let ordered = stops.enumerated().sorted { ($0.element.place, $0.offset) < ($1.element.place, $1.offset) }.map(\.element)
        return .gradient(from: LetterPoint(x: try distance(gradient.x1), y: try distance(gradient.y1)),
                         to: LetterPoint(x: try distance(gradient.x2), y: try distance(gradient.y2)),
                         stops: ordered, opacity: try part(raw.a ?? 1))
    }

    private func pen(_ raw: Raw) throws -> LetterPen? {
        let dash = raw.dash ?? []
        guard let join = raw.join.flatMap(LetterPen.Join.init(rawValue:)), let cap = LetterPen.Cap(rawValue: raw.cap ?? "butt"),
              dash.count <= Limits.dashes, dash.allSatisfy({ (0...Limits.distance).contains($0) }) else { throw notUnderstood }
        let width = try distance(raw.w)
        guard width > 0 else { return nil }
        // Gaps and dashes of no length at all are a solid line.
        return LetterPen(width: width, join: join, cap: cap, dash: dash.contains { $0 > 0 } ? dash : [])
    }

    private func text(_ raw: Raw) throws -> LetterText {
        guard let words = raw.t, let family = raw.font, !family.isEmpty, family.count <= 100,
              let size = raw.size, size > 0, size <= 2_000,
              let weight = raw.weight, (1...1_000).contains(weight) else { throw notUnderstood }
        guard words.utf16.count <= Limits.textLength else { throw LetterDrawing.Refusal.tooMuch }
        return LetterText(words: words, family: family, weight: weight, isItalic: raw.italic ?? false, size: size,
                          origin: LetterPoint(x: try distance(raw.x), y: try distance(raw.y)), anchor: try part(raw.at),
                          isRightToLeft: raw.rtl ?? false, gap: try distance(raw.gap ?? 0))
    }
}
