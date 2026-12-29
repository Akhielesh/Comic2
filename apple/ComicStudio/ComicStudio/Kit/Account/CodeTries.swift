import Foundation

/// Which two-step codes go to the account service, and when. The sixth digit sends a code by itself, once. Digits the
/// service has refused are not sent again: they cannot work any more, and every try counts towards its limit. Digits it
/// never answered about, as when the connection dropped, can be sent again, but only by the person.
public struct CodeTries: Sendable, Equatable {
    private var sent: Set<String> = []
    private var refused: Set<String> = []
    private var latest: String?

    public init() {}

    /// Whether `code` goes as soon as it stands in the field, without the button.
    public func sendsByItself(_ code: String) -> Bool {
        SignInForm.isWholeCode(code) && !sent.contains(code)
    }

    /// Whether the service has already said no to `code`.
    public func isRefused(_ code: String) -> Bool { refused.contains(code) }

    public mutating func sending(_ code: String) {
        sent.insert(code)
        latest = code
    }

    /// The service said no to the code sent last.
    public mutating func wasRefused() {
        if let latest { refused.insert(latest) }
    }
}
