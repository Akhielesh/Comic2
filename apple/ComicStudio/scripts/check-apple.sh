#!/usr/bin/env bash
# Builds and tests the Apple app. One mode per CI cell (README, Verification):
#   package         the source lint and its self-test, the ui_plan self-test, that the lettering engine is as new as the
#                   web's lettering code, and the Swift package tests (ComicKit, the published-comic contract, the fold
#                   recognizer and, on a Mac, the lettering itself)
#   iphone          the full offline UI suite on the newest iPhone runtime; UI_SHARD=k/n runs one shard of it
#   iphone-xcode16  the smoke UI tests with Xcode 16.4 on iOS 18.5
#   iphone-ios17    the smoke UI tests on an iOS 17 runtime (Xcode 16)
#   iphone-26       the smoke UI tests on an iOS 26 runtime
#   duo             build and launch on iPhone Duo (Xcode and SDK 27.1 or later)
#   ipad            build and launch on iPad, then the *iPadTests classes if any
#   catalyst        compile for Mac Catalyst
#   release         an unsigned Release build for devices, with its settings, Info.plist, privacy manifest, App
#                   Shortcuts, signing switch and binary checked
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

# The source rules (scripts/lint-swift.sh) and the UI test plan's self-test, before any build.
static_checks() {
  bash scripts/lint-swift.sh --self-test
  bash scripts/lint-swift.sh
  python3 scripts/ui_plan.py --self-test
  python3 scripts/check-lettering.py --self-test
  python3 scripts/check-lettering.py
  python3 scripts/testflight.py --self-test
  ./Install-on-iPhone.command --self-test
}

if [[ "$(uname -s)" != Darwin ]]; then
  if [[ "$mode" == package ]]; then
    static_checks
    exec swift test
  fi
  echo "Run the Apple app checks on a Mac with Xcode 16 or later. The Duo check needs Xcode 27.1 or later." >&2
  exit 1
fi

if [[ "$mode" == package ]]; then
  static_checks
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
  # CI keeps the UI test results of a failed job (screenshots of each failure included) when it names a folder.
  if [[ -n "${COMIC_RESULTS_DIR:-}" ]]; then
    mkdir -p "$COMIC_RESULTS_DIR"
    for bundle in "$work"/*.xcresult; do
      [[ -e "$bundle" ]] || continue
      ditto -c -k --keepParent "$bundle" "$COMIC_RESULTS_DIR/$(basename "$bundle").zip" || true
    done
    # A test only says that the app could not be launched or is gone; its crash report says why.
    for report in "$HOME"/Library/Logs/DiagnosticReports/ComicStudio*.ips; do
      [[ -e "$report" ]] || continue
      echo "The app or its tests ended by themselves: $(basename "$report")"
      # The first line is a summary; the rest is one JSON object.
      tail -n +2 "$report" | python3 -c '
import json
import sys

report = json.load(sys.stdin)
for key in ("exception", "termination", "asi"):
    if report.get(key):
        print("  %s: %s" % (key, json.dumps(report[key])[:1500]))
images = report.get("usedImages", [])
thread = next((one for one in report.get("threads", []) if one.get("triggered")), {})
for frame in thread.get("frames", [])[:30]:
    index = frame.get("imageIndex", -1)
    image = images[index].get("name", "?") if 0 <= index < len(images) else "?"
    print("    %s  %s" % (image, frame.get("symbol", hex(frame.get("imageOffset", 0)))))
' || true
      ditto -c -k "$report" "$COMIC_RESULTS_DIR/$(basename "$report").zip" || true
    done
  fi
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
# 0 failed, 0 skipped, and at least as many passed as the selected classes declare. A test that went on after a failure
# it expects has passed too, and the line says how many did: only startApp and quitApp in UITestSupport.swift expect any,
# when XCTest loses touch with an app that starts or closes. Whatever else goes wrong there fails the test.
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
  # One -only-testing argument per selected class; class names hold no spaces. A test that hangs ends after 15 minutes,
  # about twice what the slowest needs on a busy Mac.
  # shellcheck disable=SC2086
  "${build[@]}" -destination "$destination" -parallel-testing-enabled NO -test-timeouts-enabled YES \
    -default-test-execution-time-allowance 900 -maximum-test-execution-time-allowance 900 \
    -resultBundlePath "$result" $only_testing test
  xcrun xcresulttool get test-results summary --path "$result" | python3 -c '
import json
import os
import sys

expected, label = int(sys.argv[1]), sys.argv[2]
summary = json.load(sys.stdin)
keys = ("passedTests", "expectedFailures", "failedTests", "skippedTests")
passed, expecting, failed, skipped = (int(summary.get(key) or 0) for key in keys)
passed += expecting
start, finish = summary.get("startTime"), summary.get("finishTime")
took = ""
if isinstance(start, (int, float)) and isinstance(finish, (int, float)):
    took = " in %.1f minutes" % ((finish - start) / 60)
after = " (%d after an expected failure)" % expecting if expecting else ""
line = "UI tests, %s: %d passed%s, %d failed, %d skipped%s; %d must pass." % (label, passed, after, failed, skipped, took, expected)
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
  # A simulator just booted can still be settling once it reports booted, and the first app launched then can time out
  # acquiring its launch assertion before a test has run: launch and close a system app once first.
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl launch "$device" com.apple.Preferences >/dev/null 2>&1 || true
    sleep 5
    xcrun simctl terminate "$device" com.apple.Preferences >/dev/null 2>&1 || true
  fi
}

shutdown_simulator() {
  if [[ -n "$booted_by_script" ]]; then
    xcrun simctl shutdown "$booted_by_script"
    booted_by_script=""
  fi
}

# Builds and opens the app as a person would, and makes sure that it stays open. "build-for-testing" builds the UI tests
# with it.
launch_app() {
  local action="${1:-build}" app bundle opened
  "${build[@]}" -destination "platform=iOS Simulator,id=$device" "$action"
  app="$work/Build/Products/Debug-iphonesimulator/ComicStudio.app"
  bundle=$(/usr/libexec/PlistBuddy -c "Print CFBundleIdentifier" "$app/Info.plist")
  xcrun simctl install "$device" "$app"
  opened=$(xcrun simctl launch --terminate-running-process "$device" "$bundle")
  echo "$opened"
  # simctl says "<bundle>: <process>" for an app that ends at once too. A simulator's app is a process on the Mac.
  sleep 10
  if ! kill -0 "${opened##* }" 2>/dev/null; then
    echo "The app ended by itself just after it opened." >&2
    # Its crash report takes a moment to be written; cleanup shows it.
    sleep 20
    exit 1
  fi
}

# iPhone UI tests: family iphone, an optional iOS version (any 17.x for "17"), the ui_plan selection and shard. The app
# must first open: tests of one that does not take an hour to say so. That also has everything built, and the app opened
# once, before the first test: right after a build of some minutes a first launch can take longer than XCTest waits.
check_iphone() {
  local os="$1" selection="$2" shard="${3:-}"
  boot_simulator iphone "$os"
  launch_app build-for-testing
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
# strings, no DEBUG and no prototype (R1) in the settings or the binary, the signing switch (D4), the icon set name, the
# privacy manifest (R6), the App Shortcuts (EXPERIENCE 2.9), no UI test seams in the binary (D6), and no third-party
# packages (R8). Debug keeps DEBUG and the prototype.
check_release() {
  local app="$work/Build/Products/Release-iphoneos/ComicStudio.app" signing=unsigned check target configuration
  if grep -q XCRemoteSwiftPackageReference ComicStudio.xcodeproj/project.pbxproj || grep -q '\.package(' Package.swift; then
    echo "The app takes no third-party packages (R8): remove the package reference from the project or Package.swift." >&2
    exit 1
  fi
  # A local Signing.xcconfig turns the signing switch on; CI never has one.
  if [[ -f Signing.xcconfig ]]; then signing=signed; fi
  echo "Signing switch: $signing"
  for check in "ComicStudio Release" "ComicStudioUITests Release" "ComicStudio Debug"; do
    read -r target configuration <<< "$check"
    xcodebuild -project ComicStudio.xcodeproj -target "$target" -configuration "$configuration" -showBuildSettings -json |
      python3 -c '
import json
import sys

target, configuration, signing = sys.argv[1:4]
settings = next(entry["buildSettings"] for entry in json.load(sys.stdin) if entry.get("target") == target)
conditions = settings.get("SWIFT_ACTIVE_COMPILATION_CONDITIONS", "").split()
expected = {}
if configuration == "Release":
    expected["IPHONEOS_DEPLOYMENT_TARGET"] = "17.0"
    if target == "ComicStudio":
        expected.update({
            "SWIFT_COMPILATION_MODE": "wholemodule",
            "VALIDATE_PRODUCT": "YES",
            "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
            "PLATFORM_NAME": "iphoneos",
        })
problems = ["%s is %r, expected %r" % (key, settings.get(key), value)
            for key, value in expected.items() if settings.get(key) != value]
if target == "ComicStudio":
    present = {"DEBUG", "COMIC_STUDIO_PROTOTYPE"} if configuration == "Debug" else set()
    for flag in ("DEBUG", "COMIC_STUDIO_PROTOTYPE"):
        if (flag in conditions) != (flag in present):
            problems.append("SWIFT_ACTIVE_COMPILATION_CONDITIONS %s %s" % ("lacks" if flag in present else "includes", flag))
    # Only Install-on-iPhone.command sets it, for a copy that never goes to the App Store.
    if "COMIC_STUDIO_PERSONAL" in conditions:
        problems.append("COMIC_STUDIO_PERSONAL is set outside the installer")
    entitlements = settings.get("CODE_SIGN_ENTITLEMENTS", "")
    if signing == "signed":
        if "COMIC_STUDIO_SIGNED" not in conditions:
            problems.append("Signing.xcconfig exists but COMIC_STUDIO_SIGNED is not set")
        if entitlements != "ComicStudio.entitlements":
            problems.append("CODE_SIGN_ENTITLEMENTS is %r, expected ComicStudio.entitlements" % entitlements)
        if not settings.get("DEVELOPMENT_TEAM"):
            problems.append("Signing.xcconfig exists but DEVELOPMENT_TEAM is empty")
    else:
        if "COMIC_STUDIO_SIGNED" in conditions:
            problems.append("COMIC_STUDIO_SIGNED is set without Signing.xcconfig")
        if entitlements:
            problems.append("CODE_SIGN_ENTITLEMENTS is %r without Signing.xcconfig" % entitlements)
if problems:
    sys.exit("%s settings for %s: %s." % (configuration, target, "; ".join(problems)))
print("%s settings for %s: checked." % (configuration, target))
' "$target" "$configuration" "$signing"
  done
  plutil -lint ComicStudio.entitlements
  xcodebuild -project ComicStudio.xcodeproj -scheme ComicStudio -configuration Release -derivedDataPath "$work" \
    -destination "generic/platform=iOS" CODE_SIGNING_ALLOWED=NO build
  if [[ ! -f "$app/PrivacyInfo.xcprivacy" ]]; then
    echo "The Release app has no PrivacyInfo.xcprivacy (R6)." >&2
    exit 1
  fi
  plutil -lint "$app/PrivacyInfo.xcprivacy"
  python3 - "$app" ComicStudio.entitlements <<'PYTHON'
import plistlib
import sys
from pathlib import Path

app, entitlements_path = Path(sys.argv[1]), Path(sys.argv[2])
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
for seam in (b"COMIC_UI_TEST_", b"ScriptedTransport"):
    if seam in binary:
        problems.append("the Release binary still holds the UI test seam %s (D6)" % seam.decode())
# R1: creating, importing, editing and exporting comics on the device compile out of Release; opening and removing
# what is already there stay. Swift can keep a literal of 15 UTF-8 bytes or fewer inside instructions instead of the
# binary's strings, so only longer words can be relied on, one set for each path: the editor, Edit and My comics' New
# draft (their accessibility identifiers), import (My comics' Import PDF identifier, its progress and its failure) and
# export (its failure). "Import PDF" and "Export PDF" are 10 bytes, so they may never appear even when the code is
# there; they are checked as extras only.
for marker in ("localEditor.", "localReader.edit", "myComics.newDraft",
               "myComics.importPDF", "Adding the PDF…", "Couldn’t import this PDF", "Couldn’t export PDF",
               "Import PDF", "Export PDF"):
    if marker.encode() in binary:
        problems.append("the Release binary still holds the on-device prototype (%s, R1)" % marker)

# R6: the manifest declares no tracking, the collected types and exactly the two required-reason APIs the app uses.
# Each collected type is for app functionality only, never tracking, and linked to the account, as the privacy label
# says (R108; dreamstreamcomicstudio/docs/ios/APP_STORE.md, part 3).
with open(app / "PrivacyInfo.xcprivacy", "rb") as handle:
    manifest = plistlib.load(handle)
if manifest.get("NSPrivacyTracking") is not False:
    problems.append("NSPrivacyTracking must be false")
if manifest.get("NSPrivacyTrackingDomains") != []:
    problems.append("NSPrivacyTrackingDomains must be empty")
collected = {"Name", "EmailAddress", "PhoneNumber", "UserID", "DeviceID", "PhotosorVideos", "OtherUserContent",
             "CustomerSupport", "OtherDataTypes", "ProductInteraction", "CrashData", "PerformanceData",
             "OtherDiagnosticData"}
declared = {}
for entry in manifest.get("NSPrivacyCollectedDataTypes", []):
    kind = str(entry.get("NSPrivacyCollectedDataType", "")).replace("NSPrivacyCollectedDataType", "", 1)
    declared[kind] = entry
    if kind not in collected:
        continue
    if (entry.get("NSPrivacyCollectedDataTypeLinked") is not True
            or entry.get("NSPrivacyCollectedDataTypeTracking") is not False
            or entry.get("NSPrivacyCollectedDataTypePurposes") != ["NSPrivacyCollectedDataTypePurposeAppFunctionality"]):
        problems.append("collected type %s must be linked, not tracking, for app functionality only" % kind)
if set(declared) != collected:
    problems.append("collected types are %s, expected %s" % (sorted(declared), sorted(collected)))
reasons = {str(entry.get("NSPrivacyAccessedAPIType", "")): entry.get("NSPrivacyAccessedAPITypeReasons")
           for entry in manifest.get("NSPrivacyAccessedAPITypes", [])}
expected_reasons = {"NSPrivacyAccessedAPICategoryUserDefaults": ["CA92.1"],
                    "NSPrivacyAccessedAPICategorySystemBootTime": ["35F9.1"]}
if reasons != expected_reasons:
    problems.append("required-reason APIs are %r, expected %r" % (reasons, expected_reasons))

# EXPERIENCE 2.9: Siri, Spotlight and the Shortcuts app find the App Shortcuts through the metadata Xcode writes into the
# app. A build that skips it only warns, and the shortcuts are then missing without a word.
metadata = b"".join(path.read_bytes() for path in (app / "Metadata.appintents").rglob("*") if path.is_file())
for intent in ("ContinueReadingIntent", "OpenLibraryIntent", "ReadToMeIntent"):
    if intent.encode() not in metadata:
        problems.append("the App Shortcut %s is missing from Metadata.appintents" % intent)

# D4: the entitlements a signed build uses.
with open(entitlements_path, "rb") as handle:
    entitlements = plistlib.load(handle)
if entitlements.get("com.apple.developer.applesignin") != ["Default"]:
    problems.append("ComicStudio.entitlements lacks Sign in with Apple")
if set(entitlements.get("com.apple.developer.associated-domains", [])) != {
        "applinks:comics.dreamstreamstudio.ai", "webcredentials:comics.dreamstreamstudio.ai",
        "webcredentials:dreamstreamstudio.ai"}:
    problems.append("ComicStudio.entitlements has the wrong associated domains")
if "aps-environment" not in entitlements:
    problems.append("ComicStudio.entitlements lacks aps-environment")
if entitlements.get("com.apple.security.application-groups") != ["group.ai.dreamstreamstudio.comicstudio"]:
    problems.append("ComicStudio.entitlements has the wrong App Group")
if problems:
    sys.exit("Release app: " + "; ".join(problems) + ".")
print("Release app: name, launch screen, export flag, purpose strings, privacy manifest, App Shortcuts, entitlements, "
      "test seams and the on-device prototype checked.")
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
      static_checks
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
