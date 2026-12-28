import AuthenticationServices
import SwiftUI
import UIKit

/// EXPERIENCE § 3.2 and § 4.6.12: the one sheet for signing in. A link that arrives meanwhile opens once it is done.
struct SignInLayer: Presentable {
    let reason: SignInReason

    var style: PresentationStyle { .formSheet }
    var linkPolicy: PresentationLinkPolicy { .routeAfter }
    /// Escape goes back a step before it closes, so the sheet handles it itself.
    var closesOnCommand: Bool { false }

    func makeContent() -> some View {
        SignInSheet(reason: reason)
    }
}

/// Signing in, step by step: the ways in when there is more than one, email and password, the two-step code, and a new
/// person's profile. Each step has one filled button, and only the pressed one shows that it is working.
struct SignInSheet: View {
    let reason: SignInReason
    @State private var model = SignInModel()
    @State private var webPage: WebPage?
    @State private var network = NetworkStatus.shared
    @FocusState private var focus: SignInModel.Field?
    @AccessibilityFocusState private var isProblemFocused: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(PresentationStack.self) private var presentations

    private struct WebPage: Identifiable {
        enum Kind { case signUp, reset, terms, privacy }

        let kind: Kind
        var id: Kind { kind }

        var url: URL {
            switch kind {
            case .signUp: return URL(string: "https://comics.dreamstreamstudio.ai/?view=auth&mode=signup")!
            case .reset: return URL(string: "https://comics.dreamstreamstudio.ai/?view=auth")!
            case .terms: return AccountLinks.terms
            case .privacy: return AccountLinks.privacy
            }
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    switch model.step {
                    case .choose: chooser
                    case .email: emailStep
                    case .code: SignInCodeStep(model: model, focus: $focus)
                    case .profile: FinishSignupStep(model: model, focus: $focus, onTerms: { show(.terms) })
                    }
                    problemLine
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 16)
                .frame(maxWidth: 480, alignment: .leading)
                .frame(maxWidth: .infinity)
                .disabled(network.isOffline)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(DSColor.paper.ignoresSafeArea())
            .navigationTitle("Sign in")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { leaveButton } }
        }
        .interactiveDismissDisabled(model.step == .code || model.step == .profile)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: model.step)
        .safariSheet(item: $webPage, url: \.url)
        .holdsLinks(while: webPage != nil, key: "signIn.web")
        .dsHaptic(.failureShown, trigger: model.problems)
        .dsHaptic(.signedIn, trigger: model.isDone)
        .task { await model.opened() }
        .onAppear { model.appeared() }
        .onDisappear {
            // The welcome-back screen over this one is not the end of it.
            if !presentations.layers.isGateShown { model.closed() }
        }
        .onChange(of: model.problems) { _, _ in tellProblem() }
        .onChange(of: model.isDone) { _, done in if done { signedIn() } }
        .onChange(of: network.isOffline) { _, offline in
            if !offline && model.check.state == .failed { model.check.renew() }
        }
        .onChange(of: webPage?.id) { closed, shown in
            guard shown == nil, let closed, closed == .signUp || closed == .reset else { return }
            model.returnedFromWeb(afterSignUp: closed == .signUp)
            if let note = model.note { UIAccessibility.post(notification: .announcement, argument: note) }
            focus = model.email.isEmpty ? .email : .password
        }
    }

    // MARK: The ways in

    private var chooser: some View {
        VStack(alignment: .leading, spacing: 20) {
            header(reason.line)
            VStack(spacing: 12) {
                if model.options.apple { AppleButton(model: model) }
                if model.options.google { GoogleButton(model: model) }
                Button { model.chooseEmail() } label: {
                    ProviderLabel(title: "Continue with email", isWorking: false) {
                        Image(systemName: "envelope")
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("Shows email and password.")
                .accessibilityInputLabels(["Continue with email", "Email"])
                .accessibilityIdentifier("signIn.email.choose")
            }
            // Google's check may need the person before its sheet opens.
            PersonCheckArea(check: model.check)
            legalLinks
        }
    }

    private var legalLinks: some View {
        HStack(spacing: 24) {
            textButton("Terms", id: "signIn.terms") { show(.terms) }
            textButton("Privacy", id: "signIn.privacy") { show(.privacy) }
        }
    }

    // MARK: Email

    private var emailStep: some View {
        VStack(alignment: .leading, spacing: 20) {
            header(reason.line)
            if let note = model.note {
                Text(note)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("signIn.note")
            }
            SignInFieldBox(title: "Email", isFocused: focus == .email) {
                TextField("Email", text: $model.email, prompt: Text(verbatim: ""))
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .email)
                    .onSubmit { focus = .password }
                    .accessibilityIdentifier("signIn.email")
            }
            VStack(alignment: .leading, spacing: 4) {
                SignInFieldBox(title: "Password", isFocused: focus == .password) {
                    passwordField
                        .textContentType(.password)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.go)
                        .focused($focus, equals: .password)
                        .onSubmit { model.signIn() }
                        .accessibilityIdentifier("signIn.password")
                }
                Toggle("Show password", isOn: $model.showsPassword)
                    .tint(DSColor.switchTrack)
                    .foregroundStyle(DSColor.ink)
                    .frame(minHeight: 44)
                    .accessibilityIdentifier("signIn.showPassword")
            }
            PersonCheckArea(check: model.check)
            SignInPrimaryButton(title: "Sign in", isWorking: model.work == .email) { model.signIn() }
                .disabled(model.work != nil)
                .accessibilityIdentifier("signIn.submit")
            VStack(alignment: .leading, spacing: 4) {
                textButton("Forgot password?", id: "signIn.forgot") { show(.reset) }
                    .accessibilityHint("Opens a secure web page.")
                textButton("Create account", id: "signIn.create") { show(.signUp) }
                    .accessibilityHint("Opens a secure web page.")
            }
            if !model.canGoBack { legalLinks }
        }
    }

    /// The same field either way, so showing the password keeps what was typed.
    @ViewBuilder
    private var passwordField: some View {
        if model.showsPassword {
            TextField("Password", text: $model.password, prompt: Text(verbatim: ""))
        } else {
            SecureField("Password", text: $model.password, prompt: Text(verbatim: ""))
        }
    }

    // MARK: Around the steps

    private func header(_ text: String) -> some View {
        Text(text)
            .font(.title2.weight(.semibold))
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("signIn.reason")
    }

    @ViewBuilder
    private var problemLine: some View {
        if network.isOffline {
            line(SignInProblem.offline.message)
        } else if let problem = model.problem {
            line(problem)
        }
    }

    private func line(_ text: String) -> some View {
        Label(text, systemImage: "exclamationmark.circle")
            .font(.subheadline)
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityFocused($isProblemFocused)
            .accessibilityIdentifier("signIn.problem")
    }

    private func textButton(_ title: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.body)
                .underline()
                .foregroundStyle(DSColor.ink)
                .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(id)
    }

    @ViewBuilder
    private var leaveButton: some View {
        if model.canGoBack {
            Button("Back") { model.goBack() }
                .keyboardShortcut(.cancelAction)
                .accessibilityIdentifier("signIn.back")
        } else {
            Button("Close") { leave() }
                .keyboardShortcut(.cancelAction)
                .accessibilityIdentifier("signIn.close")
        }
    }

    private func show(_ kind: WebPage.Kind) {
        focus = nil
        webPage = WebPage(kind: kind)
    }

    private func leave() {
        Task {
            // Closing at the code step is "use a different sign-in": the half-finished one ends first.
            await model.giveUpCode()
            dismiss()
        }
    }

    private func signedIn() {
        let session = AccountSession.shared
        // The welcome-back screen goes over this sheet, and its answer closes both.
        if session.askAboutDeletion(in: presentations, whenDone: { model.closed(); dismiss() }) { return }
        dismiss()
    }

    private func tellProblem() {
        guard model.problem != nil else {
            UIAccessibility.post(notification: .announcement, argument: PersonCheckArea.failedLine)
            return
        }
        if let field = model.fieldToFix {
            if let problem = model.problem { UIAccessibility.post(notification: .announcement, argument: problem) }
            focus = field
        } else {
            isProblemFocused = true
        }
    }
}

// MARK: Shared pieces

enum AccountLinks {
    static let terms = URL(string: "https://dreamstreamstudio.ai/?view=terms")!
    static let privacy = URL(string: "https://dreamstreamstudio.ai/?view=privacy")!
}

/// The one filled button of a step. Its title stays while it works, so its size and its name do not change.
struct SignInPrimaryButton: View {
    let title: String
    let isWorking: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if isWorking {
                    ProgressView()
                        .tint(DSColor.onInk)
                        .accessibilityHidden(true)
                }
                Text(title)
                    .font(.headline)
                    .foregroundStyle(DSColor.onInk)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.borderedProminent)
        .tint(DSColor.ink)
        .accessibilityValue(isWorking ? "Working" : "")
    }
}

/// A field with its label above it and an edge that can be seen, at every text size.
struct SignInFieldBox<Content: View>: View {
    let title: String
    var optional = false
    let isFocused: Bool
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(title).foregroundStyle(DSColor.ink)
                if optional { Text("Optional").foregroundStyle(DSColor.muted) }
            }
            .font(.subheadline.weight(.medium))
            .accessibilityHidden(true)
            content
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .padding(.horizontal, 12)
                .frame(minHeight: 48)
                .overlay {
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(isFocused ? DSColor.ink : DSColor.controlEdge, lineWidth: isFocused ? 2 : 1)
                }
        }
    }
}

/// A way in: full width, the same height and corners as Apple's button beside it.
private struct ProviderLabel<Mark: View>: View {
    let title: String
    let isWorking: Bool
    @ViewBuilder let mark: Mark

    var body: some View {
        HStack(spacing: 10) {
            if isWorking {
                ProgressView().tint(DSColor.ink).accessibilityHidden(true)
            } else {
                mark.accessibilityHidden(true)
            }
            Text(title).font(.body.weight(.medium))
        }
        .foregroundStyle(DSColor.ink)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: 50)
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(DSColor.controlEdge, lineWidth: 1) }
        .contentShape(Rectangle())
    }
}

private struct AppleButton: View {
    let model: SignInModel
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        SignInWithAppleButton(.continue) { request in
            model.prepareApple(request)
        } onCompletion: { result in
            model.finishApple(result)
        }
        // The system draws this button once in one style; a new identity draws it again when the appearance changes.
        .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
        .id(colorScheme)
        .frame(maxWidth: .infinity, minHeight: 50, maxHeight: 50)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .disabled(model.work != nil)
        .accessibilityInputLabels(["Continue with Apple", "Apple"])
        .accessibilityIdentifier("signIn.apple")
    }
}

private struct GoogleButton: View {
    let model: SignInModel
    @Environment(\.webAuthenticationSession) private var browser

    var body: some View {
        Button {
            model.continueWithGoogle { url in
                // The shared browser session, so somebody already signed in to Google does not type a password again.
                try await browser.authenticate(using: url, callbackURLScheme: DreamStreamHosts.appCallbackScheme)
            }
        } label: {
            ProviderLabel(title: model.work == .google ? "Connecting to Google…" : "Continue with Google",
                          isWorking: model.work == .google) {
                // Google's mark is a picture file still to be added to the project before a build can show this button.
                EmptyView()
            }
        }
        .buttonStyle(.plain)
        .disabled(model.work != nil)
        .accessibilityHint("Opens Google in a secure browser sheet.")
        .accessibilityInputLabels(["Continue with Google", "Google"])
        .accessibilityIdentifier("signIn.google")
    }
}
