import Foundation

/// R102 and EXPERIENCE § 9.3: haptics are rare, and each kind has one meaning. Views name the moment; the Design
/// layer's `HapticVocabulary` turns its kind into `sensoryFeedback`. A moment that is not listed has no haptic: quiet
/// retries, a waking backend, a cancelled request, scrolling, page turns and presenting a screen stay silent.
public enum HapticKind: String, Sendable, CaseIterable {
    case selection
    case lightImpact
    case success
    case error
}

public enum HapticMoment: String, Sendable, CaseIterable {
    case editionChosen
    case pageChosen
    case filterChosen
    case liked
    case foldTurnCompleted
    case paperTurnCommitted
    /// The microphone is open: from here on, what the person says counts.
    case dictationBegan
    case signedIn
    case runAccepted
    case purchaseLanded
    case accountKept
    /// A true failure shown to the person: a refused sign-in, a wrong code.
    case failureShown

    public var kind: HapticKind {
        switch self {
        case .editionChosen, .pageChosen, .filterChosen: return .selection
        case .liked, .foldTurnCompleted, .paperTurnCommitted, .dictationBegan: return .lightImpact
        case .signedIn, .runAccepted, .purchaseLanded, .accountKept: return .success
        case .failureShown: return .error
        }
    }
}
