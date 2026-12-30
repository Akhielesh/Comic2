import XCTest
@testable import ComicKit

/// Where the view goes while Read to me reads (EXPERIENCE § 5.9): closer to a panel on a page shown whole, along a page
/// longer than the screen, and nowhere for a box that cannot be a panel.
final class PanelGuideTests: XCTestCase {
    /// An iPhone in portrait: a 2:3 page across the whole width, in the middle between the camera and the player's bar,
    /// with the reader's bars over it.
    private let phone = PanelGuide.Page(art: CGRect(x: 0, y: 90, width: 393, height: 590),
                                        screen: CGSize(width: 393, height: 852), above: 111, below: 240, length: 852,
                                        canZoom: true)

    private func place(_ x: Double, _ y: Double, _ width: Double, _ height: Double) -> NarrationPlace? {
        NarrationPlace(x: x, y: y, width: width, height: height)
    }

    private func framing(_ panel: NarrationPlace?, on page: PanelGuide.Page? = nil,
                         from current: LeafFraming = .whole) -> LeafFraming? {
        PanelGuide.framing(for: panel, on: page ?? phone, from: current)
    }

    /// The panel on the screen, once the leaf lies like `framing`.
    private func shown(_ panel: NarrationPlace, on page: PanelGuide.Page, in framing: LeafFraming) -> CGRect {
        let scale = framing.scale
        return CGRect(x: (Double(page.art.minX) + Double(page.art.width) * panel.x) * scale - framing.x,
                      y: (Double(page.art.minY) + Double(page.art.height) * panel.y) * scale - framing.y,
                      width: Double(page.art.width) * panel.width * scale,
                      height: Double(page.art.height) * panel.height * scale)
    }

    // MARK: How close, and where

    func testAPanelFillsTheRoomBetweenTheBars() throws {
        // One of four panels: 369 points are free across and 477 down, for a panel of 196.5 by 295.
        let panel = try XCTUnwrap(place(0, 0, 0.5, 0.5))
        let framing = try XCTUnwrap(framing(panel))
        XCTAssertEqual(framing.scale, 477 / 295, accuracy: 0.001, "the height is what runs out first")
        let rect = shown(panel, on: phone, in: framing)
        XCTAssertEqual(rect.minY, 123, accuracy: 0.5)
        XCTAssertEqual(rect.maxY, 600, accuracy: 0.5)
    }

    func testEveryTrustedPanelStaysClearOfTheBarsAndTheSides() throws {
        let screens = [
            phone,
            // A small phone, a phone on its side, a narrow iPad window, and half a spread.
            PanelGuide.Page(art: CGRect(x: 0, y: 40, width: 375, height: 562), screen: CGSize(width: 375, height: 667),
                            above: 72, below: 200, length: 667, canZoom: true),
            PanelGuide.Page(art: CGRect(x: 300, y: 0, width: 262, height: 393), screen: CGSize(width: 852, height: 393),
                            above: 52, below: 130, length: 393, canZoom: true),
            PanelGuide.Page(art: CGRect(x: 0, y: 200, width: 375, height: 562), screen: CGSize(width: 375, height: 1_000),
                            above: 76, below: 150, length: 1_000, canZoom: true),
            PanelGuide.Page(art: CGRect(x: 450, y: 60, width: 430, height: 645), screen: CGSize(width: 900, height: 760),
                            above: 76, below: 160, length: 760, canZoom: true)
        ]
        var moved = 0
        for page in screens {
            for column in 0..<4 {
                for row in 0..<4 {
                    for (width, height) in [(0.25, 0.25), (0.5, 0.25), (0.25, 0.5), (0.5, 0.5), (0.33, 0.2), (1, 0.25)] {
                        let panel = try XCTUnwrap(place(Double(column) / 4, Double(row) / 4, width, height))
                        let framing = try XCTUnwrap(framing(panel, on: page))
                        guard framing != .whole else { continue }
                        moved += 1
                        XCTAssertGreaterThanOrEqual(framing.scale, PanelGuide.smallestZoom)
                        XCTAssertLessThanOrEqual(framing.scale, PanelGuide.largestZoom)
                        let rect = shown(panel, on: page, in: framing)
                        XCTAssertGreaterThanOrEqual(rect.minX, PanelGuide.margin - 0.01)
                        XCTAssertLessThanOrEqual(rect.maxX, page.screen.width - PanelGuide.margin + 0.01)
                        XCTAssertGreaterThanOrEqual(rect.minY, page.above + PanelGuide.margin - 0.01)
                        XCTAssertLessThanOrEqual(rect.maxY, Double(page.screen.height) - page.below - PanelGuide.margin + 0.01)
                    }
                }
            }
        }
        XCTAssertGreaterThan(moved, 100)
    }

    func testAPanelInAColumnStaysInItsCornerOfThePage() throws {
        // Small enough to stop at the largest zoom, so there is room beside it: the page fills it, not the paper.
        let left = try XCTUnwrap(framing(place(0, 0.5, 0.25, 0.2)))
        XCTAssertEqual(left.scale, PanelGuide.largestZoom)
        XCTAssertEqual(left.x, -PanelGuide.margin, "the page's left edge stands at the margin")
        let right = try XCTUnwrap(framing(place(0.75, 0.5, 0.25, 0.2)))
        XCTAssertEqual(right.x, 393 * right.scale - 393 + PanelGuide.margin, accuracy: 0.001)
        let middle = try XCTUnwrap(framing(place(0.375, 0.5, 0.25, 0.2)))
        XCTAssertEqual(middle.x, (left.x + right.x) / 2, accuracy: 0.001)
    }

    func testAPageNarrowerThanTheRoomStandsInItsMiddle() throws {
        // A phone on its side: even closer, the page is not as wide as the screen.
        let page = PanelGuide.Page(art: CGRect(x: 295, y: 0, width: 262, height: 393),
                                   screen: CGSize(width: 852, height: 393), above: 20, below: 60, length: 393,
                                   canZoom: true)
        let framing = try XCTUnwrap(framing(place(0, 0, 0.5, 0.5), on: page))
        XCTAssertEqual(framing.scale, 289 / 196.5, accuracy: 0.001)
        XCTAssertEqual((295 + 131) * framing.scale - framing.x, 426, accuracy: 0.001)
    }

    // MARK: When the page stays whole

    func testBetweenPanelsItIsTheWholePage() {
        XCTAssertEqual(framing(nil), .whole)
    }

    func testAPanelThatWouldHardlyGrowLeavesThePageWhole() {
        XCTAssertEqual(framing(place(0, 0.3, 1, 0.3)), .whole, "it is as wide as the screen already")
        XCTAssertEqual(framing(place(0, 0, 0.8, 0.5)), .whole)
    }

    func testAPageOrAPanelLargeEnoughToReadIsLeftAlone() {
        // An iPad with one page, then with a spread.
        let single = PanelGuide.Page(art: CGRect(x: 60, y: 60, width: 700, height: 1_050),
                                     screen: CGSize(width: 820, height: 1_180), above: 76, below: 120, length: 1_180,
                                     canZoom: true)
        XCTAssertEqual(framing(place(0, 0, 0.5, 0.33), on: single), .whole)
        let spread = PanelGuide.Page(art: CGRect(x: 600, y: 24, width: 520, height: 780),
                                     screen: CGSize(width: 1_194, height: 834), above: 76, below: 100, length: 834,
                                     canZoom: true)
        XCTAssertEqual(framing(place(0.5, 0.5, 0.5, 0.33), on: spread), .whole)
        // A narrow page with a panel that is large by itself.
        let tall = PanelGuide.Page(art: CGRect(x: 0, y: 0, width: 440, height: 900),
                                   screen: CGSize(width: 1_000, height: 1_000), above: 0, below: 0, length: 1_000,
                                   canZoom: true)
        XCTAssertEqual(framing(place(0, 0, 0.8, 0.4), on: tall), .whole)
    }

    func testABoxThatCannotBeAPanelNeverMovesThePageCloser() {
        XCTAssertEqual(framing(place(0.4, 0, 0.03, 1)), .whole, "a sliver")
        XCTAssertEqual(framing(place(0, 0.5, 1, 0.01)), .whole)
        XCTAssertEqual(framing(place(0.5, 0.5, 0.02, 0.02)), .whole, "a speck")
        XCTAssertEqual(framing(place(0.02, 0.02, 0.96, 0.96)), .whole, "almost the whole page")
        XCTAssertEqual(framing(place(0.97, 0.2, 0.5, 0.5)), .whole, "what is left of a box that runs off the page")
        XCTAssertNil(place(1.4, 0.2, 0.5, 0.5), "a box beside the page is no place at all")
        XCTAssertNil(place(.nan, 0, 0.5, 0.5))
    }

    func testAPageWithItsWordsBesideTheArtStaysWhole() {
        var page = phone
        page.canZoom = false
        XCTAssertEqual(framing(place(0, 0, 0.5, 0.5), on: page), .whole)
    }

    func testBarsThatLeaveNoRoomLeaveThePageWhole() {
        var page = phone
        page.above = 500
        page.below = 340
        XCTAssertEqual(framing(place(0, 0, 0.5, 0.5), on: page), .whole)
        page.art = .zero
        XCTAssertEqual(framing(place(0, 0, 0.5, 0.5), on: page), .whole, "before the art has a size")
    }

    // MARK: A page longer than the screen

    private let strip = PanelGuide.Page(art: CGRect(x: 0, y: 0, width: 393, height: 2_400),
                                        screen: CGSize(width: 393, height: 852), above: 111, below: 240, length: 2_400,
                                        canZoom: true)

    func testALongPageScrollsAtItsOwnSize() throws {
        let framing = try XCTUnwrap(framing(place(0, 0.5, 0.5, 0.1), on: strip))
        // 501 points are free and the panel takes 240 of them, so 130.5 are above it.
        XCTAssertEqual(framing, LeafFraming(scale: 1, x: 0, y: 1_200 - 111 - 130.5))
        XCTAssertNil(self.framing(place(0, 0.5, 0.5, 0.1), on: strip, from: framing), "it is in sight")
    }

    func testALongPageStaysWhereItIsBetweenPanelsAndWhileZoomed() {
        let here = LeafFraming(scale: 1, x: 0, y: 700)
        XCTAssertNil(framing(nil, on: strip, from: here))
        XCTAssertNil(framing(place(0, 0.9, 1, 0.001), on: strip, from: here), "a sliver is no panel here either")
        XCTAssertNil(framing(place(0, 0.8, 1, 0.1), on: strip, from: LeafFraming(scale: 2, x: 0, y: 700)))
    }

    // MARK: The balloon on a page longer than the screen

    /// A page as tall as two and a half screens, as it lies on its leaf: the camera's room above it, 59 points, and below
    /// it the 160 that Read to me's bar takes. The reader's own bars, which hide while it reads, cover 52 more above and
    /// 80 more below.
    private let tall = PanelGuide.Page(art: CGRect(x: 0, y: 59, width: 393, height: 2_100),
                                       screen: CGSize(width: 393, height: 852), above: 111, below: 240, length: 2_319,
                                       canZoom: false)

    /// Where the leaf goes for a line, and nil where it stays.
    private func offset(_ reading: ReadingPlace, on page: PanelGuide.Page? = nil, from y: Double = 0) -> Double? {
        PanelGuide.framing(for: reading, on: page ?? tall, from: LeafFraming(scale: 1, x: 0, y: y))?.y
    }

    /// Whether the whole of a place shows, clear of the camera and of Read to me's bar.
    private func isInSight(_ place: NarrationPlace, on page: PanelGuide.Page, at y: Double) -> Bool {
        let top = Double(page.art.minY) + Double(page.art.height) * place.y - y
        return top >= 59 && top + Double(page.art.height) * place.height <= Double(page.screen.height) - 160
    }

    func testAPageThatIsOnePanelGoesAlongWithItsBalloons() throws {
        let page = try XCTUnwrap(place(0, 0, 1, 1))
        var y = 0.0
        var moves = 0
        for top in [0.01, 0.1, 0.2, 0.32, 0.5, 0.55, 0.75, 0.96] {
            let balloon = try XCTUnwrap(place(0.1, top, 0.4, 0.03))
            for panel in [page, nil] {
                guard let next = offset(ReadingPlace(panel: panel, balloon: balloon), from: y) else { continue }
                XCTAssertGreaterThan(next, y)
                (y, moves) = (next, moves + 1)
            }
            XCTAssertTrue(isInSight(balloon, on: tall, at: y), "\(top)")
        }
        XCTAssertEqual(moves, 5, "three of them were in sight already")
    }

    func testAOneLineCaptionAtTheFootOfATallPageIsBroughtIntoSight() throws {
        // 26 points high, which no panel could be. It ends where the page does.
        let caption = try XCTUnwrap(place(0.05, 0.9876, 0.9, 0.0124))
        for reading in [ReadingPlace(balloon: caption), ReadingPlace(panel: place(0, 0, 1, 1), balloon: caption),
                        ReadingPlace(panel: place(0, 0.4, 1, 0.6), balloon: caption)] {
            let y = try XCTUnwrap(offset(reading, from: 300))
            XCTAssertTrue(isInSight(caption, on: tall, at: y))
            XCTAssertEqual(y, 2_319 - 852, "the page's end, and nothing beyond it")
            XCTAssertNil(offset(reading, from: y))
        }
    }

    func testAPanelThatFitsIsBroughtThereWhole() throws {
        let panel = try XCTUnwrap(place(0, 0.5, 1, 0.2)), balloon = try XCTUnwrap(place(0.1, 0.52, 0.3, 0.04))
        let y = try XCTUnwrap(offset(ReadingPlace(panel: panel, balloon: balloon)))
        XCTAssertEqual(y, offset(ReadingPlace(panel: panel)), "as without its balloon")
        XCTAssertTrue(isInSight(panel, on: tall, at: y))
        // One that reaches out of its panel comes along.
        let outside = try XCTUnwrap(place(0.1, 0.3, 0.3, 0.22))
        XCTAssertTrue(isInSight(outside, on: tall, at: try XCTUnwrap(offset(ReadingPlace(panel: panel, balloon: outside)))))
    }

    func testAPanelTallerThanTheRoomGoesFromBalloonToBalloon() throws {
        // 840 points, where 501 are free.
        let panel = try XCTUnwrap(place(0, 0.3, 1, 0.4))
        let first = try XCTUnwrap(place(0.1, 0.32, 0.3, 0.04)), last = try XCTUnwrap(place(0.6, 0.64, 0.3, 0.04))
        let y = try XCTUnwrap(offset(ReadingPlace(panel: panel, balloon: first)))
        XCTAssertEqual(y, 59 + 2_100 * 0.36 + 8 - 612, accuracy: 0.001, "just far enough")
        let next = try XCTUnwrap(offset(ReadingPlace(panel: panel, balloon: last), from: y))
        XCTAssertTrue(isInSight(last, on: tall, at: next))
        XCTAssertNil(offset(ReadingPlace(panel: panel, balloon: last), from: next))
    }

    func testWithoutPlacesTheRestOfThePageComesOnce() throws {
        // Six lines on a page that is one drawing with its letters in it.
        var y = 0.0
        var stops: [Double] = []
        for line in 0..<6 {
            guard let next = offset(ReadingPlace(isInSecondHalf: 2 * line >= 6), from: y) else { continue }
            y = next
            stops.append(next)
        }
        XCTAssertEqual(stops, [2_319 - 852.0], "its end")

        let panel = try XCTUnwrap(place(0, 0.3, 1, 0.4))
        let top = try XCTUnwrap(offset(ReadingPlace(panel: panel)))
        XCTAssertEqual(top, 59 + 630 - 111, "a panel taller than the room starts at its top")
        XCTAssertEqual(offset(ReadingPlace(panel: panel, isInSecondHalf: true), from: top), 59 + 1_470 - 612)
        // One that fits needs no second look.
        let small = try XCTUnwrap(place(0, 0.5, 1, 0.2))
        XCTAssertEqual(offset(ReadingPlace(panel: small, isInSecondHalf: true)), offset(ReadingPlace(panel: small)))
    }

    func testABoxThatIsNoPanelDoesNotLeadToTheEndOfThePage() throws {
        // Its lines are half read, not the page's.
        let sliver = try XCTUnwrap(place(0, 0.02, 1, 0.01))
        XCTAssertNil(offset(ReadingPlace(panel: sliver, isInSecondHalf: true), on: tall))
        XCTAssertNotNil(offset(ReadingPlace(panel: place(0, 0, 1, 1), isInSecondHalf: true), on: tall))
    }

    func testInAColumnThePageThatIsReadStaysAtTheReadingLine() throws {
        // The second page of a vertical comic, between two others.
        var page = tall
        page.art = CGRect(x: 0, y: 1_000, width: 393, height: 700)
        page.length = 6_000
        page.line = 257
        for top in [0.0, 0.3, 0.6, 0.9] {
            let balloon = try XCTUnwrap(place(0.1, top, 0.5, 0.08))
            for start in [941.0, 0, 2_000] {
                let y = offset(ReadingPlace(balloon: balloon), on: page, from: start) ?? start
                XCTAssertTrue(isInSight(balloon, on: page, at: y), "\(top)")
                XCTAssertTrue((1_000..<1_700).contains(y + 257), "\(top) from \(start)")
            }
        }
        // Not even for the end of a page, where a screen is so low that the bars leave little of it.
        page.below = 700
        XCTAssertEqual(offset(ReadingPlace(isInSecondHalf: true), on: page, from: 941), 1_442)
        // A first page shorter than the way to the line leaves the column at its top.
        page.art = CGRect(x: 0, y: 59, width: 393, height: 150)
        XCTAssertNil(offset(ReadingPlace(balloon: place(0.1, 0.4, 0.5, 0.2), isInSecondHalf: true), on: page))
    }

    func testAShortPageInAColumnStaysWhereItWasAskedFor() throws {
        // It begins under the camera and ends above the reading line, and its balloon is in sight.
        var page = tall
        page.art = CGRect(x: 0, y: 1_000, width: 393, height: 150)
        page.length = 6_000
        page.line = 257
        let whole = try XCTUnwrap(place(0, 0, 1, 1)), balloon = try XCTUnwrap(place(0.1, 0.5, 0.5, 0.2))
        for reading in [ReadingPlace(), ReadingPlace(panel: whole), ReadingPlace(panel: whole, balloon: balloon)] {
            XCTAssertNil(offset(reading, on: page, from: 941))
        }
    }

    func testABalloonDoesNotMoveAPageShownWhole() throws {
        let balloon = try XCTUnwrap(place(0.1, 0.9, 0.3, 0.05))
        for panel in [nil, place(0, 0, 1, 1)] {
            XCTAssertEqual(PanelGuide.framing(for: ReadingPlace(panel: panel, balloon: balloon, isInSecondHalf: true), on: phone,
                                              from: .whole), .whole)
        }
        let panel = try XCTUnwrap(place(0, 0, 0.5, 0.5)), inside = try XCTUnwrap(place(0.1, 0.1, 0.3, 0.05))
        XCTAssertEqual(PanelGuide.framing(for: ReadingPlace(panel: panel, reach: panel, balloon: inside), on: phone, from: .whole),
                       framing(panel), "to the panel, whichever of its balloons is read")
        // A balloon that reaches over the panel's edge is not cut off.
        let over = try XCTUnwrap(place(0.35, 0.2, 0.25, 0.1))
        let view = try XCTUnwrap(PanelGuide.framing(for: ReadingPlace(panel: panel, reach: panel.joined(over), balloon: over),
                                                    on: phone, from: .whole))
        XCTAssertGreaterThan(view.scale, 1)
        XCTAssertLessThanOrEqual(shown(over, on: phone, in: view).maxX, 393 - PanelGuide.margin + 0.01)
    }

    func testAPageThatIsZoomedOrHasNoSizeYetStays() throws {
        let reading = ReadingPlace(balloon: place(0.1, 0.9, 0.3, 0.05))
        XCTAssertNil(PanelGuide.framing(for: reading, on: tall, from: LeafFraming(scale: 2, x: 0, y: 0)))
        var page = tall
        page.art = .zero
        XCTAssertNil(offset(reading, on: page))
        page = tall
        page.above = 700
        XCTAssertNil(offset(reading, on: page), "bars that leave no room")
    }

    func testWhoMayMoveThePage() {
        for whole in [true, false] {
            XCTAssertTrue(PanelFollowing.leads(followsPanels: true, reducesMotion: false, showsWholePage: whole))
            XCTAssertFalse(PanelFollowing.leads(followsPanels: false, reducesMotion: false, showsWholePage: whole))
            XCTAssertFalse(PanelFollowing.leads(followsPanels: false, reducesMotion: true, showsWholePage: whole))
        }
        XCTAssertFalse(PanelFollowing.leads(followsPanels: true, reducesMotion: true, showsWholePage: true))
        XCTAssertTrue(PanelFollowing.leads(followsPanels: true, reducesMotion: true, showsWholePage: false),
                      "the words of a longer page would be out of sight")
    }

    // MARK: On the way

    func testAMoveStartsAndEndsWhereItSays() {
        let start = LeafFraming(scale: 1, x: 0, y: 0), end = LeafFraming(scale: 2, x: 300, y: 500)
        XCTAssertEqual(LeafFraming.between(start, end, at: -1), start)
        XCTAssertEqual(LeafFraming.between(start, end, at: 0), start)
        XCTAssertEqual(LeafFraming.between(start, end, at: 1), end)
        XCTAssertEqual(LeafFraming.between(start, end, at: 1.4), end)
    }

    func testAMoveKeepsWhatBothEndsShowOnTheScreen() throws {
        let panel = try XCTUnwrap(place(0.5, 0.6, 0.5, 0.3))
        let end = try XCTUnwrap(framing(panel))
        for (from, to) in [(LeafFraming.whole, end), (end, .whole)] {
            var last = from.scale
            for step in 0...20 {
                let middle = LeafFraming.between(from, to, at: Double(step) / 20)
                XCTAssertTrue(to.scale > from.scale ? middle.scale >= last : middle.scale <= last, "steadily, one way")
                last = middle.scale
                let rect = shown(panel, on: phone, in: middle)
                XCTAssertGreaterThanOrEqual(rect.minX, 0)
                XCTAssertLessThanOrEqual(rect.maxX, 393)
                XCTAssertGreaterThanOrEqual(rect.minY, 0)
                XCTAssertLessThanOrEqual(rect.maxY, 852)
            }
        }
    }

    func testAMoveAtOneSizeSlides() {
        let start = LeafFraming(scale: 1.8, x: 0, y: 100), end = LeafFraming(scale: 1.8, x: 300, y: 500)
        let middle = LeafFraming.between(start, end, at: 0.5)
        XCTAssertEqual(middle.scale, 1.8, accuracy: 0.0001)
        XCTAssertEqual(middle.x, 150, accuracy: 0.001)
        XCTAssertEqual(middle.y, 300, accuracy: 0.001)
    }

    func testTheWholePageIsBackBeforeItTurns() {
        XCTAssertLessThanOrEqual(PanelGuide.duration(to: .whole), NarrationQueue.breath - 0.1)
        XCTAssertEqual(PanelGuide.duration(to: LeafFraming(scale: 2, x: 0, y: 0)), PanelGuide.approach)
    }

    // MARK: Who moves the page

    /// The panels of a page, one after the other, as the leaf goes to them.
    private struct Leaf {
        var following = PanelFollowing()
        var framing = LeafFraming.whole
        let page: PanelGuide.Page

        mutating func hears(_ wish: PanelFollowing.Wish, on id: String = "p1") -> Bool {
            following.wants(wish, on: id)
            guard let next = following.next(on: page, from: framing) else { return false }
            framing = next
            return true
        }
    }

    func testThePageGoesFromPanelToPanelAndBack() throws {
        let first = try XCTUnwrap(place(0, 0, 0.5, 0.5)), second = try XCTUnwrap(place(0.5, 0.5, 0.5, 0.5))
        var leaf = Leaf(page: phone)
        XCTAssertFalse(leaf.hears(.wholePage), "it is whole already")
        XCTAssertFalse(leaf.following.isLeading)
        XCTAssertTrue(leaf.hears(.panel(first)))
        XCTAssertTrue(leaf.following.isLeading)
        XCTAssertFalse(leaf.hears(.panel(first)), "the panel's next line moves nothing")
        let before = leaf.framing
        XCTAssertTrue(leaf.hears(.panel(second)))
        XCTAssertNotEqual(leaf.framing, before)
        XCTAssertTrue(leaf.hears(.wholePage))
        XCTAssertEqual(leaf.framing, .whole)
    }

    func testStoppingOrSwitchingItOffGoesBackToTheWholePage() throws {
        var leaf = Leaf(page: phone)
        XCTAssertTrue(leaf.hears(.panel(try XCTUnwrap(place(0, 0, 0.5, 0.5)))))
        XCTAssertTrue(leaf.hears(.nothing))
        XCTAssertEqual(leaf.framing, .whole)
        XCTAssertFalse(leaf.hears(.nothing))
    }

    func testAPageThePersonMovedIsTheirsUntilTheNextPage() throws {
        let first = try XCTUnwrap(place(0, 0, 0.5, 0.5)), second = try XCTUnwrap(place(0.5, 0.5, 0.5, 0.5))
        var leaf = Leaf(page: phone)
        XCTAssertTrue(leaf.hears(.panel(first)))
        leaf.following.personMoved()
        XCTAssertFalse(leaf.following.isLeading)
        XCTAssertFalse(leaf.hears(.panel(second)))
        XCTAssertFalse(leaf.hears(.wholePage), "nor is it taken back to the whole page")
        leaf.framing = .whole
        XCTAssertFalse(leaf.hears(.panel(first)), "their whole page stays whole")
        XCTAssertTrue(leaf.hears(.panel(first), on: "p2"), "the other page of a spread is followed again")

        // The leaf is turned away and comes back.
        leaf.following.personMoved()
        leaf.following.left()
        leaf.framing = .whole
        XCTAssertTrue(leaf.hears(.panel(second), on: "p2"))
    }

    func testAPageZoomedBeforeItIsReadStaysThePersons() throws {
        var leaf = Leaf(page: phone)
        leaf.framing = LeafFraming(scale: 2.2, x: 200, y: 300)
        leaf.following.personMoved()
        XCTAssertFalse(leaf.hears(.panel(try XCTUnwrap(place(0, 0, 0.5, 0.5)))))
        XCTAssertFalse(leaf.hears(.wholePage))
    }

    func testThePageOfASpreadThatIsNotReadHasNoSay() throws {
        let panel = try XCTUnwrap(place(0, 0, 0.5, 0.5))
        // Whichever page of the spread reports first when the reading crosses it.
        for order in [["p1", "p2"], ["p2", "p1"]] {
            var leaf = Leaf(page: phone)
            XCTAssertFalse(leaf.hears(.nothing, on: "p2"))
            XCTAssertTrue(leaf.hears(.panel(panel)))
            XCTAssertFalse(leaf.hears(.nothing, on: "p2"))
            leaf.following.personMoved()
            leaf.framing = .whole
            for id in order { _ = leaf.hears(id == "p1" ? .nothing : .panel(panel), on: id) }
            XCTAssertNotEqual(leaf.framing, .whole, "\(order)")
            XCTAssertEqual(leaf.following.page, "p2")
            XCTAssertEqual(leaf.following.wish, .panel(panel))
        }
    }

    func testAPersonsScrollOfALongPageStays() throws {
        let first = try XCTUnwrap(place(0, 0.4, 1, 0.1)), second = try XCTUnwrap(place(0, 0.8, 1, 0.1))
        var leaf = Leaf(page: strip)
        XCTAssertTrue(leaf.hears(.panel(first)))
        XCTAssertFalse(leaf.hears(.wholePage), "it stays where it was read before the turn")
        leaf.following.personMoved()
        XCTAssertFalse(leaf.hears(.panel(second)))
    }

    func testAPersonsScrollEndsTheFollowingOfBalloonsUntilTheNextPage() throws {
        let first = ReadingPlace(balloon: place(0.1, 0.5, 0.3, 0.05)), second = ReadingPlace(balloon: place(0.1, 0.9, 0.3, 0.05))
        var leaf = Leaf(page: tall)
        XCTAssertTrue(leaf.hears(.line(first)))
        leaf.following.personMoved()
        leaf.framing.y = 0
        XCTAssertFalse(leaf.hears(.line(second)))
        XCTAssertFalse(leaf.hears(.line(first)))
        XCTAssertTrue(leaf.hears(.line(second), on: "p2"))
    }

    // MARK: A panel asked for by name

    func testAPanelThatIsAskedForComesCloserEvenOnAPageThatCanBeRead() throws {
        let panel = try XCTUnwrap(place(0, 0, 0.5, 0.5))
        let tablet = PanelGuide.Page(art: CGRect(x: 100, y: 60, width: 640, height: 960),
                                     screen: CGSize(width: 834, height: 1_194), above: 80, below: 80, length: 1_194,
                                     canZoom: true)
        XCTAssertEqual(framing(panel, on: tablet), .whole)
        var leaf = Leaf(page: tablet)
        XCTAssertTrue(leaf.hears(.asked(panel)))
        XCTAssertGreaterThan(leaf.framing.scale, 1)
        XCTAssertTrue(leaf.hears(.nothing))
        XCTAssertEqual(leaf.framing, .whole)
    }

    func testAskingTakesThePageBackFromAZoomOfThePersons() throws {
        let first = try XCTUnwrap(place(0, 0, 0.5, 0.5)), second = try XCTUnwrap(place(0.5, 0.5, 0.5, 0.5))
        var leaf = Leaf(page: phone)
        leaf.framing = LeafFraming(scale: 2.2, x: 200, y: 300)
        leaf.following.personMoved()
        XCTAssertTrue(leaf.hears(.asked(first)))
        XCTAssertTrue(leaf.following.isLeading)
        leaf.following.personMoved()
        XCTAssertFalse(leaf.hears(.asked(first)), "they moved it away since")
        XCTAssertTrue(leaf.hears(.asked(second)))
    }
}
