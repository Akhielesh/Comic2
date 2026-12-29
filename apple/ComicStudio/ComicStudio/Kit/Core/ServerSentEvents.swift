import Foundation

/// One event of a `text/event-stream` answer: what it is called, and its data lines joined.
public struct ServerSentEvent: Sendable, Equatable {
    public let name: String
    public let data: Data

    public init(name: String, data: Data) {
        self.name = name
        self.data = data
    }
}

/// Reads server-sent events from an answer that arrives in pieces (the WHATWG HTML standard, § 9.2). It works on bytes,
/// so a piece may end anywhere: inside a line, a character, or a CR and its LF. Comments (the server's keep-alive), `id`
/// and `retry` say nothing here. An event the connection was cut in is never given.
public struct ServerSentEventParser: Sendable {
    /// Longer than any change the Studio sends. An event that goes past it is dropped whole and the stream goes on, so
    /// no answer can fill the memory.
    public static let longestEvent = 8 * 1_024 * 1_024

    private static let lf = UInt8(ascii: "\n")
    private static let cr = UInt8(ascii: "\r")
    private static let colon = UInt8(ascii: ":")
    private static let space = UInt8(ascii: " ")

    private let longest: Int
    private var line = Data()
    /// The line has a byte, kept or not.
    private var lineHasBegun = false
    private var isFirstLine = true
    /// The last byte was a CR: an LF now belongs to it.
    private var endedOnCR = false
    private var name: String?
    private var data: Data?
    private var isTooLong = false

    public init(longestEvent: Int = ServerSentEventParser.longestEvent) {
        longest = longestEvent
    }

    /// The events that this piece completes.
    public mutating func feed(_ piece: Data) -> [ServerSentEvent] {
        var events: [ServerSentEvent] = []
        var rest = piece[...]
        if endedOnCR, let first = rest.first {
            endedOnCR = false
            if first == Self.lf { rest = rest.dropFirst() }
        }
        while let end = rest.firstIndex(where: { $0 == Self.lf || $0 == Self.cr }) {
            keep(rest[..<end])
            if let event = endLine() { events.append(event) }
            var next = rest.index(after: end)
            if rest[end] == Self.cr {
                if next == rest.endIndex {
                    endedOnCR = true
                } else if rest[next] == Self.lf {
                    next = rest.index(after: next)
                }
            }
            rest = rest[next...]
        }
        keep(rest)
        return events
    }

    private mutating func keep(_ part: Data) {
        guard !part.isEmpty else { return }
        lineHasBegun = true
        guard !isTooLong else { return }
        if line.count + part.count + (data?.count ?? 0) > longest {
            isTooLong = true
            line = Data()
            data = nil
        } else {
            line.append(part)
        }
    }

    private mutating func endLine() -> ServerSentEvent? {
        var line = line
        let isBlank = !lineHasBegun
        self.line = Data()
        lineHasBegun = false
        if isFirstLine {
            isFirstLine = false
            if line.starts(with: [0xEF, 0xBB, 0xBF]) { line = Data(line.dropFirst(3)) }
        }
        if isBlank { return endEvent() }
        // Nothing more is read of an event that is too long, until the blank line that ends it.
        guard !isTooLong, let first = line.first, first != Self.colon else { return nil }
        let split = line.firstIndex(of: Self.colon)
        var value = split.map { line[line.index(after: $0)...] } ?? Data()[...]
        if value.first == Self.space { value = value.dropFirst() }
        switch String(decoding: line[..<(split ?? line.endIndex)], as: UTF8.self) {
        case "event":
            name = String(decoding: value, as: UTF8.self)
        case "data":
            if data == nil { data = Data(value) } else { data?.append(contentsOf: [Self.lf] + value) }
        default:
            break
        }
        return nil
    }

    private mutating func endEvent() -> ServerSentEvent? {
        defer {
            name = nil
            data = nil
            isTooLong = false
        }
        guard !isTooLong, let data, !data.isEmpty else { return nil }
        return ServerSentEvent(name: name.flatMap { $0.isEmpty ? nil : $0 } ?? "message", data: data)
    }
}
