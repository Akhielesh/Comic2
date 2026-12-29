import SwiftUI

/// Back, drawn as the system draws it, for a page that has to ask before it is left: only the arrow from iOS 26, and
/// the arrow with the title of the page before it on older systems.
struct BackButtonLabel: View {
    let title: String

    var body: some View {
        if #available(iOS 26.0, macCatalyst 26.0, *) {
            Image(systemName: "chevron.backward")
        } else {
            HStack(spacing: 5) {
                Image(systemName: "chevron.backward")
                    .fontWeight(.semibold)
                    .imageScale(.large)
                Text(title)
            }
            // The system's own arrow stands closer to the edge than a bar button does.
            .padding(.leading, -8)
        }
    }
}
