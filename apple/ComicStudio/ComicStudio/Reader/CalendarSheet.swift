import EventKit
import EventKitUI
import SwiftUI

/// The system's own sheet for a new event, filled in with a comic's release. Only the person saves it. The system draws
/// it outside the app from iOS 17 on, so the app asks for no access to calendars and sees nothing of them.
struct CalendarSheet: UIViewControllerRepresentable {
    struct Entry: Identifiable, Equatable {
        let id = UUID()
        let title: String
        let release: Date
        let link: URL
    }

    /// How a UI test knows that the sheet is up.
    static let accessibilityIdentifier = "calendarSheet"

    let entry: Entry
    let close: @MainActor () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(close: close) }

    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let store = EKEventStore()
        let event = EKEvent(eventStore: store)
        // The words and the half hour are those of the web's own calendar file.
        event.title = "Out now: \(entry.title)"
        event.startDate = entry.release
        event.endDate = entry.release.addingTimeInterval(30 * 60)
        // Without a zone the event would keep its hour, and not its moment, when the person travels.
        event.timeZone = .current
        event.url = entry.link
        event.notes = "Read it: \(entry.link.absoluteString)"
        event.addAlarm(EKAlarm(relativeOffset: 0))
        let controller = EKEventEditViewController()
        controller.eventStore = store
        controller.event = event
        controller.editViewDelegate = context.coordinator
        controller.view.accessibilityIdentifier = Self.accessibilityIdentifier
        return controller
    }

    func updateUIViewController(_ controller: EKEventEditViewController, context: Context) {}

    /// The sheet does not close itself.
    final class Coordinator: NSObject, EKEventEditViewDelegate {
        private let close: @MainActor () -> Void

        init(close: @escaping @MainActor () -> Void) {
            self.close = close
        }

        func eventEditViewController(_ controller: EKEventEditViewController,
                                     didCompleteWith action: EKEventEditViewAction) {
            // UIKit calls its delegates on the main thread.
            MainActor.assumeIsolated { close() }
        }
    }
}

extension View {
    /// Shows the sheet while `entry` is set. A link that arrives meanwhile waits until it has closed.
    func calendarSheet(_ entry: Binding<CalendarSheet.Entry?>) -> some View {
        sheet(item: entry) { shown in
            CalendarSheet(entry: shown) { entry.wrappedValue = nil }
                .ignoresSafeArea()
                // Its own Cancel asks before it throws away what was typed; a swipe would not.
                .interactiveDismissDisabled()
        }
        .holdsLinks(while: entry.wrappedValue != nil, key: "calendar")
    }
}
