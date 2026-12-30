import UIKit
import VisionKit

/// The system's document camera for the pages of a handmade book: it finds each page's edges, flattens it and takes one
/// after another, in the colours the person chooses there (EXPERIENCE.md § 6.5). It asks for the camera as a photo does.
@MainActor
final class StudioPageScanner: NSObject {
    enum Answer: Sendable {
        case pages(StudioScannedPages)
        case cancelled
        case failed
    }

    private var waiting: CheckedContinuation<Answer, Never>?
    private weak var shown: UIViewController?

    /// False on a Mac, in the simulator and on a device without the hardware.
    static var isSupported: Bool {
        #if DEBUG && targetEnvironment(simulator)
        if StudioCameraStandIn.isOn { return true }
        #endif
        return VNDocumentCameraViewController.isSupported
    }

    func scan(over view: UIView) async -> Answer {
        guard waiting == nil, let presenter = WebUIPanels.topmostController(over: view) else { return .cancelled }
        let camera = makeCamera()
        // Over the Studio, as for a photo, so its page keeps running behind the camera.
        camera.modalPresentationStyle = .overFullScreen
        camera.modalPresentationCapturesStatusBarAppearance = true
        shown = camera
        return await withCheckedContinuation { continuation in
            waiting = continuation
            presenter.present(camera, animated: true)
        }
    }

    /// The workspace is gone, or its person signed out: the camera closes with it.
    func cancel() {
        shown?.presentingViewController?.dismiss(animated: false)
        shown = nil
        finish(.cancelled)
    }

    private func makeCamera() -> UIViewController {
        #if DEBUG && targetEnvironment(simulator)
        if let pages = StudioCameraStandIn.pages {
            return StudioCameraStandIn.scanner(pages: pages) { [weak self] answer in
                if let camera = self?.shown { self?.close(camera, with: answer) }
            }
        }
        #endif
        let camera = VNDocumentCameraViewController()
        camera.delegate = self
        return camera
    }

    /// The camera leaves first: whatever comes next shows from the screen under it.
    private func close(_ camera: UIViewController, with answer: Answer) {
        guard let presenter = camera.presentingViewController else { return finish(answer) }
        presenter.dismiss(animated: true) { [weak self] in self?.finish(answer) }
    }

    private func finish(_ answer: Answer) {
        let continuation = waiting
        waiting = nil
        continuation?.resume(returning: answer)
    }
}

// VisionKit calls these on the main thread; its interface does not say so. The camera asks by itself before it throws
// away pages that were taken, so a cancel here is final.
extension StudioPageScanner: VNDocumentCameraViewControllerDelegate {
    nonisolated func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                                  didFinishWith scan: VNDocumentCameraScan) {
        let pages = StudioScannedPages(count: scan.pageCount) { scan.imageOfPage(at: $0) }
        MainActor.assumeIsolated { close(controller, with: .pages(pages)) }
    }

    nonisolated func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        MainActor.assumeIsolated { close(controller, with: .cancelled) }
    }

    nonisolated func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                                  didFailWithError error: any Error) {
        MainActor.assumeIsolated { close(controller, with: .failed) }
    }
}

/// The pages of one scan, none of them open. A page's full-size image is made when it is asked for and is gone again
/// once its JPEG is there, so a whole book never sits in memory. Unchecked, as the scan itself is not marked safe to
/// send: it is finished when it gets here, and only one task at a time reads it.
struct StudioScannedPages: @unchecked Sendable {
    let count: Int
    private let image: (Int) -> UIImage

    init(count: Int, image: @escaping (Int) -> UIImage) {
        self.count = count
        self.image = image
    }

    /// Always the usual size: a scan has no table around its page, and the book keeps a flat page no larger.
    func photo(at index: Int) async -> StudioPickedPhoto {
        await StudioPickedPhoto.fromCamera(named: StudioPageScan.name(at: index),
                                           longEdge: StudioMediaRequest.usualLongEdge, isScan: true) { self.image(index) }
    }
}
