// swift-tools-version: 5.9
import PackageDescription

// The app compiles ComicStudio/ as one module (Xcode's synchronized folder). This package builds three parts of it as
// separate modules so their logic is tested on macOS and Linux: ComicKit (pure Foundation logic, ComicStudio/Kit),
// the published-comic contract (ComicStudio/Published, which uses ComicKit through a guarded import) and the fold
// recognizer. Kit never imports the other two (scripts/lint-swift.sh). On a Mac it also builds the lettering engine and
// its painter (ComicStudio/Lettering), which need JavaScriptCore and Core Text and nothing of the app.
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

#if os(macOS)
package.targets += [
    .target(
        name: "ComicLettering",
        dependencies: ["ComicKit"],
        path: "ComicStudio/Lettering",
        // The app finds them in its bundle, the tests in the source folder.
        exclude: ["LetteringEngine.txt", "LetterFaces.json", "LetterFaces.zip", "LetterCredits.json"]
    ),
    .testTarget(
        name: "LetteringTests",
        dependencies: ["ComicLettering", "ComicKit"],
        path: "Tests/LetteringTests",
        resources: [.copy("Pictures")]
    )
]
#endif
