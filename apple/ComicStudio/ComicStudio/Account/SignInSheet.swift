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
    @State private var isOpen = false
    /// What the keyboard and the bar with Sign in leave of the page.
    @State private var space: CGFloat = 0
    @FocusState private var focus: SignInModel.Field?
    @AccessibilityFocusState private var isProblemFocused: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverIsOn
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControlIsOn
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    private struct WebPage: Identifiable {
        enum Kind { case signUp, reset, terms, privacy }

        let kind: Kind
        var id: Kind { kind }

        var url: URL {
            #if DEBUG && targetEnvironment(simulator)
            // A UI test never opens the real site.
            if DebugLaunchRoute.isUITestLaunch { return URL(string: "https://example.com/")! }
            #endif
            switch kind {
            case .signUp: return URL(string: "https://comics.dreamstreamstudio.ai/?view=auth&mode=signup")!
            case .reset: return URL(string: "https://comics.dreamstreamstudio.ai/?view=auth&mode=reset")!
            case .terms: return AccountLinks.terms
            case .privacy: return AccountLinks.privacy
            }
        }
    }

    private enum Place: Hashable {
        case top, field(SignInModel.Field), check, buttons
    }

    private static let margin: CGFloat = 24
    private static let pageWidth: CGFloat = 480

    var body: some View {
        followsModel(
            NavigationStack {
                page
                    .background(DSColor.paper.ignoresSafeArea())
                    .navigationTitle("Sign in")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { leaveButton } }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
                guard !isOpen, height > 0 else { return }
                isOpen = true
                startTyping()
            }
            .onChange(of: model.step) { old, step in
                // The fields have to be on screen before one can take the focus.
                if old == .choose && step == .email { Task { @MainActor in startTyping() } }
            }
            .onChange(of: waitsForPerson) { _, waits in
                // A small iPhone has no room for the check and the keyboard.
                if waits { focus = nil }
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
        )
    }

    /// What signing in has come to, and coming back from another app or page.
    private func followsModel(_ view: some View) -> some View {
        view
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { model.wentAway() }
                if phase == .active { model.cameBack() }
            }
            .onChange(of: model.problems) { _, _ in tellProblem() }
            .onChange(of: model.note) { _, note in
                if let note { UIAccessibility.post(notification: .announcement, argument: note) }
            }
            .onChange(of: model.isDone) { _, done in if done { signedIn() } }
            .onChange(of: AccountSession.shared.phase) { _, phase in
                // Signed in from another window's sheet: nothing is left to ask here.
                if phase == .signedIn && model.work == nil && !model.isDone { dismiss() }
            }
            .onChange(of: network.isOffline) { _, offline in
                if !offline { Task { await model.connectionReturned() } }
            }
            .onChange(of: webPage?.id) { closed, shown in
                guard shown == nil, let closed, closed == .signUp || closed == .reset else { return }
                model.returnedFromWeb(afterSignUp: closed == .signUp)
                focus = model.email.isEmpty ? .email : .password
            }
    }

    private var page: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    switch model.step {
                    case .choose: chooser
                    case .email: emailStep
                    case .code: SignInCodeStep(model: model, focus: $focus, problemFocus: $isProblemFocused)
                    case .profile:
                        FinishSignupStep(model: model, focus: $focus, problemFocus: $isProblemFocused,
                                         onTerms: { show(.terms) })
                    }
                }
                .id(Place.top)
                .padding(.horizontal, Self.margin)
                .padding(.vertical, 16)
                .frame(maxWidth: Self.pageWidth, alignment: .leading)
                .frame(maxWidth: .infinity)
                .disabled(network.isOffline)
            }
            .scrollDismissesKeyboard(.interactively)
            .onGeometryChange(for: CGFloat.self) { $0.size.height - $0.safeAreaInsets.bottom } action: { space = $0 }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if model.step == .email && keepsButtonInSight {
                    // As wide as the fields over it.
                    signInButton
                        .frame(maxWidth: Self.pageWidth - 2 * Self.margin)
                        .bottomBar()
                }
            }
            .onChange(of: model.step) { _, step in
                // At a large text size the step before may have been scrolled.
                if step == .email { proxy.scrollTo(Place.top, anchor: .top) }
            }
            .onChange(of: placeToSee) { _, _ in bringIntoSight(proxy) }
            .onChange(of: model.problems) { _, _ in bringIntoSight(proxy) }
            .onChange(of: space) { old, new in
                // A keyboard the person drags away moves nothing.
                if new < old || focus == nil { bringIntoSight(proxy) }
            }
        }
    }

    /// The button stays in sight over the keyboard where there is room for it: at the largest text sizes, or on an
    /// iPhone held sideways, it would leave none for the fields. With VoiceOver or Switch Control it is in the page too,
    /// where it comes after the password and before Create account.
    private var keepsButtonInSight: Bool {
        !typeSize.isAccessibilitySize && height != .compact && !goesInOrder
    }

    private var goesInOrder: Bool { voiceOverIsOn || switchControlIsOn }

    /// Sign in was tapped and the check needs the person first.
    private var waitsForPerson: Bool {
        model.step == .email && model.work == .email && model.check.state == .needsPerson
    }

    /// What has to be clear of the bar and the keyboard: the field with what is wrong with it, for the system brings up
    /// only the field and leaves it half under the bar; without a keyboard the check, or the line over the buttons.
    private var placeToSee: Place? {
        guard model.step == .email else { return nil }
        if let focus { return .field(focus) }
        if model.check.state == .needsPerson { return .check }
        return model.problem(on: nil) == nil ? nil : .buttons
    }

    /// The check's own line stands over the buttons too. One that failed before Sign in needed it moves nothing.
    private func bringIntoSight(_ proxy: ScrollViewProxy) {
        let hasCheckFailed = model.step == .email && model.check.state == .failed && !network.isOffline
        guard let place = placeToSee ?? (hasCheckFailed ? .buttons : nil) else { return }
        withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(place, anchor: .bottom) }
    }

    /// The keyboard comes up with the form. With VoiceOver or Switch Control it waits, so the first line is read first.
    private func startTyping() {
        guard model.step == .email, model.problem == nil, webPage == nil, !goesInOrder, !network.isOffline else { return }
        focus = model.email.isEmpty ? .email : .password
    }

    // MARK: The ways in

    private var chooser: some View {
        VStack(alignment: .leading, spacing: 20) {
            header(reason.line)
            SignInStepProblem(model: model, focus: $isProblemFocused)
            VStack(spacing: 12) {
                if model.options.apple { AppleButton(model: model) }
                if model.options.google { GoogleButton(model: model) }
                if model.isAskingForWays {
                    // It holds the place, so nothing moves under a finger when the answer comes.
                    ProviderLabel(title: "Checking Google sign-in…", isWorking: true) { EmptyView() }
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("signIn.checkingWays")
                }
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
            SignInFieldBox(title: "Email", field: .email, model: model, focus: $focus) {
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
            .scrollPlace(Place.field(.email))
            VStack(alignment: .leading, spacing: 4) {
                SignInFieldBox(title: "Password", field: .password, model: model, focus: $focus) {
                    passwordField
                        .textContentType(.password)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.go)
                        .focused($focus, equals: .password)
                        .onSubmit { model.signIn() }
                        .accessibilityIdentifier("signIn.password")
                } accessory: {
                    eye
                }
                .scrollPlace(Place.field(.password))
                if !model.canGoBack {
                    // Nothing else on this screen says why no password works for such an account.
                    Text("Joined with Google? Choose Forgot password to make a password for this app.")
                        .font(.subheadline)
                        .foregroundStyle(DSColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)
                        .accessibilityIdentifier("signIn.googleHint")
                }
                textButton("Forgot password?", id: "signIn.forgot") { show(.reset) }
                    .accessibilityHint("Opens a secure web page.")
            }
            PersonCheckArea(check: model.check)
                .scrollPlace(Place.check)
            SignInStepProblem(model: model, focus: $isProblemFocused)
            VStack(spacing: 12) {
                if !keepsButtonInSight { signInButton }
                Button("Create account") { show(.signUp) }
                    .buttonStyle(OutlineButtonStyle(fillsWidth: true))
                    .accessibilityHint("Opens a secure web page.")
                    .accessibilityIdentifier("signIn.create")
            }
            .scrollPlace(Place.buttons)
            if !model.canGoBack { legalLinks }
        }
    }

    /// In the bar at the bottom of the sheet, or in the page under the password.
    private var signInButton: some View {
        SignInPrimaryButton(title: "Sign in", isWorking: model.work == .email) { model.signIn() }
            .disabled(model.work != nil || network.isOffline)
            .accessibilityIdentifier("signIn.submit")
    }

    /// Inside the password's box, at its end.
    private var eye: some View {
        let title = model.showsPassword ? "Hide password" : "Show password"
        return Button(action: togglePassword) {
            Image(systemName: model.showsPassword ? "eye.slash" : "eye")
                .font(.body)
                .foregroundStyle(DSColor.ink)
                .frame(minWidth: 48, minHeight: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityIdentifier("signIn.showPassword")
    }

    /// Two fields for the system, one for the person: what was typed stays, and so does the keyboard.
    private func togglePassword() {
        let wasTyping = focus == .password
        model.showsPassword.toggle()
        // The other field has to be on screen before it can take the focus.
        if wasTyping { Task { @MainActor in focus = .password } }
    }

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
        if kind == .signUp || kind == .reset { model.forgetRefusedPassword() }
        webPage = WebPage(kind: kind)
    }

    private func leave() {
        Task {
            // Closing at the code step is "use a different sign-in": the half-finished one ends first.
            await model.giveUpCode()
            // Before the sheet goes, while the field can still take it in.
            model.forgetRefusedPassword()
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
        guard let problem = model.problem else {
            UIAccessibility.post(notification: .announcement, argument: PersonCheckArea.failedLine)
            // The keyboard would cover the check's line. Going away, it could cut VoiceOver short.
            if !voiceOverIsOn { focus = nil }
            return
        }
        if let field = model.fieldToFix {
            UIAccessibility.post(notification: .announcement, argument: problem)
            focus = field
        } else {
            // The keyboard would cover the line.
            focus = nil
            isProblemFocused = true
        }
    }
}

// MARK: Shared pieces

private extension View {
    /// A place the sheet scrolls to, with some room between it and the bar or the keyboard.
    func scrollPlace(_ place: some Hashable) -> some View {
        padding(.bottom, 12).id(place).padding(.bottom, -12)
    }
}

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
                    // The button is off while it works.
                    ProgressView()
                        .tint(DSColor.muted)
                        .accessibilityHidden(true)
                }
                Text(title)
            }
        }
        .buttonStyle(InkButtonStyle())
        .accessibilityValue(isWorking ? "Working" : "")
    }
}

/// What went wrong, in one line.
private struct SignInProblemLine: View {
    let text: String

    var body: some View {
        Label(text, systemImage: "exclamationmark.circle")
            .font(.subheadline)
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)
            // One element that says the message: the icon would be a second one with a name of its own.
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(text)
            .accessibilityAddTraits(.isStaticText)
            .accessibilityIdentifier("signIn.problem")
    }
}

/// What no field on the step fixes, and being offline: right above the step's buttons, where it is seen.
struct SignInStepProblem: View {
    let model: SignInModel
    let focus: AccessibilityFocusState<Bool>.Binding
    @State private var network = NetworkStatus.shared

    var body: some View {
        if let text = network.isOffline ? SignInProblem.offline.message : model.problem(on: nil) {
            SignInProblemLine(text: text).accessibilityFocused(focus)
        }
    }
}

/// A field with its label above it, an edge that can be seen at every text size, and under it what is wrong with it.
/// `accessory` stands inside the box, at its end, with a name of its own.
struct SignInFieldBox<Content: View, Accessory: View>: View {
    let title: String
    var optional = false
    let field: SignInModel.Field
    let model: SignInModel
    let focus: FocusState<SignInModel.Field?>.Binding
    @ViewBuilder let content: Content
    @ViewBuilder let accessory: Accessory

    private var isFocused: Bool { focus.wrappedValue == field }

    @ViewBuilder
    private var label: some View {
        Text(title).foregroundStyle(DSColor.ink)
        if optional { Text("Optional").foregroundStyle(DSColor.muted) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // Side by side they broke inside their words at the largest text sizes.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { label }
                VStack(alignment: .leading, spacing: 0) { label }
            }
            .font(.subheadline.weight(.medium))
            .accessibilityHidden(true)
            HStack(spacing: 0) {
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
                accessory
            }
            .overlay {
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(isFocused ? DSColor.ink : DSColor.controlEdge, lineWidth: isFocused ? 2 : 1)
            }
            if let problem = model.problem(on: field) { SignInProblemLine(text: problem) }
        }
    }
}

extension SignInFieldBox where Accessory == EmptyView {
    init(title: String, optional: Bool = false, field: SignInModel.Field, model: SignInModel,
         focus: FocusState<SignInModel.Field?>.Binding, @ViewBuilder content: () -> Content) {
        self.init(title: title, optional: optional, field: field, model: model, focus: focus, content: content,
                  accessory: { EmptyView() })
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
                // Google's mark is a picture file still to be added before a store build shows this button.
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
