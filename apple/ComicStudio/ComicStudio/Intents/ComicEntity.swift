import AppIntents
import Foundation

/// A comic as Siri and Shortcuts know it: by its title, with its cover when that is on this device. The person's own
/// comics are among them only while they are signed in.
struct ComicEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        TypeDisplayRepresentation(name: "Comic")
    }
    static let defaultQuery = ComicEntityQuery()

    /// What Spotlight knows the comic by too (`FoundComic.id`).
    let id: String
    let title: String
    let detail: String
    let cover: Data?

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(detail)",
                              image: cover.map { DisplayRepresentation.Image(data: $0) })
    }

    fileprivate static func all(_ comics: [FindableComic]) async -> [ComicEntity] {
        var entities: [ComicEntity] = []
        for comic in comics {
            entities.append(ComicEntity(id: comic.id, title: comic.title, detail: comic.detail,
                                        cover: await FoundComicCover.data(for: comic)))
        }
        return entities
    }
}

/// Finds a comic among what the app already has on this device, and asks nobody else.
struct ComicEntityQuery: EntityStringQuery {
    /// More matches than anyone reads through.
    private static let mostMatches = 20

    func entities(for identifiers: [ComicEntity.ID]) async throws -> [ComicEntity] {
        await ComicEntity.all(ComicFinder.shared.findable().comics(for: identifiers))
    }

    func entities(matching string: String) async throws -> [ComicEntity] {
        await ComicEntity.all(Array(ComicFinder.shared.findable().named(string).prefix(Self.mostMatches)))
    }

    func suggestedEntities() async throws -> [ComicEntity] {
        await ComicEntity.all(ComicFinder.shared.findable().suggested())
    }
}
