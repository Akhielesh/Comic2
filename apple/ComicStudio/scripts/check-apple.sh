#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mode=${1:-all}
case "$mode" in
  package|iphone|iphone-xcode16|duo|ipad|catalyst|all) ;;
  *) echo "Usage: $0 [all|package|iphone|iphone-xcode16|duo|ipad|catalyst]" >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != Darwin ]]; then
  if [[ "$mode" == package ]]; then exec swift test; fi
  echo "Run the Apple app checks on a Mac with Xcode 16 or later. The Duo check needs Xcode 27.1 or later." >&2
  exit 1
fi

if [[ "$mode" == package ]]; then exec xcrun swift test; fi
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

work=$(mktemp -d "${TMPDIR:-/tmp}/comicstudio-build.XXXXXX")
booted_by_script=""
cleanup() {
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl shutdown "$booted_by_script" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

build=(xcodebuild -project ComicStudio.xcodeproj -scheme ComicStudio -configuration Debug -derivedDataPath "$work")

export_screenshots() {
  local result="$1" destination="$2" exported="$work/attachments"
  xcrun xcresulttool export attachments --path "$result" --output-path "$exported"
  python3 - "$exported" "$destination" <<'PYTHON'
import json
import shutil
import sys
from pathlib import Path

exported, destination = map(Path, sys.argv[1:])
destination.mkdir(parents=True, exist_ok=True)
manifest = json.loads((exported / "manifest.json").read_text())
expected = {"public-library", "local-editor", "local-reader", "published-reader", "focused-page"}
saved = set()
for test in manifest:
    for attachment in test.get("attachments", []):
        name = attachment.get("suggestedHumanReadableName", "")
        for screen in expected:
            if name.startswith("design-" + screen) and name.lower().endswith(".png"):
                source = exported / attachment["exportedFileName"]
                shutil.copyfile(source, destination / (screen + ".png"))
                saved.add(screen)
if expected != saved:
    sys.exit("Missing iPhone design screenshots: " + ", ".join(sorted(expected - saved)))
PYTHON
}

test_iphone() {
  local destination="$1" result
  result="$work/ComicStudioUITests.xcresult"
  "${build[@]}" -destination "$destination" -parallel-testing-enabled NO \
    -resultBundlePath "$result" -only-testing:ComicStudioUITests test
  xcrun xcresulttool get test-results summary --path "$result" | python3 -c '
import json, sys
if json.load(sys.stdin)["passedTests"] < 6:
    sys.exit("The iPhone UI suite must pass all six library, reader and local creation tests.")
'
  if [[ -n "${COMIC_SCREENSHOTS_DIR:-}" ]]; then
    export_screenshots "$result" "$COMIC_SCREENSHOTS_DIR"
  fi
  if [[ -n "${COMIC_SIMULATOR_ARCHIVE:-}" ]]; then
    ditto -c -k --keepParent "$work/Build/Products/Debug-iphonesimulator/ComicStudio.app" "$COMIC_SIMULATOR_ARCHIVE"
  fi
}

check_simulator() {
  local family="$1" os="${2:-}" selection device state app bundle
  selection=$(python3 scripts/select-simulator.py "$family" ${os:+--os "$os"})
  read -r device state <<< "$selection"
  if [[ "$state" != Booted ]]; then
    booted_by_script="$device"
  fi
  xcrun simctl bootstatus "$device" -b
  if [[ "$family" == iphone ]]; then
    test_iphone "platform=iOS Simulator,id=$device"
  else
    "${build[@]}" -destination "platform=iOS Simulator,id=$device" build
    app="$work/Build/Products/Debug-iphonesimulator/ComicStudio.app"
    bundle=$(/usr/libexec/PlistBuddy -c "Print CFBundleIdentifier" "$app/Info.plist")
    xcrun simctl install "$device" "$app"
    xcrun simctl launch --terminate-running-process "$device" "$bundle"
  fi
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl shutdown "$device"
    booted_by_script=""
  fi
}

if [[ "$mode" == iphone-xcode16 ]]; then
  # Any iPhone on the iOS 18.5 runtime (created if the runner has none), not one fixed device name:
  # runner images change which simulators they ship.
  check_simulator iphone 18.5
  exit 0
fi
if [[ "$mode" == all ]]; then xcrun swift test; fi
if [[ "$mode" == all || "$mode" == iphone ]]; then check_simulator iphone; fi
if [[ "$mode" == all || "$mode" == duo ]]; then check_simulator duo; fi
if [[ "$mode" == all || "$mode" == ipad ]]; then check_simulator ipad; fi
if [[ "$mode" == all || "$mode" == catalyst ]]; then
  "${build[@]}" -destination "generic/platform=macOS,variant=Mac Catalyst" CODE_SIGNING_ALLOWED=NO build
fi
