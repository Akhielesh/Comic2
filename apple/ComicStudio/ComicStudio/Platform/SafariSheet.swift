import SafariServices
import SwiftUI
import UIKit

/// A page outside DreamStream in an in-app Safari sheet (`SFSafariViewController`, R77 (c)): the person reads it without
/// leaving the app and closes it with Done. Present it as a sheet's whole content through `sheetContent()`. The URL
/// must be HTTP or HTTPS (`SFSafariViewController` refuses anything else); `WebLink`, `StudioNavigationPolicy` and the
/// reader's Open in browser (a comic's own web page) only ever send those here.
struct SafariSheet: UIViewControllerRepresentable {
    /// The identifier UI tests find the sheet by. The system draws Safari from its own process, so XCUITest still reads
    /// the page under the sheet as tappable; this identifier is how a test knows the sheet is up. An identifier is for
    /// automation only: VoiceOver reads and moves through the sheet as before.
    static let accessibilityIdentifier = "safariSheet"

    /// One page to show, with its own identity, so the same address opened twice presents twice.
    struct Link: Identifiable, Equatable {
        let id = UUID()
        let url: URL
    }

    let url: URL
    /// Called when the person taps Done; the presenter clears its binding, so the sheet's state and SwiftUI's agree.
    let onDone: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onDone: onDone)
    }

    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.dismissButtonStyle = .done
        controller.preferredControlTintColor = .dsInk
        controller.delegate = context.coordinator
        controller.view.accessibilityIdentifier = Self.accessibilityIdentifier
        return controller
    }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}

    /// The sheet's whole content, edge to edge.
    func sheetContent() -> some View {
        ignoresSafeArea()
            .accessibilityIdentifier(Self.accessibilityIdentifier)
    }

    final class Coordinator: NSObject, SFSafariViewControllerDelegate {
        let onDone: () -> Void

        init(onDone: @escaping () -> Void) {
            self.onDone = onDone
        }

        func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
            onDone()
        }
    }
}
