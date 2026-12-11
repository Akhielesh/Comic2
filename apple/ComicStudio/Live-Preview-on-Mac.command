#!/bin/bash
set -euo pipefail

case "${1:-}" in
  ""|--once) if [[ $# -gt 1 ]]; then exit 2; fi ;;
  --prepare-xcode) if [[ $# != 2 || ( "$2" != build && "$2" != prebuilt ) ]]; then exit 2; fi ;;
  --show-device) if [[ $# != 2 || -z "${DEVELOPER_DIR:-}" ]]; then exit 2; fi ;;
  *) echo "Usage: Live-Preview-on-Mac.command [--once]" >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != Darwin ]]; then
  echo "Open Live-Preview-on-Mac.command on your Mac."
  exit 1
fi

xcode_candidates() {
  local path
  printf '%s\n' "${DEVELOPER_DIR:-}" "$(xcode-select -p 2>/dev/null || true)"
  for path in /Applications/Xcode*.app "$HOME"/Applications/Xcode*.app "$HOME"/Downloads/Xcode*.app; do
    [[ -d "$path" ]] && printf '%s\n' "$path"
  done
  # Also find Xcode beta or renamed bundles outside the usual folders.
  if command -v mdfind >/dev/null 2>&1; then
    mdfind 'kMDItemCFBundleIdentifier == "com.apple.dt.Xcode"' 2>/dev/null || true
  fi
}

xcode_version() {
  local version
  version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$1/../Info.plist" 2>/dev/null || true)
  if [[ -z "$version" ]]; then
    version=$(DEVELOPER_DIR="$1" "$1/usr/bin/xcodebuild" -version 2>/dev/null | awk '/^Xcode / {print $2}' || true)
  fi
  printf '%s\n' "$version"
}

has_iphone_runtime() {
  awk '/^iOS / {split($2,v,"."); if (v[1]+0>=17 && $0 !~ /unavailable/) ok=1} END {exit !ok}'
}

find_xcode() {
  local kind="$1" minimum="$2" candidate version sdk candidate_major inventory
  local no_runtime="" needs_setup="" saw_full="" selected
  selected=$(xcode-select -p 2>/dev/null || true)
  echo "Command Line Tools selection: ${selected:-none}." >&2
  while IFS= read -r candidate; do
    candidate=${candidate%/}
    [[ "$candidate" == *.app ]] && candidate="$candidate/Contents/Developer"
    [[ "$candidate" == */Contents/Developer && -x "$candidate/usr/bin/xcodebuild" ]] || continue
    saw_full=1
    version=$(xcode_version "$candidate")
    sdk=$(DEVELOPER_DIR="$candidate" xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null || true)
    echo "Detected Xcode ${version:-unknown}, iPhone Simulator SDK ${sdk:-unavailable}, at $candidate." >&2
    candidate_major=${version%%.*}
    [[ "$candidate_major" =~ ^[0-9]+$ && "$candidate_major" -ge "$minimum" ]] || continue
    if [[ "$kind" == build ]]; then
      local sdk_major=${sdk%%.*}
      if ! [[ "$sdk_major" =~ ^[0-9]+$ && "$sdk_major" -ge 18 ]]; then
        if [[ -z "$sdk" && -z "$needs_setup" ]]; then needs_setup="$candidate"; fi
        continue
      fi
    fi
    if inventory=$(DEVELOPER_DIR="$candidate" xcrun simctl list runtimes available 2>/dev/null) &&
       has_iphone_runtime <<< "$inventory"; then
      printf '%s\n' "$candidate"
      return 0
    fi
    if [[ -z "$no_runtime" ]]; then no_runtime="$candidate"; fi
  done < <(xcode_candidates | awk 'NF { sub(/\/$/,""); if (/[.]app$/) $0=$0 "/Contents/Developer"; if (!seen[$0]++) print }')
  candidate=${no_runtime:-$needs_setup}
  if [[ -n "$candidate" ]]; then printf '%s\n' "$candidate"; return 0; fi
  if [[ -z "$saw_full" ]]; then
    echo "Couldn't locate a full Xcode app. The standalone Command Line Tools cannot run an iPhone simulator." >&2
    echo "Move the downloaded Xcode.app to Applications, open it once, then reopen this launcher." >&2
  elif [[ "$kind" == build ]]; then
    echo "Building the iPhone app requires Xcode 16 or later with an iOS 18 or later simulator SDK." >&2
  else
    echo "This iPhone preview requires an iOS 17 or later simulator runtime supported by Xcode 15 or later." >&2
  fi
  echo "For help, copy the detected paths and versions above plus the output of: sw_vers -productVersion" >&2
  return 1
}

prepare_xcode() {
  local kind="$1" minimum=16 sdk sdk_major inventory
  if [[ "$kind" == prebuilt ]]; then minimum=15; fi
  developer=$(find_xcode "$kind" "$minimum") || return 1
  export DEVELOPER_DIR="$developer"
  xcodebuild_bin="$developer/usr/bin/xcodebuild"
  if ! "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; then
    echo "Finish the first-launch prompts in Xcode. The preview will continue automatically." >&2
    open "${developer%/Contents/Developer}" >&2
    until "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; do sleep 5; done
  fi
  sdk=$(xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null || true)
  sdk_major=${sdk%%.*}
  echo "Using Xcode $(xcode_version "$developer") at $developer (iPhone Simulator SDK ${sdk:-unavailable})." >&2
  if [[ "$kind" == build ]] && ! [[ "$sdk_major" =~ ^[0-9]+$ && "$sdk_major" -ge 18 ]]; then
    echo "An iOS 18+ simulator SDK is needed to compile this app. Check the Xcode installation at the path above." >&2
    printf 'To inspect it, run: DEVELOPER_DIR=%q xcrun --sdk iphonesimulator --show-sdk-version\n' "$developer" >&2
    return 1
  fi
  if ! inventory=$(xcrun simctl list runtimes available); then
    echo "Xcode couldn't list its simulator runtimes. Open Xcode to finish setup and check Settings → Components." >&2
    printf 'To inspect the error, run: DEVELOPER_DIR=%q xcrun simctl list runtimes available\n' "$developer" >&2
    return 1
  fi
  if ! has_iphone_runtime <<< "$inventory"; then
    echo "No iOS 17 or later simulator runtime is available. Downloading the runtime supplied by this Xcode…" >&2
    until "$xcodebuild_bin" -downloadPlatform iOS >&2; do
      if [[ "${2:-}" == --once ]]; then return 1; fi
      echo "The simulator runtime download didn’t finish. Retrying in one minute." >&2
      sleep 60
    done
  fi
}

if [[ "${1:-}" == --prepare-xcode ]]; then
  prepare_xcode "$2" --once
  printf '%s\n' "$DEVELOPER_DIR"
  exit 0
elif [[ "${1:-}" != --show-device ]]; then
  echo "Preparing Xcode and the iPhone simulator…"
  prepare_xcode build "${1:-}"
fi

exec python3 -u - "$@" <<'PYTHON'
import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlencode

url = "https://github.com/Akhielesh/Comic2.git"
branch = "codex/apple-comic-studio"
remote_ref = "refs/remotes/origin/" + branch
project_path = Path("apple/ComicStudio")
bundle_id = "ai.dreamstreamstudio.comicstudio"
cache = Path.home() / "Library/Caches/ai.dreamstreamstudio.comicstudio/LivePreview"
if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_TEMP"):
    cache = Path(os.environ["RUNNER_TEMP"]) / "ComicStudioLivePreview"
repo = cache / "source"
project = repo / project_path
developer = Path(os.environ["DEVELOPER_DIR"])
interval = 60
once = sys.argv[1:] == ["--once"]
ci = os.environ.get("GITHUB_ACTIONS") == "true"
os.environ["GIT_TERMINAL_PROMPT"] = "0"

def run(args, capture=False, cwd=None):
    return subprocess.run(args, cwd=cwd, stdin=subprocess.DEVNULL, check=True,
                          stdout=subprocess.PIPE if capture else None, text=True).stdout

def git(*args, capture=True):
    return run(["git", "-c", "credential.helper=", *args], cwd=repo, capture=capture)

def refresh():
    if not repo.exists():
        print("Downloading DreamStream Comic Studio for the first build…")
        with tempfile.TemporaryDirectory(prefix="clone-", dir=cache) as temporary:
            staging = Path(temporary) / "source"
            run(["git", "-c", "credential.helper=", "clone", "--single-branch", "--branch", branch,
                 "--depth=1", "--filter=blob:none", "--no-checkout", url, str(staging)])
            run(["git", "sparse-checkout", "set", "--no-cone", "/apple/ComicStudio/"], cwd=staging)
            staging.rename(repo)
    else:
        if git("config", "--get", "remote.origin.url").strip() != url:
            sys.exit(f"The preview checkout has a different origin. Its files are at {repo}.")
        git("fetch", "--quiet", "--no-tags", "--depth=1", "--filter=blob:none", "origin",
            "+refs/heads/" + branch + ":" + remote_ref)
    return git("rev-parse", "--verify", remote_ref).strip()

def select_device():
    saved = cache / "simulator-id"
    preferred = saved.read_text().strip() if saved.is_file() else ""
    selector = project / "scripts/select-simulator.py"
    selection = run([sys.executable, str(selector), "iphone", preferred], capture=True)
    device, _ = selection.strip().split()
    saved.write_text(device + "\n")
    return device

def simctl(*args, capture=False):
    return run(["xcrun", "simctl", *args], capture=capture)

def reveal_device(device):
    # Device Hub is alongside Xcode's Developer folder. Older Xcodes bundle Simulator inside it.
    roots = [developer.parent / "Applications", developer / "Applications"]
    candidates = [(name, root / (name + ".app")) for name in ("DeviceHub", "Device Hub", "Simulator")
                  for root in roots if (root / (name + ".app")).is_dir()]
    if not candidates:
        for name in ("DeviceHub", "Simulator"):
            located = subprocess.run(["xcrun", "--find", name], capture_output=True, text=True)
            if located.returncode == 0:
                for path in Path(located.stdout.strip()).parents:
                    if (path.stem in ("Simulator", "Device Hub", "DeviceHub") and path.suffix == ".app"
                            and path.is_dir() and developer.parent.resolve() in path.resolve().parents):
                        candidates.append((name, path))
                        break
    if not candidates and ci:
        raise RuntimeError(f"No Device Hub or Simulator bundle was found for {developer}.")
    if not ci:
        candidates += [(name, name) for name in ("Device Hub", "Simulator")]
    for name, app in candidates:
        if isinstance(app, Path):
            print(f"Found {name} at {app}.")
        args = ["open", "-a", str(app)]
        if device:
            if name == "Simulator":
                args += ["--args", "-CurrentDeviceUDID", device]
            else:
                args += ["devices://device/open?" + urlencode({"id": device})]
        if subprocess.run(args, stdin=subprocess.DEVNULL).returncode == 0:
            return "Simulator" if name == "Simulator" else "Device Hub"
    if ci:
        print("The simulator viewer bundle exists. A window could not be opened in this CI session.")
        return
    raise RuntimeError("In Xcode, choose Xcode → Open Developer Tool → Device Hub, select the booted iPhone "
                       "in the sidebar, then choose View Screen. Older Xcodes list Simulator in Open Developer Tool.")

if sys.argv[1:2] == ["--show-device"]:
    try:
        reveal_device(sys.argv[2])
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
    sys.exit(0)

def install_and_launch(device, app):
    backup_dir = cache / ("rollback-" + device)
    backup = backup_dir / "ComicStudio.app"
    if not backup.exists():
        prior = subprocess.run(["xcrun", "simctl", "get_app_container", device, bundle_id, "app"],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        installed = Path(prior.stdout.strip())
        if prior.returncode == 0 and installed.is_absolute() and installed.is_dir():
            with tempfile.TemporaryDirectory(prefix="app-", dir=cache) as temporary:
                staged = Path(temporary) / "ComicStudio.app"
                run(["ditto", prior.stdout.strip(), str(staged)])
                backup_dir.mkdir(exist_ok=True)
                staged.rename(backup)
    try:
        simctl("install", device, str(app))
        simctl("launch", "--terminate-running-process", device, bundle_id)
    except subprocess.CalledProcessError:
        if backup.is_dir():
            print("Restoring the previous simulator build…")
            simctl("install", device, str(backup))
            simctl("launch", "--terminate-running-process", device, bundle_id)
        raise
    if backup_dir.is_dir():
        shutil.rmtree(backup_dir)

def preview(revision, first_launch):
    # Only the files used to compile the app trigger a simulator reinstall.
    paths = ["ComicStudio", "ComicStudio.xcodeproj", "AppleSDK.xcconfig", "ComicStudio-Info.plist", "Package.swift"]
    signature = git("ls-tree", revision, "--", *(str(project_path / p) for p in paths))
    if not signature:
        raise RuntimeError("The native project is missing from the development branch.")
    if signature == last_signature:
        return signature

    git("checkout", "--quiet", "--detach", revision)
    device = select_device()
    derived = cache / "DerivedData"
    print(f"Starting iPhone {device}…")
    simctl("bootstatus", device, "-b")
    if first_launch:
        viewer = None
        try:
            viewer = reveal_device(device)
        except RuntimeError as error:
            if ci:
                raise
            print(error)
        print("The first app build can take several minutes.")
        if viewer == "Simulator":
            print("To bring the iPhone forward, choose Xcode → Open Developer Tool → Simulator.")
        elif viewer == "Device Hub":
            print("In Device Hub, select the booted iPhone, then choose View Screen.")
    print(f"Building iPhone preview {revision[:8]}…")
    run([str(developer / "usr/bin/xcodebuild"), "-quiet", "-project", str(project / "ComicStudio.xcodeproj"),
         "-scheme", "ComicStudio", "-configuration", "Debug", "-destination", "platform=iOS Simulator,id=" + device,
         "-derivedDataPath", str(derived), "build"])
    app = derived / "Build/Products/Debug-iphonesimulator/ComicStudio.app"
    print("Installing and launching DreamStream Comic Studio…")
    install_and_launch(device, app)
    print(f"DreamStream {revision[:8]} launched on iPhone {device}.")
    try:
        reveal_device(device)
    except RuntimeError as error:
        if ci:
            raise
        print("The app is installed. Its simulator window could not be opened automatically.")
        print(error)
    if not once:
        print("Checking for iOS updates every minute. Control-C stops the preview watcher.")
    return signature

cache.mkdir(parents=True, exist_ok=True)
lock = (cache / "watch.lock").open("a")
try:
    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    print("A preview is already running. Reopening its iPhone screen…")
    saved = cache / "simulator-id"
    device = saved.read_text().strip() if saved.is_file() else ""
    try:
        if device:
            simctl("bootstatus", device, "-b")
            installed = subprocess.run(["xcrun", "simctl", "get_app_container", device, bundle_id, "app"],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if installed.returncode == 0:
                activation = subprocess.run(["xcrun", "simctl", "launch", device, bundle_id])
                if activation.returncode:
                    print("Opening the iPhone while the existing preview finishes launching Comic Studio.")
        reveal_device(device)
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Couldn’t reopen the iPhone. {error}")
    if not device:
        print("The first preview window will open its selected iPhone as soon as setup finishes.")
    sys.exit(0 if not once else "The existing preview owns the build.")
last_signature = None
try:
    while True:
        revision = None
        try:
            revision = refresh()
        except (OSError, subprocess.CalledProcessError) as error:
            if once:
                sys.exit(f"Couldn’t fetch the latest source. ({error})")
            print(f"Couldn’t fetch the latest source. Retrying in one minute. ({error})")
            if not last_signature and (repo / ".git").is_dir():
                try:
                    revision = git("rev-parse", "--verify", remote_ref).strip()
                    print("Opening the previously downloaded version.")
                except subprocess.CalledProcessError:
                    pass
        if revision:
            try:
                last_signature = preview(revision, last_signature is None)
            except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
                if once:
                    sys.exit(f"Preview update did not finish. ({error})")
                print(f"Preview update did not finish. Retrying in one minute. ({error})")
        if once:
            break
        time.sleep(interval)
except KeyboardInterrupt:
    print("\nStopped checking for updates.")
PYTHON
