#!/usr/bin/env python3
"""Fails when the app's lettering engine or typefaces are older than the web files they were made from.

Needs nothing but Python: it compares the files with the SHA-256 sums that build-lettering.mjs and build-letter-faces.mjs
wrote down in lettering/*-manifest.json. Of a file that only a passage was taken from, the passage counts. `--self-test`
checks the check.
"""

import hashlib
import json
import sys
import tempfile
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
REPO = APP.parent.parent

ENGINE = "node apple/ComicStudio/scripts/build-lettering.mjs, then apple/ComicStudio/lettering/proof/prove.mjs"
FACES = "node apple/ComicStudio/scripts/build-letter-faces.mjs"


def changed(repo, sums):
    """The files whose bytes are not the ones written down."""
    found = []
    for path, expected in sums.items():
        file = repo / path
        if not file.is_file():
            found.append(f"{path} (gone)")
        elif hashlib.sha256(file.read_bytes()).hexdigest() != expected:
            found.append(path)
    return found


def without_passage(repo, passages):
    """The files that no longer have the passage that was taken from them."""
    return [path for path, passage in passages.items()
            if not (repo / path).is_file() or passage not in (repo / path).read_text(encoding="utf-8")]


def check(repo, app):
    problems = []
    folder = app / "lettering"
    engine = json.loads((folder / "engine-manifest.json").read_text(encoding="utf-8"))
    faces = json.loads((folder / "faces-manifest.json").read_text(encoding="utf-8"))
    for path in changed(repo, engine["inputs"]) + without_passage(repo, engine["passages"]):
        problems.append(f"{path} changed after the lettering engine was made. Run {ENGINE}.")
    for path in changed(repo, engine["engine"]):
        problems.append(f"{path} is not what the build wrote. It is never edited by hand: run {ENGINE}.")
    for path in changed(repo, faces["inputs"]):
        problems.append(f"{path} changed after the letter faces were packed. Run {FACES}.")
    for path in changed(repo, faces["made"]):
        problems.append(f"{path} is not what the build wrote. It is never edited by hand: run {FACES}.")
    lock = json.loads((repo / "dreamstreamcomicstudio/package-lock.json").read_text(encoding="utf-8"))
    for name, version in faces["packages"].items():
        locked = lock["packages"].get(f"node_modules/{name}", {}).get("version")
        if locked != version:
            problems.append(f"{name} is {locked} on the web and {version} in the app. Run {FACES}.")
    return problems


def self_test():
    with tempfile.TemporaryDirectory() as made:
        repo = Path(made)
        app = repo / "apple/ComicStudio"
        (app / "lettering").mkdir(parents=True)
        web = repo / "dreamstreamcomicstudio"
        web.mkdir()
        files = {"dreamstreamcomicstudio/shapes.ts": "shapes", "apple/ComicStudio/engine.txt": "engine"}
        listing = web / "list.ts"
        listing.write_text("a list\n// shapes\nround\n// more")
        for path, text in files.items():
            (repo / path).write_text(text)
        sums = {path: hashlib.sha256(text.encode()).hexdigest() for path, text in files.items()}
        source, engine = sums
        lock = web / "package-lock.json"
        lock.write_text(json.dumps({"packages": {"node_modules/@fontsource/a": {"version": "1"}}}))
        (app / "lettering/engine-manifest.json").write_text(
            json.dumps({"inputs": {source: sums[source]}, "engine": {engine: sums[engine]},
                        "passages": {"dreamstreamcomicstudio/list.ts": "// shapes\nround"}}))
        (app / "lettering/faces-manifest.json").write_text(
            json.dumps({"inputs": {}, "made": {}, "packages": {"@fontsource/a": "1"}}))
        results = [("nothing changed", check(repo, app) == [])]
        (repo / source).write_text("other shapes")
        results.append(("a changed source", len(check(repo, app)) == 1))
        (repo / source).unlink()
        results.append(("a source that is gone", "(gone)" in "".join(check(repo, app))))
        (repo / source).write_text("shapes")
        listing.write_text("a longer list\n// shapes\nround\n// more")
        results.append(("a change outside the passage", check(repo, app) == []))
        listing.write_text("a list\n// shapes\nsquare\n// more")
        results.append(("a changed passage", len(check(repo, app)) == 1))
        listing.write_text("// shapes\nround")
        (repo / engine).write_text("by hand")
        results.append(("an engine edited by hand", "never edited by hand" in "".join(check(repo, app))))
        (repo / engine).write_text("engine")
        lock.write_text(json.dumps({"packages": {}}))
        results.append(("another font version", "@fontsource/a is None" in "".join(check(repo, app))))
    for label, ok in results:
        print(("ok    " if ok else "FAIL  ") + label)
    return 0 if all(ok for _, ok in results) else 1


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    if argv:
        print("Usage: scripts/check-lettering.py [--self-test]", file=sys.stderr)
        return 2
    problems = check(REPO, APP)
    for problem in problems:
        print(problem)
    if problems:
        print(f"check-lettering: {len(problems)} problem(s).", file=sys.stderr)
        return 1
    print("check-lettering: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
