import Foundation
import XCTest
@testable import ComicKit

/// The web views' navigation table (R77 (c), R91, app-map bugs 3 and 5): one row per case, frame kind, navigation type,
/// storefront and scheme.
final class StudioNavigationPolicyTests: XCTestCase {
    private enum Source {
        /// The main frame of a page on the comics site.
        case comicsMain
        /// A frame inside a comics page.
        case comicsFrame
        /// Turnstile's frame inside the sign-in page.
        case turnstileFrame
        /// The app's own load or a redirect of it: the main frame before any page, with an empty origin.
        case appLoad
        /// WebKit named no source frame.
        case none
    }

    private struct Row {
        let line: UInt
        let surface: StudioWebSurface
        let url: String
        let target: WebNavigationTarget
        let cause: WebNavigationCause
        let source: Source
        let storefront: String?
        let download: Bool
        let expected: StudioNavigationDecision
    }

    private static let comics = "https://comics.dreamstreamstudio.ai"
    private static let slug = "Ab3dEf6hIj9kLm2nP"
    private static let blob = "blob:https://comics.dreamstreamstudio.ai/9b2f"
    private static let picture = "data:image/png;base64,AAAA"

    private static func row(_ surface: StudioWebSurface, _ url: String, _ target: WebNavigationTarget,
                            _ cause: WebNavigationCause, from source: Source = .comicsMain, storefront: String? = nil,
                            download: Bool = false, _ expected: Expected, line: UInt = #line) -> Row {
        let decision: StudioNavigationDecision
        let parsed = URL(string: url)!
        switch expected {
        case .allow: decision = .allow
        case .cancel: decision = .cancel
        case .inPlace: decision = .loadInPlace(parsed)
        case .reader: decision = .openPublication(parsed)
        case .sheet: decision = .showInSafariSheet(parsed)
        case .outside: decision = .openOutside(parsed)
        case .download: decision = .download
        }
        return Row(line: line, surface: surface, url: url, target: target, cause: cause, source: source,
                   storefront: storefront, download: download, expected: decision)
    }

    private enum Expected { case allow, cancel, inPlace, reader, sheet, outside, download }

    private static let rows: [Row] = [
        // The Studio's main frame stays on the comics site.
        row(.studio, comics + "/", .mainFrame, .other, from: .appLoad, .allow),
        row(.studio, comics + "/?view=dashboard", .mainFrame, .other, from: .none, .allow),
        row(.studio, comics + "/auth/callback?token_hash=t&type=magiclink&next=%2F&sn=n", .mainFrame, .other, .allow),
        row(.studio, comics + "/?view=gallery", .mainFrame, .linkTap, .allow),
        row(.studio, comics + "/?view=studio", .mainFrame, .history, .allow),
        row(.studio, comics + "/", .mainFrame, .reload, from: .appLoad, .allow),
        // ... except a comic's reader and share links, which open the reader over the workspace.
        row(.studio, comics + "/c/\(slug)?p=2&lang=hi", .mainFrame, .linkTap, .reader),
        row(.studio, comics + "/share/token123", .mainFrame, .linkTap, .reader),
        row(.studio, comics + "/C/\(slug)", .mainFrame, .other, .reader),
        row(.studio, comics + "//c/\(slug)", .mainFrame, .linkTap, .reader),
        row(.studio, comics + "/c/\(slug)", .mainFrame, .linkTap, from: .comicsFrame, .cancel),
        row(.studio, comics + "/c/\(slug)", .mainFrame, .history, .cancel),
        // Other sites: an in-app Safari sheet, only for a tap in the comics page's main frame.
        row(.studio, "https://example.com/guide", .mainFrame, .linkTap, .sheet),
        row(.studio, "http://example.com/", .mainFrame, .linkTap, .sheet),
        row(.studio, "https://example.com/redirected", .mainFrame, .other, from: .appLoad, .cancel),
        row(.studio, "https://example.com/", .mainFrame, .linkTap, from: .comicsFrame, .cancel),
        row(.studio, "https://example.com/", .mainFrame, .linkTap, from: .turnstileFrame, .cancel),
        row(.studio, "https://example.com/", .mainFrame, .linkTap, from: .none, .cancel),
        row(.studio, "https://example.com/", .mainFrame, .history, .cancel),
        row(.studio, "https://example.com/", .mainFrame, .reload, .cancel),
        // ... never for a script (`location.replace`), a form or a redirect, which leave the page where it is ...
        row(.studio, "https://example.com/elsewhere", .mainFrame, .other, .cancel),
        row(.studio, "https://example.com/form", .mainFrame, .formSubmit, .cancel),
        // ... except the main site's pages the Studio opens by script, exactly as the web writes them.
        row(.studio, "https://dreamstreamstudio.ai/models", .mainFrame, .other, .sheet),
        row(.studio, "https://dreamstreamstudio.ai/?view=ventures", .mainFrame, .other, .sheet),
        row(.studio, "https://dreamstreamstudio.ai/?home=1#home-faq", .mainFrame, .other, .sheet),
        row(.studio, "https://dreamstreamstudio.ai/models", .mainFrame, .linkTap, .sheet),
        row(.studio, "https://dreamstreamstudio.ai/models?ref=x", .mainFrame, .other, .cancel),
        row(.studio, "https://dreamstreamstudio.ai/pricing", .mainFrame, .other, .cancel),
        row(.studio, "https://www.dreamstreamstudio.ai/models", .mainFrame, .other, .cancel),
        row(.studio, "https://dreamstreamstudio.ai/models", .mainFrame, .formSubmit, .cancel),
        row(.studio, "https://dreamstreamstudio.ai/models", .mainFrame, .other, from: .comicsFrame, .cancel),
        row(.publication, "https://dreamstreamstudio.ai/models", .mainFrame, .other, .cancel),
        // Look-alikes of the comics site are other sites.
        row(.studio, "http://comics.dreamstreamstudio.ai/", .mainFrame, .linkTap, .sheet),
        row(.studio, "https://comics.dreamstreamstudio.ai:8443/", .mainFrame, .linkTap, .sheet),
        row(.studio, "https://user@comics.dreamstreamstudio.ai/", .mainFrame, .linkTap, .sheet),
        row(.studio, "https://comics.dreamstreamstudio.ai.example.com/", .mainFrame, .linkTap, .sheet),
        // Top-up pages: Safari only from a new window (`target="_blank"`) on the United States storefront, silently
        // nothing anywhere else, and never from a main frame, whatever started it.
        row(.studio, "https://openrouter.ai/settings/credits", .newWindow, .linkTap, storefront: "USA", .outside),
        row(.studio, "https://openrouter.ai/settings/credits", .newWindow, .linkTap, storefront: "GBR", .cancel),
        row(.studio, "https://openrouter.ai/settings/credits", .newWindow, .linkTap, storefront: nil, .cancel),
        row(.studio, "https://openrouter.ai/settings/credits", .newWindow, .linkTap, from: .comicsFrame,
            storefront: "USA", .cancel),
        row(.studio, "https://checkout.stripe.com/c/pay/cs_test", .newWindow, .other, storefront: "usa", .outside),
        row(.studio, "https://platform.openai.com/settings/organization/billing/overview", .mainFrame, .linkTap,
            storefront: "USA", .cancel),
        row(.studio, "https://checkout.stripe.com/c/pay/cs_test", .mainFrame, .other, storefront: "USA", .cancel),
        row(.studio, "https://checkout.stripe.com/c/pay/cs_test", .mainFrame, .formSubmit, storefront: "USA", .cancel),
        row(.studio, "https://checkout.stripe.com/c/pay/cs_test", .mainFrame, .other, storefront: "IND", .cancel),
        row(.studio, "https://openrouter.ai/models", .newWindow, .linkTap, storefront: "GBR", .sheet),
        // Google sign-in never runs in a web view or a browser sheet.
        row(.studio, "https://accounts.google.com/o/oauth2/v2/auth?client_id=x", .mainFrame, .other, .cancel),
        row(.studio, "https://accounts.google.com/o/oauth2/v2/auth?client_id=x", .newWindow, .linkTap, .cancel),
        row(.studio, "https://accounts.google.com/", .mainFrame, .linkTap, .cancel),
        // Mail, Phone and Messages leave the app.
        row(.studio, "mailto:help@example.com?subject=Top-up", .mainFrame, .linkTap, .outside),
        row(.studio, "tel:+15555550100", .mainFrame, .linkTap, .outside),
        row(.studio, "sms:+15555550100", .mainFrame, .linkTap, .outside),
        row(.studio, "MAILTO:help@example.com", .newWindow, .other, .outside),
        row(.studio, "mailto:help@example.com", .mainFrame, .linkTap, from: .comicsFrame, .cancel),
        row(.studio, "mailto:help@example.com", .mainFrame, .other, .cancel),
        row(.studio, "tel:+15555550100", .mainFrame, .formSubmit, .cancel),
        // A file the Studio's own page asks to save: made in the page, or kept on the comics site.
        row(.studio, blob, .mainFrame, .linkTap, download: true, .download),
        row(.studio, blob, .mainFrame, .other, download: true, .download),
        row(.studio, blob, .newWindow, .linkTap, download: true, .download),
        row(.studio, "BLOB:HTTPS://Comics.DreamStreamStudio.ai/9b2f", .mainFrame, .linkTap, download: true, .download),
        row(.studio, picture, .mainFrame, .linkTap, download: true, .download),
        row(.studio, comics + "/files/page.png", .mainFrame, .linkTap, download: true, .download),
        // ... never for a frame, for another page, or for a file from elsewhere ...
        row(.studio, blob, .subframe, .linkTap, download: true, .cancel),
        row(.studio, blob, .mainFrame, .linkTap, from: .comicsFrame, download: true, .cancel),
        row(.studio, blob, .mainFrame, .linkTap, from: .turnstileFrame, download: true, .cancel),
        row(.studio, blob, .mainFrame, .linkTap, from: .none, download: true, .cancel),
        row(.studio, picture, .mainFrame, .linkTap, from: .comicsFrame, download: true, .cancel),
        row(.studio, picture, .subframe, .other, download: true, .cancel),
        row(.studio, comics + "/files/page.png", .mainFrame, .linkTap, from: .appLoad, download: true, .cancel),
        row(.studio, "blob:https://example.com/9b2f", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "blob:http://comics.dreamstreamstudio.ai/9b2f", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "blob:https://comics.dreamstreamstudio.ai:8443/9b2f", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "blob:https://comics.dreamstreamstudio.ai.example.com/9b2f", .mainFrame, .linkTap, download: true,
            .cancel),
        row(.studio, "blob:null/9b2f", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "https://example.com/page.png", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "http://comics.dreamstreamstudio.ai/files/page.png", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "https://openrouter.ai/settings/credits", .newWindow, .linkTap, storefront: "USA", download: true,
            .cancel),
        row(.studio, "file:///tmp/page.html", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "javascript:alert(1)", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "mailto:help@example.com", .mainFrame, .linkTap, download: true, .cancel),
        row(.studio, "about:blank", .mainFrame, .other, download: true, .cancel),
        // ... and none of them is a page to go to. Other schemes and blank pages are dropped too.
        row(.studio, blob, .mainFrame, .linkTap, .cancel),
        row(.studio, picture, .mainFrame, .linkTap, .cancel),
        row(.studio, blob, .newWindow, .linkTap, .cancel),
        row(.studio, "javascript:alert(1)", .mainFrame, .linkTap, .cancel),
        row(.studio, "itms-apps://apps.apple.com/app/id1", .mainFrame, .linkTap, .cancel),
        row(.studio, "file:///tmp/page.html", .mainFrame, .linkTap, .cancel),
        row(.studio, "about:blank", .mainFrame, .other, .cancel),
        row(.studio, "https:///nohost", .mainFrame, .linkTap, .cancel),
        // Frames inside a page: the comics site, Turnstile and blank frames only.
        row(.studio, comics + "/c/\(slug)/embed", .subframe, .other, .allow),
        row(.studio, "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2", .subframe,
            .other, .allow),
        row(.studio, "about:blank", .subframe, .other, .allow),
        row(.studio, "about:srcdoc", .subframe, .other, .allow),
        row(.studio, "https://www.youtube.com/embed/x", .subframe, .other, .cancel),
        row(.studio, "http://challenges.cloudflare.com/x", .subframe, .other, .cancel),
        row(.studio, "https://challenges.cloudflare.com:8443/x", .subframe, .other, .cancel),
        row(.studio, blob, .subframe, .other, .cancel),
        row(.studio, "https://openrouter.ai/settings/credits", .subframe, .other, storefront: "USA", .cancel),
        row(.studio, comics + "/", .subframe, .other, download: true, .cancel),
        // New windows never open: comics pages load in place, the rest is a link off the site.
        row(.studio, comics + "/?view=settings", .newWindow, .linkTap, .inPlace),
        row(.studio, comics + "/c/\(slug)", .newWindow, .linkTap, .reader),
        row(.studio, "https://example.com/guide", .newWindow, .linkTap, .sheet),
        row(.studio, "https://example.com/guide", .newWindow, .other, .sheet),
        row(.studio, "https://www.cloudflare.com/privacypolicy/", .newWindow, .linkTap, from: .turnstileFrame, .cancel),
        row(.studio, comics + "/", .newWindow, .linkTap, from: .comicsFrame, .cancel),
        row(.studio, "about:blank", .newWindow, .other, .cancel),
        // A publication (the reader's original layout) loads only the reader route.
        row(.publication, comics + "/c/\(slug)?p=2&lang=hi", .mainFrame, .other, from: .appLoad, .allow),
        row(.publication, comics + "/c/\(slug)/embed", .mainFrame, .other, from: .none, .allow),
        row(.publication, comics + "/c/Zz9yXx8wVv7uTt6sR/", .mainFrame, .linkTap, .allow),
        row(.publication, comics + "/c/short", .mainFrame, .linkTap, .cancel),
        row(.publication, comics + "/c/\(slug)/Bad_Segment", .mainFrame, .linkTap, .cancel),
        row(.publication, comics + "/", .mainFrame, .linkTap, .cancel),
        row(.publication, comics + "/?view=dashboard", .mainFrame, .other, .cancel),
        row(.publication, comics + "/share/token123", .mainFrame, .linkTap, .cancel),
        row(.publication, "https://example.com/", .mainFrame, .linkTap, .sheet),
        row(.publication, "https://example.com/", .mainFrame, .other, .cancel),
        row(.publication, "https://example.com/", .mainFrame, .formSubmit, .cancel),
        row(.publication, "mailto:help@example.com", .mainFrame, .linkTap, .outside),
        row(.publication, "mailto:help@example.com", .mainFrame, .other, .cancel),
        row(.publication, "https://buy.stripe.com/x", .mainFrame, .linkTap, storefront: "USA", .cancel),
        row(.publication, "https://buy.stripe.com/x", .mainFrame, .linkTap, storefront: "CAN", .cancel),
        row(.publication, comics + "/c/Zz9yXx8wVv7uTt6sR", .newWindow, .linkTap, .inPlace),
        row(.publication, comics + "/", .newWindow, .linkTap, .cancel),
        row(.publication, "https://example.com/", .newWindow, .linkTap, .sheet),
        row(.publication, comics + "/c/\(slug)/embed", .subframe, .other, .allow),
        row(.publication, "https://example.com/", .subframe, .other, .cancel),
        // It gives no files: only the Studio's page does.
        row(.publication, blob, .mainFrame, .linkTap, download: true, .cancel),
        row(.publication, picture, .mainFrame, .linkTap, download: true, .cancel),
        row(.publication, comics + "/c/\(slug)", .mainFrame, .linkTap, download: true, .cancel),
        row(.publication, blob, .subframe, .linkTap, download: true, .cancel)
    ]

    func testEveryRowOfTheNavigationTable() {
        XCTAssertGreaterThanOrEqual(Self.rows.count, 45)
        for row in Self.rows {
            let request = WebNavigationRequest(url: URL(string: row.url)!, target: row.target, cause: row.cause,
                                               sourceIsMainFrame: Self.isMainFrame(row.source),
                                               sourceOrigin: Self.origin(row.source), isDownload: row.download)
            let decision = StudioNavigationPolicy.decide(request, surface: row.surface, storefront: row.storefront)
            XCTAssertEqual(decision, row.expected, "\(row.surface) \(row.target) \(row.cause) \(row.url)",
                           line: row.line)
        }
    }

    /// What answers a download is looked at again: an address on the comics site can lead on to another site.
    func testADownloadIsKeptOnlyWhenTheStudiosOwnFileAnswers() {
        func keeps(_ url: String?, _ status: Int?) -> Bool {
            StudioNavigationPolicy.isStudioFile(answeredFrom: url.flatMap { URL(string: $0) }, status: status)
        }
        XCTAssertTrue(keeps(Self.blob, nil))
        XCTAssertTrue(keeps(Self.blob, 200))
        XCTAssertTrue(keeps(Self.picture, nil))
        XCTAssertTrue(keeps(nil, nil), "WebKit names no address for a file made in the page.")
        XCTAssertTrue(keeps(Self.comics + "/files/page.png", 200))
        XCTAssertTrue(keeps(Self.comics + "/files/page.png", 206))
        XCTAssertFalse(keeps(Self.comics + "/files/page.png", 404), "An error page is not the file.")
        XCTAssertFalse(keeps(Self.comics + "/files/page.png", 503))
        XCTAssertFalse(keeps("https://example.com/page.png", 200))
        XCTAssertFalse(keeps(nil, 200))
    }

    func testOnlyTopUpPagesInANewWindowAskForTheStorefront() {
        func asks(_ url: String, _ target: WebNavigationTarget) -> Bool {
            StudioNavigationPolicy.needsStorefront(WebNavigationRequest(
                url: URL(string: url)!, target: target, cause: .linkTap, sourceIsMainFrame: true,
                sourceOrigin: Self.origin(.comicsMain)))
        }
        XCTAssertTrue(asks("https://openrouter.ai/settings/credits", .newWindow))
        XCTAssertTrue(asks("https://billing.stripe.com/p/session", .newWindow))
        XCTAssertFalse(asks("https://openrouter.ai/settings/credits", .mainFrame))
        XCTAssertFalse(asks("https://billing.stripe.com/p/session", .subframe))
        for url in [Self.comics + "/", "https://example.com/", "mailto:a@example.com", "https://openrouter.ai/models"] {
            XCTAssertFalse(asks(url, .newWindow), url)
        }
    }

    /// A top-up page never leaves the app from a main frame, whatever started it and whatever the storefront.
    func testATopUpPageNeverLeavesFromAMainFrame() {
        let causes: [WebNavigationCause] = [.linkTap, .formSubmit, .history, .reload, .other]
        for surface in [StudioWebSurface.studio, .publication] {
            for cause in causes {
                for storefront in ["USA", "GBR", nil] as [String?] {
                    let request = WebNavigationRequest(url: URL(string: "https://checkout.stripe.com/c/pay/x")!,
                                                       target: .mainFrame, cause: cause, sourceIsMainFrame: true,
                                                       sourceOrigin: Self.origin(.comicsMain))
                    XCTAssertEqual(StudioNavigationPolicy.decide(request, surface: surface, storefront: storefront),
                                   .cancel, "\(surface) \(cause) \(storefront ?? "none")")
                }
            }
        }
    }

    func testPanelsShowOnlyForTheComicsMainFrame() {
        let comicsOrigin = WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 0)
        XCTAssertTrue(StudioNavigationPolicy.showsPanels(frameIsMain: true, origin: comicsOrigin))
        XCTAssertFalse(StudioNavigationPolicy.showsPanels(frameIsMain: false, origin: comicsOrigin))
        XCTAssertFalse(StudioNavigationPolicy.showsPanels(
            frameIsMain: true, origin: WebFrameOrigin(scheme: "https", host: "challenges.cloudflare.com", port: 0)))
        XCTAssertFalse(StudioNavigationPolicy.showsPanels(
            frameIsMain: true, origin: WebFrameOrigin(scheme: "", host: "", port: 0)))
    }

    func testCaptureIsGrantedOnlyToTheStudioMainFrameAfterTheSystemSaysYes() {
        let comicsOrigin = WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 0)
        func decide(_ access: WebCaptureAccess, surface: StudioWebSurface = .studio, main: Bool = true,
                    origin: WebFrameOrigin? = nil) -> WebCaptureDecision {
            StudioNavigationPolicy.capture(surface: surface, frameIsMain: main, origin: origin ?? comicsOrigin,
                                           access: access)
        }
        XCTAssertEqual(decide(.granted), .grant)
        XCTAssertEqual(decide(.notDetermined), .askSystem)
        XCTAssertEqual(decide(.denied), .deny)
        XCTAssertEqual(decide(.granted, main: false), .deny)
        XCTAssertEqual(decide(.granted, surface: .publication), .deny)
        XCTAssertEqual(decide(.notDetermined, surface: .publication), .deny)
        XCTAssertEqual(decide(.granted, origin: WebFrameOrigin(scheme: "https", host: "challenges.cloudflare.com", port: 0)),
                       .deny)
        XCTAssertEqual(decide(.granted, origin: WebFrameOrigin(scheme: "http", host: "comics.dreamstreamstudio.ai", port: 0)),
                       .deny)
        XCTAssertEqual(decide(.granted,
                              origin: WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 8443)),
                       .deny)
        XCTAssertEqual(decide(.granted,
                              origin: WebFrameOrigin(scheme: "HTTPS", host: "Comics.DreamStreamStudio.ai", port: 443)),
                       .grant)
    }

    func testCameraAndMicrophoneTogetherNeedBoth() {
        XCTAssertEqual(WebCaptureAccess.combined([.granted, .granted]), .granted)
        XCTAssertEqual(WebCaptureAccess.combined([.granted, .notDetermined]), .notDetermined)
        XCTAssertEqual(WebCaptureAccess.combined([.notDetermined, .denied]), .denied)
        XCTAssertEqual(WebCaptureAccess.combined([.granted]), .granted)
        XCTAssertEqual(WebCaptureAccess.combined([]), .denied)
    }

    func testFirstPartyNeedsTheMainFrameOfTheComicsOrigin() {
        let url = URL(string: "https://example.com/")!
        let comicsOrigin = WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 0)
        XCTAssertTrue(WebNavigationRequest(url: url, target: .mainFrame, cause: .linkTap, sourceIsMainFrame: true,
                                           sourceOrigin: comicsOrigin).isFromFirstPartyMainFrame)
        XCTAssertFalse(WebNavigationRequest(url: url, target: .mainFrame, cause: .linkTap, sourceIsMainFrame: false,
                                            sourceOrigin: comicsOrigin).isFromFirstPartyMainFrame)
        XCTAssertFalse(WebNavigationRequest(url: url, target: .mainFrame, cause: .linkTap, sourceIsMainFrame: true,
                                            sourceOrigin: nil).isFromFirstPartyMainFrame)
    }

    private static func isMainFrame(_ source: Source) -> Bool {
        switch source {
        case .comicsMain, .appLoad: return true
        case .comicsFrame, .turnstileFrame, .none: return false
        }
    }

    private static func origin(_ source: Source) -> WebFrameOrigin? {
        switch source {
        case .comicsMain, .comicsFrame: return WebFrameOrigin(scheme: "https", host: "comics.dreamstreamstudio.ai", port: 0)
        case .turnstileFrame: return WebFrameOrigin(scheme: "https", host: "challenges.cloudflare.com", port: 0)
        case .appLoad: return WebFrameOrigin(scheme: "", host: "", port: 0)
        case .none: return nil
        }
    }
}
