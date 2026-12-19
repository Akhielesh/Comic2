#!/usr/bin/env bash
# Builds and tests the Apple app. One mode per CI cell (README, Verification):
#   package         ui_plan self-test and the Swift package tests
#   iphone          the full offline UI suite on the newest iPhone runtime; UI_SHARD=k/n runs one shard of it
#   iphone-xcode16  the smoke UI tests with Xcode 16.4 on iOS 18.5
#   iphone-ios17    the smoke UI tests on an iOS 17 runtime (Xcode 16)
#   iphone-26       the smoke UI tests on an iOS 26 runtime
#   duo             build and launch on iPhone Duo (Xcode and SDK 27.1 or later)
#   ipad            build and launch on iPad, then the *iPadTests classes if any
#   catalyst        compile for Mac Catalyst
#   release         an unsigned Release build for devices, with its settings and Info.plist checked
#   nightly         the *LiveTests classes, which use the network, on the newest iPhone runtime
#   all             package, iphone, duo, ipad, catalyst and release
# scripts/ui_plan.py picks the UI test classes and the number of tests that must pass.
set -euo pipefail

cd "$(dirname "$0")/.."
mode=${1:-all}
case "$mode" in
  package|iphone|iphone-xcode16|iphone-ios17|iphone-26|duo|ipad|catalyst|release|nightly|all) ;;
  *)
    echo "Usage: $0 [all|package|iphone|iphone-xcode16|iphone-ios17|iphone-26|duo|ipad|catalyst|release|nightly]" >&2
    exit 2
    ;;
esac

if [[ "$(uname -s)" != Darwin ]]; then
  if [[ "$mode" == package ]]; then
    python3 scripts/ui_plan.py --self-test
    exec swift test
  fi
  echo "Run the Apple app checks on a Mac with Xcode 16 or later. The Duo check needs Xcode 27.1 or later." >&2
  exit 1
fi

if [[ "$mode" == package ]]; then
  python3 scripts/ui_plan.py --self-test
  exec xcrun swift test
fi
at_least() {
  awk -v version="$1" -v required="$2" 'BEGIN {
    split(version, v, "."); split(required, r, ".");
    exit !(v[1]+0 > r[1]+0 || (v[1]+0 == r[1]+0 && v[2]+0 >= r[2]+0))
  }'
}
xcode_version=$(xcodebuild -version | awk '/^Xcode / { print $2 }')
sdk_version=$(xcrun --sdk iphonesimulator --show-sdk-version)
echo "Building with Xcode $xcode_version and iOS Simulator SDK $sdk_version"
if [[ "$mode" == all || "$mode" == duo ]]; then
  if ! at_least "$xcode_version" 27.1 || ! at_least "$sdk_version" 27.1; then
    echo "The Duo check needs Xcode and iOS Simulator SDK 27.1 or later. Use the iphone check for a standard iPhone." >&2
    exit 1
  fi
elif ! at_least "$xcode_version" 16 || ! at_least "$sdk_version" 18; then
  echo "Select Xcode 16 or later with an iOS 18 or later SDK, then rerun." >&2
  exit 1
fi
if [[ "$mode" == iphone-xcode16 && ( "$xcode_version" != "16.4" || "$sdk_version" != "18.5" ) ]]; then
  echo "The compatibility check requires Xcode 16.4 and the iOS 18.5 SDK." >&2
  exit 1
fi
if [[ "$mode" == iphone-ios17 && "${xcode_version%%.*}" != 16 ]]; then
  echo "The iOS 17 check uses Xcode 16 with an iOS 17 simulator runtime, as in CI." >&2
  exit 1
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/comicstudio-build.XXXXXX")
booted_by_script=""
device=""
cleanup() {
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl shutdown "$booted_by_script" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

build=(xcodebuild -project ComicStudio.xcodeproj -scheme ComicStudio -configuration Debug -derivedDataPath "$work")

# Copies the design screenshots the selected classes attach to the destination folder. The set must be exactly the
# names ui_plan.py found (none when the classes attach none).
export_screenshots() {
  local result="$1" destination="$2" expected="$3" exported
  exported="$work/attachments-$(basename "$result" .xcresult)"
  xcrun xcresulttool export attachments --path "$result" --output-path "$exported"
  python3 - "$exported" "$destination" "$expected" <<'PYTHON'
import json
import re
import shutil
import sys
from pathlib import Path

exported, destination = Path(sys.argv[1]), Path(sys.argv[2])
expected = set(sys.argv[3].split())
destination.mkdir(parents=True, exist_ok=True)
manifest_path = exported / "manifest.json"
manifest = json.loads(manifest_path.read_text()) if manifest_path.is_file() else []
saved, unexpected = set(), set()
for test in manifest:
    for attachment in test.get("attachments", []):
        name = attachment.get("suggestedHumanReadableName", "")
        if not (name.startswith("design-") and name.lower().endswith(".png")):
            continue
        screen = re.split(r"[._]", name[len("design-"):], maxsplit=1)[0]
        if screen not in expected:
            unexpected.add(screen)
            continue
        shutil.copyfile(exported / attachment["exportedFileName"], destination / (screen + ".png"))
        saved.add(screen)
problems = []
if expected - saved:
    problems.append("missing " + ", ".join(sorted(expected - saved)))
if unexpected:
    problems.append("not attached by name in the selected classes: " + ", ".join(sorted(unexpected)))
if problems:
    sys.exit("Design screenshots: " + "; ".join(problems) + ".")
print("Design screenshots:", " ".join(sorted(saved)) or "none expected")
PYTHON
}

# Runs the UI test classes ui_plan.py selects on one destination, then gates on the result bundle:
# 0 failed, 0 skipped, and at least as many passed as the selected classes declare.
run_ui() {
  local destination="$1" selection="$2" shard="${3:-}" plan only_testing expected screens result
  plan=$(python3 scripts/ui_plan.py --select "$selection" ${shard:+--shard "$shard"})
  only_testing=$(sed -n 1p <<< "$plan")
  expected=$(sed -n 2p <<< "$plan")
  screens=$(sed -n 3p <<< "$plan")
  if [[ -z "$only_testing" ]]; then
    echo "No UI test class is selected for $selection${shard:+ shard $shard}; the gate needs at least one." >&2
    exit 1
  fi
  result="$work/ComicStudioUITests-$selection.xcresult"
  # One -only-testing argument per selected class; class names hold no spaces.
  # shellcheck disable=SC2086
  "${build[@]}" -destination "$destination" -parallel-testing-enabled NO \
    -resultBundlePath "$result" $only_testing test
  xcrun xcresulttool get test-results summary --path "$result" | python3 -c '
import json
import os
import sys

expected, label = int(sys.argv[1]), sys.argv[2]
summary = json.load(sys.stdin)
passed, failed, skipped = (int(summary.get(key) or 0) for key in ("passedTests", "failedTests", "skippedTests"))
start, finish = summary.get("startTime"), summary.get("finishTime")
took = ""
if isinstance(start, (int, float)) and isinstance(finish, (int, float)):
    took = " in %.1f minutes" % ((finish - start) / 60)
line = "UI tests, %s: %d passed, %d failed, %d skipped%s; %d must pass." % (label, passed, failed, skipped, took, expected)
print(line)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as step_summary:
        step_summary.write("- " + line + "\n")
if failed or skipped or passed < expected:
    sys.exit("The UI gate needs 0 failed, 0 skipped and at least %d passed." % expected)
' "$expected" "$mode, $selection${shard:+ $shard}"
  export_screenshots "$result" "${COMIC_SCREENSHOTS_DIR:-$work/screenshots}" "$screens"
  if [[ -n "${COMIC_SIMULATOR_ARCHIVE:-}" ]]; then
    ditto -c -k --keepParent "$work/Build/Products/Debug-iphonesimulator/ComicStudio.app" "$COMIC_SIMULATOR_ARCHIVE"
  fi
}

# Picks (or creates) a simulator of the family, optionally on one iOS version, and boots it.
boot_simulator() {
  local family="$1" os="${2:-}" selection state
  selection=$(python3 scripts/select-simulator.py "$family" ${os:+--os "$os"})
  read -r device state <<< "$selection"
  if [[ "$state" != Booted ]]; then
    booted_by_script="$device"
  fi
  xcrun simctl bootstatus "$device" -b
}

shutdown_simulator() {
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl shutdown "$booted_by_script"
    booted_by_script=""
  fi
}

launch_app() {
  local app bundle
  "${build[@]}" -destination "platform=iOS Simulator,id=$device" build
  app="$work/Build/Products/Debug-iphonesimulator/ComicStudio.app"
  bundle=$(/usr/libexec/PlistBuddy -c "Print CFBundleIdentifier" "$app/Info.plist")
  xcrun simctl install "$device" "$app"
  xcrun simctl launch --terminate-running-process "$device" "$bundle"
}

# iPhone UI tests: family iphone, an optional iOS version (any 17.x for "17"), the ui_plan selection and shard.
check_iphone() {
  local os="$1" selection="$2" shard="${3:-}"
  boot_simulator iphone "$os"
  run_ui "platform=iOS Simulator,id=$device" "$selection" "$shard"
  shutdown_simulator
}

check_ipad() {
  local plan
  boot_simulator ipad
  launch_app
  plan=$(python3 scripts/ui_plan.py --select ipad)
  if [[ -n "$(sed -n 1p <<< "$plan")" ]]; then
    run_ui "platform=iOS Simulator,id=$device" ipad
  fi
  shutdown_simulator
}

check_duo() {
  boot_simulator duo
  launch_app
  shutdown_simulator
}

# Release: the reattached project configuration, the Home Screen name, the launch colour, the export flag, the purpose
# strings, no DEBUG, the icon set name, no UI test seams in the binary, and no third-party packages (R8).
check_release() {
  local app="$work/Build/Products/Release-iphoneos/ComicStudio.app" target
  if grep -q XCRemoteSwiftPackageReference ComicStudio.xcodeproj/project.pbxproj || grep -q '\.package(' Package.swift; then
    echo "The app takes no third-party packages (R8): remove the package reference from the project or Package.swift." >&2
    exit 1
  fi
  for target in ComicStudio ComicStudioUITests; do
    xcodebuild -project ComicStudio.xcodeproj -target "$target" -configuration Release -showBuildSettings -json |
      python3 -c '
import json
import sys

target = sys.argv[1]
settings = next(entry["buildSettings"] for entry in json.load(sys.stdin) if entry.get("target") == target)
expected = {"IPHONEOS_DEPLOYMENT_TARGET": "17.0"}
if target == "ComicStudio":
    expected.update({
        "SWIFT_COMPILATION_MODE": "wholemodule",
        "VALIDATE_PRODUCT": "YES",
        "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
        "PLATFORM_NAME": "iphoneos",
    })
problems = ["%s is %r, expected %r" % (key, settings.get(key), value)
            for key, value in expected.items() if settings.get(key) != value]
if target == "ComicStudio" and "DEBUG" in settings.get("SWIFT_ACTIVE_COMPILATION_CONDITIONS", "").split():
    problems.append("SWIFT_ACTIVE_COMPILATION_CONDITIONS includes DEBUG")
if problems:
    sys.exit("Release settings for %s: %s." % (target, "; ".join(problems)))
print("Release settings for %s: checked." % target)
' "$target"
  done
  xcodebuild -project ComicStudio.xcodeproj -scheme ComicStudio -configuration Release -derivedDataPath "$work" \
    -destination "generic/platform=iOS" CODE_SIGNING_ALLOWED=NO build
  python3 - "$app" <<'PYTHON'
import plistlib
import sys
from pathlib import Path

app = Path(sys.argv[1])
with open(app / "Info.plist", "rb") as handle:
    info = plistlib.load(handle)
problems = []
for key, value in (("CFBundleDisplayName", "DreamStream"), ("MinimumOSVersion", "17.0")):
    if info.get(key) != value:
        problems.append("%s is %r, expected %r" % (key, info.get(key), value))
if info.get("ITSAppUsesNonExemptEncryption") is not False:
    problems.append("ITSAppUsesNonExemptEncryption must be false")
launch = info.get("UILaunchScreen")
if not isinstance(launch, dict) or launch.get("UIColorName") != "Paper":
    problems.append("UILaunchScreen must name the Paper colour, found %r" % (launch,))
for key in ("NSPhotoLibraryAddUsageDescription", "NSSpeechRecognitionUsageDescription",
            "NSCameraUsageDescription", "NSMicrophoneUsageDescription"):
    if not str(info.get(key) or "").strip():
        problems.append(key + " is missing")
binary = (app / info.get("CFBundleExecutable", "ComicStudio")).read_bytes()
if b"COMIC_UI_TEST_" in binary:
    problems.append("the Release binary still holds the UI test hooks (COMIC_UI_TEST_)")
if problems:
    sys.exit("Release app: " + "; ".join(problems) + ".")
print("Release app: name, launch screen, export flag, purpose strings and test hooks checked.")
PYTHON
}

case "$mode" in
  iphone-xcode16)
    # Any iPhone on the iOS 18.5 runtime (created if the runner has none), not one fixed device name:
    # runner images change which simulators they ship.
    check_iphone 18.5 smoke
    ;;
  iphone-ios17) check_iphone 17 smoke ;;
  iphone-26) check_iphone 26 smoke ;;
  nightly) check_iphone "" live ;;
  release) check_release ;;
  *)
    if [[ "$mode" == all ]]; then
      python3 scripts/ui_plan.py --self-test
      xcrun swift test
    fi
    if [[ "$mode" == all || "$mode" == iphone ]]; then check_iphone "" full "${UI_SHARD:-}"; fi
    if [[ "$mode" == all || "$mode" == duo ]]; then check_duo; fi
    if [[ "$mode" == all || "$mode" == ipad ]]; then check_ipad; fi
    if [[ "$mode" == all || "$mode" == catalyst ]]; then
      "${build[@]}" -destination "generic/platform=macOS,variant=Mac Catalyst" CODE_SIGNING_ALLOWED=NO build
    fi
    if [[ "$mode" == all ]]; then check_release; fi
    ;;
esac
