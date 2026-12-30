import SwiftUI

// D3: iOS 26 API behind both `#if compiler` and `#available`, as in TabAccessory.swift: the placement is asked only
// where that file uses the system's accessory.

/// What the line over the tab bar shows, which depends on how much room it has: `isInline` while the system's accessory
/// lies beside the shrunk tab bar. The app's own bar is always over the tab bar.
struct TabAccessoryContent<Content: View>: View {
    @ViewBuilder let content: (_ isInline: Bool) -> Content

    var body: some View {
        #if compiler(>=6.2.1) && !targetEnvironment(macCatalyst)
        if #available(iOS 26.1, *) {
            PlacedContent(content: content)
        } else {
            content(false)
        }
        #else
        content(false)
        #endif
    }
}

#if compiler(>=6.2.1) && !targetEnvironment(macCatalyst)
/// A view of its own, because the value comes from an environment key that older systems do not have.
@available(iOS 26.1, *)
private struct PlacedContent<Content: View>: View {
    let content: (Bool) -> Content
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement

    var body: some View { content(placement == .inline) }
}
#endif
