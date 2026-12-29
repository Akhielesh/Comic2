import SwiftUI

/// EXPERIENCE § 3.5 and § 4.6.15: the code of an account with two-step sign-in, or one of its recovery codes. Leaving
/// for the authenticator app and coming back keeps the step and what was typed.
struct SignInCodeStep: View {
    @Bindable var model: SignInModel
    var focus: FocusState<SignInModel.Field?>.Binding
    let problemFocus: AccessibilityFocusState<Bool>.Binding

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Enter your code")
                    .font(.title2.weight(.semibold))
                    .accessibilityAddTraits(.isHeader)
                Text(model.usesRecoveryCode
                     ? "Enter one of the recovery codes you saved. It turns two-step sign-in off; you can turn it on again in Settings."
                     : "Enter the 6-digit code from your authenticator app.")
            }
            .foregroundStyle(DSColor.ink)
            .fixedSize(horizontal: false, vertical: true)

            if model.usesRecoveryCode {
                recoveryField
                SignInStepProblem(model: model, focus: problemFocus)
                SignInPrimaryButton(title: "Use recovery code", isWorking: model.work == .code) {
                    model.useRecoveryCode()
                }
                .disabled(model.work != nil)
                .accessibilityIdentifier("signIn.recovery.submit")
            } else {
                codeField
                SignInStepProblem(model: model, focus: problemFocus)
                SignInPrimaryButton(title: "Verify", isWorking: model.work == .code) { model.verifyCode() }
                    .disabled(model.work != nil)
                    .accessibilityIdentifier("signIn.code.submit")
            }

            VStack(alignment: .leading, spacing: 4) {
                quietButton(model.usesRecoveryCode ? "Use a code from your app"
                                : "Lost your phone? Use a recovery code",
                            names: model.usesRecoveryCode ? ["Code from your app"] : ["Recovery code"],
                            id: "signIn.recovery") {
                    model.toggleRecovery()
                    focus.wrappedValue = model.usesRecoveryCode ? .recoveryCode : .code
                }
                quietButton("Use a different sign-in", names: ["Different sign-in"], id: "signIn.different") {
                    model.useDifferentSignIn()
                }
            }
            .disabled(model.work != nil)
        }
        .onAppear { focus.wrappedValue = model.usesRecoveryCode ? .recoveryCode : .code }
    }

    private var codeField: some View {
        SignInFieldBox(title: "Code", field: .code, model: model, focus: focus) {
            TextField("Code", text: $model.code, prompt: Text(verbatim: ""))
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .font(.title3.monospacedDigit())
                .focused(focus, equals: .code)
                .onSubmit { model.verifyCode() }
                .onChange(of: model.code) { _, typed in
                    let digits = SignInForm.codeDigits(typed)
                    if digits != typed { model.code = digits }
                }
                .accessibilityHint("6 digits.")
                .accessibilityIdentifier("signIn.code")
        }
    }

    private var recoveryField: some View {
        SignInFieldBox(title: "Recovery code", field: .recoveryCode, model: model, focus: focus) {
            TextField("Recovery code", text: $model.recoveryCode, prompt: Text(verbatim: ""))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.body.monospaced())
                .submitLabel(.go)
                .focused(focus, equals: .recoveryCode)
                .onSubmit { model.useRecoveryCode() }
                .accessibilityIdentifier("signIn.recoveryCode")
        }
    }

    private func quietButton(_ title: String, names: [String], id: String,
                             action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .underline()
                .foregroundStyle(DSColor.ink)
                .multilineTextAlignment(.leading)
                .frame(minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityInputLabels(([title] + names).map { Text($0) })
        .accessibilityIdentifier(id)
    }
}
