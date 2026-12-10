import SwiftUI

/// The first story page stands alone. Subsequent spreads are pages 2–3, 4–5, etc.
/// The selected page stays independent of the spread that contains it.
struct ComicSpreadPagination: Equatable {
    let current: Int
    let count: Int
    let usesSpreads: Bool

    var visible: Range<Int> {
        guard (0..<max(0, count)).contains(current) else { return 0..<0 }
        guard usesSpreads, current > 0 else { return current..<(current + 1) }
        let first = 1 + ((current - 1) / 2) * 2
        return first..<(first + min(2, count - first))
    }

    var previous: Int? {
        let first = visible.lowerBound
        guard first > 0 else { return nil }
        return max(0, first - (usesSpreads ? 2 : 1))
    }

    var next: Int? {
        let pages = visible
        return !pages.isEmpty && pages.upperBound < count ? pages.upperBound : nil
    }
}

struct AdaptiveComicPage: View {
    let pages: [ComicPage]
    let palette: Int
    let current: Int
    let onSelectPage: (Int) -> Void
    let onSpreadModeChange: (Bool) -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.horizontalSizeClass) private var widthClass
    @ScaledMetric(relativeTo: .body) private var minimumPageWidth: CGFloat = 244

    var body: some View {
        GeometryReader { geometry in
            let layout = ComicReadingArea(
                size: geometry.size,
                division: activeDivision(in: geometry),
                minimumPageWidth: minimumPageWidth,
                allowsSpreads: widthClass != .compact && !typeSize.isAccessibilitySize
            )
            let pagination = ComicSpreadPagination(current: current, count: pages.count, usesSpreads: layout.hasSpread)
            let visible = pagination.visible

            ZStack(alignment: .topLeading) {
                ForEach(visible, id: \.self) { index in
                    let isPair = visible.count == 2
                    let region = isPair ? (index == visible.lowerBound ? layout.leading : layout.trailing) : layout.single
                    ScrollView {
                        VStack(spacing: 0) {
                            if isPair {
                                Button {
                                    onSelectPage(index)
                                } label: {
                                    HStack {
                                        Text("Page \(index + 1)")
                                        if current == index {
                                            Image(systemName: "checkmark.circle.fill").accessibilityHidden(true)
                                        }
                                    }
                                    .frame(minHeight: 44)
                                }
                                .buttonStyle(.plain)
                                .font(.subheadline.weight(.semibold).monospacedDigit())
                                .accessibilityAddTraits(index == current ? .isSelected : [])
                                .accessibilityHint("Keep this page when returning to a single page.")
                            }
                            ComicPageView(page: pages[index], palette: palette)
                        }
                        .foregroundStyle(StudioTheme.ink)
                        .frame(maxWidth: 660)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                    }
                    .id(pages[index].id)
                    .frame(width: region.width, height: region.height)
                    .padding(.leading, region.minX)
                    .padding(.top, region.minY)
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
            .onChange(of: layout.hasSpread, initial: true) { _, usesSpreads in
                onSpreadModeChange(usesSpreads)
            }
        }
    }

    private func activeDivision(in geometry: GeometryProxy) -> CGRect? {
        if #available(iOS 27.1, macCatalyst 27.1, macOS 27.1, *) {
            // The default mirroring matches the leading-edge coordinates used for placement.
            return geometry.reservedRegions(kind: .division).map(\.frame).first {
                !$0.intersection(CGRect(origin: .zero, size: geometry.size)).isEmpty
            }
        }
        return nil
    }
}

private struct ComicReadingArea {
    let leading: CGRect
    let trailing: CGRect
    let single: CGRect
    let hasSpread: Bool

    init(size: CGSize, division: CGRect?, minimumPageWidth: CGFloat, allowsSpreads: Bool) {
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
}
