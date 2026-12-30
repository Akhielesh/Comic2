import AVFoundation
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// A photo the person chose or took, ready for the Studio.
enum StudioPickedPhoto: Sendable {
    case jpeg(Data, name: String, isScan: Bool)
    /// It could not be opened; the Studio says so in its own words.
    case unreadable(name: String)

    /// The camera's `image` as the Studio's JPEG, made off the main thread. The image is asked for there too, and goes as
    /// soon as it has been read.
    static func fromCamera(named name: String, longEdge: Int, isScan: Bool = false,
                           _ image: @escaping @Sendable () -> UIImage) async -> StudioPickedPhoto {
        // The camera's picture carries its orientation as a tag; the transcoder turns it upright.
        let original = await Task.detached(priority: .userInitiated) {
            autoreleasepool { image().jpegData(compressionQuality: 0.95) }
        }.value
        guard let original,
              let jpeg = try? await PhotoTranscoder.jpeg(from: original, longEdge: longEdge,
                                                         quality: PhotoTranscoder.studioQuality) else {
            return .unreadable(name: name)
        }
        return .jpeg(jpeg, name: name, isScan: isScan)
    }
}

/// What the person picked, in order. Scanned pages are opened one at a time, each only when the one before it is kept.
@MainActor
struct StudioPickedPhotos {
    let count: Int
    let photo: @MainActor (Int) async -> StudioPickedPhoto

    init(_ photos: [StudioPickedPhoto]) {
        count = photos.count
        photo = { photos[$0] }
    }

    init(_ pages: StudioScannedPages, count: Int) {
        self.count = count
        photo = { await pages.photo(at: $0) }
    }
}

/// The pages of the last scan there was no room for, as the session holds them for the person.
@MainActor
struct StudioRestOfScan {
    /// How many wait now.
    let waiting: Int
    /// Keeps these pages of a new scan in their place; false when that did not work.
    let keep: @MainActor (Range<Int>, StudioScannedPages) async -> Bool
}

/// The system photo picker, the camera and the document camera for the Studio's `media.pick` (EXPERIENCE.md § 6.2, 6.5).
/// The picker runs outside the app and needs no permission; the camera asks once. Photos are turned into JPEGs one after
/// another off the main thread, so twenty large ones never sit in memory together.
@MainActor
final class StudioMediaPicker: NSObject {
    enum CameraAnswer {
        case photos(StudioPickedPhotos)
        /// The pages that wait on this device.
        case restOfScan
        case cancelled
        /// The person has said no to the camera; they were told where to change it.
        case denied
    }

    private var library: CheckedContinuation<[PHPickerResult], Never>?
    private var camera: CheckedContinuation<UIImage?, Never>?
    private weak var shown: UIViewController?
    private let scanner = StudioPageScanner()
    private let lastTouch = StudioLastTouch()
    /// Counts the requests that were ended from outside, so nothing more is said to whoever comes next.
    private var cancels = 0

    static var hasCamera: Bool {
        #if DEBUG && targetEnvironment(simulator)
        if StudioCameraStandIn.isOn { return true }
        #endif
        return UIImagePickerController.isSourceTypeAvailable(.camera)
    }

    /// The Studio's page is in `view` now: the camera's menu opens from where the person touched it.
    func follow(_ view: UIView) {
        lastTouch.follow(view)
    }

    /// The photos for `request` from the library, in the order they were chosen; empty when the person chose none.
    func choose(for request: StudioMediaRequest, over view: UIView,
                willPrepare: () -> Void) async -> [StudioPickedPhoto] {
        let results = await showLibrary(max: request.max, over: view).prefix(request.max)
        guard !results.isEmpty else { return [] }
        willPrepare()
        var photos: [StudioPickedPhoto] = []
        for (index, result) in results.enumerated() {
            let name = StudioMediaFile.name(from: result.itemProvider.suggestedName, index: index)
            photos.append(await Self.photo(from: result.itemProvider, name: name,
                                           longEdge: request.longEdge(for: results.count)))
        }
        return photos
    }

    /// Pictures from the camera: one photo or, when `request` has room for more and the device can, the scanned pages of
    /// a book, as the person chooses. Without `rest`, pages that do not fit are not kept.
    func useCamera(for request: StudioMediaRequest, rest: StudioRestOfScan?, over view: UIView,
                   willPrepare: () -> Void) async -> CameraAnswer {
        let room = request.max
        let modes = StudioCameraMode.offered(room: room, scansPages: StudioPageScanner.isSupported,
                                             waiting: rest?.waiting ?? 0)
        let isOff = cameraStatus == .denied || cameraStatus == .restricted
        // Somebody who has turned the camera off is not asked first how they want to use it, but pages that wait need none.
        if isOff, (rest?.waiting ?? 0) == 0 {
            explainCameraSetting(for: modes, over: view)
            return .denied
        }
        guard let mode = modes.count > 1 ? await choose(from: modes, room: room, over: view) : modes.first else { return .cancelled }
        if case .rest = mode { return .restOfScan }
        if cameraStatus == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
        }
        guard cameraStatus == .authorized else {
            explainCameraSetting(for: modes, over: view)
            return .denied
        }
        guard mode == .pages else { return await takePhoto(for: request, over: view, willPrepare: willPrepare) }
        return await scanPages(for: request, rest: rest, over: view, willPrepare: willPrepare)
    }

    private var cameraStatus: AVAuthorizationStatus {
        #if DEBUG && targetEnvironment(simulator)
        if StudioCameraStandIn.isOn { return .authorized }
        #endif
        return AVCaptureDevice.authorizationStatus(for: .video)
    }

    /// Nil when the person closed the menu.
    private func choose(from modes: [StudioCameraMode], room: Int, over view: UIView) async -> StudioCameraMode? {
        guard let presenter = WebUIPanels.topmostController(over: view) else { return nil }
        return await withCheckedContinuation { continuation in
            let reply = WebPanelReply<StudioCameraMode?>(fallback: nil) { continuation.resume(returning: $0) }
            let menu = UIAlertController(title: nil, message: StudioCameraMode.limit(for: modes, room: room),
                                         preferredStyle: .actionSheet)
            for mode in modes {
                menu.addAction(UIAlertAction(title: mode.title, style: .default) { _ in reply.send(mode) })
            }
            // The system leaves this out where a tap beside the menu does the same.
            menu.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.send(nil) })
            if let popover = menu.popoverPresentationController { lastTouch.anchor(popover, in: view) }
            shown = menu
            presenter.present(menu, animated: true)
        }
    }

    private func takePhoto(for request: StudioMediaRequest, over view: UIView,
                           willPrepare: () -> Void) async -> CameraAnswer {
        guard let image = await showCamera(over: view) else { return .cancelled }
        willPrepare()
        let name = StudioMediaFile.name(from: nil, index: 0)
        let photo = await StudioPickedPhoto.fromCamera(named: name, longEdge: request.longEdge(for: 1)) { image }
        return .photos(StudioPickedPhotos([photo]))
    }

    private func scanPages(for request: StudioMediaRequest, rest: StudioRestOfScan?, over view: UIView,
                           willPrepare: () -> Void) async -> CameraAnswer {
        switch await scanner.scan(over: view) {
        case .pages(let pages):
            let scan = StudioPageScan(scanned: pages.count, room: request.max)
            let cancels = cancels
            var isKept = false
            if let rest, !scan.rest.isEmpty {
                let question = StudioRestQuestion(earlier: rest.waiting, new: scan.rest.count)
                let takesPlace = rest.waiting == 0 ? true : await ask(question, over: view)
                willPrepare()
                if takesPlace { isKept = await rest.keep(scan.rest, pages) }
            }
            // The pages that fit are kept for the page also when the workspace has closed meanwhile.
            if cancels == self.cancels, let notice = scan.notice(restIsKept: isKept) { await say(notice, over: view) }
            willPrepare()
            return .photos(StudioPickedPhotos(pages, count: scan.fits))
        case .cancelled:
            return .cancelled
        case .failed:
            await say(.scanFailed, over: view)
            return .cancelled
        }
    }

    /// Whether the new pages take the place of the ones that wait. Closed without an answer, those stay.
    private func ask(_ question: StudioRestQuestion, over view: UIView) async -> Bool {
        guard let presenter = WebUIPanels.topmostController(over: view) else { return false }
        return await withCheckedContinuation { continuation in
            let reply = WebPanelReply(fallback: false) { continuation.resume(returning: $0) }
            let alert = UIAlertController(title: question.title, message: question.message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: question.keepsEarlier, style: .cancel) { _ in reply.send(false) })
            alert.addAction(UIAlertAction(title: question.keepsNew, style: .destructive) { _ in reply.send(true) })
            shown = alert
            presenter.present(alert, animated: true)
        }
    }

    /// Shows `notice` until the person has closed it.
    private func say(_ notice: StudioCameraNotice, over view: UIView) async {
        await WebUIPanels.tell(notice.title, message: notice.message, over: view) { shown = $0 }
    }

    /// The workspace is gone, or its person signed out: whatever is still up closes, and its request ends as if the
    /// person had cancelled.
    func cancel() {
        cancels += 1
        shown?.presentingViewController?.dismiss(animated: false)
        shown = nil
        scanner.cancel()
        finishLibrary([])
        finishCamera(nil)
    }

    private func showLibrary(max: Int, over view: UIView) async -> [PHPickerResult] {
        guard library == nil, camera == nil, let presenter = WebUIPanels.topmostController(over: view) else { return [] }
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = max
        configuration.selection = .ordered
        // The original file, whatever its format: the transcoder reads HEIC itself.
        configuration.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = self
        picker.presentationController?.delegate = self
        shown = picker
        return await withCheckedContinuation { continuation in
            library = continuation
            presenter.present(picker, animated: true)
        }
    }

    private func showCamera(over view: UIView) async -> UIImage? {
        #if DEBUG && targetEnvironment(simulator)
        if StudioCameraStandIn.isOn { return StudioCameraStandIn.drawing(0) }
        #endif
        guard library == nil, camera == nil, let presenter = WebUIPanels.topmostController(over: view) else { return nil }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.mediaTypes = [UTType.image.identifier]
        picker.delegate = self
        // Over the Studio, which stays in its window, so its page keeps running behind the camera.
        picker.modalPresentationStyle = .overFullScreen
        picker.modalPresentationCapturesStatusBarAppearance = true
        shown = picker
        return await withCheckedContinuation { continuation in
            camera = continuation
            presenter.present(picker, animated: true)
        }
    }

    private func finishLibrary(_ results: [PHPickerResult]) {
        let waiting = library
        library = nil
        waiting?.resume(returning: results)
    }

    private func finishCamera(_ image: UIImage?) {
        let waiting = camera
        camera = nil
        waiting?.resume(returning: image)
    }

    private func explainCameraSetting(for modes: [StudioCameraMode], over view: UIView) {
        guard let presenter = WebUIPanels.topmostController(over: view) else { return }
        let notice = StudioCameraMode.cameraIsOff(for: modes)
        let alert = UIAlertController(title: notice.title, message: notice.message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Not now", style: .cancel))
        alert.addAction(UIAlertAction(title: "Open Settings", style: .default) { _ in
            if let settings = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(settings) }
        })
        presenter.present(alert, animated: true)
    }

    private static func photo(from provider: NSItemProvider, name: String, longEdge: Int) async -> StudioPickedPhoto {
        await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
                // The file goes away when this handler returns, so the JPEG is made here, on the provider's own queue.
                if let url, let jpeg = try? PhotoTranscoder.studioJPEG(fromFileAt: url, longEdge: longEdge),
                   jpeg.count <= StudioMediaFile.largest {
                    continuation.resume(returning: .jpeg(jpeg, name: name, isScan: false))
                } else {
                    continuation.resume(returning: .unreadable(name: name))
                }
            }
        }
    }
}

extension StudioMediaPicker: PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        finishLibrary(results)
    }

    // A swipe down closes the picker without an answer of its own.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finishLibrary([])
    }
}

extension StudioMediaPicker: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    func imagePickerController(_ picker: UIImagePickerController,
                               didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        finishCamera(info[.originalImage] as? UIImage)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        finishCamera(nil)
    }
}

/// Where the person last touched the page. The button they used is the page's own and out of the app's sight, and the
/// camera's menu should open from it, as the menus WebKit opens for a page do.
@MainActor
private final class StudioLastTouch: NSObject, UIGestureRecognizerDelegate {
    private weak var view: UIView?
    private var touch: (point: CGPoint, date: Date)?

    func follow(_ view: UIView) {
        guard self.view !== view else { return }
        self.view = view
        touch = nil
        // It only hears of each touch and takes none.
        let listener = UITapGestureRecognizer()
        listener.cancelsTouchesInView = false
        listener.delegate = self
        view.addGestureRecognizer(listener)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        self.touch = (touch.location(in: view), Date())
        return false
    }

    /// Points `popover` at the touch that asked for it, or puts it in the middle when a key or VoiceOver did.
    func anchor(_ popover: UIPopoverPresentationController, in view: UIView) {
        popover.sourceView = view
        if let touch, view === self.view, view.bounds.contains(touch.point), -touch.date.timeIntervalSinceNow < 3 {
            popover.sourceRect = CGRect(x: touch.point.x - 22, y: touch.point.y - 22, width: 44, height: 44)
        } else {
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
    }
}
