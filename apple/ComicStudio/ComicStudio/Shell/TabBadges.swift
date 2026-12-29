import SwiftUI

/// R21: the tab badges the shell shows. Only My comics carries one: the number of comics that need the person, never "new
/// stuff". `RunAccessoryHost` counts it from the list the app has; at launch that is the copy kept on this device, so it
/// asks neither for notifications nor the network. Zero shows nothing.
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
