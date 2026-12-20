import SwiftUI

/// R21, EXPERIENCE § 2.2: the three tabs, declared once. `AppShell` builds the iOS 18 tab bar (sidebar-adaptable, with
/// the system's search role) and the iOS 17 one from this enum, and the ⌘1–⌘3 commands follow its order. There is no
/// Studio tab: the studio is a workspace presented over the tabs (R73).
enum AppSection: String, CaseIterable, Identifiable, Hashable {
    case library, myComics, search

    var id: Self { self }

    var title: String {
        switch self {
        case .library: return "Library"
        case .myComics: return "My comics"
        case .search: return "Search"
        }
    }

    /// The tab bar fills the symbol of the selected tab.
    var systemImage: String {
        switch self {
        case .library: return "books.vertical"
        case .myComics: return "square.stack"
        case .search: return "magnifyingglass"
        }
    }

    /// ⌘1, ⌘2 and ⌘3 (R26).
    var shortcut: KeyEquivalent {
        switch self {
        case .library: return "1"
        case .myComics: return "2"
        case .search: return "3"
        }
    }

    /// Where closing a full-screen task opened from this tab returns to, as a VoiceOver hint.
    var returnHint: String {
        switch self {
        case .library: return "Back to the Library."
        case .myComics: return "Back to My comics."
        case .search: return "Back to Search."
        }
    }
}
