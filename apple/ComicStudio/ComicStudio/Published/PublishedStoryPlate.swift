#if canImport(ComicKit)
import ComicKit
#endif
import Foundation

/// Frozen publication fields from shared/comic/composition/designs.ts. New layouts and
/// unsupported fine tuning stay with the full Studio renderer.
struct PublishedStoryDesign: Decodable, Sendable {
    let id: String
    let paper: String?
    let grain: Bool?
    let words, type, frames, folio, head: String?

    var supportsNativeStoryPlate: Bool {
        id == "story_under" && grain != true &&
            (words == nil || words == "prose_under") && (type == nil || type == "book") &&
            StoryPaper(rawValue: paper ?? "cream") != nil &&
            ["outer", "center", "none"].contains(folio ?? "outer") &&
            ["title_chapter", "title", "none"].contains(head ?? "title_chapter") &&
            ["clean", "brush", "rough", "none", "soft", "shadow"].contains(frames ?? "clean")
    }

    func plate(title: String, chapter: String?, page: Int, outerRight: Bool, language: String,
               letteringInArt: Bool, captions: [PublishedStoryCaption]) -> PublishedStoryPlate? {
        guard supportsNativeStoryPlate, let paper = StoryPaper(rawValue: paper ?? "cream") else { return nil }
        let showHead = head != "none"
        let parts = [title, head == "title" ? nil : chapter].compactMap { part in
            part?.trimmingCharacters(in: .whitespacesAndNewlines)
        }.filter { !$0.isEmpty }
        let joined = parts.joined(separator: "  ·  ")
        let fitted = joined.count > 80 ? String(joined.prefix(79)).trimmingCharacters(in: .whitespaces) + "…" : joined
        let folioPosition: PublishedStoryPlate.Folio
        switch folio {
        case "none": folioPosition = .hidden
        case "center": folioPosition = .center
        default: folioPosition = outerRight ? .right : .left
        }

        return PublishedStoryPlate(
            paper: paper, header: showHead ? fitted.uppercased(with: Locale(identifier: language)) : "",
            showsRule: showHead, folio: folioPosition, number: page, language: language,
            showsBand: !letteringInArt, captions: letteringInArt ? [] : captions
        )
    }
}

enum StoryPaper: String, Sendable {
    case white, cream, newsprint, mist, kraft

    var rgb: Int {
        switch self {
        case .white: 0xffffff
        case .cream: 0xf8f2e4
        case .newsprint: 0xefebe1
        case .mist: 0xedf1f5
        case .kraft: 0xeadfca
        }
    }
}

/// An empty translation is intentionally empty. A missing translation retains the original
/// words and script, as do lines that the creator explicitly marked as untranslated.
struct PublishedStoryCaption: Equatable, Sendable {
    let text: String
    let language: String

    init?(source: String, translation: String?, noTranslate: Bool, sourceLanguage: String,
          editionLanguage: String, lineLanguage: String? = nil) {
        let translated = noTranslate ? nil : translation
        let value = (translated ?? source).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        text = value
        language = lineLanguage ?? (translated == nil ? sourceLanguage : editionLanguage)
    }
}

struct PublishedStoryPlate: Equatable, Sendable {
    enum Folio: Equatable, Sendable { case left, center, right, hidden }

    let paper: StoryPaper
    let header: String
    let showsRule: Bool
    let folio: Folio
    let number: Int
    let language: String
    let showsBand: Bool
    let captions: [PublishedStoryCaption]
}
