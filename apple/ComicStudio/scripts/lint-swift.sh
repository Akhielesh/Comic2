#!/usr/bin/env bash
# Source rules the compilers cannot enforce for the Apple app (M1 plan D1, D3, D10, R6, R8, R102, D16):
#   - Kit (ComicStudio/Kit) imports only Foundation, and FoundationNetworking and CoreGraphics behind #if canImport
#     (Apple's CGRect, CGSize and CGPoint are Equatable only with CoreGraphics imported); its tests may also
#     import XCTest and ComicKit. Kit never imports Published, ReaderInteraction, SwiftUI, UIKit, Combine or
#     Synchronization, so it builds the same in the app, in Swift packages and on Linux.
#   - Every file in ComicStudio/Published starts with the guarded `import ComicKit`.
#   - No Swift file base name is used twice under ComicStudio/ (the app is one module).
#   - iOS 18 and iOS 26 APIs only in Design/ (the tab-bar types also in Shell/AppShell.swift and, until the shell
#     moves there, ComicStudioApp.swift).
#   - No undeclared required-reason API (file timestamps, disk space, active keyboards, App Group defaults) in app code.
#   - No print, debugPrint, dump or NSLog in Kit/, Account/ or Workspace/ (logging goes through Platform/Log.swift).
#   - Haptics only through Design/HapticVocabulary.swift.
#   - No calls of WebKit's Swift library: with them the app does not start in the iOS 18.4 and 18.5 simulators.
#   - UI tests look things up with `first`, not XCTest's slow `firstMatch`, and open and close the app with startApp
#     and quitApp.
#   - Every colour token in Design/DesignTokens.swift has its colour set.
#   - No third-party packages (R8).
# Usage: scripts/lint-swift.sh [--self-test]. Standard library Python 3 only; runs on Linux and macOS.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 - ${1+"$@"} <<'PYTHON'
import re
import shutil
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

KIT_IMPORTS = {"Foundation", "FoundationNetworking", "CoreGraphics"}
GUARDED_IMPORTS = {"FoundationNetworking", "CoreGraphics"}
KIT_TEST_IMPORTS = KIT_IMPORTS | {"XCTest", "ComicKit"}
PUBLISHED_HEADER = ["#if canImport(ComicKit)", "import ComicKit", "#endif"]
NO_LOGGING_DIRS = ("Kit", "Account", "Workspace")

# D3: APIs newer than the iOS 17 deployment target, used only through Design/ wrappers.
NEW_APIS = [
    (r"\.presentationSizing\s*\(", "presentationSizing (iOS 18): use dsFormSheetSizing()"),
    (r"\bnavigationTransition\s*\(", "navigationTransition (iOS 18): use dsZoomTransition(sourceID:in:)"),
    (r"\bmatchedTransitionSource\s*\(", "matchedTransitionSource (iOS 18): use dsZoomSource(id:in:)"),
    (r"\bScrollPosition\b", "ScrollPosition (iOS 18): use dsScrollPosition(id:)"),
    (r"\bonScrollGeometryChange\s*\(", "onScrollGeometryChange (iOS 18): use dsOnScrolledPastTop(_:)"),
    (r"\bglassEffect\s*\(|\bGlassEffectContainer\b|\.glass(?:Prominent)?\b", "Liquid Glass (iOS 26): use dsGlassButtonStyle()"),
    (r"\btabBarMinimizeBehavior\s*\(", "tabBarMinimizeBehavior (iOS 26): use dsMinimizeTabBarOnScroll()"),
    (r"\btabViewBottomAccessory\s*\(", "tabViewBottomAccessory (iOS 26): add a wrapper in Design/Availability.swift"),
    (r"\bDeclaredAgeRange\b|\bAgeRangeService\b", "Declared Age Range (iOS 26): add a wrapper in Design/Availability.swift"),
]
TAB_APIS = [(r"\bTab\s*\(|\bTabSection\b|\.sidebarAdaptable\b",
             "Tab, TabSection and sidebarAdaptable (iOS 18) belong in Shell/AppShell.swift's iOS 18 branch")]
TAB_FILES = {"Shell/AppShell.swift", "ComicStudioApp.swift"}

# R6: the privacy manifest declares only UserDefaults (CA92.1) and system boot time (35F9.1). These cover Apple's
# file-timestamp, disk-space and active-keyboard lists: the resource and attribute keys, statfs, statvfs, fstatfs,
# fstatvfs, stat, lstat, fstat, fstatat, getattrlist, fgetattrlist, getattrlistat and getattrlistbulk.
REASON_APIS = [
    (r"(?i)creationdate|modificationdate|accessdate", "file timestamps (a required-reason API the manifest does not declare)"),
    (r"volume(?:Available|Total)Capacity|\bsystem(?:Free)?Size\b|\bf?statv?fs\s*\(",
     "disk space (a required-reason API the manifest does not declare)"),
    (r"\b[lf]?stat(?:at)?\s*\(|\bf?getattrlist(?:bulk|at)?\s*\(",
     "file metadata (a required-reason API the manifest does not declare)"),
    (r"activeInputModes", "active keyboards (a required-reason API the manifest does not declare)"),
    (r"UserDefaults\s*\(\s*suiteName\s*:", "an App Group defaults suite (needs reason 1C8F.1); use a file in the group container"),
]
LOGGING = r"\b(?:print|debugPrint|dump|NSLog)\s*\("
HAPTICS = (r"\bUI(?:Impact|Selection|Notification)?FeedbackGenerator\b|\bCHHapticEngine\b|\bsensoryFeedback\s*\(",
           "haptics go through dsHaptic(_:trigger:) in Design/HapticVocabulary.swift (R102)")
HAPTICS_FILE = "Design/HapticVocabulary.swift"
# WebKit bug 293831: every call that WebKit marks NS_REFINED_FOR_SWIFT.
WEBKIT_LIBRARY = (r"\b(?:callAsyncJavaScript|evaluateJavaScript|createPDF|createWebArchiveData)\s*\("
                  r"|\bWKPDFConfiguration\b|\bproxyConfigurations\b",
                  "WebKit's Swift library keeps the app from starting in the iOS 18.5 simulator: "
                  "use runScript (Workspace/PageScript.swift)")
SLOW_LOOKUP = (r"\bfirstMatch\b", "use first (UITestSupport.swift): firstMatch takes about 30 s a question on a busy CI Mac")
APP_LIFE = (r"\.(?:launch|terminate)\s*\(\s*\)",
            "use startApp and quitApp (UITestSupport.swift): XCTest can miss that the app has closed")
APP_LIFE_FILE = "UITestSupport.swift"
# Apple's compilers gave up on a chain of 26 modifiers with 13 onChange, and took one of 23 with 9.
CHAIN_LIMIT, CHANGES_LIMIT = 20, 8
LONG_CHAIN = "modifiers in one expression ({} onChange), more than Apple's compilers can be relied on to solve; put some in a function"
IMPORT = re.compile(r"^[ \t]*(?:@\w+(?:\([^)\n]*\))?[ \t]+)*import[ \t]+"
                    r"(?:(?:typealias|struct|class|enum|protocol|let|var|func)[ \t]+)?([A-Za-z_]\w*)", re.M)


def blank(text):
    return "".join("\n" if ch == "\n" else " " for ch in text)


def strip_code(source):
    """Blank comments (nested block comments too) and the contents of string literals, keeping every line, so the
    rules see only code."""
    out, i, n, depth = [], 0, len(source), 0
    while i < n:
        two = source[i:i + 2]
        if depth:
            if two == "/*":
                depth, i = depth + 1, i + 2
                out.append("  ")
            elif two == "*/":
                depth, i = depth - 1, i + 2
                out.append("  ")
            else:
                out.append(blank(source[i]))
                i += 1
            continue
        if two == "//":
            end = source.find("\n", i)
            end = n if end < 0 else end
            out.append(blank(source[i:end]))
            i = end
            continue
        if two == "/*":
            depth, i = 1, i + 2
            out.append("  ")
            continue
        opening = re.match(r'(#*)("""|")', source[i:i + 12]) if source[i] in '#"' else None
        if opening:
            hashes, quote = opening.groups()
            close, j = quote + hashes, i + opening.end()
            while j < n:
                if source.startswith(close, j):
                    break
                if quote == '"' and source[j] == "\n":
                    break
                j += 2 if (source[j] == "\\" and not hashes) else 1
            body_end = j
            if source.startswith(close, j):
                j += len(close)
            out.append(source[i:i + opening.end()] + blank(source[i + opening.end():body_end]) + source[body_end:j])
            i = j
            continue
        out.append(source[i])
        i += 1
    return "".join(out)


def line_of(text, index):
    return text.count("\n", 0, index) + 1


def long_chains(text):
    """The first line, the modifiers and the onChange of every chain that is over a limit."""
    open_chains, found = {}, []

    def close(indent):
        first, count, changes = open_chains.pop(indent)
        if count > CHAIN_LIMIT or changes > CHANGES_LIMIT:
            found.append((first, count, changes))

    for number, line in enumerate(text.split("\n"), 1):
        words = line.lstrip(" ")
        if not words:
            continue
        indent = len(line) - len(words)
        for deeper in [key for key in open_chains if key > indent]:
            close(deeper)
        if re.match(r"\.[a-z]", words):
            first, count, changes = open_chains.get(indent, (number, 0, 0))
            open_chains[indent] = (first, count + 1, changes + words.startswith(".onChange"))
        elif indent in open_chains and words[0] not in "})]#":
            close(indent)
    for indent in list(open_chains):
        close(indent)
    return found


def lint(root):
    root = Path(root)
    app = root / "ComicStudio"
    problems = []

    def report(path, line, message):
        problems.append(f"{path.relative_to(root).as_posix()}:{line}: {message}")

    sources = sorted(app.rglob("*.swift")) if app.is_dir() else []
    code = {path: strip_code(path.read_text(encoding="utf-8")) for path in sources}

    # D10: one module, so one file per base name.
    by_name = defaultdict(list)
    for path in sources:
        by_name[path.name].append(path)
    for name, paths in sorted(by_name.items()):
        if len(paths) > 1:
            listed = ", ".join(p.relative_to(root).as_posix() for p in paths)
            report(paths[1], 1, f"{name} is used by more than one file ({listed}); Swift needs unique file names")

    def check_imports(path, text, allowed):
        lines = text.split("\n")
        for match in IMPORT.finditer(text):
            module, line = match.group(1), line_of(text, match.start())
            if module not in allowed:
                report(path, line, f"imports {module}; Kit code may import only {', '.join(sorted(allowed))}")
            elif module in GUARDED_IMPORTS:
                previous = next((l.strip() for l in reversed(lines[:line - 1]) if l.strip()), "")
                if previous != f"#if canImport({module})":
                    report(path, line, f"import {module} only inside #if canImport({module})")

    kit = app / "Kit"
    for path in sources:
        relative = path.relative_to(app).as_posix()
        text = code[path]
        if path.is_relative_to(kit):
            check_imports(path, text, KIT_IMPORTS)
        if relative.startswith("Published/"):
            head = path.read_text(encoding="utf-8").split("\n")[:3]
            if [line.rstrip() for line in head] != PUBLISHED_HEADER:
                report(path, 1, "a Published file starts with #if canImport(ComicKit) / import ComicKit / #endif (D1)")
        rules = []
        if not relative.startswith("Design/"):
            rules += NEW_APIS
            if relative not in TAB_FILES:
                rules += TAB_APIS
        rules += REASON_APIS
        if relative.split("/")[0] in NO_LOGGING_DIRS:
            rules.append((LOGGING, "no print, debugPrint, dump or NSLog here; log through Platform/Log.swift (D16)"))
        if relative != HAPTICS_FILE:
            rules.append(HAPTICS)
        rules.append(WEBKIT_LIBRARY)
        for pattern, message in rules:
            for match in re.finditer(pattern, text):
                report(path, line_of(text, match.start()), message)
        for first, count, changes in long_chains(text):
            report(path, first, f"{count} {LONG_CHAIN.format(changes)}")

    tests = root / "Tests" / "ComicKitTests"
    for path in sorted(tests.rglob("*.swift")) if tests.is_dir() else []:
        check_imports(path, strip_code(path.read_text(encoding="utf-8")), KIT_TEST_IMPORTS)

    ui_tests = root / "ComicStudioUITests"
    for path in sorted(ui_tests.rglob("*.swift")) if ui_tests.is_dir() else []:
        text = strip_code(path.read_text(encoding="utf-8"))
        for match in re.finditer(SLOW_LOOKUP[0], text):
            report(path, line_of(text, match.start()), SLOW_LOOKUP[1])
        for match in re.finditer(APP_LIFE[0], text) if path.name != APP_LIFE_FILE else []:
            report(path, line_of(text, match.start()), APP_LIFE[1])

    # R100: every token names a colour set that exists.
    tokens = app / "Design" / "DesignTokens.swift"
    if tokens.is_file():
        raw = tokens.read_text(encoding="utf-8")
        for match in re.finditer(r'(?:Color|token)\(\s*"([^"]+)"', raw):
            if not (app / "Assets.xcassets" / f"{match.group(1)}.colorset" / "Contents.json").is_file():
                report(tokens, line_of(raw, match.start()), f"no colour set named {match.group(1)} in Assets.xcassets")

    # R8: no third-party packages.
    project = root / "ComicStudio.xcodeproj" / "project.pbxproj"
    if project.is_file() and re.search(r"XC(?:Remote|Local)SwiftPackageReference", project.read_text(encoding="utf-8")):
        report(project, 1, "the app takes no Swift packages (R8)")
    package = root / "Package.swift"
    if package.is_file() and re.search(r"\.package\s*\(", strip_code(package.read_text(encoding="utf-8"))):
        report(package, 1, "Package.swift takes no dependencies (R8)")
    return problems


# ---------------------------------------------------------------------------------------------------------------
# Self-test: each rule must fire on a tree that breaks it, and a clean tree must pass.

CLEAN = {
    "Package.swift": "// swift-tools-version: 5.9\nimport PackageDescription\nlet package = Package(name: \"P\")\n",
    "ComicStudio.xcodeproj/project.pbxproj": "// !$*UTF8*$!\n{}\n",
    "ComicStudio/Kit/Core/Hosts.swift": "import Foundation\n#if canImport(FoundationNetworking)\nimport FoundationNetworking\n"
                                        "#endif\n// print(\"in a comment\")\nlet note = \"print( in a string\"\n",
    "ComicStudio/Published/Catalog.swift": "#if canImport(ComicKit)\nimport ComicKit\n#endif\nimport Foundation\n",
    "ComicStudio/Design/DesignTokens.swift": "import SwiftUI\nenum DSColor { static let ink = Color(\"Ink\") }\n",
    "ComicStudio/Design/Availability.swift": "import SwiftUI\nextension View { func a() -> some View { "
                                             "presentationSizing(.form).buttonStyle(.glass) } }\n",
    "ComicStudio/Design/HapticVocabulary.swift": "import SwiftUI\nlet x = Text(\"\").sensoryFeedback(.success, trigger: 1)\n",
    "ComicStudio/Workspace/PageScript.swift": "import WebKit\nlet v = try await web.__callAsyncJavaScript(\"x\")\n",
    "ComicStudio/ComicStudioApp.swift": "import SwiftUI\nlet t = Tab(\"Library\", systemImage: \"books\") { }\n",
    "ComicStudio/Assets.xcassets/Ink.colorset/Contents.json": "{}\n",
    "Tests/ComicKitTests/HostsTests.swift": "import XCTest\n@testable import ComicKit\n",
}

BROKEN = [
    ({"ComicStudio/Kit/Core/Bad.swift": "import SwiftUI\n"}, "Kit/Core/Bad.swift:1: imports SwiftUI"),
    ({"ComicStudio/Kit/Core/Bad.swift": "import Combine\n"}, "imports Combine"),
    ({"ComicStudio/Kit/Core/Bad.swift": "@preconcurrency import Synchronization\n"}, "imports Synchronization"),
    ({"ComicStudio/Kit/Core/Bad.swift": "import Foundation\nimport FoundationNetworking\n"},
     "Bad.swift:2: import FoundationNetworking only inside"),
    ({"ComicStudio/Kit/Core/Bad.swift": "import Foundation\nimport CoreGraphics\n"},
     "Bad.swift:2: import CoreGraphics only inside"),
    ({"ComicStudio/Kit/Core/Bad.swift": "import struct PublishedComicContract.Thing\n"}, "imports PublishedComicContract"),
    ({"Tests/ComicKitTests/BadTests.swift": "import XCTest\nimport PublishedComicContract\n"},
     "BadTests.swift:2: imports PublishedComicContract"),
    ({"ComicStudio/Published/New.swift": "import Foundation\n"}, "Published/New.swift:1: a Published file starts with"),
    ({"ComicStudio/Library/Hosts.swift": "import Foundation\n"}, "Hosts.swift is used by more than one file"),
    ({"ComicStudio/Library/Shelf.swift": "import SwiftUI\nlet v = Text(\"\")\n    .presentationSizing(.form)\n"},
     "Library/Shelf.swift:3: presentationSizing"),
    ({"ComicStudio/Library/Shelf.swift": "let p = ScrollPosition(edge: .top)\n"}, "ScrollPosition (iOS 18)"),
    ({"ComicStudio/Library/Shelf.swift": "let v = Button(\"x\") {}.buttonStyle(.glass)\n"}, "Liquid Glass"),
    ({"ComicStudio/Library/Shelf.swift": "let v = x.navigationTransition(.zoom(sourceID: 1, in: n))\n"},
     "navigationTransition"),
    ({"ComicStudio/Library/Shelf.swift": "let t = Tab(\"A\", systemImage: \"a\") {}\n"}, "Shelf.swift:1: Tab, TabSection"),
    ({"ComicStudio/Library/Cache.swift": "let k = URLResourceKey.contentModificationDateKey\n"}, "file timestamps"),
    ({"ComicStudio/Library/Cache.swift": "let d = attributes[.modificationDate]\n"}, "file timestamps"),
    ({"ComicStudio/Library/Cache.swift": "let k = URLResourceKey.volumeAvailableCapacityForImportantUsageKey\n"},
     "disk space"),
    ({"ComicStudio/Library/Cache.swift": "let k = URLResourceKey.volumeTotalCapacityKey\n"}, "disk space"),
    ({"ComicStudio/Library/Cache.swift": "let n = try FileManager.default.attributesOfFileSystem(forPath: p)[.systemSize]\n"},
     "disk space"),
    ({"ComicStudio/Library/Cache.swift": "let r = fstatfs(fd, &buffer)\n"}, "disk space"),
    ({"ComicStudio/Library/Cache.swift": "let r = fstatat(dir, name, &s, 0)\n"}, "file metadata"),
    ({"ComicStudio/Library/Cache.swift": "let r = getattrlistbulk(fd, &list, buffer, size, 0)\n"}, "file metadata"),
    ({"ComicStudio/Library/Cache.swift": "let d = UserDefaults(suiteName: \"group.x\")\n"}, "App Group defaults"),
    ({"ComicStudio/Library/Cache.swift": "let m = UITextInputMode.activeInputModes\n"}, "active keyboards"),
    ({"ComicStudio/Account/Vault.swift": "func f() { print(token) }\n"}, "Account/Vault.swift:1: no print"),
    ({"ComicStudio/Kit/Core/Noisy.swift": "import Foundation\nfunc f() { NSLog(\"x\") }\n"}, "Noisy.swift:2: no print"),
    ({"ComicStudio/Reader/Fold.swift": "let g = UIImpactFeedbackGenerator(style: .light)\n"}, "haptics go through"),
    ({"ComicStudio/Reader/Fold.swift": "let v = Text(\"\").sensoryFeedback(.selection, trigger: 1)\n"},
     "haptics go through"),
    ({"ComicStudio/Workspace/Page.swift": "let v = try await web.callAsyncJavaScript(\"x\", contentWorld: .page)\n"},
     "Page.swift:1: WebKit's Swift library"),
    ({"ComicStudioUITests/SlowTests.swift": "let b = app.buttons.firstMatch\n"}, "SlowTests.swift:1: use first"),
    ({"ComicStudioUITests/OpenTests.swift": "app.launch()\n"}, "OpenTests.swift:1: use startApp"),
    ({"ComicStudioUITests/OpenTests.swift": "\napp.terminate()\n"}, "OpenTests.swift:2: use startApp"),
    ({"ComicStudio/Design/DesignTokens.swift": "let c = Color(\"Missing\")\n"}, "no colour set named Missing"),
    ({"ComicStudio/Long.swift": "let view = page\n" + "    .padding()\n" * 21}, "21 modifiers in one expression (0 onChange)"),
    ({"ComicStudio/Long.swift": "let view = page\n" + "    .onChange(of: a) {\n        b()\n    }\n" * 9},
     "9 modifiers in one expression (9 onChange)"),
    ({"ComicStudio.xcodeproj/project.pbxproj": "/* XCRemoteSwiftPackageReference */\n"}, "takes no Swift packages"),
    ({"Package.swift": "let package = Package(name: \"P\", dependencies: [.package(url: \"u\", exact: \"1.0.0\")])\n"},
     "takes no dependencies"),
]


def make_tree(files):
    root = Path(tempfile.mkdtemp(prefix="lint-swift-"))
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(body, encoding="utf-8")
    return root


def self_test():
    results, roots = [], []
    try:
        root = make_tree(CLEAN)
        roots.append(root)
        found = lint(root)
        results.append(("a clean tree passes" + (": " + "; ".join(found) if found else ""), not found))
        for change, expected in BROKEN:
            root = make_tree({**CLEAN, **change})
            roots.append(root)
            found = lint(root)
            results.append((f"finds {expected!r}", any(expected in problem for problem in found)))
    finally:
        for root in roots:
            shutil.rmtree(root, ignore_errors=True)
    for label, ok in results:
        print(("ok    " if ok else "FAIL  ") + label)
    failed = sum(1 for _, ok in results if not ok)
    print(f"{len(results) - failed} of {len(results)} lint checks passed.")
    return 1 if failed else 0


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    if argv:
        print("Usage: scripts/lint-swift.sh [--self-test]", file=sys.stderr)
        return 2
    problems = lint(Path.cwd())
    for problem in problems:
        print(problem)
    if problems:
        print(f"lint-swift: {len(problems)} problem(s).", file=sys.stderr)
        return 1
    print("lint-swift: ok")
    return 0


sys.exit(main(sys.argv[1:]))
PYTHON
