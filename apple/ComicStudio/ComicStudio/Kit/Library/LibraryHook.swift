import Foundation

extension LibraryComic {
    /// How the story begins, in one whole sentence: for the Library's first screen and a cover's long press, where the
    /// full synopsis has no room. The comic's own page has all of it.
    public var hook: String { LibraryHook.of(summary) }
}

/// Finds the first sentence of a synopsis in any language. Written out here, because the system's own sentence finder
/// ends one after "Dr." and does not exist where this package is tested.
enum LibraryHook {
    /// A shorter first sentence ("Rain.") says too little alone, so the next one comes with it.
    static let shortest = 25
    static let longest = 160

    static func of(_ summary: String) -> String {
        let text = Array(summary.split(whereSeparator: \.isWhitespace).joined(separator: " "))
        var end = 0
        while end < text.count {
            end = sentenceEnd(in: text, from: end)
            if end >= shortest { break }
        }
        let sentence = String(text[..<end]).trimmingCharacters(in: .whitespaces)
        return sentence.count > longest ? cut(sentence) : sentence
    }

    /// Marks that end a sentence only when a space and no small letter follow, as in "at 9 a.m. sharp".
    private static let spacedEnds: Set<Character> = [".", "!", "?", "…"]
    /// Marks that always end one.
    private static let ends: Set<Character> = ["。", "！", "？", "｡", "।", "॥", "۔", "؟"]
    /// Quotes and brackets that belong to the sentence they close.
    private static let closers: Set<Character> = ["”", "’", "\"", "'", "»", ")", "]", "」", "』", "）"]
    private static let shortForms: Set<String> = ["dr", "mr", "mrs", "ms", "mx", "prof", "st", "jr", "sr", "mt", "vs"]

    /// Where the sentence that begins at `start` ends: the position after its last character.
    private static func sentenceEnd(in text: [Character], from start: Int) -> Int {
        var index = start
        while index < text.count {
            guard spacedEnds.contains(text[index]) || ends.contains(text[index]) else {
                index += 1
                continue
            }
            let mark = index
            var alwaysEnds = false
            while index < text.count,
                  spacedEnds.contains(text[index]) || ends.contains(text[index]) || closers.contains(text[index]) {
                alwaysEnds = alwaysEnds || ends.contains(text[index])
                index += 1
            }
            if alwaysEnds || index == text.count { return index }
            guard text[index] == " ", index + 1 < text.count, !text[index + 1].isLowercase else { continue }
            if text[mark] == "." && isShortForm(before: mark, in: text) { continue }
            if text[mark] == "." && text[index + 1].isNumber && isNumberSign(before: mark, in: text) { continue }
            return index
        }
        return text.count
    }

    /// "Dr.", or initials such as "J." and "U.S."
    private static func isShortForm(before mark: Int, in text: [Character]) -> Bool {
        let letters = text[..<mark].reversed().prefix { $0.isLetter || $0 == "." }.reversed()
        let word = String(letters)
        if shortForms.contains(word.lowercased()) { return true }
        let parts = word.split(separator: ".")
        return !parts.isEmpty && parts.allSatisfy { $0.count == 1 && $0.allSatisfy(\.isUppercase) }
    }

    /// "No. 5", but not "She said no. 5 days later"
    private static func isNumberSign(before mark: Int, in text: [Character]) -> Bool {
        String(text[..<mark].suffix(3)).trimmingCharacters(in: .whitespaces) == "No"
    }

    /// Ends at a word, or anywhere in a language that puts no spaces between them.
    private static func cut(_ sentence: String) -> String {
        let room = Array(sentence.prefix(longest))
        var end = longest - 1
        if let space = room.lastIndex(of: " "), space > longest / 2 { end = space }
        var words = String(room[..<end])
        while let last = words.last, last.isWhitespace || last.isPunctuation { words.removeLast() }
        return words + "…"
    }
}
