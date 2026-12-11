#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mode=${1:-all}
case "$mode" in
  package|iphone|duo|ipad|catalyst|all) ;;
  *) echo "Usage: $0 [all|package|iphone|duo|ipad|catalyst]" >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != Darwin ]]; then
  if [[ "$mode" == package ]]; then exec swift test; fi
  echo "Run the Apple app checks on a Mac with Xcode 27.1 or later." >&2
  exit 1
fi

version_ok() {
  awk -v version="$1" 'BEGIN { split(version, v, "."); exit !(v[1] > 27 || (v[1] == 27 && v[2] >= 1)) }'
}
xcode_version=$(xcodebuild -version 2>/dev/null | awk '/^Xcode / { print $2 }') || xcode_version=""
sdk_version=$(xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null) || sdk_version=""
if ! version_ok "$xcode_version" || ! version_ok "$sdk_version"; then
  echo "Select Xcode 27.1+ with the iOS 27.1+ SDK. Set DEVELOPER_DIR to its Contents/Developer directory and rerun." >&2
  exit 1
fi
if [[ "$mode" == package ]]; then exec xcrun swift test; fi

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
expected = {"local-editor", "local-reader", "published-reader"}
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

check_simulator() {
  local family="$1" selection device state app bundle result
  selection=$(python3 scripts/select-simulator.py "$family")
  read -r device state <<< "$selection"
  if [[ "$state" != Booted ]]; then
    booted_by_script="$device"
  fi
  xcrun simctl bootstatus "$device" -b
  if [[ "$family" == iphone ]]; then
    result="$work/ComicStudioUITests.xcresult"
    "${build[@]}" -destination "platform=iOS Simulator,id=$device" -parallel-testing-enabled NO \
      -resultBundlePath "$result" -only-testing:ComicStudioUITests test
    xcrun xcresulttool get test-results summary --path "$result" | python3 -c '
import json, sys
if json.load(sys.stdin)["passedTests"] < 5:
    sys.exit("The iPhone UI suite must pass all five reader and local creation tests.")
'
    if [[ -n "${COMIC_SCREENSHOTS_DIR:-}" ]]; then
      export_screenshots "$result" "$COMIC_SCREENSHOTS_DIR"
    fi
    if [[ -n "${COMIC_SIMULATOR_ARCHIVE:-}" ]]; then
      ditto -c -k --keepParent "$work/Build/Products/Debug-iphonesimulator/ComicStudio.app" "$COMIC_SIMULATOR_ARCHIVE"
    fi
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

if [[ "$mode" == all ]]; then xcrun swift test; fi
if [[ "$mode" == all || "$mode" == iphone ]]; then check_simulator iphone; fi
if [[ "$mode" == all || "$mode" == duo ]]; then check_simulator duo; fi
if [[ "$mode" == all || "$mode" == ipad ]]; then check_simulator ipad; fi
if [[ "$mode" == all || "$mode" == catalyst ]]; then
  "${build[@]}" -destination "generic/platform=macOS,variant=Mac Catalyst" CODE_SIGNING_ALLOWED=NO build
fi
