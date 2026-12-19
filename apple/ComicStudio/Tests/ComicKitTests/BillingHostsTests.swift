import Foundation
import XCTest
@testable import ComicKit

final class BillingHostsTests: XCTestCase {
    private func billing(_ url: String) -> Bool {
        BillingHosts.contains(URL(string: url)!)
    }

    func testEveryProviderFundingPageAndStripe() {
        for (host, path) in BillingHosts.fundingPages {
            XCTAssertTrue(billing("https://\(host)\(path)"), host)
        }
        XCTAssertTrue(billing("https://platform.openai.com/settings/organization/billing/overview"))
        XCTAssertTrue(billing("https://openrouter.ai/settings/credits/"))
        XCTAssertTrue(billing("https://openrouter.ai/settings/credits?amount=10"))
        XCTAssertTrue(billing("https://console.x.ai"))
        XCTAssertTrue(billing("https://checkout.stripe.com/c/pay/cs_test#fragment"))
        XCTAssertTrue(billing("https://billing.stripe.com/p/session/x"))
        XCTAssertTrue(billing("https://buy.stripe.com/"))
    }

    func testSpellingsOfTheSamePageStillCount() {
        XCTAssertTrue(billing("https://OpenRouter.AI/Settings/Credits"))
        XCTAssertTrue(billing("https://openrouter.ai./settings/credits"))
        XCTAssertTrue(billing("https://checkout.stripe.com./x"))
        XCTAssertTrue(billing("https://openrouter.ai//settings//credits"))
        XCTAssertTrue(billing("https://openrouter.ai/settings/%63redits"))
        XCTAssertTrue(billing("https://openrouter.ai/x/../settings/./credits"))
        XCTAssertTrue(billing("http://openrouter.ai/settings/credits"))
        XCTAssertTrue(billing("https://openrouter.ai:8443/settings/credits"))
        XCTAssertTrue(billing("https://someone@checkout.stripe.com/x"))
    }

    func testOtherPagesOnTheSameHostsStayOrdinaryLinks() {
        XCTAssertFalse(billing("https://openrouter.ai/models"))
        XCTAssertFalse(billing("https://openrouter.ai/settings"))
        XCTAssertFalse(billing("https://openrouter.ai/settings/creditsx"))
        XCTAssertFalse(billing("https://openrouter.ai/keys"))
        XCTAssertFalse(billing("https://platform.openai.com/api-keys"))
        XCTAssertFalse(billing("https://console.x.ai/team"))
        XCTAssertFalse(billing("https://stripe.com/pricing"))
        XCTAssertFalse(billing("https://docs.anthropic.com/en/docs/about-claude/models"))
    }

    func testOtherHostsAndSchemesAreNotBilling() {
        XCTAssertFalse(billing("https://example.com/settings/credits"))
        XCTAssertFalse(billing("https://openrouter.ai.example.com/settings/credits"))
        XCTAssertFalse(billing("https://checkout.stripe.com.example.com/x"))
        XCTAssertFalse(billing("ftp://openrouter.ai/settings/credits"))
        XCTAssertFalse(billing("mailto:billing@stripe.com"))
        XCTAssertFalse(billing("https://comics.dreamstreamstudio.ai/?view=settings"))
    }
}
