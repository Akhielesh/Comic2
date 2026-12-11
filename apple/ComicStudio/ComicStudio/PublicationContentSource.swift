import SwiftUI

struct PublicationContentSource: Sendable {
    var loadBook: @Sendable (PublishedComicLink) async throws -> PublishedBook
    var loadArtwork: @Sendable (URL) async throws -> Data

    static let live = Self(
        loadBook: { try await PublishedComicClient.loadBook($0) },
        loadArtwork: { try await PublishedComicClient.artworkData(at: $0) }
    )

    #if DEBUG && targetEnvironment(simulator)
    static var simulatorSource: Self {
        let environment = ProcessInfo.processInfo.environment
        guard let json = environment["COMIC_UI_TEST_PUBLICATION"] else { return .live }
        let bookData = Data(json.utf8)
        let artwork = environment["COMIC_UI_TEST_ARTWORK"].flatMap { Data(base64Encoded: $0) }
        return Self(
            loadBook: { link in try PublishedBook(data: bookData, for: link) },
            loadArtwork: { _ in
                guard let artwork else { throw PublishedComicError.unavailable }
                return artwork
            }
        )
    }
    #endif
}

private struct PublicationContentKey: EnvironmentKey {
    static let defaultValue = PublicationContentSource.live
}

extension EnvironmentValues {
    var publicationContent: PublicationContentSource {
        get { self[PublicationContentKey.self] }
        set { self[PublicationContentKey.self] = newValue }
    }
}
