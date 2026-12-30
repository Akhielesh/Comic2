import SwiftUI
import UIKit

/// EXPERIENCE § 2.5 and § 4.6.22: the run accessory over the tab bar while a comic is being worked on and the studio is
/// closed: the comic's cover and "Drawing page 3 of 8", on an iPhone under the comic's title where both fit in the height
/// it has. It is one button, back to the studio at that comic, and has no other: Stop belongs to the studio, and nothing
/// here spends.
struct RunAccessory: View {
    let line: RunLine
    let comic: MyComic?
    let onOpen: () -> Void
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                if textSize <= .accessibility3 {
                    MyComicCover(comic: comic ?? .unread(line.comicID), width: 28)
                        // The symbol of a comic without a cover stays inside it.
                        .dynamicTypeSize(.large)
                }
                TabAccessoryContent { isInline in
                    if let title = title(isInline: isInline) {
                        titled(title)
                    } else {
                        ViewThatFits(in: .horizontal) {
                            words(line.words)
                            words(line.shortWords)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .animation(reduceMotion ? nil : .default, value: line)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // The system's accessory keeps its height at every text size, as the tab bar does.
        .accessibilityShowsLargeContentViewer { Text(line.words) }
        .accessibilityLabel(line.spoken)
        .accessibilityHint("Returns to the studio.")
        .accessibilityInputLabels(["Studio"] + (comic.map { [$0.title] } ?? []))
        .accessibilityIdentifier("run.accessory")
    }

    /// The title over the words, except beside the shrunk tab bar and at the accessibility text sizes: there is room for
    /// one line only. An iPad's bar is wide and says it in one line too. Nor is there a title before My comics has read
    /// the comic.
    private func title(isInline: Bool) -> String? {
        guard UIDevice.current.userInterfaceIdiom == .phone, !isInline, !textSize.isAccessibilitySize else { return nil }
        return comic?.title
    }

    /// Two lines as long as they fit in the height the line has with one.
    private func titled(_ title: String) -> some View {
        ViewThatFits(in: [.horizontal, .vertical]) {
            twoLines(title, line.words)
            twoLines(title, line.shortWords)
            words(line.words)
            words(line.shortWords)
        }
        .frame(idealHeight: Self.linesHeight, maxHeight: Self.linesHeight)
    }

    private static let linesHeight: CGFloat = 36

    private func twoLines(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.system(.caption, design: .serif, weight: .bold))
                .lineLimit(1)
                // Only the words decide what fits; a long title ends in "…".
                .frame(idealWidth: 0, maxWidth: .infinity, alignment: .leading)
            Text(text)
                .font(.footnote.weight(.semibold))
                .monospacedDigit()
                .lineLimit(1)
                .contentTransition(reduceMotion ? .identity : .numericText())
        }
    }

    /// On the system's glass the label takes the system's colour; the app's bar gives it ink, which is the same.
    private func words(_ text: String) -> some View {
        Text(text)
            .font(.subheadline.weight(.semibold))
            .monospacedDigit()
            .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
            .minimumScaleFactor(textSize.isAccessibilitySize ? 0.6 : 0.8)
            .contentTransition(reduceMotion ? .identity : .numericText())
    }
}

extension MyComic {
    /// A comic made a moment ago, before My comics has read it: the cover's own empty place.
    static func unread(_ id: UUID) -> MyComic {
        MyComic(id: id.uuidString.lowercased(), name: "", updatedAt: .distantPast)
    }
}

extension View {
    /// The run accessory over the tab bar. Put it on the shell's `TabView`, and `runAccessoryBar` on what each tab holds:
    /// the system version decides which of the two shows the line. It steps aside while a tab `isReading` a comic.
    func runAccessory(isReading: Bool) -> some View { modifier(RunAccessoryHost(isReading: isReading)) }

    func runAccessoryBar(isReading: Bool) -> some View { modifier(RunAccessoryBar(isReading: isReading)) }
}

/// Also what happens to the line once for the whole window: how long an end stays, and that VoiceOver hears of it; and
/// the number on My comics' tab, which comes from the same list.
private struct RunAccessoryHost: ViewModifier {
    let isReading: Bool
    @State private var follower = StudioRunFollower.shared
    /// What the line said last, while it leaves the screen.
    @State private var last: RunLine?
    @Environment(\.openStudioPath) private var openStudioPath
    @Environment(\.scenePhase) private var scenePhase
    @Environment(PresentationStack.self) private var presentations
    @Environment(TabBadges.self) private var badges

    private struct Sight: Equatable {
        let line: RunLine?
        let isInFront: Bool
    }

    func body(content: Content) -> some View {
        let line = follower.shownLine
        content
            .dsTabAccessory(isShown: line != nil && !isReading) {
                if let line = line ?? last {
                    let comic = follower.comic(line.comicID)
                    RunAccessory(line: line.current(for: comic), comic: comic) { open(line) }
                }
            }
            .onChange(of: line) { _, new in if let new { last = new } }
            .onChange(of: NetworkStatus.shared.isOffline) { _, _ in follower.connectionChanged() }
            .onChange(of: MyComicsStore.shared.comics) { _, _ in follower.comicsChanged() }
            // The list as it was kept: nothing is read from the server for the number.
            .onChange(of: person, initial: true) { _, person in if let person { MyComicsStore.shared.open(for: person) } }
            .onChange(of: needsYou, initial: true) { _, count in
                if badges.myComicsNeedsYou != count { badges.myComicsNeedsYou = count }
            }
            // Every window has this host, also while a reader covers its tabs.
            .background { WindowFinder { WindowInFront.shared.follow($0) }.accessibilityHidden(true) }
            // The ten seconds run while the person can see the line, not under the reader, which tells the end itself
            // (`RunNotice`), or in another app.
            .task(id: Sight(line: line?.standing == .working ? nil : line, isInFront: isInFront)) {
                guard isInFront, let line, line.standing != .working else { return }
                follower.announce(line)
                guard line.standing == .settled, (try? await Task.sleep(for: .seconds(RunLine.settledStay))) != nil else { return }
                follower.wasSeen(line)
            }
    }

    private var isInFront: Bool { scenePhase == .active && !presentations.showsLayers && !isReading }

    private var person: AccountUser? { AccountSession.shared.phase == .signedIn ? AccountSession.shared.user : nil }
    private var needsYou: Int { person == nil ? 0 : MyComicsStore.shared.needsYou }

    private func open(_ line: RunLine) {
        openStudioPath?(follower.path(for: line))
    }
}

private struct RunAccessoryBar: ViewModifier {
    let isReading: Bool
    @State private var follower = StudioRunFollower.shared
    @Environment(\.openStudioPath) private var openStudioPath

    func body(content: Content) -> some View {
        let line = follower.shownLine
        content
            .dsTabAccessoryBar(isShown: line != nil && !isReading) {
                if let line {
                    let comic = follower.comic(line.comicID)
                    RunAccessory(line: line.current(for: comic), comic: comic) {
                        openStudioPath?(follower.path(for: line))
                    }
                    .foregroundStyle(DSColor.ink)
                }
            }
    }
}
