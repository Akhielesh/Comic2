import AVFoundation
import Combine
import UIKit

/// Read to me: plays the whole book aloud and turns its pages (EXPERIENCE § 5.9). `NarrationQueue` decides what comes
/// next; this class carries it out: each line is a sound (the cast's recording or the device's voice, `Narration/`)
/// played by an `AVAudioPlayer`, with the next line's player ready before the current one ends. It keeps playing with
/// the screen locked, where Now Playing shows the comic and moves by line.
@MainActor
final class PublishedNarrator: NSObject, ObservableObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    @Published private(set) var queue = NarrationQueue(speed: ReadToMePreferences.speed)
    @Published var problem: NarrationProblem?

    /// The reading that has the sound. Every window's reader has a narrator of its own, but they share the audio session
    /// and the lock screen, so a new reading ends the one before it.
    private(set) static weak var current: PublishedNarrator?
    /// The line, kept while the reading lasts, so that an app the system ended comes back to it (§ 2.8).
    private static let keeper = ReadingKeeper(bringsBack: bringsReadingsBack)

    /// The voice is reading now, not paused. `queue.isActive` is also true while it is paused.
    var isPlaying: Bool { queue.isPlaying }

    /// The line under way: its player, or the utterance the synthesizer speaks when the line could not be rendered.
    private struct Voice {
        let token: Int
        let line: NarrationLine
        var player: AVAudioPlayer?
        var utterance: AVSpeechUtterance?
        /// Whether the synthesizer has the utterance; it is then paused and continued, not spoken again.
        var isSpoken = false
        /// Heard to its end; a player that has ended is back at its start.
        var hasEnded = false
    }

    private let sounds = NarrationLineSounds()
    private let nowPlaying = NarrationNowPlaying()
    private var session: NarrationSession?
    private var speaker: AVSpeechSynthesizer?
    private var reading: NarrationReading?
    private var source: PublicationContentSource?
    private var keptLine: String?
    /// The recordings still to be heard, as the source knows them.
    private var recordingsAhead: [URL] = []
    private var timeline = NarrationTimeline(.empty)
    private var voice: Voice?
    private var upNext: (line: NarrationLine, player: AVAudioPlayer)?
    /// Silence under the voice, so the output stays open between lines: headphones do not swallow a line's first word,
    /// and the reading goes on with the screen locked while a page rests or a recording is on its way.
    private var bed: AVAudioPlayer?
    private var loading: Task<Void, Never>?
    private var loadingNext: Task<Void, Never>?
    private var waiting: Task<Void, Never>?
    /// VoiceOver moves by itself when a page turns or a control appears; only later moves are the person's.
    private var ignoresVoiceOverUntil = Date.distantPast

    override init() {
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(voiceOverMoved(_:)),
                                               name: UIAccessibility.elementFocusedNotification, object: nil)
    }

    // MARK: What the reader asks for

    /// Reads from the page shown, or from the line with this id, to the end of the book.
    func start(_ reading: NarrationReading, source: PublicationContentSource, from line: String? = nil) {
        open(reading, source: source)
        send { $0.start(reading.script, page: reading.page, line: line) }
        if !queue.isActive { closeReading() }
    }

    /// Goes on from this line, chosen in the transcript, whether the voice reads or is paused.
    func read(from line: String) {
        ignoresVoiceOverUntil = Date().addingTimeInterval(1.5)
        send { $0.read(from: line) }
    }

    /// The first comic opened after a launch: where the app was ended with Read to me on, it is back on its line, paused.
    /// Another window's reading and the lock screen stay as they are until Play. `fromAnyPage`: in a column the page kept
    /// need not be the line's.
    func comeBack(_ reading: NarrationReading, source: PublicationContentSource, fromAnyPage: Bool) {
        guard !queue.isActive, let comic = reading.comic,
              let line = Self.keeper.line(for: comic, edition: reading.script.edition, now: Date()) else { return }
        open(reading, source: source)
        // Kept as it is: a reading nobody goes on with lapses.
        keptLine = line
        send { queue in
            queue.comeBack(to: line, in: reading.script, page: reading.page, fromAnyPage: fromAnyPage)
            return []
        }
        if !queue.isActive { closeReading() }
    }

    /// The bar opens with the comic, on the first line of the page shown. Until Play nothing is fetched or kept, and the
    /// sound and the lock screen stay with whoever has them.
    func makeReady(_ reading: NarrationReading, source: PublicationContentSource) {
        guard !queue.isActive else { return }
        open(reading, source: source)
        send { queue in
            queue.makeReady(reading.script, page: reading.page)
            return []
        }
        if !queue.isActive { closeReading() }
    }

    private func open(_ reading: NarrationReading, source: PublicationContentSource) {
        stop()
        problem = nil
        self.reading = reading
        self.source = source
        timeline = NarrationTimeline(reading.script)
        sounds.open(loadAudio: source.loadAudio)
        ignoresVoiceOverUntil = Date().addingTimeInterval(3)
    }

    /// The sound and the lock screen are this reading's from its first word.
    private func claimSound() {
        guard Self.current !== self, let reading else { return }
        Self.current?.stop()
        Self.current = self
        var cover: (@Sendable () async throws -> Data)?
        if let url = reading.coverURL, let source { cover = { try await source.loadGlimpse(url) } }
        nowPlaying.begin(title: reading.title, creator: reading.creator, album: reading.album, controls: controls,
                         cover: cover)
    }

    private static var bringsReadingsBack: Bool {
        #if DEBUG && targetEnvironment(simulator)
        return !DebugLaunchRoute.isUITestLaunch
        #else
        return true
        #endif
    }

    private func keepLine() {
        guard queue.hasBegun, let comic = reading?.comic, let line = queue.line?.id, line != keptLine else { return }
        keptLine = line
        Self.keeper.keep(line: line, edition: queue.script.edition, of: comic, now: Date())
    }

    /// The reader shows another page or edition, or the book was refreshed. A page that was only scrolled to does not take
    /// the voice along; `settle` does. On any other it goes on from `line`, or from the page's first; on its own page it
    /// keeps its line where a column only went on by a part of a screen (`goesOn`).
    func follow(_ reading: NarrationReading, isScrolled: Bool, goesOn: Bool, from line: String?) {
        guard queue.isActive else { return }
        if reading.script != queue.script {
            timeline = reading.script.edition == queue.script.edition
                ? NarrationTimeline(reading.script, keeping: timeline) : NarrationTimeline(reading.script)
        }
        self.reading = reading
        nowPlaying.retitle(reading.title, album: reading.album)
        send { queue in
            queue.replace(reading.script)
                + queue.pageShown(reading.page, scrolled: isScrolled, goesOn: goesOn, line: line)
        }
    }

    /// The person has let a column come to rest, with this page at the reading line and these in sight. `reader` is the
    /// page the reader is on now.
    func settle(on page: Int, inSight: Range<Int>, reader: Int, line: String?) {
        send { $0.settled(on: page, inSight: inSight, reader: reader, line: line) }
    }

    /// A sheet covers the pages (true), or they show again.
    func cover(_ isCovered: Bool) {
        send { $0.isActive && isCovered ? $0.pause(.covered) : $0.release(.covered) }
    }

    func play() {
        ignoresVoiceOverUntil = Date().addingTimeInterval(1.5)
        send { $0.play() }
    }

    func pause() { send { $0.pause() } }
    func togglePlay() { queue.isPlaying ? pause() : play() }
    func nextLine() { skip { $0.nextLine() } }
    func previousLine() { skip { $0.previousLine() } }
    func nextPage() { skip { $0.nextPage() } }
    func previousPage() { skip { $0.previousPage() } }
    func stop() { send { $0.close() } }

    private func skip(_ step: (inout NarrationQueue) -> [NarrationQueue.Command]) {
        // A skip can end VoiceOver's pause, as Play does.
        if !queue.isPlaying { ignoresVoiceOverUntil = Date().addingTimeInterval(1.5) }
        send(step)
    }

    func setSpeed(_ speed: NarrationSpeed) {
        ReadToMePreferences.speed = speed
        send { $0.setSpeed(speed) }
    }

    /// The person chose another narrator, or a voice came or went. It counts from the next line on: the one under way is
    /// read to its end as it began.
    func voicesChanged() {
        sounds.changeVoice(after: voice?.line)
        loadingNext?.cancel()
        upNext = nil
        // In a pause, going on makes the next line ready.
        if queue.isPlaying, case .line(let index) = queue.stop { prepareNext(after: index) }
    }

    func setSleep(_ choice: NarrationSleepTimer.Choice) {
        send { queue in
            queue.setSleep(choice, now: Date())
            return []
        }
    }

    // MARK: Carrying out the queue's commands

    private func send(_ step: (inout NarrationQueue) -> [NarrationQueue.Command]) {
        var next = queue
        let commands = step(&next)
        if next != queue { queue = next }
        if queue.isPlaying { claimSound() }
        keepLine()
        // Before the lines are asked for.
        tellOfRecordings()
        for command in commands { run(command) }
        keepBed()
        updateNowPlaying()
    }

    private func tellOfRecordings() {
        let ahead = queue.recordingsAhead
        guard ahead != recordingsAhead else { return }
        recordingsAhead = ahead
        source?.noticed(ahead.isEmpty ? .stopsListening
            : .hears(edition: queue.script.edition, recordings: ahead, isMetered: ReadingConnection.now != .unmetered))
    }

    private func run(_ command: NarrationQueue.Command) {
        switch command {
        case .turn(let page):
            ignoresVoiceOverUntil = Date().addingTimeInterval(2)
            // Over the voice, VoiceOver's "Page 2" would be a second one; while the reading waits, it is the only answer.
            reading?.turn(page, !queue.isPlaying)
        case .prepare(let indices):
            sounds.prepare(indices.map { queue.script.lines[$0] })
        case .speak(let index, let token):
            speak(index, token: token)
        case .wait(let seconds, let token):
            wait(seconds, token: token)
        case .hold:
            voice?.player?.pause()
            if voice?.utterance != nil { speaker?.pauseSpeaking(at: .immediate) }
        case .resume:
            startVoice()
        case .silence:
            silence()
        case .rate(let speed):
            voice?.player?.rate = Float(speed.rawValue)
        case .report(let problem):
            self.problem = problem
        case .finish:
            let finished = reading?.finished
            closeReading()
            finished?()
        case .stop:
            closeReading()
        }
    }

    private func speak(_ index: Int, token: Int) {
        silence()
        let line = queue.script.lines[index]
        var voice = Voice(token: token, line: line)
        if let ready = upNext, ready.line == line { voice.player = ready.player }
        upNext = nil
        self.voice = voice
        if voice.player != nil {
            startVoice()
        } else {
            loading = Task { [weak self] in await self?.load(line, token: token) }
        }
    }

    /// Reading starts at once (the bar shows Pause); the first line plays once the session is active.
    private func load(_ line: NarrationLine, token: Int) async {
        guard await openSession(for: token) else { return }
        var sound = await sounds.sound(for: line)
        guard isCurrent(token) else { return }
        if case .recording(let data) = sound {
            if let player = makePlayer(data) { return start(player) }
            sound = await sounds.deviceVoice(for: line)
            guard isCurrent(token) else { return }
        }
        switch sound {
        case .voice(let data):
            if let player = makePlayer(data) { return start(player) }
            await speakDirectly(line, token: token)
        case .recording, .unrendered:
            await speakDirectly(line, token: token)
        case .noVoice:
            send { $0.voiceMissing(token, now: Date()) }
        }
    }

    private func isCurrent(_ token: Int) -> Bool {
        !Task.isCancelled && voice?.token == token
    }

    private func openSession(for token: Int) async -> Bool {
        let active = await audioSession().activate()
        guard isCurrent(token) else { return false }
        if active {
            keepBed()
        } else {
            send { $0.audioFailed(token) }
        }
        return active
    }

    private func audioSession() -> NarrationSession {
        if let session { return session }
        let session = NarrationSession { [weak self] event in self?.sessionChanged(event) }
        self.session = session
        return session
    }

    private func makePlayer(_ data: Data) -> AVAudioPlayer? {
        guard let player = try? AVAudioPlayer(data: data), player.duration > 0 else { return nil }
        player.enableRate = true
        player.delegate = self
        // Preparing takes the sound, so not while a call or another app has it; `play` prepares by itself.
        if queue.isPlaying, session?.isActive == true { player.prepareToPlay() }
        return player
    }

    private func start(_ player: AVAudioPlayer) {
        voice?.player = player
        startVoice()
    }

    /// Plays or goes on with the line's sound unless the reading is on hold. A line whose sound is still on its way
    /// comes back here when it arrives.
    private func startVoice() {
        guard queue.isPlaying, let voice else { return }
        guard voice.player != nil || voice.utterance != nil else {
            // After an interruption the session comes back at once, with the silence that keeps the app going behind a
            // locked screen until the sound arrives. Playing is left to `load`.
            if session?.isActive != true {
                Task { [weak self] in _ = await self?.openSession(for: voice.token) }
            }
            return
        }
        if session?.isActive == true { return sound(voice) }
        loading = Task { [weak self] in
            guard let self, await self.openSession(for: voice.token), self.queue.isPlaying else { return }
            self.sound(voice)
        }
    }

    private func sound(_ voice: Voice) {
        if let player = voice.player {
            player.rate = Float(queue.speed.rawValue)
            guard player.play() else {
                self.voice?.player = nil
                loading = Task { [weak self] in await self?.speakDirectly(voice.line, token: voice.token) }
                return
            }
            // The line's position now: sound effects switched on or off move it.
            if case .line(let index) = queue.stop {
                timeline.measured(player.duration, line: index)
                prepareNext(after: index)
            }
            updateNowPlaying()
        } else if let utterance = voice.utterance {
            let speaker = self.speaker ?? AVSpeechSynthesizer()
            speaker.delegate = self
            self.speaker = speaker
            if voice.isSpoken {
                speaker.continueSpeaking()
            } else {
                self.voice?.isSpoken = true
                speaker.speak(utterance)
            }
        }
    }

    /// The way out when a voice cannot be rendered to a sound: the synthesizer speaks the line itself.
    private func speakDirectly(_ line: NarrationLine, token: Int) async {
        let utterance = await sounds.utterance(for: line, speed: queue.speed)
        guard isCurrent(token) else { return }
        guard let utterance else { return send { $0.voiceMissing(token, now: Date()) } }
        voice?.utterance = utterance
        startVoice()
    }

    private func prepareNext(after index: Int) {
        guard queue.script.lines.indices.contains(index + 1) else { return }
        let next = queue.script.lines[index + 1]
        guard upNext?.line != next else { return }
        loadingNext?.cancel()
        loadingNext = Task { [weak self, sounds] in
            let sound = await sounds.soundAhead(of: next)
            guard !Task.isCancelled, let self, self.queue.isActive else { return }
            switch sound {
            case .recording(let data), .voice(let data):
                self.upNext = self.makePlayer(data).map { (line: next, player: $0) }
            case .noVoice, .unrendered:
                break
            }
        }
    }

    private func wait(_ seconds: Double, token: Int) {
        waiting?.cancel()
        waiting = Task { [weak self] in
            if await self?.audioSession().activate() == true { self?.keepBed() }
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            self?.send { $0.waitFinished(token, now: Date()) }
        }
    }

    private func silence() {
        loading?.cancel()
        waiting?.cancel()
        let ended = voice
        voice = nil
        ended?.player?.stop()
        if ended?.utterance != nil { speaker?.stopSpeaking(at: .immediate) }
    }

    private func closeReading() {
        silence()
        loadingNext?.cancel()
        upNext = nil
        bed?.stop()
        bed = nil
        sounds.clear()
        // A reading that came back and was never played has neither the lock screen nor the kept line of another's.
        let hasSound = Self.current === self
        if keptLine != nil, hasSound || Self.current == nil { Self.keeper.forget() }
        if hasSound {
            nowPlaying.end()
            Self.current = nil
        }
        session?.deactivate()
        reading = nil
        source = nil
        keptLine = nil
    }

    private func keepBed() {
        guard queue.isPlaying, session?.isActive == true else {
            bed?.pause()
            return
        }
        if bed == nil {
            bed = try? AVAudioPlayer(data: WaveSound.silence(seconds: 1).data)
            bed?.numberOfLoops = -1
        }
        if bed?.isPlaying == false { bed?.play() }
    }

    // MARK: The lock screen

    private var controls: NarrationNowPlaying.Controls {
        NarrationNowPlaying.Controls(
            play: { [weak self] in self?.play() },
            pause: { [weak self] in self?.pause() },
            toggle: { [weak self] in self?.togglePlay() },
            next: { [weak self] in self?.nextLine() },
            previous: { [weak self] in self?.previousLine() },
            stop: { [weak self] in self?.stop() },
            speed: { [weak self] speed in self?.setSpeed(speed) }
        )
    }

    private func updateNowPlaying() {
        guard queue.isActive else { return }
        let progress = queue.progress
        nowPlaying.update(position: timeline.position(at: queue.stop, in: queue.script, elapsed: elapsed),
                          duration: timeline.total, speed: queue.speed, isPlaying: queue.isPlaying,
                          line: progress.line, count: progress.count)
    }

    /// How far into the queue's line the voice is. As a page turns, the voice may still be the line before it.
    private var elapsed: Double {
        guard let voice, voice.line.id == queue.line?.id else { return 0 }
        return voice.hasEnded ? .infinity : voice.player?.currentTime ?? 0
    }

    /// How much of the queue's line has been said, from 0 to 1; nil while nobody can tell: before it starts, and when the
    /// synthesizer speaks the line itself. A recording counts its own time, so the speed does not matter.
    var lineShare: Double? {
        guard let voice, voice.line.id == queue.line?.id, let player = voice.player, player.duration > 0 else { return nil }
        return min(1, elapsed / player.duration)
    }

    // MARK: What the system says

    private func sessionChanged(_ event: NarrationSession.Event) {
        guard queue.isActive else { return }
        switch event {
        case .interrupted:
            send { $0.pause(.interruption) }
        case .interruptionEnded(let goesOn):
            send { $0.release(.interruption, goesOn: goesOn) }
        case .outputLost:
            send { $0.pause(.outputLost) }
        case .servicesReset:
            upNext = nil
            bed = nil
            speaker = nil
            send { $0.audioLost() }
        }
    }

    /// One voice at a time: when the person moves VoiceOver to something else, it speaks, so the reading pauses.
    /// Its two-finger double-tap plays and pauses, as for any audio the system knows is playing.
    @objc private nonisolated func voiceOverMoved(_ notice: Notification) {
        Task { @MainActor [weak self] in
            guard let self, self.queue.isPlaying, UIAccessibility.isVoiceOverRunning,
                  Date() > self.ignoresVoiceOverUntil else { return }
            self.send { $0.pause(.voiceOver) }
        }
    }

    // Callbacks can arrive after the reading stops or moves on to another line.
    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        lineEnded(player, successfully: flag)
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        lineEnded(player, successfully: false)
    }

    private nonisolated func lineEnded(_ player: AVAudioPlayer, successfully: Bool) {
        Task { @MainActor [weak self] in
            guard let self, let voice = self.voice, voice.player === player else { return }
            if successfully {
                self.voice?.hasEnded = true
                self.send { $0.lineFinished(voice.token, now: Date()) }
            } else {
                self.voice?.player = nil
                self.loading = Task { [weak self] in await self?.speakDirectly(voice.line, token: voice.token) }
            }
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            guard let self, let voice = self.voice, voice.utterance === utterance else { return }
            self.voice?.hasEnded = true
            self.send { $0.lineFinished(voice.token, now: Date()) }
        }
    }

    /// Something else took the synthesizer: the reading waits on this line.
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        Task { @MainActor [weak self] in
            guard let self, self.voice?.utterance === utterance else { return }
            self.send { $0.audioLost() }
        }
    }
}
