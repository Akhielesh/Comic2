import LinkPresentation
import UIKit

/// The system share sheet for the Studio's `share.open`: the comic's link under its title, with nothing fetched to show it.
@MainActor
final class StudioShareSheet {
    private var waiting: CheckedContinuation<Bool, Never>?
    private weak var shown: UIActivityViewController?

    /// True once the person shared it, false when they closed the sheet.
    func open(_ request: StudioShareRequest, over view: UIView) async -> Bool {
        guard waiting == nil, let presenter = WebUIPanels.topmostController(over: view) else { return false }
        var items: [Any] = [StudioShareLink(title: request.title, url: request.url)]
        if let text = request.text, !text.isEmpty { items.append(text) }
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
            presenter.present(sheet, animated: true)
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
