#if DEBUG && targetEnvironment(simulator)
import SwiftUI
import UIKit

/// The UI tests' camera, which no simulator has (D6; `ComicStudioUITests/StudioCameraTests.swift`). With
/// `COMIC_UI_TEST_CAMERA_PAGES` set, a photo is there at once, and the document camera is a plain screen that has that
/// many pages already and can only save or cancel. The pictures are drawings made here: the page's own colour over white
/// paper. The real cameras, their permission and the system's scanner are not part of these tests. Release builds hold
/// none of this.
@MainActor
enum StudioCameraStandIn {
    static let pages = ProcessInfo.processInfo.environment["COMIC_UI_TEST_CAMERA_PAGES"].flatMap(Int.init)

    static var isOn: Bool { pages != nil }

    /// Larger than what the Studio takes, as a camera's pictures are.
    nonisolated static func drawing(_ index: Int) -> UIImage {
        let size = CGSize(width: 1_800, height: 2_400)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor(red: 1, green: 1, blue: 1, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor(red: index % 3 == 0 ? 0.8 : 0.1, green: index % 3 == 1 ? 0.8 : 0.1,
                    blue: index % 3 == 2 ? 0.8 : 0.1, alpha: 1).setFill()
            context.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height / 2))
        }
    }

    static func scanner(pages: Int, onEnd: @escaping (StudioPageScanner.Answer) -> Void) -> UIViewController {
        UIHostingController(rootView: StandInScanner(pages: pages, onEnd: onEnd))
    }
}

private struct StandInScanner: View {
    let pages: Int
    let onEnd: (StudioPageScanner.Answer) -> Void

    var body: some View {
        VStack(spacing: 24) {
            Text("Scanned pages: \(pages)")
            Button("Save") {
                onEnd(.pages(StudioScannedPages(count: pages, image: StudioCameraStandIn.drawing)))
            }
            .accessibilityIdentifier("standInScanner.save")
            Button("Cancel") { onEnd(.cancelled) }
                .accessibilityIdentifier("standInScanner.cancel")
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(DSColor.paper.ignoresSafeArea())
    }
}
#endif
