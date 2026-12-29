import Foundation

/// The Library's own files on this device: the kept copy of the catalog, the reading log, the recent searches, the
/// filter and today's Original.
/// Reading is immediate, because the first frame is drawn from the kept copy; writing is in order, off the main
/// thread.
struct LibraryFiles: Sendable {
    enum Name: String {
        case catalog = "catalog.json"
        case reading = "reading.json"
        case searches = "searches.json"
        /// Which comics the shelves show.
        case filter = "filter.json"
        /// The Original the Library opens with today.
        case daily = "daily.json"
    }

    private let folder: URL?
    private static let queue = DispatchQueue(label: "ai.dreamstreamstudio.comicstudio.library.files", qos: .utility)

    init() {
        var root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ComicStudio-Library", isDirectory: true)
        #if DEBUG && targetEnvironment(simulator)
        // Each UI test launch starts with an empty folder, never with what an earlier test saw.
        if DebugLaunchRoute.isUITestLaunch {
            root = FileManager.default.temporaryDirectory
                .appendingPathComponent("ComicStudio-Library-" + UUID().uuidString, isDirectory: true)
        }
        #endif
        folder = root
    }

    func read<Value: Decodable>(_ name: Name, as type: Value.Type) -> Value? {
        data(name).flatMap { try? JSONDecoder().decode(type, from: $0) }
    }

    func data(_ name: Name) -> Data? {
        guard let folder else { return nil }
        return try? Data(contentsOf: folder.appendingPathComponent(name.rawValue))
    }

    func write(_ value: some Encodable, as name: Name) {
        if let data = try? JSONEncoder().encode(value) { write(data: data, as: name) }
    }

    func write(data: Data, as name: Name) {
        guard let folder else { return }
        Self.queue.async {
            var folder = folder
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // A catalog that can be read again does not belong in a backup.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? folder.setResourceValues(values)
            try? data.write(to: folder.appendingPathComponent(name.rawValue), options: .atomic)
        }
    }
}
