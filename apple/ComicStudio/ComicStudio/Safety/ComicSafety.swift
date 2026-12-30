import SwiftUI

/// What a person can do about a comic they would rather not see: report it, hide it on this device, and block its
/// creator. A cover's menu, the reader's More menu and the End card offer the same.
struct ComicSafety {
    let slug: String
    /// False for an unlisted comic: the Library never shows one, so there is nothing to hide it from.
    let canHide: Bool
    let report: () -> Void
    let hide: () -> Void
    /// About its creator; nil where nothing can be done.
    var block: BlockAction?
    /// In one's own comic, the picture that `report` is about: "Page 5". There is nothing else to offer there.
    private(set) var picture: String?

    init(slug: String, canHide: Bool, report: @escaping () -> Void, hide: @escaping () -> Void,
         block: BlockAction? = nil) {
        self.slug = slug
        self.canHide = canHide
        self.report = report
        self.hide = hide
        self.block = block
    }

    init(picture: String, report: @escaping () -> Void) {
        self.init(slug: "", canHide: false, report: report, hide: {})
        self.picture = picture
    }
}

/// The same as menu items. A comic that is not shown any more, opened from its link, offers the way back instead.
struct ComicSafetyItems: View {
    let safety: ComicSafety

    static let reportTitle = "Report this comic"
    static let reportPictureTitle = "Report this picture"
    static let hideTitle = "Hide this comic"

    var body: some View {
        if let picture = safety.picture {
            Button { safety.report() } label: {
                Text(Self.reportPictureTitle)
                Text(verbatim: picture)
                Image(systemName: "flag")
            }
            .accessibilityHint("Tells DreamStream what’s wrong with it.")
            .accessibilityIdentifier("comic.reportPicture")
        } else {
            published
        }
    }

    @ViewBuilder private var published: some View {
        Button { safety.report() } label: { Label(Self.reportTitle, systemImage: "flag") }
            .accessibilityHint("Tells DreamStream what’s wrong with it.")
            .accessibilityIdentifier("comic.report")
        if safety.canHide {
            if let block = safety.block, block.isUnblock {
                BlockMenuItem(action: block)
            } else {
                hideOrShow
                if let block = safety.block { BlockMenuItem(action: block) }
            }
        }
    }

    @ViewBuilder private var hideOrShow: some View {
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
