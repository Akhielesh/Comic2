#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != Darwin ]]; then
  echo "Run this file on the Mac where you want to build Comic Studio."
  exit 1
fi

project_dir="$(cd "$(dirname "$0")" && pwd)"
developer="$("$project_dir/Live-Preview-on-Mac.command" --prepare-xcode build)"
export DEVELOPER_DIR="$developer"
xcodebuild_bin="$developer/usr/bin/xcodebuild"
open -a "${developer%/Contents/Developer}" "$project_dir/ComicStudio.xcodeproj"
selection="$(python3 "$project_dir/scripts/select-simulator.py" iphone)"
read -r device state <<< "$selection"
echo "Starting the iPhone simulator…"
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
