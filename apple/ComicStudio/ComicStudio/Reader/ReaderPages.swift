import ImageIO
import SwiftUI
import UIKit

/// The page or spread on screen (R56) above the bottom bar. Kit/Reading decides which pages show and where
/// (`ComicSpreadPagination`, `ComicReadingArea`); a horizontal swipe or a fold on an iPhone Duo turns the page in the
/// book's reading direction. Each page shows its artwork (or a story page around it), with Read to Me's highlight
/// applied (`NarrationHighlight`), and its transcript control (`TranscriptPanel`). Read to Me gets one
/// `ReadToMeContext` (the book, the pages, the current page, the edition and a way to turn the page); its player,
/// control and lifetime are in `ReadToMeBar`.
@MainActor
struct ReaderPages: View {
    let book: PublishedBook
    let pages: [PublishedBookPage]
    let index: Int
    let language: String
    let isReading: Bool
    let select: (PublishedBookPage) -> Void
    let choosePage: () -> Void
    let openOriginal: (PublishedBookPage) -> Void
    let openWeb: (PublishedBookPage) -> Void
    let reload: () -> Void

    @State private var usesSpreads = false
    @State private var readingFocus = false
    /// Pages whose transcript is open. An explicit control rather than a DisclosureGroup, so the
    /// button reads the same to VoiceOver (and to UI tests) on iOS 17 through iOS 26.
    @State private var openTranscripts: Set<String> = []
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var minimumWidth: CGFloat = 244

    private var palette: ReaderPalette { ReaderPalette(colorScheme: colorScheme) }

    var body: some View {
        let readToMe = ReadToMeContext(book: book, pages: pages, index: index, language: language,
                                       isReading: isReading, turn: select)
        VStack(spacing: 0) {
            GeometryReader { geometry in
                let layout = ComicReadingArea(size: geometry.size, division: activeDivision(in: geometry),
                                              minimumPageWidth: minimumWidth,
                                              allowsSpreads: widthClass != .compact && !typeSize.isAccessibilitySize)
                let navigation = ComicSpreadPagination(current: index, count: pages.count, usesSpreads: layout.hasSpread)
                let visible = navigation.visible
                ZStack(alignment: .topLeading) {
                    ForEach(visible, id: \.self) { position in
                        let region = layout.region(for: position, in: visible, rightToLeft: book.isRightToLeft)
                        pageView(pages[position], paired: visible.count > 1)
                            .id(pages[position].id)
                            .frame(width: region.width, height: region.height)
                            .padding(.leading, region.minX)
                            .padding(.top, region.minY)
                    }
                }
                .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
                .contentShape(Rectangle())
                .simultaneousGesture(DragGesture(minimumDistance: 32).onEnded { drag in
                    let horizontal = drag.translation.width
                    guard abs(horizontal) >= 48, abs(horizontal) > abs(drag.translation.height) * 1.5 else { return }
                    let forward = book.isRightToLeft ? horizontal > 0 : horizontal < 0
                    if let destination = forward ? navigation.next : navigation.previous {
                        select(pages[destination])
                    }
                })
                .foldPageTurning(page: index, canAdvance: navigation.next != nil, isReading: isReading) {
                    if let next = navigation.next { select(pages[next]) }
                }
                .onChange(of: layout.hasSpread, initial: true) { _, spread in usesSpreads = spread }
            }
            ReaderPageControls(book: book, pages: pages, index: index,
                               navigation: ComicSpreadPagination(current: index, count: pages.count,
                                                                 usesSpreads: usesSpreads),
                               palette: palette, readingFocus: $readingFocus, readToMe: readToMe,
                               select: select, choosePage: choosePage)
        }
        .background(palette.paper)
        .toolbarBackground(palette.paper, for: .navigationBar)
        .toolbar(readingFocus ? .hidden : .visible, for: .navigationBar)
        .readToMeLifecycle(readToMe)
    }

    private func pageView(_ page: PublishedBookPage, paired: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if paired {
                    Button { select(page) } label: {
                        HStack {
                            Text(page.readerLabel)
                            if pages[index].id == page.id {
                                Image(systemName: "checkmark.circle.fill").accessibilityHidden(true)
                            }
                        }
                        .frame(minHeight: 44)
                    }
                    .accessibilityAddTraits(pages[index].id == page.id ? .isSelected : [])
                    .accessibilityHint("Keep this page when the spread closes.")
                }
                if page.isWithheld {
                    Label("Artwork withheld", systemImage: "eye.slash")
                } else if page.needsWebRenderer {
                    Button("Read original layout", systemImage: "book") { openOriginal(page) }
                        .buttonStyle(.borderedProminent)
                    Text("The web reader preserves this comic’s artwork and lettering.")
                        .font(.subheadline).foregroundStyle(.secondary)
                } else if let url = page.imageURL {
                    let art = ReaderArtwork(url: url, label: page.readerLabel + " artwork",
                                            reload: reload, openWeb: { openWeb(page) })
                        .narrationHighlight(page: page)
                    if let plate = page.storyPlate {
                        PublishedStoryPage(plate: plate) { art }
                    } else {
                        art
                    }
                } else {
                    Label("Artwork unavailable", systemImage: "photo")
                        .foregroundStyle(.secondary)
                    Button("Open web reader") { openWeb(page) }
                }
                if !page.isWithheld && !page.transcriptRuns.isEmpty {
                    ReaderTranscriptPanel(page: page, language: language, ink: palette.ink, readingFocus: readingFocus,
                                          openTranscripts: $openTranscripts)
                }
            }
            .frame(maxWidth: 700, alignment: .leading)
            .foregroundStyle(palette.ink)
            .padding(.horizontal, readingFocus ? 0 : 8)
            .padding(.vertical, readingFocus ? 0 : 6)
            .frame(maxWidth: .infinity)
        }
    }
}

/// One page's artwork, decoded off the main actor at no more than 2,600 pixels on its long edge. A failure offers
/// Reload comic and Open web reader.
struct ReaderArtwork: View {
    @Environment(\.publicationContent) private var content
    let url: URL
    let label: String
    let reload: () -> Void
    let openWeb: () -> Void

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFit().accessibilityLabel(label)
            } else if failed {
                VStack(alignment: .leading) {
                    Label("Artwork couldn’t load", systemImage: "photo")
                    Button("Reload comic", action: reload)
                    Button("Open web reader", action: openWeb)
                }
            } else {
                ProgressView("Loading artwork…").frame(maxWidth: .infinity, minHeight: 140)
            }
        }
        .task(id: url) {
            image = nil
            failed = false
            do {
                let bytes = try await content.loadArtwork(url)
                let picture = try await Task.detached(priority: .userInitiated) {
                    guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                            kCGImageSourceCreateThumbnailFromImageAlways: true,
                            kCGImageSourceCreateThumbnailWithTransform: true,
                            kCGImageSourceThumbnailMaxPixelSize: 2600
                          ] as CFDictionary) else { throw URLError(.cannotDecodeContentData) }
                    return UIImage(cgImage: thumbnail)
                }.value
                if !Task.isCancelled { image = picture }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }
}

/// The reader's paper, ink and accent: the studio's colours in light mode and the system's in dark mode.
struct ReaderPalette {
    let paper: Color
    let ink: Color
    let accent: Color

    @MainActor
    init(colorScheme: ColorScheme) {
        paper = colorScheme == .dark ? Color(uiColor: .systemBackground) : StudioTheme.paper
        ink = colorScheme == .dark ? .primary : StudioTheme.ink
        accent = colorScheme == .dark ? .orange : StudioTheme.accent
    }
}

extension PublishedBookPage {
    /// The page's name in the reader's English chrome: "Cover" for page 0, else "Page n".
    var readerLabel: String {
        number == 0 ? "Cover" : "Page \(number)"
    }
}
