import Foundation
#if canImport(CoreGraphics)
import CoreGraphics // CGRect is Equatable only with CoreGraphics on Apple platforms
#endif

/// Where pages sit in the reading area (R56). Coordinates start at the leading edge, as the views place them.
///
/// - No fold: a 12-point gutter splits the area into a leading and a trailing half. A spread shows when spreads are
///   allowed and both halves are at least `minimumPageWidth` wide; a single page uses the whole area.
/// - A vertical fold (a book posture) is the gutter, so the two pages of a spread meet at the hinge; a single page
///   uses the wider side and never lies across the fold.
/// - A horizontal fold (a seated or tabletop posture) never shows a spread: one page uses the taller part, clear of
///   the fold.
public struct ComicReadingArea: Equatable {
    public let leading: CGRect
    public let trailing: CGRect
    public let single: CGRect
    public let hasSpread: Bool

    /// `division` is the fold region in the area's coordinates, or nil without a fold. Callers pass only a fold that
    /// meets the area (`activeDivision(in:)`).
    public init(size: CGSize, division: CGRect?, minimumPageWidth: CGFloat, allowsSpreads: Bool) {
        let bounds = CGRect(origin: .zero, size: size)
        var usable = bounds
        let divider: CGRect
        if let fold = division?.intersection(bounds), !fold.isEmpty {
            if fold.height > fold.width {
                divider = fold
            } else {
                // In a seated pose, keep the scrolling page clear of the horizontal fold.
                let top = CGRect(x: 0, y: 0, width: size.width, height: fold.minY)
                let bottom = CGRect(x: 0, y: fold.maxY, width: size.width, height: size.height - fold.maxY)
                single = top.height >= bottom.height ? top : bottom
                leading = single
                trailing = .zero
                hasSpread = false
                return
            }
        } else {
            let gutter = min(12, size.width)
            divider = CGRect(x: (size.width - gutter) / 2, y: 0, width: gutter, height: size.height)
        }
        leading = CGRect(x: 0, y: 0, width: divider.minX, height: size.height)
        trailing = CGRect(x: divider.maxX, y: 0, width: size.width - divider.maxX, height: size.height)
        if division != nil && divider.height > divider.width {
            usable = leading.width >= trailing.width ? leading : trailing
        }
        single = usable
        hasSpread = allowsSpreads && min(leading.width, trailing.width) >= minimumPageWidth
    }

    /// The frame for the page at `position` among the `visible` positions: `single` for one page; for a spread, the
    /// earlier page on the leading side, or on the trailing side when the book reads right to left.
    public func region(for position: Int, in visible: Range<Int>, rightToLeft: Bool) -> CGRect {
        guard visible.count > 1 else { return single }
        let first = position == visible.lowerBound
        return (rightToLeft ? !first : first) ? leading : trailing
    }

    /// How large a page shown whole is at `position`, `aspect` being its width over its height. A page that stands alone
    /// has the whole area, also in a book that is laid out in spreads.
    public func wholePage(aspect: Double, at position: Int, in visible: Range<Int>, rightToLeft: Bool) -> CGSize {
        guard aspect > 0 else { return .zero }
        let room = region(for: position, in: visible, rightToLeft: rightToLeft)
        let width = min(Double(room.width), Double(room.height) * aspect)
        return CGSize(width: width, height: width / aspect)
    }
}
