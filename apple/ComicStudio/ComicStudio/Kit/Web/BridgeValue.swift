import Foundation

/// A plain JSON value, as the Studio bridge carries them (docs/ios/README.md § 3.1). Reading a message through this type
/// keeps true and 1 apart, which `Any` casts do not, and refuses anything that is not JSON.
public enum BridgeValue: Sendable, Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([BridgeValue])
    case object([String: BridgeValue])

    /// The most a message from the page may weigh. Its requests are small; only the app's replies carry pictures.
    static let largestMessage = 64 * 1024

    /// The fields of a message as WebKit hands it over, or nil when it is not a JSON object or is too large.
    static func fields(of body: Any) -> [String: BridgeValue]? {
        guard let object = body as? [String: Any], JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object), data.count <= largestMessage,
              let value = try? JSONDecoder().decode(BridgeValue.self, from: data),
              case .object(let fields) = value else { return nil }
        return fields
    }

    /// The value as Foundation objects, the only ones WebKit accepts in a reply.
    public var foundation: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let value): return value
        case .number(let value): return value
        case .string(let value): return value
        case .array(let values): return values.map(\.foundation)
        case .object(let fields): return fields.mapValues(\.foundation)
        }
    }

    var text: String? {
        if case .string(let value) = self { return value }
        return nil
    }

    var flag: Bool? {
        if case .bool(let value) = self { return value }
        return nil
    }

    /// A whole number inside `range`; nil for a fraction or anything outside it.
    func whole(in range: ClosedRange<Int>) -> Int? {
        guard case .number(let value) = self, value.rounded() == value,
              value >= Double(range.lowerBound), value <= Double(range.upperBound) else { return nil }
        return Int(value)
    }

    /// A list of strings with at most `limit` entries; nil when anything else is in it.
    func texts(atMost limit: Int) -> [String]? {
        guard case .array(let values) = self, values.count <= limit else { return nil }
        let texts = values.compactMap(\.text)
        return texts.count == values.count ? texts : nil
    }
}

extension BridgeValue: Decodable {
    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([BridgeValue].self) {
            self = .array(value)
        } else {
            self = .object(try container.decode([String: BridgeValue].self))
        }
    }
}

extension String {
    /// Whether the whole string matches `pattern` (a trailing line break is part of the string, unlike with `$`).
    func isWhole(_ pattern: String) -> Bool {
        range(of: "\\A(?:" + pattern + ")\\z", options: .regularExpression) != nil
    }
}
