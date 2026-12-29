import Foundation
import XCTest
@testable import ComicKit

final class CoreValuesTests: XCTestCase {
    func testAPackageBuildIsUnsignedAndHasNoPrototype() {
        XCTAssertEqual(AppCapabilities.current, AppCapabilities(isSigned: false, hasPrototype: false))
        XCTAssertFalse(AppCapabilities.current.canCreateOnDevice)
    }

    func testASignedFeatureNeedsBothTheSignedBuildAndItsServer() {
        for feature in AppCapabilities.SignedFeature.allCases {
            for signed in [false, true] {
                for ready in [false, true] {
                    let build = AppCapabilities(isSigned: signed, hasPrototype: false)
                    XCTAssertEqual(build.isAvailable(feature, serverReady: ready), signed && ready, "\(feature)")
                }
            }
        }
        XCTAssertTrue(AppCapabilities(isSigned: false, hasPrototype: true).canCreateOnDevice)
    }

    func testStorefrontCodes() {
        XCTAssertEqual(StorefrontCode.parse("USA"), "USA")
        XCTAssertEqual(StorefrontCode.parse(" usa\n"), "USA")
        XCTAssertEqual(StorefrontCode.parse("GBR"), "GBR")
        for bad in [nil, "", "none", "US", "USAA", "U1A", "ÜSA"] {
            XCTAssertNil(StorefrontCode.parse(bad), String(describing: bad))
        }
        XCTAssertTrue(StorefrontCode.isUnitedStates("USA"))
        XCTAssertTrue(StorefrontCode.isUnitedStates("usa"))
        XCTAssertFalse(StorefrontCode.isUnitedStates("CAN"))
        XCTAssertFalse(StorefrontCode.isUnitedStates(nil), "an unknown storefront is not the United States")
    }

    func testEachHapticKindHasItsMomentsAndThereIsNoWarning() {
        XCTAssertEqual(HapticKind.allCases.map(\.rawValue), ["selection", "lightImpact", "success", "error"])
        let byKind = Dictionary(grouping: HapticMoment.allCases, by: \.kind)
        XCTAssertEqual(Set(byKind.keys), Set(HapticKind.allCases), "every kind is used")
        XCTAssertEqual(byKind[.selection], [.editionChosen, .pageChosen, .filterChosen])
        XCTAssertEqual(byKind[.lightImpact], [.liked, .foldTurnCompleted, .paperTurnCommitted, .dictationBegan])
        XCTAssertEqual(byKind[.success], [.signedIn, .runAccepted, .purchaseLanded, .accountKept])
        XCTAssertEqual(byKind[.error], [.failureShown])
    }
}
