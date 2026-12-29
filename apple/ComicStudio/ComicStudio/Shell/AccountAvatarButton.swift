import SwiftUI

/// R22, EXPERIENCE § 2.6: the account in the top bar of the Library and My comics: the person's photo or initials, or a
/// person symbol when nobody is signed in. It opens the Account sheet.
struct AccountAvatarButton: View {
    @State private var session = AccountSession.shared
    @Environment(PresentationStack.self) private var presentations

    private var person: AccountUser? { session.phase == .signedIn ? session.user : nil }

    var body: some View {
        Button {
            presentations.present(AccountLayer())
        } label: {
            Group {
                if let person, person.initials != nil || person.avatarURL != nil {
                    AvatarPicture(person: person, size: 30)
                } else {
                    Image(systemName: "person.crop.circle")
                        .imageScale(.large)
                        .font(.title3)
                }
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
            .hoverEffect(.highlight)
        }
        .buttonStyle(.plain)
        .foregroundStyle(DSColor.ink)
        .accessibilityLabel("Account")
        .accessibilityValue(person.map { $0.shownName ?? "Signed in" } ?? "Signed out")
        .accessibilityHint("Opens your account.")
        .accessibilityInputLabels(["Account", "Profile"])
        .accessibilityIdentifier("shell.account")
        .accountWindow()
    }
}

/// The person's initials in a circle. The letters fit the circle, whatever the text size, as in the system's own
/// avatars; the name beside or behind them follows it.
struct AccountInitials: View {
    let text: String
    let size: CGFloat

    var body: some View {
        Text(text)
            .font(.system(size: size * 0.42, weight: .semibold))
            .foregroundStyle(DSColor.onInk)
            .frame(width: size, height: size)
            .background(DSColor.ink, in: Circle())
    }
}
