#if DEBUG && targetEnvironment(simulator)
import Foundation

/// The on-device shelf a UI test starts from (D6; Debug simulator builds only, so the `release` check finds no
/// `COMIC_UI_TEST_` key in the Release binary). With `COMIC_UI_TEST_ON_DEVICE` set, `ComicStore` keeps its records in
/// `Application Support/ComicStudio-UITest/` instead of the real folder, never seeds the sample comic there, and never
/// touches the simulator's own drafts. The value is either:
/// - a JSON array of comic records in the shape the app has always written (`Comic`'s `Codable` form, dates as seconds
///   since 2001): the folder is emptied and each record is written as `<id>.json`, as an earlier build would have left
///   it. A record may also carry `savedPage`, a page index from 0: it is not written into the record but kept where
///   the app keeps a saved place, the `UserDefaults` key `ComicFileRules.progressKey(for:)`, which every record's key
///   is cleared of first; or
/// - `keep`: the folder and the saved places are read as the last launch left them, to check that a change survived a
///   relaunch.
struct OnDeviceUITestFixture: Sendable {
    private struct Record: Sendable {
        let id: UUID
        let data: Data
        let savedPage: Int?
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
        let records = list.map { entry -> Record in
            var record = entry
            let savedPageValue = record.removeValue(forKey: "savedPage")
            let savedPage = savedPageValue as? Int
            if savedPageValue != nil && savedPage == nil {
                fatalError("COMIC_UI_TEST_ON_DEVICE: \"savedPage\" must be a whole number")
            }
            guard let id = (record["id"] as? String).flatMap(UUID.init(uuidString:)),
                  let data = try? JSONSerialization.data(withJSONObject: record) else {
                fatalError("COMIC_UI_TEST_ON_DEVICE: every record needs an \"id\" UUID")
            }
            return Record(id: id, data: data, savedPage: savedPage)
        }
        return OnDeviceUITestFixture(folder: folder, records: records)
    }

    /// Empties the folder and writes the records and their saved places; nothing for `keep`. Runs off the main actor,
    /// before the shelf is read.
    func prepare() {
        guard let records else { return }
        let files = FileManager.default
        let defaults = UserDefaults.standard
        do {
            if files.fileExists(atPath: folder.path) {
                try files.removeItem(at: folder)
            }
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            for record in records {
                let key = ComicFileRules.progressKey(for: record.id)
                defaults.removeObject(forKey: key)
                if let savedPage = record.savedPage {
                    defaults.set(savedPage, forKey: key)
                }
                try record.data.write(to: folder.appendingPathComponent(ComicFileRules.documentName(for: record.id)),
                                      options: .atomic)
            }
        } catch {
            fatalError("COMIC_UI_TEST_ON_DEVICE: \(error)")
        }
    }
}
#endif
