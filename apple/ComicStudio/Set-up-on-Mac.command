#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != Darwin ]]; then
  echo "Run this file on the Mac where you want to build Comic Studio."
  exit 1
fi

project_dir="$(cd "$(dirname "$0")" && pwd)"
find_xcode() {
  local candidate
  for candidate in "${DEVELOPER_DIR:-}" "$(xcode-select -p 2>/dev/null || true)" /Applications/Xcode.app/Contents/Developer /Applications/Xcode*.app/Contents/Developer "$HOME/Applications/Xcode.app/Contents/Developer" "$HOME/Downloads/Xcode.app/Contents/Developer"; do
    if [[ -x "$candidate/usr/bin/xcodebuild" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

if ! developer="$(find_xcode)"; then
  open 'macappstore://apps.apple.com/app/id497799835'
  echo "Choose Get or Install in the Mac App Store. This window will continue when Xcode is installed in Applications."
  until developer="$(find_xcode)"; do sleep 10; done
fi

export DEVELOPER_DIR="$developer"
xcodebuild_bin="$developer/usr/bin/xcodebuild"
if ! "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; then
  open "${developer%/Contents/Developer}"
  echo "Complete Xcode’s first-launch prompts and license review. This window will continue when setup finishes."
  until "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; do sleep 5; done
fi
xcode_version="$("$xcodebuild_bin" -version | awk '/^Xcode / {print $2; exit}')"
echo "Using Xcode $xcode_version"
sdk_version="$(xcrun --sdk iphoneos --show-sdk-version)"
if ! awk -v n="$sdk_version" 'BEGIN {split(n,v,"."); exit !(v[1]>27 || (v[1]==27 && v[2]>=1))}'; then
  open 'macappstore://apps.apple.com/app/id497799835'
  echo "Comic Studio needs the iOS 27.1 SDK for iPhone Duo. Install Xcode 27.1 or newer, then run setup again."
  exit 1
fi
if ! xcrun simctl list runtimes available | awk '/^iOS / {split($2,v,"."); if (v[1]>27 || (v[1]==27 && v[2]>=1)) found=1} END {exit !found}'; then
  "$xcodebuild_bin" -downloadPlatform iOS
fi
open -a "${developer%/Contents/Developer}" "$project_dir/ComicStudio.xcodeproj"
selection="$(python3 "$project_dir/scripts/select-simulator.py" iphone)"
read -r device state <<< "$selection"
echo "Starting the iPhone in Device Hub…"
xcrun simctl bootstatus "$device" -b
"$project_dir/Live-Preview-on-Mac.command" --show-device "$device" || echo "Continuing to build the app…"
build_dir="$project_dir/DerivedData"
echo "The iPhone home screen appears first. Building Comic Studio can take several minutes…"
"$xcodebuild_bin" -project "$project_dir/ComicStudio.xcodeproj" -scheme ComicStudio \
  -configuration Debug -destination "platform=iOS Simulator,id=$device" \
  -derivedDataPath "$build_dir" build
app="$build_dir/Build/Products/Debug-iphonesimulator/ComicStudio.app"
xcrun simctl install "$device" "$app"
bundle_id=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")
xcrun simctl launch --terminate-running-process "$device" "$bundle_id"
"$project_dir/Live-Preview-on-Mac.command" --show-device "$device"
echo "DreamStream Comic Studio launched on the selected iPhone."
