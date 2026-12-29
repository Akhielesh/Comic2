import SwiftUI
import UIKit

/// Profile, in Account (EXPERIENCE § 2.6): the name and @name, which can be changed here by the web's rules, and the
/// email and way in, which are facts. Saving sends those two and nothing else of the profile.
struct AccountProfilePage: View {
    var body: some View {
        AccountPersonPage { ProfileForm(person: $0) }
            .navigationTitle("Profile")
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ProfileForm: View {
    let person: AccountUser
    @State private var model = ProfileModel()
    @State private var network = NetworkStatus.shared
    @State private var wasAway = false
    @FocusState private var focus: ProfileFields.Field?
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        List {
            Section {
                name.listRowSeparator(.hidden)
                username.listRowSeparator(.hidden)
                saving.listRowSeparator(.hidden)
            }
            Section {
                if let email = person.email { fact("Email", email, id: "profile.email") }
                if let method = person.signInMethod { fact("How you sign in", method, id: "profile.method") }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        // A link would close Account, and what was typed is only here.
        .holdsLinks(while: model.hasChanges || model.isSaving, key: "account.profile")
        .refreshable { await model.refresh() }
        .task { await model.refresh() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { wasAway = true }
            guard phase == .active, wasAway else { return }
            wasAway = false
            Task { await model.refresh() }
        }
        .onChange(of: network.isOffline) { _, offline in
            if !offline { Task { await model.refresh() } }
        }
        .dsHaptic(.failureShown, trigger: model.problems)
        .onChange(of: model.problems) { _, _ in
            guard let problem = model.problem else { return }
            UIAccessibility.post(notification: .announcement, argument: problem.message)
            focus = problem.field
        }
        .onChange(of: model.saves) { _, _ in
            focus = nil
            UIAccessibility.post(notification: .announcement, argument: ProfileModel.savedWords)
        }
    }

    // MARK: What can be changed

    private var name: some View {
        AccountFieldBox(title: "Name", field: .name, note: ProfileFields.nameNote, problem: model.problem(on: .name),
                        focus: $focus) {
            TextField("Name", text: $model.fields.name, prompt: Text(verbatim: ""))
                .textContentType(.name)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focus, equals: .name)
                .onSubmit { focus = .username }
                .onChange(of: model.fields.name) { _, name in
                    let kept = ProfileFields.limitedName(name)
                    if kept != name { model.fields.name = kept }
                }
                .accessibilityHint(Text(ProfileFields.nameNote))
                .accessibilityIdentifier("profile.name")
        }
    }

    private var username: some View {
        AccountFieldBox(title: "Username", field: .username, note: SignupProfile.usernameRule,
                        problem: model.problem(on: .username), focus: $focus) {
            TextField("Username", text: $model.fields.username, prompt: Text(verbatim: ""))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.done)
                .focused($focus, equals: .username)
                .onSubmit { model.save() }
                .accessibilityHint(Text(SignupProfile.usernameRule))
                .accessibilityIdentifier("profile.username")
        }
    }

    private var saving: some View {
        VStack(alignment: .leading, spacing: 12) {
            if network.isOffline {
                AccountProblemLine(text: "You’re offline. Connect to change your profile.")
            } else if model.showsSaved {
                Text(ProfileModel.savedWords)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("profile.saved")
            }
            SignInPrimaryButton(title: "Save", isWorking: model.isSaving) { model.save() }
                .disabled(!model.hasChanges || model.isSaving || network.isOffline)
                .accessibilityIdentifier("profile.save")
        }
        .padding(.vertical, 4)
    }

    // MARK: Facts

    private func fact(_ title: String, _ value: String, id: String) -> some View {
        LabeledContent {
            Text(verbatim: value).foregroundStyle(DSColor.muted)
        } label: {
            Text(title).foregroundStyle(DSColor.ink)
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }
}
