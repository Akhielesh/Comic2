import Foundation

/// Which web view asks (D8).
public enum StudioWebSurface: Sendable, Equatable {
    /// The first-party Studio and its dashboard, signed in with the persistent website data.
    case studio
    /// A comic's public reader in its original layout: no website data kept, and only `/c/<slug>` pages (app-map bug 5).
    case publication
}

/// The frame a navigation would load into.
public enum WebNavigationTarget: Sendable, Equatable {
    case mainFrame
    case subframe
    /// A new window: `target="_blank"` or `window.open` (WebKit's `targetFrame` is nil). The app's web views never open
    /// one; each is answered in place, in a sheet or outside the app.
    case newWindow
}

/// How a navigation started (WebKit's `WKNavigationType`).
public enum WebNavigationCause: Sendable, Equatable {
    /// The person tapped a link.
    case linkTap
    /// A form was submitted (or resubmitted).
    case formSubmit
    /// Back or forward in the page's history.
    case history
    case reload
    /// Anything else: the page's scripts (`location.assign`, `window.open`), redirects, the app's own loads.
    case other
}

/// A frame's security origin (WebKit's `WKSecurityOrigin`).
public struct WebFrameOrigin: Sendable, Equatable {
    public var scheme: String
    public var host: String
    /// 0 for the scheme's default port, as WebKit reports it.
    public var port: Int

    public init(scheme: String, host: String, port: Int) {
        self.scheme = scheme
        self.host = host
        self.port = port
    }

    /// The comics site over HTTPS on its default port: the Studio's own pages and the public reader's.
    public var isFirstParty: Bool {
        scheme.lowercased() == "https" && host.lowercased() == DreamStreamHosts.comicsHost && (port == 0 || port == 443)
    }
}

/// One navigation a web view asks about, as the rules need it.
public struct WebNavigationRequest: Sendable, Equatable {
    public var url: URL
    public var target: WebNavigationTarget
    public var cause: WebNavigationCause
    /// Whether the frame that started it is a main frame. False when WebKit names no source frame.
    public var sourceIsMainFrame: Bool
    /// That frame's origin; nil when WebKit names no source frame.
    public var sourceOrigin: WebFrameOrigin?
    /// The page asked for a download (`<a download>`).
    public var isDownload: Bool

    public init(url: URL, target: WebNavigationTarget, cause: WebNavigationCause, sourceIsMainFrame: Bool,
                sourceOrigin: WebFrameOrigin?, isDownload: Bool = false) {
        self.url = url
        self.target = target
        self.cause = cause
        self.sourceIsMainFrame = sourceIsMainFrame
        self.sourceOrigin = sourceOrigin
        self.isDownload = isDownload
    }

    /// Only the main frame of a page on the comics site may send the person anywhere else.
    public var isFromFirstPartyMainFrame: Bool {
        sourceIsMainFrame && (sourceOrigin?.isFirstParty ?? false)
    }
}

/// What the web view does with a navigation. Every answer but `allow` and `download` cancels WebKit's own navigation.
public enum StudioNavigationDecision: Sendable, Equatable {
    /// Load it where WebKit would.
    case allow
    /// Drop it without a word: no alert and no "Open …?" confirmation (R91).
    case cancel
    /// Load it in this view's main frame instead of a new window (a comics page opened with `target="_blank"`).
    case loadInPlace(URL)
    /// A comic's reader or share link from the Studio: the workspace's `onOpenPublication` (the native reader; an in-app
    /// Safari sheet for a link it does not take).
    case openPublication(URL)
    /// Another site, in an in-app Safari sheet (`Platform/SafariSheet`).
    case showInSafariSheet(URL)
    /// Out of the app: a top-up page opened in a new window to Safari (United States storefront only), `mailto:` to Mail,
    /// `tel:` and `sms:`.
    case openOutside(URL)
    /// Save it and hand it to the person in the system's share sheet (`Workspace/StudioDownloads`).
    case download
}

/// The navigation rules of the app's web views (R77 (c), R91, app-map bugs 3 and 5), as a pure table so every case is
/// tested on Linux. In words:
///
/// - **Frames inside a page** load only the comics site, Turnstile, `about:blank` and `about:srcdoc`.
/// - **The Studio's main frame** stays on the comics site, except `/c/` and `/share/` links, which open the comic's
///   reader (`openPublication`).
/// - **A publication's main frame** loads only the reader route `/c/<slug>`; nothing else on the comics site (it must not
///   reach the Studio).
/// - **A new window** is never opened: a comics page loads in place, a comic opens its reader, and the rest is treated as
///   a link off the site.
/// - **Off the site**, only the main frame of a comics page may send the person: another site opens in an in-app Safari
///   sheet; `mailto:`, `tel:` and `sms:` leave the app. A navigation of that main frame itself leaves only with a tap: a
///   script (`location.replace`), a form or a redirect stays put, except for the few main-site pages the Studio opens by
///   script (`WebLink.mainSitePagesOpenedByScript`), which open in the sheet.
/// - **A top-up page** opens Safari only from a new window (`target="_blank"`, as the studio's top-up links open) and
///   only on the United States storefront; in a main frame, and anywhere else, it is cancelled silently.
/// - Google's account pages, `blob:`, `data:`, other schemes and history or reload steps are cancelled.
/// - **A download** (`<a download>`) is saved only for the main frame of the Studio's own page, and only a file of the
///   Studio's own: one made in the page (`blob:`, `data:`) or one on the comics site (`isStudioFile`). Every other one is
///   cancelled.
public enum StudioNavigationPolicy {
    /// Whether `decide` needs the storefront for this navigation: a top-up page in a new window, the only one that can
    /// reach Safari. Ask StoreKit only then.
    public static func needsStorefront(_ request: WebNavigationRequest) -> Bool {
        request.target == .newWindow && WebLink(request.url).kind == .billing
    }

    /// The decision for one navigation. `storefront` is the App Store storefront's alpha-3 code ("USA"), or nil when
    /// there is none or it was not needed.
    public static func decide(_ request: WebNavigationRequest, surface: StudioWebSurface,
                              storefront: String?) -> StudioNavigationDecision {
        if request.isDownload {
            let isTheStudios = surface == .studio && request.isFromFirstPartyMainFrame && request.target != .subframe
            return isTheStudios && isStudioFile(request.url) ? .download : .cancel
        }
        let link = WebLink(request.url)
        switch request.target {
        case .subframe:
            switch link.kind {
            case .comicsPage, .publishedComic, .sharedComic, .turnstile, .blankFrame: return .allow
            default: return .cancel
            }
        case .mainFrame:
            switch (surface, link.kind) {
            case (.studio, .comicsPage): return .allow
            case (.publication, .publishedComic) where link.isReaderRoute: return .allow
            default: break
            }
            guard request.isFromFirstPartyMainFrame, request.cause != .history, request.cause != .reload else {
                return .cancel
            }
            if surface == .studio && (link.kind == .publishedComic || link.kind == .sharedComic) {
                return .openPublication(link.url)
            }
            // Leaving the page from its main frame takes a tap, and a top-up page never leaves from there (R77 (c)).
            if link.kind == .billing { return .cancel }
            if request.cause == .linkTap { return offSite(link, storefront: storefront) }
            if surface == .studio && request.cause == .other && WebLink.isMainSitePageOpenedByScript(link.url) {
                return .showInSafariSheet(link.url)
            }
            return .cancel
        case .newWindow:
            guard request.isFromFirstPartyMainFrame else { return .cancel }
            switch (surface, link.kind) {
            case (.studio, .comicsPage): return .loadInPlace(link.url)
            case (.studio, .publishedComic), (.studio, .sharedComic): return .openPublication(link.url)
            case (.publication, .publishedComic) where link.isReaderRoute: return .loadInPlace(link.url)
            default: return offSite(link, storefront: storefront)
            }
        }
    }

    /// A link off the page the web view may show. A top-up page gets here only from a new window.
    private static func offSite(_ link: WebLink, storefront: String?) -> StudioNavigationDecision {
        switch link.kind {
        case .billing: return StorefrontCode.isUnitedStates(storefront) ? .openOutside(link.url) : .cancel
        case .otherWeb: return .showInSafariSheet(link.url)
        case .mail, .phone, .textMessage: return .openOutside(link.url)
        case .comicsPage, .publishedComic, .sharedComic, .turnstile, .googleAccounts, .blankFrame, .inlineData,
             .unsupported:
            return .cancel
        }
    }

    /// A file of the Studio's own: made in its page, which `blob:` addresses name in front, or kept on the comics site.
    public static func isStudioFile(_ url: URL) -> Bool {
        switch url.scheme?.lowercased() {
        case "data":
            return true
        case "blob":
            return URL(string: String(url.absoluteString.dropFirst("blob:".count))).map(WebLink.isComicsSite) ?? false
        default:
            return WebLink.isComicsSite(url)
        }
    }

    /// Whether what answers a download is the file that was asked for. An address on the comics site can lead on to
    /// another site, or have only an error page to give. `status` is nil where there is none, as for `blob:` and `data:`.
    public static func isStudioFile(answeredFrom url: URL?, status: Int?) -> Bool {
        if let status, !(200...299).contains(status) { return false }
        return url.map(isStudioFile) ?? (status == nil)
    }

    /// Whether a frame's `alert`, `confirm` and `prompt` become native alerts: only a main frame on the comics site.
    /// Any other frame (Turnstile's) is answered at once as if dismissed.
    public static func showsPanels(frameIsMain: Bool, origin: WebFrameOrigin) -> Bool {
        frameIsMain && origin.isFirstParty
    }

    /// WebKit's camera and microphone request (R77 (d)): granted only to the Studio's main frame on the comics site, and
    /// only once the system permission is granted, so the person never sees WebKit's own per-site prompt on top of the
    /// system's. When the system has not asked yet, the app asks it (`askSystem`) and grants only a yes. Every other
    /// frame, origin and the public reader is denied.
    public static func capture(surface: StudioWebSurface, frameIsMain: Bool, origin: WebFrameOrigin,
                               access: WebCaptureAccess) -> WebCaptureDecision {
        guard surface == .studio, frameIsMain, origin.isFirstParty else { return .deny }
        switch access {
        case .granted: return .grant
        case .notDetermined: return .askSystem
        case .denied: return .deny
        }
    }
}

/// The system's camera or microphone permission.
public enum WebCaptureAccess: Sendable, Equatable {
    case granted
    /// Not asked yet.
    case notDetermined
    /// Refused, or restricted on this device.
    case denied

    /// Both devices' answer for a request that needs both: denied if either is, else not asked if either is.
    public static func combined(_ answers: [WebCaptureAccess]) -> WebCaptureAccess {
        if answers.isEmpty || answers.contains(.denied) { return .denied }
        return answers.contains(.notDetermined) ? .notDetermined : .granted
    }
}

/// The answer to WebKit's camera and microphone request.
public enum WebCaptureDecision: Sendable, Equatable {
    case grant
    case deny
    /// Ask the system once, then grant only if the person allows it.
    case askSystem
}
