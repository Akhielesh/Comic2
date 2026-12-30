import SwiftUI

/// In the Library's masthead, under the line about being offline: a copy somebody installed from their own Mac stops
/// opening within two days. Never in a build from the App Store or TestFlight.
struct InstalledCopyLine: View {
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        if let words = words(in: scenePhase) {
            Label(words, systemImage: "clock")
                .font(.subheadline)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("library.opensUntil")
        }
    }

    /// Asked again whenever the app comes back to the front: the day may have come meanwhile.
    private func words(in _: ScenePhase) -> String? {
        InstalledCopy.current?.notice(at: Date())
    }
}
