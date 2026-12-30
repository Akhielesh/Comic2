import Foundation

/// The way back after a jump (§ 5.1): with the page track, the list of pages, Home or End, or a tap on the clock. A turn
/// by one page or one spread is no jump.
public struct WayBack: Equatable, Sendable {
    /// Where the person was before the first of their jumps.
    public let place: ReaderPosition
    /// How far down that page, in a column.
    public let spot: ColumnPlan.Spot?

    public init(place: ReaderPosition, spot: ColumnPlan.Spot? = nil) {
        self.place = place
        self.spot = spot
    }

    /// What is offered once the reader goes from `here` to `target`; nil once nobody needs it any more. `offered` is what
    /// was offered until then.
    public static func after(_ offered: WayBack?, from here: WayBack, to target: ReaderPosition,
                             by source: ReaderTurnSource, in leaves: ReaderLeaves) -> WayBack? {
        func turns(from place: ReaderPosition) -> Int { abs(leaves.index(of: target) - leaves.index(of: place)) }
        // On the other page of an open spread nothing has turned.
        guard source.turnsPage, turns(from: here.place) > 0 else { return offered }
        guard source.canJump, turns(from: here.place) > 1 else { return nil }
        let first = offered ?? here
        // A second jump can lead there by itself.
        return turns(from: first.place) > 1 ? first : nil
    }

    /// What the button says. `title` is the name of a page that has one instead of a number.
    public static func words(number: Int, title: String?, isAtEnd: Bool) -> String {
        if isAtEnd { return "Back to the end" }
        if let title { return "Back to “\(title)”" }
        return number == 0 ? "Back to the cover" : "Back to page \(number)"
    }
}
