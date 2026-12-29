import Foundation

/// Which language a take listens for. The recogniser takes one language at a time and does not guess it, and only some
/// of them run on the device.
public enum DictationLanguage {
    /// The recogniser's languages that fit, best first: the one the page asked for, then the person's own in their order.
    /// `supported` is every language it knows; whether each runs on this device is asked next.
    public static func candidates(asked: String?, preferred: [String], supported: [String]) -> [String] {
        var found: [String] = []
        for tag in [asked].compactMap({ $0 }) + preferred {
            if let match = match(for: tag, in: supported), !found.contains(match) { found.append(match) }
        }
        return found
    }

    /// The language to start with, among those that run on this device; nil when none may.
    /// - A language the page asked for is taken or nothing is: another one would only write down nonsense.
    /// - Otherwise the one the person chose last, then their own first one.
    public static func first(asked: String?, last: String?, running: [String], supported: [String]) -> String? {
        if let asked { return match(for: asked, in: supported).flatMap { running.contains($0) ? $0 : nil } }
        if let last, running.contains(last) { return last }
        return running.first
    }

    /// What to call one of `languages`: "French", or "French (Canada)" beside another French. English names, like the rest
    /// of the app's words.
    public static func name(of tag: String, among languages: [String]) -> String {
        let english = Locale(identifier: "en")
        let language = Tag(tag).language
        let isAlone = !languages.contains { $0 != tag && Tag($0).language == language }
        if isAlone, let name = english.localizedString(forLanguageCode: language) { return name }
        return english.localizedString(forIdentifier: tag) ?? tag
    }

    /// The recogniser's spelling of `tag`: the same region, or the one its speakers are closest to.
    static func match(for tag: String, in supported: [String]) -> String? {
        let wanted = Tag(tag)
        guard !wanted.language.isEmpty else { return nil }
        let same = supported.map { (name: $0, tag: Tag($0)) }.filter { $0.tag.language == wanted.language }
            .sorted { $0.name < $1.name }
        let written = same.filter { $0.tag.script == wanted.script }
        let near = written.isEmpty ? same : written
        for region in wanted.regions {
            if let found = near.first(where: { $0.tag.region == region }) { return found.name }
        }
        return near.first?.name
    }

    private struct Tag {
        let language: String
        let script: String?
        let region: String?
        private let likelyRegion: String?

        init(_ identifier: String) {
            let language = Locale.Language(identifier: identifier)
            let code = language.languageCode?.identifier.lowercased() ?? ""
            // Norwegian goes by both names.
            self.language = code == "no" ? "nb" : code
            script = language.script?.identifier
            region = language.region?.identifier
            // Where most people who write it live: "fr" is French in France, "zh-Hant" Chinese in Taiwan.
            let anywhere = Locale.Language(identifier: script.map { code + "-" + $0 } ?? code)
            likelyRegion = Locale.Language(identifier: anywhere.maximalIdentifier).region?.identifier
        }

        /// The regions to look for, closest first. A region the recogniser does not know (English in Germany, Spanish in
        /// Peru) goes to the variety people there learn or speak.
        var regions: [String] {
            var regions = [region].compactMap { $0 }
            if region != nil {
                switch language {
                case "en": regions += ["GB"]
                case "es": regions += ["419", "MX", "US"]
                case "pt": regions += ["PT"]
                default: break
                }
            }
            return regions + [likelyRegion].compactMap { $0 }
        }
    }
}
