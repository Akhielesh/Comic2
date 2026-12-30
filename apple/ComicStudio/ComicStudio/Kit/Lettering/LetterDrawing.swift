import Foundation

/// One page's letters, ready to paint: balloons, tails, caption boxes and words as the lettering engine wrote them down
/// (lettering/recorder.ts says what each field is). The sheet is `width` by `height` in its own unit, y down, and the
/// commands are painted in order.
///
/// The engine ran a document that came from the network. So everything is checked before anything is painted, and a
/// drawing with one thing wrong is not painted at all: a page never shows half of its words.
public struct LetterDrawing: Equatable, Sendable {
    public let width: Double
    public let height: Double
    public let commands: [LetterCommand]

    public init(width: Double, height: Double, commands: [LetterCommand]) {
        self.width = width
        self.height = height
        self.commands = commands
    }

    public enum Refusal: Error, Equatable { case tooMuch, notUnderstood }

    /// Far more than any page needs: the fullest one so far is 47 KB with 580 commands.
    public enum Limits {
        public static let bytes = 4 * 1024 * 1024
        public static let commands = 20_000
        public static let pathNumbers = 400_000
        public static let textLength = 4_000
        public static let layers = 4
        static let clips = 8
        static let stops = 16
        static let dashes = 16
        /// A sheet is 1000 wide. Beyond this a number is a mistake, and Core Graphics loses its precision.
        static let distance = 100_000.0
    }

    public init(_ data: Data) throws {
        guard data.count <= Limits.bytes else { throw Refusal.tooMuch }
        let sheet: Sheet
        do {
            sheet = try JSONDecoder().decode(Sheet.self, from: data)
        } catch {
            throw error as? Refusal ?? Refusal.notUnderstood
        }
        guard sheet.v == 1, (1...10_000).contains(sheet.w), (1...100_000).contains(sheet.h) else {
            throw Refusal.notUnderstood
        }
        var reader = Reader()
        width = sheet.w
        height = sheet.h
        commands = try reader.commands(sheet.list.items)
    }
}

/// One thing to paint, from a clean state: `matrix` leads from its own space to the sheet's, and nothing outside any of
/// `clips` is touched.
public struct LetterCommand: Equatable, Sendable {
    public indirect enum Action: Equatable, Sendable {
        case fill(LetterPath, LetterPaint)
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

    public init(words: String, family: String, weight: Int, isItalic: Bool, size: Double,
                origin: LetterPoint = LetterPoint(x: 0, y: 0), anchor: Double = 0, isRightToLeft: Bool = false) {
        self.words = words
        self.family = family
        self.weight = weight
        self.isItalic = isItalic
        self.size = size
        self.origin = origin
        self.anchor = anchor
        self.isRightToLeft = isRightToLeft
    }
}

// What the engine writes, before it is checked.

private struct Sheet: Decodable {
    let v: Int
    let w, h: Double
    let list: RawList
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
    let x, y, at: Double?
    let list: RawList?
}

/// Turns what the engine wrote into commands, counting as it goes.
private struct Reader {
    private typealias Limits = LetterDrawing.Limits
    private var commandCount = 0
    private var numberCount = 0

    mutating func commands(_ list: [Raw]) throws -> [LetterCommand] {
        commandCount += list.count
        guard commandCount <= Limits.commands else { throw LetterDrawing.Refusal.tooMuch }
        return try list.compactMap { raw in
            guard let action = try action(raw) else { return nil }
            guard (raw.clip ?? []).count <= Limits.clips else { throw LetterDrawing.Refusal.tooMuch }
            let clips = try (raw.clip ?? []).map { LetterClip(path: try path($0.p), matrix: try matrix($0.m)) }
            return LetterCommand(action: action, matrix: try matrix(raw.m), clips: clips)
        }
    }

    /// nil for a line without width, which a canvas leaves out and Core Graphics would draw.
    private mutating func action(_ raw: Raw) throws -> LetterCommand.Action? {
        switch raw.k {
        case "fill": return .fill(try path(raw.p), try paint(raw))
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
                          isRightToLeft: raw.rtl ?? false)
    }
}
