import Accessibility
import SwiftUI

/// The page of a comic that is not out yet (EXPERIENCE § 2.7): its cover, its words and when it comes, in the person's
/// own time. Once the device's clock says so the same page offers Read now. Nothing is asked by itself: the server is
/// asked once, on that tap, and decides. Until it agrees the comic is almost here, and the button says Try again.
struct ComingSoonPage: View {
    let teaser: PublishedTeaser
    let link: PublishedComicLink
    /// Asks for the comic once. Nil when it has opened, or this page has gone.
    let read: () async -> ReleaseAnswer?

    @State private var now = ReleaseClock.now
    @State private var reading: Task<Void, Never>?
    @State private var answer: ReleaseAnswer?
    /// Kept apart from `answer`: a later tap that finds no connection does not make the comic any more out.
    @State private var heldBack: Date?
    @State private var event: CalendarSheet.Entry?

    private var isOut: Bool { teaser.releaseAt <= now }

    private var stage: ReleaseWords.Stage {
        ReleaseWords.Stage(release: teaser.releaseAt, now: now, heldBack: heldBack)
    }

    var body: some View {
        PublishedPageFrame(
            card: PublishedPageCard(slug: teaser.slug, title: teaser.title, cover: teaser.cover,
                                    isLandscape: teaser.isLandscape),
            overline: ReleaseWords.heading(stage, issue: teaser.series?.n, of: teaser.series?.title),
            facts: teaser.rating.map { "Rated " + $0 },
            about: teaser.about
        ) {
            if !isOut {
                Text(ReleaseWords(teaser.releaseAt).out)
                    .font(.headline)
                    .foregroundStyle(DSColor.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("teaser.when")
            }
            if isOut { readButton } else { calendarButton }
            if let answer {
                Text(answer.words)
                    .font(.subheadline)
                    .foregroundStyle(DSColor.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("teaser.answer")
            }
            share
        } below: { _ in
            EmptyView()
        }
        .awaitsRelease(teaser.releaseAt, now: $now)
        .onChange(of: isOut) { _, isOut in
            // It changes under the person's finger, or while VoiceOver is somewhere on the page.
            AccessibilityNotification.Announcement(isOut ? "Out now" : ReleaseWords(teaser.releaseAt).out).post()
        }
        .onChange(of: teaser.releaseAt) { _, date in
            // An answer about the day it had before.
            if answer != .notYet(date) { answer = nil }
        }
        .onDisappear {
            reading?.cancel()
            reading = nil
        }
        .calendarSheet($event)
    }

    private var readButton: some View {
        let isAlmost = stage == .almostHere
        return Button {
            // Almost here, the page stays as it is until there is another answer.
            if !isAlmost { answer = nil }
            reading = Task {
                let new = await read()
                guard !Task.isCancelled else { return }
                reading = nil
                if case .notYet(let date) = new { heldBack = date }
                answer = new
                if let new { AccessibilityNotification.Announcement(new.words).post() }
            }
        } label: {
            LibraryPrimaryLabel(title: reading != nil ? "Opening…" : isAlmost ? "Try again" : "Read now",
                                systemImage: reading != nil ? nil : isAlmost ? "arrow.clockwise" : "book",
                                fillsWidth: true)
        }
        .buttonStyle(.plain)
        .disabled(reading != nil)
        .keyboardShortcut(.defaultAction)
        .accessibilityHint("Opens the reader.")
        .accessibilityInputLabels(isAlmost ? ["Try again", "Read now", "Read"] : ["Read now", "Read"])
        .accessibilityIdentifier("teaser.read")
    }

    private var calendarButton: some View {
        Button {
            event = CalendarSheet.Entry(title: teaser.title, release: teaser.releaseAt,
                                        link: DreamStreamHosts.publicComicLink(teaser.slug) ?? link.url)
        } label: {
            LibraryPrimaryLabel(title: "Add to Calendar", systemImage: "calendar.badge.plus", fillsWidth: true)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens a new event for you to save.")
        .accessibilityIdentifier("teaser.calendar")
    }

    private var share: some View {
        PublishedPageShare(slug: teaser.slug, title: teaser.title, cover: teaser.cover, link: link) {
            ComicPageButtonLabel(title: "Share") { Image(systemName: "square.and.arrow.up") }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("teaser.share")
    }
}

/// What a tap on Read now has brought, when it did not open the comic.
enum ReleaseAnswer: Equatable {
    /// The server says that this date, which the device's clock has passed, is still to come.
    case notYet(Date)
    case problem(String)

    var words: String {
        switch self {
        case .notYet: return ReleaseWords.almost
        case .problem(let words): return words
        }
    }
}

/// The clock by which a comic's time has come: this device's. The server decides all the same.
enum ReleaseClock {
    static var now: Date {
        #if DEBUG && targetEnvironment(simulator)
        // COMIC_UI_TEST_DAY also moves this clock, by as many days, so a UI test need not wait for a release.
        if DebugLaunchRoute.isUITestLaunch,
           let days = ProcessInfo.processInfo.environment["COMIC_UI_TEST_DAY"].flatMap(Double.init) {
            return Date().addingTimeInterval(days * 86_400)
        }
        #endif
        return Date()
    }
}

extension View {
    /// Keeps `now` true for a page that says when something comes out: it is read when the page appears and when the app
    /// comes to the front, and once more when `release` has come. That is one local wait; nothing is asked.
    func awaitsRelease(_ release: Date?, now: Binding<Date>) -> some View {
        modifier(ReleaseWait(release: release, now: now))
    }
}

private struct ReleaseWait: ViewModifier {
    let release: Date?
    @Binding var now: Date
    @Environment(\.scenePhase) private var scenePhase

    private struct Wait: Equatable {
        let release: Date?
        let isActive: Bool
    }

    func body(content: Content) -> some View {
        content.task(id: Wait(release: release, isActive: scenePhase == .active)) {
            guard scenePhase == .active else { return }
            now = ReleaseClock.now
            // Around again only when the clock was set back meanwhile.
            while let release, let seconds = ReleaseWords.wait(until: release, now: ReleaseClock.now) {
                do { try await Task.sleep(for: .seconds(seconds + 0.2)) } catch { return }
                now = ReleaseClock.now
            }
        }
    }
}
