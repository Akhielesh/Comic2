import SwiftUI

/// R22, EXPERIENCE § 2.6: the account avatar in the top bar of the Library and My comics. Until native sign-in, everyone
/// is signed out here, so it shows a person symbol and opens the stub Account sheet; the initials and the real sheet
/// come with the account packages.
struct AccountAvatarButton: View {
    @Environment(PresentationStack.self) private var presentations

    var body: some View {
        Button {
            presentations.present(AccountStubLayer())
        } label: {
            Image(systemName: "person.crop.circle")
                .imageScale(.large)
                .font(.title3)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(DSColor.ink)
        .accessibilityLabel("Account")
        .accessibilityValue("Signed out")
        .accessibilityHint("Opens your account.")
        .accessibilityInputLabels(["Account", "Profile"])
        .accessibilityIdentifier("shell.account")
    }
}
