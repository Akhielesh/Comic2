import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ComicKit

/// The book as leaves, with the End card last (§ 5.5, § 5.7), and the pages kept ready around the one shown (§ 5.4).
final class ReaderLeavesTests: XCTestCase {
    func testSinglePagesThenTheEndCard() {
        let book = ReaderLeaves(pageCount: 3, usesSpreads: false)
        XCTAssertEqual(book.leaves, [.pages(0..<1), .pages(1..<2), .pages(2..<3), .end])
        XCTAssertEqual(ReaderLeaves(pageCount: 0, usesSpreads: false).leaves, [])
    }

    func testSpreadsKeepTheCoverAndAnUnpairedLastPageAlone() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: true)
        XCTAssertEqual(book.leaves, [.pages(0..<1), .pages(1..<3), .pages(3..<5), .pages(5..<6), .end])
        XCTAssertEqual(book.index(of: ReaderPosition(page: 4)), 2)
    }

    func testTurningReachesTheEndCardAndComesBackToTheLastPage() {
        XCTAssertEqual(ReaderLeaves(pageCount: 6, usesSpreads: true, alone: 2).leaves,
                       [.pages(0..<1), .pages(1..<2), .pages(2..<4), .pages(4..<6), .end])
        XCTAssertEqual(ReaderLeaves(pageCount: 3, usesSpreads: true, alone: 0).leaves, [.pages(0..<2), .pages(2..<3), .end])
        XCTAssertEqual(ReaderLeaves(pageCount: 3, usesSpreads: false, alone: 0).leaves,
                       ReaderLeaves(pageCount: 3, usesSpreads: false).leaves)
        let book = ReaderLeaves(pageCount: 2, usesSpreads: false)
        let last = ReaderPosition(page: 1)
        let end = book.turning(forward: true, from: last)
        XCTAssertEqual(end, ReaderPosition(page: 1, isAtEnd: true))
        XCTAssertNil(book.turning(forward: true, from: ReaderPosition(page: 1, isAtEnd: true)))
        XCTAssertEqual(book.turning(forward: false, from: ReaderPosition(page: 1, isAtEnd: true)), last)
        XCTAssertNil(book.turning(forward: false, from: ReaderPosition(page: 0)))
    }

    func testOpeningASpreadKeepsTheExactPage() {
        let spreads = ReaderLeaves(pageCount: 5, usesSpreads: true)
        let page = ReaderPosition(page: 2)
        let index = spreads.index(of: page)
        XCTAssertEqual(spreads.pages(at: index), 1..<3)
        XCTAssertEqual(spreads.position(at: index, from: page), page)
        XCTAssertEqual(ReaderLeaves(pageCount: 5, usesSpreads: false).index(of: page), 2)
        XCTAssertEqual(spreads.turning(forward: true, from: page), ReaderPosition(page: 3))
        XCTAssertNil(spreads.position(at: 9, from: page))
    }

    func testTheNextAndPreviousPagesAreAlwaysKeptReady() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: false)
        let home = PagePrefetchWindow(leaves: book, current: 2, connection: .unmetered)
        XCTAssertEqual(home.decoded, [2, 3, 1, 4], "one behind and two ahead, nearest need first")
        XCTAssertEqual(home.mayFetch, [1, 2, 3, 4])
        let back = PagePrefetchWindow(leaves: book, current: 2, connection: .unmetered, movingForward: false)
        XCTAssertEqual(back.decoded, [2, 1, 3, 0])
        for connection in [ReadingConnection.cellular, .lowData, .offline] {
            let window = PagePrefetchWindow(leaves: book, current: 2, connection: connection)
            XCTAssertEqual(window.decoded, [2, 3, 1])
        }
        XCTAssertEqual(PagePrefetchWindow(leaves: book, current: 2, connection: .lowData).mayFetch, [2, 3])
    }

    func testThePersonsOwnComicFetchesOnlyTheNextPageOnAMeteredConnection() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: false)
        func window(_ connection: ReadingConnection) -> PagePrefetchWindow {
            PagePrefetchWindow(leaves: book, current: 2, connection: connection, keepsOnlyNext: true)
        }
        XCTAssertEqual(window(.unmetered), PagePrefetchWindow(leaves: book, current: 2, connection: .unmetered))
        XCTAssertEqual(window(.cellular).mayFetch, [2, 3])
        XCTAssertEqual(window(.cellular).visibleFile, .full)
        XCTAssertEqual(window(.lowData).mayFetch, [2, 3])
        XCTAssertEqual(window(.lowData).visibleFile, .medium)
        for connection in [ReadingConnection.cellular, .lowData] {
            XCTAssertEqual(window(connection).neighbourFile, .medium)
        }
    }

    func testLowDataModeLeavesTheFramesOfThePagesAroundToTheTurn() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: false)
        for isOwn in [false, true] {
            for connection in [ReadingConnection.unmetered, .cellular, .lowData, .offline] {
                let window = PagePrefetchWindow(leaves: book, current: 2, connection: connection, isCloser: true,
                                                keepsOnlyNext: isOwn)
                XCTAssertEqual(window.fetchesFramesAhead, connection != .lowData, "\(connection)")
            }
        }
    }

    func testLowDataModeGetsSmallerFilesUntilSomebodyComesCloserAndNoConnectionTheMediumOne() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: false)
        for connection in [ReadingConnection.unmetered, .cellular] {
            for isCloser in [false, true] {
                let window = PagePrefetchWindow(leaves: book, current: 2, connection: connection, isCloser: isCloser)
                XCTAssertEqual(window.visibleFile, .full, "\(connection)")
                XCTAssertEqual(window.neighbourFile, .full, "\(connection)")
            }
        }
        let saving = PagePrefetchWindow(leaves: book, current: 2, connection: .lowData)
        XCTAssertEqual(saving.visibleFile, .medium)
        XCTAssertEqual(saving.neighbourFile, .small)
        let closer = PagePrefetchWindow(leaves: book, current: 2, connection: .lowData, isCloser: true)
        XCTAssertEqual(closer.visibleFile, .full)
        XCTAssertEqual(closer.neighbourFile, .small, "coming closer to one page says nothing about the next")
        for isCloser in [false, true] {
            let away = PagePrefetchWindow(leaves: book, current: 2, connection: .offline, isCloser: isCloser)
            XCTAssertEqual(away.visibleFile, .medium, "no full file can come, and the medium one may be here")
            XCTAssertEqual(away.neighbourFile, .medium)
        }
        XCTAssertLessThan(PageFile.small, .medium)
        XCTAssertLessThan(PageFile.medium, .full)
    }

    func testTheWindowStopsAtBothEndsAndHoldsWholeSpreads() {
        let book = ReaderLeaves(pageCount: 6, usesSpreads: true)
        XCTAssertEqual(PagePrefetchWindow(leaves: book, current: 0, connection: .cellular).decoded, [0, 1, 2])
        XCTAssertEqual(PagePrefetchWindow(leaves: book, current: 2, connection: .cellular).decoded, [3, 4, 5, 1, 2])
        XCTAssertEqual(PagePrefetchWindow(leaves: book, current: 4, connection: .unmetered).decoded, [5],
                       "the End card keeps the last page ready for a turn back")
    }

    func testASpreadShowsOnlyWhereBothPagesStayLarge() {
        func prefers(_ width: Double, _ height: Double, _ aspect: Double = 2.0 / 3) -> Bool {
            SpreadReadability.prefersSpread(width: width, height: height, pageAspect: aspect, minimumPageWidth: 244)
        }
        XCTAssertFalse(prefers(390, 763), "an iPhone in portrait")
        XCTAssertTrue(prefers(750, 381), "an iPhone in landscape fits two pages at the height of one")
        XCTAssertFalse(prefers(820, 1_136), "a portrait iPad shows one large page")
        XCTAssertTrue(prefers(1_180, 776), "a landscape iPad")
        XCTAssertFalse(prefers(1_180, 776, 4.0 / 3), "wide pages stay alone")
        XCTAssertFalse(prefers(0, 0))
    }

    func testAPageScrollsOnlyWhenItMust() {
        XCTAssertEqual(PageFit(pageAspect: 2.0 / 3), .whole)
        XCTAssertEqual(PageFit(pageAspect: 0.2), .width)
        XCTAssertEqual(PageFit(pageAspect: 0), .whole)
    }

    func testInAColumnEveryPageIsAsWideAsTheOthers() {
        let manner = PageManner(kind: "webtoon")
        for aspect in [0.1, 9.0 / 16, 2.0 / 3, 1.5] {
            XCTAssertEqual(PageRoom(width: 393, height: 759, manner: manner, isColumn: true).fit(aspect: aspect), .width)
        }
        XCTAssertEqual(PageRoom(width: 393, height: 759, manner: manner).fit(aspect: 9.0 / 16), .whole,
                       "with VoiceOver it is turned page by page")
        let place = LetterPlace(width: 375, height: 597, scale: 2,
                                alone: PageRoom(width: 375, height: 597, manner: manner, isColumn: true))
        XCTAssertEqual(place.shownWidth(aspect: 9.0 / 16), 375, "letters are drawn for the width of the column")
    }

    func testAPageOfAVerticalComicFillsTheWidthOnlyWhereItWouldBeSmall() {
        func fit(_ aspect: Double, _ width: Double, _ height: Double, _ kind: String? = "webtoon") -> PageFit {
            PageFit(pageAspect: aspect, manner: PageManner(kind: kind), width: width, height: height)
        }
        let page = 9.0 / 16
        XCTAssertEqual(fit(page, 393, 759), .whole, "an iPhone held upright, where it can come closer")
        XCTAssertEqual(fit(page, 375, 647), .whole, "a small one")
        XCTAssertEqual(fit(page, 320, 1_136), .whole, "a narrow window on an iPad")
        XCTAssertEqual(fit(page, 820, 1_136), .whole, "an iPad held upright shows it 639 points wide, all of it")
        XCTAssertEqual(fit(page, 1_180, 776), .width, "on its side the whole page would be 437 points wide")
        XCTAssertEqual(fit(page, 590, 776), .width, "half of that screen")
        XCTAssertEqual(fit(page, 734, 372), .width, "an iPhone on its side")
        for (width, height) in [(393.0, 759.0), (820, 1_136), (1_180, 776)] {
            for kind in ["webtoon", "comic", nil] {
                XCTAssertEqual(fit(0.25, width, height, kind), .width, "a long page scrolls in every comic")
            }
            for kind in ["comic", "manga", "strip", "storybook", "something new", nil] {
                for aspect in [2.0 / 3, page, 4.0 / 3, 0] {
                    XCTAssertEqual(fit(aspect, width, height, kind), PageFit(pageAspect: aspect), "\(kind ?? "-") \(aspect)")
                }
            }
        }
        XCTAssertEqual(fit(0, 1_180, 776), .whole, "before its shape is known")
        XCTAssertEqual(fit(page, 0, 0), .whole, "before there is a screen")
    }

    func testAVerticalComicAndAStripNeverPair() {
        for kind in ["comic", "manga", "storybook", "something new", nil] {
            XCTAssertTrue(PageManner(kind: kind).pairs, kind ?? "-")
            XCTAssertFalse(PageManner(kind: kind).isVertical)
        }
        XCTAssertFalse(PageManner(kind: "webtoon").pairs)
        XCTAssertFalse(PageManner(kind: "strip").pairs)
        XCTAssertFalse(PageManner(kind: "strip").isVertical)
    }

    func testAMissingConnectionIsToldApartFromABrokenPage() {
        XCTAssertEqual(PageLoadProblem(URLError(.notConnectedToInternet)), .offline)
        for code in [URLError.Code.networkConnectionLost, .cannotFindHost, .dnsLookupFailed, .timedOut] {
            XCTAssertEqual(PageLoadProblem(URLError(code)), .failed, "the device is online, so nothing retries by itself")
        }
        XCTAssertEqual(PageLoadProblem(URLError(.cannotDecodeContentData)), .failed)
        XCTAssertEqual(PageLoadProblem(CocoaError(.fileReadCorruptFile)), .failed)
        XCTAssertTrue(PageLoadProblem.isCancellation(CancellationError()))
        XCTAssertTrue(PageLoadProblem.isCancellation(URLError(.cancelled)))
        XCTAssertFalse(PageLoadProblem.isCancellation(URLError(.timedOut)))
    }

    func testAPageThatWasOnlyBeingMadeReadySaysNothingAboutOldLinks() {
        XCTAssertNil(PageLoadProblem(OwnComicFiles.NoLink(), isOnScreen: false), "the turn to it asks for new ones")
        XCTAssertEqual(PageLoadProblem(OwnComicFiles.NoLink(), isOnScreen: true), .failed)
        for isOnScreen in [false, true] {
            XCTAssertNil(PageLoadProblem(CancellationError(), isOnScreen: isOnScreen))
            XCTAssertNil(PageLoadProblem(URLError(.cancelled), isOnScreen: isOnScreen))
            XCTAssertEqual(PageLoadProblem(URLError(.notConnectedToInternet), isOnScreen: isOnScreen), .offline)
            XCTAssertEqual(PageLoadProblem(URLError(.badServerResponse), isOnScreen: isOnScreen), .failed)
        }
    }

    func testThePagesRotorGoesThroughEveryPageAlsoTwoToALeaf() {
        for usesSpreads in [false, true] {
            let leaves = ReaderLeaves(pageCount: 5, usesSpreads: usesSpreads)
            var here = ReaderPosition(page: 0)
            var seen = [here]
            while let next = leaves.entry(forward: true, from: here) {
                here = next
                seen.append(next)
            }
            XCTAssertEqual(seen, (0..<5).map { ReaderPosition(page: $0) } + [ReaderPosition(page: 4, isAtEnd: true)])
            XCTAssertEqual(leaves.entry(forward: false, from: here), ReaderPosition(page: 4), "back from The End")
            XCTAssertNil(leaves.entry(forward: false, from: ReaderPosition(page: 0)))
        }
        XCTAssertNil(ReaderLeaves(pageCount: 0, usesSpreads: false).entry(forward: true, from: ReaderPosition(page: 0)))
    }
}
