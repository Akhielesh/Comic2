#if DEBUG && targetEnvironment(simulator)
import SwiftUI

/// D6: launch routes for UI tests, in Debug simulator builds only; the `release` check asserts that no
/// `COMIC_UI_TEST_` key is left in the Release binary.
/// - `COMIC_UI_TEST_OPEN_URL`: a link opened at launch as if it had arrived from outside (a universal link), so reader
///   tests open their comic without going through the Library.
/// - `COMIC_UI_TEST_WAY_IN`: a quick action or an App Shortcut chosen at launch (a `WayIn`: `continueReading`,
///   `newComic`, `search`, `library` or `readToMe`), once the Library has its comics.
/// - `COMIC_UI_TEST_FOUND_COMIC`: a comic the system found, chosen at launch by the id Spotlight and Shortcuts know it by
///   (`published.<slug>` or `own.<uuid>`), once the Library and the signed-in person's list have been read.
/// - `COMIC_UI_TEST_PRESENTATION_DEMO`: the presentation demo. The value is the root layer's kind (`workspace`,
///   `reader`, `account`, `signIn`, `sheet` or `gate`); each demo layer can present every kind over itself, in that
///   kind's real style and link rule, so each pairing the app needs is tested without the network.
/// Any `COMIC_UI_TEST_` key also skips restoring the saved tab stacks and presented screen, so each test starts from
/// its own launch rather than from where the previous test left the simulator.
enum DebugLaunchRoute {
    private static var environment: [String: String] { ProcessInfo.processInfo.environment }

    static var isUITestLaunch: Bool {
        environment.keys.contains { $0.hasPrefix("COMIC_UI_TEST_") }
    }

    static var openURL: URL? {
        environment["COMIC_UI_TEST_OPEN_URL"].flatMap { URL(string: $0) }
    }

    static var wayIn: WayIn? {
        environment["COMIC_UI_TEST_WAY_IN"].flatMap(WayIn.init(rawValue:))
    }

    static var foundComic: FoundComic? {
        environment["COMIC_UI_TEST_FOUND_COMIC"].flatMap(FoundComic.init(id:))
    }

    static var presentationDemo: PresentationDemoKind? {
        environment["COMIC_UI_TEST_PRESENTATION_DEMO"].flatMap(PresentationDemoKind.init(rawValue:))
    }
}

/// The layer kinds the presentation stack must stack in any pairing (critique 5), with the style and link rule each
/// real screen uses.
enum PresentationDemoKind: String, CaseIterable, Identifiable {
    case workspace, reader, account, signIn, sheet, gate

    var id: Self { self }

    var title: String {
        switch self {
        case .workspace: return "Workspace"
        case .reader: return "Reader"
        case .account: return "Account"
        case .signIn: return "Sign-in sheet"
        case .sheet: return "Sheet"
        case .gate: return "Gate"
        }
    }

    var style: PresentationStyle {
        switch self {
        case .workspace, .reader: return .cover
        case .account: return .formSheet
        case .signIn: return .largeSheet
        case .sheet: return .sheet
        case .gate: return .gate
        }
    }

    var linkPolicy: PresentationLinkPolicy {
        switch self {
        case .signIn: return .routeAfter
        case .gate: return .hold
        case .workspace, .reader, .account, .sheet: return .closeThenRoute
        }
    }
}

struct PresentationDemoLayer: Presentable {
    let kind: PresentationDemoKind
    /// Where it sits in the stack (0 is the root), for the identifiers the tests read.
    let level: Int

    var style: PresentationStyle { kind.style }
    var linkPolicy: PresentationLinkPolicy { kind.linkPolicy }
    var closesOnCommand: Bool { kind != .workspace }

    func makeContent() -> some View {
        PresentationDemoScreen(kind: kind, level: level)
    }
}

/// One demo layer: its title (`demo.<level>.title`), a button per kind to present over it
/// (`demo.<level>.present.<kind>`), and its own way out (`demo.<level>.close`, "Continue" on a gate).
private struct PresentationDemoScreen: View {
    let kind: PresentationDemoKind
    let level: Int
    @Environment(PresentationStack.self) private var presentations
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("\(kind.title), level \(level)")
                        .accessibilityIdentifier("demo.\(level).title")
                }
                Section("Present over it") {
                    ForEach(PresentationDemoKind.allCases) { next in
                        Button(next.title) {
                            presentations.present(PresentationDemoLayer(kind: next, level: level + 1))
                        }
                        .accessibilityIdentifier("demo.\(level).present.\(next.rawValue)")
                    }
                }
            }
            .navigationTitle(kind.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(kind == .gate ? "Continue" : "Close") { dismiss() }
                        .accessibilityIdentifier("demo.\(level).close")
                }
            }
        }
    }
}
#endif
