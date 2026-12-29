import SwiftUI
import UIKit

/// Security, in Account: a new password, whether two-step sign-in is on, signing out the other devices, and the devices
/// themselves, with the web's rules. What is typed for a password goes when the page or the app does.
struct AccountSecurityPage: View {
    var body: some View {
        AccountPersonPage { SecurityForm(person: $0) }
            .navigationTitle("Security")
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct SecurityForm: View {
    let person: AccountUser
    @State private var model = SecurityModel()
    @State private var network = NetworkStatus.shared
    @State private var asksToSignOut = false
    @State private var wasAway = false
    @FocusState private var focus: PasswordRules.Field?
    @Environment(\.scenePhase) private var scenePhase

    private static let passwordNote = "At least 8 characters, with letters and numbers."
    private static let devicesNote = "Every browser or device that has signed into your account. "
        + "The studio inside this app can have a line of its own."

    /// The system offers a strong password over both fields. In a UI test its cover would take what the test types.
    private static var newPassword: UITextContentType {
        #if DEBUG && targetEnvironment(simulator)
        if DebugLaunchRoute.isUITestLaunch { return .oneTimeCode }
        #endif
        return .newPassword
    }

    var body: some View {
        List {
            password
            twoStep
            others
            devices
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await model.refresh() }
        .task { await model.refresh() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                wasAway = true
                model.clearPassword()
            }
            guard phase == .active, wasAway else { return }
            wasAway = false
            Task { await model.refresh() }
        }
        .onChange(of: network.isOffline) { _, offline in
            if !offline { Task { await model.refresh() } }
        }
        .onDisappear { model.clearPassword() }
        .holdsLinks(while: asksToSignOut, key: "account.security")
        .dsHaptic(.failureShown, trigger: model.problems)
        .onChange(of: model.problems) { _, _ in
            tell()
            // A line that no field fixes would be under the keyboard.
            focus = model.fieldToOpen
        }
        .onChange(of: model.successes) { _, _ in
            tell()
            focus = nil
        }
    }

    private func tell() {
        UIAccessibility.post(notification: .announcement, argument: model.news)
    }

    // MARK: The password

    private var password: some View {
        Section {
            heading("Change password").listRowSeparator(.hidden)
            if let email = person.email { account(email).listRowSeparator(.hidden) }
            AccountFieldBox(title: "New password", field: .password, note: Self.passwordNote,
                            problem: model.problem(on: .password), focus: $focus) {
                SecureField("New password", text: $model.password, prompt: Text(verbatim: ""))
                    .textContentType(Self.newPassword)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .password)
                    .onSubmit { focus = .confirmation }
                    .accessibilityHint(Text(Self.passwordNote))
                    .accessibilityIdentifier("security.password")
            }
            .listRowSeparator(.hidden)
            AccountFieldBox(title: "Confirm password", field: .confirmation,
                            problem: model.problem(on: .confirmation), focus: $focus) {
                SecureField("Confirm password", text: $model.confirmation, prompt: Text(verbatim: ""))
                    .textContentType(Self.newPassword)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .focused($focus, equals: .confirmation)
                    .onSubmit { model.changePassword() }
                    .accessibilityHint("The new password once more.")
                    .accessibilityIdentifier("security.confirm")
            }
            .listRowSeparator(.hidden)
            updating.listRowSeparator(.hidden)
        }
    }

    /// The system keeps a new password under the account it finds in a field beside it, but a field cuts a long address
    /// off. So the words that are seen and read out wrap, and the field behind them is clear and only for the system.
    private func account(_ email: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Account")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(DSColor.ink)
            Text(verbatim: email)
                .font(.body)
                .foregroundStyle(DSColor.muted)
                .fixedSize(horizontal: false, vertical: true)
                // The field behind gets the row's whole width: in one just as wide as its words they count as cut off.
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(alignment: .topLeading) {
                    TextField("Account", text: .constant(email))
                        .textContentType(.username)
                        .foregroundStyle(Color.clear)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Account")
        .accessibilityValue(Text(verbatim: email))
        .accessibilityAddTraits(.isStaticText)
        .accessibilityIdentifier("security.account")
    }

    private var updating: some View {
        VStack(alignment: .leading, spacing: 12) {
            if network.isOffline {
                AccountProblemLine(text: "You’re offline. Connect to change your password.")
            } else if let problem = model.problem(on: nil) {
                AccountProblemLine(text: problem)
            } else if model.hasChanged {
                Text(SecurityModel.changedWords)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("security.changed")
            }
            SignInPrimaryButton(title: "Update password", isWorking: model.isChanging) { model.changePassword() }
                .disabled(model.isChanging || network.isOffline)
                .accessibilityIdentifier("security.update")
        }
        .padding(.vertical, 4)
    }

    // MARK: Two-step sign-in

    private var twoStep: some View {
        let isOn = !person.factors.isEmpty
        return Section {
            LabeledContent {
                Text(isOn ? "On" : "Off").foregroundStyle(DSColor.muted)
            } label: {
                Text("Two-step sign-in").foregroundStyle(DSColor.ink)
            }
            .frame(minHeight: 44)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("security.twoStep")
        } footer: {
            if isOn {
                Text("Signing in with your password also asks for a code from your authenticator app.")
                    .foregroundStyle(DSColor.muted)
            }
        }
    }

    // MARK: Other devices

    private var others: some View {
        Section {
            Button { asksToSignOut = true } label: {
                Text("Sign out other devices")
                    .foregroundStyle(DSColor.ink)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .disabled(model.isSigningOut)
            .accessibilityValue(model.isSigningOut ? "Working" : "")
            .accessibilityHint("Asks first.")
            .accessibilityIdentifier("security.signOutOthers")
            .confirmationDialog("Sign out all other devices?", isPresented: $asksToSignOut, titleVisibility: .visible) {
                Button("Sign out other devices", role: .destructive) { model.signOutOthers() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("You stay signed in on this \(OnDeviceWords.deviceName).")
            }
        } footer: {
            if let problem = model.signOutProblem {
                AccountProblemLine(text: problem)
            } else {
                Text(model.hasSignedOutOthers ? SecurityModel.othersWords
                        : "You stay signed in on this \(OnDeviceWords.deviceName).")
                    .foregroundStyle(DSColor.muted)
                    .accessibilityIdentifier("security.others.note")
            }
        }
    }

    private var devices: some View {
        Section {
            heading("Active devices")
            // The app does not write itself into the web's list, so this line is its own.
            device("\(OnDeviceWords.deviceName) · This app", ["This device"], id: "security.thisDevice")
            ForEach(model.devices ?? []) { one in
                device(one.name, [one.lastSeenWords(now: model.readAt), one.firstSeenWords()].compactMap { $0 },
                       id: "security.device")
            }
            if model.hasFailed {
                failure
            } else if model.devices == nil {
                Text(network.isOffline ? "You’re offline. Your other devices show here once you connect."
                        : "Loading devices…")
                    .foregroundStyle(DSColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .accessibilityIdentifier("security.devices.loading")
            }
        } footer: {
            Text(Self.devicesNote)
                .foregroundStyle(DSColor.muted)
        }
    }

    private func device(_ name: String, _ facts: [String], id: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name)
                .foregroundStyle(DSColor.ink)
                .accessibilityLabel(Text(verbatim: name.replacingOccurrences(of: " · ", with: ", ")))
            ForEach(facts, id: \.self) { fact in
                Text(verbatim: fact)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.muted)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }

    private var failure: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Could not load devices.")
                .foregroundStyle(DSColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("security.devices.failed")
            Button("Try again") { Task { await model.refresh() } }
                .buttonStyle(.bordered)
                .tint(DSColor.ink)
                .controlSize(.large)
                .accessibilityIdentifier("security.devices.retry")
        }
        .padding(.vertical, 4)
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.headline)
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }
}
