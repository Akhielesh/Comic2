import Foundation

/// The first of two answers to one question; the later one is dropped.
@MainActor
public final class FirstAnswer<Value: Sendable> {
    private var continuation: CheckedContinuation<Value, Never>?

    private init(_ continuation: CheckedContinuation<Value, Never>) {
        self.continuation = continuation
    }

    public func give(_ value: Value) {
        continuation?.resume(returning: value)
        continuation = nil
    }

    public static func wait(_ ask: (FirstAnswer) -> Void) async -> Value {
        await withCheckedContinuation { ask(FirstAnswer($0)) }
    }

    /// `task`'s value, or nil when it takes longer than `seconds`. The task itself goes on: a recording that comes too
    /// late for its line is still there when the person goes back to it.
    public static func value<Answer: Sendable>(of task: Task<Answer, Never>, within seconds: Double) async -> Answer?
        where Value == Answer? {
        await wait { first in
            let limit = Task {
                try? await Task.sleep(for: .seconds(seconds))
                first.give(nil)
            }
            Task {
                first.give(await task.value)
                limit.cancel()
            }
        }
    }
}
