import AVFoundation

/// The sound of each line, made ready ahead of it: the cast's recording where there is one, else the device's voice.
/// The last few lines are kept, so going back a line is as quick as going on.
@MainActor
final class NarrationLineSounds {
    enum Sound: Sendable {
        case recording(Data)
        case voice(Data)
        case noVoice
        /// The device's voice could not be rendered; the line can still be spoken directly.
        case unrendered
    }

    /// How long a line waits for its recording before the device's voice reads it (EXPERIENCE § 4.5).
    private static let patience = 8.0
    private static let kept = 8

    private let speech = NarrationSpeech()
    private var loadAudio: (@Sendable (URL) async throws -> Data)?
    private var tasks: [NarrationLine: Task<Sound, Never>] = [:]
    /// The lines with a task, the one asked for longest ago first.
    private var order: [NarrationLine] = []
    /// Those of them that the device's voice reads.
    private var voiced: Set<NarrationLine> = []

    func open(loadAudio: @escaping @Sendable (URL) async throws -> Data) {
        clear()
        self.loadAudio = loadAudio
        speech.refreshVoices()
    }

    func clear() {
        tasks.values.forEach { $0.cancel() }
        tasks = [:]
        order = []
        voiced = []
        loadAudio = nil
    }

    /// Another voice reads from now on. What the one before it said ahead of its time is dropped; recordings stay, and so
    /// does what `line`, the one under way, is still waiting for.
    func changeVoice(after line: NarrationLine?) {
        speech.refreshVoices()
        for old in voiced {
            let task = tasks.removeValue(forKey: old)
            if old != line { task?.cancel() }
        }
        order.removeAll { voiced.contains($0) }
        voiced = []
    }

    func prepare(_ lines: [NarrationLine]) {
        // The soonest line is asked for first and let go of last.
        for line in lines { _ = task(for: line) }
        for line in lines.reversed() { touch(line) }
        while order.count > Self.kept {
            let oldest = order.removeFirst()
            tasks.removeValue(forKey: oldest)?.cancel()
            voiced.remove(oldest)
        }
    }

    /// The line's sound now that it is its turn. A recording that takes too long gives way to the device's voice.
    func sound(for line: NarrationLine) async -> Sound {
        let task = task(for: line)
        guard line.clip != nil else { return await task.value }
        if let sound = await FirstAnswer<Sound?>.value(of: task, within: Self.patience) { return sound }
        return await deviceVoice(for: line)
    }

    /// The line's sound whenever it is ready, for a line that is not due yet.
    func soundAhead(of line: NarrationLine) async -> Sound {
        await task(for: line).value
    }

    func deviceVoice(for line: NarrationLine) async -> Sound {
        await Self.sound(from: speech.render(line))
    }

    func utterance(for line: NarrationLine, speed: NarrationSpeed) async -> AVSpeechUtterance? {
        await speech.utterance(for: line, speed: speed)
    }

    private func task(for line: NarrationLine) -> Task<Sound, Never> {
        if let task = tasks[line] { return task }
        let task = Task { [weak self, speech, loadAudio] () -> Sound in
            if let clip = line.clip, let loadAudio {
                if let data = try? await loadAudio(clip) { return .recording(data) }
                if Task.isCancelled { return .unrendered }
            }
            self?.voiced.insert(line)
            return Self.sound(from: await speech.render(line))
        }
        tasks[line] = task
        order.append(line)
        return task
    }

    private func touch(_ line: NarrationLine) {
        order.removeAll { $0 == line }
        order.append(line)
    }

    private static func sound(from rendering: NarrationSpeech.Rendering) -> Sound {
        switch rendering {
        case .sound(let data): return .voice(data)
        case .noVoice: return .noVoice
        case .failed: return .unrendered
        }
    }
}
