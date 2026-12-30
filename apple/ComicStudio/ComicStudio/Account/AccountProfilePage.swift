import SwiftUI
import UIKit

/// Profile, in Account (EXPERIENCE § 2.6): the photo, the name and the @name, which can be changed here by the web's
/// rules, and the email and way in, which are facts. The photo is saved as soon as it is chosen; Save sends the name and
/// the @name and nothing else of the profile.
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
    @State private var asksToDiscard = false
    @FocusState private var focus: ProfileFields.Field?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        List {
            Section {
                // Within the row's own margins, clear of the round corners where a list cuts its rows off.
                ProfilePhotoRow(person: person)
                    .listRowBackground(Color.clear)
            }
            Section {
                name.listRowSeparator(.hidden)
                username.listRowSeparator(.hidden)
                saving.listRowSeparator(.hidden)
            }
            Section {
                if let email = person.email { fact("Email", email, id: "profile.email") }
                if let way = person.signInWay { fact("How you sign in", way, id: "profile.method") }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        // What was typed is only here: nothing closes the page over it without asking.
        .holdsUnsavedWork(while: model.hasChanges || model.isSaving, key: "account.profile")
        .navigationBarBackButtonHidden(model.hasChanges)
        .toolbar {
            if model.hasChanges {
                ToolbarItem(placement: .topBarLeading) { back }
            }
        }
        .onChange(of: model.hasChanges) { _, hasChanges in if !hasChanges { asksToDiscard = false } }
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

    /// Stands in for the system's Back only while there is something to lose, so an untouched page keeps the system's
    /// button and its swipe. A save under way finishes without the page.
    private var back: some View {
        Button {
            if model.isSaving { dismiss() } else { asksToDiscard = true }
        } label: {
            BackButtonLabel(title: "Account")
        }
        .accessibilityLabel("Back")
        .accessibilityInputLabels(["Back", "Account"])
        .accessibilityIdentifier("profile.back")
        .confirmationDialog("Discard changes?", isPresented: $asksToDiscard, titleVisibility: .visible) {
            Button("Discard", role: .destructive) { dismiss() }
            Button("Keep editing", role: .cancel) {}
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
        AccountRowLabel(title: title, value: value)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier(id)
    }
}
