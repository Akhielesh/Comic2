import Foundation

/// Which comic of which owner a download is for; it travels with the download, also while the app is closed.
struct OfflineTicket: Hashable, Sendable {
    /// The owner's folder.
    let owner: String
    let slug: String

    init(owner: String, slug: String) {
        self.owner = owner
        self.slug = slug
    }

    init?(_ text: String?) {
        guard let parts = text?.split(separator: "|"), parts.count == 2 else { return nil }
        self.init(owner: String(parts[0]), slug: String(parts[1]))
    }

    var text: String { owner + "|" + slug }
}

enum OfflineOutcome: Sendable {
    /// The file is in the folder for arriving downloads.
    case arrived(URL)
    case failed
    case noRoom
    /// The system gave it up and will not go back to it, as it does when the person closes the app in the app switcher.
    case ended
}

typealias OfflineReport = @Sendable (_ ticket: OfflineTicket, _ url: URL, _ outcome: OfflineOutcome) -> Void

/// Downloads a comic's files, one report for each.
@MainActor
protocol OfflineFetching: AnyObject {
    func begin(_ urls: [URL], for ticket: OfflineTicket, allowsMetered: Bool)
    /// One comic's downloads, or all of them.
    func stop(_ slug: String?)
    /// What an earlier launch started and is still under way. Anything that is over by then is only reported.
    func running() async -> [(OfflineTicket, URL)]
}

/// The system's background downloads: started by the person's tap, they go on when they leave the app, and wait for a
/// connection that is allowed. They never wake the app; what finished meanwhile is taken in at the next launch.
@MainActor
final class OfflineDownloads: NSObject, OfflineFetching {
    nonisolated private let arriving: URL
    nonisolated private let report: OfflineReport
    /// One thing after the other, so what is stopped never takes along what was started after it.
    private var work: Task<Void, Never>?

    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.background(
            withIdentifier: "ai.dreamstreamstudio.comicstudio.offline"
        )
        configuration.isDiscretionary = false
        configuration.sessionSendsLaunchEvents = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCredentialStorage = nil
        configuration.httpMaximumConnectionsPerHost = 4
        // A download nobody came back to for a day is given up.
        configuration.timeoutIntervalForResource = 24 * 60 * 60
        return URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }()

    init(arriving: URL, report: @escaping OfflineReport) {
        self.arriving = arriving
        self.report = report
        super.init()
    }

    func begin(_ urls: [URL], for ticket: OfflineTicket, allowsMetered: Bool) {
        let session = session
        next {
            for url in urls {
                var request = URLRequest(url: url)
                request.httpShouldHandleCookies = false
                request.allowsCellularAccess = allowsMetered
                request.allowsExpensiveNetworkAccess = allowsMetered
                let task = session.downloadTask(with: request)
                task.taskDescription = ticket.text
                task.resume()
            }
        }
    }

    func stop(_ slug: String?) {
        let session = session
        next {
            for task in await session.allTasks
            where slug == nil || OfflineTicket(task.taskDescription)?.slug == slug {
                task.cancel()
            }
        }
    }

    func running() async -> [(OfflineTicket, URL)] {
        await session.allTasks.compactMap { task in
            guard task.state == .running || task.state == .suspended,
                  let ticket = OfflineTicket(task.taskDescription), let url = task.originalRequest?.url else { return nil }
            return (ticket, url)
        }
    }

    /// Off the main thread: a long comic is a few hundred downloads.
    private func next(_ step: @escaping @Sendable () async -> Void) {
        let before = work
        work = Task.detached(priority: .userInitiated) {
            await before?.value
            await step()
        }
    }
}

extension OfflineDownloads: URLSessionDownloadDelegate {
    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                                didFinishDownloadingTo location: URL) {
        guard let ticket = OfflineTicket(downloadTask.taskDescription),
              let url = downloadTask.originalRequest?.url else { return }
        // The answer has to come from the address itself; a background download follows redirects without asking.
        guard let response = downloadTask.response as? HTTPURLResponse, response.statusCode == 200,
              response.url == url else {
            report(ticket, url, .failed)
            return
        }
        // The system deletes its file as soon as this returns.
        let file = arriving.appendingPathComponent(UUID().uuidString)
        do {
            try OfflineStore.makeFolder(arriving)
            try FileManager.default.moveItem(at: location, to: file)
            report(ticket, url, .arrived(file))
        } catch {
            report(ticket, url, .noRoom)
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        guard let error, let ticket = OfflineTicket(task.taskDescription),
              let url = task.originalRequest?.url else { return }
        let code = (error as? URLError)?.code
        if code == .cancelled {
            // `stop` has nothing to report; a download the system cancelled would be waited for in vain.
            if (error as NSError).userInfo[NSURLErrorBackgroundTaskCancelledReasonKey] != nil { report(ticket, url, .ended) }
            return
        }
        let isFull = code == .cannotCreateFile || code == .cannotWriteToFile || code == .cannotMoveFile
        report(ticket, url, isFull ? .noRoom : .failed)
    }
}

#if DEBUG && targetEnvironment(simulator)
/// A UI test's downloads: its own pages, one after the other, while the app is open.
@MainActor
final class ScriptedDownloads: OfflineFetching {
    private let network: PublicationNetwork
    private let arriving: URL
    private let report: OfflineReport
    private var tasks: [String: Task<Void, Never>] = [:]

    init(network: PublicationNetwork, arriving: URL, report: @escaping OfflineReport) {
        self.network = network
        self.arriving = arriving
        self.report = report
    }

    func begin(_ urls: [URL], for ticket: OfflineTicket, allowsMetered: Bool) {
        let (network, arriving, report) = (network, arriving, report)
        let before = tasks[ticket.slug]
        tasks[ticket.slug] = Task.detached {
            await before?.value
            for url in urls {
                guard !Task.isCancelled else { return }
                let file = arriving.appendingPathComponent(UUID().uuidString)
                do {
                    let data = url.pathExtension == "wav" ? try await network.audio(url) : try await network.artwork(url)
                    try OfflineStore.makeFolder(arriving)
                    try data.write(to: file)
                    report(ticket, url, .arrived(file))
                } catch {
                    report(ticket, url, .failed)
                }
            }
        }
    }

    func stop(_ slug: String?) {
        for (key, task) in tasks where slug == nil || key == slug {
            task.cancel()
            tasks[key] = nil
        }
    }

    func running() async -> [(OfflineTicket, URL)] { [] }
}
#endif
