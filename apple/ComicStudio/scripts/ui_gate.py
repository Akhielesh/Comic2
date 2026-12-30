#!/usr/bin/env python3
"""Judges the UI test results of one CI job (scripts/check-apple.sh, run_ui).

XCTest can lose touch with an app that starts or closes: it waits a minute for news that never comes and then ends the
test on the spot, whatever the test asks for. startApp and quitApp (ComicStudioUITests/UITestSupport.swift) mark such an
end as an expected failure. XCTest counts it as passed, but nothing was tested, so here it is a test that has not run:

    ui_gate.py --cut-short < tests.json
        prints one -only-testing argument for each such test, from `xcresulttool get test-results tests`.
        check-apple.sh runs those once more.
    ui_gate.py --gate EXPECTED LABEL summary.json [again.json]
        0 failed, 0 skipped, at least EXPECTED passed, and nobody cut short twice. The files are what `xcresulttool get
        test-results summary` says about the run, and about the second one if there was any.
    ui_gate.py --self-test
"""
import json
import os
import sys

TARGET = "ComicStudioUITests"
EXPECTED_FAILURE = "expected failure"


def cut_short(tests):
    """The tests that ended with an expected failure, as Class/test."""
    found, waiting = [], list(tests.get("testNodes", []))
    while waiting:
        node = waiting.pop(0)
        if node.get("nodeType") == "Test Case":
            if str(node.get("result", "")).lower() == EXPECTED_FAILURE:
                name = "/".join(node["nodeIdentifier"].split("/")[-2:])
                found.append(name[:-2] if name.endswith("()") else name)
            continue
        waiting = list(node.get("children", [])) + waiting
    return found


def counts(summary):
    return [int(summary.get(key) or 0) for key in ("passedTests", "expectedFailures", "failedTests", "skippedTests")]


def gate(expected, label, runs):
    """The line for the log, and what is wrong with the result, if anything."""
    first, again = counts(runs[0]), counts(runs[1]) if len(runs) > 1 else None
    passed, short, failed, skipped = first
    minutes = 0
    for run in runs:
        start, finish = run.get("startTime"), run.get("finishTime")
        if isinstance(start, (int, float)) and isinstance(finish, (int, float)):
            minutes += (finish - start) / 60
    note = ""
    if again:
        note = " (%d of them in a second run, after XCTest had lost touch with the app)" % again[0]
        passed, failed, skipped = passed + again[0], failed + again[2], skipped + again[3]
        short = max(again[1], short - sum(again))
    line = "UI tests, %s: %d passed%s, %d failed, %d skipped%s; %d must pass." % (
        label, passed, note, failed, skipped, " in %.1f minutes" % minutes if minutes else "", expected)
    if short:
        return line, "XCTest lost touch with the app in %d more, which therefore did not run." % short
    if failed or skipped or passed < expected:
        return line, "The UI gate needs 0 failed, 0 skipped and at least %d passed." % expected
    return line, None


def self_test():
    def case(name, result):
        return {"nodeType": "Test Case", "nodeIdentifier": name, "result": result}

    tests = {"testNodes": [{"nodeType": "Test Plan", "children": [{"nodeType": "UI test bundle", "children": [
        {"nodeType": "Test Suite", "nodeIdentifier": "ShellSmokeTests", "result": "Expected Failure", "children": [
            case("ShellSmokeTests/testTabs()", "Passed"), case("ShellSmokeTests/testWorkspace()", "Expected Failure")]},
        {"nodeType": "Test Suite", "nodeIdentifier": "OpenTests", "children": [
            case("ComicStudioUITests/OpenTests/testOpens()", "Expected Failure"), case("OpenTests/testFails()", "Failed")]},
    ]}]}]}
    assert cut_short(tests) == ["ShellSmokeTests/testWorkspace", "OpenTests/testOpens"], cut_short(tests)
    assert cut_short({}) == []

    def run(passed, short=0, failed=0, skipped=0):
        return {"passedTests": passed, "expectedFailures": short, "failedTests": failed, "skippedTests": skipped,
                "startTime": 0, "finishTime": 60}

    good = [(7, [run(7)]), (7, [run(6, short=1), run(1)]), (7, [run(8)])]
    bad = [(7, [run(6)]), (7, [run(6, short=1)]), (7, [run(7, short=1)]), (7, [run(6, failed=1)]),
           (7, [run(6, skipped=1)]), (7, [run(6, short=1), run(0, short=1)]), (7, [run(6, short=1), run(0, failed=1)]),
           (7, [run(5, short=2), run(1)]), (7, [run(6, short=1), run(0)]), (1, [{}])]
    for expected, runs in good:
        assert gate(expected, "self-test", runs)[1] is None, (expected, runs)
    for expected, runs in bad:
        assert gate(expected, "self-test", runs)[1], (expected, runs)
    print("ui_gate self-test: %d results judged." % (len(good) + len(bad)))


def main(arguments):
    if arguments == ["--self-test"]:
        self_test()
    elif arguments == ["--cut-short"]:
        print(" ".join("-only-testing:%s/%s" % (TARGET, name) for name in cut_short(json.load(sys.stdin))))
    elif len(arguments) in (4, 5) and arguments[0] == "--gate":
        runs = []
        for path in arguments[3:]:
            with open(path) as file:
                runs.append(json.load(file))
        line, wrong = gate(int(arguments[1]), arguments[2], runs)
        print(line)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as step_summary:
                step_summary.write("- " + line + "\n")
        if wrong:
            sys.exit(wrong)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
