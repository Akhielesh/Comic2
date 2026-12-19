#!/usr/bin/env python3
"""Choose the UI test classes a CI cell runs, how many tests must pass, and which design screenshots they attach.

Rules for ComicStudioUITests (README, Verification):
- Each file holds at most one `final class <Name>: XCTestCase`. Files without one (helpers) attach no screenshots.
- Files in subfolders count like the others (Xcode compiles the whole synchronized folder); class names stay unique.
- The class name's suffix decides where it runs:
    ...LiveTests   real network; the nightly job only, never a pull-request gate
    ...iPadTests   the ipad cell
    ...SmokeTests  every iPhone lane (smoke) and the full suite
    anything else  the full suite

Usage:
  ui_plan.py --select full|smoke|live|ipad [--shard k/n] [--tests DIR]
  ui_plan.py --self-test

--select prints three lines: the -only-testing arguments, the number of tests that must pass, and the names of the
design screenshots the selected classes attach (attachDesignScreenshot(app, named: "<name>")). `full` is the full and
smoke classes; `smoke` is the smoke classes, or the full and smoke classes while no smoke class exists. --shard k/n
keeps the classes at positions k-1, k-1+n, ... of the sorted list, so the n shards run every class exactly once.
Standard library only; runs on Linux and macOS.
"""

import argparse
import re
import shutil
import sys
import tempfile
from pathlib import Path

TARGET = "ComicStudioUITests"
DEFAULT_TESTS = Path(__file__).resolve().parent.parent / TARGET
KINDS = (("LiveTests", "live"), ("iPadTests", "ipad"), ("SmokeTests", "smoke"))
SELECTIONS = ("full", "smoke", "live", "ipad")

CLASS = re.compile(r"^[ \t]*(?:@\w+(?:\([^)\n]*\))?\s+)*(?:(?:final|public|internal|open)\s+)*"
                   r"class\s+([A-Za-z_]\w*)\s*:\s*XCTestCase\b", re.M)
TEST = re.compile(r"^[ \t]*(?:@\w+(?:\([^)\n]*\))?\s+)*((?:[a-z]+\s+)*)func\s+(test\w*)\s*\(\s*\)", re.M)
NOT_TESTS = {"private", "fileprivate", "static", "class"}
SCREENSHOT_CALL = re.compile(r"(?<!func )\battachDesignScreenshot\s*\(")
SCREENSHOT = re.compile(r"\battachDesignScreenshot\s*\(\s*[^,\n]+?\s*,\s*named:\s*\"([A-Za-z0-9-]+)\"\s*\)")


class PlanError(Exception):
    pass


class TestClass:
    def __init__(self, name, path, tests, screenshots):
        self.name, self.path, self.tests, self.screenshots = name, path, tests, screenshots

    @property
    def kind(self):
        for suffix, kind in KINDS:
            if self.name.endswith(suffix):
                return kind
        return "full"


def strip_comments(source):
    """Blank out Swift comments (nested block comments included) and multi-line string literals, so commented-out
    tests and classes are not counted; single-line literals stay for the screenshot names."""
    out, i, n, depth = [], 0, len(source), 0
    while i < n:
        two = source[i:i + 2]
        if depth:
            if two == "/*":
                depth, i = depth + 1, i + 2
            elif two == "*/":
                depth, i = depth - 1, i + 2
                out.append(" ")
            else:
                if source[i] == "\n":
                    out.append("\n")
                i += 1
            continue
        if two == "//":
            end = source.find("\n", i)
            i = n if end < 0 else end
            continue
        if two == "/*":
            depth, i = 1, i + 2
            continue
        opening = re.match(r'(#*)("""|")', source[i:i + 12]) if source[i] in '#"' else None
        if opening:
            hashes, quote = opening.groups()
            close, j = quote + hashes, i + opening.end()
            while j < n:
                if source.startswith(close, j):
                    j += len(close)
                    break
                if quote == '"' and source[j] == "\n":
                    break
                j += 2 if (source[j] == "\\" and not hashes) else 1
            # A multi-line string's lines must not read as declarations; single-line literals keep screenshot names.
            out.append('""' + "\n" * source.count("\n", i, j) if quote == '"""' else source[i:j])
            i = j
            continue
        out.append(source[i])
        i += 1
    return "".join(out)


def load(folder):
    """Every XCTestCase class in the folder and its subfolders, keyed by name. The target is a synchronized folder,
    so Xcode compiles the Swift files of every subfolder too."""
    folder = Path(folder)
    if not folder.is_dir():
        raise PlanError(f"No UI test folder at {folder}.")

    def shown(path):
        return path.relative_to(folder).as_posix()

    classes = {}
    for path in sorted(folder.rglob("*.swift")):
        code = strip_comments(path.read_text(encoding="utf-8"))
        names = CLASS.findall(code)
        calls = len(SCREENSHOT_CALL.findall(code))
        screenshots = sorted(set(SCREENSHOT.findall(code)))
        if len(names) > 1:
            raise PlanError(f"{shown(path)} holds {len(names)} XCTestCase classes ({', '.join(names)}); "
                            "keep one class per file.")
        if calls != len(SCREENSHOT.findall(code)):
            raise PlanError(f"{shown(path)} attaches a design screenshot without a literal name; write "
                            'attachDesignScreenshot(app, named: "<name>") with letters, digits and hyphens only, '
                            "so CI knows which screens to expect.")
        if not names:
            if calls:
                raise PlanError(f"{shown(path)} attaches a design screenshot but holds no XCTestCase class; "
                                "attach it from the test class that takes it.")
            continue
        name = names[0]
        if name in classes:
            raise PlanError(f"{name} is declared in both {shown(classes[name].path)} and {shown(path)}.")
        tests = [test for modifiers, test in TEST.findall(code) if not NOT_TESTS & set(modifiers.split())]
        classes[name] = TestClass(name, path, len(tests), screenshots)
    return classes


def parse_shard(text):
    match = re.fullmatch(r"([1-9]\d*)/([1-9]\d*)", text or "")
    if not match or int(match.group(1)) > int(match.group(2)):
        raise PlanError(f"--shard must look like 1/2 (k of n, 1 <= k <= n), not {text!r}.")
    return int(match.group(1)), int(match.group(2))


def select(classes, selection, shard=None):
    if selection not in SELECTIONS:
        raise PlanError(f"--select must be one of {', '.join(SELECTIONS)}.")
    by_kind = {kind: sorted(name for name, c in classes.items() if c.kind == kind)
               for kind in ("full", "smoke", "live", "ipad")}
    if selection == "full" or (selection == "smoke" and not by_kind["smoke"]):
        chosen = sorted(by_kind["full"] + by_kind["smoke"])
    else:
        chosen = by_kind[selection]
    if shard:
        k, n = shard
        chosen = [name for index, name in enumerate(chosen) if index % n == k - 1]
    return [classes[name] for name in chosen]


def plan_lines(chosen):
    return [
        " ".join(f"-only-testing:{TARGET}/{c.name}" for c in chosen),
        str(sum(c.tests for c in chosen)),
        " ".join(sorted({shot for c in chosen for shot in c.screenshots})),
    ]


def describe(selection, shard, chosen):
    part = f" shard {shard[0]}/{shard[1]}" if shard else ""
    listed = ", ".join(f"{c.name} ({c.tests})" for c in chosen) or "no classes"
    shots = " ".join(sorted({s for c in chosen for s in c.screenshots})) or "none"
    return f"UI plan {selection}{part}: {listed}; screenshots: {shots}"


# ---------------------------------------------------------------------------------------------------------------
# Self-test: runs the selection rules on built-in folders, then checks that the real folder parses.

_TEMPORARY = []


def _folder(files):
    root = Path(tempfile.mkdtemp(prefix="ui-plan-"))
    _TEMPORARY.append(root)
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(body, encoding="utf-8")
    return root


def _case(name, tests=1, shots=(), prefix="final class"):
    body = "import XCTest\n\n" + f"{prefix} {name}: XCTestCase {{\n"
    for index in range(tests):
        body += f"    @MainActor\n    func test{name}{index}() throws {{\n"
        for shot in shots if index == 0 else ():
            body += f'        attachDesignScreenshot(app, named: "{shot}")\n'
        body += "    }\n"
    return body + "}\n"


def _expect_error(files, fragment):
    try:
        load(_folder(files))
    except PlanError as error:
        assert fragment in str(error), f"expected {fragment!r} in {error}"
        return
    raise AssertionError(f"expected an error containing {fragment!r}")


def self_test():
    try:
        return _self_test()
    finally:
        for root in _TEMPORARY:
            shutil.rmtree(root, ignore_errors=True)


def _self_test():
    checks = []

    def check(label, condition):
        checks.append((label, bool(condition)))

    suite = {
        "LocalStudioTests.swift": _case("LocalStudioTests", 1, ("local-reader", "local-editor")),
        "PublishedReaderTests.swift": _case("PublishedReaderTests", 3, ("published-reader", "focused-page")),
        "SharedComicLinkTests.swift": _case("SharedComicLinkTests", 1),
        "LibraryLiveTests.swift": _case("LibraryLiveTests", 1, ("public-library",)),
        "ReaderiPadTests.swift": _case("ReaderiPadTests", 2),
        "DesignScreenshot.swift": "import XCTest\n\nextension XCTestCase {\n    @MainActor\n"
                                  "    func attachDesignScreenshot(_ app: XCUIApplication, named name: String) {}\n}\n",
    }
    classes = load(_folder(suite))
    kinds = {name: c.kind for name, c in classes.items()}
    check("suffix kinds", kinds == {"LocalStudioTests": "full", "PublishedReaderTests": "full",
                                    "SharedComicLinkTests": "full", "LibraryLiveTests": "live",
                                    "ReaderiPadTests": "ipad"})
    check("helper file without a class is skipped", "DesignScreenshot" not in "".join(classes))

    first = plan_lines(select(classes, "full", (1, 2)))
    second = plan_lines(select(classes, "full", (2, 2)))
    check("shard 1/2", first == ["-only-testing:ComicStudioUITests/LocalStudioTests "
                                 "-only-testing:ComicStudioUITests/SharedComicLinkTests", "2",
                                 "local-editor local-reader"])
    check("shard 2/2", second == ["-only-testing:ComicStudioUITests/PublishedReaderTests", "3",
                                  "focused-page published-reader"])
    check("empty smoke falls back to the full suite",
          plan_lines(select(classes, "smoke")) == plan_lines(select(classes, "full")))
    check("full count", plan_lines(select(classes, "full"))[1] == "5")
    check("live", plan_lines(select(classes, "live")) == ["-only-testing:ComicStudioUITests/LibraryLiveTests", "1",
                                                          "public-library"])
    check("ipad", plan_lines(select(classes, "ipad"))[:2] == ["-only-testing:ComicStudioUITests/ReaderiPadTests", "2"])
    check("nothing selected prints empty lines", plan_lines([]) == ["", "0", ""])

    many = {f"Case{letter}Tests.swift": _case(f"Case{letter}Tests") for letter in "ABCDEFG"}
    many["LibrarySmokeTests.swift"] = _case("LibrarySmokeTests", 2)
    pool = load(_folder(many))
    everything = sorted(c.name for c in select(pool, "full"))
    for n in range(1, 10):
        shards = [[c.name for c in select(pool, "full", (k, n))] for k in range(1, n + 1)]
        joined = [name for shard in shards for name in shard]
        check(f"{n} shards run every class exactly once", sorted(joined) == everything and len(joined) == len(set(joined)))
    check("smoke selects only smoke classes once one exists",
          [c.name for c in select(pool, "smoke")] == ["LibrarySmokeTests"])
    check("full includes smoke classes", "LibrarySmokeTests" in everything)

    nested = load(_folder({
        "LocalStudioTests.swift": _case("LocalStudioTests"),
        "Reader/ReaderEditionTests.swift": _case("ReaderEditionTests", 2, ("reader-edition",)),
        "Reader/Fold/FoldSmokeTests.swift": _case("FoldSmokeTests"),
        "Support/ReaderSupport.swift": "import XCTest\n\nextension XCTestCase {}\n",
    }))
    check("classes in subfolders are selected and counted", plan_lines(select(nested, "full")) == [
        "-only-testing:ComicStudioUITests/FoldSmokeTests -only-testing:ComicStudioUITests/LocalStudioTests "
        "-only-testing:ComicStudioUITests/ReaderEditionTests", "4", "reader-edition"])
    check("a smoke class in a subfolder runs on the smoke lanes",
          [c.name for c in select(nested, "smoke")] == ["FoldSmokeTests"])

    tricky = '''import XCTest

// final class OldTests: XCTestCase {}
/* final class OtherTests: XCTestCase {
   /* nested */ func testHidden() {}
} */
@MainActor
final class TrickyTests: XCTestCase {
    let note = "// not a comment"
    let raw = #"a "quoted" /* text"#
    let block = """
        func testInString() {}
        """
    // func testCommentedOut() {}
    func testOne() async throws {}
    @MainActor func testTwo() {}
    func testWithArgument(_ value: Int) {}
    private func testPrivateHelper() {}
    static func testFactory() {}
    func helper() { attachDesignScreenshot(XCUIApplication(), named: "tricky-screen") }
}

extension TrickyTests {
    func testThree() {}
}
'''
    tricky_classes = load(_folder({"TrickyTests.swift": tricky}))
    check("comments, strings and helpers are not counted",
          list(tricky_classes) == ["TrickyTests"] and tricky_classes["TrickyTests"].tests == 3)
    check("screenshots inside helpers of the class count",
          tricky_classes["TrickyTests"].screenshots == ["tricky-screen"])

    errors = [
        ({"TwoTests.swift": _case("FirstTests") + _case("SecondTests")}, "keep one class per file"),
        ({"Helper.swift": 'func f() { attachDesignScreenshot(app, named: "x") }\n'}, "holds no XCTestCase class"),
        ({"DynamicTests.swift": _case("DynamicTests").replace(
            "throws {\n", "throws {\n        attachDesignScreenshot(app, named: name)\n", 1)}, "without a literal name"),
        ({"OddNameTests.swift": _case("OddNameTests", 1, ("odd_name",))}, "without a literal name"),
        ({"A.swift": _case("SameTests"), "B.swift": _case("SameTests")}, "declared in both"),
        ({"SameTests.swift": _case("SameTests"), "Reader/SameTests.swift": _case("SameTests")},
         "declared in both Reader/SameTests.swift and SameTests.swift"),
        ({"Reader/TwoTests.swift": _case("FirstTests") + _case("SecondTests")}, "Reader/TwoTests.swift holds 2"),
    ]
    for files, fragment in errors:
        try:
            _expect_error(files, fragment)
            checks.append((f"error: {fragment}", True))
        except AssertionError as failure:
            checks.append((f"error: {fragment} ({failure})", False))
    for bad in ("0/2", "3/2", "1", "a/b", "", "1/0"):
        try:
            parse_shard(bad)
            checks.append((f"rejects --shard {bad!r}", False))
        except PlanError:
            checks.append((f"rejects --shard {bad!r}", True))
    check("accepts --shard 2/3", parse_shard("2/3") == (2, 3))

    if DEFAULT_TESTS.is_dir():
        real = load(DEFAULT_TESTS)
        full = sorted(c.name for c in select(real, "full"))
        halves = [c.name for k in (1, 2) for c in select(real, "full", (k, 2))]
        check("the real UI test folder parses and its two shards cover the full suite",
              sorted(halves) == full and len(halves) == len(set(halves)) and full)
        check("no live class runs in the pull-request suite",
              not any(real[name].kind == "live" for name in full + [c.name for c in select(real, "smoke")]))

    failed = [label for label, ok in checks if not ok]
    for label, ok in checks:
        print(("ok    " if ok else "FAIL  ") + label)
    print(f"{len(checks) - len(failed)} of {len(checks)} ui_plan checks passed.")
    return 1 if failed else 0


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--select", choices=SELECTIONS)
    parser.add_argument("--shard", help="k/n: run the k-th of n shards of the selection")
    parser.add_argument("--tests", default=str(DEFAULT_TESTS), help="the UI test folder (default: %(default)s)")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)
    if args.self_test:
        return self_test()
    if not args.select:
        parser.error("choose --select or --self-test")
    try:
        shard = parse_shard(args.shard) if args.shard else None
        chosen = select(load(args.tests), args.select, shard)
    except PlanError as error:
        print(f"ui_plan.py: {error}", file=sys.stderr)
        return 2
    print(describe(args.select, shard, chosen), file=sys.stderr)
    print("\n".join(plan_lines(chosen)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
