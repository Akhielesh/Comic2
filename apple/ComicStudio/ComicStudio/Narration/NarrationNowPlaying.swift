import ImageIO
import MediaPlayer
import UIKit

/// Read to me on the lock screen, in Control Center, on headphones and in the car: the comic's title, creator and
/// cover, where the reading is, and controls that move by line. The caller decides what may be shown; a public comic
/// shows its title and cover, as everywhere else.
@MainActor
final class NarrationNowPlaying {
    struct Controls {
        var play: @MainActor @Sendable () -> Void
        var pause: @MainActor @Sendable () -> Void
        var toggle: @MainActor @Sendable () -> Void
        var next: @MainActor @Sendable () -> Void
        var previous: @MainActor @Sendable () -> Void
        var stop: @MainActor @Sendable () -> Void
        var speed: @MainActor @Sendable (NarrationSpeed) -> Void
    }

    private var info: [String: Any] = [:]
    private var targets: [(command: MPRemoteCommand, target: Any)] = []
    private var coverTask: Task<Void, Never>?

    func begin(title: String, creator: String?, album: String, controls: Controls,
               cover: (@Sendable () async throws -> Data)?) {
        end()
        info = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: creator ?? "DreamStream",
            MPMediaItemPropertyAlbumTitle: album,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue
        ]
        let center = MPRemoteCommandCenter.shared()
        add(center.playCommand) { _ in controls.play() }
        add(center.pauseCommand) { _ in controls.pause() }
        add(center.togglePlayPauseCommand) { _ in controls.toggle() }
        add(center.nextTrackCommand) { _ in controls.next() }
        add(center.previousTrackCommand) { _ in controls.previous() }
        add(center.stopCommand) { _ in controls.stop() }
        center.changePlaybackRateCommand.supportedPlaybackRates = NarrationSpeed.allCases.map { NSNumber(value: $0.rawValue) }
        add(center.changePlaybackRateCommand) { rate in controls.speed(NarrationSpeed(nearest: rate)) }
        // Lines are the unit: no skipping by seconds and no dragging the position.
        for command in [center.skipForwardCommand, center.skipBackwardCommand, center.changePlaybackPositionCommand,
                        center.seekForwardCommand, center.seekBackwardCommand] as [MPRemoteCommand] {
            command.isEnabled = false
        }
        guard let cover else { return }
        coverTask = Task { [weak self] in
            guard let data = try? await cover(), let image = await Self.picture(from: data), !Task.isCancelled else { return }
            self?.show(image)
        }
    }

    /// Another edition has its own title. The next `update` shows it.
    func retitle(_ title: String, album: String) {
        guard !info.isEmpty else { return }
        info[MPMediaItemPropertyTitle] = title
        info[MPMediaItemPropertyAlbumTitle] = album
    }

    /// Seconds are at normal speed; the system moves the position on by itself at `speed` while `isPlaying`.
    func update(position: Double, duration: Double, speed: NarrationSpeed, isPlaying: Bool, line: Int, count: Int) {
        guard !info.isEmpty else { return }
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = position
        info[MPMediaItemPropertyPlaybackDuration] = duration
        info[MPNowPlayingInfoPropertyPlaybackRate] = isPlaying ? speed.rawValue : 0.0
        info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = speed.rawValue
        info[MPNowPlayingInfoPropertyPlaybackQueueIndex] = max(0, line - 1)
        info[MPNowPlayingInfoPropertyPlaybackQueueCount] = count
        let center = MPNowPlayingInfoCenter.default()
        center.nowPlayingInfo = info
        center.playbackState = isPlaying ? .playing : .paused
    }

    func end() {
        coverTask?.cancel()
        coverTask = nil
        for (command, target) in targets { command.removeTarget(target) }
        targets = []
        guard !info.isEmpty else { return }
        info = [:]
        let center = MPNowPlayingInfoCenter.default()
        center.nowPlayingInfo = nil
        center.playbackState = .stopped
    }

    private func show(_ image: UIImage) {
        guard !info.isEmpty else { return }
        info[MPMediaItemPropertyArtwork] = Self.artwork(image)
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func add(_ command: MPRemoteCommand, _ perform: @escaping @MainActor @Sendable (Double) -> Void) {
        command.isEnabled = true
        targets.append((command, Self.target(for: command, perform)))
    }

    /// Outside the main actor, because the system may call a command on any thread.
    private nonisolated static func target(for command: MPRemoteCommand,
                                           _ perform: @escaping @MainActor @Sendable (Double) -> Void) -> Any {
        command.addTarget { event in
            let rate = Double((event as? MPChangePlaybackRateCommandEvent)?.playbackRate ?? 1)
            Task { @MainActor in perform(rate) }
            return .success
        }
    }

    /// Also outside the main actor: the system asks for the picture on a thread of its own.
    private nonisolated static func artwork(_ image: UIImage) -> MPMediaItemArtwork {
        MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    private nonisolated static func picture(from data: Data) async -> UIImage? {
        await Task.detached(priority: .utility) { () -> UIImage? in
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 900
                  ] as CFDictionary) else { return nil }
            return UIImage(cgImage: picture)
        }.value
    }
}
