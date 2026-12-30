import Foundation

/// When to look at the device's voices again, on word that they have changed. The system can say so several times in a
/// row, so a look comes a moment after the first word and answers all of it. Word that comes while it looks may be about
/// a voice it no longer sees, and leads to another look.
@MainActor
public final class VoiceLooks {
    /// A look that finds nothing new makes the next one wait twice as long, in case looking is what the system gives word
    /// of. One that finds something starts over.
    static let shortest = 1.0, longest = 8.0

    private let wait: @MainActor (_ seconds: Double) async -> Void
    private let look: @MainActor () async -> Bool
    private var pause = VoiceLooks.shortest
    private var hasWord = false
    private var isUnderWay = false

    /// `look` answers whether it found something new.
    public init(wait: @escaping @MainActor (_ seconds: Double) async -> Void = { try? await Task.sleep(for: .seconds($0)) },
                look: @escaping @MainActor () async -> Bool) {
        self.wait = wait
        self.look = look
    }

    /// The voices may have changed.
    public func word() {
        hasWord = true
        guard !isUnderWay else { return }
        isUnderWay = true
        Task {
            while hasWord {
                await wait(pause)
                hasWord = false
                pause = await look() ? Self.shortest : min(pause * 2, Self.longest)
            }
            isUnderWay = false
        }
    }
}
