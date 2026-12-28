import SwiftUI

/// A row of the Account sheet that opens a page of its own, with what the page holds in a few words where there is
/// something to say ("3 comics, 120 MB"). At the accessibility text sizes the value goes under the title.
struct AccountPageRow<Page: View>: View {
    let title: String
    var value: String?
    let id: String
    @ViewBuilder let page: () -> Page

    var body: some View {
        NavigationLink {
            page()
        } label: {
            Group {
                if let value {
                    LabeledContent {
                        Text(value).foregroundStyle(DSColor.muted)
                    } label: {
                        Text(title)
                    }
                } else {
                    Text(title)
                }
            }
            .foregroundStyle(DSColor.ink)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
        .accessibilityIdentifier(id)
    }
}
