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
            && files.values.allSatisfy { $0 > 0 }
    }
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
    /// Counts the changes, so a screen never goes back to an older state that arrives late.
    public private(set) var revision = 0

    private enum CodingKeys: String, CodingKey { case copies }

    public init() {}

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
        for name in gone { copy.files[name] = nil }
        change(copy)
        return gone.sorted()
    }

    /// The person asks to keep it. Nothing happens to a comic that is not written down.
    mutating func ask(_ slug: String, now: Date) {
        guard var copy = copies[slug] else { return }
        if !copy.isAsked { copy.openedAt = now }
        copy.isAsked = true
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

    mutating func stored(_ name: String, bytes: Int, of slug: String) {
        guard var copy = copies[slug], copy.wanted.contains(name) else { return }
        copy.files[name] = max(1, bytes)
        change(copy)
    }

    mutating func lost(_ name: String, of slug: String) {
        guard copies[slug]?.files[name] != nil else { return }
        copies[slug]?.files[name] = nil
        revision += 1
    }

    mutating func read(_ slug: String, now: Date) {
        guard var copy = copies[slug] else { return }
        copy.wasRead = true
        copy.openedAt = max(copy.openedAt, now)
        change(copy)
    }

    mutating func remove(_ slug: String) {
        guard copies.removeValue(forKey: slug) != nil else { return }
        revision += 1
    }

    mutating func removeAll() {
        copies = [:]
        revision += 1
    }

    /// Nothing the app would not have written comes back from the device.
    mutating func dropUnsound() {
        copies = copies.filter { $0.key == $0.value.slug && $0.value.isSound }
        revision += 1
    }

    private mutating func change(_ copy: OfflineCopy) {
        copies[copy.slug] = copy
        revision += 1
    }

    // MARK: Room

    enum Room: Equatable {
        /// It fits once these comics are gone.
        case fits(removing: [String])
        /// The comic alone would take more than there is; it stays as far as it got.
        case full
    }

    /// Room for `bytes` more of a comic. Only comics that keep themselves make room, the one read longest ago first;
    /// never one the person asked for, and never the comic the bytes are for.
    func room(for bytes: Int, of slug: String, limit: Int) -> Room {
        if copies[slug]?.isAsked == true { return .fits(removing: []) }
        guard (copies[slug]?.bytes ?? 0) + bytes <= limit else { return .full }
        var total = automaticBytes + bytes
        var removing: [String] = []
        for copy in automatic.reversed() where copy.slug != slug {
            guard total > limit else { break }
            total -= copy.bytes
            removing.append(copy.slug)
        }
        return .fits(removing: removing)
    }

    /// The comics to remove when there is less room than before.
    func excess(over limit: Int) -> [String] {
        var total = automaticBytes
        var removing: [String] = []
        for copy in automatic.reversed() {
            guard total > limit else { break }
            total -= copy.bytes
            removing.append(copy.slug)
        }
        return removing
    }
}
