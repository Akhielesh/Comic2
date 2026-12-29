import Foundation

/// The version of the app a person has, as its bundle says it.
public struct AppVersion: Sendable, Equatable {
    public let version: String?
    public let build: String?

    public init(version: String?, build: String?) {
        self.version = version.flatMap { $0.isEmpty ? nil : $0 }
        self.build = build.flatMap { $0.isEmpty ? nil : $0 }
    }

    public init(_ info: [String: Any]?) {
        self.init(version: info?["CFBundleShortVersionString"] as? String, build: info?["CFBundleVersion"] as? String)
    }

    /// "1.2 (345)", or as much of it as is known.
    public var numbers: String {
        let build = build.map { "(\($0))" }
        return version == nil && build == nil ? "?" : [version, build].compactMap { $0 }.joined(separator: " ")
    }

    /// The line at the end of Account: "DreamStream Comic Studio 1.2 (345)".
    public var line: String {
        version == nil && build == nil ? Self.name : Self.name + " " + numbers
    }

    /// The same line read aloud: brackets around a number say nothing.
    public var spokenLine: String {
        [Self.name, version.map { "version " + $0 }, build.map { "build " + $0 }].compactMap { $0 }
            .joined(separator: ", ")
    }

    private static let name = "DreamStream Comic Studio"
}
