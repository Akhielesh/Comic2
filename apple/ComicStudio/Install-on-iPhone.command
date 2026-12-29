#!/bin/bash
# Puts DreamStream on your own iPhone from this Mac, with Xcode, a cable and a free Apple Account. No paid Apple
# Developer membership is needed. Apple lets such a copy open for 7 days; run this again to renew or update it, and the
# comics on the phone stay.
#
# It downloads the app's source to ~/Library/Caches, builds and installs it, and leaves a file on the Desktop that runs
# the newest version of this script.
set -euo pipefail

if [[ "${1:-}" != --self-test ]]; then
  if [[ "$(uname -s)" != Darwin ]]; then
    echo "Run this on the Mac your iPhone is connected to."
    exit 1
  fi

  # The newest full Xcode, wherever it is; the Command Line Tools alone cannot build an iPhone app.
  best="" best_version=0
  while IFS= read -r candidate; do
    candidate="${candidate%/}"
    if [[ "$candidate" == *.app ]]; then candidate="$candidate/Contents/Developer"; fi
    if [[ "$candidate" != */Contents/Developer || ! -x "$candidate/usr/bin/xcodebuild" ]]; then continue; fi
    version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$candidate/../Info.plist" 2>/dev/null || true)
    major=${version%%.*}
    rest=${version#*.}
    minor=${rest%%.*}
    if ! [[ "$major" =~ ^[0-9]+$ ]]; then continue; fi
    if ! [[ "$minor" =~ ^[0-9]+$ ]]; then minor=0; fi
    if (( major * 1000 + minor > best_version )); then
      best="$candidate"
      best_version=$(( major * 1000 + minor ))
    fi
  done < <(
    xcode-select -p 2>/dev/null || true
    for path in /Applications/Xcode*.app "$HOME"/Applications/Xcode*.app "$HOME"/Downloads/Xcode*.app; do
      if [[ -d "$path" ]]; then printf '%s\n' "$path"; fi
    done
    mdfind 'kMDItemCFBundleIdentifier == "com.apple.dt.Xcode"' 2>/dev/null || true
  )
  if (( best_version < 16000 )); then
    echo "This needs Xcode 16 or newer. Install Xcode from the App Store, open it once, then run this again."
    open "macappstore://apps.apple.com/app/xcode/id497799835" 2>/dev/null || true
    exit 1
  fi
  export DEVELOPER_DIR="$best"
  if ! "$best/usr/bin/xcodebuild" -checkFirstLaunchStatus >/dev/null 2>&1; then
    echo "Xcode has to finish its first-launch setup. Follow its prompts; this continues on its own."
    open "${best%/Contents/Developer}"
    until "$best/usr/bin/xcodebuild" -checkFirstLaunchStatus >/dev/null 2>&1; do sleep 5; done
  fi
fi </dev/null  # Piped from curl, standard input is the rest of this script: no tool above may read it.

exec python3 -u - "$@" <<'PYTHON'
import datetime
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import time

URL = "https://github.com/Akhielesh/Comic2.git"
BRANCH = "Dreamstrream-v1"
SCRIPT = "https://raw.githubusercontent.com/Akhielesh/Comic2/" + BRANCH + "/apple/ComicStudio/Install-on-iPhone.command"
PROJECT = "apple/ComicStudio"
CACHE = Path.home() / "Library/Caches/ai.dreamstreamstudio.comicstudio/OnMyPhone"


class Stop(Exception):
    """Something the person has to do first; the message says what."""


def say(text=""):
    print(text, flush=True)


def ask(prompt):
    """Reads from the terminal: standard input holds this script."""
    try:
        with open("/dev/tty") as terminal:
            print(prompt, end=" ", flush=True)
            return terminal.readline().strip()
    except OSError:
        raise Stop("Open this in Terminal, so it can ask you to continue.")


def run(args, **options):
    return subprocess.run(args, stdin=subprocess.DEVNULL, text=True, **options)


# The Apple Account in Xcode

def teams_from(preferences):
    """Xcode's signed-in teams. Xcode 16 and later use the first key, earlier versions the second."""
    found = {}
    for key in ("IDEProvisioningTeamByIdentifier", "IDEProvisioningTeams"):
        for teams in (preferences.get(key) or {}).values():
            for team in teams if isinstance(teams, list) else [teams]:
                if isinstance(team, dict) and re.fullmatch(r"[A-Z0-9]{10}", str(team.get("teamID", ""))):
                    found.setdefault(team["teamID"], str(team.get("teamName") or team["teamID"]))
    return found


def team_in_subject(subject):
    """The team of a development certificate: the code in brackets after the name is not it."""
    found = re.search(r"(?:organizationalUnitName|OU)\s*=\s*([A-Z0-9]{10})\b", subject)
    return found.group(1) if found else None


def signed_in_teams():
    exported = subprocess.run(["defaults", "export", "com.apple.dt.Xcode", "-"], stdin=subprocess.DEVNULL,
                              capture_output=True)
    try:
        teams = teams_from(plistlib.loads(exported.stdout))
    except (plistlib.InvalidFileException, ValueError):
        teams = {}
    if teams:
        return teams
    # Xcode can list the account long before it writes its teams down; a certificate it made names the team too.
    certificate = run(["security", "find-certificate", "-c", "Apple Development", "-p"], capture_output=True)
    if certificate.returncode == 0:
        subject = subprocess.run(["openssl", "x509", "-noout", "-subject", "-nameopt", "multiline"], text=True,
                                 input=certificate.stdout, capture_output=True)
        team = team_in_subject(subject.stdout)
        if team:
            return {team: "your Apple Account"}
    return {}


def choose_team(project):
    teams = signed_in_teams()
    if not teams:
        say("Add your Apple Account to Xcode. A free one is fine:")
        say("  1. In Xcode, open the Xcode menu, then Settings, then Accounts.")
        say("  2. Click +, choose Apple Account and sign in.")
        xcode = str(Path(os.environ["DEVELOPER_DIR"]).parent.parent)
        run(["open", xcode])
        ask("Press Return here once your name shows in that list.")
        teams = signed_in_teams()
        if not teams:
            say("One more step, so Xcode sets your account up for signing:")
            say("  1. In the project that opens, click ComicStudio at the top left, then the ComicStudio target.")
            say("  2. Open Signing & Capabilities and choose your name under Team. A red message there is fine.")
            run(["open", "-a", xcode, str(project / "ComicStudio.xcodeproj")])
        while not teams:
            ask("Press Return here once your name is chosen under Team.")
            teams = signed_in_teams()
    if len(teams) == 1:
        return next(iter(teams.items()))
    choices = sorted(teams.items(), key=lambda team: team[1].lower())
    for number, (_, name) in enumerate(choices, 1):
        say("  %d. %s" % (number, name))
    while True:
        answer = ask("Which one should sign the app? Type its number:")
        if answer.isdigit() and 1 <= int(answer) <= len(choices):
            return choices[int(answer) - 1]


# The iPhone

def phones_from(listing):
    """The physical iPhones and iPads that are reachable now, from devicectl's JSON."""
    phones = []
    for device in ((listing.get("result") or {}).get("devices") or []):
        # Xcode 27 moves everything under "properties" and will drop the three older groups.
        new = device.get("properties") or {}
        hardware = {**(device.get("hardwareProperties") or {}), **(new.get("hardware") or {})}
        state = {**(device.get("deviceProperties") or {}), **(new.get("state") or {})}
        connection = {**(device.get("connectionProperties") or {}), **(new.get("connection") or {})}
        system = (new.get("software") or {}).get("osVersionNumber") or state.get("osVersionNumber") or ""
        if isinstance(system, dict):
            system = system.get("stringValue") or ""
        if hardware.get("platform") not in ("iOS", "iPadOS") or hardware.get("reality") not in (None, "physical"):
            continue
        if "unavailable" in (connection.get("tunnelState"), connection.get("state")):
            continue
        mode = state.get("developerModeStatus")
        phones.append({
            "id": device.get("identifier"),
            "udid": hardware.get("udid"),
            "name": state.get("name") or hardware.get("marketingName") or "iPhone",
            "system": str(system),
            "paired": connection.get("pairingState") == "paired",
            # A word before Xcode 27, {"enabled": …} since. An unknown answer does not stop the install.
            "developer": not (mode == "disabled" or isinstance(mode, dict) and "disabled" in mode),
            "wired": connection.get("transportType") == "wired",
        })
    return sorted(phones, key=lambda phone: not phone["wired"])


def connected_phones():
    with tempfile.TemporaryDirectory() as folder:
        answer = Path(folder) / "devices.json"
        result = run(["xcrun", "devicectl", "list", "devices", "--timeout", "10", "--json-output", str(answer)],
                     capture_output=True)
        if not answer.is_file():
            raise Stop("Xcode could not look for iPhones: " + (result.stderr.strip() or "no answer") + ".")
        return phones_from(json.loads(answer.read_text()))


def next_step(phones):
    """What the person has to do before this phone can take the app, or None."""
    if not phones:
        return ("Connect your iPhone to this Mac with a cable and unlock it.",)
    phone = phones[0]
    if not phone["paired"] or not phone["udid"]:
        return ("On your iPhone, tap Trust and enter your passcode.",)
    if not phone["developer"]:
        return ("Turn on Developer Mode on your iPhone:",
                "  1. Settings, Privacy & Security, then Developer Mode at the very bottom.",
                "  2. Turn it on, let the iPhone restart, unlock it and tap Turn On.",
                "  If Developer Mode is not there, open Xcode's Window menu, Devices and Simulators, then look again.")
    return None


def wait_for_phone():
    shown = None
    while True:
        phones = connected_phones()
        step = next_step(phones)
        if step is None:
            return phones[0]
        if step != shown:
            for line in step:
                say(line)
            say("Waiting…")
            shown = step
        time.sleep(3)


# The app

def refresh_source():
    repo = CACHE / "source"
    git = ["git", "-c", "credential.helper="]
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    try:
        if not (repo / ".git").is_dir():
            say("Downloading DreamStream…")
            CACHE.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix="clone-", dir=CACHE) as temporary:
                staging = Path(temporary) / "source"
                run([*git, "clone", "--quiet", "--single-branch", "--branch", BRANCH, "--depth=1",
                     "--filter=blob:none", "--no-checkout", URL, str(staging)], check=True)
                run(["git", "sparse-checkout", "set", "--no-cone", "/" + PROJECT + "/"], check=True, cwd=staging)
                staging.rename(repo)
        else:
            run([*git, "fetch", "--quiet", "--no-tags", "--depth=1", "--filter=blob:none", "origin", BRANCH],
                check=True, cwd=repo)
            run([*git, "update-ref", "refs/remotes/origin/" + BRANCH, "FETCH_HEAD"], check=True, cwd=repo)
        run([*git, "checkout", "--quiet", "--force", "--detach", "refs/remotes/origin/" + BRANCH], check=True, cwd=repo)
    except subprocess.CalledProcessError:
        raise Stop("DreamStream could not be downloaded. Check the internet connection and run this again.")
    return repo / PROJECT


def bundle_id(team):
    """An identifier of its own: a free account that registers the app's real one can keep the paid account from it."""
    return "ai.dreamstreamstudio.comicstudio.mac." + team.lower()


LOCKED = "Unlock your iPhone, keep it unlocked and run this again."
GETTING_READY = ("Your iPhone is still getting ready to work with Xcode. Keep it connected and unlocked, wait a few "
                 "minutes, then run this again.")


def explain(log, phone, sdk):
    """The likely reason a build failed, in plain words, or None."""
    rules = (
        (r"No Accounts?\b|No Account for Team|session has expired|Unable to log in|authentication failed",
         "Xcode needs you to sign in again: Xcode, Settings, Accounts. Then run this again."),
        (r"Program License Agreement|PLA Update",
         "Apple has new terms to accept. Sign in at https://developer.apple.com/account, accept them, then run this "
         "again."),
        (r"maximum App ID limit",
         "A free Apple Account can register 10 apps in 7 days, and yours has. Try again in a few days."),
        (r"maximum number of (installed )?apps",
         "A free Apple Account can have 3 apps of its own on an iPhone. Delete one of them, then run this again."),
        (r"Developer Mode disabled", "Turn on Developer Mode on your iPhone (Settings, Privacy & Security), then run "
                                     "this again."),
        (r"device is locked|needs to be unlocked|could not be, unlocked", LOCKED),
    )
    for pattern, reason in rules:
        if re.search(pattern, log, re.IGNORECASE):
            return reason
    if major(phone["system"]) > major(sdk) > 0:
        return ("Your iPhone runs iOS %s, and this Xcode is made for iOS %s. Update Xcode in the App Store, then run "
                "this again." % (phone["system"], sdk))
    # Last: Xcode says that it timed out whatever it waited for, and names the reason after it.
    if re.search(r"Timed out waiting for all destinations|\bis busy\b", log, re.IGNORECASE):
        return GETTING_READY
    return None


def major(version):
    found = re.match(r"\d+", version or "")
    return int(found.group()) if found else 0


PROFILES = ("Library/Developer/Xcode/UserData/Provisioning Profiles", "Library/MobileDevice/Provisioning Profiles")


def read_profile(path):
    decoded = subprocess.run(["security", "cms", "-D", "-i", str(path)], stdin=subprocess.DEVNULL, capture_output=True)
    try:
        return plistlib.loads(decoded.stdout)
    except (plistlib.InvalidFileException, ValueError):
        return {}


def is_for_this_copy(profile, team):
    entitlements = profile.get("Entitlements") or {}
    return entitlements.get("application-identifier") == team + "." + bundle_id(team)


def forget_old_permission(home, team, read=read_profile):
    """Xcode signs with the 7-day permission it already has until that ends, so a copy renewed on day 5 would still stop
    on day 7. Without the old one it asks Apple for a new one. Only this copy's own are removed."""
    for folder in PROFILES:
        for path in sorted((Path(home) / folder).glob("*.mobileprovision")):
            if is_for_this_copy(read(path), team):
                path.unlink(missing_ok=True)


def build(project, team, phone):
    sdk = run(["xcrun", "--sdk", "iphoneos", "--show-sdk-version"], capture_output=True).stdout.strip()
    derived, log = CACHE / "DerivedData", CACHE / "build.log"
    forget_old_permission(Path.home(), team)
    command = [
        str(Path(os.environ["DEVELOPER_DIR"]) / "usr/bin/xcodebuild"), "-quiet",
        "-project", str(project / "ComicStudio.xcodeproj"), "-scheme", "ComicStudio", "-configuration", "Release",
        "-destination", "platform=iOS,id=" + phone["udid"],
        "-derivedDataPath", str(derived), "-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration",
        "DEVELOPMENT_TEAM=" + team, "CODE_SIGN_STYLE=Automatic", "PRODUCT_BUNDLE_IDENTIFIER=" + bundle_id(team),
        # Google sign-in, which a store build shows only beside Sign in with Apple. A free account cannot have that one.
        "COMIC_STUDIO_PERSONAL=COMIC_STUDIO_PERSONAL",
        "build"]
    say("Building DreamStream for %s. The first time takes several minutes." % phone["name"])
    say("Keep it connected and unlocked until this finishes.")
    say("If your Mac asks for its password so codesign can use a key, type it and choose Always Allow.")
    patience, downloaded = "60", False
    while True:
        with log.open("w") as output:
            result = run([*command, "-destination-timeout", patience], stdout=output, stderr=subprocess.STDOUT)
        text = log.read_text(errors="replace")
        if result.returncode == 0:
            app = derived / "Build/Products/Release-iphoneos/ComicStudio.app"
            if app.is_dir():
                return app
        # Xcode ships without the iOS platform until it is first needed.
        if not downloaded and re.search(r"iOS [\d.]+ is not installed", text):
            downloaded = True
            say("Xcode needs its iOS files. Downloading them; this is large…")
            run([command[0], "-downloadPlatform", "iOS"])
            continue
        reason = explain(text, phone, sdk) or "The build did not finish."
        if patience == "60" and reason in (LOCKED, GETTING_READY):
            say("Xcode is waiting for your iPhone. Unlock it and keep it unlocked. With a new iPhone, Xcode first copies "
                "what it needs from it, which can take ten minutes.")
            patience = "600"
            continue
        break
    errors = [line.strip() for line in text.splitlines() if "error:" in line]
    raise Stop("\n".join([reason, *errors[:6], "The full log is at " + str(log)]))


def works_until(app):
    expires = read_profile(app / "embedded.mobileprovision").get("ExpirationDate")
    if not isinstance(expires, datetime.datetime):
        return None
    return expires.replace(tzinfo=datetime.timezone.utc).astimezone().strftime("%A, %B %-d")


def install(app, team, phone):
    say("Installing on %s…" % phone["name"])
    for attempt in range(3):
        result = run(["xcrun", "devicectl", "device", "install", "app", "--device", phone["id"], str(app)],
                     capture_output=True)
        if result.returncode == 0:
            break
        answer = result.stdout + result.stderr
        if attempt == 2 or re.search(r"maximum number of", answer):
            raise Stop((explain(answer, phone, "") or "The app could not be installed.") + "\n" + answer.strip()[-900:])
        ask("Unlock your iPhone and keep it connected, then press Return.")
    explained = False
    for attempt in range(4):
        result = run(["xcrun", "devicectl", "device", "process", "launch", "--terminate-existing", "--device",
                      phone["id"], bundle_id(team)], capture_output=True)
        if result.returncode == 0:
            say("DreamStream is open on your iPhone.")
            return
        locked = "Locked" in result.stdout + result.stderr or "unlocked" in result.stdout + result.stderr
        if not locked and not explained:
            say("DreamStream is installed. The first time, your iPhone asks you to trust yourself as its developer:")
            say("  1. On the iPhone: Settings, General, VPN & Device Management.")
            say("  2. Tap your Apple Account under Developer App, then Trust. The iPhone has to be online.")
            explained = True
        ask("Unlock your iPhone, then press Return to open DreamStream.")
    say("DreamStream is installed. Tap its icon on your iPhone.")


def leave_shortcut():
    """A file on the Desktop that runs the newest version of this script, made once."""
    shortcut = Path.home() / "Desktop/Install DreamStream on iPhone.command"
    if shortcut.exists():
        return
    try:
        shortcut.write_text("#!/bin/bash\nset -o pipefail\ncurl -fsSL '%s' | bash\n" % SCRIPT)
        shortcut.chmod(0o755)
        say("To renew or update it, double-click “Install DreamStream on iPhone” on your Desktop.")
    except OSError:
        say("To renew or update it, run this again.")


def self_test():
    checks = []

    def check(name, passed):
        if not passed:
            sys.exit("Install-on-iPhone self-test failed: " + name)
        checks.append(name)

    team = {"teamID": "ABCDE12345", "teamName": "A Person (Personal Team)", "isFreeProvisioningTeam": True}
    check("teams, Xcode 16", teams_from({"IDEProvisioningTeamByIdentifier": {"X": [team]}}) == {
        "ABCDE12345": "A Person (Personal Team)"})
    check("teams, earlier Xcode", list(teams_from({"IDEProvisioningTeams": {"someone": [team]}})) == ["ABCDE12345"])
    check("the same team once", len(teams_from({"IDEProvisioningTeamByIdentifier": {"X": [team]},
                                              "IDEProvisioningTeams": {"someone": [team]}})) == 1)
    check("no teams", teams_from({}) == {} and teams_from({"IDEProvisioningTeams": {"someone": [{}]}}) == {})

    def device(reality="physical", platform="iOS", tunnel="disconnected", pairing="paired", mode="enabled",
               transport="wired", name="Phone"):
        return {"identifier": "CORE", "hardwareProperties": {"udid": "UDID", "platform": platform, "reality": reality},
                "deviceProperties": {"name": name, "osVersionNumber": "26.5", "developerModeStatus": mode},
                "connectionProperties": {"tunnelState": tunnel, "pairingState": pairing, "transportType": transport}}

    def phones(*devices):
        return phones_from({"result": {"devices": list(devices)}})
    check("a ready phone", next_step(phones(device())) is None)
    check("no phone", "Connect" in next_step(phones_from({}))[0])
    check("not a phone", phones(device(reality="simulated"), device(platform="watchOS"),
                                device(tunnel="unavailable")) == [])
    def newer(mode):
        return {"identifier": "CORE", "properties": {
            "hardware": {"udid": "UDID", "platform": "iOS", "reality": "physical"},
            "state": {"name": "Phone", "developerModeStatus": mode},
            "software": {"osVersionNumber": {"stringValue": "27.1"}},
            "connection": {"pairingState": "paired", "state": "disconnected", "transportType": "wired"}}}
    check("Xcode 27's list", phones(newer({"enabled": {"mode": 1}})) == [{
        "id": "CORE", "udid": "UDID", "name": "Phone", "system": "27.1", "paired": True, "developer": True,
        "wired": True}])
    check("Xcode 27, developer mode off", "Developer Mode" in next_step(phones(newer({"disabled": {}})))[0])
    check("a certificate's team", team_in_subject("subject=\n    commonName = Apple Development: A (ZZZZZZZZZZ)\n"
                                                  "    organizationalUnitName    = ABCDE12345\n") == "ABCDE12345")
    check("untrusted", "Trust" in next_step(phones(device(pairing="unpaired")))[0])
    check("developer mode", "Developer Mode" in next_step(phones(device(mode="disabled")))[0])
    check("the cable first", phones(device(transport="localNetwork", name="Far"), device(name="Near"))[0]["name"]
          == "Near")

    phone = {"system": "27.1"}
    check("sign in again", "sign in again" in explain("error: No Account for Team \"X\".", phone, "26.5"))
    check("old Xcode", "Update Xcode" in explain("error: something else", phone, "26.5"))
    check("too many apps", "3 apps" in explain("This device has reached the maximum number of installed apps using a "
                                               "free developer profile", phone, ""))
    check("nothing known", explain("error: something else", {"system": "26.5"}, "26.5") is None)
    waited = ("xcodebuild: error: Timed out waiting for all destinations matching the provided destination specifier to "
              "become available")
    check("a phone still being prepared", explain(waited, {"system": "26.5"}, "26.5") == GETTING_READY)
    check("a busy phone", explain("error:Device is busy (Preparing the watch)", {"system": "26.5"}, "26.5")
          == GETTING_READY)
    check("a locked phone", explain(waited + "\n{ error:iPhone needs to be unlocked }", {"system": "26.5"}, "26.5")
          == LOCKED)
    check("waited, but Xcode is too old", "Update Xcode" in explain(waited, phone, "26.5"))
    with tempfile.TemporaryDirectory() as home:
        folder = Path(home) / PROFILES[0]
        folder.mkdir(parents=True)
        for name, app in (("this", bundle_id("ABCDE12345")), ("other", "com.example.other")):
            (folder / (name + ".mobileprovision")).write_text("ABCDE12345." + app)
        (folder / "broken.mobileprovision").write_text("")
        forget_old_permission(home, "ABCDE12345", read=lambda path: {
            "Entitlements": {"application-identifier": path.read_text()}} if path.read_text() else {})
        check("only its own old permission goes", sorted(path.stem for path in folder.iterdir()) == ["broken", "other"])
    check("its own identifier", bundle_id("ABCDE12345") == "ai.dreamstreamstudio.comicstudio.mac.abcde12345")
    if sys.platform == "darwin":
        check("this Xcode lists devices", isinstance(connected_phones(), list))
        check("Xcode's preferences can be read", isinstance(signed_in_teams(), dict))
    say("Install-on-iPhone self-test: %d checks passed." % len(checks))


def main():
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    if sys.argv[1:]:
        sys.exit("Usage: Install-on-iPhone.command")
    say("DreamStream on your iPhone")
    say()
    try:
        project = refresh_source()
        team, name = choose_team(project)
        say("Signing as %s." % name)
        phone = wait_for_phone()
        say("Found %s, iOS %s." % (phone["name"], phone["system"]))
        app = build(project, team, phone)
        install(app, team, phone)
        until = works_until(app)
        say()
        say("Done. This copy opens until %s." % until if until else "Done.")
        leave_shortcut()
    except Stop as stop:
        say()
        sys.exit(str(stop))
    except KeyboardInterrupt:
        sys.exit("\nStopped.")


main()
PYTHON
