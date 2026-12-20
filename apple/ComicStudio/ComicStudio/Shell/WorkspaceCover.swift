import SwiftUI
import UIKit

/// R73, R75, EXPERIENCE § 2.4 and § 4.6.21: the studio workspace, a full-screen task over the tabs. In this version it
/// opens the studio's own start (`WebStudioView(destination: .studio)`; a comic and its step join with the bridge) and
/// closes only with its floating Close.
struct WorkspaceLayer: Presentable {
    /// The tab it was opened from, for Close's VoiceOver hint.
    var origin: AppSection = .myComics

    var style: PresentationStyle { .cover }
    /// R75: ⌘W and Escape belong to the studio's own dialogs and pages until bridge v2 reports that the studio is at
    /// its root; until then only Close closes the workspace.
    var closesOnCommand: Bool { false }
    var route: PresentationRoute? { .workspace }

    func makeContent() -> some View {
        WorkspaceCover(origin: origin)
    }
}

/// The workspace's native frame. A placeholder (the studio's name, "Opening…", and a progress indicator only after
/// 2 s) sits under the web view, so it shows wherever the studio has not painted yet; VoiceOver hears "Opening the
/// studio" once instead. Close floats at the top leading corner inside the safe area, in the system glass style, first
/// in VoiceOver order.
struct WorkspaceCover: View {
    let origin: AppSection
    @Environment(\.dismiss) private var dismiss
    @State private var showsProgress = false
    @State private var announced = false

    var body: some View {
        ZStack {
            placeholder
            WebStudioView(destination: .studio)
        }
        .overlay(alignment: .topLeading) { closeButton }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("workspace")
        // The workspace covers the tabs: VoiceOver stays on it (on iOS 17 the tabs under a SwiftUI full-screen cover
        // otherwise stay in the accessibility tree).
        .accessibilityAddTraits(.isModal)
        .background(DSColor.paper.ignoresSafeArea())
        .task {
            if !announced {
                announced = true
                UIAccessibility.post(notification: .announcement, argument: "Opening the studio")
            }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { showsProgress = true }
        }
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
            Image(systemName: "square.stack")
                .font(.largeTitle)
                .foregroundStyle(DSColor.muted)
            Text("Studio")
                .font(.title2.weight(.semibold))
                .foregroundStyle(DSColor.ink)
            Text("Opening…")
                .font(.body)
                .foregroundStyle(DSColor.muted)
            if showsProgress {
                ProgressView()
                    .tint(DSColor.ink)
                    .padding(.top, 6)
            }
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityHidden(true)
    }

    private var closeButton: some View {
        Button {
            dismiss()
        } label: {
            Image(systemName: "xmark")
                .font(.body.weight(.semibold))
                .frame(width: 28, height: 28)
        }
        .dsGlassButtonStyle()
        .buttonBorderShape(.circle)
        .tint(DSColor.ink)
        .accessibilityLabel("Close Studio")
        .accessibilityHint(origin.returnHint)
        .accessibilityInputLabels(["Close Studio", "Close"])
        .accessibilityIdentifier("workspace.close")
        .accessibilitySortPriority(1)
        .padding(.leading, 12)
        .padding(.top, 4)
    }
}
