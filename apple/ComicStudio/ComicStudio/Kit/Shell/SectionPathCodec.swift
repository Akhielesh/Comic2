import Foundation

/// R27 and EXPERIENCE § 2.8: each tab's navigation stack comes back after the system ends the app in the background.
/// The app turns each tab's path into bytes (SwiftUI's `NavigationPath.CodableRepresentation` as JSON) and this codec
/// keeps them together in one scene storage value, keyed by the tab's raw value. A tab at its root has no entry.
///
/// Reading is forgiving, because the value may come from an older build: anything unreadable, from another version, for
/// a tab that no longer exists, empty or larger than a path this app writes starts that tab at its root. It never
/// throws and never returns a broken screen.
public enum SectionPathCodec {
    /// The stored shape. A new shape takes a new number, so an older value starts every tab at its root.
    public static let version = 1
    /// A pushed screen holds an id, never a document, so a tab's path stays far below this.
    public static let maxBytesPerSection = 8_192

    private struct Stored: Codable {
        var v: Int
        var paths: [String: Data]
    }

    /// One value for every tab's path. Tabs at their root (an empty path) and oversized paths are left out; with
    /// nothing left the result is empty. The keys are sorted, so the same paths always give the same bytes.
    public static func encode<Section: RawRepresentable & Hashable>(_ paths: [Section: Data]) -> Data
    where Section.RawValue == String {
        var kept: [String: Data] = [:]
        for (section, path) in paths where isStorable(path) {
            kept[section.rawValue] = path
        }
        guard !kept.isEmpty else { return Data() }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return (try? encoder.encode(Stored(v: version, paths: kept))) ?? Data()
    }

    /// Each tab's path from a value `encode` wrote; tabs without a readable path are missing (their root).
    public static func decode<Section: RawRepresentable & Hashable & CaseIterable>(
        _ data: Data, as section: Section.Type
    ) -> [Section: Data] where Section.RawValue == String {
        guard !data.isEmpty, let stored = try? JSONDecoder().decode(Stored.self, from: data),
              stored.v == version else { return [:] }
        var paths: [Section: Data] = [:]
        for candidate in Section.allCases {
            if let path = stored.paths[candidate.rawValue], isStorable(path) {
                paths[candidate] = path
            }
        }
        return paths
    }

    private static func isStorable(_ path: Data) -> Bool {
        !path.isEmpty && path.count <= maxBytesPerSection
    }
}
