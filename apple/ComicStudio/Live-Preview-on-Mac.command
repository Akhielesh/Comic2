#!/bin/bash
set -euo pipefail

case "${1:-}" in
  "") ;;
  --once) ;;
  *) echo "Usage: Live-Preview-on-Mac.command [--once]" >&2; exit 2 ;;
esac
if [[ $# -gt 1 ]]; then echo "Use --once for a single build and launch." >&2; exit 2; fi

if [[ "$(uname -s)" != Darwin ]]; then
  echo "Open Live-Preview-on-Mac.command on your Mac."
  exit 1
fi

find_xcode() {
  local candidate version fallback=""
  for candidate in "${DEVELOPER_DIR:-}" "$(xcode-select -p 2>/dev/null || true)" /Applications/Xcode*.app/Contents/Developer "$HOME"/Applications/Xcode*.app/Contents/Developer "$HOME"/Downloads/Xcode*.app/Contents/Developer; do
    if [[ -x "$candidate/usr/bin/xcodebuild" ]]; then
      if [[ -z "$fallback" ]]; then fallback="$candidate"; fi
      version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$candidate/../Info.plist" 2>/dev/null || true)
      if awk -v v="$version" 'BEGIN {split(v,p,"."); exit !(p[1]+0>27 || (p[1]+0==27 && p[2]+0>=1))}'; then
        printf '%s\n' "$candidate"
        return 0
      fi
    fi
  done
  if [[ -n "$fallback" ]]; then printf '%s\n' "$fallback"; return 0; fi
  return 1
}

if ! developer="$(find_xcode)"; then
  open 'macappstore://apps.apple.com/app/id497799835'
  echo "Install Xcode in Applications. This window will continue when it is ready."
  until developer="$(find_xcode)"; do sleep 10; done
fi
export DEVELOPER_DIR="$developer"
xcodebuild_bin="$developer/usr/bin/xcodebuild"
if ! "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; then
  open "${developer%/Contents/Developer}"
  echo "Finish the first-launch prompts in Xcode. The preview will continue automatically."
  until "$xcodebuild_bin" -checkFirstLaunchStatus >/dev/null 2>&1; do sleep 5; done
fi
if ! xcrun --sdk iphonesimulator --show-sdk-version | awk -F. 'NF && ($1>27 || ($1==27 && $2>=1)) {ok=1} END {exit !ok}'; then
  echo "This project needs Xcode with the iOS 27.1 SDK or newer. Update Xcode and reopen the launcher."
  exit 1
fi
if ! xcrun simctl list runtimes available | awk '/^iOS / {split($2,v,"."); if (v[1]>=17) ok=1} END {exit !ok}'; then
  echo "Downloading the iPhone simulator runtime. The first download can take several minutes."
  until "$xcodebuild_bin" -downloadPlatform iOS; do
    if [[ "${1:-}" == --once ]]; then exit 1; fi
    echo "The simulator runtime download didn’t finish. Retrying in one minute."
    sleep 60
  done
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
    paths = ["ComicStudio", "ComicStudio.xcodeproj", "ComicStudio-Info.plist", "Package.swift"]
    signature = git("ls-tree", revision, "--", *(str(project_path / p) for p in paths))
    if not signature:
        raise RuntimeError("The native project is missing from the development branch.")
    if signature == last_signature:
        return signature

    git("checkout", "--quiet", "--detach", revision)
    device = select_device()
    derived = cache / "DerivedData"
    print(f"Building iPhone preview {revision[:8]}…")
    run([str(developer / "usr/bin/xcodebuild"), "-quiet", "-project", str(project / "ComicStudio.xcodeproj"),
         "-scheme", "ComicStudio", "-configuration", "Debug", "-destination", "platform=iOS Simulator,id=" + device,
         "-derivedDataPath", str(derived), "build"])
    app = derived / "Build/Products/Debug-iphonesimulator/ComicStudio.app"
    simctl("bootstatus", device, "-b")
    install_and_launch(device, app)
    if first_launch:
        try:
            run(["open", "-a", str(developer / "Applications/Simulator.app"), "--args", "-CurrentDeviceUDID", device])
        except subprocess.CalledProcessError:
            print("Comic Studio launched. Open Simulator on your Mac to see it.")
    print(f"Running {revision[:8]}.")
    if not once:
        print("Checking for iOS updates every minute. Control-C stops the preview watcher.")
    return signature

cache.mkdir(parents=True, exist_ok=True)
lock = (cache / "watch.lock").open("a")
try:
    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit("The live preview is already open. Use its existing Terminal window.")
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
