import Foundation
import UIKit

/// The app's copies of pictures on their way into the Studio (EXPERIENCE.md § 6.7): photos until the Studio says it stored
/// them, and the rest of a scan until the person adds it; both for a day at most, in the temporary folder, which is never
/// backed up. What to keep is `StudioMediaLedger`'s; this holds the files.
@MainActor
final class StudioMediaStore {
    private var ledger = StudioMediaLedger()
    private let files = StudioMediaFiles()
    private var reading: Task<StudioMediaLedger?, Never>?
    private var isRead = false
    /// Numbers the lists that are saved, so an older one never lands on a newer.
    private var lists = 0
    /// Counts the sign-outs: a picture that was still being written then is not kept for the next person.
    private var signOuts = 0

    /// A page said hello: how many photos it can be offered again.
    func pageStarted() async -> Int {
        await readOnce()
        expire()
        ledger.pageStarted()
        return ledger.pendingCount
    }

    /// What has waited for a day goes, also when nobody opens the Studio; so does what the last person left.
    func tidy(for person: String?) async {
        await readOnce()
        expire()
        if let person { drop(ledger.isUsed(by: person)) }
    }

    /// The photo as the page gets it. With `held`, the app keeps a copy until the page acknowledges it.
    func deliver(_ photo: StudioPickedPhoto, held: Bool) async -> StudioMediaFile {
        switch photo {
        case .unreadable(let name):
            return .unreadable(name: name)
        case .jpeg(let data, let name, let isScan):
            guard held, let item = await write(data, name: name, isScan: isScan) else {
                return StudioMediaFile(jpeg: data, name: name, id: nil, isScan: isScan)
            }
            drop(ledger.handOver(item), saves: true)
            return StudioMediaFile(jpeg: data, item: item)
        }
    }

    /// The held photos this page does not have yet, oldest first.
    func takePending(max: Int) async -> [StudioMediaFile] {
        await readOnce()
        var delivered: [StudioMediaFile] = []
        for item in ledger.takePending(max: max) {
            if let data = await files.read(id: item.id) {
                delivered.append(StudioMediaFile(jpeg: data, item: item))
            } else {
                // The system cleared the temporary folder.
                acknowledge(item.id)
            }
        }
        return delivered
    }

    func acknowledge(_ id: String) {
        drop(ledger.acknowledge(id))
    }

    /// Signing out: nothing of the account's stays.
    func forgetAll() async {
        signOuts += 1
        ledger = StudioMediaLedger()
        isRead = true
        lists += 1
        await files.removeAll(asOf: lists)
    }

    // MARK: The rest of a scan

    /// How many pages of the last scan `person` can still add.
    func restCount(for person: String?) async -> Int {
        guard let person else { return 0 }
        await tidy(for: person)
        let missing = await files.missing(ledger.rest(for: person).map(\.id))
        // The system cleared the temporary folder.
        for id in missing { acknowledge(id) }
        return ledger.rest(for: person).count
    }

    /// Keeps these pages for `person`, all of them or none, in place of an earlier rest. They are made and written one at
    /// a time.
    func keepRest(_ range: Range<Int>, of pages: StudioScannedPages, for person: String) async -> Bool {
        let signOuts = signOuts
        var kept: [StudioMediaLedger.Item] = []
        for index in range {
            guard case .jpeg(let data, let name, let isScan) = await pages.photo(at: index),
                  signOuts == self.signOuts, let item = await write(data, name: name, isScan: isScan) else {
                await files.remove(kept.map(\.id))
                return false
            }
            kept.append(item)
        }
        guard !kept.isEmpty else { return false }
        // Without its list a picture is a stray after the next launch. A full device can have room for the pages and none
        // for the list, so that is written before the earlier pages go and the person is told that these are kept.
        var next = ledger
        _ = next.keepRest(kept, of: person)
        lists += 1
        guard let list = next.saved, await files.save(list, as: lists), signOuts == self.signOuts else {
            await files.remove(kept.map(\.id))
            return false
        }
        drop(ledger.keepRest(kept, of: person), saves: true)
        return true
    }

    /// Hands the first `max` waiting pages to the page, which can acknowledge them as any other photo. A page whose copy
    /// is gone is named, not passed over.
    func deliverRest(max: Int, for person: String?) async -> [StudioMediaFile] {
        let signOuts = signOuts
        var delivered: [StudioMediaFile] = []
        for item in ledger.rest(for: person).prefix(max) {
            let data = await files.read(id: item.id)
            guard signOuts == self.signOuts else { return [] }
            if let data {
                drop(ledger.handOver(item), saves: true)
                delivered.append(StudioMediaFile(jpeg: data, item: item))
            } else {
                acknowledge(item.id)
                delivered.append(.unreadable(name: item.name))
            }
        }
        return delivered
    }

    // MARK: The files

    /// Nil when it could not be written, or when its person has signed out meanwhile.
    private func write(_ data: Data, name: String, isScan: Bool) async -> StudioMediaLedger.Item? {
        let signOuts = signOuts
        guard await readOnce() else { return nil }
        let item = StudioMediaLedger.Item(id: "m-" + UUID().uuidString.lowercased(), name: name, heldSince: Date(),
                                          isScan: isScan)
        guard await files.write(data, id: item.id) else { return nil }
        guard signOuts == self.signOuts else {
            await files.remove([item.id])
            return nil
        }
        return item
    }

    /// False while the list cannot be read: the device is locked. It is asked again next time, so nothing in it is lost.
    @discardableResult
    private func readOnce() async -> Bool {
        guard !isRead else { return true }
        let isUnlocked = UIApplication.shared.isProtectedDataAvailable
        let task = reading ?? Task { [files] in await files.open(isUnlocked: isUnlocked) }
        reading = task
        let kept = await task.value
        if reading == task { reading = nil }
        guard !isRead else { return true }
        guard let kept else { return false }
        ledger = kept
        isRead = true
        return true
    }

    private func expire() {
        drop(ledger.expire(at: Date()))
    }

    /// The copies of what the ledger let go. With `saves`, the list has changed in another way too.
    private func drop(_ ids: [String], saves: Bool = false) {
        if !ids.isEmpty { Task { [files] in await files.remove(ids) } }
        guard saves || !ids.isEmpty, let list = ledger.saved else { return }
        lists += 1
        Task { [files, lists] in await files.save(list, as: lists) }
    }
}

/// The files themselves, read and written off the main thread.
private actor StudioMediaFiles {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("StudioPhotos", isDirectory: true)
    private var list: URL { folder.appendingPathComponent("held.json") }
    private var newest = 0

    /// What the list names; a picture it does not name was written just before the app ended, and goes. Nil while the
    /// device is locked.
    func open(isUnlocked: Bool) async -> StudioMediaLedger? {
        #if DEBUG && targetEnvironment(simulator)
        // A test's camera starts without the pages an earlier test left.
        if await StudioCameraStandIn.isOn { removeAll(asOf: 0) }
        #endif
        let saved = try? Data(contentsOf: list)
        guard saved != nil || isUnlocked else { return nil }
        let ledger = saved.map(StudioMediaLedger.init(saved:)) ?? StudioMediaLedger()
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        remove(ledger.strays(among: names.filter { $0.hasSuffix(".jpg") }.map { String($0.dropLast(4)) }))
        return ledger
    }

    /// False when it could not be written; the list that was there before stays then.
    @discardableResult
    func save(_ data: Data, as number: Int) -> Bool {
        // A newer list is there already.
        guard number > newest else { return true }
        newest = number
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: list, options: [.atomic, .completeFileProtection])
            return true
        } catch {
            return false
        }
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

    func missing(_ ids: [String]) -> [String] {
        ids.filter { !FileManager.default.fileExists(atPath: file($0).path) }
    }

    func remove(_ ids: [String]) {
        for id in ids { try? FileManager.default.removeItem(at: file(id)) }
    }

    func removeAll(asOf number: Int) {
        newest = max(newest, number)
        try? FileManager.default.removeItem(at: folder)
    }

    private func file(_ id: String) -> URL {
        folder.appendingPathComponent(id + ".jpg")
    }
}
