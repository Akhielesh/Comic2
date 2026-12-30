import Foundation

/// The comics kept on this device, on disk: one folder for each owner, in it one for each comic with the published
/// answer and its files, and the owner's index (`OfflineShelf`), which holds the rules. A file is written before the
/// index lists it, and one the index does not list is deleted when the folder is opened, so a write that was cut short
/// leaves nothing behind.
///
/// Every call names its owner and does nothing for another than the current one: a page that arrives after signing out
/// is dropped.
public actor OfflineStore {
    public enum Arrival: Equatable, Sendable {
        case kept
        /// Nobody waits for it any more.
        case dropped
        /// It is not the picture or the recording its address promises.
        case unusable
        /// The device could not write it.
        case noRoom
    }

    /// Where downloads put what they have until the store takes it. Emptied whenever the owner changes.
    public nonisolated let arriving: URL?

    private static let index = "index.json"
    private static let publication = "publication.json"
    /// Reading the same comic for a while is written down once a minute.
    private static let readingInterval: TimeInterval = 60

    private let root: URL?
    private let now: @Sendable () -> Date
    private let changed: @Sendable (OfflineOwner, OfflineShelf) -> Void
    private var limit: Int
    private var owner: OfflineOwner?
    private var shelf = OfflineShelf()
    /// Comics that were opened but of which no page has been shown yet. Their page in the Library asks for them too,
    /// and looking at that is not reading.
    private var offered: [OfflineSnapshot] = []

    /// Without a `root` nothing is kept.
    public init(root: URL?, limit: Int = OfflineLimit.standard.bytes, now: @escaping @Sendable () -> Date = { Date() },
                changed: @escaping @Sendable (OfflineOwner, OfflineShelf) -> Void = { _, _ in }) {
        self.root = root
        self.limit = limit
        self.now = now
        self.changed = changed
        arriving = root?.appendingPathComponent("arriving", isDirectory: true)
    }

    // MARK: The owner

    /// Shows this owner's copies, and deletes those of every account that is not signed in any more.
    public func open(_ next: OfflineOwner) {
        guard owner != next else { return }
        owner = next
        offered = []
        shelf = OfflineShelf()
        defer { changed(next, shelf) }
        guard let root else { return }
        for name in next.strangers(among: contents(of: root)) {
            try? FileManager.default.removeItem(at: root.appendingPathComponent(name))
        }
        guard let folder = folder(of: next) else { return }
        if let data = try? Data(contentsOf: folder.appendingPathComponent(Self.index)),
           let kept = try? JSONDecoder().decode(OfflineShelf.self, from: data) {
            shelf = kept
        }
        shelf.dropUnsound()
        tidy(folder)
        // The limit may have been lowered while somebody else's copies were open.
        let extra = shelf.excess(over: limit)
        guard !extra.isEmpty else { return }
        for slug in extra { discard(slug) }
        save()
    }

    /// The index and the folder say the same afterwards.
    private func tidy(_ folder: URL) {
        for copy in shelf.copies.values {
            let here = Set(contents(of: folder.appendingPathComponent(copy.slug)))
            guard here.contains(Self.publication) else {
                shelf.remove(copy.slug)
                continue
            }
            for name in copy.files.keys where !here.contains(name) { shelf.lost(name, of: copy.slug) }
            for name in here where name != Self.publication && copy.files[name] == nil { delete(name, of: copy.slug) }
        }
        for name in contents(of: folder) where name != Self.index && shelf[name] == nil {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }

    public func shelf(for owner: OfflineOwner) -> OfflineShelf? {
        self.owner == owner ? shelf : nil
    }

    // MARK: Reading

    /// The kept comic, as the server sent it.
    public func publication(of slug: String, for owner: OfflineOwner) -> Data? {
        guard self.owner == owner, let copy = shelf[slug], let file = file(Self.publication, of: slug) else { return nil }
        if let data = try? Data(contentsOf: file), data.count == copy.snapshotBytes { return data }
        remove(slug, for: owner)
        return nil
    }

    /// A kept picture or recording. `isReading` when a reader shows it, which is what keeps a comic from being the
    /// oldest one.
    public func data(at url: URL, isReading: Bool, for owner: OfflineOwner) -> Data? {
        guard self.owner == owner, let name = OfflineFile.name(of: url), let slug = shelf.slug(ofFile: name),
              let copy = shelf[slug], let bytes = copy.files[name], let file = file(name, of: slug) else { return nil }
        guard let data = try? Data(contentsOf: file), data.count == bytes else {
            delete(name, of: slug)
            shelf.lost(name, of: slug)
            save()
            return nil
        }
        if isReading, !copy.wasRead || now().timeIntervalSince(copy.openedAt) > Self.readingInterval {
            shelf.read(slug, now: now())
            save()
        }
        return data
    }

    /// The ones of `urls` that are not here.
    public func missing(from urls: [URL], for owner: OfflineOwner) -> [URL] {
        guard self.owner == owner else { return urls }
        return urls.filter { url in
            guard let name = OfflineFile.name(of: url), let slug = shelf.slug(ofFile: name) else { return true }
            return shelf[slug]?.files[name] == nil
        }
    }

    /// The ones of `urls` that belong to a comic that is written down, are not here and have room: what is worth
    /// fetching ahead of the reader. Nothing for a comic that is not kept.
    public func wanted(from urls: [URL], for owner: OfflineOwner) -> [URL] {
        guard self.owner == owner else { return [] }
        return urls.filter { url in
            guard let name = OfflineFile.name(of: url), let slug = shelf.slug(ofFile: name),
                  shelf[slug]?.files[name] == nil else { return false }
            return shelf.room(for: 1, of: slug, limit: limit) != .full
        }
    }

    // MARK: A comic keeps itself while it is read

    /// A comic was opened and this is how it is published now. A copy that is here is renewed; another one is written
    /// down with its first page. True when the copy now shows other files than before.
    @discardableResult
    public func offer(_ snapshot: OfflineSnapshot, for owner: OfflineOwner) -> Bool {
        guard self.owner == owner, folder(of: owner) != nil else { return false }
        if let before = shelf[snapshot.slug]?.wanted {
            guard write(snapshot) else { return false }
            save()
            return shelf[snapshot.slug]?.wanted != before
        }
        offered.removeAll { $0.slug == snapshot.slug }
        offered = offered.suffix(3) + [snapshot]
        return false
    }

    /// The answer about a comic nobody has opened. It takes out of the copy what the comic no longer shows. When the
    /// comic has new pages instead, the copy stays as it is until the comic is opened: they are not here, so without a
    /// connection there would be nothing in place of the old ones. A withheld page goes at once either way.
    /// `kept` is what the snapshot was made from, when that was the copy's own answer: a newer one stays.
    @discardableResult
    public func check(_ snapshot: OfflineSnapshot, madeFrom kept: Data? = nil, for owner: OfflineOwner) -> Bool {
        guard self.owner == owner, let copy = shelf[snapshot.slug] else { return false }
        if let kept, publication(of: snapshot.slug, for: owner) != kept { return false }
        let hasNewFiles = !Set(snapshot.files.compactMap(OfflineFile.name(of:))).isSubset(of: copy.wanted)
        guard !hasNewFiles || snapshot.withholdsPages else { return false }
        return offer(snapshot, for: owner)
    }

    /// A page the reader has downloaded, as long as there is room for it.
    public func keep(_ data: Data, at url: URL, for owner: OfflineOwner) {
        guard self.owner == owner, let name = OfflineFile.name(of: url),
              OfflineFile.matches(name, head: data.prefix(12), bytes: data.count) else { return }
        let known = shelf.slug(ofFile: name)
        let waiting = known == nil ? offered.last { $0.files.contains(url) } : nil
        guard let slug = known ?? waiting?.slug, shelf[slug]?.files[name] == nil else { return }
        let bytes = data.count + (waiting?.data.count ?? 0)
        guard case .fits(let removing) = shelf.room(for: bytes, of: slug, limit: limit) else { return }
        for old in removing { discard(old) }
        if let waiting {
            guard write(waiting) else { return }
            offered.removeAll { $0.slug == slug }
        }
        if let file = file(name, of: slug), (try? data.write(to: file, options: Self.writing)) != nil {
            shelf.stored(name, bytes: data.count, of: slug)
        }
        shelf.read(slug, now: now())
        save()
    }

    // MARK: Keep offline

    /// The person asked for the whole comic. What is still missing has to be downloaded; nil when it could not even be
    /// written down.
    public func ask(_ snapshot: OfflineSnapshot, for owner: OfflineOwner) -> [URL]? {
        guard self.owner == owner, folder(of: owner) != nil, write(snapshot) else { return nil }
        offered.removeAll { $0.slug == snapshot.slug }
        shelf.ask(snapshot.slug, now: now())
        save()
        return missing(of: snapshot.slug, for: owner)
    }

    public func missing(of slug: String, for owner: OfflineOwner) -> [URL] {
        guard self.owner == owner else { return [] }
        return shelf[slug]?.missing.compactMap(OfflineFile.url(of:)) ?? []
    }

    /// Takes a downloaded file in. The file at `source` is gone afterwards, whatever becomes of it.
    public func bring(_ source: URL, at url: URL, of slug: String, for owner: OfflineOwner) -> Arrival {
        defer { try? FileManager.default.removeItem(at: source) }
        guard self.owner == owner, let copy = shelf[slug], copy.isAsked, let name = OfflineFile.name(of: url),
              copy.wanted.contains(name), let file = file(name, of: slug) else { return .dropped }
        guard copy.files[name] == nil else { return .kept }
        guard let handle = try? FileHandle(forReadingFrom: source) else { return .unusable }
        let head = (try? handle.read(upToCount: 12)) ?? Data()
        try? handle.close()
        let bytes = (try? source.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        guard OfflineFile.matches(name, head: head, bytes: bytes) else { return .unusable }
        do {
            try? FileManager.default.removeItem(at: file)
            try FileManager.default.moveItem(at: source, to: file)
        } catch {
            return .noRoom
        }
        Self.protect(file)
        shelf.stored(name, bytes: bytes, of: slug)
        save()
        return .kept
    }

    /// The person stopped the download: what was only downloaded for it goes, and a comic that was read stays as far
    /// as there is room.
    public func stopAsking(_ slug: String, for owner: OfflineOwner) {
        guard self.owner == owner else { return }
        if shelf.stopAsking(slug) { deleteFolder(of: slug) }
        for old in shelf.excess(over: limit) { discard(old) }
        save()
    }

    // MARK: Removing

    /// True when there was a copy.
    @discardableResult
    public func remove(_ slug: String, for owner: OfflineOwner) -> Bool {
        guard self.owner == owner else { return false }
        offered.removeAll { $0.slug == slug }
        guard shelf[slug] != nil else { return false }
        discard(slug)
        save()
        return true
    }

    public func removeAll(for owner: OfflineOwner) {
        guard self.owner == owner else { return }
        offered = []
        for slug in shelf.copies.keys { deleteFolder(of: slug) }
        shelf.removeAll()
        save()
    }

    public func setLimit(_ bytes: Int) {
        limit = bytes
        let removing = shelf.excess(over: limit)
        guard !removing.isEmpty else { return }
        for old in removing { discard(old) }
        save()
    }

    // MARK: Files

    #if os(iOS)
    private static let writing: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    #else
    private static let writing: Data.WritingOptions = [.atomic]
    #endif

    /// Writes the comic down as it is published now, and deletes what it no longer shows.
    private func write(_ snapshot: OfflineSnapshot) -> Bool {
        guard let folder = folder(of: snapshot.slug), let file = file(Self.publication, of: snapshot.slug) else {
            return false
        }
        // The usual answer: nothing has changed since.
        if let copy = shelf[snapshot.slug], copy.wanted == snapshot.files.compactMap(OfflineFile.name(of:)),
           copy.pageFiles == snapshot.pageFiles, copy.snapshotBytes == snapshot.data.count,
           copy.lettersOnline == snapshot.lettersOnline,
           (try? Data(contentsOf: file)) == snapshot.data { return true }
        do {
            try Self.makeFolder(folder)
            // Never two states at once: until the new answer is written the old one and its files stay.
            try snapshot.data.write(to: file, options: Self.writing)
        } catch {
            if shelf[snapshot.slug] == nil { deleteFolder(of: snapshot.slug) }
            return false
        }
        for name in shelf.take(snapshot, now: now()) { delete(name, of: snapshot.slug) }
        return true
    }

    private func save() {
        guard let owner else { return }
        defer { changed(owner, shelf) }
        guard let folder = folder(of: owner), let data = try? JSONEncoder().encode(shelf) else { return }
        try? Self.makeFolder(folder)
        try? data.write(to: folder.appendingPathComponent(Self.index), options: Self.writing)
    }

    private func discard(_ slug: String) {
        shelf.remove(slug)
        deleteFolder(of: slug)
    }

    private func deleteFolder(of slug: String) {
        if let folder = folder(of: slug) { try? FileManager.default.removeItem(at: folder) }
    }

    private func delete(_ name: String, of slug: String) {
        if let file = file(name, of: slug) { try? FileManager.default.removeItem(at: file) }
    }

    private func folder(of owner: OfflineOwner) -> URL? {
        owner.folder.flatMap { root?.appendingPathComponent($0, isDirectory: true) }
    }

    private func folder(of slug: String) -> URL? {
        owner.flatMap { folder(of: $0) }?.appendingPathComponent(slug, isDirectory: true)
    }

    private func file(_ name: String, of slug: String) -> URL? {
        folder(of: slug)?.appendingPathComponent(name)
    }

    private func contents(of folder: URL) -> [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
    }

    /// A folder whose files are left out of backups: everything in it can be downloaded again.
    public static func makeFolder(_ folder: URL) throws {
        #if os(iOS)
        try FileManager.default.createDirectory(
            at: folder, withIntermediateDirectories: true,
            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
        )
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        #else
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #endif
    }

    private static func protect(_ file: URL) {
        #if os(iOS)
        try? FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: file.path
        )
        #endif
    }
}
