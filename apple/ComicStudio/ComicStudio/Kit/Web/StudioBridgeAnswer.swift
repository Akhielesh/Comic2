import Foundation

public enum StudioBridgeStatus: String, Sendable {
    case success
    /// The person chose not to.
    case cancelled
    /// This build cannot: the page stops asking until it loads again and does it the web's way.
    case unavailable
    /// Not allowed: a permission the person said no to.
    case denied
}

/// The one answer to a request: `{v:1, id, status, ...fields}`.
public struct StudioBridgeAnswer: Sendable, Equatable {
    public let status: StudioBridgeStatus
    public let fields: [String: BridgeValue]

    public init(_ status: StudioBridgeStatus, fields: [String: BridgeValue] = [:]) {
        self.status = status
        self.fields = fields
    }

    public static let success = StudioBridgeAnswer(.success)
    public static let cancelled = StudioBridgeAnswer(.cancelled)
    public static let unavailable = StudioBridgeAnswer(.unavailable)
    public static let denied = StudioBridgeAnswer(.denied)

    /// The end of a take of dictation. Hearing nothing is a success without words: the page then says so and offers the
    /// microphone again.
    public static func dictation(_ answer: DictationAnswer) -> StudioBridgeAnswer {
        switch answer {
        case .words(let words): return StudioBridgeAnswer(.success, fields: ["text": .string(words)])
        case .nothingHeard: return StudioBridgeAnswer(.success, fields: ["text": .string("")])
        case .cancelled: return .cancelled
        case .denied: return .denied
        case .unavailable: return .unavailable
        }
    }

    /// The reply as WebKit takes it. The envelope's three fields always win over a field of the same name.
    public func wire(id: String) -> [String: Any] {
        var reply = fields.mapValues(\.foundation)
        reply["v"] = StudioBridgeInbox.envelope
        reply["id"] = id
        reply["status"] = status.rawValue
        return reply
    }
}

/// Who may use the bridge (docs/ios/README.md § 3.2): the main frame of a Studio page on the comics site. A public comic
/// (`/c/`) and a shared link (`/share/`) keep their read-only permissions, wherever they show.
public enum StudioBridgeTrust {
    public static func accepts(frameIsMain: Bool, origin: WebFrameOrigin, page: URL?) -> Bool {
        guard frameIsMain, origin.isFirstParty, let page else { return false }
        guard WebLink(page).kind == .comicsPage else { return false }
        let first = BillingHosts.pathSegments(URLComponents(url: page, resolvingAgainstBaseURL: false)?
            .percentEncodedPath ?? "").first
        return first != "c" && first != "share"
    }
}

/// The requests a page has out. Each id is answered once: a second request with an id already used is not a new one.
public struct StudioBridgeRequests: Sendable, Equatable {
    /// More than a page ever has out at once; past it something is wrong and nothing new starts.
    static let most = 64

    private var open: Set<String> = []
    private var used: Set<String> = []

    public init() {}

    public mutating func begin(_ id: String) -> Bool {
        guard open.count < Self.most, used.insert(id).inserted else { return false }
        open.insert(id)
        return true
    }

    public mutating func end(_ id: String) {
        open.remove(id)
    }
}

/// What this build of the app can do for the Studio right now. It decides what `bridge.hello` offers; a request for
/// anything else is answered `unavailable`.
public struct StudioBridgeBuild: Sendable, Equatable {
    /// The highest protocol version the app speaks.
    public static let version = 2

    /// The account can sign the Studio in (`StudioAccountSeam.handoff`).
    public var handsOffSignIn: Bool
    /// The app can show its own sign-in over the Studio (`StudioAccountSeam.signIn`).
    public var signsIn: Bool
    /// The app can show its Account sheet over the Studio, with Sign out in it: the Studio then hides its own.
    public var opensAccount: Bool
    /// The app can read one of the person's own comics over the Studio.
    public var opensReader: Bool

    public init(handsOffSignIn: Bool = false, signsIn: Bool = false, opensAccount: Bool = false,
                opensReader: Bool = false) {
        self.handsOffSignIn = handsOffSignIn
        self.signsIn = signsIn
        self.opensAccount = opensAccount
        self.opensReader = opensReader
    }

    public func serves(_ action: StudioBridgeAction) -> Bool {
        switch action {
        case .hello, .context, .pickMedia, .requestMic, .playHaptic, .share, .leave, .navState, .runState,
             .acknowledgeMedia:
            return true
        // Also where nothing can be recognised on the device: whether it can shows only at the first tap, and the page
        // then says once that the person can type instead. Without the offer it says so at every tap; told to use its
        // own engine it would load a large model or send the voice to a server.
        case .dictate: return true
        case .handoff: return handsOffSignIn
        // Signing in is only half the way: without the hand-off after it the Studio would still be signed out.
        case .signIn: return signsIn && handsOffSignIn
        case .account: return opensAccount
        case .openReader: return opensReader
        // Notifications need the server's push route.
        case .askToNotify: return false
        }
    }

    /// The version and actions agreed with a page.
    public func agree(with page: StudioBridgeHello) -> StudioBridgeAgreement {
        let version = min(page.version, Self.version)
        return StudioBridgeAgreement(version: version, actions: StudioBridgeAction.allCases.filter {
            $0.version <= version && page.actions.contains($0) && serves($0)
        })
    }
}

/// What `bridge.hello` settled for one page.
public struct StudioBridgeAgreement: Sendable, Equatable {
    public let version: Int
    public let actions: [StudioBridgeAction]

    public init(version: Int, actions: [StudioBridgeAction]) {
        self.version = version
        self.actions = actions
    }

    public func offers(_ action: StudioBridgeAction) -> Bool {
        actions.contains(action)
    }

    /// The hello's answer. `pendingMedia` is a v2 field: the photos the app still holds for the Studio.
    public func answer(pendingMedia: Int) -> StudioBridgeAnswer {
        var fields: [String: BridgeValue] = [
            "version": .number(Double(version)),
            "actions": .array(actions.map { .string($0.rawValue) })
        ]
        if version >= 2, offers(.pickMedia) { fields["pendingMedia"] = .number(Double(max(0, pendingMedia))) }
        return StudioBridgeAnswer(.success, fields: fields)
    }
}

/// `app.context`: where the Studio runs.
public struct StudioContext: Sendable, Equatable {
    /// The App Store storefront's alpha-3 code, or nil when it is not known.
    public var storefront: String?
    /// The person's text size as a multiple of the system's default.
    public var textScale: Double

    public init(storefront: String?, textScale: Double) {
        self.storefront = StorefrontCode.parse(storefront)
        self.textScale = textScale
    }

    /// Links out to buy on the web: only on the United States storefront. The Studio narrows it further by account.
    public var buyOnWeb: Bool { StorefrontCode.isUnitedStates(storefront) }

    public func fields(version: Int) -> [String: BridgeValue] {
        var fields: [String: BridgeValue] = ["surface": .string("studio"), "buyOnWeb": .bool(buyOnWeb)]
        guard version >= 2 else { return fields }
        fields["storefront"] = storefront.map { .string($0) } ?? .null
        fields["canBuyLink"] = .bool(buyOnWeb)
        fields["textScale"] = .number(textScale)
        fields["embedded"] = .bool(true)
        // Never the page's own engine: it downloads a large speech model, more than a phone's web view is sure to hold.
        fields["dictation"] = .string("native")
        return fields
    }
}

/// Messages the app sends the page through `window.dsStudio.receive`: the envelope without an id.
public enum StudioAppMessage {
    public static func context(_ context: StudioContext) -> [String: Any] {
        envelope("app.context", context.fields(version: 2))
    }

    /// `muted` while the app's own notifications are on, so nobody hears both.
    public static func muteAlerts(_ muted: Bool) -> [String: Any] {
        envelope("alerts.mute", ["muted": .bool(muted)])
    }

    private static func envelope(_ type: String, _ fields: [String: BridgeValue]) -> [String: Any] {
        var message = fields.mapValues(\.foundation)
        message["v"] = StudioBridgeInbox.envelope
        message["type"] = type
        return message
    }
}

/// Dynamic Type as the scale the Studio reads: each content size's body text over the default's 17 points.
public enum StudioTextScale {
    private static let bodyPoints: [String: Double] = [
        "UICTContentSizeCategoryXS": 14, "UICTContentSizeCategoryS": 15, "UICTContentSizeCategoryM": 16,
        "UICTContentSizeCategoryL": 17, "UICTContentSizeCategoryXL": 19, "UICTContentSizeCategoryXXL": 21,
        "UICTContentSizeCategoryXXXL": 23, "UICTContentSizeCategoryAccessibilityM": 28,
        "UICTContentSizeCategoryAccessibilityL": 33, "UICTContentSizeCategoryAccessibilityXL": 40,
        "UICTContentSizeCategoryAccessibilityXXL": 47, "UICTContentSizeCategoryAccessibilityXXXL": 53
    ]

    /// The scale for a `UIContentSizeCategory`'s raw value, to two decimals; 1 for one it does not know.
    public static func scale(for category: String) -> Double {
        guard let points = bodyPoints[category] else { return 1 }
        return (points / 17 * 100).rounded() / 100
    }
}
