#if canImport(ComicKit)
import ComicKit
#endif
import CoreGraphics
import CoreText
import Foundation

/// Paints a page's letters, or a whole page, with Core Graphics, command by command, as a canvas would.
/// lettering/proof/replay.ts does the same on a canvas, where it is compared with the web's own page pixel by pixel.
struct LetterPainter {
    private let context: CGContext
    private let faces: LetterFaces
    private let picture: (String) -> CGImage?

    /// Paints `drawing` over what is already in `context`, as large as the whole of it. The context has its corner at
    /// the bottom left, as a new one does. `picture` gives each picture when its turn comes, once for every time it is
    /// painted; what it has none for is left out.
    static func paint(_ drawing: LetterDrawing, with faces: LetterFaces, in context: CGContext,
                      picture: @escaping (String) -> CGImage? = { _ in nil }) {
        context.saveGState()
        defer { context.restoreGState() }
        // The commands count from the top left.
        context.translateBy(x: 0, y: CGFloat(context.height))
        context.scaleBy(x: CGFloat(context.width) / CGFloat(drawing.width), y: -CGFloat(context.height) / CGFloat(drawing.height))
        context.setAllowsAntialiasing(true)
        context.setShouldAntialias(true)
        context.setMiterLimit(10)
        context.interpolationQuality = .high
        LetterPainter(context: context, faces: faces, picture: picture).paint(drawing.commands)
    }

    private func paint(_ commands: [LetterCommand]) {
        for command in commands {
            context.saveGState()
            if clip(to: command.clips) {
                context.concatenate(CGAffineTransform(command.matrix))
                context.setBlendMode(CGBlendMode(command.blend))
                paint(command.action)
            }
            context.restoreGState()
        }
    }

    /// False when nothing at all is left to paint in.
    private func clip(to clips: [LetterClip]) -> Bool {
        for clip in clips {
            let path = CGPath.path(clip.path, in: CGAffineTransform(clip.matrix))
            guard !path.isEmpty else { return false }
            context.addPath(path)
            context.clip()
        }
        return true
    }

    private func paint(_ action: LetterCommand.Action) {
        switch action {
        case .fill(let path, let paint):
            fill(.path(path), with: paint, rule: path.isEvenOdd ? .evenOdd : .winding)
        case .picture(let picture):
            draw(picture)
        case .stroke(let path, let paint, let pen):
            stroke(.path(path), with: paint, pen: pen)
        case .text(let text, let paint):
            let glyphs = glyphs(of: text)
            draw(glyphs.pictures, opacity: paint.opacity)
            fill(glyphs.outlines, with: paint)
        case .outline(let text, let paint, let pen):
            stroke(glyphs(of: text).outlines, with: paint, pen: pen)
        case .cut(let path):
            context.setBlendMode(.destinationOut)
            context.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1))
            context.addPath(.path(path))
            context.fillPath()
        case .layer(let frame, let opacity, let commands):
            let frame = CGRect(x: frame.x, y: frame.y, width: frame.width, height: frame.height)
            context.clip(to: frame)
            context.setAlpha(CGFloat(opacity))
            // The opacity and the blend are for the whole of it. Each command inside sets its own.
            context.beginTransparencyLayer(in: frame, auxiliaryInfo: nil)
            paint(commands)
            context.endTransparencyLayer()
        }
    }

    // MARK: Paint

    private func fill(_ path: CGPath, with paint: LetterPaint, rule: CGPathFillRule = .winding) {
        guard !path.isEmpty else { return }
        context.addPath(path)
        switch paint {
        case .colour(let colour):
            context.setFillColor(colour.cgColor)
            context.fillPath(using: rule)
        case .gradient(let start, let end, let stops, let opacity):
            context.clip(using: rule)
            shade(from: start, to: end, stops: stops, opacity: opacity)
        }
    }

    private func stroke(_ path: CGPath, with paint: LetterPaint, pen: LetterPen) {
        guard !path.isEmpty else { return }
        context.setLineWidth(CGFloat(pen.width))
        switch pen.join {
        case .round: context.setLineJoin(.round)
        case .miter: context.setLineJoin(.miter)
        case .bevel: context.setLineJoin(.bevel)
        }
        switch pen.cap {
        case .butt: context.setLineCap(.butt)
        case .round: context.setLineCap(.round)
        case .square: context.setLineCap(.square)
        }
        context.setLineDash(phase: 0, lengths: pen.dash.map { CGFloat($0) })
        context.addPath(path)
        switch paint {
        case .colour(let colour):
            context.setStrokeColor(colour.cgColor)
            context.strokePath()
        case .gradient(let start, let end, let stops, let opacity):
            context.replacePathWithStrokedPath()
            context.clip()
            shade(from: start, to: end, stops: stops, opacity: opacity)
        }
    }

    /// A straight gradient over everything the clip leaves. Without a length it has no direction, and a canvas paints
    /// nothing then.
    private func shade(from start: LetterPoint, to end: LetterPoint, stops: [LetterPaint.Stop], opacity: Double) {
        guard start != end, let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                                                      colors: stops.map(\.colour.cgColor) as CFArray,
                                                      locations: stops.map { CGFloat($0.place) }) else { return }
        context.setAlpha(CGFloat(opacity))
        context.drawLinearGradient(gradient, start: CGPoint(start), end: CGPoint(end),
                                   options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    }

    // MARK: Pictures

    private func draw(_ picture: LetterPicture) {
        guard let image = self.picture(picture.name) else { return }
        let part = picture.part
        let frame = CGRect(x: picture.frame.x, y: picture.frame.y, width: picture.frame.width, height: picture.frame.height)
        if !picture.isWhole { context.clip(to: frame) }
        context.setAlpha(CGFloat(picture.opacity))
        // The whole picture, laid so that the part asked for falls on the frame. A copy of the part alone would cost
        // memory for every frame, and its edge would be a pixel of the picture, not a place in it.
        let (width, height) = (frame.width / part.width, frame.height / part.height)
        context.translateBy(x: frame.minX - part.x * width, y: frame.minY - part.y * height + height)
        // A picture is laid down upwards, the page counts downwards.
        context.scaleBy(x: 1, y: -1)
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    }

    // MARK: Words

    /// A line of words in place: the shapes of its letters, and the signs that are pictures, such as emoji.
    private struct Glyphs {
        let outlines: CGPath
        let pictures: [Picture]

        struct Picture {
            let font: CTFont
            let glyph: CGGlyph
            let place: CGPoint
        }
    }

    /// Words are painted as shapes, so that an outline follows exactly the letters it surrounds.
    private func glyphs(of text: LetterText) -> Glyphs {
        let line = faces.line(text)
        let width = CTLineGetTypographicBounds(line, nil, nil, nil)
        let start = CGPoint(x: text.origin.x - text.anchor * width, y: text.origin.y)
        let outlines = CGMutablePath()
        var pictures: [Glyphs.Picture] = []
        for run in CTLineGetGlyphRuns(line) as? [CTRun] ?? [] {
            let count = CTRunGetGlyphCount(run)
            let attributes = CTRunGetAttributes(run) as NSDictionary
            guard count > 0, let value = attributes[kCTFontAttributeName as String] else { continue }
            // The one Core Text chose, where it had to look for another than the one asked for.
            let font = value as! CTFont
            var glyphs = [CGGlyph](repeating: 0, count: count)
            var places = [CGPoint](repeating: .zero, count: count)
            CTRunGetGlyphs(run, CFRange(location: 0, length: 0), &glyphs)
            CTRunGetPositions(run, CFRange(location: 0, length: 0), &places)
            let isPictures = CTFontGetSymbolicTraits(font).contains(.traitColorGlyphs)
            for (glyph, place) in zip(glyphs, places) {
                let place = CGPoint(x: start.x + place.x, y: start.y - place.y)
                if isPictures {
                    pictures.append(Glyphs.Picture(font: font, glyph: glyph, place: place))
                } else if let shape = CTFontCreatePathForGlyph(font, glyph, nil) {
                    // Letters are drawn upwards, the page downwards.
                    outlines.addPath(shape, transform: CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: place.x, ty: place.y))
                }
            }
        }
        return Glyphs(outlines: outlines, pictures: pictures)
    }

    private func draw(_ pictures: [Glyphs.Picture], opacity: Double) {
        for picture in pictures {
            context.saveGState()
            context.setAlpha(CGFloat(opacity))
            context.translateBy(x: picture.place.x, y: picture.place.y)
            context.scaleBy(x: 1, y: -1)
            context.textMatrix = .identity
            var (glyph, place) = (picture.glyph, CGPoint.zero)
            CTFontDrawGlyphs(picture.font, &glyph, &place, 1, context)
            context.restoreGState()
        }
    }
}

private extension CGPoint {
    init(_ point: LetterPoint) { self.init(x: point.x, y: point.y) }
}

private extension CGAffineTransform {
    init(_ matrix: LetterMatrix) {
        self.init(a: CGFloat(matrix.a), b: CGFloat(matrix.b), c: CGFloat(matrix.c), d: CGFloat(matrix.d),
                  tx: CGFloat(matrix.tx), ty: CGFloat(matrix.ty))
    }
}

private extension CGPath {
    static func path(_ path: LetterPath, in transform: CGAffineTransform = .identity) -> CGPath {
        let result = CGMutablePath()
        for step in path.steps {
            switch step {
            case .move(let point): result.move(to: CGPoint(point), transform: transform)
            case .line(let point): result.addLine(to: CGPoint(point), transform: transform)
            case .quad(let control, let point):
                result.addQuadCurve(to: CGPoint(point), control: CGPoint(control), transform: transform)
            case .curve(let first, let second, let point):
                result.addCurve(to: CGPoint(point), control1: CGPoint(first), control2: CGPoint(second), transform: transform)
            case .close: result.closeSubpath()
            }
        }
        return result
    }
}

private extension CGBlendMode {
    init(_ blend: LetterCommand.Blend) {
        switch blend {
        case .normal: self = .normal
        case .multiply: self = .multiply
        case .screen: self = .screen
        case .overlay: self = .overlay
        }
    }
}

private extension LetterColour {
    var cgColor: CGColor {
        CGColor(srgbRed: CGFloat(red), green: CGFloat(green), blue: CGFloat(blue), alpha: CGFloat(opacity))
    }
}

private extension LetterPaint {
    var opacity: Double {
        switch self {
        case .colour(let colour): return colour.opacity
        case .gradient(_, _, _, let opacity): return opacity
        }
    }
}
