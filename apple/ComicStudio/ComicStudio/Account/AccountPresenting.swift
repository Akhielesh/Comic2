import SwiftUI

private struct OpenStudioPathKey: EnvironmentKey {
    static var defaultValue: (@MainActor (String) -> Void)? { nil }
}

extension EnvironmentValues {
    /// Opens the workspace on one of the Studio's pages (`HandoffPath`), set by the shell. Without it the workspace
    /// opens on the Studio's start.
    var openStudioPath: (@MainActor (String) -> Void)? {
        get { self[OpenStudioPathKey.self] }
        set { self[OpenStudioPathKey.self] = newValue }
    }
}

extension View {
    /// Tells the account which window the person is using, so a sign-in the Studio asks for and the welcome-back screen
    /// appear there. Coming to the front also reads what a sign-in still owes.
    func accountWindow() -> some View {
        modifier(AccountWindow())
    }
}

private struct AccountWindow: ViewModifier {
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations

    func body(content: Content) -> some View {
        content.onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active else { return }
            AccountSession.shared.windowIsActive(presentations)
            // Already started, unless the session could not be read at launch.
            OfflineLibrary.shared.start()
        }
    }
}
