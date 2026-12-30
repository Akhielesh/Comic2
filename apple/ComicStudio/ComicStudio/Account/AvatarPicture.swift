import SwiftUI
import UIKit

/// The person's photo in a circle. Their initials stand for it until it is here, and when there is none or it could not
/// be loaded; nothing says that it is on its way. The name beside or behind it says who it is.
struct AvatarPicture: View {
    let person: AccountUser
    let size: CGFloat
    @State private var network = NetworkStatus.shared
    @State private var loaded: Loaded?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Loaded {
        let url: URL
        let image: UIImage
    }

    /// One try at the photo. The connection coming back starts another.
    private struct Attempt: Equatable {
        let url: URL?
        let isOffline: Bool
    }

    private var image: UIImage? {
        guard let url = person.avatarURL else { return nil }
        return AvatarPhotos.shared.ready(url) ?? (loaded?.url == url ? loaded?.image : nil)
    }

    var body: some View {
        AvatarCircle(image: image, initials: person.initials, size: size)
            .task(id: Attempt(url: person.avatarURL, isOffline: network.isOffline)) {
                guard let url = person.avatarURL, image == nil,
                      let picture = await AvatarPhotos.shared.image(at: url), !Task.isCancelled else { return }
                // It comes softly over the initials. One in memory was drawn in the first frame.
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                    loaded = Loaded(url: url, image: picture)
                }
            }
    }
}

/// A photo, or what stands for one, always the same size.
struct AvatarCircle: View {
    let image: UIImage?
    let initials: String?
    let size: CGFloat

    var body: some View {
        if let image {
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .frame(width: size, height: size)
                // A drawing can be see-through.
                .background(DSColor.paper)
                .clipShape(Circle())
                .overlay { Circle().strokeBorder(DSColor.ink.opacity(0.12), lineWidth: 1) }
                .accessibilityIgnoresInvertColors()
                .transition(.opacity)
        } else if let initials {
            AccountInitials(text: initials, size: size)
                .transition(.opacity)
        } else {
            Image(systemName: "person.crop.circle")
                .resizable()
                .scaledToFit()
                .frame(width: size, height: size)
                .foregroundStyle(DSColor.ink)
                .transition(.opacity)
        }
    }
}

/// The last profile photos, in memory only: each is downloaded once while the app runs, and nothing of it stays on the
/// device.
@MainActor
final class AvatarPhotos {
    static let shared = AvatarPhotos()

    private enum Outcome: Sendable {
        case image(UIImage)
        /// There is no such picture; asking again would get the same answer.
        case missing
        /// The network did not answer; a later try may.
        case unanswered
    }

    private let memory = NSCache<NSString, UIImage>()
    private var missing: Set<URL> = []
    private var loading: [URL: Task<Outcome, Never>] = [:]

    private init() {
        memory.countLimit = 20
    }

    func ready(_ url: URL) -> UIImage? {
        memory.object(forKey: url.absoluteString as NSString)
    }

    /// A photo just saved from here is not downloaded again.
    func keep(_ image: UIImage, for url: URL) {
        memory.setObject(image, forKey: url.absoluteString as NSString)
    }

    func forget() {
        for task in loading.values { task.cancel() }
        memory.removeAllObjects()
        missing = []
    }

    func image(at url: URL) async -> UIImage? {
        if let image = ready(url) { return image }
        guard !missing.contains(url) else { return nil }
        // Asked for by several places at once, such as the avatar in two tabs, it is loaded once.
        let task = loading[url] ?? Task.detached(priority: .userInitiated) { await Self.load(url) }
        loading[url] = task
        let outcome = await task.value
        loading[url] = nil
        switch outcome {
        case .image(let image):
            keep(image, for: url)
            return image
        case .missing:
            missing.insert(url)
            return nil
        case .unanswered:
            return nil
        }
    }

    nonisolated private static func load(_ url: URL) async -> Outcome {
        #if DEBUG && targetEnvironment(simulator)
        if let picture = AccountUITestSeam.photo, let image = decode(picture) { return .image(image) }
        #endif
        var fetch = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        fetch.httpShouldHandleCookies = false
        guard let (data, response) = try? await AppTransport.shared.send(fetch) else { return .unanswered }
        guard response.statusCode == 200 else {
            return (400..<500).contains(response.statusCode) && response.statusCode != 429 ? .missing : .unanswered
        }
        guard data.count <= 16 * 1_024 * 1_024, let image = decode(data) else { return .missing }
        return .image(image)
    }

    /// At the size the app saves one, which is sharp at every size it is drawn.
    nonisolated static func decode(_ data: Data) -> UIImage? {
        CoverImageLoader.decode(data, pixels: AvatarCrop.side)
    }
}
