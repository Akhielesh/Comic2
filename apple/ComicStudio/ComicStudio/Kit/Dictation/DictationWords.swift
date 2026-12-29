import Foundation

/// The words of one take, as the recogniser hears them. Each of its results replaces the one before, and may still change
/// all of it. Some start over after a pause and leave out what came before, and a new recognition (another language,
/// another microphone) always does: those words are kept here, so nothing the person said is lost.
public struct DictationWords: Equatable, Sendable {
    /// What the page takes, counted as it counts: in UTF-16 units (`MAX_DICTATION` in services/appBridge.ts).
    public static let most = 4_000
    /// Results come quickly while someone speaks. After this long without one, other words are new words.
    static let pause = 0.8

    /// From recognitions that are over.
    private var before = ""
    /// What this recognition has let go of, and what it holds now.
    private var kept = ""
    private var current = ""
    private var heardAt = Date.distantPast
    private var utteranceEnded = false

    public init() {}

    public var isEmpty: Bool { text.isEmpty }

    /// Everything heard so far, on one line.
    public var text: String { Self.joined(before, Self.joined(kept, current)) }

    /// As much as the page takes is heard: more would be cut off.
    public var isFull: Bool { text.utf16.count >= Self.most }

    /// The recogniser's newest result. `endsUtterance`: it takes what it heard as said.
    public mutating func hear(_ result: String, at now: Date, endsUtterance: Bool = false) {
        let new = Self.oneLine(result)
        // An empty result takes nothing back.
        guard !new.isEmpty else { return }
        if holdsAgain(kept, in: new) {
            // The last result of all may be whole again.
            kept = ""
        } else if startsOver(new, at: now) {
            kept = Self.joined(kept, current)
        }
        current = new
        heardAt = now
        utteranceEnded = endsUtterance
    }

    /// The next result comes from a new recognition, which knows nothing of these words.
    public mutating func settle() {
        before = text
        kept = ""
        current = ""
        utteranceEnded = false
    }

    /// The words for the page: cut at the end of a word when there are more than it takes.
    public func handedOver(most: Int = Self.most) -> String {
        Self.cut(text, to: most)
    }

    private func holdsAgain(_ words: String, in new: String) -> Bool {
        let old = Self.units(of: words)
        guard !old.isEmpty else { return false }
        let start = Array(Self.units(of: new).prefix(old.count + 2))
        return Self.shared(old, start) * 5 >= old.count * 4
    }

    /// Whether a result has let go of the words before it, instead of adding to them or correcting them.
    private func startsOver(_ new: String, at now: Date) -> Bool {
        let before = Self.units(of: current)
        let after = Self.units(of: new)
        guard !before.isEmpty else { return false }
        let pauses = utteranceEnded || now.timeIntervalSince(heardAt) >= Self.pause
        let isAlike = Self.shared(before, after) * 2 >= before.count
        if before.count <= 3 {
            let letters = before.joined().map(String.init)
            let same = Self.shared(letters, after.joined().map(String.init))
            // "The fox", then "The" after a pause: the next sentence begins with a word this one has as well.
            if pauses, after.count < before.count, same * 3 < letters.count * 2 { return true }
            // One or two words are often heard anew as a whole ("Sheep", then "Ship."): then their letters are alike.
            if same * 2 >= letters.count { return false }
        }
        guard !isAlike else { return false }
        if pauses { return true }
        // A correction in the middle of speaking keeps about as many words.
        return before.count >= 4 && after.count * 2 < before.count
    }

    /// How many of `before` are still in `after`, wherever they are.
    private static func shared(_ before: [String], _ after: [String]) -> Int {
        var left: [String: Int] = [:]
        for unit in after { left[unit, default: 0] += 1 }
        var count = 0
        for unit in before {
            guard let copies = left[unit], copies > 0 else { continue }
            left[unit] = copies - 1
            count += 1
        }
        return count
    }

    // MARK: Text

    /// White space as the page folds it: runs of it, line breaks too, are one space.
    static func oneLine(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    static func joined(_ first: String, _ second: String) -> String {
        guard let end = first.last, let start = second.first else { return first + second }
        // Chinese, Japanese and Thai put no space between their words or sentences.
        let isClose = Self.isWrittenClose(end) && Self.isWrittenClose(start)
        return first + (isClose ? "" : " ") + second
    }

    static func cut(_ text: String, to most: Int) -> String {
        guard text.utf16.count > most else { return text }
        var end = text.startIndex
        var lastWordEnd: String.Index?
        var length = 0
        while end < text.endIndex {
            let character = text[end]
            length += character.utf16.count
            if character.isWhitespace { lastWordEnd = end }
            guard length <= most else { break }
            end = text.index(after: end)
        }
        // Without a space for a long way it is a script that has none, and any character may end it.
        if let lastWordEnd, text.distance(from: lastWordEnd, to: end) <= 100 { end = lastWordEnd }
        return oneLine(String(text[..<end]))
    }

    /// The words to compare two results by, without case and punctuation; one by one the characters of a script that has
    /// no spaces.
    private static func units(of text: String) -> [String] {
        var units: [String] = []
        var word = ""
        func endWord() {
            if !word.isEmpty { units.append(word) }
            word = ""
        }
        for character in text.lowercased() {
            if isWrittenClose(character) {
                endWord()
                if character.isLetter { units.append(String(character)) }
            } else if character.isLetter || character.isNumber {
                word.append(character)
            } else if character.isWhitespace {
                endWord()
            }
        }
        endWord()
        return units
    }

    /// Kana, Chinese characters and their punctuation, Thai, Lao, Myanmar and Khmer.
    private static func isWrittenClose(_ character: Character) -> Bool {
        guard let scalar = character.unicodeScalars.first?.value else { return false }
        switch scalar {
        case 0x0E00...0x0EFF, 0x1000...0x109F, 0x1780...0x17FF, 0x3000...0x30FF, 0x31F0...0x31FF, 0x3400...0x4DBF,
             0x4E00...0x9FFF, 0xF900...0xFAFF, 0xFF00...0xFF9F, 0x20000...0x3FFFF:
            return true
        default:
            return false
        }
    }
}
