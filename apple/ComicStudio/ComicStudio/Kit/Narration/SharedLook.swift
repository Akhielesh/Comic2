/// One look at a time at something another process answers for, however many ask. Such an answer can take long, or not
/// come at all, and a second question would only wait behind the first.
@MainActor
public final class SharedLook<Found: Sendable> {
    private let look: @Sendable () async -> Found
    private var underWay: Task<Found, Never>?
    private var next: Task<Found, Never>?

    public init(look: @escaping @Sendable () async -> Found) {
        self.look = look
    }

    /// What the look under way finds, or a new one when there is none.
    public func soonest() async -> Found {
        await (underWay ?? begin()).value
    }

    /// What a look finds that begins no earlier than now. All who ask while another is under way share the next one.
    public func fresh() async -> Found {
        if let next { return await next.value }
        guard let underWay else { return await begin().value }
        let task = Task {
            _ = await underWay.value
            next = nil
            return await soonest()
        }
        next = task
        return await task.value
    }

    private func begin() -> Task<Found, Never> {
        let task = Task {
            let found = await look()
            underWay = nil
            return found
        }
        underWay = task
        return task
    }
}
