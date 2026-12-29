import Foundation

/// A page's words as its transcript sets them (§ 5.6): panel by panel in reading order, like a script, each line with
/// who says it.
public struct PageTranscript: Equatable, Sendable {
    public struct Line: Equatable, Sendable, Identifiable {
        public enum Kind: Equatable, Sendable {
            case chapter
            /// What the picture shows, in words nobody reads aloud.
            case picture
            case spoken(NarrationLineKind)
        }

        public let id: String
        public let kind: Kind
        public let text: String
        public let language: String
        public let name: SpeakerName?
        /// Read to me's id for the line; nil for the words it does not read.
        public let narrationID: String?

        public init(id: String, kind: Kind, text: String, language: String, name: SpeakerName? = nil,
                    narrationID: String? = nil) {
            self.id = id
            self.kind = kind
            self.text = text
            self.language = language
            self.name = name
            self.narrationID = narrationID
        }

        /// What the label above the words says after the name, or in its place. The lettering shows how a line is said,
        /// and here only words can. A caption and a picture have no label.
        public var manner: String? {
            if case .spoken(.sfx) = kind { return "Sound effect" }
            guard let verb else { return nil }
            guard name == nil else { return verb == "says" ? nil : verb }
            return verb == "says" ? "Someone" : "Someone " + verb
        }

        /// The same for VoiceOver, which cannot see that a line is set as a caption or as speech; the name goes before.
        public var spokenManner: String? {
            switch kind {
            case .spoken(.caption): return "Caption"
            case .spoken(.sfx): return "Sound effect"
            default: return verb.map { name == nil ? "Someone " + $0 : $0 }
            }
        }

        private var verb: String? {
            guard case .spoken(let kind) = kind else { return nil }
            switch kind {
            case .title, .tagline, .caption, .sfx: return nil
            case .speech: return "says"
            case .thought: return "thinks"
            case .whisper: return "whispers"
            case .shout: return "shouts"
            }
        }
    }

    public struct Panel: Equatable, Sendable, Identifiable {
        /// From 1, in reading order; nil for the words about the whole page.
        public let number: Int?
        public let lines: [Line]

        public var id: Int { number ?? 0 }
    }

    public let panels: [Panel]

    public static let empty = PageTranscript(page: [], panels: [])

    /// `page` are the words about the whole page, which come first. A panel without words is left out and still counts.
    public init(page: [Line], panels: [[Line]]) {
        self.panels = ([Panel(number: nil, lines: page)] + panels.enumerated().map { Panel(number: $0 + 1, lines: $1) })
            .filter { !$0.lines.isEmpty }
    }

    public var isEmpty: Bool { panels.isEmpty }
}
