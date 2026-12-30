import XCTest
@testable import ComicKit

/// A vertical comic as one column (EXPERIENCE § 5.5): where its pages lie, which one is being read, and that nothing moves
/// under the reader's eyes.
final class ColumnPlanTests: XCTestCase {
    /// An iPhone held upright, with the camera at its top.
    private let phone = ColumnPlan.Screen(width: 393, height: 852, top: 59, left: 0, room: 393, scale: 3)
    private let onItsSide = ColumnPlan.Screen(width: 852, height: 393, top: 0, left: 59, room: 734, scale: 3)
    private let small = ColumnPlan.Screen(width: 375, height: 667, top: 20, left: 0, room: 375, scale: 2)
    private let pad = ColumnPlan.Screen(width: 1_180, height: 820, top: 24, left: 0, room: 1_180, scale: 2)

    /// Pages of this shape, all known.
    private func plan(_ count: Int, aspect: Double = 0.5, on screen: ColumnPlan.Screen? = nil, end: Double = 0) -> ColumnPlan {
        ColumnPlan(screen: screen ?? phone, pages: Array(repeating: ColumnPlan.Page(aspect: aspect), count: count), end: end)
    }

    private func plan(_ aspects: [Double?], on screen: ColumnPlan.Screen? = nil) -> ColumnPlan {
        ColumnPlan(screen: screen ?? phone, pages: aspects.map { ColumnPlan.Page(aspect: $0) })
    }

    private func page(_ number: Int) -> ReaderPosition { ReaderPosition(page: number) }

    // MARK: Heights

    func testPagesStandUnderOneAnotherWithoutGaps() {
        let plan = plan([2.0 / 3, 0.5, 0.2])
        XCTAssertEqual(plan.count, 3)
        XCTAssertEqual(plan.top(of: 0), 59, "clear of the camera")
        XCTAssertEqual(plan.height(of: 0), 589.67, accuracy: 0.01, "393 at 2:3, on whole pixels")
        XCTAssertEqual(plan.height(of: 1), 786, accuracy: 0.01)
        XCTAssertEqual(plan.height(of: 2), 1_965, accuracy: 0.01)
        for row in 0..<3 {
            XCTAssertEqual(plan.top(of: row) + plan.height(of: row), plan.top(of: row + 1), accuracy: 0.0001)
            XCTAssertEqual((plan.top(of: row) * 3).rounded(), plan.top(of: row) * 3, accuracy: 0.0001, "no hairline")
        }
        XCTAssertEqual(plan.height(of: 3), 852, accuracy: 0.0001, "the End card has a screen")
        XCTAssertEqual(plan.length, plan.top(of: 3) + 852, accuracy: 0.0001)
    }

    func testThePagesAreNeverWiderThan700PointsAndStandInTheMiddle() {
        XCTAssertEqual(phone.columnWidth, 393)
        XCTAssertEqual(phone.left, 0)
        XCTAssertEqual(pad.columnWidth, 700)
        XCTAssertEqual(pad.left, 240)
        XCTAssertEqual(plan(1, on: pad).height(of: 0), 1_400)
        XCTAssertEqual(onItsSide.columnWidth, 700)
        XCTAssertEqual(onItsSide.left, 76, "in the middle of what is clear of the camera")
    }

    func testAnUnknownPageHasTheShapeOfTheOthers() {
        XCTAssertEqual(plan([nil, nil]).height(of: 1), 393 * 16.0 / 9, accuracy: 0.5, "nothing is known yet")
        XCTAssertEqual(plan([2.0 / 3, nil]).height(of: 1), 589.67, accuracy: 0.01, "the cover is all there is to go by")
        let known = plan([2.0 / 3, nil, 0.25, 0.25, nil, 0.4])
        XCTAssertEqual(known.height(of: 1), 1_572, accuracy: 0.5, "as most pages are, not as the cover")
        XCTAssertEqual(known.height(of: 4), 1_572, accuracy: 0.5)
        XCTAssertEqual(plan([0, -1]).height(of: 0), 393 * 16.0 / 9, accuracy: 0.5, "no shape at all")
    }

    func testWordsKeepAPlaceOfAScreenAtMostAndGrowWithTheirText() {
        func height(_ words: Double, aspect: Double?) -> Double {
            ColumnPlan(screen: phone, pages: [.init(aspect: aspect, words: words)]).height(of: 0)
        }
        XCTAssertEqual(height(260, aspect: 0.5), 786, "the place its picture would have")
        XCTAssertEqual(height(260, aspect: 0.1), 793, "in sight, not in the middle of 3,930 points")
        XCTAssertEqual(height(1_300, aspect: 0.5), 1_300, "the largest text")
        XCTAssertEqual(plan(2, end: 1_700).height(of: 2), 1_700, "the End card too")
    }

    func testEmptyAndShortComics() {
        let empty = plan([])
        XCTAssertEqual(empty.position(at: 0), ReaderPosition(page: 0, isAtEnd: true))
        XCTAssertEqual(empty.pages(at: 0), 0..<0)
        XCTAssertEqual(empty.offset(of: page(3)), 0)
        XCTAssertEqual(empty.offset(of: empty.spot(at: 0)), 0)
        let one = plan(1)
        XCTAssertEqual(one.position(at: 0), page(0))
        XCTAssertEqual(one.offset(of: ReaderPosition(page: 0, isAtEnd: true)), one.furthest())
        XCTAssertEqual(one.position(at: one.furthest()), ReaderPosition(page: 0, isAtEnd: true))
    }

    // MARK: The page being read

    func testThePageAtTheReadingLineIsTheOneBeingRead() {
        let plan = plan([0.5, 0.5, 0.1, 0.5])
        XCTAssertEqual(plan.position(at: 0), page(0))
        XCTAssertEqual(plan.position(at: -80), page(0), "pulled down past the top")
        let border = plan.top(of: 1) - phone.line
        XCTAssertEqual(plan.position(at: border - 1), page(0))
        XCTAssertEqual(plan.position(at: border), page(1))
        XCTAssertEqual(plan.position(at: plan.top(of: 2) + 1_900), page(2), "deep in a page of several screens")
        XCTAssertGreaterThan(phone.line, phone.top + 100, "a page asked for is at the line")
        XCTAssertLessThan(phone.line, phone.height / 3)
    }

    func testAPageAskedForHasItsTopAtTheTopOfTheReadingArea() {
        for screen in [phone, onItsSide, small, pad] {
            let plan = plan([2.0 / 3, 0.5, 0.1, 0.5], on: screen)
            for number in 0..<4 {
                let offset = plan.offset(of: page(number))
                XCTAssertEqual(plan.top(of: number) - offset, screen.top, accuracy: 0.001)
                XCTAssertEqual(plan.position(at: offset), page(number))
            }
        }
        XCTAssertEqual(plan(3).offset(of: page(0)), 0)
        XCTAssertEqual(plan(3).offset(of: page(9)), plan(3).offset(of: page(2)), "a page another edition had")
    }

    func testTheEndCountsOnceItsCardFillsMoreThanHalfOfTheScreen() {
        let plan = plan(3)
        let half = plan.top(of: 3) - 426
        XCTAssertEqual(plan.position(at: half), page(2))
        XCTAssertEqual(plan.position(at: half + 1), ReaderPosition(page: 2, isAtEnd: true))
        XCTAssertEqual(plan.position(at: plan.furthest()), ReaderPosition(page: 2, isAtEnd: true))
        XCTAssertEqual(plan.position(at: half - 1), page(2), "and back up")
        let end = plan.offset(of: ReaderPosition(page: 2, isAtEnd: true))
        XCTAssertEqual(end, plan.top(of: 3), "all of the card")
        XCTAssertEqual(plan.pages(at: end), 3..<3)
        // Closer, the card is larger, and the screen is not.
        XCTAssertEqual(plan.position(at: plan.top(of: 3) * 2 - 426, scale: 2), page(2))
        XCTAssertEqual(plan.position(at: plan.top(of: 3) * 2 - 425, scale: 2), ReaderPosition(page: 2, isAtEnd: true))
    }

    /// At the largest text the card is taller than the screen.
    func testATallEndCardIsReadToItsFootAndTheComicEndsWhereItAlwaysDoes() {
        let short = plan(3), tall = plan(3, end: 1_700), end = ReaderPosition(page: 2, isAtEnd: true)
        XCTAssertEqual(tall.top(of: 3), short.top(of: 3), "It begins where the last page ends.")
        XCTAssertEqual(tall.length, tall.top(of: 3) + 1_700, accuracy: 0.0001)
        let half = tall.top(of: 3) - 426
        XCTAssertEqual(tall.position(at: half), page(2))
        XCTAssertEqual(tall.position(at: half + 1), end)
        XCTAssertEqual(tall.offset(of: end), tall.top(of: 3), "Asked for, it shows its top.")

        // Its last button comes up to the foot of the screen, and that is still the end.
        XCTAssertEqual(tall.furthest() + 852, tall.length, accuracy: 0.0001)
        XCTAssertEqual(tall.position(at: tall.furthest()), end)
        XCTAssertEqual(tall.pages(at: tall.furthest()), 3..<3)
        XCTAssertEqual(tall.rest(at: tall.furthest()), tall.rest(at: tall.offset(of: end)), "one place to come back to")
        var offset = tall.offset(of: end)
        for _ in 0..<2 { offset = tall.offset(after: .screen, from: offset) }
        XCTAssertEqual(offset, tall.furthest(), "Space goes on to its foot.")
        for _ in 0..<2 { offset = tall.offset(after: .screenBack, from: offset) }
        XCTAssertLessThan(offset, tall.top(of: 3), "and back past its top")

        // How tall it is comes once it is built, and again with another text size. Nothing on the screen moves for it.
        for y in [tall.offset(of: page(2)), half, half + 1, tall.top(of: 3)] {
            XCTAssertEqual(tall.correction(from: short, at: y), 0, "\(y)")
            XCTAssertEqual(short.correction(from: tall, at: y), 0, "\(y)")
        }
    }

    func testComingCloserStaysOnThePageUnderTheLine() {
        let plan = plan(5)
        for number in 0..<5 {
            let middle = plan.top(of: number) + plan.height(of: number) / 2
            XCTAssertEqual(plan.position(at: middle * 2.2 - phone.line, scale: 2.2), page(number))
        }
        // What was in the middle of the screen still is.
        let offset = (plan.top(of: 2) + 300) * 2.2 - 426
        XCTAssertEqual(plan.offset(leaving: offset, scale: 2.2), plan.top(of: 2) + 300 - 426, accuracy: 0.001)
        XCTAssertEqual(plan.offset(leaving: 0, scale: 2.2), 0, "never past the top")
    }

    // MARK: Heights that change

    func testAChangeAboveTheLineMovesTheColumnByAsMuchAndOneBelowNotAtAll() {
        let old = plan([2.0 / 3, nil, nil, 0.5, nil, nil])
        let offset = old.offset(of: page(3)) + 90
        let above = plan([2.0 / 3, 0.2, nil, 0.5, nil, nil])
        let known = plan([2.0 / 3, 0.2, 0.3, 0.5, nil, 0.3])
        for new in [above, known] {
            let correction = new.correction(from: old, at: offset)
            XCTAssertEqual(correction, new.top(of: 3) - old.top(of: 3), accuracy: 0.001)
            XCTAssertGreaterThan(correction, 100)
            XCTAssertEqual(new.position(at: offset + correction), page(3), "the same words at the same height")
        }
        let longerBelow = plan([0.5, 0.5, 0.5, 0.5, 0.1, 0.5])
        XCTAssertEqual(longerBelow.correction(from: plan(6), at: plan(6).offset(of: page(2))), 0)
        XCTAssertEqual(old.correction(from: old, at: offset), 0)
        XCTAssertEqual(above.correction(from: old, at: offset * 2, scale: 2), 2 * (above.top(of: 3) - old.top(of: 3)),
                       accuracy: 0.001, "closer, the same words are further down")
    }

    func testThePageAtTheLineKeepsTheEdgeInSight() {
        let old = plan([0.5, 0.5, 0.5]), new = plan([0.5, 0.25, 0.5])
        // Its top is in sight: somebody reads down into it.
        XCTAssertEqual(new.correction(from: old, at: old.offset(of: page(1))), 0)
        // Its end is: somebody comes back up, with the page after it on most of the screen.
        let up = old.top(of: 2) - phone.line - 40
        XCTAssertEqual(old.position(at: up), page(1))
        XCTAssertEqual(new.correction(from: old, at: up), 786, accuracy: 0.001)
        // Neither: as far down as before.
        let long = plan([0.5, 0.1, 0.5]), longer = plan([0.5, 0.05, 0.5])
        let middle = long.top(of: 1) + 1_965 - phone.line
        XCTAssertEqual(longer.correction(from: long, at: middle), 1_965, accuracy: 0.01)
    }

    /// On a slow connection somebody scrolls on to a page that is still blank, and its picture is longer than the blank.
    func testAPageThatWasStillBlankBeginsAtItsTop() {
        let old = plan([2.0 / 3, nil, nil]), new = plan([2.0 / 3, 0.2, nil])
        for below in [1, 60, 150] {
            // Its top has just gone off the screen, and all the rest of the blank is on it.
            let offset = old.top(of: 1) + Double(below)
            XCTAssertEqual(old.position(at: offset), page(1))
            XCTAssertLessThan(old.top(of: 2) - offset, phone.height)
            XCTAssertEqual(new.correction(from: old, at: offset), 0, "\(below) points down")
            XCTAssertEqual(new.correction(from: old, at: 2 * old.top(of: 1) + Double(below), scale: 2), 0, "and closer")
            // Somebody who comes up to it looks at its end, and at the page after it.
            XCTAssertEqual(new.correction(from: old, at: offset, fromBelow: true), new.top(of: 2) - old.top(of: 2),
                           accuracy: 0.001)
        }
        // On an iPad the blank is taller than the screen.
        let wide = plan([2.0 / 3, nil, 0.5], on: pad), known = plan([2.0 / 3, 0.2, 0.5], on: pad)
        XCTAssertGreaterThan(wide.height(of: 1), pad.height + 200)
        XCTAssertEqual(known.correction(from: wide, at: wide.top(of: 1) + 200), 0)
        // The page after it has most of the screen, and stays.
        let up = old.top(of: 2) - 300
        XCTAssertEqual(old.position(at: up), page(1))
        XCTAssertEqual(new.correction(from: old, at: up), new.top(of: 2) - old.top(of: 2), accuracy: 0.001)
    }

    /// Try again under the words that stood in a long page's place.
    func testALongPageThatComesAfterAllBeginsAtItsTop() {
        func plan(_ words: Double?) -> ColumnPlan {
            ColumnPlan(screen: phone, pages: [.init(aspect: 0.5), .init(aspect: 0.1, words: words), .init(aspect: 0.5)])
        }
        let failed = plan(260), back = plan(nil)
        let offset = failed.top(of: 1) + 20
        XCTAssertEqual(back.correction(from: failed, at: offset), 0)
        XCTAssertEqual(back.position(at: offset), page(1))
        // The other way the end stays: what comes after the page is on the screen already.
        let end = back.top(of: 2) - 600
        XCTAssertEqual(failed.correction(from: back, at: end), failed.top(of: 2) - back.top(of: 2), accuracy: 0.001)
    }

    /// Somebody flings upwards from a page deep in a comic of 80, and every page above turns out to be longer or shorter
    /// than it was thought to be, a moment after it has come into sight.
    func testNothingJumpsWhilePagesArriveDuringAFling() {
        var pages = Array(repeating: ColumnPlan.Page(), count: 80)
        for number in 58..<62 { pages[number].aspect = 0.5 }
        var plan = ColumnPlan(screen: phone, pages: pages)
        var offset = plan.offset(of: page(60))
        while offset > plan.top(of: 40) {
            offset -= 90
            let anchor = plan.rows(at: offset).upperBound - 1
            let seen = plan.top(of: anchor) - offset
            let first = plan.rows(at: offset).lowerBound
            guard pages[first].aspect == nil else { continue }
            // The page is only just coming in over the top edge.
            pages[first].aspect = first % 2 == 0 ? 0.2 : 0.8
            let new = ColumnPlan(screen: phone, pages: pages)
            offset += new.correction(from: plan, at: offset)
            plan = new
            XCTAssertEqual(plan.top(of: anchor) - offset, seen, accuracy: 0.001, "page \(anchor) stays where it was")
        }
    }

    // MARK: Another screen

    func testTheWayToAPlaceEndsAtTheSameWordsWhenPagesArriveMeanwhile() {
        let old = plan([0.5, nil, nil, 0.5])
        let new = plan([0.5, 0.25, nil, 0.5])
        let start = old.offset(of: page(1)) - 300, end = old.offset(after: .screen, from: start)
        XCTAssertEqual(old.position(at: end), page(1))
        // Nothing moves on the screen now, and the tap still leads to the page that has been reported for it.
        XCTAssertEqual(new.correction(from: old, at: start), 0)
        XCTAssertEqual(new.position(at: end + new.correction(from: old, at: end)), page(1))
    }

    func testTurningTheScreenKeepsThePageAndHowFarDownItIs() {
        let shapes: [Double?] = [2.0 / 3, 0.5, 0.1, nil, 0.5]
        let upright = plan(shapes), turned = plan(shapes, on: onItsSide)
        for number in 0..<5 {
            XCTAssertEqual(turned.offset(of: upright.spot(at: upright.offset(of: page(number)))),
                           turned.offset(of: page(number)), accuracy: 0.001, "a page at its top stays there")
        }
        XCTAssertEqual(turned.offset(of: upright.spot(at: 0)), 0)
        let deep = upright.top(of: 2) + 1_572 - phone.top
        let spot = upright.spot(at: deep)
        XCTAssertEqual(spot.position, page(2))
        XCTAssertEqual(spot.share, 0.4, accuracy: 0.001)
        let there = turned.offset(of: spot)
        XCTAssertEqual((there - turned.top(of: 2)) / turned.height(of: 2), 0.4, accuracy: 0.001)
        XCTAssertEqual(upright.offset(of: turned.spot(at: there)), deep, accuracy: 0.01, "and back")
    }

    /// The way back leads to the same words on a phone that has been turned meanwhile, and Read to me begins there.
    func testARestSaysHowMuchOfThePageHasGoneAndWhatIsStillInSight() {
        let upright = plan([2.0 / 3, 0.5, 0.5, 0.5])
        let top = upright.rest(at: upright.offset(of: page(2)))
        XCTAssertEqual(top.spot.position, page(2))
        XCTAssertEqual(top.spot.above, 0)
        XCTAssertEqual(top.inSight, 1..<4, "the end of page 1 lies under the camera")
        // Page 2 begins below the top: nothing of it has gone.
        XCTAssertEqual(upright.rest(at: upright.offset(of: page(2)) - 60).spot.above, 0)
        let deep = upright.rest(at: upright.offset(of: page(2)) + 393)
        XCTAssertEqual(deep.spot.above, 0.5, accuracy: 0.001)
        XCTAssertEqual(deep.inSight, 2..<4)
        for screen in [onItsSide, small, pad] {
            let other = plan([2.0 / 3, 0.5, 0.5, 0.5], on: screen)
            let there = other.rest(at: other.offset(of: deep.spot))
            XCTAssertEqual(there.spot.position, page(2))
            XCTAssertEqual(there.spot.above, 0.5, accuracy: 0.001)
            XCTAssertEqual(upright.offset(of: there.spot), upright.offset(of: deep.spot), accuracy: 0.01, "and back")
        }
        let end = upright.rest(at: upright.furthest())
        XCTAssertTrue(end.spot.position.isAtEnd)
        XCTAssertEqual(end.spot.above, 0)
    }

    func testAnotherScreenNeverLosesThePage() {
        let shapes: [Double?] = [2.0 / 3, 0.5, 0.1, 0.4, 0.5]
        for (old, new) in [(phone, onItsSide), (onItsSide, phone), (pad, small), (small, pad)] {
            let before = plan(shapes, on: old), after = plan(shapes, on: new)
            for offset in stride(from: 0, through: before.furthest(), by: 37) {
                let spot = before.spot(at: offset)
                XCTAssertEqual(after.position(at: after.offset(of: spot)), before.position(at: offset), "\(offset)")
            }
        }
    }

    // MARK: Keys and taps

    func testAStepGoesOnByMostOfAScreen() {
        let plan = plan(6)
        let once = plan.offset(after: .screen, from: 0)
        XCTAssertEqual(once, 0.8 * 793, accuracy: 0.001)
        XCTAssertEqual(plan.offset(after: .screenBack, from: once), 0, accuracy: 0.001)
        XCTAssertEqual(plan.offset(after: .screenBack, from: 20), 0)
        XCTAssertEqual(plan.offset(after: .screen, from: plan.furthest() - 5), plan.furthest())
        XCTAssertLessThan(plan.offset(after: .line, from: 0), once / 2)
        XCTAssertEqual(plan.offset(after: .screen, from: plan.furthest(), scale: 2), plan.furthest() + 0.8 * 793,
                       accuracy: 0.001, "closer, the column is longer")
        XCTAssertEqual(plan.offset(after: .screen, from: 0, covered: 120), 0.8 * 673, accuracy: 0.001)
        var offset = 0.0, steps = 0
        while !plan.position(at: offset).isAtEnd {
            offset = plan.offset(after: .screen, from: offset)
            steps += 1
        }
        XCTAssertLessThan(steps, 12, "Space alone reads the comic to its end")
    }

    func testAStepPassesOverNothingThatLayUnderReadToMe() {
        // An iPhone on its side, and one upright at larger text sizes: height, top, the bar and the home indicator.
        for (height, top, bar, home) in [(393.0, 0.0, 70.0, 21.0), (852, 59, 120, 34), (852, 59, 210, 34), (852, 59, 260, 34)] {
            let screen = ColumnPlan.Screen(width: 393, height: height, top: top, left: 0, room: 393, scale: 3)
            let step = plan(6, on: screen).offset(after: .screen, from: 0, covered: bar)
            XCTAssertLessThanOrEqual(top + step, height - bar - home, "\(height), \(bar)")
        }
    }

    // MARK: What is near

    func testOnlyWhatIsNearTheScreenIsBuiltAndAskedFor() {
        let long = plan(80, aspect: 0.1)
        let offset = long.offset(of: page(40)) + 1_000
        XCTAssertEqual(long.pages(at: offset), 40..<41)
        XCTAssertEqual(long.rows(at: offset, within: 1), 40..<41, "a page of five screens")
        XCTAssertEqual(long.rows(at: long.offset(of: page(40)), within: 1), 39..<41)
        let usual = plan(80)
        XCTAssertEqual(usual.pages(at: usual.offset(of: page(40))), 39..<42, "the end of one page under the camera")
        XCTAssertLessThanOrEqual(usual.rows(at: usual.offset(of: page(40)), within: 1).count, 5)
        XCTAssertEqual(usual.rows(at: usual.furthest()), 80..<81, "the End card alone")
        XCTAssertEqual(usual.rows(at: 0).lowerBound, 0)
        XCTAssertEqual(usual.pages(at: usual.offset(of: page(40)) * 4 + 900, scale: 4).count, 1)
    }

    func testALongPageIsDecodedAsWideAsItIsShownWithinItsMemory() {
        func side(_ aspect: Double, width: Double = 393, isColumn: Bool = true) -> Int {
            let room = PageRoom(width: width, height: 759, manner: PageManner(kind: "webtoon"), isColumn: isColumn)
            return LetterPlace(width: width, height: 759, scale: 3, pages: 2, alone: room)
                .longestSide(aspect: aspect, usual: 2_556)
        }
        // A phone's page of the usual shape needs no more than before.
        XCTAssertEqual(side(2.0 / 3), 2_556)
        XCTAssertEqual(side(0.25), 4_716)
        for aspect in [0.25, 0.1, 0.05, 0.01] {
            let height = Double(side(aspect))
            XCTAssertLessThanOrEqual(height, 12_000)
            XCTAssertLessThanOrEqual(height * height * aspect * 4, 24_100_000, "\(aspect)")
        }
        // Any other comic keeps the size it had.
        XCTAssertEqual(side(0.1, isColumn: false), 2_556)
    }

    func testThePagesInSightTwoAheadAndOneBehindAreAskedFor() {
        func window(_ sight: Range<Int>, _ connection: ReadingConnection = .cellular, forward: Bool = true,
                    own: Bool = false) -> PagePrefetchWindow {
            PagePrefetchWindow(inSight: sight, count: 80, connection: connection, movingForward: forward, keepsOnlyNext: own)
        }
        for connection in [ReadingConnection.unmetered, .cellular, .lowData, .offline] {
            XCTAssertEqual(window(10..<12, connection).decoded, [10, 11, 12, 9, 13], "nearest need first")
            XCTAssertEqual(window(10..<12, connection).mayFetch, [9, 10, 11, 12, 13])
        }
        XCTAssertEqual(window(10..<12, forward: false).decoded, [10, 11, 9, 12, 8])
        XCTAssertEqual(window(0..<1).decoded, [0, 1, 2])
        XCTAssertEqual(window(79..<80).decoded, [79, 78])
        XCTAssertEqual(window(80..<80).decoded, [79], "from the End card a push down is back on the last page")
        XCTAssertEqual(window(3..<4, own: true).mayFetch, [3, 4], "links to the person's own files are few")
        XCTAssertEqual(window(3..<4, .unmetered, own: true).mayFetch, [2, 3, 4, 5])
        XCTAssertEqual(window(3..<4, .lowData).visibleFile, .medium)
        XCTAssertEqual(window(3..<4, .lowData).neighbourFile, .small)
        XCTAssertEqual(PagePrefetchWindow(inSight: 4..<9, count: 0, connection: .cellular).decoded, [])
    }

    // MARK: Read to me

    /// The page's art in the column, with the bars over it as while they show.
    private func guide(_ number: Int, in plan: ColumnPlan) -> PanelGuide.Page {
        PanelGuide.Page(art: CGRect(x: 0, y: plan.top(of: number), width: 393, height: plan.height(of: number)),
                        screen: CGSize(width: 393, height: 852), above: 111, below: 240, length: plan.length,
                        canZoom: false, line: phone.line)
    }

    private func framing(_ panel: (Double, Double), of number: Int, in plan: ColumnPlan, from offset: Double) -> Double? {
        PanelGuide.framing(for: NarrationPlace(x: 0.05, y: panel.0, width: 0.9, height: panel.1), on: guide(number, in: plan),
                           from: LeafFraming(scale: 1, x: 0, y: offset))?.y
    }

    func testTheColumnGoesToAPanelThatIsNotAllInSight() throws {
        let plan = plan(4)
        let top = plan.offset(of: page(2))
        XCTAssertNil(framing((0.1, 0.4), of: 2, in: plan, from: top), "in sight")
        // The third of four panels begins on the screen and ends under the bar.
        let third = try XCTUnwrap(framing((0.5, 0.25), of: 2, in: plan, from: top))
        XCTAssertEqual(plan.top(of: 2) + 0.625 * 786 - third, 111 + 501 / 2, accuracy: 0.001, "in the middle of the free room")
        // One that is taller than the free room starts at its top.
        let tall = self.plan([0.5, 0.25, 0.5])
        let long = try XCTUnwrap(framing((0.4, 0.5), of: 1, in: tall, from: tall.offset(of: page(1))))
        XCTAssertEqual(tall.top(of: 1) + 0.4 * 1_572 - long, 111, accuracy: 0.001)
    }

    /// Centring the first panel of a page would put the line on the page before it, and the last one's on the page after.
    func testTheReadingNeverLeavesThePageItReads() throws {
        let plan = plan([0.5, 2, 0.5, 0.5])
        for number in 0..<4 {
            for panel in [(0.0, 0.2), (0.0, 0.5), (0.4, 0.2), (0.8, 0.2)] {
                for start in stride(from: 0, through: plan.furthest(), by: 111) {
                    guard let offset = framing(panel, of: number, in: plan, from: start) else { continue }
                    let position = plan.position(at: offset)
                    XCTAssertTrue(position == page(number) || position.isAtEnd && number == 3, "\(number) \(panel) \(start)")
                }
            }
        }
    }

    /// The transcript's sheet covers half of the screen, and the End card behind it cannot be seen. So neither the last
    /// panel that is read above the sheet, nor a finger that moves it a little further, ends the comic.
    func testTheEndCardCountsOnlyWhereItCanBeSeen() throws {
        for (screen, belowTheComic) in [(phone, 34.0), (small, 0)] {
            let plan = plan(3, on: screen), covered = screen.height / 2 - belowTheComic
            let art = CGRect(x: 0, y: plan.top(of: 2), width: screen.columnWidth, height: plan.height(of: 2))
            let page = PanelGuide.Page(art: art, screen: CGSize(width: screen.width, height: screen.height),
                                       above: screen.top + 52, below: screen.height / 2, length: plan.length, canZoom: false,
                                       line: screen.line)
            for panel in [(0.7, 0.3), (0.8, 0.2), (0.9, 0.1)] {
                let place = try XCTUnwrap(NarrationPlace(x: 0, y: panel.0, width: 1, height: panel.1))
                let start = LeafFraming(scale: 1, x: 0, y: plan.offset(of: self.page(2)))
                let offset = try XCTUnwrap(PanelGuide.framing(for: place, on: page, from: start)).y
                XCTAssertEqual(plan.position(at: offset, covered: covered), self.page(2), "\(panel)")
                XCTAssertEqual(plan.position(at: offset + 10, covered: covered), self.page(2), "\(panel)")
                XCTAssertFalse(plan.spot(at: offset, covered: covered).position.isAtEnd)
                XCTAssertFalse(plan.rest(at: offset, covered: covered).spot.position.isAtEnd)
            }
            let half = plan.top(of: 3) - (screen.height - covered) / 2
            XCTAssertEqual(plan.position(at: half, covered: covered), self.page(2))
            XCTAssertTrue(plan.position(at: half + 1, covered: covered).isAtEnd, "most of what can be seen")
            XCTAssertTrue(plan.position(at: half + 1).isAtEnd, "and it stays the end once the sheet has gone")
        }
    }

    // MARK: Reports and requests

    /// The column and the reader around it, as the app wires them: every report comes back as the reader's page.
    private struct Reading {
        let plan: ColumnPlan
        var offset = 0.0
        var place = ColumnPlace(ReaderPosition(page: 0))
        var reader = ReaderPosition(page: 0)
        var reports: [ReaderPosition] = []
        var jumps = 0

        mutating func update() {
            guard place.hears(reader) else { return }
            jumps += 1
            offset = plan.offset(of: reader)
        }

        mutating func scroll(by points: Double) {
            offset += points
            let position = plan.position(at: offset)
            guard place.reached(position) else { return }
            reports.append(position)
            reader = position
        }
    }

    func testTheColumnIsNeverPulledBackByItsOwnReport() {
        var reading = Reading(plan: plan([2.0 / 3, 0.5, 0.1, 0.4, 0.5]))
        var travelled = 0.0
        // The reader answers at once, late, or several times, as other things on the screen change.
        for frame in 0..<110 {
            reading.scroll(by: 60)
            travelled += 60
            if frame % 3 != 0 { reading.update() }
            if frame % 5 == 0 { reading.update() }
        }
        XCTAssertEqual(reading.offset, travelled, "only the finger moved it")
        XCTAssertEqual(reading.jumps, 0)
        XCTAssertEqual(reading.reports.map(\.page), [1, 2, 3, 4], "each page once")
        // Up again over a border, and back before the reader has answered.
        let border = reading.plan.top(of: 3) - phone.line
        reading.offset = border + 5
        _ = reading.place.reached(page(3))
        reading.reader = page(3)
        reading.update()
        reading.scroll(by: -10)
        reading.scroll(by: 10)
        reading.update()
        XCTAssertEqual(reading.offset, border + 5)
        XCTAssertEqual(reading.jumps, 0)
    }

    func testAPageAskedForMovesTheColumnOnceAndNotWhenItIsThere() {
        var reading = Reading(plan: plan(8))
        reading.reader = page(5)
        reading.update()
        XCTAssertEqual(reading.offset, reading.plan.offset(of: page(5)))
        reading.update()
        XCTAssertEqual(reading.jumps, 1)
        // On to the page after it by hand, and back with the Previous button.
        reading.scroll(by: 800)
        reading.update()
        XCTAssertEqual(reading.reader, page(6))
        reading.reader = page(5)
        reading.update()
        XCTAssertEqual(reading.offset, reading.plan.offset(of: page(5)))
        XCTAssertEqual(reading.jumps, 2)
        // A page that has been scrolled to is at the reading line already.
        reading.scroll(by: 300)
        reading.reader = page(5)
        reading.update()
        XCTAssertEqual(reading.jumps, 2)
        // From the End card the same page is a request: Read again, in a comic of one page.
        var short = Reading(plan: plan(1))
        short.scroll(by: short.plan.furthest())
        short.update()
        XCTAssertTrue(short.reader.isAtEnd)
        short.reader = page(0)
        short.update()
        XCTAssertEqual(short.offset, 0)
    }

    func testThePlaceKnowsFromWhichSideThePageWasReached() {
        var place = ColumnPlace(page(4))
        XCTAssertFalse(place.isFromBelow, "a comic opens at the top of its page")
        XCTAssertTrue(place.reached(page(3)))
        XCTAssertTrue(place.isFromBelow)
        XCTAssertFalse(place.hears(page(3)))
        XCTAssertTrue(place.isFromBelow, "the answer to its own report changes nothing")
        XCTAssertTrue(place.reached(page(4)))
        XCTAssertFalse(place.isFromBelow)
        XCTAssertTrue(place.reached(ReaderPosition(page: 4, isAtEnd: true)))
        XCTAssertFalse(place.isFromBelow)
        XCTAssertTrue(place.reached(page(4)))
        XCTAssertTrue(place.isFromBelow, "up from the End card")
        XCTAssertFalse(place.hears(page(4)), "the reader never knew of the way there and back")
        XCTAssertTrue(place.hears(page(1)))
        XCTAssertFalse(place.isFromBelow, "a page that is asked for begins at its top")
    }

    func testATurnThatIsTakenBackIsNoRequest() {
        var place = ColumnPlace(page(2))
        XCTAssertTrue(place.reached(page(3)))
        XCTAssertFalse(place.hears(page(3)))
        // A second tap: the column goes back by itself, and then the reader does.
        XCTAssertTrue(place.reached(page(2)))
        XCTAssertFalse(place.hears(page(2)))
        XCTAssertEqual(place.here, page(2))
        // Whichever page the reader says it came to the End card from.
        XCTAssertTrue(place.reached(ReaderPosition(page: 7, isAtEnd: true)))
        XCTAssertFalse(place.hears(ReaderPosition(page: 2, isAtEnd: true)))
    }
}
