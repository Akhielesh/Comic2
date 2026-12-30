import LinkPresentation
import UIKit

/// The system share sheet over the Studio: for `share.open` the comic's link under its title, with nothing fetched to show
/// it, and for a download the file.
@MainActor
final class StudioShareSheet {
    private var waiting: CheckedContinuation<Bool, Never>?
    private weak var shown: UIActivityViewController?

    /// True once the person shared it, false when they closed the sheet.
    func open(_ request: StudioShareRequest, over view: UIView) async -> Bool {
        var items: [Any] = [StudioShareLink(title: request.title, url: request.url)]
        if let text = request.text, !text.isEmpty { items.append(text) }
        return await open(items, over: view)
    }

    /// Offers a file, which has to stay until this returns: the sheet comes back when the person changes their mind in
    /// what they chose from it, and says each time that it is done.
    func open(file: URL, over view: UIView) async {
        // UI tests find the sheet by it, and tell one file's from the next one's.
        _ = await open([file], over: view, identifier: "studio.file." + file.lastPathComponent)
        while let shown, shown.presentingViewController != nil, !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(300))
        }
    }

    private func open(_ items: [Any], over view: UIView, identifier: String? = nil) async -> Bool {
        guard waiting == nil, let presenter = WebUIPanels.topmostController(over: view) else { return false }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { [weak self] _, completed, _, _ in
            self?.finish(completed)
        }
        // On iPad and the Mac the sheet is a popover, which must point somewhere; the Studio's button is the page's own.
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        shown = sheet
        return await withCheckedContinuation { continuation in
            waiting = continuation
            presenter.present(sheet, animated: true) {
                if let identifier { sheet.view.accessibilityIdentifier = identifier }
            }
        }
    }

    /// The workspace is gone, or its person signed out: the sheet closes with it.
    func cancel() {
        shown?.presentingViewController?.dismiss(animated: false)
        shown = nil
        finish(false)
    }

    private func finish(_ shared: Bool) {
        let continuation = waiting
        waiting = nil
        continuation?.resume(returning: shared)
    }
}

/// A link that names itself, so the sheet's header reads the comic's title at once.
private final class StudioShareLink: NSObject, UIActivityItemSource {
    private let title: String
    private let url: URL

    init(title: String, url: URL) {
        self.title = title
        self.url = url
    }

    func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController,
                                itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController,
                                subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
        title
    }

    func activityViewControllerLinkMetadata(_ activityViewController: UIActivityViewController) -> LPLinkMetadata? {
        let metadata = LPLinkMetadata()
        metadata.originalURL = url
        metadata.url = url
        metadata.title = title
        return metadata
    }
}
