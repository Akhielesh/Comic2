import SwiftUI

/// R21: the tab badges the shell shows. Only My comics carries one: the number of comics that need the person, set by a
/// push or a foreground read once notifications are allowed (P21 writes it), never "new stuff". Zero shows nothing.
@MainActor
@Observable
final class TabBadges {
    var myComicsNeedsYou = 0

    func count(for section: AppSection) -> Int {
        switch section {
        case .myComics: return max(0, myComicsNeedsYou)
        case .library, .search: return 0
        }
    }
}
