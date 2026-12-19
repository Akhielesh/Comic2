import XCTest
@testable import ComicKit

final class PresentationLayersTests: XCTestCase {
    private typealias Layers = PresentationLayers<String>

    private func layer(_ id: String, _ style: PresentationStyle, _ policy: PresentationLinkPolicy = .closeThenRoute,
                       closes: Bool = true) -> Layers.Entry {
        Layers.Entry(id: id, style: style, linkPolicy: policy, closesOnCommand: closes)
    }

    private func ids(_ layers: Layers) -> [String] {
        layers.entries.map(\.id)
    }

    func testEveryLayerPresentsOverTheTopmostSoAnyPairingStacks() {
        var layers = Layers()
        let pairings: [(PresentationStyle, PresentationStyle)] = [
            (.cover, .largeSheet), (.cover, .formSheet), (.cover, .cover), (.formSheet, .sheet), (.sheet, .gate)
        ]
        for (root, over) in pairings {
            layers = Layers()
            XCTAssertEqual(layers.present(layer("root", root)), .shown)
            XCTAssertEqual(layers.present(layer("over", over)), .shown)
            XCTAssertEqual(ids(layers), ["root", "over"], "\(over) over \(root)")
            XCTAssertEqual(layers.entry(at: 1)?.style, over)
        }
    }

    func testClosingALayerClosesEverythingAboveIt() {
        var layers = Layers()
        layers.present(layer("workspace", .cover))
        layers.present(layer("reader", .cover))
        layers.present(layer("sheet", .sheet))
        layers.dismiss(from: 1)
        XCTAssertEqual(ids(layers), ["workspace"])
        layers.dismiss(from: 5)
        XCTAssertEqual(ids(layers), ["workspace"], "A level that is not shown changes nothing.")
        layers.dismiss(from: 0)
        XCTAssertTrue(layers.entries.isEmpty)
    }

    func testAGateGoesOnTopAndNothingElseIsPresentedOverIt() {
        var layers = Layers()
        layers.present(layer("sheet", .sheet))
        XCTAssertEqual(layers.present(layer("gate", .gate)), .shown)
        XCTAssertTrue(layers.isGateShown)
        XCTAssertEqual(layers.present(layer("account", .formSheet)), .refused)
        XCTAssertEqual(ids(layers), ["sheet", "gate"])
        XCTAssertEqual(layers.present(layer("code", .gate)), .shown,
                       "A gate can follow a gate (welcome back, then a code).")
        XCTAssertNil(layers.commandCloseLevel, "⌘W and Escape never close a gate.")
        XCTAssertEqual(layers.entry(at: 1)?.linkPolicy, .hold, "A gate holds links even if asked to close for them.")
        XCTAssertFalse(layers.entry(at: 1)?.closesOnCommand ?? true)
    }

    func testTheCloseCommandClosesOnlyAClosableTopmostLayer() {
        var layers = Layers()
        XCTAssertNil(layers.commandCloseLevel)
        layers.present(layer("workspace", .cover, closes: false))
        XCTAssertNil(layers.commandCloseLevel, "The workspace keeps ⌘W for the studio until it reports its root (R75).")
        layers.present(layer("account", .formSheet))
        XCTAssertEqual(layers.commandCloseLevel, 1)
        layers.dismiss(from: 1)
        XCTAssertNil(layers.commandCloseLevel)
    }

    func testALinkReplacesWhatIsShownWhenNothingHoldsIt() {
        var layers = Layers()
        XCTAssertEqual(layers.route(layer("reader1", .cover)), .shown)
        layers.present(layer("sheet", .sheet))
        XCTAssertEqual(layers.route(layer("reader2", .cover)), .shown, "The reader is replaced (R33).")
        XCTAssertEqual(ids(layers), ["reader2"])
        XCTAssertNil(layers.waiting, "A cover takes a cover's place in one step.")
    }

    func testACoverAndASheetNeverSwapPlacesInOneStep() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        XCTAssertEqual(layers.route(layer("reader", .cover)), .waiting)
        XCTAssertTrue(layers.entries.isEmpty, "The sheet leaves first.")
        XCTAssertEqual(layers.waiting?.after, "account")

        layers.didDisappear("other")
        XCTAssertTrue(layers.entries.isEmpty, "Another view leaving changes nothing.")
        XCTAssertNil(layers.commandCloseLevel)
        XCTAssertEqual(layers.present(layer("sheet", .sheet)), .refused, "Nothing is presented mid-replacement.")

        XCTAssertEqual(layers.route(layer("newer", .cover)), .waiting, "During a replacement the newest link wins.")
        layers.didDisappear("account")
        XCTAssertEqual(ids(layers), ["newer"])
        XCTAssertNil(layers.waiting)
    }

    func testACoveredLayerDisappearingIsNotALeavingLayer() {
        var layers = Layers()
        layers.present(layer("workspace", .cover))
        layers.present(layer("reader", .cover))
        layers.didDisappear("workspace")
        XCTAssertEqual(ids(layers), ["workspace", "reader"])
    }

    func testFinishingAWaitWithoutAReport() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        layers.route(layer("reader", .cover))
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader"])
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader"], "Nothing more happens once the wait is over.")
    }

    func testLinksWaitUnderALayerThatHoldsThemAndOnlyTheNewestIsKept() {
        var layers = Layers()
        layers.present(layer("workspace", .cover))
        layers.present(layer("delete", .largeSheet, .hold))
        XCTAssertEqual(layers.route(layer("reader1", .cover)), .held)
        XCTAssertEqual(layers.route(layer("reader2", .cover)), .held)
        XCTAssertEqual(layers.held?.id, "reader2")
        XCTAssertEqual(ids(layers), ["workspace", "delete"], "Nothing under the sheet moves.")

        // The sheet closes; the workspace (which does not hold links) is replaced by the reader, cover for cover.
        layers.dismiss(from: 1)
        XCTAssertNil(layers.held)
        XCTAssertEqual(ids(layers), ["reader2"])
    }

    func testALinkHeldBySignInIsRoutedOnceItCloses() {
        var layers = Layers()
        layers.present(layer("signIn", .largeSheet, .routeAfter))
        XCTAssertEqual(layers.route(layer("reader", .cover)), .held)
        layers.dismiss(from: 0)
        XCTAssertTrue(layers.entries.isEmpty, "The sign-in sheet is still leaving.")
        XCTAssertEqual(layers.waiting?.after, "signIn")
        layers.didDisappear("signIn")
        XCTAssertEqual(ids(layers), ["reader"])
    }

    func testALinkWaitsForEveryGateAndHoldingLayer() {
        var layers = Layers()
        layers.present(layer("signIn", .largeSheet, .routeAfter))
        layers.present(layer("gate", .gate, .closeThenRoute))
        XCTAssertEqual(layers.route(layer("reader", .cover)), .held)
        layers.dismiss(from: 1)
        XCTAssertEqual(layers.held?.id, "reader", "The sign-in sheet still holds it.")
        XCTAssertEqual(ids(layers), ["signIn"])
        layers.dismiss(from: 0)
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader"])
    }

    func testAGateArrivingDuringAReplacementKeepsTheNewScreenWaiting() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        layers.route(layer("reader", .cover))
        XCTAssertEqual(layers.present(layer("gate", .gate)), .shown)
        layers.didDisappear("account")
        XCTAssertEqual(ids(layers), ["gate"])
        XCTAssertEqual(layers.held?.id, "reader")
        layers.dismiss(from: 0)
        layers.didDisappear("gate")
        XCTAssertEqual(ids(layers), ["reader"])
    }
}
