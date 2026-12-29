import Foundation

/// A few things kept for a moment in case they are wanted again at once. It only remembers: whoever has it says what
/// time it is, and lets go of what is over (`expire`).
public struct BriefHold<Key: Hashable, Value> {
    private struct Entry {
        let key: Key
        var value: Value
        let ends: Date
    }

    private let limit: Int
    private let lifetime: TimeInterval
    /// The latest last.
    private var entries: [Entry] = []

    public init(limit: Int, lifetime: TimeInterval) {
        self.limit = max(1, limit)
        self.lifetime = lifetime
    }

    public var isEmpty: Bool { entries.isEmpty }
    public func values(now: Date) -> [Value] { entries.filter { $0.ends > now }.map(\.value) }
    /// When the next one is over.
    public var nextEnd: Date? { entries.map(\.ends).min() }

    public mutating func keep(_ value: Value, for key: Key, now: Date) {
        entries.removeAll { $0.key == key || $0.ends <= now }
        entries.append(Entry(key: key, value: value, ends: now.addingTimeInterval(lifetime)))
        if entries.count > limit { entries.removeFirst(entries.count - limit) }
    }

    public func value(for key: Key, now: Date) -> Value? {
        entries.first { $0.key == key && $0.ends > now }?.value
    }

    /// Changes what is held for `key`, which stays no longer for it.
    public mutating func change(_ key: Key, now: Date, _ change: (inout Value) -> Void) {
        guard let index = entries.firstIndex(where: { $0.key == key && $0.ends > now }) else { return }
        change(&entries[index].value)
    }

    public mutating func forget(_ key: Key) {
        entries.removeAll { $0.key == key }
    }

    public mutating func forgetAll() {
        entries = []
    }

    public mutating func expire(now: Date) {
        entries.removeAll { $0.ends <= now }
    }
}
