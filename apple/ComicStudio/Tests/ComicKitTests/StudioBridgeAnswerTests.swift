import XCTest
@testable import ComicKit

final class StudioBridgeAnswerTests: XCTestCase {
    private let everything = StudioBridgeHello(version: 2, actions: Set(StudioBridgeAction.allCases))

    // MARK: Who may ask

    func testOnlyTheMainFrameOfAStudioPageIsHeard() {
        let comics = WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 0)
        func accepts(_ page: String?, main: Bool = true, origin: WebFrameOrigin? = nil) -> Bool {
            StudioBridgeTrust.accepts(frameIsMain: main, origin: origin ?? comics, page: page.flatMap(URL.init(string:)))
        }
        XCTAssertTrue(accepts("https://comics.dreamstreamstudio.ai/"))
        XCTAssertTrue(accepts("https://comics.dreamstreamstudio.ai/?view=dashboard"))
        XCTAssertTrue(accepts("https://comics.dreamstreamstudio.ai/auth/callback"))
        XCTAssertFalse(accepts("https://comics.dreamstreamstudio.ai/", main: false))
        XCTAssertFalse(accepts(nil))
        for page in ["https://comics.dreamstreamstudio.ai/c/harbor-lantern", "https://comics.dreamstreamstudio.ai/C/x",
                     "https://comics.dreamstreamstudio.ai/x/../c/harbor", "https://comics.dreamstreamstudio.ai/c",
                     "https://comics.dreamstreamstudio.ai/share/abc", "https://comics.dreamstreamstudio.ai/%63/x",
                     "https://dreamstreamstudio.ai/", "https://example.com/", "about:blank"] {
            XCTAssertFalse(accepts(page), page)
        }
        for origin in [WebFrameOrigin(scheme: "http", host: "comics.dreamstreamstudio.ai", port: 0),
                       WebFrameOrigin(scheme: "https", host: "example.com", port: 0),
                       WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 8443)] {
            XCTAssertFalse(accepts("https://comics.dreamstreamstudio.ai/", origin: origin))
        }
    }

    // MARK: One answer each

    func testAnAnswerCarriesTheEnvelope() {
        let answer = StudioBridgeAnswer(.success, fields: ["url": .string("x"), "id": .string("other"), "v": .number(9)])
        let wire = answer.wire(id: "r7")
        XCTAssertEqual(wire["v"] as? Int, 1)
        XCTAssertEqual(wire["id"] as? String, "r7")
        XCTAssertEqual(wire["status"] as? String, "success")
        XCTAssertEqual(wire["url"] as? String, "x")
        XCTAssertEqual(StudioBridgeAnswer.cancelled.wire(id: "r8")["status"] as? String, "cancelled")
        XCTAssertEqual(StudioBridgeAnswer.unavailable.wire(id: "r8")["status"] as? String, "unavailable")
        XCTAssertEqual(StudioBridgeAnswer.denied.wire(id: "r8")["status"] as? String, "denied")
    }

    func testAnIdIsTakenOnce() {
        var requests = StudioBridgeRequests()
        XCTAssertTrue(requests.begin("r1"))
        XCTAssertFalse(requests.begin("r1"))
        requests.end("r1")
        XCTAssertFalse(requests.begin("r1"), "An answered id does not come back.")
        for index in 0..<StudioBridgeRequests.most { XCTAssertTrue(requests.begin("n\(index)")) }
        XCTAssertFalse(requests.begin("one-too-many"))
        requests.end("n0")
        XCTAssertTrue(requests.begin("next"))
    }

    // MARK: What this build offers

    func testABareBuildOffersWhatNeedsNoAccount() {
        let agreement = StudioBridgeBuild().agree(with: everything)
        XCTAssertEqual(agreement.version, 2)
        XCTAssertEqual(Set(agreement.actions), [.hello, .context, .pickMedia, .requestMic, .playHaptic, .share, .leave,
                                                .navState, .runState, .dictate, .acknowledgeMedia])
    }

    func testTheAccountAddsItsOwn() {
        var build = StudioBridgeBuild(signsIn: true)
        XCTAssertFalse(build.agree(with: everything).offers(.signIn), "Signing in is no use without the hand-off.")
        build.handsOffSignIn = true
        build.opensAccount = true
        let agreement = build.agree(with: everything)
        for action in [StudioBridgeAction.signIn, .handoff, .account] { XCTAssertTrue(agreement.offers(action)) }
        XCTAssertFalse(agreement.offers(.askToNotify), "It has nothing behind it yet.")
        XCTAssertFalse(agreement.offers(.openReader))
        build.opensReader = true
        XCTAssertTrue(build.agree(with: everything).offers(.openReader))
    }

    func testAnOlderPageGetsOnlyVersionOne() throws {
        let hello = StudioBridgeHello(version: 1, actions: Set(StudioBridgeAction.allCases))
        let agreement = StudioBridgeBuild(handsOffSignIn: true, signsIn: true, opensAccount: true).agree(with: hello)
        XCTAssertEqual(agreement.version, 1)
        XCTAssertTrue(agreement.actions.allSatisfy { $0.version == 1 })
        XCTAssertEqual(agreement.actions.count, 7)
        let answer = agreement.answer(pendingMedia: 3)
        XCTAssertNil(answer.fields["pendingMedia"])
    }

    func testANewerPageIsAnsweredWithOurVersionAndOnlyWhatItKnows() {
        let agreement = StudioBridgeBuild().agree(with: StudioBridgeHello(version: 5, actions: [.hello, .leave]))
        XCTAssertEqual(agreement, StudioBridgeAgreement(version: 2, actions: [.hello, .leave]))
        let answer = StudioBridgeBuild().agree(with: everything).answer(pendingMedia: 3)
        XCTAssertEqual(answer.fields["version"], .number(2))
        XCTAssertEqual(answer.fields["pendingMedia"], .number(3))
    }

    func testNothingComesUpForAStudioThatIsClosed() {
        for action in [StudioBridgeAction.signIn, .pickMedia, .share, .account, .openReader, .requestMic, .dictate] {
            XCTAssertTrue(action.needsWorkspace, "\(action) shows something of the app's.")
        }
        for action in [StudioBridgeAction.hello, .context, .handoff, .navState, .runState, .acknowledgeMedia] {
            XCTAssertFalse(action.needsWorkspace, "\(action) goes on out of sight.")
        }
    }

    func testOnlyChosenPhotosOutliveTheWorkspace() {
        XCTAssertEqual(StudioBridgeAction.allCases.filter(\.outlivesWorkspace), [.pickMedia])
    }

    // MARK: Dictation

    func testWhatATakeOfDictationAnswers() {
        XCTAssertEqual(StudioBridgeAnswer.dictation(.words("A fox")),
                       StudioBridgeAnswer(.success, fields: ["text": .string("A fox")]))
        XCTAssertEqual(StudioBridgeAnswer.dictation(.nothingHeard),
                       StudioBridgeAnswer(.success, fields: ["text": .string("")]),
                       "The page says that it did not catch anything.")
        XCTAssertEqual(StudioBridgeAnswer.dictation(.cancelled), .cancelled)
        XCTAssertEqual(StudioBridgeAnswer.dictation(.denied), .denied)
        XCTAssertEqual(StudioBridgeAnswer.dictation(.unavailable), .unavailable)
    }

    // MARK: The context

    func testBuyingOnTheWebIsForTheUnitedStatesOnly() {
        let american = StudioContext(storefront: "USA", textScale: 1).fields(version: 2)
        XCTAssertEqual(american["buyOnWeb"], .bool(true))
        XCTAssertEqual(american["canBuyLink"], .bool(true))
        XCTAssertEqual(american["storefront"], .string("USA"))
        XCTAssertEqual(american["surface"], .string("studio"))
        XCTAssertEqual(american["embedded"], .bool(true))
        XCTAssertEqual(american["dictation"], .string("native"), "never the page's own speech model")
        for storefront in ["GBR", nil, "none"] as [String?] {
            let fields = StudioContext(storefront: storefront, textScale: 1).fields(version: 2)
            XCTAssertEqual(fields["buyOnWeb"], .bool(false))
            XCTAssertEqual(fields["canBuyLink"], .bool(false))
        }
        XCTAssertEqual(StudioContext(storefront: nil, textScale: 1).fields(version: 2)["storefront"], .null)
        XCTAssertEqual(StudioContext(storefront: "USA", textScale: 2).fields(version: 1),
                       ["surface": .string("studio"), "buyOnWeb": .bool(true)])
    }

    func testTextScaleStaysInsideWhatTheStudioReads() {
        XCTAssertEqual(StudioTextScale.scale(for: "UICTContentSizeCategoryL"), 1)
        XCTAssertEqual(StudioTextScale.scale(for: "UICTContentSizeCategoryXS"), 0.82)
        XCTAssertEqual(StudioTextScale.scale(for: "UICTContentSizeCategoryAccessibilityXXXL"), 3.12)
        XCTAssertEqual(StudioTextScale.scale(for: "something else"), 1)
    }

    func testTheAppsOwnMessages() {
        let mute = StudioAppMessage.muteAlerts(true)
        XCTAssertEqual(mute["type"] as? String, "alerts.mute")
        XCTAssertEqual(mute["v"] as? Int, 1)
        XCTAssertEqual(mute["muted"] as? Bool, true)
        XCTAssertNil(mute["id"])
        let context = StudioAppMessage.context(StudioContext(storefront: "USA", textScale: 1.5))
        XCTAssertEqual(context["type"] as? String, "app.context")
        XCTAssertEqual(context["textScale"] as? Double, 1.5)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(context))
    }

    // MARK: Signing in

    func testOnlyTheStudiosOwnCallbackIsHandedOver() throws {
        let nonce = "3f1c2b7a-90de-4c55-8a11-5b6c7d8e9f00"
        let request = StudioHandoffRequest(nonce: nonce, path: "/")
        let base = "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=abc&type=magiclink&sn="
        XCTAssertTrue(StudioHandoffRules.accepts(try XCTUnwrap(URL(string: base + nonce)), for: request))
        for address in [base + "another-nonce-of-the-same-kind", base + nonce + "&sn=" + nonce, base + nonce + "#x",
                        "http://comics.dreamstreamstudio.ai/auth/callback?token_hash=abc&type=magiclink&sn=" + nonce,
                        "https://example.com/auth/callback?token_hash=abc&type=magiclink&sn=" + nonce,
                        "https://comics.dreamstreamstudio.ai/?token_hash=abc&type=magiclink&sn=" + nonce,
                        "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=&type=magiclink&sn=" + nonce,
                        "https://comics.dreamstreamstudio.ai/auth/callback?token_hash=abc&type=recovery&sn=" + nonce] {
            XCTAssertFalse(StudioHandoffRules.accepts(try XCTUnwrap(URL(string: address)), for: request), address)
        }
    }
}
