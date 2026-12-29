import XCTest
@testable import ComicKit

/// Reading on from panel to panel after a double tap (EXPERIENCE § 5.2): which panel lies under a finger, and what each
/// tap at the side shows next.
final class PanelTourTests: XCTestCase {
    /// An iPhone in portrait with a 2:3 page across its whole width, and the same phone on its side.
    private let upright = PanelGuide.Page(art: CGRect(x: 0, y: 0, width: 393, height: 590),
                                          screen: CGSize(width: 393, height: 852), above: 111, below: 84, length: 852,
                                          canZoom: true)
    private let onItsSide = PanelGuide.Page(art: CGRect(x: 0, y: 0, width: 262, height: 393),
                                            screen: CGSize(width: 852, height: 393), above: 52, below: 71, length: 393,
                                            canZoom: true)
    private let art = CGSize(width: 393, height: 590)

    private func places(_ boxes: [(Double, Double, Double, Double)]) throws -> [NarrationPlace] {
        try boxes.map { try XCTUnwrap(NarrationPlace(x: $0.0, y: $0.1, width: $0.2, height: $0.3)) }
    }

    /// Four panels, two by two, in the order of a book read from the left.
    private func quarters() throws -> [NarrationPlace] {
        try places([(0, 0, 0.48, 0.48), (0.52, 0, 0.48, 0.48), (0, 0.52, 0.48, 0.48), (0.52, 0.52, 0.48, 0.48)])
    }

    private func page(_ index: Int, _ panels: [NarrationPlace], on room: PanelGuide.Page? = nil) -> PanelTour.Page {
        PanelTour.Page(index: index, panels: panels, room: room ?? upright)
    }

    private func close(_ page: Int, _ panel: Int) -> PanelTour.Stop {
        PanelTour.Stop(page: page, panel: panel, isCloser: true)
    }

    private func whole(_ page: Int, _ panel: Int = 0) -> PanelTour.Stop {
        PanelTour.Stop(page: page, panel: panel, isCloser: false)
    }

    /// Every stop of a leaf from `first` on, until it is time to turn.
    private func stops(from first: PanelTour.Stop, forward: Bool = true, on leaf: [PanelTour.Page],
                       hasMore: Bool = true) -> (shown: [PanelTour.Stop], last: PanelTour.Step) {
        var shown = [first]
        while shown.count < 20 {
            let step = PanelTour(stop: shown[shown.count - 1]).step(forward: forward, on: leaf, hasMore: hasMore)
            guard case .show(let stop) = step else { return (shown, step) }
            shown.append(stop)
        }
        return (shown, .turn)
    }

    // MARK: Under the finger

    func testThePanelUnderTheFingerIsTheOne() throws {
        let panels = try quarters()
        func panel(_ x: Double, _ y: Double) -> Int? {
            PanelTour.panel(at: CGPoint(x: x * 393, y: y * 590), of: panels, art: art)
        }
        XCTAssertEqual(panel(0.2, 0.2), 0)
        XCTAssertEqual(panel(0.99, 0.01), 1)
        XCTAssertEqual(panel(0.1, 0.9), 2)
        XCTAssertEqual(panel(0.7, 0.7), 3)
    }

    func testAnInsetOnALargerPanelWins() throws {
        let panels = try places([(0, 0, 1, 0.6), (0.6, 0.1, 0.35, 0.3), (0, 0.62, 1, 0.38)])
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: 300, y: 120), of: panels, art: art), 1)
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: 100, y: 120), of: panels, art: art), 0)
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: 300, y: 120), of: panels.reversed(), art: art), 1)
    }

    func testAFingerBesideAPanelMeansTheNearestWithinItsReach() throws {
        let panels = try places([(0.2, 0.2, 0.4, 0.3), (0.2, 0.6, 0.4, 0.3)])
        let left = 0.2 * 393.0, middle = 0.35 * 590.0
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: left - 23, y: middle), of: panels, art: art), 0)
        XCTAssertNil(PanelTour.panel(at: CGPoint(x: left - 25, y: middle), of: panels, art: art))
        // Off a corner the way is counted along the straight line.
        XCTAssertNil(PanelTour.panel(at: CGPoint(x: left - 20, y: 0.2 * 590 - 20), of: panels, art: art))
        XCTAssertNotNil(PanelTour.panel(at: CGPoint(x: left - 16, y: 0.2 * 590 - 16), of: panels, art: art))
        // Between the two it is the one that is nearer, and beside the page none.
        let between = try places([(0, 0, 1, 0.47), (0, 0.53, 1, 0.47)])
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: 200, y: 0.52 * 590), of: between, art: art), 1)
        XCTAssertEqual(PanelTour.panel(at: CGPoint(x: 200, y: 0.48 * 590), of: between, art: art), 0)
        XCTAssertNil(PanelTour.panel(at: CGPoint(x: 200, y: 590 + 30), of: between, art: art))
    }

    func testABoxThatIsThePageOrASliverIsNoPanel() throws {
        let panels = try places([(0, 0, 1, 1), (0.5, 0, 0.02, 1), (0.02, 0.02, 0.96, 0.96)])
        XCTAssertNil(PanelTour.panel(at: CGPoint(x: 197, y: 300), of: panels, art: art))
        XCTAssertNil(PanelTour.panel(at: CGPoint(x: 10, y: 10), of: [], art: art))
        XCTAssertNil(PanelTour.panel(at: .zero, of: try quarters(), art: .zero), "before the art has a size")
    }

    // MARK: From panel to panel

    func testATourGoesThroughThePanelsAndTurnsThePageAfterTheLast() throws {
        let leaf = [page(3, try quarters())]
        let forward = stops(from: close(3, 0), on: leaf)
        XCTAssertEqual(forward.shown, [close(3, 0), close(3, 1), close(3, 2), close(3, 3)])
        XCTAssertEqual(forward.last, .turn)
        let back = stops(from: close(3, 2), forward: false, on: leaf)
        XCTAssertEqual(back.shown, [close(3, 2), close(3, 1), close(3, 0)])
        XCTAssertEqual(back.last, .turn)
        XCTAssertEqual(PanelTour.arriving(forward: true, on: leaf), close(3, 0))
        XCTAssertEqual(PanelTour.arriving(forward: false, on: leaf), close(3, 3))
    }

    func testARightToLeftPageIsReadInItsOwnOrder() throws {
        // The book lists its panels in reading order, the right one first.
        let panels = try places([(0.52, 0, 0.48, 0.48), (0, 0, 0.48, 0.48)])
        let first = PanelTour.panel(at: CGPoint(x: 350, y: 100), of: panels, art: art)
        XCTAssertEqual(first, 0)
        XCTAssertEqual(PanelTour(stop: close(1, 0)).step(forward: true, on: [page(1, panels)], hasMore: true),
                       .show(close(1, 1)))
    }

    func testASpreadIsReadThroughBothItsPages() throws {
        let panels = Array(try quarters().prefix(2))
        let leaf = [page(4, panels), page(5, panels)]
        XCTAssertEqual(stops(from: close(4, 0), on: leaf).shown, [close(4, 0), close(4, 1), close(5, 0), close(5, 1)])
        XCTAssertEqual(PanelTour.arriving(forward: false, on: leaf), close(5, 1))
        // One of its pages has no panels: the whole spread shows in between.
        let half = [page(4, panels), page(5, [])]
        XCTAssertEqual(stops(from: close(4, 0), on: half).shown, [close(4, 0), close(4, 1), whole(5)])
    }

    func testAPageWithoutPanelsIsShownWholeAndTheNextTapGoesOn() throws {
        for leaf in [[page(2, [])], [PanelTour.Page(index: 2, panels: try quarters(), room: nil)]] {
            XCTAssertEqual(PanelTour.arriving(forward: true, on: leaf), whole(2))
            XCTAssertEqual(PanelTour.arriving(forward: false, on: leaf), whole(2))
            let tour = PanelTour(stop: whole(2))
            XCTAssertEqual(tour.step(forward: true, on: leaf, hasMore: true), .turn)
            XCTAssertEqual(tour.step(forward: false, on: leaf, hasMore: true), .turn)
            XCTAssertEqual(tour.step(forward: true, on: leaf, hasMore: false), .turn, "it is whole already")
        }
    }

    func testTheBookEndsWithTheWholePageAtBothItsEnds() throws {
        let leaf = [page(0, try quarters())]
        XCTAssertEqual(stops(from: close(0, 2), on: leaf, hasMore: false).last, .wholePage)
        XCTAssertEqual(stops(from: close(0, 1), forward: false, on: leaf, hasMore: false).last, .wholePage)
    }

    func testPanelsThatFillTheWidthAlreadyAreOneStopTogether() throws {
        // Two small panels, two strips across the page, and one more small panel.
        let panels = try places([(0, 0, 0.48, 0.2), (0.52, 0, 0.48, 0.2), (0, 0.22, 1, 0.2), (0, 0.44, 0.95, 0.2),
                                 (0, 0.66, 0.48, 0.3)])
        let leaf = [page(1, panels)]
        XCTAssertEqual(stops(from: close(1, 0), on: leaf).shown, [close(1, 0), close(1, 1), whole(1, 2), close(1, 4)])
        XCTAssertEqual(stops(from: close(1, 4), forward: false, on: leaf).shown,
                       [close(1, 4), whole(1, 2), close(1, 1), close(1, 0)])
        // On a phone on its side the strips come closer too.
        XCTAssertEqual(stops(from: close(1, 0), on: [page(1, panels, on: onItsSide)]).shown.map(\.panel), [0, 1, 2, 3, 4])
    }

    func testAPanelThatIsThePageShowsItWholeAndASliverIsPassedOver() throws {
        let panels = try places([(0, 0, 1, 1), (0.5, 0, 0.02, 1), (0.6, 0.6, 0.35, 0.3)])
        XCTAssertEqual(PanelTour.arriving(forward: true, on: [page(6, panels)]), whole(6))
        XCTAssertEqual(stops(from: whole(6), on: [page(6, panels)]).shown, [whole(6), close(6, 2)])
    }

    func testAScreenOfAnotherShapeKeepsThePlace() throws {
        let panels = try places([(0, 0, 0.48, 0.3), (0, 0.32, 1, 0.3), (0, 0.64, 1, 0.3)])
        let turned = [page(1, panels, on: onItsSide)], held = [page(1, panels)]
        XCTAssertEqual(PanelTour(stop: close(1, 2)).refitted(on: held), whole(1, 2), "the last strip only shows whole")
        XCTAssertEqual(PanelTour(stop: whole(1, 2)).refitted(on: turned), close(1, 2), "and closer again on the way back")
        XCTAssertEqual(PanelTour(stop: whole(1, 1)).refitted(on: turned), close(1, 1))
        XCTAssertEqual(PanelTour(stop: close(1, 0)).refitted(on: turned), close(1, 0))
        XCTAssertEqual(PanelTour(stop: close(1, 0)).refitted(on: []), close(1, 0))
        XCTAssertEqual(PanelTour(stop: close(1, 0)).step(forward: true, on: [], hasMore: true), .turn)
    }

    func testTurningThePhoneThereAndBackLeadsToTheSamePanel() throws {
        // Four strips across the page: upright they are one whole page together.
        let strips = try places([(0, 0, 1, 0.23), (0, 0.25, 1, 0.23), (0, 0.5, 1, 0.23), (0, 0.75, 1, 0.23)])
        let turned = [page(1, strips, on: onItsSide)], held = [page(1, strips)]
        let upright = PanelTour(stop: PanelTour(stop: close(1, 3)).refitted(on: held))
        XCTAssertEqual(upright.stop, whole(1, 3))
        XCTAssertEqual(upright.refitted(on: turned), close(1, 3))
        // Meanwhile the taps go on from the whole page.
        XCTAssertEqual(upright.step(forward: true, on: held, hasMore: true), .turn)
        XCTAssertEqual(upright.step(forward: false, on: held, hasMore: true), .turn)
        XCTAssertEqual(PanelTour(stop: whole(1, 3)).refitted(on: [page(1, [])]), whole(1, 3), "a page without panels")
    }

    /// A page the app draws has its panels only once it is drawn, which may be after the tour has turned to it.
    func testAPageDrawnAfterTheTourHasComeToItBeginsWhereItWouldHave() throws {
        let panels = try quarters(), drawn = [page(3, panels)]
        let failed = [PanelTour.Page(index: 3, panels: panels, room: nil)]
        for blank in [[page(3, [])], failed] {
            for (forward, first) in [(true, close(3, 0)), (false, close(3, 3))] {
                let stop = try XCTUnwrap(PanelTour.arriving(forward: forward, on: blank))
                let tour = PanelTour(stop: stop, forward: forward, on: blank)
                XCTAssertEqual(tour.refitted(on: blank), whole(3), "there is nothing to come closer yet")
                XCTAssertEqual(tour.refitted(on: drawn), first)
                XCTAssertEqual(PanelTour.arriving(forward: forward, on: drawn), first, "as if it had been there")
            }
        }
        // A panel that is known is kept, whichever way the tour came to it.
        let strips = [page(3, try places([(0, 0, 1, 0.3), (0, 0.35, 1, 0.3), (0, 0.7, 1, 0.3)]))]
        let turned = [page(3, strips[0].panels, on: onItsSide)]
        XCTAssertEqual(PanelTour(stop: whole(3, 1), forward: false, on: strips).refitted(on: turned), close(3, 1))
    }

    func testInASpreadOnlyThePageThatWasMissingBeginsAnew() throws {
        let panels = Array(try quarters().prefix(2)), both = [page(4, panels), page(5, panels)]
        let first = [page(4, panels), page(5, [])], second = [page(4, []), page(5, panels)]
        XCTAssertEqual(PanelTour(stop: close(4, 1)).step(forward: true, on: first, hasMore: true), .show(whole(5)))
        XCTAssertEqual(PanelTour(stop: whole(5), forward: true, on: first).refitted(on: both), close(5, 0))
        XCTAssertEqual(PanelTour(stop: close(5, 0)).step(forward: false, on: second, hasMore: true), .show(whole(4)))
        XCTAssertEqual(PanelTour(stop: whole(4), forward: false, on: second).refitted(on: both), close(4, 1))
        // The other page's panels change nothing for a tour that is on a panel.
        XCTAssertEqual(PanelTour(stop: close(4, 0), forward: true, on: first).refitted(on: both), close(4, 0))
    }

    func testOnlyAPanelThatShowsLargerComesCloser() throws {
        let small = try quarters()[0], strip = try places([(0, 0, 0.95, 0.3)])[0]
        XCTAssertTrue(PanelGuide.comesCloser(small, on: upright))
        XCTAssertFalse(PanelGuide.comesCloser(strip, on: upright))
        XCTAssertTrue(PanelGuide.comesCloser(strip, on: onItsSide))
        var words = upright
        words.canZoom = false
        XCTAssertFalse(PanelGuide.comesCloser(small, on: words))
        var long = upright
        long.length = 3_000
        XCTAssertFalse(PanelGuide.comesCloser(small, on: long))
    }

    func testAPageAloneInABookOfSpreadsIsJudgedByItsOwnSize() throws {
        // An 11-inch iPad on its side with the transcript beside the page: spreads, and an unpaired last page, which is
        // larger than one of two.
        let screen = CGSize(width: 854, height: 834), size = CGSize(width: 854, height: 790), aspect = 2.0 / 3.0
        let area = ComicReadingArea(size: size, division: nil, minimumPageWidth: 244,
                                    allowsSpreads: SpreadReadability.prefersSpread(
                                        width: 854, height: 790, pageAspect: aspect, minimumPageWidth: 244))
        XCTAssertTrue(area.hasSpread)
        func room(_ position: Int, in visible: Range<Int>) -> PanelGuide.Page {
            let art = area.wholePage(aspect: aspect, at: position, in: visible, rightToLeft: false)
            return PanelGuide.Page(art: CGRect(origin: .zero, size: art), screen: screen, above: 76, below: 80,
                                   length: 834, canZoom: true)
        }
        // Nearly as tall as the page: beside another page it comes closer, on the page alone it is that large already.
        for height in [0.72, 0.84] {
            let tall = try places([(0, 0, 0.48, height), (0.52, 0, 0.48, 0.4)])
            XCTAssertTrue(PanelGuide.comesCloser(tall[0], on: room(1, in: 1..<3)))
            XCTAssertFalse(PanelGuide.comesCloser(tall[0], on: room(3, in: 3..<4)))
            XCTAssertEqual(PanelTour.arriving(forward: true, on: [page(3, tall, on: room(3, in: 3..<4))]), whole(3))
            XCTAssertTrue(PanelGuide.comesCloser(tall[1], on: room(3, in: 3..<4)), "a small one still does")
        }
    }
}
