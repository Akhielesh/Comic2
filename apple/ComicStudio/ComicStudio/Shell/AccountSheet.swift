import SwiftUI
import UIKit

/// The Account sheet's layer: full height on iPhone, the form size on iPad (EXPERIENCE § 2.6).
struct AccountLayer: Presentable {
    var style: PresentationStyle { .formSheet }

    func makeContent() -> some View {
        AccountSheet()
    }
}

/// EXPERIENCE § 2.6 and § 4.6.23, in its order: who is signed in, Security, Usage, Reading, Help, the legal pages, Sign
/// out, Delete my account and, under everything, the app's version. A row is here only once its page works; one without
/// a native screen opens where it lives, in the Studio. Signed out, Sign in is the one filled button.
struct AccountSheet: View {
    @State private var session = AccountSession.shared
    @State private var network = NetworkStatus.shared
    @State private var webPage: SafariSheet.Link?
    @State private var asksToSignOut = false
    @State private var isSigningOut = false
    @State private var saysNotYet = false
    @State private var showsAddress = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    private static let version = AppVersion(Bundle.main.infoDictionary)
    private static let needsConnection = "Needs a connection"
    private static let whySignIn = "Make comics, and keep them on every device. Reading is free without an account."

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
                about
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
        .alert(DeletionOffer.notYetTitle, isPresented: $saysNotYet) {
            Button("Contact support") { contactSupport() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(DeletionOffer.notYetDetail)
        }
        .supportAddressAlert(isPresented: $showsAddress)
        .holdsLinks(while: webPage != nil || asksToSignOut || saysNotYet || showsAddress, key: "account.sheet")
        // The question hangs on a row that goes when the session ends. Left on, it would keep links waiting, and come
        // back with the next sign-in.
        .onChange(of: session.phase) { _, _ in
            asksToSignOut = false
            saysNotYet = false
        }
        .task(id: session.user?.id) {
            guard session.phase == .signedIn else { return }
            async let profile: Void = session.readPublicProfile()
            await session.readDeletionOffer()
            await profile
        }
        .onChange(of: network.isOffline) { _, isOffline in
            if !isOffline { askAgainAboutDeletion() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { askAgainAboutDeletion() }
        }
    }

    /// The server did not say whether the account can be deleted, and may do so now.
    private func askAgainAboutDeletion() {
        guard session.phase == .signedIn, session.deletionOffer == .unknown else { return }
        Task { await session.readDeletionOffer() }
    }

    // MARK: Who

    private func profile(_ person: AccountUser) -> some View {
        Section {
            NavigationLink {
                AccountProfilePage()
            } label: {
                HStack(spacing: 14) {
                    AvatarPicture(person: person, size: 48)
                        .accessibilityHidden(true)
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
                    // The line under the row starts under the name, not under the letters in the circle.
                    .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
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
                Text(session.signedOutNotice ?? Self.whySignIn)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    presentations.present(SignInLayer(reason: .account))
                } label: {
                    Text("Sign in")
                }
                .buttonStyle(InkButtonStyle())
                .accessibilityIdentifier("account.signIn")
            }
            .padding(.vertical, 4)
        }
    }

    // MARK: Pages

    /// The comics the person reads: their places, the copies kept here, the ones they hid and the creators they blocked.
    private var comics: some View {
        let hidden = HiddenComicsStore.shared.list.entries.count
        let blocking = BlockedCreatorsStore.shared.blocking
        let blocked = blocking.list?.entries.count ?? 0
        return Section {
            AccountPageRow(title: "Reading", id: "account.reading") { AccountReadingPage() }
            AccountPageRow(title: "Downloads", value: OfflineLibrary.shared.summary, id: "account.downloads") {
                DownloadsPage()
            }
            AccountPageRow(title: "Hidden comics", value: hidden > 0 ? String(hidden) : nil, id: "account.hidden") {
                HiddenComicsPage()
            }
            if session.phase == .signedIn, blocking.hasPage {
                AccountPageRow(title: "Blocked creators", value: blocked > 0 ? String(blocked) : nil,
                               id: "account.blocked") {
                    BlockedCreatorsPage()
                }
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
            webRow("Terms", url: AccountLinks.terms, id: "account.terms")
            webRow("Privacy", url: AccountLinks.privacy, id: "account.privacy")
            AccountPageRow(title: "Acknowledgements", id: "account.acknowledgements") { AcknowledgementsPage() }
        }
    }

    private func webRow(_ title: String, url: URL, id: String) -> some View {
        row(title, note: network.isOffline ? Self.needsConnection : nil, opensOutside: true, id: id) {
            webPage = SafariSheet.Link(url: url)
        }
        .disabled(network.isOffline)
        .accessibilityHint(network.isOffline ? "" : "Opens a web page.")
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
        Section {
            // Off, and without a reason yet, while the server is asked for the first time.
            let offer = network.isOffline ? .unknown : session.deletionOffer
            row(DeletionWords.confirm, note: offer == .unknown ? Self.needsConnection : nil, id: "account.delete") {
                if offer == .ready { presentations.present(DeleteAccountLayer()) } else { saysNotYet = true }
            }
            .disabled(offer == nil || offer == .unknown)
            .accessibilityHint(offer == .ready ? "Says what is removed, and asks first." : "")
        }
    }

    private func contactSupport() {
        openURL(SupportMail.deletion(of: session.user?.email)) { accepted in
            guard !accepted else { return }
            Task {
                // Not before the question has gone: the screen shows one at a time.
                try? await Task.sleep(for: .seconds(QuestionRoom.leaving))
                showsAddress = true
            }
        }
    }

    /// For whoever answers a question about the app: a long press copies it.
    private var about: some View {
        Section {
            Text(verbatim: Self.version.line)
                .font(.footnote)
                .foregroundStyle(DSColor.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
                .contextMenu {
                    Button("Copy", systemImage: "doc.on.doc") { copyVersion() }
                }
                .accessibilityLabel(Self.version.spokenLine)
                .accessibilityAction(named: "Copy") { copyVersion() }
                .accessibilityIdentifier("account.version")
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            if let line = opensUntil(in: scenePhase) {
                Text(line)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("account.opensUntil")
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            }
        }
    }

    /// Asked again whenever the app comes back to the front, as in the Library.
    private func opensUntil(in _: ScenePhase) -> String? {
        InstalledCopy.current?.line(at: Date())
    }

    private func copyVersion() {
        UIPasteboard.general.string = Self.version.line
    }

    private func row(_ title: String, note: String? = nil, opensOutside: Bool = false, id: String,
                     action: @escaping () -> Void) -> some View {
        Button(action: action) { AccountRowLabel(title: title, note: note, opensOutside: opensOutside) }
            .accessibilityIdentifier(id)
    }

    /// A page of the Studio's Settings.
    private func studioRow(_ title: String, id: String) -> some View {
        row(title, opensOutside: true, id: id) {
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
