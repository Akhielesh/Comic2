import Foundation

/// Every message the web Studio may send the app (docs/ios/README.md § 3.1 and § 3.4; `BRIDGE_ACTIONS` in
/// services/appBridge.ts), by its name on the wire.
public enum StudioBridgeAction: String, Sendable, CaseIterable {
    case hello = "bridge.hello"
    case handoff = "auth.handoff"
    case pickMedia = "media.pick"
    case requestMic = "mic.request"
    case playHaptic = "haptics.play"
    case share = "share.open"
    case context = "app.context"
    case leave = "nav.leave"
    case navState = "nav.state"
    case account = "nav.account"
    case signIn = "auth.required"
    case askToNotify = "notify.ask"
    case runState = "run.state"
    case openReader = "reader.open"
    case dictate = "dictate"
    case acknowledgeMedia = "media.ack"

    /// The first protocol version that has the message: the seven of v1, then v2's nine.
    public var version: Int {
        switch self {
        case .hello, .handoff, .pickMedia, .requestMic, .playHaptic, .share, .context: return 1
        case .leave, .navState, .account, .signIn, .askToNotify, .runState, .openReader, .dictate, .acknowledgeMedia:
            return 2
        }
    }

    /// Whether it puts something of the app's on screen. The page can still be loading after the workspace closed, and
    /// nothing may come up over the Library for a Studio the person has left.
    public var needsWorkspace: Bool {
        switch self {
        case .pickMedia, .requestMic, .playHaptic, .share, .account, .signIn, .askToNotify, .openReader, .dictate:
            return true
        case .hello, .handoff, .context, .leave, .navState, .runState, .acknowledgeMedia:
            return false
        }
    }

    /// Whether a request goes on when the workspace closes before it is done, instead of ending as `cancelled`
    /// (EXPERIENCE.md § 6.7). Only photos: closing the picker ends that request by itself, and once photos are chosen the
    /// page, which stays, still gets them.
    public var outlivesWorkspace: Bool { self == .pickMedia }
}

/// `bridge.hello`: the highest version the page speaks and every message it knows.
public struct StudioBridgeHello: Sendable, Equatable {
    public let version: Int
    public let actions: Set<StudioBridgeAction>

    public init(version: Int, actions: Set<StudioBridgeAction>) {
        self.version = version
        self.actions = actions
    }
}

/// `media.pick`: where the photos come from and how many the Studio has room for.
public struct StudioMediaRequest: Sendable, Equatable {
    public enum Source: String, Sendable {
        case library, camera
        /// The photos the app still holds from before a reload, without a picker.
        case pending
    }

    public static let mostPhotos = 20
    /// The longer side of a picture, in pixels, when the page names none: enough for a full page of a comic.
    public static let usualLongEdge = 2_048
    /// What a page can ask for instead: a handmade book keeps more of a photo, as it has the table around the page.
    public static let longEdges = 1_024...3_072

    public let source: Source
    public let max: Int
    public let longEdge: Int

    public init(source: Source, max: Int, longEdge: Int = Self.usualLongEdge) {
        self.source = source
        self.max = max
        self.longEdge = min(Swift.max(longEdge, Self.longEdges.lowerBound), Self.longEdges.upperBound)
    }

    /// The longer side of each of `count` pictures. They go to the page in one answer, so many large ones get smaller:
    /// together they never have more pixels than the most pictures of the usual size.
    public func longEdge(for count: Int) -> Int {
        guard longEdge > Self.usualLongEdge, count > 0 else { return longEdge }
        let share = (Double(Self.mostPhotos) / Double(count)).squareRoot()
        return min(longEdge, Swift.max(Self.usualLongEdge, Int(Double(Self.usualLongEdge) * share)))
    }

    /// The page waits ten minutes for the person, then stops listening (docs/ios/README.md § 3.1). A book can take longer
    /// to scan. A little less here, so an answer that is on its way as the time runs out counts as late too.
    public static func isTooLate(after wait: Duration) -> Bool {
        wait >= .seconds(10 * 60 - 5)
    }
}

/// `share.open`: a DreamStream link with its title and, sometimes, a line of text.
public struct StudioShareRequest: Sendable, Equatable {
    public let title: String
    public let url: URL
    public let text: String?

    public init(title: String, url: URL, text: String?) {
        self.title = title
        self.url = url
        self.text = text
    }
}

/// `haptics.play`: the web's names. A name the app does not know plays nothing.
public enum StudioHaptic: String, Sendable, CaseIterable {
    case selection, light, medium
    /// Work the person approved has started.
    case success
}

/// `reader.open`: the person's own comic in the native reader.
public struct StudioReaderRequest: Sendable, Equatable {
    public enum Mode: String, Sendable {
        case read, tableRead
    }

    public let comicID: UUID
    public let mode: Mode
    /// The reader's `?p=` locator; 0 is the cover.
    public let page: Int?
    public let language: String?

    public init(comicID: UUID, mode: Mode, page: Int?, language: String?) {
        self.comicID = comicID
        self.mode = mode
        self.page = page
        self.language = language
    }

    /// Whether the edition that was on screen in the Studio is among the comic's. In another one the person would find
    /// other words than they left, so the Studio's own reader opens then.
    public func hasEdition(in languages: [String]) -> Bool {
        language == nil || EditionTag.match(language, in: languages) != nil
    }
}

/// One message from the Studio, read and checked.
public enum StudioBridgeMessage: Sendable, Equatable {
    case hello(StudioBridgeHello)
    case handoff(StudioHandoffRequest)
    case pickMedia(StudioMediaRequest)
    case requestMic
    /// nil: a style this build does not know.
    case playHaptic(StudioHaptic?)
    case share(StudioShareRequest)
    case context
    case leave
    case navState(StudioNavState)
    case account
    case signIn(path: String)
    case askToNotify
    case runState(StudioRun)
    case openReader(StudioReaderRequest)
    case dictate(language: String?)
    case acknowledgeMedia(id: String)

    public var action: StudioBridgeAction {
        switch self {
        case .hello: return .hello
        case .handoff: return .handoff
        case .pickMedia: return .pickMedia
        case .requestMic: return .requestMic
        case .playHaptic: return .playHaptic
        case .share: return .share
        case .context: return .context
        case .leave: return .leave
        case .navState: return .navState
        case .account: return .account
        case .signIn: return .signIn
        case .askToNotify: return .askToNotify
        case .runState: return .runState
        case .openReader: return .openReader
        case .dictate: return .dictate
        case .acknowledgeMedia: return .acknowledgeMedia
        }
    }
}

/// What `dsBridge` received: a request to answer, a request it cannot read but can still answer, or neither.
public enum StudioBridgeInbox: Sendable, Equatable {
    case request(id: String, message: StudioBridgeMessage)
    /// The envelope is right and the message is not (an unknown type, a wrong field): answered `unavailable`.
    case refused(id: String)
    /// Not `{v:1, id, type, ...}` at all: there is no id to answer.
    case unreadable

    /// The wire format's version, in every request and reply. The protocol version is agreed in `bridge.hello`.
    public static let envelope = 1

    public init(body: Any) {
        guard let fields = BridgeValue.fields(of: body),
              fields["v"]?.whole(in: Self.envelope...Self.envelope) != nil,
              let id = fields["id"]?.text, StudioBridgeToken.isValid(id) else {
            self = .unreadable
            return
        }
        guard let type = fields["type"]?.text, let action = StudioBridgeAction(rawValue: type),
              let message = StudioBridgeMessage(action, fields: fields) else {
            self = .refused(id: id)
            return
        }
        self = .request(id: id, message: message)
    }
}

/// The names both sides put on requests, runs and photos.
enum StudioBridgeToken {
    static func isValid(_ text: String) -> Bool {
        text.isWhole("[A-Za-z0-9._:-]{1,128}")
    }
}

extension StudioBridgeMessage {
    /// The message, or nil when a field is missing, has the wrong type or is outside its limits.
    init?(_ action: StudioBridgeAction, fields: [String: BridgeValue]) {
        switch action {
        case .hello:
            guard let version = fields["version"]?.whole(in: 1...1_000),
                  let names = fields["actions"]?.texts(atMost: 64) else { return nil }
            self = .hello(StudioBridgeHello(version: version,
                                            actions: Set(names.compactMap(StudioBridgeAction.init(rawValue:)))))
        case .handoff:
            guard let nonce = fields["sn"]?.text, StudioHandoffRules.isNonce(nonce),
                  let path = fields["path"]?.text.flatMap(StudioHandoffRules.path) else { return nil }
            self = .handoff(StudioHandoffRequest(nonce: nonce, path: path))
        case .pickMedia:
            guard let source = fields["source"]?.text.flatMap(StudioMediaRequest.Source.init(rawValue:)),
                  let max = fields["max"]?.whole(in: 1...StudioMediaRequest.mostPhotos),
                  let types = fields["accept"]?.texts(atMost: 16),
                  // Every photo is handed over as a JPEG.
                  types.contains("image/jpeg") else { return nil }
            // Only a wish: one that makes no sense is no reason to send the person to the browser's own picker.
            let longEdge = fields["longEdge"]?.whole(in: 1...100_000) ?? StudioMediaRequest.usualLongEdge
            self = .pickMedia(StudioMediaRequest(source: source, max: max, longEdge: longEdge))
        case .requestMic:
            self = .requestMic
        case .playHaptic:
            guard let style = fields["style"]?.text else { return nil }
            self = .playHaptic(StudioHaptic(rawValue: style))
        case .share:
            guard let title = fields["title"]?.text, let address = fields["url"]?.text,
                  let url = Self.shareable(address),
                  let text = Self.optionalText(fields["text"]) else { return nil }
            self = .share(StudioShareRequest(title: Self.clipped(title, to: 300), url: url,
                                             text: text.map { Self.clipped($0, to: 2_000) }))
        case .context:
            self = .context
        case .leave:
            self = .leave
        case .navState:
            guard let canGoBack = fields["canGoBack"]?.flag, let modalOpen = fields["modalOpen"]?.flag else {
                return nil
            }
            self = .navState(StudioNavState(canGoBack: canGoBack, modalOpen: modalOpen))
        case .account:
            self = .account
        case .signIn:
            guard let path = fields["path"]?.text.flatMap(StudioHandoffRules.path) else { return nil }
            self = .signIn(path: path)
        case .askToNotify:
            guard fields["reason"]?.text == "approved_run" else { return nil }
            self = .askToNotify
        case .runState:
            guard let run = Self.run(fields) else { return nil }
            self = .runState(run)
        case .openReader:
            guard let comicID = Self.comicID(fields["comicId"]),
                  let mode = fields["mode"]?.text.flatMap(StudioReaderRequest.Mode.init(rawValue:)),
                  let language = Self.optionalLanguage(fields["lang"]) else { return nil }
            var page: Int?
            if let asked = fields["page"], asked != .null {
                guard let locator = asked.whole(in: 0...100_000) else { return nil }
                page = locator
            }
            self = .openReader(StudioReaderRequest(comicID: comicID, mode: mode, page: page, language: language))
        case .dictate:
            guard let language = Self.optionalLanguage(fields["lang"]) else { return nil }
            self = .dictate(language: language)
        case .acknowledgeMedia:
            guard let id = fields["mediaId"]?.text, StudioBridgeToken.isValid(id) else { return nil }
            self = .acknowledgeMedia(id: id)
        }
    }

    private static func run(_ fields: [String: BridgeValue]) -> StudioRun? {
        guard let comicID = comicID(fields["comicId"]),
              let runID = fields["runId"]?.text, StudioBridgeToken.isValid(runID),
              let kind = fields["kind"]?.text.flatMap(StudioRun.Kind.init(rawValue:)),
              let phase = fields["state"]?.text.flatMap(StudioRun.Phase.init(rawValue:)),
              let total = fields["total"]?.whole(in: 0...100_000),
              let done = fields["done"]?.whole(in: 0...total),
              let needsYou = fields["needsYou"]?.flag else { return nil }
        return StudioRun(comicID: comicID, runID: runID, kind: kind, phase: phase, done: done, total: total,
                         needsYou: needsYou)
    }

    private static func comicID(_ value: BridgeValue?) -> UUID? {
        value?.text.flatMap(UUID.init(uuidString:))
    }

    /// `.some(nil)` when the field is absent, nil when it is there and is not text.
    private static func optionalText(_ value: BridgeValue?) -> String?? {
        guard let value, value != .null else { return .some(nil) }
        return value.text.map { .some($0) }
    }

    /// `.some(nil)` when the field is absent, nil when it is there and is not a language tag.
    private static func optionalLanguage(_ value: BridgeValue?) -> String?? {
        guard let value, value != .null else { return .some(nil) }
        guard let tag = value.text, tag.count <= 35, tag.isWhole("[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*") else { return nil }
        return .some(tag)
    }

    /// Only DreamStream's own HTTPS links leave through the share sheet.
    private static func shareable(_ address: String) -> URL? {
        guard address.count <= 2_048, let parts = URLComponents(string: address),
              parts.scheme?.lowercased() == "https", parts.user == nil, parts.password == nil, parts.port == nil,
              let host = parts.host?.lowercased(),
              host == DreamStreamHosts.apiHost || host.hasSuffix("." + DreamStreamHosts.apiHost) else { return nil }
        return parts.url
    }

    private static func clipped(_ text: String, to limit: Int) -> String {
        String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(limit))
    }
}
