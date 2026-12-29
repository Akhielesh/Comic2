import AVFoundation
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// A photo the person chose or took, ready for the Studio.
enum StudioPickedPhoto: Sendable {
    case jpeg(Data, name: String)
    /// It could not be opened; the Studio says so in its own words.
    case unreadable(name: String)
}

/// The system photo picker and the camera for the Studio's `media.pick` (EXPERIENCE.md § 6.2). The picker runs outside the
/// app and needs no permission; the camera asks once. Photos are turned into JPEGs one after another off the main thread,
/// so twenty large ones never sit in memory together.
@MainActor
final class StudioMediaPicker: NSObject {
    enum CameraAnswer {
        case photo(StudioPickedPhoto)
        case cancelled
        /// The person has said no to the camera; they were told where to change it.
        case denied
    }

    private var library: CheckedContinuation<[PHPickerResult], Never>?
    private var camera: CheckedContinuation<UIImage?, Never>?
    private weak var shown: UIViewController?

    static var hasCamera: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    /// Up to `max` photos from the library, in the order they were chosen; empty when the person chose none.
    func choose(max: Int, over view: UIView, willPrepare: () -> Void) async -> [StudioPickedPhoto] {
        let results = await showLibrary(max: max, over: view)
        guard !results.isEmpty else { return [] }
        willPrepare()
        var photos: [StudioPickedPhoto] = []
        for (index, result) in results.prefix(max).enumerated() {
            let name = StudioMediaFile.name(from: result.itemProvider.suggestedName, index: index)
            photos.append(await Self.photo(from: result.itemProvider, name: name))
        }
        return photos
    }

    /// One new photo from the camera.
    func takePhoto(over view: UIView, willPrepare: () -> Void) async -> CameraAnswer {
        if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
        }
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            explainCameraSetting(over: view)
            return .denied
        }
        guard let image = await showCamera(over: view) else { return .cancelled }
        willPrepare()
        let name = StudioMediaFile.name(from: nil, index: 0)
        // The camera's picture carries its orientation as a tag; the transcoder turns it upright.
        let original = await Task.detached(priority: .userInitiated) { image.jpegData(compressionQuality: 0.95) }.value
        guard let original,
              let jpeg = try? await PhotoTranscoder.jpeg(from: original, longEdge: PhotoTranscoder.studioLongEdge,
                                                         quality: PhotoTranscoder.studioQuality) else {
            return .photo(.unreadable(name: name))
        }
        return .photo(.jpeg(jpeg, name: name))
    }

    /// The workspace is gone: whatever is still up closes, and its request ends as if the person had cancelled.
    func cancel() {
        shown?.presentingViewController?.dismiss(animated: false)
        shown = nil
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

    private func explainCameraSetting(over view: UIView) {
        guard let presenter = WebUIPanels.topmostController(over: view) else { return }
        let alert = UIAlertController(title: "The camera is off for DreamStream",
                                      message: "To take a photo, turn on the camera in Settings.",
                                      preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Not now", style: .cancel))
        alert.addAction(UIAlertAction(title: "Open Settings", style: .default) { _ in
            if let settings = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(settings) }
        })
        presenter.present(alert, animated: true)
    }

    private static func photo(from provider: NSItemProvider, name: String) async -> StudioPickedPhoto {
        await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
                // The file goes away when this handler returns, so the JPEG is made here, on the provider's own queue.
                if let url, let jpeg = try? PhotoTranscoder.studioJPEG(fromFileAt: url),
                   jpeg.count <= StudioMediaFile.largest {
                    continuation.resume(returning: .jpeg(jpeg, name: name))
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
