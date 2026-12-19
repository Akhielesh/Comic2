"""Print an available simulator's UDID and state for the local launcher and CI."""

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


def select(family, preferred_id=None, exact_os=None):
    """exact_os, e.g. (18, 5), limits the choice to runtimes of that iOS version (the Xcode 16.4 compatibility check)."""
    inventory = json.loads(simctl("list", "-j", check=True).stdout)
    runtimes = []
    candidates = []
    for runtime in inventory["runtimes"]:
        if not runtime["isAvailable"] or not runtime["name"].startswith("iOS "):
            continue
        version = tuple(map(int, re.findall(r"\d+", runtime["version"])))
        if exact_os is not None and version[:len(exact_os)] != exact_os:
            continue
        if version < ((27, 1) if family == "duo" else (17,)):
            continue
        runtimes.append((version, runtime))
        for device in inventory["devices"].get(runtime["identifier"], []):
            if device["isAvailable"] and matches(device.get("deviceTypeIdentifier", device["name"]), family):
                if device["udid"] == preferred_id:
                    return device["udid"], device["state"]
                candidates.append((device["state"] == "Booted", version, device["name"], device))
    if candidates:
        device = max(candidates, key=lambda candidate: candidate[:3])[3]
        return device["udid"], device["state"]

    family_label = {"iphone": "iPhone", "duo": "iPhone Duo", "ipad": "iPad"}[family]
    device_types = [t["identifier"] for t in inventory["devicetypes"] if matches(t["identifier"], family)]
    failures = []
    for _, runtime in sorted(runtimes, reverse=True, key=lambda candidate: candidate[0]):
        supported = {t["identifier"] for t in runtime.get("supportedDeviceTypes", [])}
        for device_type in device_types:
            if supported and device_type not in supported:
                continue
            result = simctl("create", f"Comic Studio {family_label}", device_type, runtime["identifier"])
            if result.returncode == 0:
                return result.stdout.strip(), "Shutdown"
            failures.append(result.stderr.strip())
    for failure in failures:
        print(failure, file=sys.stderr)
    wanted = f"the iOS {'.'.join(map(str, exact_os))} Simulator runtime" if exact_os else "a compatible iOS Simulator runtime"
    sys.exit(f"Install {wanted} in Xcode Settings > Components, "
             f"then create an {family_label} simulator in Device Hub and rerun.")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    exact_os = None
    if "--os" in arguments:
        at = arguments.index("--os")
        exact_os = tuple(int(part) for part in arguments[at + 1].split("."))
        del arguments[at:at + 2]
    print(*select(*arguments, exact_os=exact_os))
