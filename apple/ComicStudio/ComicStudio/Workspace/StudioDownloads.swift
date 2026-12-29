import Observation
import UIKit
import WebKit

/// The files the Studio's page gives (EXPERIENCE.md § 6.1): each is saved in a folder of its own and handed over in the
/// system's share sheet, one at a time in the order they were asked for (`StudioFileQueue`). The app keeps none: a file goes
/// when its sheet closes, and all of them when the workspace closes or its person signs out.
@MainActor
@Observable
final class StudioDownloads: NSObject {
    /// The person waits for a file.
    private(set) var isPreparing = false
    /// Counts the files that could not be saved, for the haptic.
    private(set) var failures = 0

    @ObservationIgnored weak var session: StudioSession?
    @ObservationIgnored private var queue = StudioFileQueue()
    @ObservationIgnored private var running: [UUID: WKDownload] = [:]
    @ObservationIgnored private var files: [UUID: URL] = [:]
    @ObservationIgnored private var handingOver: Task<Void, Never>?
    @ObservationIgnored private let sheet = StudioShareSheet()
    @ObservationIgnored private weak var alert: UIAlertController?

    private static let folder = FileManager.default.temporaryDirectory
        .appendingPathComponent("StudioFiles", isDirectory: true)

    /// Whatever a launch before this one left behind, and everything there is once nobody is there to take it.
    static func removeFiles() {
        try? FileManager.default.removeItem(at: folder)
    }

    /// A page can still be at work on a file when the workspace closes; nobody is there to take it then.
    func take(_ download: WKDownload) {
        let id = UUID()
        guard session?.isOpen == true, queue.add(id) else {
            download.cancel(nil)
            return
        }
        running[id] = download
        download.delegate = self
        watch(id)
        goOn()
    }

    /// WebKit waits without end for a server that does not answer, or stops halfway.
    private func watch(_ id: UUID) {
        Task {
            var patience = StudioFilePatience()
            while (try? await Task.sleep(for: .seconds(StudioFilePatience.lookEvery))) != nil, let download = running[id] {
                guard patience.isOver(bytes: download.progress.completedUnitCount) else { continue }
                stop(download)
                finish(id, .failed)
            }
        }
    }

    /// Nothing more is heard of it.
    private func stop(_ download: WKDownload) {
        download.delegate = nil
        download.cancel(nil)
    }

    /// The workspace closed, or its person signed out: nothing more comes, and nothing is said about it.
    func cancel() {
        handingOver?.cancel()
        handingOver = nil
        for download in running.values { stop(download) }
        running = [:]
        files = [:]
        queue = StudioFileQueue()
        sheet.cancel()
        alert?.presentingViewController?.dismiss(animated: false)
        Self.removeFiles()
        goOn()
    }

    private func finish(_ id: UUID, _ outcome: StudioFileQueue.Outcome) {
        running[id] = nil
        queue.finish(id, outcome)
        goOn()
    }

    private func forget(_ id: UUID) {
        running[id] = nil
        files[id] = nil
        queue.remove(id)
        try? FileManager.default.removeItem(at: Self.folder(of: id))
        goOn()
    }

    private func goOn() {
        if isPreparing != queue.isPreparing { isPreparing = queue.isPreparing }
        guard handingOver == nil, queue.next != nil else { return }
        handingOver = Task { await handOver() }
    }

    /// Gives the person each file that is ready, once nothing else is over the Studio.
    private func handOver() async {
        while let file = queue.next, let session {
            // Whatever is in the way (a picker, an alert of the page's, the reader) tells nobody when it has gone.
            while !session.isInFront {
                guard (try? await Task.sleep(for: .milliseconds(300))) != nil else { return }
            }
            session.systemSheet(isShown: true)
            if file.outcome == .saved, let place = files[file.id] {
                await sheet.open(file: place, over: session.web.webView)
            } else {
                failures += 1
                await WebUIPanels.tell("Couldn’t save that file.", message: "Try again.", over: session.web.webView) {
                    alert = $0
                }
            }
            session.systemSheet(isShown: false)
            guard !Task.isCancelled else { return }
            forget(file.id)
        }
        handingOver = nil
    }

    private func id(of download: WKDownload) -> UUID? {
        running.first { $0.value === download }?.key
    }

    private static func folder(of id: UUID) -> URL {
        folder.appendingPathComponent(id.uuidString, isDirectory: true)
    }
}

extension StudioDownloads: WKDownloadDelegate {
    /// WebKit fails where a file is there already, so every file has a folder to itself.
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String) async -> URL? {
        guard let id = id(of: download) else { return nil }
        let folder = Self.folder(of: id)
        let status = (response as? HTTPURLResponse)?.statusCode
        guard StudioNavigationPolicy.isStudioFile(answeredFrom: response.url, status: status),
              (try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)) != nil else {
            finish(id, .failed)
            return nil
        }
        let name = StudioFileName.clean(suggestedFilename, mimeType: response.mimeType)
        let place = folder.appendingPathComponent(name, isDirectory: false)
        files[id] = place
        return place
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let id = id(of: download) { finish(id, .saved) }
    }

    /// Every failure counts, whatever it is called: WebKit says "cancelled" for a file it cannot write, as on a full
    /// iPhone. One the app has stopped itself is not reported here.
    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        if let id = id(of: download) { finish(id, .failed) }
    }
}
