"""Print an available simulator's UDID and state for check-apple.sh."""

import json
import re
import subprocess
import sys


def simctl(*args, **kwargs):
    return subprocess.run(["xcrun", "simctl", *args], text=True, capture_output=True, **kwargs)


def matches(device_type, family):
    model = device_type.lower().replace(" ", "-")
    if family == "duo":
        return "iphone-duo" in model
    if family == "iphone":
        return "iphone" in model and "iphone-duo" not in model
    return "ipad" in model


def select(family):
    inventory = json.loads(simctl("list", "-j", check=True).stdout)
    runtimes = []
    candidates = []
    for runtime in inventory["runtimes"]:
        if not runtime["isAvailable"] or not runtime["name"].startswith("iOS "):
            continue
        version = tuple(map(int, re.findall(r"\d+", runtime["version"])))
        if version < ((27, 1) if family == "duo" else (17,)):
            continue
        runtimes.append((version, runtime))
        for device in inventory["devices"].get(runtime["identifier"], []):
            if device["isAvailable"] and matches(device.get("deviceTypeIdentifier", device["name"]), family):
                candidates.append((device["state"] == "Booted", version, device["name"], device))
    if candidates:
        device = max(candidates, key=lambda candidate: candidate[:3])[3]
        return device["udid"], device["state"]

    if family != "duo":
        sys.exit(f"Create an iOS 17+ {family} simulator in Xcode’s Device Hub or Devices and Simulators.")

    duo_types = [t["identifier"] for t in inventory["devicetypes"] if matches(t["identifier"], family)]
    failures = []
    for _, runtime in sorted(runtimes, reverse=True, key=lambda candidate: candidate[0]):
        supported = {t["identifier"] for t in runtime.get("supportedDeviceTypes", [])}
        for device_type in duo_types:
            if supported and device_type not in supported:
                continue
            result = simctl("create", "Comic Studio iPhone Duo", device_type, runtime["identifier"])
            if result.returncode == 0:
                return result.stdout.strip(), "Shutdown"
            failures.append(result.stderr.strip())
    for failure in failures:
        print(failure, file=sys.stderr)
    sys.exit("Install the iPhone Duo-compatible iOS 27.1 or newer Simulator runtime in "
             "Xcode Settings > Components. Then create iPhone Duo in Device Hub and rerun.")


if __name__ == "__main__":
    print(*select(sys.argv[1]))
