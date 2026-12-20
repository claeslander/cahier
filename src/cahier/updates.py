"""Whether there is a newer Cahier: asks GitHub for the latest release, at most once a day, and only while
"Tell me when there is a new version" is on in Settings. The request says nothing about the user, the
notes or the installed version; comparing happens here. Nothing is downloaded or installed."""

import http.client
import json
import re
import sys
import threading
import time
import urllib.request

from gi.repository import GLib

from . import __version__

LATEST = "https://api.github.com/repos/claeslander/cahier/releases/latest"
PAGE = "https://github.com/claeslander/cahier/releases/tag/v"
DAY = 24 * 60 * 60
MAX_BYTES = 1 << 20


def as_tuple(version):
    """(1, 2, 3) for "1.2.3" or "v1.2.3"; None for anything else."""
    m = re.fullmatch(r"v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})", str(version))
    return tuple(int(n) for n in m.groups()) if m else None


def changes(notes):
    """The list items of release notes written in Markdown, each as one line of plain text."""
    items = []
    for line in str(notes or "").splitlines():
        if re.match(r"[-*] ", line):
            items.append(line[2:].strip())
        elif items and re.match(r"\s+\S", line):  # an item goes on on the next line, indented
            items[-1] += " " + line.strip()
    return [item.replace("`", "")[:400] for item in items[:20]]


def read_release(data):
    """{version, changes} from GitHub's answer; ValueError if it isn't a release."""
    release = json.loads(data)
    number = as_tuple(release.get("tag_name")) if isinstance(release, dict) else None
    if not number:
        raise ValueError("GitHub's answer has no version")
    return {"version": ".".join(map(str, number)), "changes": changes(release.get("body"))}


def fetch():
    request = urllib.request.Request(LATEST, headers={"User-Agent": "Cahier", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read(MAX_BYTES)


class UpdateCheck:
    """What was found is kept in the settings, so it shows again on the next start without asking again."""

    def __init__(self, store, on_found, fetch=fetch, version=__version__):
        self.store = store
        self.on_found = on_found  # called on the main thread with known(), after GitHub answered
        self._fetch = fetch
        self.version = version
        self._asking = False

    def known(self):
        """The newer version found earlier, as {version, changes, current, url}, or None."""
        latest = self.store.get_setting("updates.latest") or {}
        number = as_tuple(latest.get("version"))
        if not self._enabled() or not number or number <= as_tuple(self.version):
            return None
        if latest["version"] == self.store.get_setting("updates.skipped"):
            return None
        return {"version": latest["version"], "changes": latest.get("changes") or [], "current": self.version,
                "url": PAGE + latest["version"]}

    def skip(self, version):
        self.store.set_setting("updates.skipped", str(version))

    def check(self):
        """Ask GitHub in the background if a day has passed. Returns whether it asks."""
        since = time.time() - (self.store.get_setting("updates.checkedAt") or 0)
        if not self._enabled() or self._asking or 0 <= since < DAY:
            return False
        self._asking = True
        threading.Thread(target=self._ask, daemon=True).start()
        return True

    def _enabled(self):
        return self.store.get_setting("updateCheck", True) is not False

    def _ask(self):
        try:
            found = read_release(self._fetch())
        except (OSError, ValueError, http.client.HTTPException) as exc:  # offline, mostly: asked again within the hour
            print("Could not look for a new version:", exc, file=sys.stderr)
            found = None
        GLib.idle_add(self._answered, found)  # the store belongs to the main thread

    def _answered(self, found):
        self._asking = False
        if found:
            self.store.set_setting("updates.checkedAt", time.time())
            self.store.set_setting("updates.latest", found)
            self.on_found(self.known())
        return False
