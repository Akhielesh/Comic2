import Foundation

/// What can be wrong with a comic: the web's reasons, in its words and its order (ReportDialog.tsx).
public enum ReportReason: String, CaseIterable, Identifiable, Sendable {
    case sexual
    case violent
    case hateful
    case selfHarm = "self_harm"
    case realPerson = "real_person"
    case copyright
    case other

    public var id: Self { self }

    public var title: String {
        switch self {
        case .sexual: return "Sexual content or nudity"
        case .violent: return "Graphic violence or gore"
        case .hateful: return "Hate or harassment"
        case .selfHarm: return "Self-harm"
        case .realPerson: return "Shows a real person badly"
        case .copyright: return "Copies someone else’s work"
        case .other: return "Something else"
        }
    }
}

/// What a report is about: a published comic and the page it was opened from, or one picture of the person's own comic.
/// The cover, and a report from outside the pages, have no number.
public struct ReportSubject: Equatable, Sendable {
    public enum Thing: Equatable, Sendable {
        case comic(slug: String)
        case picture(OwnPicture)
    }

    public let thing: Thing
    public let title: String
    public let page: Int?

    public init(slug: String, title: String, page: Int? = nil) {
        thing = .comic(slug: slug)
        self.title = title
        // The numbers the server takes.
        self.page = page.flatMap { (1...500).contains($0) ? $0 : nil }
    }

    public init(picture: OwnPicture, title: String) {
        thing = .picture(picture)
        self.title = title
        // The report is about the picture and nothing else, so there is no page to choose.
        page = nil
    }

    public var picture: OwnPicture? {
        guard case .picture(let picture) = thing else { return nil }
        return picture
    }

    /// DreamStream's own comics have no creator to review, so, as on the web, what is said about them goes to
    /// DreamStream's feedback; the report route keeps nothing for them.
    public var isOriginal: Bool {
        guard case .comic(let slug) = thing else { return false }
        return slug.hasPrefix("DSOriginal")
    }

    /// Only the report route for published comics, which signed-out people can use, asks whether a person is sending it.
    public var needsPersonCheck: Bool { picture == nil && !isOriginal }
}

/// A picture in the person's own comic that the studio drew and that a report can be about: a page's, or the cover's.
public struct OwnPicture: Equatable, Sendable {
    public enum Place: Equatable, Sendable {
        case cover
        /// `id` is the page's name in the comic, which stays when pages move.
        case page(id: String, number: Int)
    }

    public let comic: UUID
    public let person: String
    public let place: Place

    /// Nil for a page without a drawn picture of its own: the story so far, the one about the cast, and one whose picture
    /// is not here.
    public init?(comic: UUID, person: String, pageID: String, number: Int, hasPicture: Bool) {
        guard hasPicture, pageID != RecapPage.id, pageID != CastPage.id else { return nil }
        if pageID == LetterSource.cover {
            place = .cover
        } else {
            guard number > 0, pageID.range(of: #"^[A-Za-z0-9_-]{1,64}\z"#, options: .regularExpression) != nil else {
                return nil
            }
            place = .page(id: pageID, number: number)
        }
        self.comic = comic
        self.person = person
    }

    /// Which picture it is, in the menu and in the sheet.
    public var name: String {
        switch place {
        case .cover: return "Cover"
        case .page(_, let number): return "Page \(number)"
        }
    }
}

public struct ComicReport: Equatable, Sendable {
    public static let noteLimit = 300

    public let subject: ReportSubject
    public let reason: ReportReason
    /// Whether the report is about the page it was opened from, not the whole comic.
    public let isAboutPage: Bool
    public let note: String

    public init(subject: ReportSubject, reason: ReportReason, isAboutPage: Bool, note: String) {
        self.subject = subject
        self.reason = reason
        self.isAboutPage = isAboutPage
        self.note = Self.limited(note).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var page: Int? { isAboutPage ? subject.page : nil }

    /// A note's length as the server and the web count it.
    public static func length(of note: String) -> Int { note.utf16.count }

    /// The note cut to the limit, never through a character.
    public static func limited(_ note: String) -> String {
        guard length(of: note) > noteLimit else { return note }
        var kept = ""
        var room = noteLimit
        for character in note {
            room -= character.utf16.count
            guard room >= 0 else { break }
            kept.append(character)
        }
        return kept
    }

    /// The report in one sentence or two, for DreamStream's feedback. It begins as the web's does.
    var feedback: String {
        let place = page.map { ", page \($0)" } ?? ""
        let words = "About “\(subject.title)”\(place): \(reason.title)."
        return note.isEmpty ? words : words + " " + note
    }
}

/// Why a report was not sent. The first two are in the web's words. Offline is the app's own: the report is not kept to
/// be sent later, and the person should know. The last one blames nobody, because the server may be the one at fault.
public enum ReportProblem: Error, Equatable, Sendable {
    case tooMany
    case checkFailed
    case offline
    case notSent

    public var message: String {
        switch self {
        case .tooMany: return "You’ve sent a few reports already — please try again in a little while."
        case .checkFailed: return "Please complete the quick check and send it again."
        case .offline: return "You’re offline, so your report hasn’t been sent. What you wrote stays here until you close this."
        case .notSent: return "That didn’t send. Try again."
        }
    }

    /// Nil for a cancel: nothing is said about it.
    public static func from(_ error: Error) -> ReportProblem? {
        if let problem = error as? ReportProblem { return problem }
        if let problem = error as? SignInProblem { return problem == .checkFailed ? .checkFailed : .notSent }
        if let failure = error as? APIFailure {
            if failure.status == 429 { return .tooMany }
            return failure.code == "CAPTCHA" ? .checkFailed : .notSent
        }
        if case .cancelled = RequestOutcome.classify(error) { return nil }
        switch (error as? URLError)?.code {
        case .notConnectedToInternet?, .dataNotAllowed?, .internationalRoamingOff?: return .offline
        default: return .notSent
        }
    }
}
