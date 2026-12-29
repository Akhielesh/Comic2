import Foundation

/// Read to me keeps the panel being read in sight on a page longer than the screen.
public enum PanelScroll {
    /// Where to scroll the page so the panel shows clear of the bars, or nil when it already does. A panel with room to
    /// spare goes to the middle; a taller one starts at its top. `panel` is its top and bottom on the page, `current` how
    /// far the page is scrolled, and `above` and `below` what the bars cover of the screen, all in points.
    public static func offset(panel: ClosedRange<Double>, current: Double, screen: Double, above: Double, below: Double,
                              page: Double) -> Double? {
        let room = screen - above - below
        guard room > 0, page > screen else { return nil }
        if panel.lowerBound >= current + above, panel.upperBound <= current + screen - below { return nil }
        let spare = max(0, room - (panel.upperBound - panel.lowerBound))
        let target = min(max(0, panel.lowerBound - above - spare / 2), page - screen)
        return abs(target - current) < 1 ? nil : target
    }
}
