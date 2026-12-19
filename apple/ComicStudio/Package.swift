// swift-tools-version: 5.9
import PackageDescription

// The app compiles ComicStudio/ as one module (Xcode's synchronized folder). This package builds three parts of it as
// separate modules so their logic is tested on macOS and Linux: ComicKit (pure Foundation logic, ComicStudio/Kit),
// the published-comic contract (ComicStudio/Published, which uses ComicKit through a guarded import) and the fold
// recognizer. Kit never imports the other two (scripts/lint-swift.sh).
let package = Package(
    name: "PublishedComicContract",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "ReaderInteraction", targets: ["ReaderInteraction"])
    ],
    targets: [
        .target(name: "ComicKit", path: "ComicStudio/Kit"),
        .target(name: "PublishedComicContract", dependencies: ["ComicKit"], path: "ComicStudio/Published"),
        .target(name: "ReaderInteraction", path: "ComicStudio/ReaderInteraction"),
        .testTarget(
            name: "ComicKitTests",
            dependencies: ["ComicKit"],
            path: "Tests/ComicKitTests",
            resources: [.process("Fixtures")]
        ),
        .testTarget(
            name: "PublishedComicTests",
            dependencies: ["PublishedComicContract", "ComicKit"],
            path: "Tests/PublishedComicTests",
            resources: [.process("Fixtures")]
        ),
        .testTarget(
            name: "ReaderInteractionTests",
            dependencies: ["ReaderInteraction"],
            path: "Tests/ReaderInteractionTests"
        )
    ]
)
