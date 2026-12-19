import SwiftUI

/// R102, EXPERIENCE § 9.3: the app's four haptics, played only through SwiftUI's `sensoryFeedback`, which follows the
/// system's haptics setting. Views name the moment (`Kit/Core/HapticMoment.swift`); nothing else creates a feedback
/// generator or calls `sensoryFeedback` (the lint keeps it so). `.warning` is not used.
enum HapticVocabulary {
    static func feedback(for kind: HapticKind) -> SensoryFeedback {
        switch kind {
        case .selection: return .selection
        case .lightImpact: return .impact(weight: .light)
        case .success: return .success
        case .error: return .error
        }
    }
}

extension View {
    /// Plays the moment's haptic each time `trigger` changes.
    func dsHaptic(_ moment: HapticMoment, trigger: some Equatable) -> some View {
        sensoryFeedback(HapticVocabulary.feedback(for: moment.kind), trigger: trigger)
    }
}
