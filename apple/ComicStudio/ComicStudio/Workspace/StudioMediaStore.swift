import Foundation

/// The app's copies of photos on their way into the Studio (EXPERIENCE.md § 6.7): kept until the Studio says it stored
/// them, for a day at most, in the temporary folder, which is never backed up. What to keep is `StudioMediaLedger`'s; this
/// holds the files.
@MainActor
final class StudioMediaStore {
    private var ledger = StudioMediaLedger()
    private let files = StudioMediaFiles()
    private var reading: Task<[StudioMediaLedger.Item], Never>?
    private var isRead = false

    /// A page said hello: how many photos it can be offered again.
    func pageStarted() async -> Int {
        await readOnce()
        remove(ledger.expire(at: Date()))
        ledger.pageStarted()
        return ledger.pendingCount
    }

    /// The photo as the page gets it. With `held`, the app keeps a copy until the page acknowledges it.
    func deliver(_ photo: StudioPickedPhoto, held: Bool) async -> StudioMediaFile {
        switch photo {
        case .unreadable(let name):
            return .unreadable(name: name)
        case .jpeg(let data, let name):
            guard held else { return StudioMediaFile(jpeg: data, name: name, id: nil) }
            await readOnce()
            let item = StudioMediaLedger.Item(id: "m-" + UUID().uuidString.lowercased(), name: name, heldSince: Date())
            guard await files.write(data, id: item.id) else { return StudioMediaFile(jpeg: data, name: name, id: nil) }
            remove(ledger.handOver(item))
            save()
            return StudioMediaFile(jpeg: data, name: name, id: item.id)
        }
    }

    /// The held photos this page does not have yet, oldest first.
    func takePending(max: Int) async -> [StudioMediaFile] {
        await readOnce()
        var delivered: [StudioMediaFile] = []
        for item in ledger.takePending(max: max) {
            if let data = await files.read(id: item.id) {
                delivered.append(StudioMediaFile(jpeg: data, name: item.name, id: item.id))
            } else {
                // The system cleared the temporary folder.
                acknowledge(item.id)
            }
        }
        return delivered
    }

    func acknowledge(_ id: String) {
        let gone = ledger.acknowledge(id)
        guard !gone.isEmpty else { return }
        remove(gone)
        save()
    }

    /// Signing out: nothing of the account's stays.
    func forgetAll() async {
        ledger = StudioMediaLedger()
        isRead = true
        await files.removeAll()
    }

    private func readOnce() async {
        guard !isRead else { return }
        let task = reading ?? Task { [files] in await files.items() }
        reading = task
        let items = await task.value
        guard !isRead else { return }
        isRead = true
        ledger = StudioMediaLedger(items: items)
    }

    private func remove(_ ids: [String]) {
        guard !ids.isEmpty else { return }
        Task { [files] in await files.remove(ids) }
    }

    private func save() {
        let items = ledger.items
        Task { [files] in await files.save(items) }
    }
}

/// The files themselves, read and written off the main thread.
private actor StudioMediaFiles {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("StudioPhotos", isDirectory: true)
    private var list: URL { folder.appendingPathComponent("held.json") }

    func items() -> [StudioMediaLedger.Item] {
        guard let data = try? Data(contentsOf: list) else { return [] }
        return (try? JSONDecoder().decode([StudioMediaLedger.Item].self, from: data)) ?? []
    }

    func save(_ items: [StudioMediaLedger.Item]) {
        guard let data = try? JSONEncoder().encode(items) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: list, options: [.atomic, .completeFileProtection])
    }

    func write(_ data: Data, id: String) -> Bool {
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file(id), options: [.atomic, .completeFileProtection])
            return true
        } catch {
            return false
        }
    }

    func read(id: String) -> Data? {
        try? Data(contentsOf: file(id))
    }

    func remove(_ ids: [String]) {
        for id in ids { try? FileManager.default.removeItem(at: file(id)) }
    }

    func removeAll() {
        try? FileManager.default.removeItem(at: folder)
    }

    private func file(_ id: String) -> URL {
        folder.appendingPathComponent(id + ".jpg")
    }
}
