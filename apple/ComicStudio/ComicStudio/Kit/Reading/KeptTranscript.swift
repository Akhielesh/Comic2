import Foundation

/// Whether the transcript is open, as one window's reader keeps it (§ 2.8): a comic that comes back after the app was
/// ended comes back with it. At the accessibility text sizes the words are part of reading, so there it opens with every
/// comic, until the person closes it.
public struct KeptTranscript: Codable, Equatable, Sendable {
    private var comic: String?
    private var isOpen = false
    private var staysClosedAtLargeText = false

    public init() {}

    public init(stored: String) {
        self = (try? JSONDecoder().decode(Self.self, from: Data(stored.utf8))) ?? Self()
    }

    public var stored: String {
        (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }

    /// A comic opens; nil for one that leaves nothing behind. Says whether the transcript opens with it.
    public mutating func opens(_ comic: String?, atLargeText isLarge: Bool) -> Bool {
        let comesBack = comic != nil && comic == self.comic
        let opens = comesBack ? isOpen : isLarge && !staysClosedAtLargeText
        self.comic = comic
        isOpen = opens
        return opens
    }

    /// The person opened or closed it with `comic`.
    public mutating func turned(on: Bool, with comic: String?, atLargeText isLarge: Bool) {
        self.comic = comic
        isOpen = on
        if isLarge { staysClosedAtLargeText = !on }
    }

    /// The reader was closed, so the next comic starts afresh.
    public mutating func readerClosed() {
        comic = nil
        isOpen = false
    }
}
