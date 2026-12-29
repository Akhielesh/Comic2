import Foundation

/// Where a comic stands, from the small summary the Studio saves with it: counts and keys only. The rules and the words
/// are the web's (`shared/comic/stage.ts`), so a comic reads the same in the app and in the Studio. A summary that does
/// not hold together reads as none, and the card then says "Open to see" rather than a wrong stage.
public struct ComicStage: Codable, Sendable, Equatable {
    public enum Step: String, Codable, Sendable, CaseIterable {
        case story, style, plan, draw, publish
    }

    public let stage: Step
    public let done: [Step]
    public let pages: Int
    public let planned: Int
    public let drawn: Int
    /// Drawn pages whose picture matches their script.
    public let current: Int
    public let outOfDate: Int
    public let drawing: Int
    public let withheld: Int
    public let failed: Int
    public let redrawing: Int
    public let redrawFailed: Int
    public let looks: Int
    public let paused: Bool
    /// The Studio's key for what comes next; one this version does not know changes no words.
    public let next: String

    private enum CodingKeys: String, CodingKey {
        case v, stage, done, pages, planned, drawn, current, outOfDate, drawing, withheld, failed, redrawing
        case redrawFailed, looks, paused, next
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        func count(_ key: CodingKeys) throws -> Int {
            let value = try values.decode(Int.self, forKey: key)
            guard (0...10_000).contains(value) else { throw Self.unreadable(decoder) }
            return value
        }
        func laterCount(_ key: CodingKeys) throws -> Int {
            values.contains(key) ? try count(key) : 0
        }
        guard try values.decode(Int.self, forKey: .v) == 1 else { throw Self.unreadable(decoder) }
        stage = try values.decode(Step.self, forKey: .stage)
        done = try values.decode([Step].self, forKey: .done)
        pages = try count(.pages)
        planned = try count(.planned)
        drawn = try count(.drawn)
        current = try count(.current)
        outOfDate = try count(.outOfDate)
        drawing = try count(.drawing)
        withheld = try count(.withheld)
        failed = try count(.failed)
        redrawing = try laterCount(.redrawing)
        redrawFailed = try laterCount(.redrawFailed)
        looks = try count(.looks)
        paused = try values.decode(Bool.self, forKey: .paused)
        next = try values.decode(String.self, forKey: .next)
        guard holdsTogether else { throw Self.unreadable(decoder) }
    }

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(1, forKey: .v)
        try values.encode(stage, forKey: .stage)
        try values.encode(done, forKey: .done)
        try values.encode(pages, forKey: .pages)
        try values.encode(planned, forKey: .planned)
        try values.encode(drawn, forKey: .drawn)
        try values.encode(current, forKey: .current)
        try values.encode(outOfDate, forKey: .outOfDate)
        try values.encode(drawing, forKey: .drawing)
        try values.encode(withheld, forKey: .withheld)
        try values.encode(failed, forKey: .failed)
        try values.encode(redrawing, forKey: .redrawing)
        try values.encode(redrawFailed, forKey: .redrawFailed)
        try values.encode(looks, forKey: .looks)
        try values.encode(paused, forKey: .paused)
        try values.encode(next, forKey: .next)
    }

    private static func unreadable(_ decoder: Decoder) -> DecodingError {
        .dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "The stage does not hold together."))
    }

    /// The counts and the finished steps must agree with each other and with the current step.
    private var holdsTogether: Bool {
        let finished = Set(done)
        guard finished.count == done.count,
              planned <= pages, drawn + drawing + withheld + failed <= pages,
              current + outOfDate + redrawing + redrawFailed <= drawn,
              finished.contains(.draw) == (pages > 0 && drawn == pages),
              !finished.contains(.plan) || (pages > 0 && planned == pages),
              finished.contains(.story) || pages == 0,
              finished.contains(.style) || drawn == 0,
              !(paused && finished.contains(.publish)) else { return false }
        return stage == (Step.allCases.first { !finished.contains($0) } ?? .publish)
    }

    public var isPublished: Bool { Set(done).count == Step.allCases.count }

    /// How one of the five steps stands.
    public enum Mark: Sendable, Equatable {
        case done, current, ahead
    }

    /// The five steps in order, for the marks before the word.
    public var marks: [Mark] {
        Step.allCases.map { done.contains($0) ? .done : $0 == stage ? .current : .ahead }
    }

    /// "Drawing", "Ready to publish", "Published".
    public var word: String {
        if isPublished { return "Published" }
        switch stage {
        case .story: return "Story"
        case .style: return "Style"
        case .plan: return "Planning"
        case .draw: return "Drawing"
        case .publish: return paused ? "Publishing paused" : "Ready to publish"
        }
    }

    /// "6 of 12 pages drawn", "No story yet".
    public var progress: String {
        if next == "follow_planning" { return "The Director is planning" }
        if stage == .story || stage == .style {
            switch next {
            case "add_photos": return "No photos yet"
            case "read_book": return "Not read yet"
            case "check_words": return "Words to check"
            case "see_cast": return "Words checked"
            default: break
            }
        }
        switch stage {
        case .story:
            return "No story yet"
        case .style:
            return looks > 0 ? Self.plural(looks, "look") + " to compare" : "Not chosen yet"
        case .plan:
            if pages == 0 { return "No pages planned yet" }
            return planned < pages ? "\(planned) of \(Self.plural(pages, "page")) planned"
                : Self.plural(pages, "page") + " planned"
        case .draw, .publish:
            var words = [Self.pagesDrawn(current, of: pages)]
            if outOfDate > 0 { words.append("\(outOfDate) out of date") }
            if redrawing > 0 { words.append("\(redrawing) redrawing") }
            if redrawFailed > 0 { words.append("\(redrawFailed) \(redrawFailed == 1 ? "redraw" : "redraws") failed") }
            return words.joined(separator: " · ")
        }
    }

    /// Whether pages are being drawn, or drawn again, rather than written or planned.
    var isDrawing: Bool { stage == .draw || drawing > 0 || redrawing > 0 }

    /// Pages with a picture on its way, a first one or a new one.
    var waiting: Int { drawing + redrawing }

    /// The progress while the Studio is at work, with the pages on their way: "2 of 4 pages drawn, 1 being drawn". The
    /// pages being drawn again are in the progress already.
    var progressNow: String {
        guard drawing > 0, stage == .draw || stage == .publish, next != "follow_planning" else { return progress }
        return progress + ", \(drawing) being drawn"
    }

    static func pagesDrawn(_ drawn: Int, of pages: Int) -> String {
        guard drawn >= pages else { return "\(drawn) of \(plural(pages, "page")) drawn" }
        return pages == 1 ? "1 page drawn" : "All \(pages) pages drawn"
    }

    static func plural(_ count: Int, _ word: String) -> String {
        "\(count) \(word)\(count == 1 ? "" : "s")"
    }
}
