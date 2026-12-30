import SwiftUI

/// A field on one of Account's pages, drawn as on the sign-in sheet: its label above it, an edge that can be seen at
/// every text size, and under it what is wrong with it, or else its note.
struct AccountFieldBox<Field: Hashable, Content: View>: View {
    let title: String
    let field: Field
    var note: String?
    var problem: String?
    let focus: FocusState<Field?>.Binding
    @ViewBuilder let content: Content

    private var isFocused: Bool { focus.wrappedValue == field }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityHidden(true)
            content
                // The words above are only seen. Without a prompt, iOS 27 leaves a field with no name of its own.
                .accessibilityLabel(title)
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .padding(.horizontal, 12)
                .frame(minHeight: 48)
                // The field itself takes taps on its own line only.
                .contentShape(Rectangle())
                .onTapGesture { focus.wrappedValue = field }
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isFocused ? DSColor.ink : DSColor.controlEdge, lineWidth: isFocused ? 2 : 1)
                }
            if let problem {
                AccountProblemLine(text: problem)
            } else if let note {
                // Also the field's hint, but hints can be turned off, so the words can be found where they stand.
                Text(note)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 4)
    }
}

/// What went wrong, in one line.
struct AccountProblemLine: View {
    let text: String
    var id = "account.problem"

    var body: some View {
        Label(text, systemImage: "exclamationmark.circle")
            .font(.subheadline)
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            // One element that says the message: the icon would be a second one with a name of its own.
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(text)
            .accessibilityAddTraits(.isStaticText)
            .accessibilityIdentifier(id)
    }
}

/// A page about the person signed in. If the session ends while it is open it says so, and somebody else who signs in
/// gets a page of their own, with nothing typed on it.
struct AccountPersonPage<Page: View>: View {
    @State private var session = AccountSession.shared
    @ViewBuilder let page: (AccountUser) -> Page

    var body: some View {
        if session.phase == .signedIn, let person = session.user {
            page(person).id(person.id)
        } else {
            List {
                Text(session.signedOutNotice ?? "You’re signed out. Sign in from Account to see this page.")
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("account.signedOut")
            }
        }
    }
}
