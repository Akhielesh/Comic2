#if canImport(ComicKit)
import ComicKit
#endif
import CoreGraphics
import Foundation

/// A page the app draws whole, as one picture: its frames and what they show, overlays, letters, the design's paper and
/// words. The engine plans it, its pictures come by their names, and it is painted once all of them are here. A page is
/// never shown with one of them missing.
enum SheetPicture {
    enum Problem: Error, Equatable {
        /// The app does not draw this page. Its drawing is still there to look at.
        case cannot(SheetDrawing.Cannot)
        /// The file with this name is no picture.
        case unreadable(String)
    }

    /// Pictures asked for at the same time.
    private static let together = 4

    /// Draws the page, or only its small copy, whose longest side is `smallPixels`. `file` gives the picture at an
    /// address, and what it throws is thrown on.
    static func make(_ sheet: PageSheet, place: LetterPlace, onlySmall: Bool = false,
                     smallPixels: Int = LetteredPicture.smallPixels, engine: LetterEngine = .shared,
                     file: @escaping @Sendable (URL) async throws -> Data) async throws -> LetteredPicture {
        var page = try await planned(sheet.letters, aspect: 0, place: place, engine: engine)
        let needed = try page.sheet.pictures.map { picture -> PageSheet.Picture in
            // One without an address that could be trusted.
            guard let url = sheet.url(of: picture.name) else { throw Problem.cannot(.picture) }
            return PageSheet.Picture(name: picture.name, url: url)
        }
        let files = try await load(needed, file: file)
        // The document knows how large the drawing was. Where its file has another shape, the page takes the file's.
        if let drawn = page.sheet.drawn, let data = files[drawn.name] {
            guard let source = try? ArtSource(data) else { throw Problem.unreadable(drawn.name) }
            if drawn.isAnother(than: source.aspect) {
                page = try await planned(sheet.letters, aspect: source.aspect, place: place, engine: engine)
            }
        }
        return try await SheetPress.shared.paint(page, files: files, place: place, onlySmall: onlySmall, smallPixels: smallPixels)
    }

    private static func planned(_ letters: LetterSource, aspect: Double, place: LetterPlace,
                                engine: LetterEngine) async throws -> LetterEngine.Page {
        let answer = await engine.page(letters, aspect: aspect, place: place)
        try Task.checkCancellation()
        switch answer {
        case .success(let page): return page
        case .failure(let reason): throw Problem.cannot(reason)
        }
    }

    private static func load(_ pictures: [PageSheet.Picture],
                             file: @escaping @Sendable (URL) async throws -> Data) async throws -> [String: Data] {
        try await withThrowingTaskGroup(of: (String, Data).self) { group in
            var files: [String: Data] = [:]
            var rest = pictures[...]
            for picture in rest.prefix(together) { group.addTask { (picture.name, try await file(picture.url)) } }
            rest = rest.dropFirst(together)
            while let (name, data) = try await group.next() {
                files[name] = data
                if let picture = rest.popFirst() { group.addTask { (picture.name, try await file(picture.url)) } }
            }
            return files
        }
    }
}

/// Paints one sheet at a time, on a thread of its own: a page can need several large pictures, and two such pages at
/// once would need them all at once.
private actor SheetPress {
    static let shared = SheetPress()

    private let queue = DispatchSerialQueue(label: "ai.dreamstreamstudio.comicstudio.sheets", qos: .userInitiated)
    nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

    func paint(_ page: LetterEngine.Page, files: [String: Data], place: LetterPlace, onlySmall: Bool,
               smallPixels: Int) throws -> LetteredPicture {
        // Turned past while others were painted.
        try Task.checkCancellation()
        return try autoreleasepool {
            let drawing = page.sheet.drawing
            let aspect = drawing.width / drawing.height
            let smallSize = LetteredPicture.small(aspect: aspect, side: smallPixels)
            let picture = try sheet(page, size: onlySmall ? smallSize : place.pixels(aspect: aspect), files: files)
            let small = try onlySmall ? picture : LetteredPicture.sheet(smallSize, over: picture)
            return LetteredPicture(picture: onlySmall ? nil : picture, small: small, hasLetters: true, panels: page.sheet.panels,
                                   lines: drawing.lines)
        }
    }

    private func sheet(_ page: LetterEngine.Page, size: (width: Int, height: Int), files: [String: Data]) throws -> CGImage {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: size.width, height: size.height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: space, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue
                                          | CGBitmapInfo.byteOrder32Little.rawValue) else { throw LetteredPicture.Problem.noPicture }
        context.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height))
        let pictures = PicturesInUse(page.sheet, scale: Double(size.width) / page.sheet.drawing.width, files: files)
        LetterPainter.paint(page.sheet.drawing, with: page.faces, in: context) { pictures.picture($0) }
        if let name = pictures.unreadable { throw SheetPicture.Problem.unreadable(name) }
        guard let result = context.makeImage() else { throw LetteredPicture.Problem.noPicture }
        return result
    }
}

/// The pictures of a sheet, read when they are first painted and let go after the last time.
private final class PicturesInUse {
    private let needs: [String: SheetDrawing.Picture]
    private let scale: Double
    private let files: [String: Data]
    private var uses: [String: Int] = [:]
    private var pictures: [String: CGImage] = [:]
    private(set) var unreadable: String?

    init(_ sheet: SheetDrawing, scale: Double, files: [String: Data]) {
        needs = Dictionary(sheet.pictures.map { ($0.name, $0) }) { first, _ in first }
        self.scale = scale
        self.files = files
        count(sheet.drawing.commands)
    }

    private func count(_ commands: [LetterCommand]) {
        for command in commands {
            switch command.action {
            case .picture(let picture): uses[picture.name, default: 0] += 1
            case .layer(_, _, let inside): count(inside)
            default: break
            }
        }
    }

    func picture(_ name: String) -> CGImage? {
        // The sheet is not shown once a picture failed, so nothing more is read for it.
        guard unreadable == nil else { return nil }
        guard let picture = pictures[name] ?? read(name) else {
            unreadable = name
            return nil
        }
        let left = uses[name, default: 1] - 1
        uses[name] = left
        pictures[name] = left > 0 ? picture : nil
        return picture
    }

    private func read(_ name: String) -> CGImage? {
        guard let need = needs[name], let data = files[name], let source = try? ArtSource(data) else { return nil }
        return try? source.picture(longestSide: need.pixels(aspect: source.aspect, scale: scale))
    }
}
