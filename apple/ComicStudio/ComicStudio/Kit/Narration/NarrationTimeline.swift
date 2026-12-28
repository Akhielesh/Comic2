import Foundation

/// How long the book takes to read, in seconds at normal speed, for Now Playing's position. Lines not heard yet are
/// estimated from their words; a line's own length replaces its estimate once it is known.
public struct NarrationTimeline: Equatable, Sendable {
    private var lengths: [Double]
    private var known: [String: Double] = [:]
    private let ids: [String]

    public init(_ script: NarrationScript) {
        ids = script.lines.map(\.id)
        lengths = script.lines.map(Self.estimate)
    }

    /// The same measured lengths for a script whose lines moved (sound effects switched).
    public init(_ script: NarrationScript, keeping other: NarrationTimeline) {
        self.init(script)
        for (index, id) in ids.enumerated() {
            if let length = other.known[id] { measured(length, line: index) }
        }
    }

    public var total: Double { lengths.reduce(0, +) }

    public func start(of line: Int) -> Double {
        lengths.prefix(max(0, line)).reduce(0, +)
    }

    /// Where the reading is: a page with no words sits where its next line starts.
    public func position(at stop: NarrationScript.Stop, in script: NarrationScript, elapsed: Double) -> Double {
        switch stop {
        case .line(let index):
            let length = lengths.indices.contains(index) ? lengths[index] : 0
            return start(of: index) + min(max(0, elapsed), length)
        case .page:
            return script.line(after: stop).map(start(of:)) ?? total
        }
    }

    public mutating func measured(_ seconds: Double, line: Int) {
        guard lengths.indices.contains(line), seconds.isFinite, seconds > 0 else { return }
        lengths[line] = seconds
        known[ids[line]] = seconds
    }

    /// Speech runs at about 14 letters a second; scripts that write a syllable or a word per sign, at about 5.
    static func estimate(_ line: NarrationLine) -> Double {
        let dense = ["zh", "yue", "ja", "ko"].contains(line.language.lowercased().split(separator: "-").first.map(String.init) ?? "")
        return max(0.8, Double(line.text.count) / (dense ? 5 : 14))
    }
}
