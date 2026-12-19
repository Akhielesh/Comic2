import CoreText
import SwiftUI
import UIKit
import UniformTypeIdentifiers

@MainActor
struct ComicExportButton: View {
    let comic: Comic

    @State private var document: ComicPDFDocument?
    @State private var showsExporter = false
    @State private var failure: String?

    init(comic: Comic) {
        self.comic = comic
    }

    var body: some View {
        Button {
            do {
                document = try ComicPDFDocument(comic: comic)
                showsExporter = true
            } catch {
                failure = error.localizedDescription
            }
        } label: {
            Label("Export PDF", systemImage: "square.and.arrow.up")
        }
        .fileExporter(isPresented: $showsExporter, document: document, contentType: .pdf,
                      defaultFilename: defaultFilename) { result in
            document = nil
            if case .failure(let error) = result {
                let nsError = error as NSError
                if nsError.domain != NSCocoaErrorDomain || nsError.code != NSUserCancelledError {
                    failure = error.localizedDescription
                }
            }
        }
        .alert("Couldn’t export PDF", isPresented: Binding(
            get: { failure != nil },
            set: { if !$0 { failure = nil } }
        )) {
            Button("OK") { failure = nil }
        } message: {
            Text(failure ?? "")
        }
    }

    private var defaultFilename: String {
        let invalid = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)
        let parts = comic.title.components(separatedBy: invalid)
        let trimmed = parts.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
        var name = ""
        for character in trimmed {
            guard name.utf8.count + String(character).utf8.count < 200 else { break }
            name.append(character)
        }
        return name.isEmpty ? "Untitled comic" : name
    }
}

private struct ComicPDFDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.pdf] }
    private let bytes: Data

    @MainActor
    init(comic: Comic) throws {
        let file = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString).appendingPathExtension("pdf")
        defer { try? FileManager.default.removeItem(at: file) }
        try ComicPrintLayout.write(comic, to: file)
        bytes = try Data(contentsOf: file, options: .mappedIfSafe)
    }

    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else {
            throw CocoaError(.fileReadCorruptFile)
        }
        bytes = data
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: bytes)
    }
}

@MainActor
private enum ComicPrintLayout {
    static let sheet = CGRect(x: 0, y: 0, width: 612, height: 792)
    static let margin: CGFloat = 36
    static let top: CGFloat = 82
    static let bottom: CGFloat = 762
    static let panelWidth: CGFloat = 540
    static let artHeight: CGFloat = panelWidth / 1.85

    static func write(_ comic: Comic, to url: URL) throws {
        let format = UIGraphicsPDFRendererFormat()
        format.documentInfo = [
            kCGPDFContextTitle as String: comic.title,
            kCGPDFContextAuthor as String: comic.author
        ]
        let renderer = UIGraphicsPDFRenderer(bounds: sheet, format: format)
        var layoutError: Error?
        try renderer.writePDF(to: url) { context in
            do { try draw(comic, in: context) }
            catch { layoutError = error }
        }
        if let layoutError { throw layoutError }
    }

    static func draw(_ comic: Comic, in context: UIGraphicsPDFRendererContext) throws {
        for (pageIndex, page) in comic.pages.enumerated() {
            func beginSheet() -> CGFloat {
                context.beginPage()
                drawHeader(comic, pageIndex: pageIndex)
                return top
            }

            var y = beginSheet()
            for panel in page.panels {
                try autoreleasepool {
                    if bottom - y < artHeight + 44 { y = beginSheet() }
                    let frame = CGRect(x: margin, y: y, width: panelWidth, height: artHeight)
                    try drawArt(panel, palette: comic.palette, in: frame)
                    y = frame.maxY + 8

                    let caption = panel.caption as NSString
                    if caption.length > 0 {
                        // Core Text returns the UTF-16 range that fitted on this sheet.
                        let text = NSAttributedString(string: panel.caption, attributes: [
                            .font: UIFont.systemFont(ofSize: 16, weight: .medium),
                            .foregroundColor: UIColor.black
                        ])
                        let setter = CTFramesetterCreateWithAttributedString(text as CFAttributedString)
                        var start = 0
                        while start < caption.length {
                            if bottom - y < 34 { y = beginSheet() }
                            let rect = CGRect(x: margin, y: y, width: panelWidth, height: bottom - y)
                            let consumed = drawCaption(setter, start: start, in: rect, context: context.cgContext)
                            if consumed.length == 0 {
                                guard y != top else { throw PrintError.unrenderableCaption }
                                y = beginSheet()
                                continue
                            }
                            start += consumed.length
                            y += consumed.height
                            if start < caption.length { y = beginSheet() }
                        }
                    }
                    y += 18
                }
            }
        }
    }

    static func drawHeader(_ comic: Comic, pageIndex: Int) {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineBreakMode = .byTruncatingTail
        (comic.title as NSString).draw(
            in: CGRect(x: margin, y: 25, width: panelWidth, height: 29),
            withAttributes: [.font: UIFont.boldSystemFont(ofSize: 24), .paragraphStyle: paragraph,
                             .foregroundColor: UIColor.black]
        )
        let byline = [comic.author, "Page \(pageIndex + 1) of \(comic.pages.count)"]
            .filter { !$0.isEmpty }.joined(separator: "  ·  ")
        (byline as NSString).draw(
            in: CGRect(x: margin, y: 54, width: panelWidth, height: 18),
            withAttributes: [.font: UIFont.systemFont(ofSize: 12), .paragraphStyle: paragraph,
                             .foregroundColor: UIColor.darkGray]
        )
    }

    static func drawArt(_ panel: ComicPanel, palette: Int, in rect: CGRect) throws {
        if let bytes = panel.imageData, let photo = UIImage(data: bytes),
           photo.size.width > 0, photo.size.height > 0 {
            let ratio = max(rect.width / photo.size.width, rect.height / photo.size.height)
            let size = CGSize(width: photo.size.width * ratio, height: photo.size.height * ratio)
            let context = UIGraphicsGetCurrentContext()
            context?.saveGState()
            context?.clip(to: rect)
            photo.draw(in: CGRect(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2,
                                  width: size.width, height: size.height))
            context?.restoreGState()
        } else {
            let image = ImageRenderer(content: PanelArt(artwork: panel.artwork, palette: palette)
                .frame(width: rect.width, height: rect.height).environment(\.colorScheme, .light))
            image.scale = 2
            guard let art = image.uiImage else { throw PrintError.unrenderableArt }
            art.draw(in: rect)
        }
        UIColor.black.setStroke()
        let edge = UIBezierPath(rect: rect)
        edge.lineWidth = 1.5
        edge.stroke()
    }

    static func drawCaption(_ setter: CTFramesetter, start: Int, in rect: CGRect,
                            context: CGContext) -> (length: Int, height: CGFloat) {
        let path = CGPath(rect: CGRect(origin: .zero, size: rect.size), transform: nil)
        let frame = CTFramesetterCreateFrame(setter, CFRange(location: start, length: 0), path, nil)
        context.saveGState()
        context.translateBy(x: rect.minX, y: rect.maxY)
        context.scaleBy(x: 1, y: -1)
        context.textMatrix = .identity
        CTFrameDraw(frame, context)
        context.restoreGState()

        let count = CFArrayGetCount(CTFrameGetLines(frame))
        var lastOrigin = CGPoint.zero
        if count > 0 {
            CTFrameGetLineOrigins(frame, CFRange(location: count - 1, length: 1), &lastOrigin)
        }
        return (CTFrameGetVisibleStringRange(frame).length,
                min(rect.height, rect.height - lastOrigin.y + 6))
    }
}


private enum PrintError: LocalizedError {
    case unrenderableCaption, unrenderableArt

    var errorDescription: String? {
        switch self {
        case .unrenderableCaption: return "A panel’s caption could not be laid out for printing."
        case .unrenderableArt: return "A panel’s artwork could not be drawn."
        }
    }
}
