#if DEBUG && targetEnvironment(simulator)
import Foundation

/// The on-device shelf a UI test starts from (D6; Debug simulator builds only, so the `release` check finds no
/// `COMIC_UI_TEST_` key in the Release binary). With `COMIC_UI_TEST_ON_DEVICE` set, `ComicStore` keeps its records in
/// `Application Support/ComicStudio-UITest/` instead of the real folder, never seeds the sample comic there, and never
/// touches the simulator's own drafts. The value is either:
/// - a JSON array of comic records in the shape the app has always written (`Comic`'s `Codable` form, dates as seconds
///   since 2001): the folder is emptied and each record is written as `<id>.json`, as an earlier build would have left
///   it; or
/// - `keep`: the folder is read as the last launch left it, to check that a change survived a relaunch.
/// Saved places stay in `UserDefaults` under each comic's usual key, so tests use fresh ids.
struct OnDeviceUITestFixture: Sendable {
    private struct Record: Sendable {
        let name: String
        let data: Data
    }

    let folder: URL
    /// nil for `keep`.
    private let records: [Record]?

    static func fromEnvironment() -> OnDeviceUITestFixture? {
        guard let value = ProcessInfo.processInfo.environment["COMIC_UI_TEST_ON_DEVICE"] else { return nil }
        guard let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            fatalError("COMIC_UI_TEST_ON_DEVICE: no Application Support folder")
        }
        let folder = support.appendingPathComponent("ComicStudio-UITest", isDirectory: true)
        if value == "keep" {
            return OnDeviceUITestFixture(folder: folder, records: nil)
        }
        // A UI test passed a broken fixture: stop at once with the reason instead of showing an unexpected shelf.
        guard let list = try? JSONSerialization.jsonObject(with: Data(value.utf8)) as? [[String: Any]] else {
            fatalError("COMIC_UI_TEST_ON_DEVICE: expected \"keep\" or a JSON array of comic records")
        }
        let records = list.map { record -> Record in
            guard let id = (record["id"] as? String).flatMap(UUID.init(uuidString:)),
                  let data = try? JSONSerialization.data(withJSONObject: record) else {
                fatalError("COMIC_UI_TEST_ON_DEVICE: every record needs an \"id\" UUID")
            }
            return Record(name: ComicFileRules.documentName(for: id), data: data)
        }
        return OnDeviceUITestFixture(folder: folder, records: records)
    }

    /// Empties the folder and writes the records; nothing for `keep`. Runs off the main actor, before the shelf is
    /// read.
    func prepare() {
        guard let records else { return }
        let files = FileManager.default
        do {
            if files.fileExists(atPath: folder.path) {
                try files.removeItem(at: folder)
            }
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            for record in records {
                try record.data.write(to: folder.appendingPathComponent(record.name), options: .atomic)
            }
        } catch {
            fatalError("COMIC_UI_TEST_ON_DEVICE: \(error)")
        }
    }
}
#endif
