import XCTest
@testable import ComicKit

@MainActor
final class SharedLookTests: XCTestCase {
    /// Looks that end when the test says so, each finding its own number.
    private actor Looks {
        private(set) var begun = 0
        private var open: [Int: CheckedContinuation<Void, Never>] = [:]
        private var ended: Set<Int> = []

        func look() async -> Int {
            begun += 1
            let number = begun
            if !ended.contains(number) { await withCheckedContinuation { open[number] = $0 } }
            return number
        }

        func end(_ number: Int) {
            ended.insert(number)
            open.removeValue(forKey: number)?.resume()
        }
    }

    private let looks = Looks()
    private lazy var shared = SharedLook { [looks] in await looks.look() }

    private func begun(_ number: Int, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<2_000 {
            if await looks.begun >= number { return }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
        XCTFail("Look \(number) did not begin.", file: file, line: line)
    }

    /// Lets everything that can go on do so.
    private func settle() async {
        for _ in 0..<50 { await Task.yield() }
        try? await Task.sleep(nanoseconds: 5_000_000)
    }

    func testAllWhoAskBeforeItEndsShareOneLook() async {
        let asked = (0..<5).map { _ in Task { await shared.soonest() } }
        await begun(1)
        await settle()
        let count = await looks.begun
        XCTAssertEqual(count, 1)
        await looks.end(1)
        for task in asked {
            let found = await task.value
            XCTAssertEqual(found, 1)
        }
    }

    func testAFreshLookBeginsAfterTheOneUnderWayAndIsShared() async {
        let first = Task { await shared.fresh() }
        await begun(1)
        let later = (0..<4).map { _ in Task { await shared.fresh() } }
        await settle()
        let count = await looks.begun
        XCTAssertEqual(count, 1, "One at a time.")
        await looks.end(1)
        let found = await first.value
        XCTAssertEqual(found, 1)
        await begun(2)
        await looks.end(2)
        for task in later {
            let found = await task.value
            XCTAssertEqual(found, 2, "What came while the first one looked may be missing from it.")
        }
        let all = await looks.begun
        XCTAssertEqual(all, 2)
    }

    func testALookThatNeverEndsHoldsNobodyElseUp() async {
        let asked = (0..<20).map { index in
            Task { index.isMultiple(of: 2) ? await shared.fresh() : await shared.soonest() }
        }
        await begun(1)
        await settle()
        let count = await looks.begun
        XCTAssertEqual(count, 1, "Nothing piles up behind it.")
        let other = await Task.detached { 7 }.value
        XCTAssertEqual(other, 7)
        await looks.end(1)
        await looks.end(2)
        for task in asked { _ = await task.value }
    }

    func testAfterItsEndTheNextOneLooksAgain() async {
        await looks.end(1)
        await looks.end(2)
        await looks.end(3)
        let first = await shared.soonest()
        let second = await shared.soonest()
        let third = await shared.fresh()
        XCTAssertEqual([first, second, third], [1, 2, 3])
    }
}
