import SwiftUI
import UIKit

/// EXPERIENCE § 3.11 and § 4.6.17: somebody signed in to an account that is set to be deleted. Nothing else opens until
/// they have said whether to keep it.
struct WelcomeBackLayer: Presentable {
    /// Closes the screens under it too (the sign-in sheet); nil closes only this one.
    let whenDone: (@MainActor () -> Void)?

    var style: PresentationStyle { .gate }
    var linkPolicy: PresentationLinkPolicy { .hold }

    func makeContent() -> some View {
        WelcomeBackGate(whenDone: whenDone)
    }
}

struct WelcomeBackGate: View {
    let whenDone: (@MainActor () -> Void)?
    @State private var session = AccountSession.shared
    @State private var network = NetworkStatus.shared
    /// What the screen asks about, kept while it closes.
    @State private var asked: AccountDeletion?
    @State private var kept: AccountDeletion?
    @State private var isKeeping = false
    @State private var isLeaving = false
    @State private var problem: String?
    @State private var failures = 0
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        GeometryReader { screen in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let kept {
                        words(AccountDeletion.keptTitle, kept.keptMessage)
                        SignInPrimaryButton(title: "Continue", isWorking: false) { close() }
                            .accessibilityIdentifier("welcomeBack.continue")
                    } else if let asked {
                        words(asked.title, asked.message)
                        answers(asked)
                    }
                }
                .padding(24)
                .frame(maxWidth: 480, alignment: .leading)
                .frame(maxWidth: .infinity, minHeight: screen.size.height)
            }
        }
        .background(DSColor.paper.ignoresSafeArea())
        .dsHaptic(.accountKept, trigger: kept)
        .dsHaptic(.failureShown, trigger: failures)
        .onAppear { if asked == nil { asked = session.deletion } }
        .onChange(of: session.deletion) { _, status in if let status { asked = status } }
        .onDisappear { session.welcomeBackClosed() }
    }

    private func words(_ title: String, _ message: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .font(.title2.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("welcomeBack.title")
            Text(message)
        }
        .foregroundStyle(DSColor.ink)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private func answers(_ asked: AccountDeletion) -> some View {
        if asked.state == .purging {
            SignInPrimaryButton(title: "Sign out", isWorking: isLeaving) { leave() }
                .disabled(isLeaving)
                .accessibilityIdentifier("welcomeBack.signOut")
        } else {
            SignInPrimaryButton(title: "Keep my account", isWorking: isKeeping) { keep() }
                .disabled(isKeeping || isLeaving || network.isOffline)
                .keyboardShortcut(.defaultAction)
                .accessibilityInputLabels(["Keep my account", "Keep"])
                .accessibilityIdentifier("welcomeBack.keep")
            Button { leave() } label: {
                Text("Continue deleting")
                    .font(.headline)
                    .foregroundStyle(DSColor.ink)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(DSColor.ink)
            .disabled(isKeeping || isLeaving)
            .accessibilityHint("Signs you out.")
            .accessibilityIdentifier("welcomeBack.delete")
            if let line = network.isOffline ? "Connect to keep your account." : problem {
                Text(line)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("welcomeBack.problem")
            }
        }
    }

    private func keep() {
        isKeeping = true
        problem = nil
        Task {
            do {
                // Nothing comes back when the deletion began meanwhile; the session then says so and this screen with it.
                kept = try await session.keepAccount()
            } catch {
                if session.phase == .signedIn {
                    let line = "Your account is still set to be deleted. Try again."
                    problem = line
                    failures += 1
                    UIAccessibility.post(notification: .announcement, argument: line)
                } else {
                    close()
                }
            }
            isKeeping = false
        }
    }

    private func leave() {
        isLeaving = true
        Task {
            await session.signOut()
            close()
        }
    }

    private func close() {
        if let whenDone { whenDone() } else { dismiss() }
    }
}
