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

    func testALateAnswerFindsOnlyTheLayerThatWaitedForItInFront() {
        var layers = Layers()
        XCTAssertNil(layers.front)
        layers.present(layer("studio", .cover))
        XCTAssertEqual(layers.front, "studio")
        layers.present(layer("account", .formSheet))
        XCTAssertEqual(layers.front, "account", "It lies over the Studio.")
        layers.dismiss(from: 1)
        XCTAssertEqual(layers.front, "studio")
        layers.outsideModal("photos", isShown: true)
        XCTAssertNil(layers.front, "Nothing can come up over the photo picker.")
        layers.outsideModal("photos", isShown: false)
        XCTAssertEqual(layers.front, "studio")
        layers.dismiss(from: 0)
        layers.present(layer("studio again", .cover))
        XCTAssertEqual(layers.front, "studio again", "Another opening is another layer.")
        layers.route(layer("account", .formSheet))
        XCTAssertNil(layers.front, "It still waits for the Studio to leave.")
        layers.finishWaiting()
        layers.present(layer("gate", .gate))
        XCTAssertNil(layers.front)
    }

    /// A series' page over one of its comics: two readers, and only the upper one is read.
    func testALayerUnderAnotherOfItsKindIsNotInFront() {
        var layers = Layers()
        XCTAssertTrue(layers.isInFront(nil), "Nothing lies over the tabs.")
        layers.present(layer("issue", .cover))
        XCTAssertTrue(layers.isInFront("issue"))
        XCTAssertFalse(layers.isInFront(nil))
        layers.present(layer("series", .cover))
        XCTAssertFalse(layers.isInFront("issue"))
        XCTAssertTrue(layers.isInFront("series"))
        layers.present(layer("report", .sheet))
        XCTAssertFalse(layers.isInFront("series"))
        layers.dismiss(from: 1)
        XCTAssertTrue(layers.isInFront("issue"))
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
        layers.setUnsavedWork("profile", isThere: true)
        XCTAssertNil(layers.commandCloseLevel, "Typed words are not thrown away by a key.")
        layers.setUnsavedWork("profile", isThere: false)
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

    func testAHeldScreenThatIsForgottenNeverOpens() {
        var layers = Layers()
        layers.present(layer("signIn", .largeSheet, .routeAfter))
        layers.present(layer("gate", .gate))
        XCTAssertEqual(layers.route(layer("workspace", .cover)), .held)
        layers.forgetHeld()
        XCTAssertNil(layers.held)
        layers.dismiss(from: 1)
        XCTAssertEqual(ids(layers), ["signIn"])
        layers.dismiss(from: 0)
        layers.finishWaiting()
        XCTAssertTrue(layers.entries.isEmpty)
    }

    func testAScreenThatGoesOverWhatIsShownWaitsForSignInAndClosesNothing() {
        var layers = Layers()
        layers.present(layer("reader", .cover))
        layers.present(layer("signIn", .formSheet, .routeAfter))
        XCTAssertEqual(layers.presentWhenFree(layer("workspace", .cover)), .held)
        XCTAssertEqual(ids(layers), ["reader", "signIn"])
        layers.dismiss(from: 1)
        XCTAssertEqual(ids(layers), ["reader"], "The sheet is still leaving the place the workspace takes.")
        XCTAssertEqual(layers.waiting?.after, "signIn")
        layers.didDisappear("signIn")
        XCTAssertEqual(ids(layers), ["reader", "workspace"], "Closing the workspace comes back to the reader.")
        XCTAssertNil(layers.held)
        XCTAssertNil(layers.waiting)
    }

    func testWithNothingToWaitForItIsPresentedAtOnce() {
        var layers = Layers()
        layers.present(layer("reader", .cover))
        XCTAssertEqual(layers.presentWhenFree(layer("workspace", .cover)), .shown)
        XCTAssertEqual(ids(layers), ["reader", "workspace"])
        layers.present(layer("gate", .gate))
        XCTAssertEqual(layers.presentWhenFree(layer("sheet", .sheet)), .held, "A gate is answered first.")
        layers.dismiss(from: 2)
        layers.didDisappear("gate")
        XCTAssertEqual(ids(layers), ["reader", "workspace", "sheet"])
    }

    func testALinkIsNewerThanAScreenThatWaitsToGoOver() {
        var layers = Layers()
        layers.present(layer("reader", .cover))
        layers.present(layer("signIn", .formSheet, .routeAfter))
        layers.presentWhenFree(layer("workspace", .cover))
        XCTAssertEqual(layers.route(layer("newer", .cover)), .held)
        layers.dismiss(from: 1)
        XCTAssertEqual(ids(layers), ["newer"], "A link takes the place of everything, as ever.")

        layers = Layers()
        layers.present(layer("reader", .cover))
        layers.present(layer("signIn", .formSheet, .routeAfter))
        layers.presentWhenFree(layer("workspace", .cover))
        layers.dismiss(from: 1)
        XCTAssertEqual(layers.route(layer("newest", .cover)), .waiting)
        XCTAssertTrue(layers.entries.isEmpty, "The reader under the leaving sheet goes too.")
        layers.didDisappear("reader")
        XCTAssertEqual(ids(layers), ["newest"])
    }

    func testAGateInBetweenKeepsWhatWasUnderIt() {
        var layers = Layers()
        layers.present(layer("reader", .cover))
        layers.present(layer("signIn", .formSheet, .routeAfter))
        layers.presentWhenFree(layer("workspace", .cover))
        layers.dismiss(from: 1)
        XCTAssertEqual(layers.present(layer("gate", .gate)), .waiting)
        layers.didDisappear("signIn")
        XCTAssertEqual(ids(layers), ["reader", "gate"])
        layers.dismiss(from: 1)
        layers.didDisappear("gate")
        XCTAssertEqual(ids(layers), ["reader", "workspace"])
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

    func testAGateArrivingDuringAReplacementWaitsForTheOldRootAndHoldsTheNewScreen() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        layers.route(layer("reader", .cover))
        XCTAssertEqual(layers.present(layer("gate", .gate)), .waiting,
                       "The sheet is still leaving the root, so the gate's cover would be dropped there now.")
        XCTAssertTrue(layers.entries.isEmpty)
        XCTAssertEqual(layers.waiting?.entry.id, "gate")
        XCTAssertEqual(layers.held?.id, "reader", "The replacement's screen waits for the gate as a held link.")
        XCTAssertEqual(layers.route(layer("newer", .cover)), .held, "A waiting gate holds links too.")
        XCTAssertEqual(layers.held?.id, "newer")

        layers.didDisappear("account")
        XCTAssertEqual(ids(layers), ["gate"])
        XCTAssertNil(layers.waiting)
        XCTAssertEqual(layers.held?.id, "newer")
        layers.dismiss(from: 0)
        layers.didDisappear("gate")
        XCTAssertEqual(ids(layers), ["newer"])
    }

    func testGatesArrivingDuringAReplacementAreShownInOrder() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        layers.route(layer("reader", .cover))
        layers.present(layer("welcomeBack", .gate))
        XCTAssertEqual(layers.present(layer("code", .gate)), .waiting)
        XCTAssertEqual(layers.present(layer("sheet", .sheet)), .refused)
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["welcomeBack", "code"], "A gate can follow a gate, in the order they came.")
        XCTAssertEqual(layers.held?.id, "reader")
        layers.dismiss(from: 0)
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader"])
    }

    func testALinkWaitsForAModalShownOutsideTheStack() {
        var layers = Layers()
        layers.outsideModal("filesPicker", isShown: true)
        XCTAssertTrue(layers.holdsLinks)
        XCTAssertEqual(layers.route(layer("reader1", .cover)), .held)
        XCTAssertEqual(layers.route(layer("reader2", .cover)), .held)
        XCTAssertTrue(layers.entries.isEmpty, "Nothing is put where SwiftUI would drop it.")

        layers.outsideModal("other", isShown: false)
        XCTAssertEqual(layers.held?.id, "reader2", "A modal that was not shown changes nothing.")
        layers.outsideModal("filesPicker", isShown: false)
        XCTAssertNil(layers.held)
        XCTAssertTrue(layers.entries.isEmpty, "The picker is still leaving.")
        XCTAssertEqual(layers.waiting?.entry.id, "reader2")
        XCTAssertNil(layers.waiting?.after, "No view reports the picker leaving; the pause ends the wait.")
        layers.didDisappear("filesPicker")
        XCTAssertTrue(layers.entries.isEmpty)
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader2"])
    }

    func testAReplacementFinishingWhileAnOutsideModalIsUpWaitsAsTheLink() {
        var layers = Layers()
        layers.route(layer("account", .formSheet))
        layers.route(layer("reader", .cover))
        layers.outsideModal("filesPicker", isShown: true)
        layers.didDisappear("account")
        XCTAssertTrue(layers.entries.isEmpty)
        XCTAssertEqual(layers.held?.id, "reader")
        layers.outsideModal("filesPicker", isShown: false)
        layers.finishWaiting()
        XCTAssertEqual(ids(layers), ["reader"])
    }

    func testAnOutsideModalClosingUnderALayerThatHoldsLinksKeepsTheLinkHeld() {
        var layers = Layers()
        layers.present(layer("editor", .largeSheet, .hold))
        layers.outsideModal("filesPicker", isShown: true)
        layers.route(layer("reader", .cover))
        layers.outsideModal("filesPicker", isShown: false)
        XCTAssertEqual(layers.held?.id, "reader")
        XCTAssertEqual(ids(layers), ["editor"])
        layers.dismiss(from: 0)
        layers.didDisappear("editor")
        XCTAssertEqual(ids(layers), ["reader"])
    }
}
