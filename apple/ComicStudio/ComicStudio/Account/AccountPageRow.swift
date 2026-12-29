import SwiftUI

/// The words of one row on Account's pages, with what there is to say about it beside them ("3 comics, 120 MB"); at the
/// accessibility text sizes the value goes under the title. The list gives the row its height, so a row here is as tall
/// as the system's own, and the whole row takes the tap.
struct AccountRowLabel: View {
    let title: String
    var value: String?
    /// Why the row is off, under its title.
    var note: String?
    /// A row that opens something outside this sheet carries an arrow, where a page inside it has the system's chevron.
    var opensOutside = false
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        HStack(spacing: 12) {
            words.frame(maxWidth: .infinity, alignment: .leading)
            if opensOutside { AccountRowArrow() }
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var words: some View {
        if let value {
            LabeledContent {
                Text(verbatim: value).foregroundStyle(DSColor.muted)
            } label: {
                titleText
            }
        } else if let note {
            VStack(alignment: .leading, spacing: 2) {
                titleText
                Text(note)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
            }
        } else {
            titleText
        }
    }

    private var titleText: some View {
        Text(title).foregroundStyle(isEnabled ? DSColor.ink : DSColor.muted)
    }
}

/// The arrow of a row that opens something outside the sheet. It turns with the reading direction.
struct AccountRowArrow: View {
    var body: some View {
        Image(systemName: "arrow.up.forward")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(DSColor.muted)
            .accessibilityHidden(true)
    }
}

/// A row of the Account sheet that opens a page of its own.
struct AccountPageRow<Page: View>: View {
    let title: String
    var value: String?
    let id: String
    @ViewBuilder let page: () -> Page

    var body: some View {
        NavigationLink {
            page()
        } label: {
            AccountRowLabel(title: title, value: value)
        }
        .accessibilityIdentifier(id)
    }
}
