import XCTest
@testable import ComicKit

final class TabReselectTests: XCTestCase {
    private enum Tab: String, CaseIterable {
        case library, myComics, search
    }

    func testTappingAnotherTabSelectsItAndKeepsItsStack() {
        XCTAssertEqual(TabReselect.action(tapped: Tab.myComics, selected: .library, depth: 0), .select(.myComics))
        // The tapped tab's own stack stays as it was left, however deep.
        XCTAssertEqual(TabReselect.action(tapped: Tab.search, selected: .myComics, depth: 3), .select(.search))
    }

    func testTappingTheShownTabWithPushedScreensPopsToItsRoot() {
        XCTAssertEqual(TabReselect.action(tapped: Tab.myComics, selected: .myComics, depth: 1), .popToRoot(.myComics))
        XCTAssertEqual(TabReselect.action(tapped: Tab.library, selected: .library, depth: 4), .popToRoot(.library))
    }

    func testTappingTheShownTabAtItsRootScrollsToTheTop() {
        XCTAssertEqual(TabReselect.action(tapped: Tab.library, selected: .library, depth: 0), .scrollToTop(.library))
        XCTAssertEqual(TabReselect.action(tapped: Tab.search, selected: .search, depth: -1), .scrollToTop(.search))
    }

    func testTwoTapsFromAPushedScreenPopThenScroll() {
        var depth = 2
        var scrolls = 0
        for _ in 0..<2 {
            switch TabReselect.action(tapped: Tab.myComics, selected: .myComics, depth: depth) {
            case .popToRoot: depth = 0
            case .scrollToTop: scrolls += 1
            case .select: XCTFail("The shown tab is never selected again.")
            }
        }
        XCTAssertEqual(depth, 0)
        XCTAssertEqual(scrolls, 1)
    }
}
