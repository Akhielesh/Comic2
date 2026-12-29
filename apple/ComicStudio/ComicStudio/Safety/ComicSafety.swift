import SwiftUI

/// What a person can do about a comic they would rather not see: report it, and hide it on this device. A cover's menu,
/// the reader's More menu and the End card offer the same two.
struct ComicSafety {
    let slug: String
    /// False for an unlisted comic: the Library never shows one, so there is nothing to hide it from.
    let canHide: Bool
    let report: () -> Void
    let hide: () -> Void
}

/// The two as menu items. A hidden comic opened from its link offers the way back instead.
struct ComicSafetyItems: View {
    let safety: ComicSafety

    static let reportTitle = "Report this comic"
    static let hideTitle = "Hide this comic"

    var body: some View {
        Button { safety.report() } label: { Label(Self.reportTitle, systemImage: "flag") }
            .accessibilityHint("Tells DreamStream what’s wrong with it.")
            .accessibilityIdentifier("comic.report")
        if safety.canHide {
            if let hidden = HiddenComicsStore.shared.list.entries.first(where: { $0.id == safety.slug }) {
                Button { HiddenComicsStore.shared.showAgain(hidden) } label: {
                    Label("Show this comic again", systemImage: "eye")
                }
                .accessibilityIdentifier("comic.showAgain")
            } else {
                Button { safety.hide() } label: { Label(Self.hideTitle, systemImage: "eye.slash") }
                    .accessibilityHint("Hides it on this \(OnDeviceWords.deviceName).")
                    .accessibilityIdentifier("comic.hide")
            }
        }
    }
}

private struct ComicSafetyKey: EnvironmentKey {
    static var defaultValue: ComicSafety? { nil }
}

extension EnvironmentValues {
    /// Set by the reader for the comic it shows, so its End card can offer the same as its More menu.
    var comicSafety: ComicSafety? {
        get { self[ComicSafetyKey.self] }
        set { self[ComicSafetyKey.self] = newValue }
    }
}
