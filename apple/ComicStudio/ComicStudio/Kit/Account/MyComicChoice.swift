import Foundation

/// What a comic of My comics offers in its menu, from "…" or a long press (EXPERIENCE § 4.6.19). The order here is the
/// menu's; VoiceOver's actions follow it too, with the next step after Read.
public enum MyComicChoice: Sendable, CaseIterable {
    case read, open, openInNewWindow, keepOffline, shareLink, copyLink, startSharing, delete
}

/// One of them as the menu shows it now. A choice that cannot be made now keeps its place and says why.
public struct MyComicOffer: Sendable, Equatable {
    public static let needsConnection = "Needs a connection"

    public let choice: MyComicChoice
    /// Nil when it can be chosen.
    public let reason: String?

    public var isOn: Bool { reason == nil }

    public init(_ choice: MyComicChoice, reason: String? = nil) {
        self.choice = choice
        self.reason = reason
    }
}

/// Where a comic's card stands.
public enum MyComicPlace: Sendable {
    case myComics
    /// Nothing can be pulled down there.
    case search

    var howToRefresh: String {
        switch self {
        case .myComics: return "Pull down to refresh first"
        case .search: return "Open My comics to refresh"
        }
    }
}

/// How things stand around a comic at this moment, as far as its choices depend on it.
public struct MyComicMoment: Sendable, Equatable {
    public let isOffline: Bool
    /// A whole copy of it is on this device.
    public let isKept: Bool
    /// The Studio is at work on it, as far as the app has heard, or has it open.
    public let isBusy: Bool
    /// The list was read since the person came to the app, so what it says holds now.
    public let isListCurrent: Bool
    /// A newer list is on its way.
    public let isListReading: Bool
    public let place: MyComicPlace

    public init(isOffline: Bool = false, isKept: Bool = false, isBusy: Bool = false, isListCurrent: Bool = true,
                isListReading: Bool = false, place: MyComicPlace = .myComics) {
        self.isOffline = isOffline
        self.isKept = isKept
        self.isBusy = isBusy
        self.isListCurrent = isListCurrent
        self.isListReading = isListReading
        self.place = place
    }
}

/// What a tap on a comic's card does. Without a connection the studio would only be empty.
public enum MyComicTap: Sendable, Equatable {
    case studio
    case read(URL)
    case needsConnection

    /// The same for VoiceOver, before the tap.
    public var hint: String {
        switch self {
        case .studio: return "Opens it in the studio."
        case .read: return "Opens the comic to read."
        case .needsConnection: return MyComicOffer.needsConnection
        }
    }
}

extension MyComic {
    /// Whether it can be kept on the device or opened in a window of its own: both go by a public comic's link, which a
    /// private or an unlisted comic does not have here.
    public var isOutInTheOpen: Bool { link != nil }

    /// `opensWindows` where the app can have several, `deletes` where a comic can be deleted at all. Nothing is offered
    /// for one that is being deleted.
    public func offers(opensWindows: Bool, deletes: Bool = true, isBeingDeleted: Bool = false,
                       at moment: MyComicMoment) -> [MyComicOffer] {
        guard !isBeingDeleted else { return [] }
        return MyComicChoice.allCases.filter { choice in
            switch choice {
            case .read: return reading != nil
            case .open: return true
            case .openInNewWindow: return isOutInTheOpen && opensWindows
            case .keepOffline, .shareLink, .copyLink: return isOutInTheOpen
            case .startSharing: return canStartSharing
            case .delete: return deletes
            }
        }
        .map { MyComicOffer($0, reason: reason(against: $0, at: moment)) }
    }

    public func tap(at moment: MyComicMoment) -> MyComicTap {
        guard moment.isOffline else { return .studio }
        guard let link, moment.isKept else { return .needsConnection }
        return .read(link)
    }

    /// Without a connection only a published comic that is kept on this device opens to be read.
    public func opensToRead(at moment: MyComicMoment) -> Bool {
        reading != nil && (!moment.isOffline || (link != nil && moment.isKept))
    }

    private func reason(against choice: MyComicChoice, at moment: MyComicMoment) -> String? {
        switch choice {
        case .read, .openInNewWindow: return opensToRead(at: moment) ? nil : MyComicOffer.needsConnection
        case .open, .startSharing: return moment.isOffline ? MyComicOffer.needsConnection : nil
        case .keepOffline, .shareLink, .copyLink: return nil
        case .delete: return reasonAgainstDeleting(at: moment)
        }
    }

    /// Nil exactly when the app may delete it now. What will still hold tomorrow is said before what passes, and an old
    /// list is not asked whether the Studio is at work.
    private func reasonAgainstDeleting(at moment: MyComicMoment) -> String? {
        let refresh = moment.isListReading ? "Checking for changes" : moment.place.howToRefresh
        if moment.isOffline { return MyComicOffer.needsConnection }
        if set != nil || isIssue == true { return "Delete it in the studio" }
        if moment.isBusy { return Self.isAtWork }
        guard moment.isListCurrent else { return refresh }
        if isWorking { return Self.isAtWork }
        return canBeDeleted ? nil : refresh
    }

    private static let isAtWork = "Being worked on now"

    /// What the question before it is deleted says of what goes with it.
    public var deletionWarning: String {
        let isForGood = "This can’t be undone."
        return isPublished || link != nil ? "Its link stops working for everyone. " + isForGood : isForGood
    }
}
