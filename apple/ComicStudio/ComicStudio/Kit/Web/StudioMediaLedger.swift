import Foundation

/// The pictures the app holds for the Studio (EXPERIENCE.md § 6.7): the photos it was handed and has not said it stored,
/// and the rest of a scan there was no room for. The app keeps its copy of a photo until `media.ack`, so a page that ends
/// mid-way can be offered it again. The rest of a scan is offered to the person only, never to the page: it would land in
/// whatever comic is open then. A day later both go by themselves.
public struct StudioMediaLedger: Sendable, Equatable {
    public struct Item: Codable, Sendable, Equatable, Identifiable {
        /// The `id` on the delivered file, and the name of the app's copy.
        public let id: String
        public let name: String
        public let heldSince: Date
        /// The document camera made it: the page alone, already flat. Nil in a list saved before this was known.
        public let isScan: Bool?

        public init(id: String, name: String, heldSince: Date, isScan: Bool = false) {
            self.id = id
            self.name = name
            self.heldSince = heldSince
            self.isScan = isScan
        }
    }

    public static let lifetime: TimeInterval = 24 * 60 * 60
    /// The most a hello reports, and so the most worth keeping; as many pages of a scan are kept beside them.
    public static let most = 100

    /// The photos handed over, oldest first.
    public private(set) var items: [Item]
    /// The rest of the last scan, in its order.
    public private(set) var rest: [Item] = []
    /// The person who scanned it.
    public private(set) var restOwner: String?
    /// Items the page on screen already has.
    private var handed: Set<String> = []

    public init(items: [Item] = []) {
        self.items = items.filter { StudioBridgeToken.isValid($0.id) }
    }

    /// A page said hello: it has none of them yet.
    public mutating func pageStarted() {
        handed = []
    }

    /// Keeps a photo that is being handed to the page now, also a page of the rest. Answers the ids whose copies go to
    /// make room.
    public mutating func handOver(_ item: Item) -> [String] {
        rest.removeAll { $0.id == item.id }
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

    /// What a page is told is waiting for it: never the rest of a scan.
    public var pendingCount: Int {
        items.filter { !handed.contains($0.id) }.count
    }

    /// Keeps the rest of a scan for `person`, in place of an earlier one. Answers the ids whose copies go.
    public mutating func keepRest(_ pages: [Item], of person: String) -> [String] {
        let kept = pages.filter { StudioBridgeToken.isValid($0.id) }.prefix(Self.most)
        let gone = (rest + pages).filter { item in !kept.contains { $0.id == item.id } }.map(\.id)
        rest = Array(kept)
        restOwner = rest.isEmpty ? nil : person
        return gone
    }

    /// The rest of a scan that `person` can still add; nobody else's.
    public func rest(for person: String?) -> [Item] {
        person != nil && person == restOwner ? rest : []
    }

    /// Somebody else uses the app now: the rest of the last person's scan goes. Answers the ids whose copies go.
    public mutating func isUsed(by person: String) -> [String] {
        person == restOwner ? [] : drop(rest.map(\.id))
    }

    /// The Studio, or the person, no longer needs the app's copy. Answers the ids whose copies go.
    public mutating func acknowledge(_ id: String) -> [String] {
        drop([id])
    }

    /// Pictures held for more than a day (or, after a clock change, since the future). Answers the ids whose copies go.
    public mutating func expire(at now: Date) -> [String] {
        drop((items + rest).filter { !(0..<Self.lifetime).contains(now.timeIntervalSince($0.heldSince)) }.map(\.id))
    }

    private mutating func drop(_ ids: [String]) -> [String] {
        let gone = Set(ids)
        let dropped = (items + rest).filter { gone.contains($0.id) }.map(\.id)
        items.removeAll { gone.contains($0.id) }
        rest.removeAll { gone.contains($0.id) }
        if rest.isEmpty { restOwner = nil }
        handed.subtract(gone)
        return dropped
    }
}

/// The list beside the app's copies.
extension StudioMediaLedger {
    private struct Saved: Codable {
        let items: [Item]
        let rest: [Item]
        let restOwner: String?
    }

    public var saved: Data? {
        try? JSONEncoder().encode(Saved(items: items, rest: rest, restOwner: restOwner))
    }

    /// As it was saved. The version before kept the photos alone, as a plain list; what cannot be read holds nothing.
    public init(saved: Data) {
        let decoder = JSONDecoder()
        guard let list = try? decoder.decode(Saved.self, from: saved) else {
            self.init(items: (try? decoder.decode([Item].self, from: saved)) ?? [])
            return
        }
        self.init(items: list.items)
        if let owner = list.restOwner { _ = keepRest(list.rest, of: owner) }
    }

    /// The files in the folder that belong to nothing in the list: a picture written just before the app ended.
    public func strays(among ids: [String]) -> [String] {
        let known = Set((items + rest).map(\.id))
        return ids.filter { !known.contains($0) }
    }
}

/// One photo in a `media.pick` answer.
public struct StudioMediaFile: Sendable, Equatable {
    /// The largest photo the Studio takes, decoded.
    public static let largest = 15 * 1024 * 1024

    let fields: [String: BridgeValue]

    /// A JPEG, with the ledger's id when the page can acknowledge it. A scanned page says so: the book need not look for
    /// its corners, or take its edges for words that run off the photo.
    public init(jpeg: Data, name: String, id: String?, isScan: Bool = false) {
        var fields: [String: BridgeValue] = [
            "name": .string(name), "type": .string("image/jpeg"), "data": .string(jpeg.base64EncodedString())
        ]
        if let id { fields["id"] = .string(id) }
        if isScan { fields["scan"] = .bool(true) }
        self.fields = fields
    }

    /// A picture the app holds, with its copy.
    public init(jpeg: Data, item: StudioMediaLedger.Item) {
        self.init(jpeg: jpeg, name: item.name, id: item.id, isScan: item.isScan == true)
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
