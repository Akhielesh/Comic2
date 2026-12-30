import Foundation

/// Every place the reader keeps on this device, for Clear reading history and for finding a comic again. A finished comic
/// has no page any more but still has its record, so both are looked for.
public struct ReadingHistory {
    private let defaults: UserDefaults

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    public var isEmpty: Bool { slugs.isEmpty && ClosedReadings(defaults: defaults).isEmpty }

    public func clear() {
        let places = ReadingPlaceStore(defaults: defaults)
        for slug in slugs { places.forget(slug) }
        ReadingKeeper(defaults: defaults).forget()
        ClosedReadings(defaults: defaults).forget()
    }

    public var slugs: Set<String> {
        let prefixes = [ReadingPlaceStore.pageKey(""), ReadingPlaceStore.recordKey("")]
        return Set(defaults.dictionaryRepresentation().keys.compactMap { key in
            prefixes.first { key.hasPrefix($0) }.map { String(key.dropFirst($0.count)) }
        })
    }
}
