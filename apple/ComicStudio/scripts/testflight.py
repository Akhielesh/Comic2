#!/usr/bin/env python3
"""App Store Connect steps for the TestFlight workflow (.github/workflows/testflight.yml). Standard library only.

  key --out FILE     write the API key as a clean PEM file, from ASC_KEY_P8 (the .p8 file's text)
  prepare            find or register the app's identifier, check that the app exists in App Store Connect and print
                     what is missing; with GITHUB_ENV set, export APPLE_TEAM_ID
  release --build N  wait until Apple has processed build N, then make sure an internal group gets every build and has
                     the account holder as a tester
  --self-test        check this script without the network

The environment gives ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_FILE (or ASC_KEY_P8 for `key`). The repository's logs are
public: nothing here prints a name, an email address, a key or a token.
"""
import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.appstoreconnect.apple.com"
BUNDLE_ID = "ai.dreamstreamstudio.comicstudio"
APP_NAME = "DreamStream"
GROUP_NAME = "DreamStream team"
EMAIL = re.compile(r"[^\s@\"'<>]+@[^\s@\"'<>]+")


class Problem(Exception):
    """Something the owner or a maintainer has to fix; the message says what."""


def clean_key(text):
    """The .p8 text as a PEM file, whatever a copy and paste did to its lines, or if the whole file was base64."""
    body = re.sub(r"-----[A-Z ]+-----", "", text)
    body = re.sub(r"\s+|\\n", "", body)
    try:
        raw = base64.b64decode(body, validate=True)
    except ValueError:
        raise Problem("ASC_KEY_P8 is not an App Store Connect key. Paste the whole text of the AuthKey_….p8 file.")
    if raw.startswith(b"-----BEGIN"):
        return clean_key(raw.decode("ascii", "replace"))
    if not raw.startswith(b"\x30"):
        raise Problem("ASC_KEY_P8 is not an App Store Connect key. Paste the whole text of the AuthKey_….p8 file.")
    lines = [body[i:i + 64] for i in range(0, len(body), 64)]
    return "\n".join(["-----BEGIN PRIVATE KEY-----", *lines, "-----END PRIVATE KEY-----", ""])


def write_key(text, path):
    pem = clean_key(text)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as handle:
        handle.write(pem)


def b64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def raw_signature(der):
    """openssl's DER signature as the 64 bytes (r, s) a JWT needs. P-256 lengths always fit one length byte."""
    if len(der) < 8 or der[0] != 0x30:
        raise Problem("The API key could not sign a request.")
    numbers, at = [], 2
    for _ in range(2):
        if der[at] != 0x02:
            raise Problem("The API key could not sign a request.")
        length = der[at + 1]
        numbers.append(int.from_bytes(der[at + 2:at + 2 + length], "big"))
        at += 2 + length
    return b"".join(number.to_bytes(32, "big") for number in numbers)


def token(key_id, issuer, key_file, now=None):
    now = int(now or time.time())
    head = {"alg": "ES256", "kid": key_id, "typ": "JWT"}
    claims = {"iss": issuer, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}
    signed = ".".join(b64url(json.dumps(part, separators=(",", ":")).encode()) for part in (head, claims))
    result = subprocess.run(["openssl", "dgst", "-sha256", "-sign", key_file], input=signed.encode(),
                            capture_output=True)
    if result.returncode:
        raise Problem("The API key could not sign a request. Paste the whole text of the AuthKey_….p8 file.")
    return signed + "." + b64url(raw_signature(result.stdout))


def explain(status, body):
    """An API failure in one line, without any email address."""
    if status == 401:
        return ("Apple refused the API key. Check that ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 come from the same "
                "key and that the key is active.")
    try:
        errors = json.loads(body).get("errors", [])
    except ValueError:
        errors = []
    details = "; ".join("%s: %s" % (e.get("code", "?"), e.get("detail") or e.get("title", "")) for e in errors)
    if status == 403:
        details = "The API key needs the Admin role, and Apple's agreements must be accepted. " + details
    return "App Store Connect answered %s. %s" % (status, EMAIL.sub("(address)", details))


class Refused(Problem):
    def __init__(self, status, body):
        super().__init__(explain(status, body))
        self.status = status


class Client:
    def __init__(self, environment):
        missing = [name for name in ("ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_FILE") if not environment.get(name)]
        if missing:
            raise Problem("Missing: " + ", ".join(missing))
        self.parts = (environment["ASC_KEY_ID"].strip(), environment["ASC_ISSUER_ID"].strip(),
                      environment["ASC_KEY_FILE"])

    def call(self, method, path, query=None, body=None):
        url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
        for attempt in range(4):
            request = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None)
            request.add_header("Authorization", "Bearer " + token(*self.parts))
            if body:
                request.add_header("Content-Type", "application/json")
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    text = response.read()
                    return json.loads(text) if text else {}
            except urllib.error.HTTPError as error:
                if error.code < 500 and error.code != 429 or attempt == 3:
                    raise Refused(error.code, error.read().decode("utf-8", "replace")) from None
            except (urllib.error.URLError, TimeoutError):
                if attempt == 3:
                    raise Problem("App Store Connect could not be reached.") from None
            time.sleep(5 * (attempt + 1))


def exact(items, attribute, value):
    """Apple's filters also match longer identifiers, such as the UI tests' bundle ID."""
    return next((item for item in items if item["attributes"].get(attribute) == value), None)


def find_app(client):
    found = client.call("GET", "/v1/apps", {"filter[bundleId]": BUNDLE_ID, "limit": 50})
    return exact(found["data"], "bundleId", BUNDLE_ID)


def prepare(client, environment):
    found = client.call("GET", "/v1/bundleIds", {"filter[identifier]": BUNDLE_ID, "limit": 200})
    identifier = exact(found["data"], "identifier", BUNDLE_ID)
    if identifier is None:
        created = client.call("POST", "/v1/bundleIds", body={"data": {"type": "bundleIds", "attributes": {
            "identifier": BUNDLE_ID, "name": APP_NAME, "platform": "IOS"}}})
        identifier = created["data"]
        print("Registered the app identifier %s." % BUNDLE_ID)
    if find_app(client) is None:
        raise Problem("The app is not in App Store Connect yet, and Apple only lets a person add it. Open "
                      "https://appstoreconnect.apple.com/apps, choose + and New App: platform iOS, a name such as "
                      "%s, English (U.S.), bundle ID %s, SKU dreamstream-ios, Full Access. Then run this workflow "
                      "again." % (APP_NAME, BUNDLE_ID))
    team = environment.get("APPLE_TEAM_ID") or identifier["attributes"].get("seedId")
    if not re.fullmatch(r"[A-Z0-9]{10}", team or ""):
        raise Problem("Apple did not give a Team ID. Set the repository variable APPLE_TEAM_ID to it.")
    if environment.get("GITHUB_ENV"):
        with open(environment["GITHUB_ENV"], "a") as handle:
            handle.write("APPLE_TEAM_ID=%s\n" % team)
    print("App Store Connect is ready for %s." % BUNDLE_ID)


def wait_for_build(client, app, build, minutes=40, pause=30):
    deadline = time.time() + minutes * 60
    while time.time() < deadline:
        found = client.call("GET", "/v1/builds", {"filter[app]": app["id"], "filter[version]": build, "limit": 1})
        state = found["data"][0]["attributes"]["processingState"] if found["data"] else "UPLOADED"
        print("Build %s: %s" % (build, state), flush=True)
        if state == "VALID":
            return
        if state in ("FAILED", "INVALID"):
            raise Problem("Apple could not process build %s (%s). Its reason is in App Store Connect under "
                          "TestFlight." % (build, state))
        time.sleep(pause)
    raise Problem("Apple is still processing build %s after %d minutes. It may still appear in TestFlight."
                  % (build, minutes))


def internal_group(client, app):
    groups = client.call("GET", "/v1/betaGroups", {"filter[app]": app["id"], "limit": 200})["data"]
    for group in groups:
        if group["attributes"].get("isInternalGroup") and group["attributes"].get("hasAccessToAllBuilds"):
            return group
    return client.call("POST", "/v1/betaGroups", body={"data": {
        "type": "betaGroups",
        "attributes": {"name": GROUP_NAME, "isInternalGroup": True, "hasAccessToAllBuilds": True},
        "relationships": {"app": {"data": {"type": "apps", "id": app["id"]}}}}})["data"]


def add_account_holder(client, group):
    path = "/v1/betaGroups/%s" % group["id"]
    if client.call("GET", path + "/betaTesters", {"limit": 1})["data"]:
        return
    holders = client.call("GET", "/v1/users", {"filter[roles]": "ACCOUNT_HOLDER", "limit": 1})["data"]
    if not holders:
        raise Problem("The account holder was not found.")
    person = holders[0]["attributes"]
    link = {"type": "betaGroups", "id": group["id"]}
    try:
        client.call("POST", "/v1/betaTesters", body={"data": {
            "type": "betaTesters",
            "attributes": {"email": person["username"], "firstName": person.get("firstName"),
                           "lastName": person.get("lastName")},
            "relationships": {"betaGroups": {"data": [link]}}}})
    except Refused as error:
        if error.status != 409:
            raise
        known = client.call("GET", "/v1/betaTesters", {"filter[email]": person["username"], "limit": 1})["data"]
        if not known:
            raise
        client.call("POST", path + "/relationships/betaTesters",
                    body={"data": [{"type": "betaTesters", "id": known[0]["id"]}]})


def release(client, build):
    app = find_app(client)
    if app is None:
        raise Problem("The app is not in App Store Connect.")
    wait_for_build(client, app, build)
    try:
        add_account_holder(client, internal_group(client, app))
    except Problem as error:
        # The build is up either way; only the invitation needs a hand.
        print("::warning title=Add yourself as a tester::Build %s is in TestFlight, but the tester could not be added. "
              "In App Store Connect open the app, TestFlight, Internal Testing, add a group with automatic "
              "distribution and add yourself. %s" % (build, error))
        return
    print("Build %s is in TestFlight for the internal group." % build)


def self_test():
    checks = 0

    def check(name, passed):
        nonlocal checks
        checks += 1
        if not passed:
            sys.exit("testflight.py self-test failed: " + name)

    with tempfile.TemporaryDirectory() as folder:
        made, path = os.path.join(folder, "made.pem"), os.path.join(folder, "key.pem")
        parameters = os.path.join(folder, "ec.pem")
        for command in (["openssl", "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", parameters],
                        ["openssl", "pkcs8", "-topk8", "-nocrypt", "-in", parameters, "-out", made]):
            subprocess.run(command, check=True, capture_output=True)
        with open(made) as handle:
            pem = handle.read()
        body = "".join(pem.split("\n")[1:-2])
        for name, text in (("the file as it is", pem), ("lines joined by spaces", pem.replace("\n", " ")),
                           ("Windows line ends", pem.replace("\n", "\r\n")), ("no header", body),
                           ("the file in base64", base64.b64encode(pem.encode()).decode())):
            check("key: " + name, clean_key(text).replace("\n", "") == pem.replace("\n", ""))
        for name, text in (("empty", ""), ("words", "not a key"), ("other base64", base64.b64encode(b"hello").decode())):
            try:
                clean_key(text)
                check("key refused: " + name, False)
            except Problem:
                check("key refused: " + name, True)
        write_key(pem, path)
        check("the key file is private", os.stat(path).st_mode & 0o777 == 0o600)

        public = os.path.join(folder, "public.pem")
        subprocess.run(["openssl", "pkey", "-in", path, "-pubout", "-out", public], check=True, capture_output=True)
        # Several signatures, because r and s vary in length.
        for _ in range(12):
            head, claims, signature = token("KEY", "ISSUER", path, now=1000).split(".")
            raw = base64.urlsafe_b64decode(signature + "==")
            check("a 64-byte signature", len(raw) == 64)

            def integer(part):
                part = part.lstrip(b"\0") or b"\0"
                part = b"\0" + part if part[0] & 0x80 else part
                return b"\x02" + bytes([len(part)]) + part
            der = integer(raw[:32]) + integer(raw[32:])
            proof = os.path.join(folder, "signature")
            with open(proof, "wb") as handle:
                handle.write(b"\x30" + bytes([len(der)]) + der)
            verified = subprocess.run(["openssl", "dgst", "-sha256", "-verify", public, "-signature", proof],
                                      input=(head + "." + claims).encode(), capture_output=True)
            check("the signature verifies", verified.returncode == 0)
        read = json.loads(base64.urlsafe_b64decode(claims + "=="))
        check("claims", read == {"iss": "ISSUER", "iat": 1000, "exp": 1600, "aud": "appstoreconnect-v1"})

    check("no address in a failure", "@" not in explain(409, json.dumps(
        {"errors": [{"code": "X", "detail": "someone@example.com is a tester"}]})))
    check("a refused key", "ASC_KEY_ID" in explain(401, "") and "Admin" in explain(403, "<html>"))

    def item(kind, **attributes):
        return {"type": kind, "id": kind + "-1", "attributes": attributes}

    class Fake:
        def __init__(self, answers):
            self.answers, self.calls = answers, []

        def call(self, method, path, query=None, body=None):
            self.calls.append((method, path, body))
            answer = self.answers[(method, path)]
            answer = answer.pop(0) if isinstance(answer, list) else answer
            if isinstance(answer, Exception):
                raise answer
            return answer

    def fails(run):
        try:
            run()
        except Problem as error:
            return str(error)
        return ""

    tests_id = item("bundleIds", identifier=BUNDLE_ID + ".uitests", seedId="WRONGWRONG")
    our_id = item("bundleIds", identifier=BUNDLE_ID, seedId="TEAM123456")
    app = item("apps", bundleId=BUNDLE_ID)
    fake = Fake({("GET", "/v1/bundleIds"): {"data": [tests_id]}, ("POST", "/v1/bundleIds"): {"data": our_id},
                 ("GET", "/v1/apps"): {"data": []}})
    check("no app yet", "New App" in fails(lambda: prepare(fake, {})))
    check("the identifier is registered first", ("POST", "/v1/bundleIds") in [c[:2] for c in fake.calls])
    with tempfile.NamedTemporaryFile("r") as output:
        prepare(Fake({("GET", "/v1/bundleIds"): {"data": [tests_id, our_id]}, ("GET", "/v1/apps"): {"data": [app]}}),
                {"GITHUB_ENV": output.name})
        check("the team is exported", output.read() == "APPLE_TEAM_ID=TEAM123456\n")

    def build(state):
        return {"data": [item("builds", processingState=state)]}
    fake = Fake({("GET", "/v1/builds"): [{"data": []}, build("PROCESSING"), build("VALID")]})
    wait_for_build(fake, app, "7.1", pause=0)
    check("waits until valid", len(fake.calls) == 3)
    check("an invalid build fails", "INVALID" in fails(
        lambda: wait_for_build(Fake({("GET", "/v1/builds"): build("INVALID")}), app, "7.1", pause=0)))

    group = item("betaGroups", isInternalGroup=True, hasAccessToAllBuilds=True)
    outside = item("betaGroups", isInternalGroup=False, hasAccessToAllBuilds=None)
    fake = Fake({("GET", "/v1/betaGroups"): {"data": [outside]}, ("POST", "/v1/betaGroups"): {"data": group}})
    check("makes an internal group", internal_group(fake, app) is group
          and fake.calls[-1][2]["data"]["attributes"]["isInternalGroup"] is True)
    testers = "/v1/betaGroups/betaGroups-1/betaTesters"
    fake = Fake({("GET", testers): {"data": [item("betaTesters")]}})
    add_account_holder(fake, group)
    check("leaves a group with testers alone", len(fake.calls) == 1)
    holder = item("users", username="someone@example.com", firstName="A", lastName="B")
    fake = Fake({("GET", testers): {"data": []}, ("GET", "/v1/users"): {"data": [holder]},
                 ("POST", "/v1/betaTesters"): Refused(409, "{}"),
                 ("GET", "/v1/betaTesters"): {"data": [item("betaTesters")]},
                 ("POST", "/v1/betaGroups/betaGroups-1/relationships/betaTesters"): {}})
    add_account_holder(fake, group)
    check("links a tester Apple already knows", fake.calls[-1][1].endswith("/relationships/betaTesters"))
    print("testflight.py self-test: %d checks passed." % checks)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    commands = parser.add_subparsers(dest="command")
    commands.add_parser("key").add_argument("--out", required=True)
    commands.add_parser("prepare")
    commands.add_parser("release").add_argument("--build", required=True)
    options = parser.parse_args()
    if options.self_test:
        return self_test()
    try:
        if options.command == "key":
            write_key(os.environ.get("ASC_KEY_P8", ""), options.out)
        elif options.command == "prepare":
            prepare(Client(os.environ), os.environ)
        elif options.command == "release":
            release(Client(os.environ), options.build)
        else:
            parser.error("choose a command")
    except Problem as error:
        print("::error title=TestFlight::%s" % error)
        sys.exit(1)


if __name__ == "__main__":
    main()
