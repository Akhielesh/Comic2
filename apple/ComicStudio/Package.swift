// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PublishedComicContract",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "ReaderInteraction", targets: ["ReaderInteraction"])
    ],
    targets: [
        .target(name: "PublishedComicContract", path: "ComicStudio/Published"),
        .target(name: "ReaderInteraction", path: "ComicStudio/ReaderInteraction"),
        .testTarget(
            name: "PublishedComicTests",
            dependencies: ["PublishedComicContract"],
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
