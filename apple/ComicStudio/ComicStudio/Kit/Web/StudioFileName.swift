import Foundation

/// The name a file from the Studio is saved and shared under (EXPERIENCE.md § 6.1). The page suggests one; what a file
/// system cannot hold goes, and a file without an extension gets the one of its kind, so other apps know what it is.
public enum StudioFileName {
    /// The most letters of a name, not counting its extension.
    static let longestStem = 80
    /// The most bytes, as the file system counts them: it holds 255 for the whole name, and 80 letters of Hindi or of
    /// Korean are more than that.
    static let roomForStem = 200

    /// `suggested` made into the last part of a path. `mimeType` is the kind the page or the server says it is.
    public static func clean(_ suggested: String, mimeType: String?) -> String {
        let name = String(suggested.unicodeScalars.filter(isKept)).trimmingCharacters(in: .whitespaces)
        var stem = name
        var ending: String?
        if let dot = name.lastIndex(of: "."), isExtension(name[name.index(after: dot)...]) {
            stem = String(name[..<dot])
            ending = String(name[name.index(after: dot)...])
        }
        stem = shortened(trimmed(stem))
        // WebKit's word for a file whose page gave it no name.
        if stem.isEmpty || stem.lowercased() == "unknown" { stem = "comic" }
        guard let ending = ending ?? self.ending(for: mimeType) else { return stem }
        return stem + "." + ending
    }

    private static func ending(for mimeType: String?) -> String? {
        guard let kind = mimeType?.split(separator: ";").first else { return nil }
        return endings[kind.trimmingCharacters(in: .whitespaces).lowercased()]
    }

    private static let endings = [
        "application/pdf": "pdf",
        "application/zip": "zip",
        "application/x-zip-compressed": "zip",
        "text/html": "html",
        "image/gif": "gif",
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp",
        "text/calendar": "ics",
        "video/mp4": "mp4",
        "video/webm": "webm",
        "application/json": "json",
        "text/plain": "txt"
    ]

    /// A few Latin letters or digits, one letter at least: "Vol.2" has no extension.
    private static func isExtension(_ ending: Substring) -> Bool {
        (1...5).contains(ending.count) && ending.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
            && ending.contains(where: \.isLetter)
    }

    private static func isKept(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar {
        // What separates the parts of a path, here or on another system.
        case "/", "\\", ":":
            return false
        // Marks that turn the direction of the text around, and with it show another extension than the file has. The
        // joiners stay: emoji and Indic letters need them.
        case "\u{202A}"..."\u{202E}", "\u{2066}"..."\u{2069}":
            return false
        default:
            switch scalar.properties.generalCategory {
            case .control, .lineSeparator, .paragraphSeparator: return false
            default: return true
            }
        }
    }

    /// Without the spaces around it, nor the dots: in front they would hide the file.
    private static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespaces.union(CharacterSet(charactersIn: ".")))
    }

    /// Whole letters only, so no accent, emoji or conjunct is cut in two.
    private static func shortened(_ stem: String) -> String {
        var kept = ""
        var size = 0
        for letter in stem.prefix(longestStem) {
            // Apple's file systems are asked for a name with its accents apart, which is the longer way to write it.
            size += String(letter).decomposedStringWithCanonicalMapping.utf8.count
            guard size <= roomForStem else { break }
            kept.append(letter)
        }
        return trimmed(kept)
    }
}
