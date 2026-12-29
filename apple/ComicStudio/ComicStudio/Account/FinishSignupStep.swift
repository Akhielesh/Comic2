import SwiftUI

/// EXPERIENCE § 3.6 and § 4.6.14: what a new person from Apple or Google still has to say. The provider gave the address,
/// so it is never asked for. The date of birth starts unset, with its reason, and is only sent.
struct FinishSignupStep: View {
    @Bindable var model: SignInModel
    var focus: FocusState<SignInModel.Field?>.Binding
    let problemFocus: AccessibilityFocusState<Bool>.Binding
    let onTerms: () -> Void
    @State private var picksBirthday = false
    @State private var draftBirthday = Calendar.current.date(from: DateComponents(year: 2000, month: 1, day: 1)) ?? Date()

    private var asksLastName: Bool { model.newPerson?.provider == .apple }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Finish your signup")
                .font(.title2.weight(.semibold))
                .foregroundStyle(DSColor.ink)
                .accessibilityAddTraits(.isHeader)
            nameFields
            usernameField
            birthday
            if let person = model.newPerson, person.hidesEmail {
                Text("Apple is hiding your email. We will write to you through Apple’s private address, \(person.email).")
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            terms
            SignInStepProblem(model: model, focus: problemFocus)
            SignInPrimaryButton(title: "Finish", isWorking: model.work == .profile) { model.finishProfile() }
                .disabled(model.work != nil)
                .keyboardShortcut(.return, modifiers: .command)
                .accessibilityIdentifier("signup.finish")
        }
    }

    @ViewBuilder
    private var nameFields: some View {
        SignInFieldBox(title: "First name", field: .firstName, model: model, focus: focus) {
            TextField("First name", text: $model.profile.firstName, prompt: Text(verbatim: ""))
                .textContentType(.givenName)
                .submitLabel(.next)
                .focused(focus, equals: .firstName)
                .onSubmit { focus.wrappedValue = asksLastName ? .lastName : .username }
                .accessibilityIdentifier("signup.firstName")
        }
        if asksLastName {
            SignInFieldBox(title: "Last name", optional: true, field: .lastName, model: model, focus: focus) {
                TextField("Last name", text: $model.profile.lastName, prompt: Text(verbatim: ""))
                    .textContentType(.familyName)
                    .submitLabel(.next)
                    .focused(focus, equals: .lastName)
                    .onSubmit { focus.wrappedValue = .username }
                    .accessibilityHint("Optional")
                    .accessibilityIdentifier("signup.lastName")
            }
        }
    }

    private var usernameField: some View {
        VStack(alignment: .leading, spacing: 6) {
            SignInFieldBox(title: "Username", field: .username, model: model, focus: focus) {
                TextField("Username", text: $model.profile.username, prompt: Text(verbatim: ""))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .focused(focus, equals: .username)
                    .accessibilityHint(Text(SignupProfile.usernameRule))
                    .accessibilityIdentifier("signup.username")
            }
            // Said as the problem, the rule is not said twice.
            if model.problem(on: .username) != SignupProfile.usernameRule {
                Text(SignupProfile.usernameRule)
                    .font(.footnote)
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityHidden(true)
            }
        }
    }

    private var birthday: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                focus.wrappedValue = nil
                if let chosen = model.profile.birthday { draftBirthday = chosen }
                picksBirthday.toggle()
            } label: {
                HStack {
                    Text(model.profile.birthday == nil ? "Add date of birth" : "Date of birth")
                    Spacer()
                    if let chosen = model.profile.birthday {
                        Text(chosen, format: .dateTime.day().month(.wide).year())
                    }
                }
                .foregroundStyle(DSColor.ink)
                .padding(.horizontal, 12)
                .frame(minHeight: 48)
                .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(DSColor.controlEdge, lineWidth: 1) }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Date of birth")
            .accessibilityValue(model.profile.birthday.map { Text($0, format: .dateTime.day().month(.wide).year()) }
                                ?? Text("Not set"))
            .accessibilityHint("We use this to set up the right studio for your age.")
            .accessibilityIdentifier("signup.birthday")
            if picksBirthday {
                DatePicker("Date of birth", selection: $draftBirthday,
                           in: ...SignupProfile.latestBirthday(now: Date()), displayedComponents: .date)
                    .datePickerStyle(.wheel)
                    .labelsHidden()
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("signup.birthday.picker")
                Button("Use this date") {
                    model.profile.birthday = draftBirthday
                    picksBirthday = false
                }
                .buttonStyle(.bordered)
                .tint(DSColor.ink)
                .controlSize(.large)
                .accessibilityIdentifier("signup.birthday.use")
            }
            Text("We use this to set up the right studio for your age.")
                .font(.footnote)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityHidden(true)
        }
    }

    private var terms: some View {
        VStack(alignment: .leading, spacing: 4) {
            Toggle("Agree to the Terms", isOn: $model.profile.acceptsTerms)
                .tint(DSColor.switchTrack)
                .foregroundStyle(DSColor.ink)
                .frame(minHeight: 44)
                .accessibilityInputLabels(["Agree to the Terms", "Agree"])
                .accessibilityIdentifier("signup.terms")
            Button(action: onTerms) {
                Text("Read the Terms")
                    .underline()
                    .foregroundStyle(DSColor.ink)
                    .frame(minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityInputLabels(["Read the Terms", "Terms"])
        }
    }
}
