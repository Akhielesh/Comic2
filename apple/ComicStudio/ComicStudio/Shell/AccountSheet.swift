import SwiftUI

/// The Account sheet's layer: full height on iPhone, the form size on iPad (EXPERIENCE § 2.6).
struct AccountLayer: Presentable {
    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        AccountSheet()
    }
}

/// EXPERIENCE § 2.6 and § 4.6.23, in its order: who is signed in, Security, Usage, Reading, Help, the legal pages, Sign
/// out and, last, Delete my account. A row is here only once its page works; one without a native screen opens where it
/// lives, in the Studio. Signed out, Sign in is the one filled button.
struct AccountSheet: View {
    @State private var session = AccountSession.shared
    @State private var webPage: SafariSheet.Link?
    @State private var asksToSignOut = false
    @State private var isSigningOut = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(PresentationStack.self) private var presentations

    var body: some View {
        NavigationStack {
            List {
                if session.phase == .signedIn, let person = session.user {
                    profile(person)
                    Section {
                        AccountUsageRow()
                        studioRow("Studio settings", id: "account.settings")
                    }
                } else {
                    signIn
                }
                comics
                help
                legal
                if session.phase == .signedIn { leaving }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("account.done")
                }
            }
        }
        .tint(DSColor.ink)
        .safariSheet(item: $webPage, url: \.url)
        .holdsLinks(while: webPage != nil || asksToSignOut, key: "account.sheet")
        // The question hangs on a row that goes when the session ends. Left on, it would keep links waiting, and come
        // back with the next sign-in.
        .onChange(of: session.phase) { _, _ in asksToSignOut = false }
        .task(id: session.user?.id) {
            guard session.phase == .signedIn else { return }
            await session.readUsername()
            await session.readDeletionOffer()
        }
    }

    // MARK: Who

    private func profile(_ person: AccountUser) -> some View {
        Section {
            NavigationLink {
                AccountProfilePage()
            } label: {
                HStack(spacing: 14) {
                    if let initials = person.initials {
                        AccountInitials(text: initials, size: 48)
                            .accessibilityHidden(true)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(person.shownName ?? "Signed in")
                            .font(.headline)
                            .foregroundStyle(DSColor.ink)
                        if let username = session.username {
                            Text(verbatim: "@" + username)
                                .font(.subheadline)
                                .foregroundStyle(DSColor.muted)
                        }
                        if let method = person.signInMethod {
                            Text(method)
                                .font(.subheadline)
                                .foregroundStyle(DSColor.muted)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.vertical, 4)
                .accessibilityElement(children: .combine)
            }
            .accessibilityHint("Shows your profile.")
            .accessibilityInputLabels([person.shownName ?? "Signed in", "Profile"])
            .accessibilityIdentifier("account.profile")
            AccountPageRow(title: "Security", id: "account.security") { AccountSecurityPage() }
        }
    }

    private var signIn: some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                if let notice = session.signedOutNotice {
                    Text(notice)
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button {
                    presentations.present(SignInLayer(reason: .account))
                } label: {
                    Text("Sign in")
                        .font(.headline)
                        .foregroundStyle(DSColor.onInk)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(DSColor.ink)
                .accessibilityIdentifier("account.signIn")
            }
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }
    }

    // MARK: Pages

    /// The comics the person reads: their places, the copies kept here and the ones they hid.
    private var comics: some View {
        let hidden = HiddenComicsStore.shared.list.entries.count
        return Section {
            AccountPageRow(title: "Reading", id: "account.reading") { AccountReadingPage() }
            AccountPageRow(title: "Downloads", value: OfflineLibrary.shared.summary, id: "account.downloads") {
                DownloadsPage()
            }
            AccountPageRow(title: "Hidden comics", value: hidden > 0 ? String(hidden) : nil, id: "account.hidden") {
                HiddenComicsPage()
            }
        }
    }

    private var help: some View {
        Section {
            AccountPageRow(title: "Help", id: "account.help") { AccountHelpPage() }
        }
    }

    private var legal: some View {
        Section {
            row("Terms", id: "account.terms") { webPage = SafariSheet.Link(url: AccountLinks.terms) }
            row("Privacy", id: "account.privacy") { webPage = SafariSheet.Link(url: AccountLinks.privacy) }
        }
    }

    /// Last, and apart from everything else.
    @ViewBuilder
    private var leaving: some View {
        Section {
            row("Sign out", id: "account.signOut") { asksToSignOut = true }
                .disabled(isSigningOut)
                .confirmationDialog("Sign out?", isPresented: $asksToSignOut, titleVisibility: .visible) {
                    Button("Sign out", role: .destructive) { signOut() }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    if let note = OfflineLibrary.shared.signOutNote { Text(note) }
                }
        }
        if session.canDeleteAccount {
            Section {
                row(DeletionWords.confirm, id: "account.delete") { presentations.present(DeleteAccountLayer()) }
                    .accessibilityHint("Says what is removed, and asks first.")
            }
        }
    }

    private func row(_ title: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .foregroundStyle(DSColor.ink)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .accessibilityIdentifier(id)
    }

    /// A page of the Studio's Settings.
    private func studioRow(_ title: String, id: String) -> some View {
        row(title, id: id) {
            if let openStudioPath {
                openStudioPath(HandoffPath.settings)
            } else {
                presentations.present(WorkspaceLayer(origin: .myComics))
            }
        }
        .accessibilityHint("Opens Settings in the studio.")
    }

    private func signOut() {
        isSigningOut = true
        Task {
            await session.signOut()
            isSigningOut = false
        }
    }
}
