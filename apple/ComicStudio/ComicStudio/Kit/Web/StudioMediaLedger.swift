import Foundation

/// The photos handed to the Studio that it has not said it stored (EXPERIENCE.md § 6.7). The app keeps its copy until
/// `media.ack`, so a page that ends mid-way can be offered them again; a day later they go by themselves.
public struct StudioMediaLedger: Sendable, Equatable {
    public struct Item: Codable, Sendable, Equatable, Identifiable {
        /// The `id` on the delivered file, and the name of the app's copy.
        public let id: String
        public let name: String
        public let heldSince: Date

        public init(id: String, name: String, heldSince: Date) {
            self.id = id
            self.name = name
            self.heldSince = heldSince
        }
    }

    public static let lifetime: TimeInterval = 24 * 60 * 60
    /// The most a hello reports, and so the most worth keeping.
    public static let most = 100

    /// Oldest first.
    public private(set) var items: [Item]
    /// Items the page on screen already has.
    private var handed: Set<String> = []

    public init(items: [Item] = []) {
        self.items = items.filter { StudioBridgeToken.isValid($0.id) }
    }

    /// A page said hello: it has none of them yet.
    public mutating func pageStarted() {
        handed = []
    }

    /// Keeps a photo that is being handed to the page now. Answers the ids whose copies go to make room.
    public mutating func handOver(_ item: Item) -> [String] {
        items.append(item)
        handed.insert(item.id)
        let extra = items.prefix(max(0, items.count - Self.most)).map(\.id)
        return drop(extra)
    }

    /// The held photos this page does not have yet, at most `max`; they count as handed over from now on.
    public mutating func takePending(max: Int) -> [Item] {
        let next = Array(items.filter { !handed.contains($0.id) }.prefix(Swift.max(0, max)))
        handed.formUnion(next.map(\.id))
        return next
    }

    public var pendingCount: Int {
        items.filter { !handed.contains($0.id) }.count
    }

    /// The Studio no longer needs the app's copy. Answers the ids whose copies go.
    public mutating func acknowledge(_ id: String) -> [String] {
        drop([id])
    }

    /// Photos held for more than a day (or, after a clock change, since the future). Answers the ids whose copies go.
    public mutating func expire(at now: Date) -> [String] {
        drop(items.filter { !(0..<Self.lifetime).contains(now.timeIntervalSince($0.heldSince)) }.map(\.id))
    }

    private mutating func drop(_ ids: [String]) -> [String] {
        let gone = Set(ids)
        let dropped = items.filter { gone.contains($0.id) }.map(\.id)
        items.removeAll { gone.contains($0.id) }
        handed.subtract(gone)
        return dropped
    }
}

/// One photo in a `media.pick` answer.
public struct StudioMediaFile: Sendable, Equatable {
    /// The largest photo the Studio takes, decoded.
    public static let largest = 15 * 1024 * 1024

    let fields: [String: BridgeValue]

    /// A JPEG, with the ledger's id when the page can acknowledge it.
    public init(jpeg: Data, name: String, id: String?) {
        var fields: [String: BridgeValue] = [
            "name": .string(name), "type": .string("image/jpeg"), "data": .string(jpeg.base64EncodedString())
        ]
        if let id { fields["id"] = .string(id) }
        self.fields = fields
    }

    private init(fields: [String: BridgeValue]) {
        self.fields = fields
    }

    /// A photo that could not be opened. The Studio refuses it by its type and says so in its own words, so a photo
    /// never goes missing without a line.
    public static func unreadable(name: String) -> StudioMediaFile {
        StudioMediaFile(fields: [
            "name": .string(name), "type": .string("application/octet-stream"), "data": .string("")
        ])
    }

    public static func answer(_ files: [StudioMediaFile]) -> StudioBridgeAnswer {
        guard !files.isEmpty else { return .cancelled }
        return StudioBridgeAnswer(.success, fields: ["files": .array(files.map { .object($0.fields) })])
    }

    /// A plain file name for the photo at `index`: the picker's own without its extension, or "Photo 1".
    public static func name(from suggested: String?, index: Int) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " _-()"))
        let stem = ((suggested ?? "") as NSString).deletingPathExtension
        let plain = String(String.UnicodeScalarView(stem.unicodeScalars.filter(allowed.contains)))
            .trimmingCharacters(in: .whitespaces)
        return (plain.isEmpty ? "Photo \(index + 1)" : String(plain.prefix(70))) + ".jpg"
    }
}
