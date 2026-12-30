import Foundation

/// A published comic as it is kept: the server's answer without the pages it withheld, and the files it shows.
public struct OfflineSnapshot: Equatable, Sendable {
    public let slug: String
    public let title: String
    public let rating: String
    public let data: Data
    /// The cover and the pages in reading order, then the recordings of its lines.
    public let files: [URL]
    /// The pictures of each page, by name: a page can be made of several, and two pages can share one. nil where each
    /// picture is a page.
    let pageFiles: [[String]]?
    /// Some of its lettering is drawn by the web's layout only, which needs a connection.
    public let lettersOnline: Bool
    /// The studio took a page out of it for safety.
    var withholdsPages: Bool { data.range(of: Data(#""withheld""#.utf8)) != nil }

    /// nil for a comic that is not kept: one the Library could not show, or one with a file from anywhere else.
    /// `pages` has the pictures of each page with a number that has any, all of them among `pictures`.
    public init?(slug: String, title: String, rating: String?, data: Data, pictures: [URL], pages: [[URL]]? = nil,
                 recordings: [URL], lettersOnline: Bool = false) {
        guard LibraryComic.isSlug(slug), let rating, LibraryComic.ratings.contains(rating), !data.isEmpty else {
            return nil
        }
        var seen: Set<String> = []
        var files: [URL] = []
        for url in pictures + recordings {
            guard let name = OfflineFile.name(of: url) else { return nil }
            if seen.insert(name).inserted { files.append(url) }
        }
        self.slug = slug
        self.title = title
        self.rating = rating
        self.data = data
        self.files = files
        pageFiles = pages?.map { $0.compactMap(OfflineFile.name(of:)).filter(seen.contains) }.filter { !$0.isEmpty }
        self.lettersOnline = lettersOnline
    }
}

/// What this device has of one comic.
public struct OfflineCopy: Codable, Equatable, Identifiable, Sendable {
    public let slug: String
    public fileprivate(set) var title: String
    public fileprivate(set) var rating: String
    fileprivate(set) var snapshotBytes: Int
    /// Every file the comic shows, by name: the pictures in reading order, then the recordings.
    fileprivate(set) var wanted: [String]
    /// The pictures of each page with a number. nil in a copy from before pages could have several: there each picture is
    /// a page.
    fileprivate(set) var pageFiles: [[String]]?
    /// The ones that are here, with their sizes.
    fileprivate(set) var files: [String: Int] = [:]
    /// The ones of them that nobody has looked at yet: the reader fetched them ahead (`ReadingAhead`). They are the first
    /// to go when room is needed. nil for none, as in a copy from before there were any.
    private(set) var ahead: Set<String>?
    /// Without a connection its art shows without some of its lettering, whose words are in the transcript.
    public fileprivate(set) var lettersOnline = false
    /// The person asked to keep it. Otherwise it keeps itself, only because it was read.
    public fileprivate(set) var isAsked = false
    /// It has been read on this device, so it stays when the person takes the request back.
    fileprivate(set) var wasRead = false
    /// When it was last read, or asked for.
    public fileprivate(set) var openedAt: Date

    public var id: String { slug }
    public var bytes: Int { files.values.reduce(snapshotBytes, +) }
    public var missing: [String] { wanted.filter { files[$0] == nil } }
    public var isWhole: Bool { wanted.allSatisfy { files[$0] != nil } }
    public var fileCount: Int { wanted.count }
    public var keptFileCount: Int { wanted.count - missing.count }
    /// The pages with a picture, counted as the Library and the reader count them: without the cover, and without the
    /// page about the cast.
    public var pageCount: Int { pages.count }
    /// Without one of its pictures a page does not show.
    public var keptPageCount: Int { pages.filter { $0.allSatisfy { files[$0] != nil } }.count }
    private var pages: [[String]] {
        pageFiles ?? wanted.filter { !OfflineFile.isRecording($0) && !OfflineFile.isCover($0) }.map { [$0] }
    }

    /// The comic as this copy knows it, for one the catalog here does not have. Its cover is found by the public
    /// address, as every cover is, so the kept file shows without a connection.
    public var card: LibraryComic? {
        guard let link = DreamStreamHosts.publicComicLink(slug) else { return nil }
        let original = StudioOriginals.edition(slug)
        return LibraryComic(id: slug, link: link, title: title, rating: rating, pages: pageCount > 0 ? pageCount : nil,
                            cover: wanted.first(where: OfflineFile.isCover).flatMap(OfflineFile.url(of:)),
                            isLandscape: original?.isLandscape == true,
                            readsRightToLeft: original?.readsRightToLeft == true, isOriginal: original != nil)
    }

    /// A copy read back from the device is used only when everything in it could have been written by the app.
    var isSound: Bool {
        LibraryComic.isSlug(slug) && LibraryComic.ratings.contains(rating) && snapshotBytes > 0
            && wanted.allSatisfy(OfflineFile.isName) && Set(files.keys).isSubset(of: wanted)
            && Set((pageFiles ?? []).joined()).isSubset(of: wanted)
            && files.values.allSatisfy { $0 > 0 } && (ahead ?? []).isSubset(of: files.keys)
    }

    var aheadBytes: Int { (ahead ?? []).reduce(0) { $0 + (files[$1] ?? 0) } }

    fileprivate mutating func hold(_ name: String, bytes: Int, isAhead: Bool) {
        files[name] = max(1, bytes)
        if isAhead && !isAsked { ahead = (ahead ?? []).union([name]) } else { use(name) }
    }

    fileprivate mutating func drop(_ name: String) {
        files[name] = nil
        use(name)
    }

    /// It is not only here for later any more.
    fileprivate mutating func use(_ name: String) {
        guard ahead?.remove(name) != nil else { return }
        if ahead?.isEmpty == true { ahead = nil }
    }

    fileprivate mutating func useAll() { ahead = nil }
}

/// How a comic stands, for the control that keeps it and for the Downloads page.
public enum OfflineState: Equatable, Sendable {
    /// Not asked for. It may still have pages here from being read.
    case notKept
    /// It goes on by itself once the connection allows it.
    case downloading(done: Int, of: Int, OfflinePermission)
    /// It stopped before everything was here. Only the person starts it again.
    case unfinished
    case kept
}

/// One owner's copies and the rules for them: what is written down, what makes room, what is removed. It only decides;
/// `OfflineStore` does what it says to the files.
public struct OfflineShelf: Codable, Equatable, Sendable {
    public private(set) var copies: [String: OfflineCopy] = [:]
    /// The series that are kept as a whole and of which nobody has heard the end yet.
    public private(set) var batches: [String: OfflineBatch] = [:]
    /// Counts the changes, so a screen never goes back to an older state that arrives late.
    public private(set) var revision = 0

    private enum CodingKeys: String, CodingKey { case copies, batches }

    public init() {}

    public init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        copies = try fields.decode([String: OfflineCopy].self, forKey: .copies)
        // An index from before there were any has none, and one that cannot be read costs a note, not the copies.
        batches = (try? fields.decode([String: OfflineBatch].self, forKey: .batches)) ?? [:]
    }

    /// The comics the person asked for, then the ones that keep themselves; the latest first in both.
    public var asked: [OfflineCopy] { sorted { $0.isAsked } }
    public var automatic: [OfflineCopy] { sorted { !$0.isAsked } }

    /// What can be read without a connection, in that order: every comic with a page here that the person has not
    /// hidden.
    public func readable(without hidden: Set<String> = []) -> [OfflineCopy] {
        (asked + automatic).filter { $0.keptPageCount > 0 && !hidden.contains($0.slug) }
    }

    public var bytes: Int { copies.values.reduce(0) { $0 + $1.bytes } }
    public var automaticBytes: Int { copies.values.reduce(0) { $0 + ($1.isAsked ? 0 : $1.bytes) } }

    private func sorted(_ isIncluded: (OfflineCopy) -> Bool) -> [OfflineCopy] {
        copies.values.filter(isIncluded).sorted { ($0.openedAt, $0.slug) > ($1.openedAt, $1.slug) }
    }

    public subscript(slug: String) -> OfflineCopy? { copies[slug] }

    /// `download` is what the running download of it may do; nil when there is none.
    public func state(of slug: String, download: OfflinePermission?) -> OfflineState {
        guard let copy = copies[slug], copy.isAsked else { return .notKept }
        if copy.isWhole { return .kept }
        guard let download else { return .unfinished }
        return .downloading(done: copy.keptFileCount, of: copy.fileCount, download)
    }

    /// The comic a file belongs to.
    func slug(ofFile name: String) -> String? {
        copies.first { $0.value.wanted.contains(name) }?.key
    }

    // MARK: Changes. Each says which files are no longer needed.

    /// Writes down the comic as it is published now. A file it no longer shows, a page withheld since among them, is
    /// not kept any longer.
    mutating func take(_ snapshot: OfflineSnapshot, now: Date) -> [String] {
        let wanted = snapshot.files.compactMap(OfflineFile.name(of:))
        var copy = copies[snapshot.slug]
            ?? OfflineCopy(slug: snapshot.slug, title: snapshot.title, rating: snapshot.rating, snapshotBytes: 0,
                           wanted: wanted, openedAt: now)
        let gone = Set(copy.files.keys).subtracting(wanted)
        copy.title = snapshot.title
        copy.rating = snapshot.rating
        copy.snapshotBytes = snapshot.data.count
        copy.wanted = wanted
        copy.pageFiles = snapshot.pageFiles
        copy.lettersOnline = snapshot.lettersOnline
        for name in gone { copy.drop(name) }
        change(copy)
        return gone.sorted()
    }

    /// The person asks to keep it. Nothing happens to a comic that is not written down.
    mutating func ask(_ slug: String, now: Date) {
        guard var copy = copies[slug] else { return }
        if !copy.isAsked { copy.openedAt = now }
        copy.isAsked = true
        copy.useAll()
        change(copy)
    }

    /// The person takes it back before it is whole. True when the copy goes with it: a comic that was read stays as
    /// far as it was read, and as long as there is room.
    mutating func stopAsking(_ slug: String) -> Bool {
        guard var copy = copies[slug] else { return false }
        guard copy.wasRead else {
            remove(slug)
            return true
        }
        copy.isAsked = false
        change(copy)
        return false
    }

    /// `isAhead` for a page that has not been shown yet.
    mutating func stored(_ name: String, bytes: Int, of slug: String, isAhead: Bool = false) {
        guard var copy = copies[slug], copy.wanted.contains(name) else { return }
        copy.hold(name, bytes: bytes, isAhead: isAhead)
        change(copy)
    }

    mutating func lost(_ name: String, of slug: String) {
        guard var copy = copies[slug], copy.files[name] != nil else { return }
        copy.drop(name)
        change(copy)
    }

    /// `name` is the file that was looked at.
    mutating func read(_ slug: String, _ name: String? = nil, now: Date) {
        guard var copy = copies[slug] else { return }
        copy.wasRead = true
        copy.openedAt = max(copy.openedAt, now)
        if let name { copy.use(name) }
        change(copy)
    }

    mutating func remove(_ slug: String) {
        guard copies.removeValue(forKey: slug) != nil else { return }
        revision += 1
    }

    mutating func removeAll() {
        copies = [:]
        batches = [:]
        revision += 1
    }

    /// Nothing the app would not have written comes back from the device.
    mutating func dropUnsound() {
        copies = copies.filter { $0.key == $0.value.slug && $0.value.isSound }
        batches = batches.filter { $0.key == $0.value.id && $0.value.isSound }
        revision += 1
    }

    private mutating func change(_ copy: OfflineCopy) {
        copies[copy.slug] = copy
        revision += 1
    }

    // MARK: Several at once

    mutating func begin(_ batch: OfflineBatch) {
        batches[batch.id] = batch
        revision += 1
    }

    /// The person took one comic back, so the end is not about it any more.
    mutating func leaveBatches(_ slug: String) {
        guard batches.values.contains(where: { $0.comics.contains(slug) }) else { return }
        batches = batches.compactMapValues { batch in
            var batch = batch
            batch.leave(slug)
            return batch.comics.isEmpty ? nil : batch
        }
        revision += 1
    }

    /// It is over, or it was taken back. The answer is what there is to say, for one to say it.
    mutating func end(_ id: String) -> OfflineBatch.Result? {
        guard let batch = batches.removeValue(forKey: id) else { return nil }
        revision += 1
        let kept = batch.comics.filter { copies[$0].map { $0.isAsked && $0.isWhole } ?? false }.count
        return OfflineBatch.Result(isCollection: batch.isCollection, kept: kept, total: batch.comics.count + batch.refused)
    }

    // MARK: Room

    /// A page that was fetched ahead and that nobody has looked at.
    struct AheadFile: Equatable {
        let slug: String
        let name: String
    }

    enum Room: Equatable {
        /// It fits once these comics are gone, and these files of others.
        case fits(removing: [String], ahead: [AheadFile] = [])
        /// The comic alone would take more than there is; it stays as far as it got.
        case full
    }

    /// Room for `bytes` more of a comic. Pages that were only fetched ahead go first, then whole comics that keep
    /// themselves; the one read longest ago first in both. Never a comic the person asked for, and nothing somebody has
    /// read of the comic the bytes are for. `isAhead` when the bytes are such a page themselves: then the comic's other
    /// ones stay too.
    func room(for bytes: Int, of slug: String, limit: Int, isAhead: Bool = false) -> Room {
        let own = copies[slug]
        if own?.isAsked == true { return .fits(removing: []) }
        guard (own?.bytes ?? 0) + bytes - (isAhead ? 0 : own?.aheadBytes ?? 0) <= limit else { return .full }
        let leaving = leaving(over: automaticBytes + bytes - limit, for: slug, usesOwnAhead: !isAhead)
        return .fits(removing: leaving.comics, ahead: leaving.files)
    }

    /// Every page that was only fetched ahead.
    var aheadFiles: [AheadFile] {
        copies.values.flatMap { copy in (copy.ahead ?? []).map { AheadFile(slug: copy.slug, name: $0) } }
    }

    /// The comics to remove when there is less room than before, and before them the files.
    func excess(over limit: Int) -> [String] { leaving(over: automaticBytes - limit).comics }
    func aheadExcess(over limit: Int) -> [AheadFile] { leaving(over: automaticBytes - limit).files }

    /// What goes so that `excess` bytes are free. Of the pages fetched ahead the last ones of a comic go first. The ones
    /// of the comic that needs the room stay longest: it is the one that is open.
    private func leaving(over excess: Int, for slug: String? = nil,
                         usesOwnAhead: Bool = false) -> (files: [AheadFile], comics: [String]) {
        var excess = excess
        guard excess > 0 else { return ([], []) }
        let others = automatic.reversed().filter { $0.slug != slug }
        var files: [AheadFile] = []
        var freed: [String: Int] = [:]
        func dropAhead(of copy: OfflineCopy) {
            guard let ahead = copy.ahead else { return }
            for name in copy.wanted.reversed() where excess > 0 && ahead.contains(name) {
                let bytes = copy.files[name] ?? 0
                excess -= bytes
                freed[copy.slug, default: 0] += bytes
                files.append(AheadFile(slug: copy.slug, name: name))
            }
        }
        for copy in others { dropAhead(of: copy) }
        var comics: [String] = []
        for copy in others {
            guard excess > 0 else { break }
            excess -= copy.bytes - freed[copy.slug, default: 0]
            comics.append(copy.slug)
        }
        if usesOwnAhead, let slug, let own = copies[slug] { dropAhead(of: own) }
        return (files.filter { !comics.contains($0.slug) }, comics)
    }
}
