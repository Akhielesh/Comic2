import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A non-success answer from the API. Three body shapes coexist (docs/ios/README.md § 2):
/// `{error: {message, code}}` on most routes, `{code?, message}` from the Apple and Google sign-in routes, and
/// `{ok: false, code, message}` from the hand-off. Callers branch on `status` and `code`, never on `message`.
public struct APIFailure: Error, Sendable, Equatable, CustomStringConvertible {
    public let status: Int
    public let code: String?
    /// The server's wording, for showing to the person where a screen's card allows it; never parsed.
    public let message: String?
    /// `Retry-After` in whole seconds when the header holds a non-negative number of seconds (an HTTP date is ignored).
    public let retryAfter: Int?

    public init(status: Int, code: String? = nil, message: String? = nil, retryAfter: Int? = nil) {
        self.status = status
        self.code = code
        self.message = message
        self.retryAfter = retryAfter
    }

    /// Reads any of the three shapes; a body in none of them (or empty, or not JSON) leaves `code` and `message` nil.
    public init(status: Int, body: Data, retryAfterHeader: String?) {
        let fields = Self.fields(in: body)
        self.init(status: status, code: fields.code, message: fields.message,
                  retryAfter: Self.retryAfterSeconds(retryAfterHeader))
    }

    public init(response: HTTPURLResponse, body: Data) {
        self.init(status: response.statusCode, body: body,
                  retryAfterHeader: Self.header("Retry-After", in: response))
    }

    public var outcome: RequestOutcome {
        RequestOutcome.classify(status: status, code: code, retryAfter: retryAfter)
    }

    /// Status and code only: the message may repeat what the person typed.
    public var description: String {
        "APIFailure(status: \(status), code: \(code ?? "none"))"
    }

    /// `Retry-After` as whole seconds: digits only, at most six of them; anything else is nil.
    public static func retryAfterSeconds(_ header: String?) -> Int? {
        guard let value = header?.trimmingCharacters(in: .whitespaces), !value.isEmpty, value.count <= 6,
              value.unicodeScalars.allSatisfy({ ("0"..."9").contains($0) }) else { return nil }
        return Int(value)
    }

    /// A header by name, ignoring case, the same on every platform.
    public static func header(_ name: String, in response: HTTPURLResponse) -> String? {
        for (key, value) in response.allHeaderFields {
            if let key = key as? String, key.caseInsensitiveCompare(name) == .orderedSame {
                return value as? String
            }
        }
        return nil
    }

    private struct Nested: Decodable {
        struct Inner: Decodable {
            let code: String?
            let message: String?
        }
        let error: Inner
    }

    private struct Flat: Decodable {
        let code: String?
        let message: String?
    }

    private static func fields(in body: Data) -> (code: String?, message: String?) {
        guard !body.isEmpty else { return (nil, nil) }
        let decoder = JSONDecoder()
        if let nested = try? decoder.decode(Nested.self, from: body) {
            return (nested.error.code, nested.error.message)
        }
        // `{code?, message}` and the hand-off's `{ok: false, code, message}` read the same way.
        if let flat = try? decoder.decode(Flat.self, from: body) {
            return (flat.code, flat.message)
        }
        return (nil, nil)
    }
}
