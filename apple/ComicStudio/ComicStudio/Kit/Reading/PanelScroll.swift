import Foundation

/// Read to me keeps the panel and the balloon being read in sight on a page longer than the screen.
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

    /// Where to scroll the page so that a balloon in a panel larger than the screen shows clear of the bars: no farther
    /// than it takes, and nil when it does already. One taller than the room starts at its top. The page's own ends stay
    /// clear of the camera and of Read to me's bar, so what is there is in sight too; the other bars hide while it reads.
    public static func reveal(_ balloon: ClosedRange<Double>, current: Double, screen: Double, above: Double, below: Double,
                              page: Double) -> Double? {
        guard screen - above - below > 0, page > screen else { return nil }
        let nearest = min(max(current, balloon.upperBound - (screen - below)), balloon.lowerBound - above)
        let target = min(max(0, nearest), page - screen)
        return abs(target - current) < 1 ? nil : target
    }
}
