#if canImport(ComicKit)
import ComicKit
#endif
import CoreText
import Foundation

/// Where the app's lettering files are. scripts/build-lettering.mjs and scripts/build-letter-faces.mjs make them.
struct LetterFiles: Sendable {
    let folder: URL

    static let shipped = LetterFiles(folder: Bundle.main.resourceURL ?? Bundle.main.bundleURL)

    /// The web's planner and renderer as one script. Not named .js, which Xcode would take for something to compile.
    var engine: URL { folder.appendingPathComponent("LetteringEngine.txt") }
    var faceList: URL { folder.appendingPathComponent("LetterFaces.json") }
    var faces: URL { folder.appendingPathComponent("LetterFaces.zip") }
    var credits: URL { folder.appendingPathComponent("LetterCredits.json") }
}

/// The typefaces of a page's letters. The ones the app brings along are taken out of their archive when a page first
/// needs them, and nothing else on the device ever sees them.
///
/// Safe from any thread: the engine measures with it on its own queue while pages are painted on others.
final class LetterFaces: @unchecked Sendable {
    private let list: LetterFaceList
    private let archive: Data
    private let lock = NSLock()
    private var descriptors: [LetterFaceList.Face: CTFontDescriptor?] = [:]
    private var fonts: [FontKey: CTFont] = [:]

    private struct FontKey: Hashable {
        /// nil for a typeface of the device, which `family` then names.
        let face: LetterFaceList.Face?
        let family: String
        let weight: Int
        let size: Double
    }

    init(_ files: LetterFiles) throws {
        list = try JSONDecoder().decode(LetterFaceList.self, from: Data(contentsOf: files.faceList))
        // Read from the file as it is needed: it is five megabytes, of which a page uses a few hundredths.
        archive = try Data(contentsOf: files.faces, options: .alwaysMapped)
    }

    /// One line of words with a typeface for every character, ready to be measured or painted.
    func line(_ text: LetterText) -> CTLine {
        let whole = NSMutableAttributedString(string: "")
        // As a canvas does: a tab or a break is a plain space, and the direction is the page's, not the first letter's.
        let words = String(text.words.map { $0 == "\t" || $0.isNewline ? " " : $0 })
        for run in list.runs(of: words, family: text.family, weight: text.weight, italic: text.isItalic) {
            let font = font(run.face, family: text.family, weight: text.weight, size: text.size)
            whole.append(NSAttributedString(string: run.text, attributes: [Self.fontKey: font]))
        }
        let all = NSRange(location: 0, length: whole.length)
        whole.addAttribute(Self.paragraphKey, value: Self.paragraph(isRightToLeft: text.isRightToLeft), range: all)
        if let language = LetterFaceList.language(ofFamily: text.family) {
            whole.addAttribute(Self.languageKey, value: language, range: all)
        }
        // As a canvas does: the letters keep their pairs, and none of them join.
        if text.gap != 0 { whole.addAttribute(Self.trackingKey, value: text.gap, range: all) }
        return CTLineCreateWithAttributedString(whole)
    }

    func width(_ text: LetterText) -> Double {
        CTLineGetTypographicBounds(line(text), nil, nil, nil)
    }

    private static let fontKey = NSAttributedString.Key(kCTFontAttributeName as String)
    private static let paragraphKey = NSAttributedString.Key(kCTParagraphStyleAttributeName as String)
    private static let languageKey = NSAttributedString.Key(kCTLanguageAttributeName as String)
    private static let trackingKey = NSAttributedString.Key(kCTTrackingAttributeName as String)

    private static func paragraph(isRightToLeft: Bool) -> CTParagraphStyle {
        var direction = isRightToLeft ? CTWritingDirection.rightToLeft : .leftToRight
        return withUnsafePointer(to: &direction) { direction in
            var setting = CTParagraphStyleSetting(spec: .baseWritingDirection,
                                                  valueSize: MemoryLayout<CTWritingDirection>.size, value: direction)
            return CTParagraphStyleCreate(&setting, 1)
        }
    }

    // MARK: Fonts

    private func font(_ face: LetterFaceList.Face?, family: String, weight: Int, size: Double) -> CTFont {
        let key = FontKey(face: face, family: face == nil ? family : "", weight: face == nil ? weight : 0, size: size)
        lock.lock()
        defer { lock.unlock() }
        if let known = fonts[key] { return known }
        // The planner tries many sizes. A page needs a handful of them again.
        if fonts.count >= 300 { fonts = [:] }
        let font: CTFont
        if let face, let descriptor = descriptor(face) {
            font = CTFontCreateWithFontDescriptor(descriptor, CGFloat(size), nil)
        } else {
            font = deviceFont(family: family, weight: weight, size: size)
        }
        fonts[key] = font
        return font
    }

    private func descriptor(_ face: LetterFaceList.Face) -> CTFontDescriptor? {
        if let known = descriptors[face] { return known }
        let descriptor = file(face).flatMap { CTFontManagerCreateFontDescriptorFromData($0 as CFData) }
        descriptors[face] = .some(descriptor)
        return descriptor
    }

    /// The typeface's own file. In the archive each is one deflated piece, which Foundation calls zlib.
    private func file(_ face: LetterFaceList.Face) -> Data? {
        guard face.at >= 0, face.size > 0, face.at + face.size <= archive.count else { return nil }
        let start = archive.startIndex + face.at
        let packed = Data(archive[start..<(start + face.size)])
        guard let file = try? (packed as NSData).decompressed(using: .zlib) as Data, file.count == face.full else {
            return nil
        }
        return file
    }

    /// For the scripts the app brings no typeface for, and for the signs one of its own lacks: the first of the web's
    /// fallbacks that the device has, or else the device's own.
    private func deviceFont(family: String, weight: Int, size: Double) -> CTFont {
        let traits = [kCTFontWeightTrait: Self.weight(weight)] as CFDictionary
        for name in list.deviceNames(for: family) {
            let wanted = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: name,
                                                               kCTFontTraitsAttribute: traits] as CFDictionary)
            let mustMatch = Set([kCTFontFamilyNameAttribute as String]) as CFSet
            if let found = CTFontDescriptorCreateMatchingFontDescriptor(wanted, mustMatch) {
                return CTFontCreateWithFontDescriptor(found, CGFloat(size), nil)
            }
        }
        let language = LetterFaceList.language(ofFamily: family) as CFString?
        guard let plain = CTFontCreateUIFontForLanguage(.system, CGFloat(size), language) else {
            return CTFontCreateWithName("Helvetica" as CFString, CGFloat(size), nil)
        }
        let descriptor = CTFontDescriptorCreateCopyWithAttributes(CTFontCopyFontDescriptor(plain),
                                                                  [kCTFontTraitsAttribute: traits] as CFDictionary)
        return CTFontCreateWithFontDescriptor(descriptor, CGFloat(size), nil)
    }

    /// Core Text's scale for the web's hundreds.
    private static func weight(_ hundreds: Int) -> Double {
        switch hundreds {
        case ..<450: return 0
        case ..<550: return 0.23
        case ..<650: return 0.3
        case ..<750: return 0.4
        case ..<850: return 0.56
        default: return 0.62
        }
    }
}
